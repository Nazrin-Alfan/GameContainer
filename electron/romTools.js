const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { spawn } = require('node:child_process');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { isAllowedDownloadUri, sanitizeDownloadFilename } = require('./utils');
const {
  resolve7zaPath,
  extractArchiveSafe,
  copyFileWithProgress,
} = require('./decompSetup');

const TOOL_BINARIES = {
  nstool: {
    id: 'nstool',
    exeName: 'nstool.exe',
    archiveType: 'zip',
    url: 'https://github.com/jakcron/nstool/releases/download/v1.9.2/nstool-v1.9.2-win_x64.zip',
  },
  nsz: {
    id: 'nsz',
    exeName: 'nsz-cli-windows-x64.exe',
    archiveType: 'exe',
    url: 'https://github.com/nicoboss/nsz/releases/download/5.0.0/nsz-cli-windows-x64.exe',
  },
  innoextract: {
    id: 'innoextract',
    exeName: 'innoextract.exe',
    archiveType: 'zip',
    url: 'https://github.com/dscharrer/innoextract/releases/download/1.9/innoextract-1.9-windows.zip',
  },
};

const SWITCH_CONTAINER_EXTS = new Set(['.xci', '.nsp', '.nsz', '.xcz']);
const LIKELY_SWITCH_UPDATE_RE = /\[upd\]|\bupdate\b|0100[0-9a-f]{8}800|\bv[1-9]\d{4,}\b/i;
const PE_SECTION_ARTIFACT_RE =
  /^(?:\.(?:text|rdata|data|pdata|rsrc|reloc|bss|idata|edata|tls|rodata|debug|eh_frame|gfids|00cfg|didat|crt|sxdata)|certificate|header|\$pluginsdir)$/i;
const CHUNK_BYTES = 4 * 1024 * 1024;
const NUP_HEADER_SIZE = 0x80;
const NUP_PKG_RECORD_SIZE = 0x40;
const NUP_DIR_RECORD_SIZE = 0x18;
const NUP_FILE_RECORD_SIZE = 0x50;
const NUP_ZSTD_THRESHOLD = 64 * 1024 * 1024;

function isPathInsideDir(parentDir, targetPath) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

function align16(n) {
  const rem = n % 16;
  return rem === 0 ? n : n + (16 - rem);
}

function resolveToolsDir(explicitToolsDir = '') {
  if (explicitToolsDir) return path.resolve(explicitToolsDir);
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') {
      return path.join(app.getPath('userData'), 'tools');
    }
  } catch {}
  return path.join(os.tmpdir(), 'unrendered-tools');
}

function resolveSwitchKeysPath(explicitKeysPath = '', sharedKeys = {}) {
  const candidates = [
    explicitKeysPath,
    sharedKeys && typeof sharedKeys === 'object' ? sharedKeys['switch.prod-keys'] : '',
    path.join(os.homedir(), '.switch', 'prod.keys'),
  ];
  for (const p of candidates) {
    if (p && typeof p === 'string' && fs.existsSync(p)) {
      try {
        if (fs.statSync(p).isFile()) return path.resolve(p);
      } catch {}
    }
  }
  return '';
}

function findExeRecursive(rootDir, exeNameLower, maxDepth = 3) {
  if (!rootDir || !fs.existsSync(rootDir)) return '';
  const walk = (dir, depth) => {
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return '';
    }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (ent.isFile() && ent.name.toLowerCase() === exeNameLower) return full;
      if (ent.isDirectory() && depth < maxDepth) {
        const hit = walk(full, depth + 1);
        if (hit) return hit;
      }
    }
    return '';
  };
  return walk(rootDir, 0);
}

