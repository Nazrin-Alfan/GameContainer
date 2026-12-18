const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { resolve7zaPath, readPortManifest, writePortManifest } = require('./decompSetup');
const { isAllowedDownloadUri, sanitizeDownloadFilename } = require('./utils');

const execFileAsync = promisify(execFile);

const MOD_UA = 'UNRENDERED-LAUNCHER/2.5 (GameContainer)';
const GAMEBANANA_API = 'https://gamebanana.com/apiv11';
const THUNDERSTORE_API = 'https://thunderstore.io';

const KNOWN_THUNDERSTORE_COMMUNITIES = {
  'zelda64recomp/zelda64recomp': 'zelda-64-recompiled',
  'sonicdcer/starfox64recomp': 'starfox-64-recompiled',
  'banjorecomp/banjorecomp': 'banjo-recompiled',
  'dinosaurplanetrecomp/dino-recomp': 'dinosaur-planet-recompiled',
  'harvestmoon64recomp/harvestmoon64recomp': 'harvest-moon-64-recompiled',
  'megaman64recomp/megaman64recompiled': 'mega-man-64-recompiled',
  'revosucks/bm64recomp': 'bomberman-64-recompiled',
  'harbourmasters/shipwright': 'ship-of-harkinian',
  'harbourmasters/2ship2harkinian': '2-ship-2-harkinian',
  'harbourmasters/spaghettikart': 'spaghetti-kart',
  'harbourmasters/starship': 'starship',
};

const KNOWN_GAMEBANANA_GAMES = {
  'harbourmasters/shipwright': 16121,
  'zelda64recomp/zelda64recomp': 21763,
  'hedge-dev/unleashedrecomp': 21975,
  'banjorecomp/banjorecomp': 24169,
};

const ORDER_PREFIX_RE = /^\d{3}_/;
const ADULT_RATING_RE = /nudity|sexual|skimpy|suggestive|lewd/i;
const ARCHIVE_EXT_RE = /\.(zip|7z|rar)$/i;

function sanitizeModFolderName(modFolder = 'mods') {
  const parts = String(modFolder || 'mods')
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..');
  return parts.length > 0 ? parts.join(path.sep) : 'mods';
}

function getModsPaths(installDir, modFolder = 'mods') {
  if (!installDir) throw new Error('Folder instalasi game tidak valid.');
  const base = path.resolve(installDir);
  const relMod = sanitizeModFolderName(modFolder);
  const enabledDir = path.resolve(base, relMod);
  const disabledDir = path.resolve(base, '.unrendered-mods-disabled');
  return { enabledDir, disabledDir };
}

function stripOrderPrefix(name = '') {
  return String(name || '').replace(ORDER_PREFIX_RE, '');
}

function applyOrderPrefix(name = '', index = 0) {
  const clean = stripOrderPrefix(name);
  const num = String(Math.max(1, index + 1)).padStart(3, '0');
  return `${num}_${clean}`;
}

function assertSafeSingleName(fileName) {
  const s = String(fileName || '').trim();
  if (!s || s === '.' || s === '..' || s.includes('/') || s.includes('\\') || s.includes('..')) {
    throw new Error('Nama file mod tidak valid (indikasi path traversal).');
  }
  return s;
}

function listInstalledMods(installDir, modFolder = 'mods') {
  const { enabledDir, disabledDir } = getModsPaths(installDir, modFolder);
  const items = [];

  const readDirMods = (dir, enabled) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isFile() && !ent.isDirectory()) continue;
      if (ent.name.startsWith('.')) continue;
      const fullPath = path.join(dir, ent.name);
      let st;
      try {
        st = fs.statSync(fullPath);
      } catch {
        continue;
      }
      const orderMatch = ent.name.match(/^(\d{3})_/);
      items.push({
        fileName: ent.name,
        baseName: stripOrderPrefix(ent.name),
        path: fullPath,
        enabled,
        isDirectory: ent.isDirectory(),
        order: orderMatch ? Number(orderMatch[1]) : 9999,
        size: ent.isFile() ? st.size : 0,
        modifiedAt: st.mtime.toISOString(),
      });
    }
  };

  readDirMods(enabledDir, true);
  readDirMods(disabledDir, false);

  return items.sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    if (a.order !== b.order) return a.order - b.order;
    return a.baseName.localeCompare(b.baseName);
  });
}

