const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { path7za } = require('7zip-bin');
const {
  sanitizeDownloadFilename,
  isAllowedDownloadUri,
  migrateGameEntry,
  sanitizeLaunchEnv,
  patchIniContent,
  applyJsonConfigChanges,
} = require('./utils');
const { walkExeFilesAsync, isBlacklistedExe, getExeIconDataUrl } = require('./scanner');
const { fetchLatestReleaseTag } = require('./forgeClient');
const {
  extractManifestPrepare,
  extractManifestConfigAndSettings,
  resolveExeHintFromStart,
  sanitizeLaunchArgs,
} = require('./decompPlanner');
const { detectAssetInstallMode, inspectExtractedPort } = require('./decompRecipes');
const { ROM_EXTENSIONS } = require('./romVerifier');
const { checkGameRuntimesLive } = require('./winRuntimes');

const MANIFEST_NAME = 'unrendered-port.json';
const SETUP_LOG_NAME = 'unrendered-setup.log';
const VERSIONS_DIR = 'Versions';
const MAX_KEPT_VERSIONS = 2;

function appendSetupLog(installDir, messageOrLines) {
  if (!installDir) return;
  try {
    fs.mkdirSync(installDir, { recursive: true });
    const logPath = path.join(installDir, SETUP_LOG_NAME);
    const lines = Array.isArray(messageOrLines) ? messageOrLines : [messageOrLines];
    const stamp = new Date().toISOString();
    const text = lines
      .map((l) => String(l ?? '').trimEnd())
      .filter(Boolean)
      .map((l) => `[${stamp}] ${l}`)
      .join('\n');
    if (text) {
      fs.appendFileSync(logPath, `${text}\n`, 'utf8');
    }
  } catch {
    // Logging must never abort or crash installation
  }
}

const activeJobs = new Map(); // jobId -> AbortController

function resolve7zaPath(overridePath = '') {
  if (overridePath) return overridePath;
  return String(path7za || '').replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
}

function isPathInsideDir(parentDir, targetPath) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function sanitizeVersionTag(tag) {
  return sanitizeDownloadFilename(String(tag || 'unknown').replace(/^v/i, 'v'), 'version');
}

async function verifyFileSha256(filePath, expectedDigest, { signal } = {}) {
  const cleanHex = String(expectedDigest || '')
    .trim()
    .replace(/^sha256:/i, '')
    .toLowerCase();
  if (!cleanHex) return true;

  const actual = await new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(new Error('Instalasi dibatalkan.'));
    }
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath, { highWaterMark: 2 * 1024 * 1024 });
    const onAbort = () => {
      rs.destroy();
      reject(new Error('Instalasi dibatalkan.'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    rs.on('end', () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve(hash.digest('hex'));
    });
  });
  return actual === cleanHex;
}

function findCueCompanionFiles(cuePath) {
  if (!cuePath || !fs.existsSync(cuePath) || path.extname(cuePath).toLowerCase() !== '.cue') {
    return [];
  }
  const dir = path.dirname(cuePath);
  let text = '';
  try {
    text = fs.readFileSync(cuePath, 'utf8');
  } catch {
    return [];
  }
  const companions = [];
  for (const m of text.matchAll(/^\s*FILE\s+(?:"([^"]+)"|(\S+))\s+/gim)) {
    const refName = (m[1] || m[2] || '').trim();
    if (!refName) continue;
    const candidate = path.resolve(dir, path.basename(refName));
    if (isPathInsideDir(dir, candidate) && fs.existsSync(candidate)) {
      companions.push(candidate);
    }
  }
  return Array.from(new Set(companions));
}

function readPortManifest(installDir) {
  try {
    const file = path.join(installDir, MANIFEST_NAME);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writePortManifest(installDir, manifest) {
  const file = path.join(installDir, MANIFEST_NAME);
  const tmp = `${file}.tmp`;
  fs.mkdirSync(installDir, { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, JSON.stringify(manifest, null, 2), 'utf8');
  }
}

async function copyFileWithProgress(srcFile, destFile, { signal, onProgress } = {}) {
  if (signal?.aborted) {
    throw new Error('Instalasi dibatalkan.');
  }
  const stat = await fs.promises.stat(srcFile);
  const totalBytes = Number(stat.size) || 0;
  await fs.promises.mkdir(path.dirname(destFile), { recursive: true });

  await new Promise((resolve, reject) => {
    let settled = false;
    let copiedBytes = 0;
    let lastEmit = 0;
    const rs = fs.createReadStream(srcFile, { highWaterMark: 4 * 1024 * 1024 });
    const ws = fs.createWriteStream(destFile, { highWaterMark: 4 * 1024 * 1024 });

    const cleanupPartial = async () => {
      await fs.promises.unlink(destFile).catch(() => {});
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      rs.destroy();
      ws.destroy();
      cleanupPartial().finally(() => reject(err));
    };

    const onAbort = () => fail(new Error('Instalasi dibatalkan.'));
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    rs.on('data', (chunk) => {
      copiedBytes += chunk.length;
      const now = Date.now();
      if (onProgress && (now - lastEmit >= 200 || (totalBytes > 0 && copiedBytes >= totalBytes))) {
        lastEmit = now;
        const percent = totalBytes > 0 ? Math.min(99, Math.round((copiedBytes / totalBytes) * 100)) : 0;
        onProgress({ copiedBytes, totalBytes, percent });
      }
    });

    rs.on('error', fail);
    ws.on('error', fail);
    ws.on('finish', () => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      if (onProgress) onProgress({ copiedBytes: totalBytes || copiedBytes, totalBytes, percent: 100 });
      resolve();
    });

    rs.pipe(ws);
  });
}

async function validateExtractedTreeAsync(rootDir, { signal } = {}) {
  let visited = 0;
  const walk = async (dir) => {
    if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
    const ents = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const ent of ents) {
      if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
      const full = path.join(dir, ent.name);
      if (!isPathInsideDir(rootDir, full)) {
        throw new Error(`Jalur arsip tidak aman terdeteksi: ${ent.name}`);
      }
      if (ent.isSymbolicLink()) {
        await fs.promises.unlink(full).catch(() => {});
        continue;
      }
      visited += 1;
      if (visited % 80 === 0) {
        await new Promise((r) => setImmediate(r));
      }
      if (ent.isDirectory()) {
        await walk(full);
      }
    }
  };
  await walk(rootDir);
}

async function moveOrMergeTreeAsync(srcDir, destDir, { signal } = {}) {
  if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
  await fs.promises.mkdir(destDir, { recursive: true });
  const ents = await fs.promises.readdir(srcDir, { withFileTypes: true });
  let count = 0;
  for (const ent of ents) {
    if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
    const srcPath = path.join(srcDir, ent.name);
    const destPath = path.join(destDir, ent.name);

    let destStat = null;
    try {
      destStat = await fs.promises.lstat(destPath);
    } catch {}

    if (!destStat) {
      try {
        // Fast O(1) move on same drive (avoids copying 6,000+ small files)
        await fs.promises.rename(srcPath, destPath);
        count += 1;
        if (count % 80 === 0) await new Promise((r) => setImmediate(r));
        continue;
      } catch (err) {
        if (err?.code !== 'EXDEV' && err?.code !== 'EPERM' && err?.code !== 'EBUSY') {
          throw err;
        }
      }
    }

    if (ent.isDirectory()) {
      await moveOrMergeTreeAsync(srcPath, destPath, { signal });
    } else if (ent.isFile()) {
      await fs.promises.copyFile(srcPath, destPath);
      count += 1;
      if (count % 40 === 0) await new Promise((r) => setImmediate(r));
    }
  }
}