function findChdmanBinary({ toolsDir = '' } = {}) {
  const resolvedRoot = resolveToolsDir(toolsDir);
  const localHit = findExeRecursive(path.join(resolvedRoot, 'chdman'), 'chdman.exe', 2);
  if (localHit) return localHit;
  const pathDirs = String(process.env.PATH || '').split(path.delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    const candidate = path.join(dir, 'chdman.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return '';
}

async function ensureToolBinary(
  toolId,
  { toolsDir = '', fetchImpl = fetch, sevenZipPath = '', onProgress = () => {}, signal } = {}
) {
  const spec = TOOL_BINARIES[toolId];
  if (!spec) throw new Error(`Tool tidak dikenal: ${toolId}`);
  const rootDir = resolveToolsDir(toolsDir);
  const toolDir = path.join(rootDir, spec.id);
  const cachedExe = findExeRecursive(toolDir, spec.exeName.toLowerCase(), 2);
  if (cachedExe && fs.existsSync(cachedExe)) return cachedExe;

  if (!isAllowedDownloadUri(spec.url)) {
    throw new Error(`URL unduhan tool tidak valid: ${spec.url}`);
  }
  if (signal?.aborted) throw new Error('Build port dibatalkan.');

  await fs.promises.mkdir(toolDir, { recursive: true });
  onProgress({ phase: 'downloading', percent: 5, detail: `Mengunduh tool ${spec.id}...` });

  const resp = await fetchImpl(spec.url, {
    headers: { 'User-Agent': 'UNRENDERED-Launcher' },
    signal,
  });
  if (!resp?.ok || !resp.body) {
    throw new Error(`Gagal mengunduh tool ${spec.id} (HTTP ${resp?.status || 'ERR'}).`);
  }

  const totalBytes = Number(resp.headers?.get?.('content-length')) || 0;
  const downloadTarget =
    spec.archiveType === 'exe'
      ? path.join(toolDir, spec.exeName)
      : path.join(toolDir, `${spec.id}-download.${spec.archiveType}`);

  let downloadedBytes = 0;
  const nodeStream = Readable.fromWeb(resp.body);
  nodeStream.on('data', (chunk) => {
    downloadedBytes += chunk.length;
    if (totalBytes > 0) {
      const pct = Math.min(95, Math.max(5, Math.round((downloadedBytes / totalBytes) * 90) + 5));
      onProgress({ phase: 'downloading', percent: pct, detail: `Mengunduh ${spec.id} (${pct}%)...` });
    }
  });

  const tmpFile = `${downloadTarget}.part`;
  try {
    await pipeline(nodeStream, fs.createWriteStream(tmpFile));
    await fs.promises.rename(tmpFile, downloadTarget);
  } catch (err) {
    await fs.promises.unlink(tmpFile).catch(() => {});
    throw err;
  }

  if (spec.archiveType === 'exe') {
    onProgress({ phase: 'downloading', percent: 100, detail: `Tool ${spec.id} siap.` });
    return downloadTarget;
  }

  try {
    onProgress({ phase: 'extracting', percent: 60, detail: `Mengekstrak tool ${spec.id}...` });
    await extractArchiveSafe(downloadTarget, toolDir, {
      sevenZipPath: resolve7zaPath(sevenZipPath),
      signal,
    });
  } finally {
    await fs.promises.unlink(downloadTarget).catch(() => {});
  }

  const exePath = findExeRecursive(toolDir, spec.exeName.toLowerCase(), 2);
  if (!exePath) {
    throw new Error(`${spec.exeName} tidak ditemukan setelah mengekstrak ${spec.id}.`);
  }
  onProgress({ phase: 'extracting', percent: 100, detail: `Tool ${spec.id} siap.` });
  return exePath;
}

function getAiToolbeltStatus({ toolsDir = '', sharedKeys = {} } = {}) {
  const rootDir = resolveToolsDir(toolsDir);
  const nstoolPath = findExeRecursive(path.join(rootDir, 'nstool'), 'nstool.exe', 2);
  const nszPath = findExeRecursive(path.join(rootDir, 'nsz'), 'nsz-cli-windows-x64.exe', 2);
  const innoextractPath = findExeRecursive(path.join(rootDir, 'innoextract'), 'innoextract.exe', 2);
  const chdmanPath = findChdmanBinary({ toolsDir: rootDir });
  const keysPath = resolveSwitchKeysPath('', sharedKeys);
  return {
    toolsDir: rootDir,
    hasSwitchProdKeys: Boolean(keysPath),
    switchProdKeysPath: keysPath,
    tools: {
      extract_switch_rom: {
        ready: Boolean(nstoolPath),
        autoInstallable: true,
        supports: ['.xci', '.nsp', '.nsz', '.xcz'],
      },
      pack_nup: {
        ready: true,
        builtIn: true,
        supportsCompression: ['none', 'zstd'],
      },
      unpack_nup: {
        ready: true,
        builtIn: true,
      },
      convert_n64_rom: {
        ready: true,
        builtIn: true,
        supports: ['.v64', '.n64', '.z64'],
      },
      extract_archive: {
        ready: true,
        builtIn: true,
        innoextractReady: Boolean(innoextractPath),
        innoextractAutoInstallable: true,
        supports: ['.zip', '.7z', '.rar', '.iso', '.exe (SFX/NSIS/Inno Setup)'],
      },
      extract_chd: {
        ready: Boolean(chdmanPath),
        autoInstallable: false,
      },
    },
  };
}

function runToolProcess(exePath, args = [], { cwd, signal, idleTimeoutMs = 1800 * 1000, onLine, spawnImpl = spawn } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Build port dibatalkan.'));
    let settled = false;
    const stdoutLines = [];
    const stderrLines = [];
    const child = spawnImpl(exePath, args, {
      cwd: cwd || path.dirname(exePath),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const killTree = () => {
      try {
        if (child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
        child.kill();
      } catch {}
    };

    let idleTimer = null;
    const clearIdle = () => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };
    const resetIdle = () => {
      if (settled) return;
      clearIdle();
      idleTimer = setTimeout(() => {
        killTree();
        if (!settled) {
          settled = true;
          if (signal) signal.removeEventListener('abort', onAbort);
          reject(new Error(`Tool ${path.basename(exePath)} tidak merespons terlalu lama.`));
        }
      }, idleTimeoutMs);
    };

    const onAbort = () => {
      clearIdle();
      killTree();
      if (!settled) {
        settled = true;
        reject(new Error('Build port dibatalkan.'));
      }
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    resetIdle();

    let carryOut = '';
    let carryErr = '';
    const consume = (stream, isErr) => {
      if (!stream) return;
      stream.on('data', (chunk) => {
        resetIdle();
        const combined = (isErr ? carryErr : carryOut) + String(chunk || '');
        const parts = combined.split(/\r?\n/);
        const tail = parts.pop() || '';
        if (isErr) carryErr = tail;
        else carryOut = tail;
        for (const raw of parts) {
          const clean = raw.trim();
          if (!clean) continue;
          const bucket = isErr ? stderrLines : stdoutLines;
          bucket.push(clean);
          if (bucket.length > 250) bucket.shift();
          if (onLine) onLine(clean, isErr);
        }
      });
    };
    consume(child.stdout, false);
    consume(child.stderr, true);

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearIdle();
      if (signal) signal.removeEventListener('abort', onAbort);
      reject(err);
    });
    child.on('close', (code) => {
      if (carryOut.trim()) stdoutLines.push(carryOut.trim());
      if (carryErr.trim()) stderrLines.push(carryErr.trim());
      if (settled) return;
      settled = true;
      clearIdle();
      if (signal) signal.removeEventListener('abort', onAbort);
      if (code === 0) {
        resolve({ stdout: stdoutLines.join('\n'), stderr: stderrLines.join('\n') });
      } else {
        const msg = [...stderrLines, ...stdoutLines].slice(-4).join(' | ') || `kode ${code}`;
        reject(new Error(`${path.basename(exePath)} gagal: ${msg}`));
      }
    });
  });
}

function parseNstoolNcaInfo(stdoutText = '') {
  const txt = String(stdoutText || '');
  const ctMatch = txt.match(/Content Type:\s*(\w+)/i);
  const contentType = ctMatch ? ctMatch[1] : '';
  const hasBktr = /\bBKTR\b|Patch\s*\(/i.test(txt);

  let exefsPartIndex = -1;
  let romfsPartIndex = -1;
  let curPart = -1;
  for (const line of txt.split(/\r?\n/)) {
    const pm = line.match(/Partition\s*#?(\d+)/i);
    if (pm) {
      curPart = Number(pm[1]);
      continue;
    }
    if (curPart >= 0) {
      if (/PartitionFs|PFS0|ExeFS/i.test(line) && exefsPartIndex < 0) exefsPartIndex = curPart;
      else if (/RomFs/i.test(line) && romfsPartIndex < 0) romfsPartIndex = curPart;
    }
  }
  return {
    contentType,
    isProgram: /^Program$/i.test(contentType),
    hasBktr,
    exefsPartIndex: exefsPartIndex >= 0 ? exefsPartIndex : 0,
    romfsPartIndex: romfsPartIndex >= 0 ? romfsPartIndex : 1,
  };
}

function walkFilesByExt(rootDir, extsSet) {
  const out = [];
  if (!rootDir || !fs.existsSync(rootDir)) return out;
  const walk = (dir) => {
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && extsSet.has(path.extname(ent.name).toLowerCase())) {
        try {
          const st = fs.statSync(full);
          out.push({ path: full, size: st.size, name: ent.name });
        } catch {}
      }
    }
  };
  walk(rootDir);
  return out;
}

function resolveFileFromPathOrDir(inputPath, extSet, label = 'file') {
  if (!inputPath || !fs.existsSync(inputPath)) return inputPath;
  const st = fs.statSync(inputPath);
  if (!st.isDirectory()) return inputPath;
  const hits = walkFilesByExt(inputPath, extSet).sort((a, b) => b.size - a.size);
  if (hits.length === 0) {
    throw new Error(`Tidak ditemukan file ${label} di dalam folder sumber.`);
  }
  return hits[0].path;
}

function resolveSwitchInputsFromDir(dirPath) {
  const all = walkFilesByExt(dirPath, SWITCH_CONTAINER_EXTS).sort((a, b) => b.size - a.size);
  if (all.length === 0) return { basePath: '', updatePath: '' };
  const updates = all.filter((f) => LIKELY_SWITCH_UPDATE_RE.test(path.basename(f.path)));
  const bases = all.filter((f) => !LIKELY_SWITCH_UPDATE_RE.test(path.basename(f.path)));
  const basePath = bases[0]?.path || all[0]?.path || '';
  const updatePath = updates.find((u) => u.path !== basePath)?.path || '';
  return { basePath, updatePath };
}

function readFileHeaderSample(filePath, maxBytes = 512 * 1024) {
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.alloc(maxBytes);
      const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
      return buf.subarray(0, bytesRead).toString('latin1');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

async function decompressSwitchContainerIfNeeded(
  filePath,
  stagingDir,
  { toolsDir, fetchImpl, sevenZipPath, spawnImpl, onProgress, signal }
) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext !== '.nsz' && ext !== '.xcz') return filePath;

  const nszExe = await ensureToolBinary('nsz', { toolsDir, fetchImpl, sevenZipPath, onProgress, signal });
  const outSub = await fs.promises.mkdtemp(path.join(stagingDir, 'nsz-dec-'));
  onProgress({ phase: 'extracting', percent: 15, detail: `Mendekompresi ${path.basename(filePath)}...` });
  await runToolProcess(nszExe, ['-D', '-o', outSub, filePath], {
    cwd: outSub,
    signal,
    spawnImpl,
    onLine: (line) => onProgress({ phase: 'extracting', percent: 25, detail: line.slice(0, 120) }),
  });

  const targetExts = new Set(['.nsp', '.xci']);
  const decompressed = walkFilesByExt(outSub, targetExts).sort((a, b) => b.size - a.size);
  if (decompressed.length === 0) {
    throw new Error(`Dekompresi ${path.basename(filePath)} tidak menghasilkan file .nsp atau .xci.`);
  }
  return decompressed[0].path;
}

async function extractSwitchContainerFiles(
  nstoolExe,
  keysPath,
  containerPath,
  destDir,
  { signal, spawnImpl, onProgress, label = 'base' }
) {
  const ext = path.extname(containerPath).toLowerCase();
  await fs.promises.mkdir(destDir, { recursive: true });
  const flag = ext === '.xci' ? '--secure' : '--fsdir';
  onProgress({
    phase: 'extracting',
    percent: label === 'update' ? 50 : 35,
    detail: `Membongkar kontainer ${path.basename(containerPath)}...`,
  });
  await runToolProcess(nstoolExe, ['-k', keysPath, flag, destDir, containerPath], {
    cwd: destDir,
    signal,
    spawnImpl,
  });
  const ncas = walkFilesByExt(destDir, new Set(['.nca']));
  const tiks = walkFilesByExt(destDir, new Set(['.tik'])).map((t) => t.path);
  return { ncas, tiks };
}