function toggleMod(installDir, modName, enabled, modFolder = 'mods') {
  const safeName = assertSafeSingleName(modName);
  const { enabledDir, disabledDir } = getModsPaths(installDir, modFolder);
  fs.mkdirSync(enabledDir, { recursive: true });
  fs.mkdirSync(disabledDir, { recursive: true });

  const fromDir = enabled ? disabledDir : enabledDir;
  const toDir = enabled ? enabledDir : disabledDir;
  const srcPath = path.join(fromDir, safeName);
  const altSrcPath = path.join(fromDir, stripOrderPrefix(safeName));
  const resolvedSrc = fs.existsSync(srcPath) ? srcPath : fs.existsSync(altSrcPath) ? altSrcPath : '';

  if (!resolvedSrc) {
    throw new Error(`Mod "${safeName}" tidak ditemukan.`);
  }

  const destName = enabled ? stripOrderPrefix(path.basename(resolvedSrc)) : stripOrderPrefix(path.basename(resolvedSrc));
  const destPath = path.join(toDir, destName);
  if (fs.existsSync(destPath)) {
    fs.rmSync(destPath, { recursive: true, force: true });
  }
  fs.renameSync(resolvedSrc, destPath);
  return listInstalledMods(installDir, modFolder);
}

function reorderMods(installDir, orderedBaseNames = [], modFolder = 'mods') {
  const { enabledDir } = getModsPaths(installDir, modFolder);
  if (!fs.existsSync(enabledDir)) return [];

  const current = listInstalledMods(installDir, modFolder).filter((m) => m.enabled);
  const orderMap = new Map();
  (Array.isArray(orderedBaseNames) ? orderedBaseNames : []).forEach((name, idx) => {
    orderMap.set(stripOrderPrefix(name).toLowerCase(), idx);
  });

  current.sort((a, b) => {
    const ia = orderMap.has(a.baseName.toLowerCase()) ? orderMap.get(a.baseName.toLowerCase()) : 9999;
    const ib = orderMap.has(b.baseName.toLowerCase()) ? orderMap.get(b.baseName.toLowerCase()) : 9999;
    if (ia !== ib) return ia - ib;
    return a.baseName.localeCompare(b.baseName);
  });

  // Two-pass rename via temp prefix avoids collision
  const tempPaths = current.map((m, idx) => {
    const tmpName = `.tmp_reorder_${idx}_${m.baseName}`;
    const tmpPath = path.join(enabledDir, tmpName);
    fs.renameSync(m.path, tmpPath);
    return { tmpPath, targetName: applyOrderPrefix(m.baseName, idx), baseName: m.baseName };
  });

  for (const item of tempPaths) {
    fs.renameSync(item.tmpPath, path.join(enabledDir, item.targetName));
  }

  const manifest = readPortManifest(installDir);
  if (manifest) {
    manifest.modOrder = tempPaths.map((t) => t.baseName);
    writePortManifest(installDir, manifest);
  }

  return listInstalledMods(installDir, modFolder);
}

async function listArchiveEntries(archivePath, { sevenZipPath = '' } = {}) {
  if (!archivePath || !fs.existsSync(archivePath) || !ARCHIVE_EXT_RE.test(archivePath)) {
    return [];
  }
  const bin7z = resolve7zaPath(sevenZipPath);
  try {
    const { stdout } = await execFileAsync(bin7z, ['l', '-slt', archivePath], {
      timeout: 30000,
      windowsHide: true,
    });
    const entries = [];
    let currentPath = '';
    let isFolder = false;
    for (const line of String(stdout || '').split(/\r?\n/)) {
      if (!line.trim()) {
        if (currentPath && !isFolder) {
          entries.push(currentPath.replace(/\\/g, '/').toLowerCase());
        }
        currentPath = '';
        isFolder = false;
        continue;
      }
      if (line.startsWith('Path = ')) currentPath = line.slice(7).trim();
      else if (line.startsWith('Folder = +')) isFolder = true;
    }
    if (currentPath && !isFolder) {
      entries.push(currentPath.replace(/\\/g, '/').toLowerCase());
    }
    // First "Path = archivePath" line from 7za header matches the archive itself — filter it out
    const selfNorm = archivePath.replace(/\\/g, '/').toLowerCase();
    return entries.filter((p) => p !== selfNorm);
  } catch {
    return [];
  }
}

