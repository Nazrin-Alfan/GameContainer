const fs = require('node:fs');
const fsPromises = fs.promises;
const path = require('node:path');
const { resolveUserDataDir, writeJsonAtomic } = require('./store');
const {
  ROM_EXTENSIONS,
  ARCHIVE_ROM_EXTENSIONS,
  identifyRomHeader,
  inspectArchivedRoms,
  inspectArchivedRomsAsync,
  hashRomFile,
} = require('./romVerifier');
const { normalizeConsoleName } = require('./decompCatalog');

function getRomIndexPath(userDataDir = '') {
  return path.join(resolveUserDataDir(userDataDir), 'rom-index.json');
}

function loadRomIndex(userDataDir = '') {
  try {
    const file = getRomIndexPath(userDataDir);
    if (!fs.existsSync(file)) return { folders: [], updatedAt: '', entries: [] };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || !Array.isArray(parsed.entries)) return { folders: [], updatedAt: '', entries: [] };
    return parsed;
  } catch {
    return { folders: [], updatedAt: '', entries: [] };
  }
}

function saveRomIndex(index, userDataDir = '') {
  writeJsonAtomic(getRomIndexPath(userDataDir), index);
}

function walkRomFiles(folders = [], maxDepth = 6) {
  const out = [];
  const seen = new Set();

  const walk = (dir, depth) => {
    if (!dir || depth > maxDepth) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full, depth + 1);
        continue;
      }
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!ROM_EXTENSIONS.has(ext) && !ARCHIVE_ROM_EXTENSIONS.has(ext)) continue;
      const key = full.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const st = fs.statSync(full);
        out.push({ path: full, ext, size: st.size, mtimeMs: st.mtimeMs });
      } catch {}
    }
  };

  for (const f of Array.isArray(folders) ? folders : []) {
    if (f && fs.existsSync(f)) walk(path.resolve(f), 0);
  }
  return out;
}

async function walkRomFilesAsync(folders = [], maxDepth = 6) {
  const out = [];
  const seen = new Set();

  const walk = async (dir, depth) => {
    if (!dir || depth > maxDepth) return;
    let ents;
    try {
      ents = await fsPromises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        await walk(full, depth + 1);
        continue;
      }
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!ROM_EXTENSIONS.has(ext) && !ARCHIVE_ROM_EXTENSIONS.has(ext)) continue;
      const key = full.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const st = await fsPromises.stat(full);
        out.push({ path: full, ext, size: st.size, mtimeMs: st.mtimeMs });
      } catch {}
    }
  };

  for (const f of Array.isArray(folders) ? folders : []) {
    if (!f) continue;
    try {
      const resolved = path.resolve(f);
      await fsPromises.access(resolved);
      await walk(resolved, 0);
    } catch {}
  }
  return out;
}

async function scanRomFolders(folders = [], { userDataDir = '', onProgress = () => {}, signal } = {}) {
  const cleanFolders = Array.from(new Set((Array.isArray(folders) ? folders : []).map((f) => String(f || '').trim()).filter(Boolean)));
  const prev = loadRomIndex(userDataDir);
  const prevByKey = new Map();
  for (const e of prev.entries || []) {
    const key = `${String(e.path).toLowerCase()}|${e.archiveSize || e.size}|${e.mtimeMs}`;
    if (!prevByKey.has(key)) prevByKey.set(key, []);
    prevByKey.get(key).push(e);
  }

  const files = await walkRomFilesAsync(cleanFolders);
  const entries = [];
  let skippedUnchanged = 0;

  for (let i = 0; i < files.length; i += 1) {
    if (signal?.aborted) throw new Error('Pemindaian ROM dibatalkan.');
    const file = files[i];
    const cacheKey = `${file.path.toLowerCase()}|${file.size}|${file.mtimeMs}`;
    const existingList = prevByKey.get(cacheKey);
    if (existingList && existingList.length > 0) {
      entries.push(...existingList);
      skippedUnchanged += 1;
      continue;
    }

    onProgress({
      current: i + 1,
      total: files.length,
      fileName: path.basename(file.path),
    });

    if (ARCHIVE_ROM_EXTENSIONS.has(file.ext)) {
      const innerRoms = await inspectArchivedRomsAsync(file.path);
      for (const ir of innerRoms) {
        entries.push({
          path: file.path,
          innerPath: ir.innerPath,
          isArchived: true,
          fileName: ir.fileName,
          ext: ir.ext,
          size: ir.size,
          archiveSize: file.size,
          mtimeMs: file.mtimeMs,
          system: ir.system || '',
          title: ir.title || '',
          gameCode: '',
          serial: '',
          region: 'unknown',
          sha1: '',
          crc32: ir.crc32 || '',
        });
      }
      continue;
    }

    const header = identifyRomHeader(file.path);
    const hashes = await hashRomFile(file.path, { algos: ['sha1', 'crc32'], signal });
    entries.push({
      path: file.path,
      fileName: path.basename(file.path),
      ext: file.ext,
      size: file.size,
      mtimeMs: file.mtimeMs,
      system: header?.system || '',
      title: header?.title || '',
      gameCode: header?.gameCode || '',
      serial: header?.serial || '',
      region: header?.region || 'unknown',
      isUpdateOrDlc: Boolean(header?.isUpdateOrDlc),
      sha1: hashes.sha1 || '',
      crc32: hashes.crc32 || '',
    });
  }

  const nextIndex = {
    folders: cleanFolders,
    updatedAt: new Date().toISOString(),
    entries,
  };
  saveRomIndex(nextIndex, userDataDir);
  return { ...nextIndex, skippedUnchanged };
}