async function moveDirCleanAsync(srcDir, destDir) {
  await fs.promises.rm(destDir, { recursive: true, force: true }).catch(() => {});
  await fs.promises.mkdir(path.dirname(destDir), { recursive: true });
  try {
    await fs.promises.rename(srcDir, destDir);
  } catch (err) {
    if (err?.code === 'EXDEV' || err?.code === 'EPERM' || err?.code === 'EACCES') {
      await fs.promises.cp(srcDir, destDir, { recursive: true, force: true });
      await fs.promises.rm(srcDir, { recursive: true, force: true }).catch(() => {});
    } else {
      throw err;
    }
  }
}

async function extractSwitchRomToDir({
  sourcePath,
  updatePath = '',
  keysPath = '',
  sharedKeys = {},
  outputDir,
  toolsDir = '',
  fetchImpl = fetch,
  sevenZipPath = '',
  spawnImpl = spawn,
  onProgress = () => {},
  signal,
} = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('File XCI/NSP sumber tidak ditemukan.');
  }
  const resolvedKeys = resolveSwitchKeysPath(keysPath, sharedKeys);
  if (!resolvedKeys) {
    throw new Error(
      'File prod.keys Switch tidak ditemukan. Pilih file prod.keys di Mode AI atau simpan di Pengaturan.'
    );
  }
  if (!outputDir) throw new Error('Folder tujuan ekstraksi Switch ROM tidak ditentukan.');
  if (signal?.aborted) throw new Error('Build port dibatalkan.');

  const resolvedOut = path.resolve(outputDir);
  await fs.promises.mkdir(resolvedOut, { recursive: true });
  let effectiveSource = sourcePath;
  let effectiveUpdate = updatePath;
  if (fs.statSync(effectiveSource).isDirectory()) {
    const hit = resolveSwitchInputsFromDir(effectiveSource);
    if (!hit.basePath) {
      throw new Error('Tidak ditemukan file .xci/.nsp/.nsz/.xcz di dalam folder sumber.');
    }
    effectiveSource = hit.basePath;
    if (!effectiveUpdate && hit.updatePath) {
      effectiveUpdate = hit.updatePath;
    }
  }
  if (effectiveUpdate && fs.existsSync(effectiveUpdate) && fs.statSync(effectiveUpdate).isDirectory()) {
    effectiveUpdate = resolveFileFromPathOrDir(effectiveUpdate, SWITCH_CONTAINER_EXTS, '.xci/.nsp/.nsz/.xcz');
  }

  const stagingDir = await fs.promises.mkdtemp(path.join(path.dirname(resolvedOut), '.unrendered-sw-extract-'));

  try {
    const nstoolExe = await ensureToolBinary('nstool', { toolsDir, fetchImpl, sevenZipPath, onProgress, signal });
    const baseContainer = await decompressSwitchContainerIfNeeded(effectiveSource, stagingDir, {
      toolsDir,
      fetchImpl,
      sevenZipPath,
      spawnImpl,
      onProgress,
      signal,
    });

    const baseExtractDir = path.join(stagingDir, 'base-container');
    const baseContents = await extractSwitchContainerFiles(nstoolExe, resolvedKeys, baseContainer, baseExtractDir, {
      signal,
      spawnImpl,
      onProgress,
      label: 'base',
    });

    let allNcas = [...baseContents.ncas];
    const allTiks = [...baseContents.tiks];

    if (effectiveUpdate && fs.existsSync(effectiveUpdate)) {
      const updContainer = await decompressSwitchContainerIfNeeded(effectiveUpdate, stagingDir, {
        toolsDir,
        fetchImpl,
        sevenZipPath,
        spawnImpl,
        onProgress,
        signal,
      });
      const updExtractDir = path.join(stagingDir, 'update-container');
      const updContents = await extractSwitchContainerFiles(nstoolExe, resolvedKeys, updContainer, updExtractDir, {
        signal,
        spawnImpl,
        onProgress,
        label: 'update',
      });
      allNcas = [...allNcas, ...updContents.ncas];
      allTiks.push(...updContents.tiks);
    }

    if (allNcas.length === 0) {
      throw new Error(`Tidak ditemukan partisi NCA di dalam ${path.basename(effectiveSource)}.`);
    }

    const tikArgs = allTiks.slice(0, 8).flatMap((t) => ['--tik', t]);
    const inspected = [];
    for (const nca of allNcas) {
      const infoRes = await runToolProcess(nstoolExe, ['-k', resolvedKeys, ...tikArgs, nca.path], {
        cwd: stagingDir,
        signal,
        spawnImpl,
      });
      inspected.push({ ...nca, info: parseNstoolNcaInfo(infoRes.stdout) });
    }

    const programNcas = inspected.filter((n) => n.info.isProgram).sort((a, b) => b.size - a.size);
    const nonPatchPrograms = programNcas.filter((n) => !n.info.hasBktr);
    const patchPrograms = programNcas.filter((n) => n.info.hasBktr);

    const baseProgram = nonPatchPrograms[0] || programNcas[0];
    const patchProgram = patchPrograms[0] || (nonPatchPrograms.length > 1 ? nonPatchPrograms[1] : null);
    const targetProgram = patchProgram && patchProgram.path !== baseProgram?.path ? patchProgram : baseProgram;

    if (!targetProgram) {
      throw new Error('NCA Program utama tidak ditemukan. Pastikan prod.keys sesuai dengan versi game.');
    }

    const stageExefs = path.join(stagingDir, 'out-exefs');
    const stageRomfs = path.join(stagingDir, 'out-romfs');
    await fs.promises.mkdir(stageExefs, { recursive: true });
    await fs.promises.mkdir(stageRomfs, { recursive: true });

    const extractArgs = ['-k', resolvedKeys, ...tikArgs];
    if (patchProgram && baseProgram && patchProgram.path !== baseProgram.path) {
      extractArgs.push('--basenca', baseProgram.path);
    }
    extractArgs.push(
      `--part${targetProgram.info.exefsPartIndex}`,
      stageExefs,
      `--part${targetProgram.info.romfsPartIndex}`,
      stageRomfs,
      targetProgram.path
    );

    onProgress({ phase: 'extracting', percent: 70, detail: 'Mengekstrak exefs & romfs dengan nstool...' });
    await runToolProcess(nstoolExe, extractArgs, {
      cwd: stagingDir,
      signal,
      spawnImpl,
      onLine: (line) => onProgress({ phase: 'extracting', percent: 85, detail: line.slice(0, 120) }),
    });

    const hasExefs = fs.existsSync(stageExefs) && fs.readdirSync(stageExefs).length > 0;
    const hasRomfs = fs.existsSync(stageRomfs) && fs.readdirSync(stageRomfs).length > 0;
    if (!hasExefs && !hasRomfs) {
      throw new Error('Ekstraksi selesai tetapi folder exefs/romfs kosong. Periksa kecocokan prod.keys atau update ROM.');
    }

    const exefsDir = path.join(resolvedOut, 'exefs');
    const romfsDir = path.join(resolvedOut, 'romfs');
    await moveDirCleanAsync(stageExefs, exefsDir);
    await moveDirCleanAsync(stageRomfs, romfsDir);

    onProgress({ phase: 'extracting', percent: 100, detail: 'Ekstraksi exefs & romfs Switch selesai.' });
    return {
      ok: true,
      outputDir: resolvedOut,
      hasExefs,
      hasRomfs,
      hasMain: fs.existsSync(path.join(exefsDir, 'main')),
    };
  } finally {
    await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
  }
}

function writeUInt64LENum(buf, offset, value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  const lo = n >>> 0;
  const hi = Math.floor(n / 0x100000000) >>> 0;
  buf.writeUInt32LE(lo, offset);
  buf.writeUInt32LE(hi, offset + 4);
}

function readUInt64LENum(buf, offset) {
  const lo = buf.readUInt32LE(offset);
  const hi = buf.readUInt32LE(offset + 4);
  return hi * 0x100000000 + lo;
}