async function extractArchiveSafe(archivePath, destDir, { sevenZipPath = '', signal } = {}) {
  const bin7z = resolve7zaPath(sevenZipPath);
  const stageDir = await fs.promises.mkdtemp(path.join(path.dirname(destDir), '.unrendered-extract-'));
  try {
    await new Promise((resolve, reject) => {
      if (signal?.aborted) {
        return reject(new Error('Instalasi dibatalkan.'));
      }
      let settled = false;
      let stderrBuf = '';
      const child = spawn(bin7z, ['x', '-y', '-bso0', '-bsp0', `-o${stageDir}`, archivePath], {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        if (!settled) {
          settled = true;
          reject(new Error('Ekstraksi arsip melebihi batas waktu.'));
        }
      }, 15 * 60 * 1000);

      const onAbort = () => {
        try {
          child.kill();
        } catch {}
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('Instalasi dibatalkan.'));
        }
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });

      if (child.stderr) {
        child.stderr.on('data', (d) => {
          if (stderrBuf.length < 2048) stderrBuf += String(d || '');
        });
      }
      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        reject(err);
      });
      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`7za gagal mengekstrak arsip (kode ${code})${stderrBuf ? `: ${stderrBuf.trim()}` : ''}`));
        }
      });
    });

    await validateExtractedTreeAsync(stageDir, { signal });

    // Unwrap single top-level directory if the archive wraps everything in 1 folder
    let contentRoot = stageDir;
    const topEntries = await fs.promises.readdir(stageDir, { withFileTypes: true });
    if (topEntries.length === 1 && topEntries[0].isDirectory()) {
      contentRoot = path.join(stageDir, topEntries[0].name);
    }

    await moveOrMergeTreeAsync(contentRoot, destDir, { signal });
  } finally {
    await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

function listPortVersions(installDir) {
  const versionsRoot = path.join(installDir, VERSIONS_DIR);
  if (!fs.existsSync(versionsRoot)) return [];
  const out = [];
  for (const ent of fs.readdirSync(versionsRoot, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const vDir = path.join(versionsRoot, ent.name);
    const meta = readPortManifest(vDir);
    let stat;
    try {
      stat = fs.statSync(vDir);
    } catch {
      continue;
    }
    out.push({
      tag: meta?.installedTag || ent.name,
      dirName: ent.name,
      archivedAt: meta?.archivedAt || stat.mtime.toISOString(),
    });
  }
  return out.sort((a, b) => String(b.archivedAt).localeCompare(String(a.archivedAt)));
}

const PRESERVED_TOP_DIRS = new Set([
  VERSIONS_DIR.toLowerCase(),
  'saves backup',
  'mods',
  'decomp buddy mods',
  '.unrendered-mods-disabled',
  'game files',
]);

function archiveCurrentVersion(installDir, oldTag, preserveRelPaths = []) {
  if (!installDir || !fs.existsSync(installDir)) return null;
  const safeTag = sanitizeVersionTag(oldTag || 'previous');
  const versionsRoot = path.join(installDir, VERSIONS_DIR);
  const archiveDir = path.join(versionsRoot, safeTag);
  fs.rmSync(archiveDir, { recursive: true, force: true });
  fs.mkdirSync(archiveDir, { recursive: true });

  const preserveSet = new Set(
    (Array.isArray(preserveRelPaths) ? preserveRelPaths : [])
      .map((p) => path.normalize(String(p || '')).toLowerCase())
      .filter(Boolean)
  );

  for (const ent of fs.readdirSync(installDir, { withFileTypes: true })) {
    const lower = ent.name.toLowerCase();
    if (lower === MANIFEST_NAME || PRESERVED_TOP_DIRS.has(lower)) continue;
    if (ent.name.startsWith('.unrendered-')) continue;
    if (preserveSet.has(lower)) continue;

    const srcPath = path.join(installDir, ent.name);
    const destPath = path.join(archiveDir, ent.name);
    fs.renameSync(srcPath, destPath);
  }

  const currentManifest = readPortManifest(installDir);
  if (currentManifest) {
    writePortManifest(archiveDir, {
      ...currentManifest,
      archivedAt: new Date().toISOString(),
    });
  }

  // Prune older archived versions beyond MAX_KEPT_VERSIONS
  const existing = listPortVersions(installDir);
  for (const old of existing.slice(MAX_KEPT_VERSIONS)) {
    fs.rmSync(path.join(versionsRoot, old.dirName), { recursive: true, force: true });
  }

  return archiveDir;
}

function rollbackPortVersion(installDir, targetTag) {
  const safeTag = sanitizeVersionTag(targetTag);
  const versionsRoot = path.join(installDir, VERSIONS_DIR);
  const targetArchive = path.join(versionsRoot, safeTag);
  if (!isPathInsideDir(versionsRoot, targetArchive) || !fs.existsSync(targetArchive)) {
    return { ok: false, error: `Cadangan versi "${targetTag}" tidak ditemukan.` };
  }

  const current = readPortManifest(installDir);
  if (current && current.installedTag && current.installedTag !== targetTag) {
    archiveCurrentVersion(installDir, current.installedTag, current.placedUserFiles || []);
  }

  for (const ent of fs.readdirSync(targetArchive, { withFileTypes: true })) {
    if (ent.name.toLowerCase() === MANIFEST_NAME) continue;
    const src = path.join(targetArchive, ent.name);
    const dst = path.join(installDir, ent.name);
    if (fs.existsSync(dst)) {
      fs.rmSync(dst, { recursive: true, force: true });
    }
    fs.renameSync(src, dst);
  }

  const archivedManifest = readPortManifest(targetArchive);
  fs.rmSync(targetArchive, { recursive: true, force: true });

  const updatedManifest = {
    ...(current || {}),
    ...(archivedManifest || {}),
    installedTag: archivedManifest?.installedTag || targetTag,
    rolledBackAt: new Date().toISOString(),
  };
  delete updatedManifest.archivedAt;
  writePortManifest(installDir, updatedManifest);

  const executablePath = updatedManifest.executableRelPath
    ? path.join(installDir, updatedManifest.executableRelPath)
    : '';
  return { ok: true, manifest: updatedManifest, executablePath };
}

async function resolvePortExecutable(installDir, executableHint = '') {
  if (executableHint) {
    const direct = path.join(installDir, path.basename(executableHint));
    if (fs.existsSync(direct)) return direct;
  }

  const allExes = await walkExeFilesAsync(installDir, { maxDepth: 4, minSizeBytes: 1024 });
  if (allExes.length === 0) return '';

  if (executableHint) {
    const hintLower = path.basename(executableHint).toLowerCase();
    const byName = allExes.find((c) => path.basename(c.path).toLowerCase() === hintLower);
    if (byName) return byName.path;
  }

  const candidates = allExes.filter((c) => !isBlacklistedExe(c.path));
  const pool =
    candidates.length > 0
      ? candidates
      : allExes.filter((c) => {
          const base = path.basename(c.path).toLowerCase();
          return path.dirname(c.path) === path.resolve(installDir) && !/unins|vc_redist|vcredist|dxsetup/.test(base);
        });
  if (pool.length === 0) return '';

  pool.sort((a, b) => {
    const aDepth = path.relative(installDir, a.path).split(path.sep).length;
    const bDepth = path.relative(installDir, b.path).split(path.sep).length;
    if (aDepth !== bDepth) return aDepth - bDepth;
    return b.size - a.size;
  });
  return pool[0].path;
}

async function downloadToFile(url, destFile, { signal, fetchImpl = fetch, onProgress, stallTimeoutMs = 60000 } = {}) {
  const internalCtrl = new AbortController();
  let stalled = false;
  let stallTimer = null;

  const resetStall = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      stalled = true;
      internalCtrl.abort();
    }, stallTimeoutMs);
  };

  const onParentAbort = () => internalCtrl.abort();
  if (signal) {
    if (signal.aborted) throw new Error('Instalasi dibatalkan.');
    signal.addEventListener('abort', onParentAbort, { once: true });
  }

  resetStall();
  let res;
  try {
    res = await fetchImpl(url, { signal: internalCtrl.signal, redirect: 'follow' });
  } catch (err) {
    if (stallTimer) clearTimeout(stallTimer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
    if (stalled) throw new Error('Unduhan terhenti (timeout koneksi). Silakan coba lagi.');
    if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
    throw err;
  }

  if (!res.ok) {
    if (stallTimer) clearTimeout(stallTimer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
    throw new Error(`Download gagal (HTTP ${res.status})`);
  }
  const totalBytes = Number(res.headers?.get?.('content-length') || 0);
  await fs.promises.mkdir(path.dirname(destFile), { recursive: true });
  const ws = fs.createWriteStream(destFile, { highWaterMark: 2 * 1024 * 1024 });

  let downloadedBytes = 0;
  let lastEmit = 0;
  const reader = res.body.getReader();

  try {
    while (true) {
      resetStall();
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.length > 0) {
        const buf = Buffer.from(value);
        if (!ws.write(buf)) {
          await new Promise((resolve, reject) => {
            ws.once('drain', resolve);
            ws.once('error', reject);
          });
        }
        downloadedBytes += buf.length;
        const now = Date.now();
        if (onProgress && (now - lastEmit >= 200 || (totalBytes > 0 && downloadedBytes >= totalBytes))) {
          lastEmit = now;
          const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
          onProgress({ downloadedBytes, totalBytes, percent });
        }
      }
    }
    if (stallTimer) clearTimeout(stallTimer);
    await new Promise((resolve, reject) => {
      ws.once('finish', resolve);
      ws.once('error', reject);
      ws.end();
    });
  } catch (err) {
    if (stallTimer) clearTimeout(stallTimer);
    try {
      ws.destroy();
    } catch {}
    if (stalled) throw new Error('Unduhan terhenti (timeout koneksi). Silakan coba lagi.');
    if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
    throw err;
  } finally {
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }
}