async function detectModConflicts(installDir, modFolder = 'mods', { sevenZipPath = '' } = {}) {
  const mods = listInstalledMods(installDir, modFolder).filter((m) => m.enabled && !m.isDirectory);
  const pathOwners = new Map();

  for (const mod of mods) {
    const entries = await listArchiveEntries(mod.path, { sevenZipPath });
    for (const rel of entries) {
      if (rel === 'manifest.json' || rel === 'readme.md' || rel === 'icon.png') continue;
      if (!pathOwners.has(rel)) pathOwners.set(rel, []);
      pathOwners.get(rel).push(mod.fileName);
    }
  }

  const conflicts = [];
  for (const [relPath, owners] of pathOwners.entries()) {
    if (owners.length >= 2) {
      conflicts.push({ path: relPath, mods: owners });
    }
  }
  return conflicts;
}

async function browseGameBananaMods({
  gameId,
  query = '',
  page = 1,
  sort = 'popular',
  showAdult = false,
  fetchImpl = fetch,
} = {}) {
  const sortMap = {
    popular: 'Generic_MostDownloaded',
    new: 'Generic_Newest',
    updated: 'Generic_LatestUpdated',
    liked: 'Generic_MostLiked',
  };

  let targetGameId = Number(gameId) || 0;
  if (!targetGameId && query) {
    const searchRes = await fetchImpl(
      `${GAMEBANANA_API}/Util/Search/Results?_sModelName=Game&_sOrder=best_match&_sSearchString=${encodeURIComponent(
        query
      )}`,
      { headers: { 'User-Agent': MOD_UA, Accept: 'application/json' } }
    );
    if (searchRes.ok) {
      const sj = await searchRes.json();
      targetGameId = Number(sj?._aRecords?.[0]?._idRow) || 0;
    }
  }
  if (!targetGameId) return { gameId: null, mods: [] };

  const url = `${GAMEBANANA_API}/Game/${targetGameId}/Subfeed?_nPage=${Math.max(1, Number(page) || 1)}&_nPerpage=20&_sSort=${
    sortMap[sort] || sortMap.popular
  }`;
  const res = await fetchImpl(url, { headers: { 'User-Agent': MOD_UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`GameBanana mengembalikan HTTP ${res.status}`);
  const data = await res.json();

  const records = Array.isArray(data?._aRecords) ? data._aRecords : [];
  const mods = records
    .map((r) => {
      const adult =
        ['warn', 'hide'].includes(r._sInitialVisibility) ||
        Object.values(r._aContentRatings || {}).some((v) => ADULT_RATING_RE.test(String(v)));
      const firstFile = Array.isArray(r._aFiles) ? r._aFiles[0] : null;
      return {
        id: String(r._idRow),
        source: 'gamebanana',
        name: String(r._sName || 'Mod'),
        author: String(r._aSubmitter?._sName || ''),
        pageUrl: String(r._sProfileUrl || ''),
        downloadUrl: firstFile?._sDownloadUrl || (firstFile?._idRow ? `https://gamebanana.com/dl/${firstFile._idRow}` : ''),
        fileName: String(firstFile?._sFile || `${sanitizeDownloadFilename(r._sName, 'mod')}.zip`),
        expectedMd5: String(firstFile?._sMd5Checksum || ''),
        size: Number(firstFile?._nFilesize) || 0,
        adult,
      };
    })
    .filter((m) => (showAdult ? true : !m.adult));

  return { gameId: targetGameId, mods };
}

function resolveThunderstoreDependencies(pkg, allPackages = []) {
  const pkgMap = new Map();
  for (const p of Array.isArray(allPackages) ? allPackages : []) {
    if (p?.fullName) pkgMap.set(p.fullName.toLowerCase(), p);
  }

  const ordered = [];
  const visited = new Set();

  const visit = (item) => {
    if (!item || !item.fullName) return;
    const key = item.fullName.toLowerCase();
    if (visited.has(key)) return;
    visited.add(key);

    for (const dep of Array.isArray(item.dependencies) ? item.dependencies : []) {
      const m = String(dep || '').match(/^([A-Za-z0-9_]+-[A-Za-z0-9_]+)-\d+\.\d+\.\d+/);
      if (!m) continue;
      const depPkg = pkgMap.get(m[1].toLowerCase());
      if (depPkg) visit(depPkg);
    }
    ordered.push(item);
  };

  visit(pkg);
  return ordered;
}

async function browseThunderstoreMods({ community, query = '', fetchImpl = fetch } = {}) {
  if (!community) return { community: '', mods: [] };
  const url = `${THUNDERSTORE_API}/c/${encodeURIComponent(community)}/api/v1/package/`;
  const res = await fetchImpl(url, { headers: { 'User-Agent': MOD_UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Thunderstore mengembalikan HTTP ${res.status}`);
  const raw = await res.json();
  const list = Array.isArray(raw) ? raw : [];

  const normalized = list.map((p) => {
    const v = p.versions?.[0] || {};
    return {
      id: String(p.uuid4 || p.full_name),
      source: 'thunderstore',
      fullName: String(p.full_name || `${p.owner}-${p.name}`),
      name: String(p.name || '').replace(/_/g, ' '),
      author: String(p.owner || ''),
      version: String(v.version_number || ''),
      description: String(v.description || ''),
      pageUrl: String(p.package_url || ''),
      downloadUrl: String(v.download_url || ''),
      fileName: `${sanitizeDownloadFilename(p.full_name || p.name, 'mod')}-${v.version_number || '1.0.0'}.zip`,
      dependencies: Array.isArray(v.dependencies) ? v.dependencies : [],
      size: Number(v.file_size) || 0,
      downloads: Number(v.downloads) || 0,
    };
  });

  const q = String(query || '').trim().toLowerCase();
  const filtered = q
    ? normalized.filter((m) => m.name.toLowerCase().includes(q) || m.description.toLowerCase().includes(q))
    : normalized;

  return { community, mods: filtered.slice(0, 40), allPackages: normalized };
}

async function installRemoteMod({
  installDir,
  modFolder = 'mods',
  downloadUrl,
  fileName,
  expectedMd5 = '',
  onProgress = () => {},
  fetchImpl = fetch,
} = {}) {
  if (!isAllowedDownloadUri(downloadUrl) || String(downloadUrl).startsWith('magnet:')) {
    throw new Error('URL mod harus HTTP/HTTPS yang valid.');
  }
  const { enabledDir } = getModsPaths(installDir, modFolder);
  fs.mkdirSync(enabledDir, { recursive: true });

  const safeName = sanitizeDownloadFilename(fileName || 'mod.zip', 'mod.zip');
  const tmpFile = path.join(enabledDir, `.tmp_${Date.now()}_${safeName}`);
  const finalFile = path.join(enabledDir, safeName);

  try {
    const res = await fetchImpl(downloadUrl, { headers: { 'User-Agent': MOD_UA }, redirect: 'follow' });
    if (!res.ok) throw new Error(`Gagal mengunduh mod (HTTP ${res.status})`);
    const md5 = expectedMd5 ? crypto.createHash('md5') : null;
    const ws = fs.createWriteStream(tmpFile);
    const reader = res.body.getReader();
    let downloaded = 0;
    const total = Number(res.headers?.get?.('content-length') || 0);

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.length > 0) {
        const buf = Buffer.from(value);
        if (md5) md5.update(buf);
        ws.write(buf);
        downloaded += buf.length;
        onProgress({ fileName: safeName, downloadedBytes: downloaded, totalBytes: total });
      }
    }
    await new Promise((resolve, reject) => {
      ws.once('finish', resolve);
      ws.once('error', reject);
      ws.end();
    });

    if (md5 && md5.digest('hex') !== String(expectedMd5).trim().toLowerCase()) {
      throw new Error('Checksum MD5 mod tidak cocok.');
    }

    if (fs.existsSync(finalFile)) fs.unlinkSync(finalFile);
    fs.renameSync(tmpFile, finalFile);
    return { ok: true, path: finalFile, mods: listInstalledMods(installDir, modFolder) };
  } catch (err) {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {}
    throw err;
  }
}

function addLocalModFile(installDir, sourceFilePath, modFolder = 'mods') {
  if (!sourceFilePath || !fs.existsSync(sourceFilePath)) {
    throw new Error('File mod lokal tidak ditemukan.');
  }
  const { enabledDir } = getModsPaths(installDir, modFolder);
  fs.mkdirSync(enabledDir, { recursive: true });
  const safeName = sanitizeDownloadFilename(path.basename(sourceFilePath), 'mod.zip');
  const dest = path.join(enabledDir, safeName);
  fs.copyFileSync(sourceFilePath, dest);
  return listInstalledMods(installDir, modFolder);
}

module.exports = {
  KNOWN_THUNDERSTORE_COMMUNITIES,
  KNOWN_GAMEBANANA_GAMES,
  getModsPaths,
  stripOrderPrefix,
  applyOrderPrefix,
  listInstalledMods,
  toggleMod,
  reorderMods,
  listArchiveEntries,
  detectModConflicts,
  browseGameBananaMods,
  browseThunderstoreMods,
  resolveThunderstoreDependencies,
  installRemoteMod,
  addLocalModFile,
};