function parseNpdmTitleId(npdmBuf) {
  if (!Buffer.isBuffer(npdmBuf) || npdmBuf.length < 0x80) return Buffer.alloc(8);
  if (npdmBuf.toString('ascii', 0, 4) !== 'META') return Buffer.alloc(8);
  const aci0Offset = npdmBuf.readUInt32LE(0x70);
  const aci0Size = npdmBuf.readUInt32LE(0x74);
  if (aci0Offset < 0x80 || aci0Size < 0x20 || aci0Offset + 0x20 > npdmBuf.length) return Buffer.alloc(8);
  if (npdmBuf.toString('ascii', aci0Offset, aci0Offset + 4) !== 'ACI0') return Buffer.alloc(8);
  return Buffer.from(npdmBuf.subarray(aci0Offset + 0x10, aci0Offset + 0x18));
}

function formatTitleIdHexLE(buf8) {
  if (!Buffer.isBuffer(buf8) || buf8.length < 8) return '0000000000000000';
  return Buffer.from(buf8.subarray(0, 8)).reverse().toString('hex');
}

function parseMainBuildId(mainBuf) {
  if (!Buffer.isBuffer(mainBuf) || mainBuf.length < 0x60) return null;
  const magic = mainBuf.toString('ascii', 0, 4);
  if (magic !== 'NSO0' && magic !== 'NRO0') return null;
  return Buffer.from(mainBuf.subarray(0x40, 0x60));
}