function checkFreeDiskSpace(targetBaseDir, requiredBytes, statfsImpl = fs.statfsSync) {
  if (!requiredBytes || typeof statfsImpl !== 'function') return;
  try {
    const checkDir = fs.existsSync(targetBaseDir) ? targetBaseDir : path.dirname(targetBaseDir);
    const stat = statfsImpl(checkDir);
    if (!stat) return;
    const avail = Number(stat.bavail) * Number(stat.bsize);
    if (Number.isFinite(avail) && avail > 0 && requiredBytes > avail) {
      const needMb = Math.ceil(requiredBytes / (1024 * 1024));
      const freeMb = Math.floor(avail / (1024 * 1024));
      throw new Error(`Ruang disk tidak cukup: butuh sekitar ${needMb} MB, tersisa ${freeMb} MB.`);
    }
  } catch (err) {
    if (err?.message?.includes('Ruang disk tidak cukup')) throw err;
  }
}

function buildWindowsCmdLine(programPath, args = []) {
  const quoteArg = (v) => `"${String(v || '').replace(/[\r\n]/g, '').replace(/"/g, '\\"')}"`;
  const parts = [quoteArg(programPath), ...(Array.isArray(args) ? args : []).map(quoteArg)];
  // Wrap entire command in outer quotes because cmd.exe /d /s /c strips one outer quote pair
  return `"${parts.join(' ')}"`;
}

function gpuMatchesRequirement(gpuReq = '', hardwareProfile = null) {
  const req = String(gpuReq || '').trim().toLowerCase();
  if (!req) return true;
  const gpuName = String(hardwareProfile?.gpu || hardwareProfile?.gpuName || '').toLowerCase();
  if (!gpuName) return false;
  if (req === 'nvidia') return /nvidia|geforce|rtx|gtx/i.test(gpuName);
  if (req === 'amd') return /\bamd\b|radeon/i.test(gpuName);
  if (req === 'intel') return /intel|arc/i.test(gpuName);
  return gpuName.includes(req);
}

function classifyUserFileFallback(filePath = '') {
  const base = path.basename(filePath).toLowerCase();
  const ext = path.extname(base).toLowerCase();
  if (ext === '.keys' || base === 'prod.keys') return 'keys';
  if (/0100[0-9a-f]{8}800|\bupdate\b|\[v[1-9]\d{4,}\]/i.test(base)) return 'update';
  if (
    ['.nsp', '.xci', '.nsz', '.xcz', '.nup', '.z64', '.n64', '.v64', '.iso', '.gcm', '.rvz', '.3ds', '.cia'].includes(
      ext
    )
  ) {
    return 'game';
  }
  return '';
}

function buildInputsMap(userFiles = []) {
  const inputsMap = {};
  for (const item of Array.isArray(userFiles) ? userFiles : []) {
    const fp = item?.filePath ? String(item.filePath) : '';
    if (!fp || !fs.existsSync(fp)) continue;
    if (item.inputId) {
      inputsMap[item.inputId] = fp;
    } else {
      const guessed = classifyUserFileFallback(fp);
      if (guessed && !inputsMap[guessed]) inputsMap[guessed] = fp;
    }
  }
  return inputsMap;
}

function resolveInputToken(token, inputsMap) {
  const m = String(token || '').match(/^\{input:([a-zA-Z0-9_-]+)\}$/);
  if (m) return { isInput: true, value: inputsMap[m[1]] || '' };
  const s = String(token || '').match(/^\{(game|update|dlc|keys)\}$/i);
  if (s) return { isInput: true, value: inputsMap[s[1].toLowerCase()] || '' };
  return { isInput: false, value: '' };
}

function expandTemplateString(rawStr = '', inputsMap = {}, installDir = '') {
  let str = String(rawStr || '');
  const resolvedInstall = path.resolve(installDir);
  const localDir = process.env.LOCALAPPDATA || resolvedInstall;

  let missingInput = false;
  str = str.replace(/\{input:[a-zA-Z0-9_-]+\}|\{(?:game|update|dlc|keys)\}/gi, (tok) => {
    const res = resolveInputToken(tok, inputsMap);
    if (!res.value) {
      missingInput = true;
      return '';
    }
    return res.value;
  });

  if (missingInput) return { ok: false, value: '' };
  str = str
    .replace(/\{install\}|\{data\}/gi, resolvedInstall)
    .replace(/\{local\}/gi, localDir);
  return { ok: true, value: str };
}

function expandArgTemplates(rawArgs = [], inputsMap = {}, installDir = '') {
  const outArgs = [];
  for (const rawArg of Array.isArray(rawArgs) ? rawArgs : []) {
    const expanded = expandTemplateString(rawArg, inputsMap, installDir);
    if (!expanded.ok) {
      const rawStr = String(rawArg || '').trim();
      const isStandaloneValue = !rawStr.startsWith('-') && !rawStr.includes('=');
      if (isStandaloneValue && outArgs.length > 0 && /^--?[a-zA-Z0-9_-]+$/.test(outArgs[outArgs.length - 1])) {
        outArgs.pop();
      }
      continue;
    }
    if (expanded.value) outArgs.push(expanded.value);
  }
  return outArgs;
}

function findMissingRequiredPrepareInputs(prepareSpec, diskManifest = null, userFiles = []) {
  if (!prepareSpec) return [];
  const referencedIds = new Set();
  const scanStr = (raw) => {
    const str = String(raw || '');
    for (const m of str.matchAll(/\{input:([a-zA-Z0-9_-]+)\}|\{(game|update|dlc|keys)\}/gi)) {
      const id = String(m[1] || m[2] || '').trim().toLowerCase();
      if (id) referencedIds.add(id);
    }
  };
  for (const a of Array.isArray(prepareSpec.args) ? prepareSpec.args : []) scanStr(a);
  for (const v of Object.values(prepareSpec.env || {})) scanStr(v);
  if (referencedIds.size === 0) return [];

  const inputsMap = buildInputsMap(userFiles);
  const manifestInputs = Array.isArray(diskManifest?.inputs) ? diskManifest.inputs : [];
  const metaById = new Map();
  for (const inp of manifestInputs) {
    if (!inp || typeof inp !== 'object') continue;
    const key = String(inp.id || inp.role || '').trim().toLowerCase();
    if (key) metaById.set(key, inp);
  }

  const missing = [];
  for (const id of referencedIds) {
    if (inputsMap[id]) continue;
    const meta = metaById.get(id) || null;
    const isRequired = meta ? meta.optional !== true : id === 'game';
    if (!isRequired) continue;

    const exts = [];
    for (const fmt of Array.isArray(meta?.formats) ? meta.formats : []) {
      if (typeof fmt === 'string') exts.push(fmt);
      else if (Array.isArray(fmt?.extensions)) exts.push(...fmt.extensions);
    }
    missing.push({
      id,
      label: String(meta?.label || (id === 'game' ? 'File Dump / ROM Game' : id)),
      formats: exts.map((e) => (String(e).startsWith('.') ? String(e) : `.${e}`)),
    });
  }
  return missing;
}

function expandEnvTemplates(rawEnv = {}, inputsMap = {}, installDir = '') {
  const cleaned = sanitizeLaunchEnv(rawEnv);
  const out = {};
  for (const [k, v] of Object.entries(cleaned)) {
    const expanded = expandTemplateString(v, inputsMap, installDir);
    if (!expanded.ok) continue;
    out[k] = expanded.value;
  }
  return sanitizeLaunchEnv(out);
}

function hasActiveIniKey(rawText = '', targetSection = '', targetKey = '') {
  const cleanKey = String(targetKey || '').trim().toLowerCase();
  const cleanSec = String(targetSection || '').trim().toLowerCase();
  let curSec = '';
  for (const rawLine of String(rawText || '').split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) continue;
    const secMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      curSec = secMatch[1].trim().toLowerCase();
      continue;
    }
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const k = trimmed.slice(0, eq).trim().toLowerCase();
    const v = trimmed.slice(eq + 1).trim();
    if (!v) continue;
    const secMatches = (!cleanSec && !curSec) || (cleanSec && curSec === cleanSec);
    if (secMatches && k === cleanKey) return true;
  }
  return false;
}