function tokenizeTitle(str = '') {
  return String(str || '')
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(the|of|and|for|recompiled|recomp|port|pc|edition|hd|remastered)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function scoreRomMatch(romEntry, targetTitle, targetConsole, acceptedFormats = [], targetSerial = null) {
  if (!romEntry) return 0;
  if (targetSerial && romEntry.serial && romEntry.serial.toUpperCase() === String(targetSerial).toUpperCase()) {
    return 120;
  }

  const formats = Array.isArray(acceptedFormats) ? acceptedFormats.map((f) => f.toLowerCase()) : [];
  if (formats.length > 0 && !formats.includes(String(romEntry.ext || '').toLowerCase())) {
    return 0;
  }

  const normConsole = normalizeConsoleName(targetConsole);
  if (
    romEntry.system &&
    normConsole &&
    normConsole !== 'PC Port' &&
    normalizeConsoleName(romEntry.system) !== normConsole
  ) {
    return 0;
  }

  const titleTokens = tokenizeTitle(targetTitle);
  if (titleTokens.length === 0) return 0;

  const romNameTokens = new Set([
    ...tokenizeTitle(romEntry.fileName),
    ...tokenizeTitle(romEntry.title),
  ]);

  let hits = 0;
  for (const t of titleTokens) {
    if (romNameTokens.has(t)) hits += 1;
  }
  const ratio = hits / titleTokens.length;
  if (hits === 0 || ratio < 0.6) return 0;
  let score = Math.round(50 + ratio * 50);
  if (romEntry.isUpdateOrDlc) score = Math.max(10, score - 30);
  return score;
}

function matchCatalogWithRomIndex(catalogItems = [], romIndex = { entries: [] }) {
  const entries = Array.isArray(romIndex?.entries) ? romIndex.entries : [];
  const matches = {};
  if (entries.length === 0) return matches;

  for (const item of Array.isArray(catalogItems) ? catalogItems : []) {
    const matchedRoms = [];
    for (const rom of entries) {
      const score = scoreRomMatch(
        rom,
        item.title,
        item.console,
        item.romHints?.formats || [],
        item.romHints?.serial || null
      );
      if (score > 0) {
        matchedRoms.push({ ...rom, score });
      }
    }
    if (matchedRoms.length > 0) {
      matchedRoms.sort((a, b) => b.score - a.score);
      const top = matchedRoms[0];
      matches[item.id] = {
        playable: true,
        confidence: top.score >= 110 ? 'exact' : top.score >= 85 ? 'header' : 'title',
        matchedRoms: matchedRoms.slice(0, 3),
      };
    }
  }
  return matches;
}

function findBestRomForRequirement(romIndex, requirement = {}, gameTitle = '', consoleName = '') {
  const entries = Array.isArray(romIndex?.entries) ? romIndex.entries : [];
  const expectedHashes = Array.isArray(requirement?.expectedHashes) ? requirement.expectedHashes : [];

  if (expectedHashes.length > 0) {
    for (const rom of entries) {
      for (const h of expectedHashes) {
        if (rom[h.algo] && rom[h.algo] === String(h.value).toLowerCase()) {
          return rom;
        }
      }
    }
  }

  let best = null;
  let bestScore = 0;
  for (const rom of entries) {
    const sc = scoreRomMatch(
      rom,
      gameTitle,
      consoleName,
      requirement?.acceptedFormats || [],
      requirement?.expectedSerial || null
    );
    if (sc > bestScore) {
      bestScore = sc;
      best = rom;
    }
  }
  return best;
}

module.exports = {
  loadRomIndex,
  saveRomIndex,
  scanRomFolders,
  matchCatalogWithRomIndex,
  findBestRomForRequirement,
};