function utf8Compare(a, b) {
  return Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function locatePackageContentRoot(rootDir) {
  const hasDirect = fs.existsSync(path.join(rootDir, 'exefs')) || fs.existsSync(path.join(rootDir, 'romfs'));
  if (hasDirect) return rootDir;
  const baseSub = path.join(rootDir, 'base');
  if (fs.existsSync(baseSub)) return baseSub;
  return rootDir;
}

function buildDirectoryTreeForNup(contentRoot) {
  const dirs = [];
  const files = [];
  const childrenMap = []; // dirIndex -> [{ isDir, idx, name }]

  const addDir = (name) => {
    const idx = dirs.length;
    dirs.push({ name, firstChild: 0, childCount: 0 });
    childrenMap.push([]);
    return idx;
  };

  const rootDirIdx = addDir('');
  let exefsDirIdx = 0xffffffff;
  let romfsDirIdx = 0xffffffff;

  const walk = (absDir, dirIdx, isTopLevel) => {
    const ents = fs
      .readdirSync(absDir, { withFileTypes: true })
      .filter((e) => !e.isSymbolicLink())
      .filter((e) => !(e.isFile() && /\.listing$/i.test(e.name)))
      .sort((a, b) => utf8Compare(a.name, b.name));

    for (const ent of ents) {
      const full = path.join(absDir, ent.name);
      if (!isPathInsideDir(contentRoot, full)) continue;
      if (ent.isDirectory()) {
        const subIdx = addDir(ent.name);
        if (isTopLevel && ent.name === 'exefs') exefsDirIdx = subIdx;
        if (isTopLevel && ent.name === 'romfs') romfsDirIdx = subIdx;
        childrenMap[dirIdx].push({ isDir: true, idx: subIdx, name: ent.name });
        walk(full, subIdx, false);
      } else if (ent.isFile()) {
        const st = fs.statSync(full);
        const fIdx = files.length;
        files.push({
          name: ent.name,
          absPath: full,
          size: st.size,
          numSize: st.size,
          extentOffset: 0,
          extentSize: 0,
          sha256: Buffer.alloc(32),
          codec: 0,
        });
        childrenMap[dirIdx].push({ isDir: false, idx: fIdx, name: ent.name });
      }
    }
  };

  walk(contentRoot, rootDirIdx, true);

  const dirCount = dirs.length;
  const children = [];
  for (let d = 0; d < dirCount; d += 1) {
    const items = childrenMap[d].sort((a, b) => utf8Compare(a.name, b.name));
    dirs[d].firstChild = children.length;
    dirs[d].childCount = items.length;
    for (const it of items) {
      children.push(it.isDir ? it.idx : dirCount + it.idx);
    }
  }

  return { dirs, files, children, rootDirIdx, exefsDirIdx, romfsDirIdx };
}

function buildPackageMetaBlock(contentRoot, { titleName = '' } = {}) {
  const tlvs = [];
  const pushTlv = (type, payloadBuf) => {
    if (!payloadBuf || payloadBuf.length === 0) return;
    const rec = Buffer.alloc(8 + payloadBuf.length);
    rec.writeUInt16LE(type, 0);
    rec.writeUInt16LE(0, 2);
    rec.writeUInt32LE(payloadBuf.length, 4);
    payloadBuf.copy(rec, 8);
    tlvs.push(rec);
  };

  const npdmPath = path.join(contentRoot, 'exefs', 'main.npdm');
  let titleIdBuf = Buffer.alloc(8);
  if (fs.existsSync(npdmPath)) {
    const npdmBuf = fs.readFileSync(npdmPath);
    titleIdBuf = parseNpdmTitleId(npdmBuf);
    pushTlv(0x0001, npdmBuf);
  }
  const mainPath = path.join(contentRoot, 'exefs', 'main');
  if (fs.existsSync(mainPath)) {
    try {
      const fd = fs.openSync(mainPath, 'r');
      try {
        const hdr = Buffer.alloc(0x60);
        const n = fs.readSync(fd, hdr, 0, 0x60, 0);
        const buildId = parseMainBuildId(hdr.subarray(0, n));
        if (buildId) pushTlv(0x0007, buildId);
      } finally {
        fs.closeSync(fd);
      }
    } catch {}
  }
  if (titleName) {
    pushTlv(0x0005, Buffer.from(String(titleName), 'utf8'));
  }
  return { metaBuf: Buffer.concat(tlvs), titleIdBuf };
}

async function computeFileSha256AndWriteRaw(absPath, outHandle, writePos, { signal } = {}) {
  const hash = crypto.createHash('sha256');
  const rs = fs.createReadStream(absPath, { highWaterMark: CHUNK_BYTES });
  let curPos = writePos;
  let totalWritten = 0;

  const onAbort = () => rs.destroy(new Error('Build port dibatalkan.'));
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  try {
    for await (const chunk of rs) {
      if (signal?.aborted) throw new Error('Build port dibatalkan.');
      hash.update(chunk);
      await outHandle.write(chunk, 0, chunk.length, curPos);
      curPos += chunk.length;
      totalWritten += chunk.length;
    }
    return { sha256: hash.digest(), written: totalWritten };
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

function serializeNupTocAndSuperblock({
  pkg,
  dirs,
  files,
  children,
  blobOffset,
  fileSize,
}) {
  const stringPoolChunks = [];
  const stringOffsets = new Map();
  let poolLen = 0;
  const intern = (str) => {
    const key = String(str || '');
    const hit = stringOffsets.get(key);
    if (hit) return hit;
    const buf = Buffer.from(key, 'utf8');
    const entry = { off: poolLen, len: buf.length };
    stringOffsets.set(key, entry);
    stringPoolChunks.push(buf);
    poolLen += buf.length;
    return entry;
  };

  for (const d of dirs) d._str = intern(d.name);
  for (const f of files) f._str = intern(f.name);

  const stringPool = Buffer.concat(stringPoolChunks);
  const packagesSize = NUP_PKG_RECORD_SIZE;
  const dirsSize = dirs.length * NUP_DIR_RECORD_SIZE;
  const filesSize = files.length * NUP_FILE_RECORD_SIZE;
  const childrenSize = children.length * 4;

  const pkgOff = 0x30;
  const dirsOff = pkgOff + packagesSize;
  const filesOff = dirsOff + dirsSize;
  const childrenOff = filesOff + filesSize;
  const stringPoolOff = childrenOff + childrenSize;
  const tocSize = stringPoolOff + stringPool.length;

  const tocBuf = Buffer.alloc(tocSize);
  tocBuf.write('TOC\x01', 0, 'latin1');
  tocBuf.writeUInt32LE(1, 0x04);
  writeUInt64LENum(tocBuf, 0x08, dirs.length);
  writeUInt64LENum(tocBuf, 0x10, files.length);
  writeUInt64LENum(tocBuf, 0x18, stringPoolOff);
  writeUInt64LENum(tocBuf, 0x20, stringPool.length);
  writeUInt64LENum(tocBuf, 0x28, 0);

  // 1 NupPackage record
  pkg.titleIdBuf.copy(tocBuf, pkgOff + 0x00, 0, 8);
  tocBuf.writeUInt32LE(pkg.rootDirIdx, pkgOff + 0x08);
  tocBuf.writeUInt32LE(pkg.exefsDirIdx >>> 0, pkgOff + 0x0c);
  tocBuf.writeUInt32LE(pkg.romfsDirIdx >>> 0, pkgOff + 0x10);
  tocBuf.writeUInt32LE(0, pkgOff + 0x14);
  tocBuf.writeUInt8(0, pkgOff + 0x18); // kind = 0 (base)
  tocBuf.writeUInt8(0, pkgOff + 0x19); // flags = 0
  writeUInt64LENum(tocBuf, pkgOff + 0x20, pkg.metaOffset);
  tocBuf.writeUInt32LE(pkg.metaSize >>> 0, pkgOff + 0x28);

  for (let i = 0; i < dirs.length; i += 1) {
    const d = dirs[i];
    const off = dirsOff + i * NUP_DIR_RECORD_SIZE;
    tocBuf.writeUInt32LE(d._str.off, off + 0x00);
    tocBuf.writeUInt32LE(d._str.len, off + 0x04);
    tocBuf.writeUInt32LE(d.firstChild, off + 0x08);
    tocBuf.writeUInt32LE(d.childCount, off + 0x0c);
    writeUInt64LENum(tocBuf, off + 0x10, 0);
  }

  for (let i = 0; i < files.length; i += 1) {
    const f = files[i];
    const off = filesOff + i * NUP_FILE_RECORD_SIZE;
    tocBuf.writeUInt32LE(f._str.off, off + 0x00);
    tocBuf.writeUInt32LE(f._str.len, off + 0x04);
    writeUInt64LENum(tocBuf, off + 0x08, f.size);
    writeUInt64LENum(tocBuf, off + 0x10, f.extentOffset);
    writeUInt64LENum(tocBuf, off + 0x18, f.extentSize);
    f.sha256.copy(tocBuf, off + 0x20);
    tocBuf.writeUInt8(f.codec, off + 0x40);
    tocBuf.writeUInt8(0, off + 0x41);
  }

  for (let i = 0; i < children.length; i += 1) {
    tocBuf.writeUInt32LE(children[i] >>> 0, childrenOff + i * 4);
  }
  stringPool.copy(tocBuf, stringPoolOff);

  const tocSha256 = crypto.createHash('sha256').update(tocBuf).digest();
  const uuidSeed = Buffer.alloc(13);
  pkg.titleIdBuf.copy(uuidSeed, 0, 0, 8);
  uuidSeed.writeUInt32LE(0, 8);
  uuidSeed.writeUInt8(0, 12);
  const uuid = crypto.createHash('sha256').update(uuidSeed).digest().subarray(0, 16);

  const superblock = Buffer.alloc(NUP_HEADER_SIZE);
  superblock.write('NUP\x01', 0x00, 'latin1');
  superblock.writeUInt16LE(NUP_HEADER_SIZE, 0x04);
  superblock.writeUInt16LE(1, 0x06);
  writeUInt64LENum(superblock, 0x08, NUP_HEADER_SIZE);
  writeUInt64LENum(superblock, 0x10, tocSize);
  tocSha256.copy(superblock, 0x18);
  writeUInt64LENum(superblock, 0x38, blobOffset);
  writeUInt64LENum(superblock, 0x40, fileSize);
  superblock.writeUInt32LE(1, 0x48);
  superblock.writeUInt32LE(0, 0x4c);
  uuid.copy(superblock, 0x50);

  return { superblock, tocBuf };
}

async function packNup({
  sourcePath,
  updatePath = '',
  keysPath = '',
  sharedKeys = {},
  outputPath,
  compression = 'none',
  titleName = '',
  toolsDir = '',
  fetchImpl = fetch,
  sevenZipPath = '',
  spawnImpl = spawn,
  onProgress = () => {},
  signal,
} = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('Sumber untuk pack .nup tidak ditemukan.');
  }
  if (!outputPath) throw new Error('Path output .nup tidak ditentukan.');
  if (signal?.aborted) throw new Error('Build port dibatalkan.');

  const resolvedOut = path.resolve(outputPath);
  await fs.promises.mkdir(path.dirname(resolvedOut), { recursive: true });
  let stagingDir = '';
  let contentRoot = '';

  try {
    const srcStat = fs.statSync(sourcePath);
    if (srcStat.isFile()) {
      const ext = path.extname(sourcePath).toLowerCase();
      if (!SWITCH_CONTAINER_EXTS.has(ext)) {
        throw new Error(`Format sumber ${ext} tidak didukung untuk pack .nup.`);
      }
      stagingDir = await fs.promises.mkdtemp(path.join(path.dirname(resolvedOut), '.unrendered-nup-stage-'));
      await extractSwitchRomToDir({
        sourcePath,
        updatePath,
        keysPath,
        sharedKeys,
        outputDir: stagingDir,
        toolsDir,
        fetchImpl,
        sevenZipPath,
        spawnImpl,
        onProgress,
        signal,
      });
      contentRoot = stagingDir;
    } else {
      const candidateRoot = locatePackageContentRoot(path.resolve(sourcePath));
      const hasExtracted =
        fs.existsSync(path.join(candidateRoot, 'exefs')) || fs.existsSync(path.join(candidateRoot, 'romfs'));
      if (hasExtracted) {
        contentRoot = candidateRoot;
      } else {
        const swHit = resolveSwitchInputsFromDir(sourcePath);
        if (swHit.basePath) {
          stagingDir = await fs.promises.mkdtemp(path.join(path.dirname(resolvedOut), '.unrendered-nup-stage-'));
          await extractSwitchRomToDir({
            sourcePath: swHit.basePath,
            updatePath: updatePath || swHit.updatePath,
            keysPath,
            sharedKeys,
            outputDir: stagingDir,
            toolsDir,
            fetchImpl,
            sevenZipPath,
            spawnImpl,
            onProgress,
            signal,
          });
          contentRoot = stagingDir;
        } else {
          contentRoot = candidateRoot;
        }
      }
    }

    onProgress({ phase: 'converting', percent: 5, detail: 'Memindai tree exefs & romfs untuk .nup...' });
    const tree = buildDirectoryTreeForNup(contentRoot);
    if (tree.files.length === 0) {
      throw new Error('Tidak ditemukan file di dalam folder sumber untuk dikemas ke .nup.');
    }

    const { metaBuf, titleIdBuf } = buildPackageMetaBlock(contentRoot, { titleName });

    // Pre-compute TOC size with placeholder offsets so blob_offset stays exact
    const placeholder = serializeNupTocAndSuperblock({
      pkg: {
        titleIdBuf,
        rootDirIdx: tree.rootDirIdx,
        exefsDirIdx: tree.exefsDirIdx,
        romfsDirIdx: tree.romfsDirIdx,
        metaOffset: 0,
        metaSize: 0,
      },
      dirs: tree.dirs,
      files: tree.files,
      children: tree.children,
      blobOffset: 0,
      fileSize: 0,
    });
    const blobOffset = align16(NUP_HEADER_SIZE + placeholder.tocBuf.length);

    const tmpOut = `${resolvedOut}.tmp`;
    const handle = await fs.promises.open(tmpOut, 'w+');
    let completedSuccess = false;
    try {
      let cursor = blobOffset;
      let metaOffset = 0;
      const metaSize = metaBuf.length;
      if (metaSize > 0) {
        metaOffset = cursor;
        await handle.write(metaBuf, 0, metaBuf.length, cursor);
        cursor = align16(cursor + metaSize);
      }

      const useZstd = compression === 'zstd' && typeof zlib.zstdCompressSync === 'function';
      const dedupMap = new Map(); // shaHex:codec -> { offset, size }
      const totalBytesAll = tree.files.reduce((acc, f) => acc + f.numSize, 0);
      let processedBytes = 0;

      for (let i = 0; i < tree.files.length; i += 1) {
        if (signal?.aborted) throw new Error('Build port dibatalkan.');
        const f = tree.files[i];
        if (f.numSize === 0) {
          f.sha256 = crypto.createHash('sha256').update(Buffer.alloc(0)).digest();
          f.extentOffset = 0;
          f.extentSize = 0;
          f.codec = 0;
          continue;
        }

        if (useZstd && f.numSize <= NUP_ZSTD_THRESHOLD) {
          const rawBuf = await fs.promises.readFile(f.absPath);
          f.sha256 = crypto.createHash('sha256').update(rawBuf).digest();
          let codec = 0;
          let payload = rawBuf;
          try {
            const compressed = zlib.zstdCompressSync(rawBuf, {
              params: { [zlib.constants.ZSTD_c_compressionLevel]: 3 },
            });
            if (compressed.length < rawBuf.length) {
              codec = 1;
              payload = compressed;
            }
          } catch {}
          const dedupKey = `${f.sha256.toString('hex')}:${codec}`;
          const prev = dedupMap.get(dedupKey);
          if (prev) {
            f.extentOffset = prev.offset;
            f.extentSize = prev.size;
            f.codec = codec;
          } else {
            f.extentOffset = cursor;
            f.extentSize = payload.length;
            f.codec = codec;
            await handle.write(payload, 0, payload.length, cursor);
            cursor = align16(cursor + payload.length);
            dedupMap.set(dedupKey, { offset: f.extentOffset, size: f.extentSize });
          }
        } else {
          const extentStart = cursor;
          const res = await computeFileSha256AndWriteRaw(f.absPath, handle, extentStart, { signal });
          f.sha256 = res.sha256;
          const dedupKey = `${f.sha256.toString('hex')}:0`;
          const prev = dedupMap.get(dedupKey);
          if (prev) {
            f.extentOffset = prev.offset;
            f.extentSize = prev.size;
            f.codec = 0;
            // Reclaim tail space since this duplicate matches an earlier extent
            await handle.truncate(extentStart);
          } else {
            f.extentOffset = extentStart;
            f.extentSize = res.written;
            f.codec = 0;
            cursor = align16(extentStart + res.written);
            dedupMap.set(dedupKey, { offset: f.extentOffset, size: f.extentSize });
          }
        }

        processedBytes += f.numSize;
        if (i % 25 === 0 || i === tree.files.length - 1) {
          const pct =
            totalBytesAll > 0 ? Math.min(99, Math.max(5, Math.round((processedBytes / totalBytesAll) * 94) + 5)) : 95;
          onProgress({
            phase: 'converting',
            percent: pct,
            detail: `Mengemas .nup (${i + 1}/${tree.files.length} file)...`,
          });
        }
      }

      const finalFileSize = cursor;
      const finalSerialized = serializeNupTocAndSuperblock({
        pkg: {
          titleIdBuf,
          rootDirIdx: tree.rootDirIdx,
          exefsDirIdx: tree.exefsDirIdx,
          romfsDirIdx: tree.romfsDirIdx,
          metaOffset,
          metaSize,
        },
        dirs: tree.dirs,
        files: tree.files,
        children: tree.children,
        blobOffset,
        fileSize: finalFileSize,
      });

      await handle.write(finalSerialized.superblock, 0, finalSerialized.superblock.length, 0);
      await handle.write(finalSerialized.tocBuf, 0, finalSerialized.tocBuf.length, NUP_HEADER_SIZE);
      await handle.truncate(finalFileSize);
      completedSuccess = true;

      onProgress({ phase: 'converting', percent: 100, detail: `Paket ${path.basename(resolvedOut)} selesai dibuat.` });
      return {
        ok: true,
        outputPath: resolvedOut,
        fileCount: tree.files.length,
        totalBytes: totalBytesAll,
        titleIdHex: formatTitleIdHexLE(titleIdBuf),
      };
    } finally {
      await handle.close().catch(() => {});
      if (completedSuccess) {
        await fs.promises.rename(tmpOut, resolvedOut);
      } else {
        await fs.promises.unlink(tmpOut).catch(() => {});
      }
    }
  } finally {
    if (stagingDir) await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
  }
}

function readNupString(stringPool, off, len) {
  if (off + len > stringPool.length) throw new Error('NUP string pool out of bounds.');
  return stringPool.toString('utf8', off, off + len);
}

function isSafeNupEntryName(name) {
  return Boolean(name && name !== '.' && name !== '..' && !name.includes('/') && !name.includes('\\'));
}

async function unpackNup({ sourcePath, outputDir, onProgress = () => {}, signal } = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('File .nup sumber tidak ditemukan.');
  }
  if (!outputDir) throw new Error('Folder tujuan unpack .nup tidak ditentukan.');
  if (signal?.aborted) throw new Error('Build port dibatalkan.');

  const effectiveSource = resolveFileFromPathOrDir(sourcePath, new Set(['.nup']), '.nup');
  const resolvedOut = path.resolve(outputDir);
  await fs.promises.mkdir(path.dirname(resolvedOut), { recursive: true });
  const stageDir = await fs.promises.mkdtemp(path.join(path.dirname(resolvedOut), '.unrendered-nup-unpack-'));

  const handle = await fs.promises.open(effectiveSource, 'r');
  try {
    const stat = await handle.stat();
    const superblock = Buffer.alloc(NUP_HEADER_SIZE);
    await handle.read(superblock, 0, NUP_HEADER_SIZE, 0);

    if (superblock.toString('latin1', 0, 4) !== 'NUP\x01') {
      throw new Error('Format .nup tidak valid (magic NUP\\x01 tidak cocok).');
    }
    const headerSize = superblock.readUInt16LE(0x04);
    const tocOffset = readUInt64LENum(superblock, 0x08);
    const tocSize = readUInt64LENum(superblock, 0x10);
    const tocSha256Expected = superblock.subarray(0x18, 0x38);
    const blobOffset = readUInt64LENum(superblock, 0x38);
    const fileSize = readUInt64LENum(superblock, 0x40);
    const packageCount = superblock.readUInt32LE(0x48);
    const flags = superblock.readUInt32LE(0x4c);

    if (headerSize < NUP_HEADER_SIZE || tocOffset !== headerSize || flags !== 0 || packageCount < 1) {
      throw new Error('Header .nup tidak valid atau tidak didukung.');
    }
    if (fileSize !== stat.size || blobOffset < tocOffset + tocSize || blobOffset % 16 !== 0) {
      throw new Error('Ukuran atau offset blob .nup rusak.');
    }

    const tocBuf = Buffer.alloc(tocSize);
    await handle.read(tocBuf, 0, tocSize, tocOffset);
    const actualTocHash = crypto.createHash('sha256').update(tocBuf).digest();
    if (!actualTocHash.equals(tocSha256Expected)) {
      throw new Error('Checksum TOC .nup tidak cocok (file korup).');
    }
    if (tocBuf.toString('latin1', 0, 4) !== 'TOC\x01') {
      throw new Error('TOC magic .nup tidak valid.');
    }

    const dirCount = readUInt64LENum(tocBuf, 0x08);
    const fileCount = readUInt64LENum(tocBuf, 0x10);
    const stringPoolOff = readUInt64LENum(tocBuf, 0x18);
    const stringPoolSize = readUInt64LENum(tocBuf, 0x20);
    const stringPool = tocBuf.subarray(stringPoolOff, stringPoolOff + stringPoolSize);

    const pkgOff = 0x30;
    const dirsOff = pkgOff + packageCount * NUP_PKG_RECORD_SIZE;
    const filesOff = dirsOff + dirCount * NUP_DIR_RECORD_SIZE;
    const childrenOff = filesOff + fileCount * NUP_FILE_RECORD_SIZE;

    const packages = [];
    for (let i = 0; i < packageCount; i += 1) {
      const o = pkgOff + i * NUP_PKG_RECORD_SIZE;
      packages.push({
        titleIdHex: formatTitleIdHexLE(tocBuf.subarray(o + 0x00, o + 0x08)),
        rootDir: tocBuf.readUInt32LE(o + 0x08),
        kind: tocBuf.readUInt8(o + 0x18),
      });
    }

    const dirs = [];
    for (let i = 0; i < dirCount; i += 1) {
      const o = dirsOff + i * NUP_DIR_RECORD_SIZE;
      dirs.push({
        name: readNupString(stringPool, tocBuf.readUInt32LE(o + 0x00), tocBuf.readUInt32LE(o + 0x04)),
        firstChild: tocBuf.readUInt32LE(o + 0x08),
        childCount: tocBuf.readUInt32LE(o + 0x0c),
      });
    }

    const files = [];
    for (let i = 0; i < fileCount; i += 1) {
      const o = filesOff + i * NUP_FILE_RECORD_SIZE;
      const codec = tocBuf.readUInt8(o + 0x40);
      if (codec !== 0 && codec !== 1) throw new Error(`Codec .nup tidak didukung: ${codec}`);
      files.push({
        name: readNupString(stringPool, tocBuf.readUInt32LE(o + 0x00), tocBuf.readUInt32LE(o + 0x04)),
        size: readUInt64LENum(tocBuf, o + 0x08),
        extentOffset: readUInt64LENum(tocBuf, o + 0x10),
        extentSize: readUInt64LENum(tocBuf, o + 0x18),
        sha256: tocBuf.subarray(o + 0x20, o + 0x40),
        codec,
      });
    }

    // Extract base (kind 0) first, updates (kind 1) overlaid next, addons (kind 2) into dlc/
    packages.sort((a, b) => a.kind - b.kind);
    let extractedFiles = 0;

    const extractDirNode = async (dirIdx, targetDir) => {
      if (dirIdx >= dirCount) throw new Error('Indeks direktori NUP di luar batas.');
      const dir = dirs[dirIdx];
      await fs.promises.mkdir(targetDir, { recursive: true });
      for (let c = 0; c < dir.childCount; c += 1) {
        if (signal?.aborted) throw new Error('Build port dibatalkan.');
        const slotOff = childrenOff + (dir.firstChild + c) * 4;
        if (slotOff + 4 > stringPoolOff) throw new Error('NUP children array di luar batas.');
        const nodeId = tocBuf.readUInt32LE(slotOff);
        if (nodeId < dirCount) {
          const sub = dirs[nodeId];
          if (!isSafeNupEntryName(sub.name)) throw new Error(`Nama direktori NUP tidak aman: ${sub.name}`);
          const nextDir = path.resolve(targetDir, sub.name);
          if (!isPathInsideDir(stageDir, nextDir)) throw new Error('Path direktori NUP keluar batas.');
          await extractDirNode(nodeId, nextDir);
        } else {
          const fIdx = nodeId - dirCount;
          if (fIdx >= fileCount) throw new Error('Indeks file NUP di luar batas.');
          const f = files[fIdx];
          if (!isSafeNupEntryName(f.name)) throw new Error(`Nama file NUP tidak aman: ${f.name}`);
          const destFile = path.resolve(targetDir, f.name);
          if (!isPathInsideDir(stageDir, destFile)) throw new Error('Path file NUP keluar batas.');
          if (f.extentSize > 0 && (f.extentOffset < blobOffset || f.extentOffset + f.extentSize > stat.size)) {
            throw new Error(`Offset extent file NUP ${f.name} di luar batas.`);
          }

          if (f.size === 0) {
            await fs.promises.writeFile(destFile, Buffer.alloc(0));
          } else if (f.codec === 1) {
            if (typeof zlib.zstdDecompressSync !== 'function') {
              throw new Error('Runtime Node saat ini belum mendukung dekompresi zstd.');
            }
            const compBuf = Buffer.alloc(f.extentSize);
            await handle.read(compBuf, 0, f.extentSize, f.extentOffset);
            const rawBuf = zlib.zstdDecompressSync(compBuf);
            await fs.promises.writeFile(destFile, rawBuf);
          } else {
            const out = await fs.promises.open(destFile, 'w');
            try {
              let remaining = f.extentSize;
              let readPos = f.extentOffset;
              let writePos = 0;
              const buf = Buffer.alloc(Math.min(CHUNK_BYTES, Math.max(4096, remaining)));
              while (remaining > 0) {
                if (signal?.aborted) throw new Error('Build port dibatalkan.');
                const toRead = Math.min(buf.length, remaining);
                const { bytesRead } = await handle.read(buf, 0, toRead, readPos);
                if (bytesRead <= 0) break;
                await out.write(buf, 0, bytesRead, writePos);
                readPos += bytesRead;
                writePos += bytesRead;
                remaining -= bytesRead;
              }
            } finally {
              await out.close().catch(() => {});
            }
          }
          extractedFiles += 1;
          if (extractedFiles % 25 === 0 || extractedFiles === fileCount) {
            const pct = fileCount > 0 ? Math.min(99, Math.round((extractedFiles / fileCount) * 100)) : 100;
            onProgress({
              phase: 'extracting',
              percent: pct,
              detail: `Mengekstrak .nup (${extractedFiles}/${fileCount} file)...`,
            });
          }
        }
      }
    };

    for (const pkg of packages) {
      const baseTarget =
        pkg.kind === 2
          ? path.join(stageDir, 'dlc', pkg.titleIdHex)
          : stageDir;
      await extractDirNode(pkg.rootDir, baseTarget);
    }

    await fs.promises.mkdir(resolvedOut, { recursive: true });
    for (const subName of fs.readdirSync(stageDir)) {
      await moveDirCleanAsync(path.join(stageDir, subName), path.join(resolvedOut, subName));
    }

    onProgress({ phase: 'extracting', percent: 100, detail: `Unpack .nup selesai (${extractedFiles} file).` });
    return {
      ok: true,
      outputDir: resolvedOut,
      extractedFiles,
      hasExefs: fs.existsSync(path.join(resolvedOut, 'exefs')),
      hasRomfs: fs.existsSync(path.join(resolvedOut, 'romfs')),
    };
  } finally {
    await handle.close().catch(() => {});
    await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function convertN64Rom({ sourcePath, outputPath, onProgress = () => {}, signal } = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('File ROM N64 sumber tidak ditemukan.');
  }
  if (!outputPath) throw new Error('Path output .z64 tidak ditentukan.');
  if (signal?.aborted) throw new Error('Build port dibatalkan.');

  const effectiveSource = resolveFileFromPathOrDir(
    sourcePath,
    new Set(['.v64', '.n64', '.z64']),
    'ROM N64 (.z64/.v64/.n64)'
  );
  const resolvedOut = path.resolve(outputPath);
  await fs.promises.mkdir(path.dirname(resolvedOut), { recursive: true });

  const hdr = Buffer.alloc(4);
  const inHandle = await fs.promises.open(effectiveSource, 'r');
  try {
    const { bytesRead } = await inHandle.read(hdr, 0, 4, 0);
    if (bytesRead < 4) throw new Error('File ROM N64 terlalu kecil.');
  } finally {
    await inHandle.close().catch(() => {});
  }

  const magic = hdr.readUInt32BE(0);
  if (magic === 0x80371240) {
    await copyFileWithProgress(effectiveSource, resolvedOut, {
      signal,
      onProgress: ({ percent }) =>
        onProgress({ phase: 'converting', percent, detail: `Menyalin ROM .z64 (${percent}%)...` }),
    });
    return { ok: true, outputPath: resolvedOut, sourceFormat: 'z64' };
  }

  if (magic !== 0x37804012 && magic !== 0x40123780) {
    throw new Error('Header ROM N64 tidak dikenali (bukan .z64, .v64, atau .n64).');
  }

  const sourceFormat = magic === 0x37804012 ? 'v64' : 'n64';
  const stat = await fs.promises.stat(effectiveSource);
  const totalBytes = stat.size;
  let processed = 0;

  const rs = fs.createReadStream(effectiveSource, { highWaterMark: CHUNK_BYTES });
  const ws = fs.createWriteStream(resolvedOut);
  let carry = Buffer.alloc(0);

  const onAbort = () => {
    rs.destroy(new Error('Build port dibatalkan.'));
    ws.destroy();
  };
  if (signal) signal.addEventListener('abort', onAbort, { once: true });

  try {
    for await (const rawChunk of rs) {
      if (signal?.aborted) throw new Error('Build port dibatalkan.');
      const combined = carry.length > 0 ? Buffer.concat([carry, rawChunk]) : Buffer.from(rawChunk);
      const rem = combined.length % 4;
      const evenLen = combined.length - rem;
      carry = rem > 0 ? combined.subarray(evenLen) : Buffer.alloc(0);
      const work = combined.subarray(0, evenLen);
      if (sourceFormat === 'v64') work.swap16();
      else work.swap32();
      if (!ws.write(work)) {
        await new Promise((res) => ws.once('drain', res));
      }
      processed += work.length;
      const pct = totalBytes > 0 ? Math.min(99, Math.round((processed / totalBytes) * 100)) : 50;
      onProgress({
        phase: 'converting',
        percent: pct,
        detail: `Mengonversi ${sourceFormat} → .z64 (${pct}%)...`,
      });
    }
    if (carry.length > 0) ws.write(carry);
    await new Promise((res, rej) => {
      ws.on('finish', res);
      ws.on('error', rej);
      ws.end();
    });
    onProgress({ phase: 'converting', percent: 100, detail: `Konversi .z64 selesai.` });
    return { ok: true, outputPath: resolvedOut, sourceFormat };
  } catch (err) {
    await fs.promises.unlink(resolvedOut).catch(() => {});
    throw err;
  } finally {
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

async function extractArchiveToDir({
  sourcePath,
  outputDir,
  toolsDir = '',
  fetchImpl = fetch,
  sevenZipPath = '',
  spawnImpl = spawn,
  onProgress = () => {},
  signal,
} = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('File arsip sumber tidak ditemukan.');
  }
  if (!outputDir) throw new Error('Folder tujuan ekstraksi arsip tidak ditentukan.');
  if (signal?.aborted) throw new Error('Build port dibatalkan.');

  const resolvedOut = path.resolve(outputDir);
  await fs.promises.mkdir(resolvedOut, { recursive: true });
  const ext = path.extname(sourcePath).toLowerCase();

  if (ext === '.exe') {
    const headerSample = readFileHeaderSample(sourcePath);
    if (/Inno Setup|JR\.Inno\.Setup/i.test(headerSample)) {
      const innoExe = await ensureToolBinary('innoextract', { toolsDir, fetchImpl, sevenZipPath, onProgress, signal });
      const stageDir = await fs.promises.mkdtemp(path.join(path.dirname(resolvedOut), '.unrendered-inno-stage-'));
      try {
        onProgress({ phase: 'extracting', percent: 30, detail: `Membongkar installer Inno Setup ${path.basename(sourcePath)}...` });
        await runToolProcess(innoExe, ['--extract', '--silent', '--output-dir', stageDir, sourcePath], {
          cwd: stageDir,
          signal,
          spawnImpl,
          onLine: (line) => onProgress({ phase: 'extracting', percent: 70, detail: line.slice(0, 120) }),
        });
        const entries = fs.readdirSync(stageDir, { withFileTypes: true });
        if (entries.length === 0) {
          throw new Error('innoextract selesai tetapi tidak menghasilkan file apa pun.');
        }
        await fs.promises.cp(stageDir, resolvedOut, { recursive: true, force: true });
        onProgress({ phase: 'extracting', percent: 100, detail: `Ekstraksi ${path.basename(sourcePath)} selesai.` });
        return { ok: true, outputDir: resolvedOut, method: 'innoextract' };
      } finally {
        await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
      }
    }

    const stageDir = await fs.promises.mkdtemp(path.join(path.dirname(resolvedOut), '.unrendered-sfx-stage-'));
    try {
      onProgress({ phase: 'extracting', percent: 30, detail: `Mengekstrak arsip SFX/NSIS ${path.basename(sourcePath)}...` });
      try {
        await extractArchiveSafe(sourcePath, stageDir, { sevenZipPath, signal });
      } catch (err) {
        if (signal?.aborted || /dibatalkan/i.test(err?.message || '')) throw err;
        throw new Error(
          'File .exe ini bukan arsip self-extracting (7z/ZIP/NSIS) maupun installer Inno Setup yang bisa dibongkar aman tanpa eksekusi.'
        );
      }
      await fs.promises.rm(path.join(stageDir, '$PLUGINSDIR'), { recursive: true, force: true }).catch(() => {});
      const entries = fs.readdirSync(stageDir, { withFileTypes: true });
      if (entries.length === 0 || entries.every((e) => PE_SECTION_ARTIFACT_RE.test(e.name))) {
        throw new Error(
          'File .exe ini bukan arsip self-extracting (7z/ZIP/NSIS) maupun installer Inno Setup yang bisa dibongkar aman tanpa eksekusi.'
        );
      }
      await fs.promises.cp(stageDir, resolvedOut, { recursive: true, force: true });
      onProgress({ phase: 'extracting', percent: 100, detail: `Ekstraksi ${path.basename(sourcePath)} selesai.` });
      return { ok: true, outputDir: resolvedOut, method: '7za-sfx' };
    } finally {
      await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  onProgress({ phase: 'extracting', percent: 25, detail: `Mengekstrak ${path.basename(sourcePath)}...` });
  await extractArchiveSafe(sourcePath, resolvedOut, { sevenZipPath, signal });
  onProgress({ phase: 'extracting', percent: 100, detail: `Ekstraksi ${path.basename(sourcePath)} selesai.` });
  return { ok: true, outputDir: resolvedOut, method: '7za' };
}

async function extractChd({
  sourcePath,
  outputDir,
  mode = 'auto',
  toolsDir = '',
  onProgress = () => {},
  signal,
  spawnImpl = spawn,
} = {}) {
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    throw new Error('File .chd sumber tidak ditemukan.');
  }
  if (!outputDir) throw new Error('Folder tujuan ekstraksi CHD tidak ditentukan.');
  const chdman = findChdmanBinary({ toolsDir });
  if (!chdman) {
    throw new Error(
      `chdman.exe tidak ditemukan. Letakkan chdman.exe di ${path.join(resolveToolsDir(toolsDir), 'chdman')} atau di PATH Windows.`
    );
  }

  const effectiveSource = resolveFileFromPathOrDir(sourcePath, new Set(['.chd']), '.chd');
  const resolvedOut = path.resolve(outputDir);
  await fs.promises.mkdir(resolvedOut, { recursive: true });
  let resolvedMode = mode === 'cd' || mode === 'dvd' ? mode : 'auto';
  if (resolvedMode === 'auto') {
    const info = await runToolProcess(chdman, ['info', '-i', effectiveSource], { signal, spawnImpl });
    resolvedMode = /\bCD-ROM\b|Track:\s*\d+/i.test(info.stdout) ? 'cd' : 'dvd';
  }

  const baseName = sanitizeDownloadFilename(path.basename(effectiveSource, path.extname(effectiveSource)), 'disc');
  const args =
    resolvedMode === 'cd'
      ? [
          'extractcd',
          '-i',
          effectiveSource,
          '-o',
          path.join(resolvedOut, `${baseName}.cue`),
          '-ob',
          path.join(resolvedOut, `${baseName}.bin`),
        ]
      : ['extractdvd', '-i', effectiveSource, '-o', path.join(resolvedOut, `${baseName}.iso`)];

  onProgress({ phase: 'extracting', percent: 10, detail: `Mengekstrak ${path.basename(effectiveSource)} (${resolvedMode})...` });
  await runToolProcess(chdman, args, {
    cwd: resolvedOut,
    signal,
    spawnImpl,
    onLine: (line) => {
      const m = line.match(/(\d+(?:\.\d+)?)\s*%/);
      if (m) onProgress({ phase: 'extracting', percent: Math.min(99, Math.round(Number(m[1]))), detail: line.slice(0, 120) });
    },
  });
  onProgress({ phase: 'extracting', percent: 100, detail: `Ekstraksi CHD (${resolvedMode}) selesai.` });
  return {
    ok: true,
    outputDir: resolvedOut,
    outputFile: resolvedMode === 'cd' ? path.join(resolvedOut, `${baseName}.cue`) : path.join(resolvedOut, `${baseName}.iso`),
  };
}

module.exports = {
  resolveToolsDir,
  resolveSwitchKeysPath,
  findChdmanBinary,
  ensureToolBinary,
  getAiToolbeltStatus,
  parseNstoolNcaInfo,
  parseNpdmTitleId,
  formatTitleIdHexLE,
  parseMainBuildId,
  extractSwitchRomToDir,
  packNup,
  unpackNup,
  convertN64Rom,
  extractArchiveToDir,
  extractChd,
  resolveSwitchInputsFromDir,
  resolveFileFromPathOrDir,
};