function hasJsonPath(obj, dotKey) {
  if (!obj || typeof obj !== 'object') return false;
  let cur = obj;
  for (const part of String(dotKey || '').split('.').filter(Boolean)) {
    if (!cur || typeof cur !== 'object' || !(part in cur)) return false;
    cur = cur[part];
  }
  return cur !== undefined && cur !== '';
}

function applyManifestConfigSettings(
  installDir,
  manifestConfig = [],
  manifestSettings = [],
  selectedSettings = {}
) {
  const writtenFiles = [];
  const extraLaunchArgs = [];
  const settingsArr = Array.isArray(manifestSettings) ? manifestSettings : [];
  const configsArr = Array.isArray(manifestConfig) ? manifestConfig : [];
  const selectedObj = selectedSettings && typeof selectedSettings === 'object' ? selectedSettings : {};

  const configWrites = new Map();
  for (const setting of settingsArr) {
    if (!setting || typeof setting !== 'object') continue;
    const hasSelected =
      Object.prototype.hasOwnProperty.call(selectedObj, setting.id) &&
      selectedObj[setting.id] !== undefined &&
      selectedObj[setting.id] !== null &&
      String(selectedObj[setting.id]).trim() !== '';

    let matchedChoice = null;
    if (hasSelected) {
      const valStr = String(selectedObj[setting.id]).trim();
      matchedChoice =
        (setting.choices || []).find(
          (c) =>
            c.label === valStr ||
            Object.values(c.set || {}).some((v) => String(v) === valStr)
        ) || null;
    }

    if (setting.in === 'args') {
      if (matchedChoice && Array.isArray(matchedChoice.args) && matchedChoice.args.length > 0) {
        extraLaunchArgs.push(...matchedChoice.args);
      }
      continue;
    }

    if (matchedChoice && matchedChoice.set && Object.keys(matchedChoice.set).length > 0) {
      for (const [k, v] of Object.entries(matchedChoice.set)) {
        configWrites.set(k, { value: v, explicit: true, isLanguage: setting.id === 'language' });
      }
    } else if (setting.defaults && typeof setting.defaults === 'object') {
      for (const [k, v] of Object.entries(setting.defaults)) {
        if (!configWrites.has(k)) {
          configWrites.set(k, { value: v, explicit: false, isLanguage: setting.id === 'language' });
        }
      }
    }
  }

  if (configWrites.size === 0 || configsArr.length === 0) {
    return { writtenFiles, extraLaunchArgs };
  }

  for (const cfg of configsArr) {
    if (!cfg || !Array.isArray(cfg.file) || cfg.file.length === 0) continue;
    const chosenFile = cfg.file.find((f) => {
      if (!f?.path) return false;
      if (!f.ifPath) return true;
      const condPath = path.resolve(installDir, f.ifPath);
      return isPathInsideDir(installDir, condPath) && fs.existsSync(condPath);
    });
    if (!chosenFile) continue;

    const targetPath = path.resolve(installDir, chosenFile.path);
    if (!isPathInsideDir(installDir, targetPath)) continue;

    const fileExists = fs.existsSync(targetPath);
    if (cfg.format === 'ini') {
      let existingText = '';
      if (fileExists) {
        try {
          existingText = fs.readFileSync(targetPath, 'utf8');
        } catch {
          existingText = '';
        }
      }
      const changes = [];
      for (const [rawKey, entry] of configWrites.entries()) {
        const slashIdx = rawKey.indexOf('/');
        const section = slashIdx >= 0 ? rawKey.slice(0, slashIdx).trim() : '';
        const key = slashIdx >= 0 ? rawKey.slice(slashIdx + 1).trim() : rawKey.trim();
        if (!key) continue;
        const shouldApply =
          entry.explicit || !fileExists || (entry.isLanguage && !hasActiveIniKey(existingText, section, key));
        if (shouldApply) {
          changes.push({ section, key, value: entry.value });
        }
      }
      if (changes.length === 0) continue;

      const { nextText } = patchIniContent(existingText, changes);
      if (!fileExists || nextText !== existingText) {
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        const tmpPath = `${targetPath}.tmp`;
        fs.writeFileSync(tmpPath, nextText, 'utf8');
        try {
          fs.renameSync(tmpPath, targetPath);
        } catch {
          fs.writeFileSync(targetPath, nextText, 'utf8');
        }
        writtenFiles.push(targetPath);
      }
    } else if (cfg.format === 'json') {
      let existingObj = {};
      if (fileExists) {
        try {
          const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) existingObj = parsed;
        } catch {}
      }
      const changes = [];
      for (const [rawKey, entry] of configWrites.entries()) {
        const dotKey = rawKey.replace(/\//g, '.');
        const shouldApply =
          entry.explicit || !fileExists || (entry.isLanguage && !hasJsonPath(existingObj, dotKey));
        if (shouldApply) {
          changes.push({ key: dotKey, value: entry.value });
        }
      }
      if (changes.length === 0) continue;

      const { nextObj } = applyJsonConfigChanges(existingObj, changes);
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const payload = JSON.stringify(nextObj, null, 2);
      const tmpPath = `${targetPath}.tmp`;
      fs.writeFileSync(tmpPath, payload, 'utf8');
      try {
        fs.renameSync(tmpPath, targetPath);
      } catch {
        fs.writeFileSync(targetPath, payload, 'utf8');
      }
      writtenFiles.push(targetPath);
    }
  }

  return { writtenFiles, extraLaunchArgs };
}

function resolvePrepareInvocation(
  installDir,
  prepareSpec,
  userFiles = [],
  { hardwareProfile = null, selectedOptionIds = null } = {}
) {
  if (!prepareSpec || !Array.isArray(prepareSpec.program) || prepareSpec.program.length === 0) {
    return null;
  }

  let programPath = '';
  const winPreferred = [
    ...prepareSpec.program.filter((p) => /\.(cmd|bat|exe)$/i.test(p)),
    ...prepareSpec.program.filter((p) => !/\.(cmd|bat|exe|appimage|sh)$/i.test(p)),
  ];
  for (const rel of winPreferred) {
    const candidate = path.resolve(installDir, rel);
    if (isPathInsideDir(installDir, candidate) && fs.existsSync(candidate)) {
      programPath = candidate;
      break;
    }
  }
  if (!programPath) return null;

  const inputsMap = buildInputsMap(userFiles);
  const outArgs = expandArgTemplates(prepareSpec.args || [], inputsMap, installDir);
  const env = expandEnvTemplates(prepareSpec.env || {}, inputsMap, installDir);
  const selectedSet = Array.isArray(selectedOptionIds) ? new Set(selectedOptionIds.map(String)) : null;

  for (const opt of Array.isArray(prepareSpec.options) ? prepareSpec.options : []) {
    if (!opt) continue;
    const enabled = selectedSet
      ? selectedSet.has(String(opt.id || ''))
      : Boolean(opt.default) &&
        (!Array.isArray(opt.os) || opt.os.length === 0 || opt.os.includes('windows')) &&
        gpuMatchesRequirement(opt.gpu, hardwareProfile);
    if (!enabled) continue;
    for (const oa of Array.isArray(opt.args) ? opt.args : []) {
      const exp = expandTemplateString(oa, inputsMap, installDir);
      if (exp.ok && exp.value.trim()) outArgs.push(exp.value.trim());
    }
  }

  const timeoutSec =
    Number.isFinite(Number(prepareSpec.timeoutSec)) && Number(prepareSpec.timeoutSec) > 0
      ? Number(prepareSpec.timeoutSec)
      : 21600;
  const idleTimeoutSec =
    Number.isFinite(Number(prepareSpec.idleTimeoutSec)) && Number(prepareSpec.idleTimeoutSec) > 0
      ? Number(prepareSpec.idleTimeoutSec)
      : 1800;

  return {
    programPath,
    args: outArgs,
    env,
    timeoutMs: timeoutSec * 1000,
    idleTimeoutMs: idleTimeoutSec * 1000,
    isBatch: /\.(cmd|bat)$/i.test(programPath),
  };
}

function checkPrepareDone(installDir, prepareSpec) {
  const markers = Array.isArray(prepareSpec?.done) ? prepareSpec.done : [];
  if (markers.length === 0) return false;
  return markers.every((m) => {
    const rel = String(m || '').replace(/\{install\}|\{data\}/gi, '').replace(/^[\\/]+/, '');
    if (!rel) return false;
    const target = path.resolve(installDir, rel);
    return isPathInsideDir(installDir, target) && fs.existsSync(target);
  });
}

async function copyTreeWithProgress(srcDir, destDir, { signal, onProgress } = {}) {
  if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
  const files = [];
  let totalBytes = 0;

  const walk = async (curDir) => {
    if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
    const ents = await fs.promises.readdir(curDir, { withFileTypes: true });
    for (const ent of ents) {
      const full = path.join(curDir, ent.name);
      if (!isPathInsideDir(srcDir, full)) continue;
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        await walk(full);
      } else if (ent.isFile()) {
        try {
          const st = await fs.promises.stat(full);
          files.push({ src: full, rel: path.relative(srcDir, full), size: st.size });
          totalBytes += st.size;
        } catch {}
      }
    }
  };
  await walk(srcDir);

  await fs.promises.mkdir(destDir, { recursive: true });
  let copiedSoFar = 0;
  for (const item of files) {
    const target = path.join(destDir, item.rel);
    if (!isPathInsideDir(destDir, target)) continue;
    await copyFileWithProgress(item.src, target, {
      signal,
      onProgress: ({ copiedBytes }) => {
        if (!onProgress) return;
        const doneAll = copiedSoFar + copiedBytes;
        const percent = totalBytes > 0 ? Math.min(99, Math.round((doneAll / totalBytes) * 100)) : 50;
        onProgress({ copiedBytes: doneAll, totalBytes, percent, fileName: path.basename(item.src) });
      },
    });
    copiedSoFar += item.size;
  }
  if (onProgress) onProgress({ copiedBytes: totalBytes, totalBytes, percent: 100, fileName: path.basename(srcDir) });
}

async function extractRomFromArchiveSafe(archivePath, acceptedFormats = [], stagingParentDir, { sevenZipPath = '', signal } = {}) {
  const workDir = await fs.promises.mkdtemp(path.join(stagingParentDir, 'rom-arch-'));
  try {
    await extractArchiveSafe(archivePath, workDir, { sevenZipPath, signal });
    const extsSet = new Set(
      (Array.isArray(acceptedFormats) ? acceptedFormats : []).map((e) => String(e).toLowerCase()).filter(Boolean)
    );
    const candidates = [];
    const scan = async (dir) => {
      const ents = await fs.promises.readdir(dir, { withFileTypes: true });
      for (const ent of ents) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          await scan(full);
        } else if (ent.isFile()) {
          const ext = path.extname(ent.name).toLowerCase();
          if (extsSet.size > 0 ? extsSet.has(ext) : ROM_EXTENSIONS.has(ext)) {
            const st = await fs.promises.stat(full);
            candidates.push({ path: full, ext, size: st.size });
          }
        }
      }
    };
    await scan(workDir);
    if (candidates.length === 0) {
      throw new Error(`Tidak ditemukan file ROM yang cocok di dalam arsip ${path.basename(archivePath)}.`);
    }
    // Prefer .cue over .bin if both are present so multi-track PS1 cues keep companions
    candidates.sort((a, b) => {
      if (a.ext === '.cue' && b.ext !== '.cue') return -1;
      if (b.ext === '.cue' && a.ext !== '.cue') return 1;
      return b.size - a.size;
    });
    return {
      filePath: candidates[0].path,
      cleanup: () => fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {}),
    };
  } catch (err) {
    await fs.promises.rm(workDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

async function spawnInstallerSilent(cmd, args, { timeoutMs = 5 * 60 * 1000, signal } = {}) {
  await new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Instalasi dibatalkan.'));
    let settled = false;
    const child = spawn(cmd, args, { windowsHide: true, stdio: 'ignore' });

    const killTree = () => {
      try {
        if (child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        child.kill();
      } catch {}
    };

    const timer = setTimeout(() => {
      killTree();
      if (!settled) {
        settled = true;
        reject(new Error('Ekstraksi installer melebihi batas waktu.'));
      }
    }, timeoutMs);

    const onAbort = () => {
      killTree();
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('Instalasi dibatalkan.'));
      }
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (code === 0) resolve();
      else reject(new Error(`Installer gagal dijalankan (kode ${code}).`));
    });
  });
}

async function extractWindowsInstallerSafe(installerPath, destDir, { sevenZipPath = '', signal, onProgress } = {}) {
  if (signal?.aborted) throw new Error('Instalasi dibatalkan.');
  await fs.promises.mkdir(destDir, { recursive: true });
  const ext = path.extname(installerPath).toLowerCase();

  if (ext === '.msi') {
    const stageDir = await fs.promises.mkdtemp(path.join(path.dirname(destDir), '.unrendered-msi-'));
    try {
      await spawnInstallerSilent('msiexec.exe', ['/a', installerPath, '/qn', `TARGETDIR=${stageDir}`], { signal });
      const copiedMsi = path.join(stageDir, path.basename(installerPath));
      if (fs.existsSync(copiedMsi)) {
        await fs.promises.unlink(copiedMsi).catch(() => {});
      }
      await validateExtractedTreeAsync(stageDir, { signal });
      await moveOrMergeTreeAsync(stageDir, destDir, { signal });
      return;
    } finally {
      await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  // Try safe 7za extraction first (effective for NSIS and 7z SFX without executing setup code)
  const stageDir = await fs.promises.mkdtemp(path.join(path.dirname(destDir), '.unrendered-setup-'));
  try {
    try {
      await extractArchiveSafe(installerPath, stageDir, { sevenZipPath, signal });
      await fs.promises.rm(path.join(stageDir, '$PLUGINSDIR'), { recursive: true, force: true }).catch(() => {});
      const exes = await walkExeFilesAsync(stageDir, { maxDepth: 4, minSizeBytes: 1024 });
      const validExes = exes.filter((e) => !isBlacklistedExe(e.path) && !/unins\d*\.exe|uninstall/i.test(e.path));
      if (validExes.length > 0) {
        await moveOrMergeTreeAsync(stageDir, destDir, { signal });
        return;
      }
    } catch {
      // Fall through to signature detection
    }
  } finally {
    await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }

  // Inspect first 512 KB for InnoSetup / NSIS silent flags
  let headerSample = '';
  try {
    const fd = fs.openSync(installerPath, 'r');
    try {
      const buf = Buffer.alloc(512 * 1024);
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
      headerSample = buf.subarray(0, bytesRead).toString('latin1');
    } finally {
      fs.closeSync(fd);
    }
  } catch {}

  if (/Inno Setup|JR\.Inno\.Setup/i.test(headerSample)) {
    await spawnInstallerSilent(
      installerPath,
      ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', `/DIR=${path.resolve(destDir)}`],
      { signal }
    );
    return;
  }
  if (/Nullsoft\.Install\.System|NullsoftInst/i.test(headerSample)) {
    await spawnInstallerSilent(installerPath, ['/S', `/D=${path.resolve(destDir)}`], { signal });
    return;
  }

  // Not an installer container -> treat as standalone single-binary executable
  await copyFileWithProgress(installerPath, path.join(destDir, path.basename(installerPath)), { signal, onProgress });
}

async function runPrepareCommand(installDir, invocation, { signal, onProgress, idleTimeoutMs, maxTimeoutMs } = {}) {
  if (!invocation?.programPath) {
    throw new Error('Program build port tidak ditemukan.');
  }
  if (signal?.aborted) {
    throw new Error('Build port dibatalkan.');
  }

  appendSetupLog(
    installDir,
    `[PREPARE START] program="${invocation.programPath}" args=${JSON.stringify(invocation.args || [])}`
  );

  return new Promise((resolve, reject) => {
    let settled = false;
    let wrongInputMsg = '';
    let lastPercent = 0;
    let lastProgressEmitAt = 0;
    const tailLogs = [];
    const pushLog = (line, streamTag = 'OUT') => {
      const clean = String(line || '').trim();
      if (!clean) return;
      appendSetupLog(installDir, `[${streamTag}] ${clean}`);
      tailLogs.push(clean);
      if (tailLogs.length > 10) tailLogs.shift();
      if (onProgress && Date.now() - lastProgressEmitAt >= 2000) {
        lastProgressEmitAt = Date.now();
        onProgress({ percent: lastPercent, detail: clean.slice(0, 140) });
      }
    };

    const customEnv = invocation.env && Object.keys(invocation.env).length > 0 ? invocation.env : null;
    const spawnEnv = customEnv ? { ...process.env, ...customEnv } : process.env;

    const child = invocation.isBatch
      ? spawn('cmd.exe', ['/d', '/s', '/c', buildWindowsCmdLine(invocation.programPath, invocation.args)], {
          cwd: installDir,
          env: spawnEnv,
          windowsHide: true,
          windowsVerbatimArguments: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        })
      : spawn(invocation.programPath, invocation.args, {
          cwd: installDir,
          env: spawnEnv,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });

    const killTree = () => {
      try {
        if (child.pid) {
          spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        }
        child.kill();
      } catch {}
    };

    const hardMs =
      Number(maxTimeoutMs) > 0
        ? Number(maxTimeoutMs)
        : Number(invocation.timeoutMs) > 0
          ? Number(invocation.timeoutMs)
          : 21600 * 1000;
    const rawIdleMs =
      Number(idleTimeoutMs) > 0
        ? Number(idleTimeoutMs)
        : Number(invocation.idleTimeoutMs) > 0
          ? Number(invocation.idleTimeoutMs)
          : 1800 * 1000;
    const idleMs = Math.min(hardMs, rawIdleMs);

    let hardTimer = null;
    let idleTimer = null;
    const clearTimers = () => {
      if (hardTimer) {
        clearTimeout(hardTimer);
        hardTimer = null;
      }
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };
    const resetIdleTimer = () => {
      if (settled) return;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        clearTimers();
        killTree();
        if (!settled) {
          settled = true;
          if (signal) signal.removeEventListener('abort', onAbort);
          const logSuffix = tailLogs.length ? ` Log terakhir: ${tailLogs.slice(-2).join(' | ')}` : '';
          appendSetupLog(installDir, `[PREPARE TIMEOUT] Idle timeout setelah ${idleMs}ms.${logSuffix}`);
          reject(new Error(`Proses build port tidak menunjukkan aktivitas terlalu lama (kemungkinan hang).${logSuffix}`));
        }
      }, idleMs);
    };

    hardTimer = setTimeout(() => {
      clearTimers();
      killTree();
      if (!settled) {
        settled = true;
        if (signal) signal.removeEventListener('abort', onAbort);
        const logSuffix = tailLogs.length ? ` Log terakhir: ${tailLogs.slice(-2).join(' | ')}` : '';
        appendSetupLog(installDir, `[PREPARE TIMEOUT] Max timeout setelah ${hardMs}ms.${logSuffix}`);
        reject(new Error(`Proses build port melebihi batas waktu maksimum.${logSuffix}`));
      }
    }, hardMs);

    const onAbort = () => {
      clearTimers();
      killTree();
      if (!settled) {
        settled = true;
        appendSetupLog(installDir, '[PREPARE ABORTED] Build port dibatalkan.');
        reject(new Error('Build port dibatalkan.'));
      }
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    resetIdleTimer();

    let stdoutCarry = '';
    let stderrCarry = '';

    const handleLine = (line, streamTag = 'OUT') => {
      const trimmed = String(line || '').trim();
      if (!trimmed) return;
      const pm = trimmed.match(/^progress\s+([0-9]*\.?[0-9]+)(?:\s+(.*))?$/i);
      if (pm) {
        const frac = Number(pm[1]);
        const pct = Number.isFinite(frac) ? Math.min(100, Math.max(0, Math.round(frac * 100))) : 0;
        const detail = (pm[2] || '').trim() || 'Membangun game dari file legal...';
        appendSetupLog(installDir, `[PROGRESS ${pct}%] ${detail}`);
        lastPercent = pct;
        lastProgressEmitAt = Date.now();
        if (onProgress) onProgress({ percent: pct, detail });
        return;
      }
      const wm = trimmed.match(/^wrong-input\s+\S+\s+(.*)$/i);
      if (wm) {
        wrongInputMsg = (wm[1] || '').trim();
        pushLog(wrongInputMsg, 'WRONG-INPUT');
        return;
      }
      pushLog(trimmed, streamTag);
    };

    const consumeStream = (stream, isErr) => {
      if (!stream) return;
      stream.on('data', (chunk) => {
        resetIdleTimer();
        const text = String(chunk || '');
        const combined = (isErr ? stderrCarry : stdoutCarry) + text;
        const parts = combined.split(/\r?\n/);
        const tail = parts.pop() || '';
        if (isErr) stderrCarry = tail;
        else stdoutCarry = tail;
        for (const p of parts) handleLine(p, isErr ? 'ERR' : 'OUT');
      });
    };

    consumeStream(child.stdout, false);
    consumeStream(child.stderr, true);

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimers();
      if (signal) signal.removeEventListener('abort', onAbort);
      appendSetupLog(installDir, `[PREPARE ERROR] ${err?.message || err}`);
      reject(err);
    });

    child.on('close', (code) => {
      if (stdoutCarry) handleLine(stdoutCarry, 'OUT');
      if (stderrCarry) handleLine(stderrCarry, 'ERR');
      if (settled) return;
      settled = true;
      clearTimers();
      if (signal) signal.removeEventListener('abort', onAbort);
      appendSetupLog(installDir, `[PREPARE END] exitCode=${code}`);
      if (code === 0) {
        resolve({ ok: true, logs: tailLogs });
      } else {
        const msg = wrongInputMsg || tailLogs.slice(-3).join(' | ') || `kode ${code}`;
        reject(new Error(`Build port gagal: ${msg}`));
      }
    });
  });
}

function collectFallbackInputsFromGameFiles(installDir) {
  const dir = path.join(installDir, 'Game Files');
  if (!fs.existsSync(dir)) return [];
  try {
    const out = [];
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      const fp = path.join(dir, ent.name);
      const role = classifyUserFileFallback(fp);
      if (role) out.push({ inputId: role, filePath: fp });
    }
    return out;
  } catch {
    return [];
  }
}

async function installDecompPort({
  jobId = crypto.randomUUID(),
  plan,
  targetBaseDir,
  userFiles = [],
  cover = '',
  hero = '',
  metadata = null,
  hardwareProfile = null,
  localPackagePath = '',
  selectedPrepareOptions = null,
  selectedSettings = {},
  skipPrepare = false,
  forceRedownload = false,
  checkRuntimes = true,
  onProgress = () => {},
  fetchImpl = fetch,
  sevenZipPath = '',
  statfsImpl = fs.statfsSync,
} = {}) {
  const hasLocalPkg = Boolean(localPackagePath && String(localPackagePath).trim());
  if (hasLocalPkg && !fs.existsSync(localPackagePath)) {
    throw new Error('File paket lokal yang dipilih tidak ditemukan.');
  }
  if (!hasLocalPkg && (!plan || !plan.downloadUrl || !isAllowedDownloadUri(plan.downloadUrl))) {
    throw new Error('Plan instalasi tidak memiliki URL rilis Windows yang valid.');
  }
  if (!targetBaseDir) {
    throw new Error('Pilih folder instalasi port terlebih dahulu.');
  }

  const folderTitle = sanitizeDownloadFilename(plan?.title || plan?.repoKey || 'Decomp Port', 'Decomp Port');
  const installDir = path.join(path.resolve(targetBaseDir), folderTitle);
  const stagingDir = path.join(path.resolve(targetBaseDir), '.unrendered-staging', jobId);
  const controller = new AbortController();
  activeJobs.set(jobId, controller);
  const tempCleanups = [];

  const emit = (phase, extra = {}) => {
    onProgress({
      jobId,
      title: plan?.title || folderTitle,
      phase,
      percent: 0,
      ...extra,
    });
  };

  try {
    const assetFileName = hasLocalPkg
      ? sanitizeDownloadFilename(path.basename(localPackagePath), 'local-port.zip')
      : sanitizeDownloadFilename(plan.releaseAsset || 'port-release.zip', 'port-release.zip');
    const existingManifest = readPortManifest(installDir);
    const hasExtractedRelease = Boolean(
      !forceRedownload &&
        !hasLocalPkg &&
        existingManifest &&
        existingManifest.installedTag === plan.releaseTag &&
        fs.existsSync(installDir) &&
        (fs.existsSync(path.join(installDir, 'recomplauncher.json')) ||
          (existingManifest.executableRelPath &&
            fs.existsSync(path.join(installDir, existingManifest.executableRelPath))))
    );

    if (!hasExtractedRelease) {
      let sourcePackagePath = '';
      if (hasLocalPkg) {
        sourcePackagePath = localPackagePath;
        await fs.promises.mkdir(stagingDir, { recursive: true });
      } else {
        const romBytes = (Array.isArray(userFiles) ? userFiles : []).reduce((acc, f) => {
          try {
            if (!f?.filePath || !fs.existsSync(f.filePath)) return acc;
            const st = fs.statSync(f.filePath);
            return acc + (st.isFile() ? st.size : 0);
          } catch {
            return acc;
          }
        }, 0);
        const neededBytes = Math.ceil(((Number(plan.downloadSize) || 0) * 2.2 + romBytes) * 1.1);
        checkFreeDiskSpace(targetBaseDir, neededBytes, statfsImpl);

        await fs.promises.mkdir(stagingDir, { recursive: true });
        const downloadedArchive = path.join(stagingDir, assetFileName);

        emit('downloading', { percent: 0, detail: `Mengunduh ${assetFileName}...` });
        await downloadToFile(plan.downloadUrl, downloadedArchive, {
          signal: controller.signal,
          fetchImpl,
          onProgress: (p) => emit('downloading', { ...p, detail: `Mengunduh ${assetFileName}...` }),
        });

        if (plan.downloadDigest) {
          emit('verifying', { percent: 100, detail: 'Memverifikasi integritas SHA-256...' });
          const validHash = await verifyFileSha256(downloadedArchive, plan.downloadDigest, {
            signal: controller.signal,
          });
          if (!validHash) {
            throw new Error('Verifikasi SHA-256 gagal: file unduhan korup atau tidak sesuai.');
          }
        }
        sourcePackagePath = downloadedArchive;
      }

      if (existingManifest && existingManifest.installedTag) {
        emit('archiving', { percent: 100, detail: `Menyimpan cadangan versi ${existingManifest.installedTag}...` });
        archiveCurrentVersion(installDir, existingManifest.installedTag, existingManifest.placedUserFiles || []);
      }

      await fs.promises.mkdir(installDir, { recursive: true });
      const installMode = detectAssetInstallMode(assetFileName);
      if (installMode === 'archive') {
        emit('extracting', { percent: 50, detail: `Mengekstrak ${assetFileName}...` });
        await extractArchiveSafe(sourcePackagePath, installDir, {
          sevenZipPath,
          signal: controller.signal,
        });
      } else if (installMode === 'msi_installer' || installMode === 'exe_installer') {
        emit('extracting', { percent: 50, detail: `Memasang installer ${assetFileName}...` });
        await extractWindowsInstallerSafe(sourcePackagePath, installDir, {
          sevenZipPath,
          signal: controller.signal,
          onProgress: (p) => emit('extracting', { ...p, detail: `Menyalin ${assetFileName}...` }),
        });
      } else {
        emit('extracting', { percent: 50, detail: `Menyalin ${assetFileName}...` });
        await copyFileWithProgress(sourcePackagePath, path.join(installDir, assetFileName), {
          signal: controller.signal,
          onProgress: (p) => emit('extracting', { ...p, detail: `Menyalin ${assetFileName}...` }),
        });
      }
    } else {
      await fs.promises.mkdir(stagingDir, { recursive: true });
    }

    // Post-extraction auto-discovery: inspect extracted directory for recomplauncher.json & port-family markers
    const discovered = inspectExtractedPort(installDir);
    const diskManifest = discovered.diskManifest || null;
    const diskPrepare = diskManifest ? extractManifestPrepare(diskManifest) : null;
    const diskConfigSettings = diskManifest ? extractManifestConfigAndSettings(diskManifest) : null;
    const effectivePrepare = plan.prepare || diskPrepare;
    appendSetupLog(
      installDir,
      `[INSTALL] title="${plan.title || folderTitle}" tag="${plan.releaseTag || 'local'}" skipPrepare=${skipPrepare} diskManifest=${Boolean(diskManifest)} hasPrepare=${Boolean(effectivePrepare)} userFiles=${userFiles.length}`
    );
    const effectiveConfig =
      Array.isArray(plan.manifestConfig) && plan.manifestConfig.length > 0
        ? plan.manifestConfig
        : diskConfigSettings?.manifestConfig || [];
    const effectiveSettings =
      Array.isArray(plan.manifestSettings) && plan.manifestSettings.length > 0
        ? plan.manifestSettings
        : diskConfigSettings?.manifestSettings || [];
    const effectiveExeHint =
      plan.executableHint || (diskManifest ? resolveExeHintFromStart(diskManifest.start || {}, diskManifest) : '');
    const effectivePortableMarker = plan.portableMarker || discovered.portableMarker || '';

    const cfgResult = applyManifestConfigSettings(
      installDir,
      effectiveConfig,
      effectiveSettings,
      selectedSettings
    );

    if (effectivePortableMarker === 'portable.txt') {
      const markerPath = path.join(installDir, 'portable.txt');
      if (!fs.existsSync(markerPath)) {
        await fs.promises.writeFile(markerPath, '', 'utf8').catch(() => {});
      }
    }

    const effectiveInputsRaw =
      Array.isArray(userFiles) && userFiles.length > 0
        ? userFiles
        : collectFallbackInputsFromGameFiles(installDir);

    // Automatically unpack .zip/.7z user ROM archives when the port does not expect archives directly
    const resolvedInputs = [];
    for (const item of effectiveInputsRaw) {
      if (!item?.filePath || !fs.existsSync(item.filePath)) continue;
      let actualPath = item.filePath;
      const ext = path.extname(actualPath).toLowerCase();
      const acceptedLower = Array.isArray(item.acceptedFormats)
        ? item.acceptedFormats.map((e) => String(e).toLowerCase())
        : [];
      let st = null;
      try {
        st = fs.statSync(actualPath);
      } catch {}
      if (st?.isFile() && (ext === '.zip' || ext === '.7z') && !acceptedLower.includes(ext)) {
        emit('extracting', { percent: 60, detail: `Mengekstrak ROM dari ${path.basename(actualPath)}...` });
        const extracted = await extractRomFromArchiveSafe(actualPath, acceptedLower, stagingDir, {
          sevenZipPath,
          signal: controller.signal,
        });
        tempCleanups.push(extracted.cleanup);
        actualPath = extracted.filePath;
      }
      resolvedInputs.push({ ...item, filePath: actualPath });
    }

    const inputsMap = buildInputsMap(resolvedInputs);
    const rawLaunchArgs = [
      ...(Array.isArray(plan.launchArgs) && plan.launchArgs.length > 0
        ? plan.launchArgs
        : diskManifest
          ? sanitizeLaunchArgs(diskManifest.start?.args || diskManifest.args || [])
          : []),
      ...cfgResult.extraLaunchArgs,
    ];
    const effectiveLaunchArgs = expandArgTemplates(rawLaunchArgs, inputsMap, installDir);
    const effectiveLaunchEnv = expandEnvTemplates(
      {
        ...(discovered.launchEnv || {}),
        ...(plan.launchEnv || {}),
        ...(diskManifest?.start?.env || {}),
      },
      inputsMap,
      installDir
    );

    const placedUserFiles = Array.isArray(existingManifest?.placedUserFiles)
      ? [...existingManifest.placedUserFiles]
      : [];

    if (effectivePrepare && !skipPrepare) {
      const alreadyDone = checkPrepareDone(installDir, effectivePrepare);
      const missingReq = findMissingRequiredPrepareInputs(effectivePrepare, diskManifest, resolvedInputs);
      const invocation = resolvePrepareInvocation(installDir, effectivePrepare, resolvedInputs, {
        hardwareProfile,
        selectedOptionIds: selectedPrepareOptions,
      });

      if (!alreadyDone && invocation && resolvedInputs.length > 0) {
        if (missingReq.length > 0) {
          const desc = missingReq
            .map((m) => (m.formats.length > 0 ? `${m.label} (${m.formats.join(', ')})` : m.label))
            .join('; ');
          const errMsg = `File game wajib belum lengkap untuk build otomatis: ${desc}`;
          appendSetupLog(installDir, `[PREPARE BLOCKED] ${errMsg}`);
          throw new Error(errMsg);
        }
        emit('preparing', {
          percent: 1,
          detail: effectivePrepare.label || 'Membangun game dari ROM/file legal...',
        });
        await runPrepareCommand(installDir, invocation, {
          signal: controller.signal,
          onProgress: (p) => emit('preparing', p),
        });
        if (Array.isArray(effectivePrepare.done) && effectivePrepare.done.length > 0 && !checkPrepareDone(installDir, effectivePrepare)) {
          appendSetupLog(
            installDir,
            `[PREPARE INCOMPLETE] Proses selesai dengan exit 0 tetapi marker done tidak ditemukan di disk: ${JSON.stringify(effectivePrepare.done)}`
          );
        }
      } else if (!alreadyDone && resolvedInputs.length === 0) {
        appendSetupLog(installDir, '[PREPARE SKIPPED] Belum ada file game/dump yang dipilih user.');
      }
    } else if (resolvedInputs.length > 0 && !skipPrepare) {
      const filesToPlace = resolvedInputs.filter((item) => {
        if (item.howProvided === 'command_line') return false;
        if ((plan.installStrategy === 'in_app_wizard' || plan.installStrategy === 'manual') && item.howProvided === 'in_app_picker' && !item.destination) {
          return false;
        }
        return true;
      });

      if (filesToPlace.length > 0) {
        emit('placing-files', { percent: 0, detail: 'Menyalin file game/ROM legal...' });
      }
      for (const item of filesToPlace) {
        if (controller.signal.aborted) throw new Error('Instalasi dibatalkan.');
        if (!item?.filePath || !fs.existsSync(item.filePath)) continue;

        let srcStat;
        try {
          srcStat = fs.statSync(item.filePath);
        } catch {
          continue;
        }

        const rawSub = String(item.dropInto || discovered.defaultDropInto || 'Game Files').trim();
        const cleanSub = rawSub === '.' ? '' : rawSub.replace(/\\/g, '/').split('/').filter((p) => p && p !== '.' && p !== '..').join('/');
        const destSubDir = cleanSub ? path.join(installDir, cleanSub) : installDir;
        if (!isPathInsideDir(installDir, destSubDir) && destSubDir !== path.resolve(installDir)) {
          throw new Error('Lokasi drop file tidak valid.');
        }

        if (srcStat.isDirectory()) {
          const cleanDestRel = String(item.destination || '').trim();
          const folderTarget = cleanDestRel ? path.resolve(installDir, cleanDestRel) : destSubDir;
          if (!isPathInsideDir(installDir, folderTarget) && folderTarget !== path.resolve(installDir)) {
            throw new Error('Lokasi tujuan folder tidak valid.');
          }
          await copyTreeWithProgress(item.filePath, folderTarget, {
            signal: controller.signal,
            onProgress: ({ percent, fileName }) => {
              emit('placing-files', {
                percent,
                detail: `Menyalin folder data (${fileName})...`,
              });
            },
          });
          const relFolder = path.relative(installDir, folderTarget).replace(/\\/g, '/') || '.';
          if (!placedUserFiles.includes(relFolder)) placedUserFiles.push(relFolder);
          continue;
        }

        await fs.promises.mkdir(destSubDir, { recursive: true });
        const companions = findCueCompanionFiles(item.filePath);
        const cleanDestFileRel = String(item.destination || '').trim();

        const filesToCopy = [item.filePath, ...companions];
        for (let idx = 0; idx < filesToCopy.length; idx += 1) {
          const srcFile = filesToCopy[idx];
          const fileName = path.basename(srcFile);
          let destFile;
          if (idx === 0 && cleanDestFileRel) {
            destFile = path.resolve(installDir, cleanDestFileRel);
            if (!isPathInsideDir(installDir, destFile)) {
              throw new Error('Tujuan file tidak valid.');
            }
            await fs.promises.mkdir(path.dirname(destFile), { recursive: true });
          } else {
            destFile = path.join(destSubDir, fileName);
          }

          await copyFileWithProgress(srcFile, destFile, {
            signal: controller.signal,
            onProgress: ({ copiedBytes, totalBytes, percent }) => {
              const mbDone = Math.round(copiedBytes / (1024 * 1024));
              const mbTotal = Math.max(1, Math.round(totalBytes / (1024 * 1024)));
              emit('placing-files', {
                percent,
                detail: `Menyalin ${path.basename(destFile)} (${mbDone} / ${mbTotal} MB)...`,
              });
            },
          });
          const relPlaced = path.relative(installDir, destFile).replace(/\\/g, '/');
          if (!placedUserFiles.includes(relPlaced)) placedUserFiles.push(relPlaced);
        }
      }
    }

    emit('registering', { percent: 100, detail: 'Mendaftarkan ke Library...' });
    const executablePath = await resolvePortExecutable(installDir, effectiveExeHint);
    if (!executablePath) {
      throw new Error('File .exe port tidak ditemukan setelah ekstraksi.');
    }

    const executableRelPath = path.relative(installDir, executablePath).replace(/\\/g, '/');
    const resolvedStrategy = skipPrepare
      ? 'manual'
      : effectivePrepare
        ? 'prepare_command'
        : plan.installStrategy || 'place_files';
    const manifest = {
      schemaVersion: 2,
      repoKey: plan.repoKey || '',
      repoUrl: plan.repoUrl || '',
      title: plan.title || folderTitle,
      console: plan.console || 'PC Port',
      installedTag: plan.releaseTag || (hasLocalPkg ? 'local' : ''),
      releaseAsset: assetFileName,
      executableRelPath,
      launchArgs: effectiveLaunchArgs,
      launchEnv: effectiveLaunchEnv,
      installStrategy: resolvedStrategy,
      prepared: Boolean(effectivePrepare && checkPrepareDone(installDir, effectivePrepare)),
      modFolder: plan.modFolder || 'mods',
      saveHints: Array.isArray(plan.saveHints) ? plan.saveHints : [],
      placedUserFiles,
      modOrder: existingManifest?.modOrder || [],
      installedAt: existingManifest?.installedAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    writePortManifest(installDir, manifest);

    const icon = await getExeIconDataUrl(executablePath).catch(() => '');
    const gameEntry = migrateGameEntry({
      name: manifest.title,
      path: executablePath,
      launchType: 'exe',
      launchArgs: effectiveLaunchArgs.length > 0 ? effectiveLaunchArgs.join(' ') : '',
      launchEnv: effectiveLaunchEnv,
      installDir,
      processName: path.basename(executablePath),
      source: 'recomp',
      externalId: manifest.repoKey || installDir,
      icon,
      cover: cover || '',
      hero: hero || cover || '',
      tags: ['Decomp/Recomp', manifest.console].filter(Boolean),
      metadata: {
        genres: Array.isArray(metadata?.genres) && metadata.genres.length
          ? metadata.genres
          : ['Decomp / Recomp Port', manifest.console].filter(Boolean),
        released: metadata?.released || '',
        description:
          metadata?.description ||
          `PC Port (${manifest.console}) — Versi ${manifest.installedTag || 'latest'}`,
      },
    });

    const runtimeStatus = checkRuntimes
      ? await checkGameRuntimesLive(installDir, plan.requiredRuntimes || []).catch(() => ({ missing: [] }))
      : { missing: [] };

    emit('done', { percent: 100, detail: `${manifest.title} siap dimainkan!` });
    return {
      ok: true,
      installDir,
      executablePath,
      manifest,
      gameEntry,
      missingRuntimes: runtimeStatus.missing || [],
      installStrategy: resolvedStrategy,
    };
  } finally {
    activeJobs.delete(jobId);
    for (const fn of tempCleanups) {
      await fn().catch(() => {});
    }
    await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
  }
}

function registerActiveJob(jobId, controller) {
  if (jobId && controller) activeJobs.set(jobId, controller);
}

function unregisterActiveJob(jobId) {
  if (jobId) activeJobs.delete(jobId);
}

function cancelDecompInstall(jobId) {
  const ctrl = activeJobs.get(jobId);
  if (!ctrl) return { ok: false };
  ctrl.abort();
  activeJobs.delete(jobId);
  return { ok: true };
}

async function checkPortUpdates(games = [], { token = '', fetchImpl = fetch } = {}) {
  const results = [];
  for (const g of Array.isArray(games) ? games : []) {
    if (!g?.installDir) continue;
    const manifest = readPortManifest(g.installDir);
    if (!manifest || !manifest.repoUrl) continue;
    try {
      const latest = await fetchLatestReleaseTag(manifest.repoUrl, { token, fetchImpl });
      if (latest.tag && manifest.installedTag && latest.tag !== manifest.installedTag) {
        results.push({
          gameId: g.id,
          title: g.name,
          installDir: g.installDir,
          repoUrl: manifest.repoUrl,
          currentTag: manifest.installedTag,
          latestTag: latest.tag,
        });
      }
    } catch {
      // ignore individual network failures
    }
  }
  return results;
}

module.exports = {
  MANIFEST_NAME,
  SETUP_LOG_NAME,
  VERSIONS_DIR,
  MAX_KEPT_VERSIONS,
  appendSetupLog,
  resolve7zaPath,
  verifyFileSha256,
  copyFileWithProgress,
  copyTreeWithProgress,
  extractRomFromArchiveSafe,
  extractWindowsInstallerSafe,
  resolvePortExecutable,
  findCueCompanionFiles,
  readPortManifest,
  writePortManifest,
  extractArchiveSafe,
  buildWindowsCmdLine,
  buildInputsMap,
  expandArgTemplates,
  expandEnvTemplates,
  findMissingRequiredPrepareInputs,
  applyManifestConfigSettings,
  resolvePrepareInvocation,
  checkPrepareDone,
  runPrepareCommand,
  listPortVersions,
  archiveCurrentVersion,
  rollbackPortVersion,
  installDecompPort,
  registerActiveJob,
  unregisterActiveJob,
  cancelDecompInstall,
  checkPortUpdates,
};
