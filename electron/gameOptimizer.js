const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app } = require('electron');
const { patchIniContent, isSafeConfigFilePath, normalizeGameName, applyJsonConfigChanges } = require('./utils');
const { getDriveMediaForPath } = require('./hardwareProfile');
const { scanInstallDirForAntiCheat } = require('./antiCheatDetector');

const CONFIG_EXTENSIONS = new Set(['.ini', '.cfg', '.conf', '.json', '.yml', '.yaml', '.toml']);
const INTERESTING_CONFIG_NAMES = new Set([
  'gameusersettings.ini',
  'engine.ini',
  'scalability.ini',
  'skyrimprefs.ini',
  'skyrim.ini',
  'fallout4prefs.ini',
  'starfieldprefs.ini',
  'settings.ini',
  'graphics.ini',
  'video.ini',
  'gfx.ini',
  'pcsx2.ini',
  'config.json',
  'config.yml',
  'config.ini',
]);

function getBackupsIndexPath() {
  return path.join(app.getPath('userData'), 'optimizer-backups.json');
}

function loadBackupsIndex() {
  try {
    const file = getBackupsIndexPath();
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveBackupsIndex(items) {
  const file = getBackupsIndexPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(Array.isArray(items) ? items : [], null, 2), 'utf-8');
}

function getAllowedConfigRoots(game, settings = {}) {
  const roots = [];
  const localAppData = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';
  const userProfile = process.env.USERPROFILE || '';

  if (game?.installDir) roots.push(game.installDir);
  if (game?.path) roots.push(path.dirname(game.path));
  if (localAppData) roots.push(localAppData);
  if (appData) roots.push(appData);
  if (userProfile) {
    roots.push(path.join(userProfile, 'Documents'));
    roots.push(path.join(userProfile, 'Saved Games'));
  }

  for (const emu of settings?.emulators || []) {
    if (emu?.executablePath) {
      roots.push(path.dirname(emu.executablePath));
    }
  }

  return Array.from(new Set(roots.filter(Boolean)));
}

function detectEngineAndAntiCheat(game) {
  const installDir = game?.installDir || (game?.path ? path.dirname(game.path) : '');
  const pathLower = String(game?.path || '').toLowerCase();
  let detectedEngine = 'PC Native';
  let antiCheatProtected = game?.source === 'riot';

  if (game?.source === 'recomp') detectedEngine = 'Switch Recompiled PC Port';
  else if (game?.source === 'emulator') detectedEngine = 'Console Emulator';
  else if (pathLower.includes('-win64-shipping') || pathLower.includes('\\binaries\\win64\\')) {
    detectedEngine = 'Unreal Engine (4/5)';
  }

  if (installDir && fs.existsSync(installDir)) {
    try {
      const entries = fs.readdirSync(installDir, { withFileTypes: true });
      const names = new Set(entries.map((e) => e.name.toLowerCase()));
      if (names.has('unityplayer.dll')) detectedEngine = 'Unity';
      else if (names.has('engine') && detectedEngine === 'PC Native') detectedEngine = 'Unreal Engine (4/5)';
      else if (names.has('skyrimse.exe') || names.has('fallout4.exe') || names.has('starfield.exe')) {
        detectedEngine = 'Creation Engine (Bethesda)';
      }

      const acScan = scanInstallDirForAntiCheat(installDir, game?.path || '', { maxDepth: 2, maxEntries: 350 });
      if (acScan.detected) {
        antiCheatProtected = true;
      }
    } catch {
      // ignore folder read issues
    }
  }

  return { detectedEngine, antiCheatProtected };
}

function collectConfigFilesInDir(dir, maxDepth = 2, limit = 8) {
  const found = [];
  if (!dir || !fs.existsSync(dir)) return found;

  function walk(curDir, depth) {
    if (found.length >= limit || depth > maxDepth) return;
    let entries;
    try {
      entries = fs.readdirSync(curDir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      if (found.length >= limit) break;
      const full = path.join(curDir, ent.name);
      if (ent.isDirectory()) {
        const low = ent.name.toLowerCase();
        if (['logs', 'crash', 'crashes', 'cache', 'shadercache', 'temp', 'node_modules'].includes(low)) continue;
        walk(full, depth + 1);
      } else if (ent.isFile()) {
        const low = ent.name.toLowerCase();
        const ext = path.extname(low);
        if (!CONFIG_EXTENSIONS.has(ext)) continue;
        const isInteresting =
          INTERESTING_CONFIG_NAMES.has(low) ||
          /setting|config|graphics|video|pref|engine|scalability/i.test(low);
        if (!isInteresting) continue;

        try {
          const st = fs.statSync(full);
          if (st.size > 0 && st.size <= 1024 * 1024) {
            const raw = fs.readFileSync(full, 'utf-8');
            found.push({
              path: full,
              name: ent.name,
              ext,
              sizeKb: Math.max(1, Math.round(st.size / 1024)),
              preview: raw.slice(0, 3500),
            });
          }
        } catch {
          // ignore unreadable config
        }
      }
    }
  }

  walk(dir, 0);
  return found;
}

function findMatchingUserConfigDirs(game, settings = {}) {
  const dirs = [];
  const normTokens = normalizeGameName(game?.name || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 4);

  const localAppData = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';
  const userProfile = process.env.USERPROFILE || '';

  if (game?.source === 'emulator' && game?.path) {
    dirs.push(path.join(path.dirname(game.path), 'config'));
    dirs.push(path.join(path.dirname(game.path), 'inis'));
    dirs.push(path.join(path.dirname(game.path), 'portable'));
  }

  const probeBases = [
    localAppData,
    appData,
    userProfile ? path.join(userProfile, 'Documents', 'My Games') : '',
    userProfile ? path.join(userProfile, 'Documents') : '',
    userProfile ? path.join(userProfile, 'Saved Games') : '',
  ].filter(Boolean);

  for (const base of probeBases) {
    if (!fs.existsSync(base)) continue;
    try {
      const subs = fs.readdirSync(base, { withFileTypes: true });
      for (const s of subs) {
        if (!s.isDirectory()) continue;
        const low = s.name.toLowerCase();
        if (normTokens.some((tok) => low.includes(tok))) {
          dirs.push(path.join(base, s.name));
        }
      }
    } catch {
      // ignore unreadable base
    }
  }

  if (game?.installDir && fs.existsSync(game.installDir)) {
    dirs.push(game.installDir);
  }

  if (settings?.emulators && game?.source === 'emulator' && game?.path) {
    const exeLow = game.path.toLowerCase();
    if (exeLow.includes('ryujinx') && appData) dirs.push(path.join(appData, 'Ryujinx'));
    if (exeLow.includes('eden') && appData) dirs.push(path.join(appData, 'eden'));
    if (exeLow.includes('pcsx2') && userProfile) dirs.push(path.join(userProfile, 'Documents', 'PCSX2', 'inis'));
    if (exeLow.includes('dolphin') && userProfile) dirs.push(path.join(userProfile, 'Documents', 'Dolphin Emulator', 'Config'));
  }

  return Array.from(new Set(dirs.filter((d) => d && fs.existsSync(d))));
}

function scanGameOptimizationContext(game, settings = {}, hardwareProfile = null) {
  if (!game) return null;
  const { detectedEngine, antiCheatProtected } = detectEngineAndAntiCheat(game);
  const candidateDirs = findMatchingUserConfigDirs(game, settings);
  const configFiles = [];
  const seenPaths = new Set();

  for (const dir of candidateDirs) {
    const hits = collectConfigFilesInDir(dir, 2, 6);
    for (const h of hits) {
      const key = h.path.toLowerCase();
      if (seenPaths.has(key)) continue;
      seenPaths.add(key);
      configFiles.push(h);
      if (configFiles.length >= 6) break;
    }
    if (configFiles.length >= 6) break;
  }

  const driveMedia = getDriveMediaForPath(hardwareProfile, game.romPath || game.installDir || game.path);
  const gpu = hardwareProfile?.primaryGpu;
  const disp = hardwareProfile?.primaryDisplay;

  return {
    gameId: game.id,
    gameName: game.name,
    source: game.source,
    detectedEngine,
    antiCheatProtected,
    launchArgs: game.launchArgs || '',
    driveMedia,
    pcSummary: {
      gpuName: gpu?.name || 'Unknown GPU',
      vramGb: gpu?.vramGb || null,
      cpuName: hardwareProfile?.cpuName || 'Unknown CPU',
      ramTotalGb: hardwareProfile?.ramTotalGb || null,
      displayRes: disp ? `${disp.width}x${disp.height}` : 'Unknown',
      displayHz: disp?.refreshRateHz || 60,
      isLaptop: Boolean(hardwareProfile?.isLaptop),
      onBattery: Boolean(hardwareProfile?.onBattery),
    },
    configFiles,
  };
}

function listOptimizerBackups(gameId = '') {
  const all = loadBackupsIndex();
  if (!gameId) return all;
  return all.filter((b) => b.gameId === gameId);
}

function applySafeConfigPatch(game, settings = {}, patchRequest = {}) {
  const filePath = String(patchRequest.filePath || '').trim();
  const changes = Array.isArray(patchRequest.changes) ? patchRequest.changes : [];
  if (!filePath || changes.length === 0) {
    return { ok: false, error: 'Path file config atau daftar perubahan kosong.' };
  }

  const allowedRoots = getAllowedConfigRoots(game, settings);
  if (!isSafeConfigFilePath(filePath, allowedRoots)) {
    return {
      ok: false,
      error: 'Lokasi atau ekstensi file config tidak diizinkan demi keamanan sistem.',
    };
  }

  const { antiCheatProtected } = detectEngineAndAntiCheat(game);
  if (antiCheatProtected && game?.installDir) {
    const cleanTarget = path.win32.resolve(filePath).toLowerCase();
    const cleanInstall = path.win32.resolve(game.installDir).toLowerCase();
    if (cleanTarget.startsWith(cleanInstall)) {
      return {
        ok: false,
        error: 'Game ini memakai Anti-Cheat; edit file di dalam folder instalasi diblokir untuk mencegah ban.',
      };
    }
  }

  if (!fs.existsSync(filePath)) {
    return { ok: false, error: `File config tidak ditemukan: ${filePath}` };
  }

  const st = fs.statSync(filePath);
  if (st.size > 2 * 1024 * 1024) {
    return { ok: false, error: 'File config melebihi batas aman 2MB.' };
  }

  const rawText = fs.readFileSync(filePath, 'utf-8');
  const ext = path.extname(filePath).toLowerCase();

  let nextText = rawText;
  let diffs = [];

  if (ext === '.json') {
    let jsonObj;
    try {
      jsonObj = JSON.parse(rawText);
    } catch {
      return { ok: false, error: 'File JSON config tidak valid.' };
    }
    const appliedJson = applyJsonConfigChanges(jsonObj, changes);
    diffs = appliedJson.diffs;
    nextText = JSON.stringify(appliedJson.nextObj, null, 2);
  } else {
    const patched = patchIniContent(rawText, changes);
    nextText = patched.nextText;
    diffs = patched.diffs;
  }

  if (diffs.length === 0) {
    return { ok: false, error: 'Tidak ada perubahan konfigurasi yang diterapkan.' };
  }

  const backupsDir = path.join(app.getPath('userData'), 'optimizer-backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const backupId = `bak-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const backupPath = path.join(backupsDir, `${backupId}-${path.basename(filePath)}.bak`);
  fs.writeFileSync(backupPath, rawText, 'utf-8');

  const tmpTarget = `${filePath}.gc-tmp`;
  try {
    fs.writeFileSync(tmpTarget, nextText, 'utf-8');
    fs.renameSync(tmpTarget, filePath);
  } catch {
    fs.writeFileSync(filePath, nextText, 'utf-8');
  }

  const entry = {
    id: backupId,
    gameId: game?.id || '',
    gameName: game?.name || '',
    filePath,
    backupPath,
    reason: String(patchRequest.reason || 'Optimasi AI Companion'),
    diffs,
    createdAt: new Date().toISOString(),
    restored: false,
  };

  const index = loadBackupsIndex();
  saveBackupsIndex([entry, ...index].slice(0, 100));

  return {
    ok: true,
    backup: entry,
    diffs,
    message: `${diffs.length} pengaturan di ${path.basename(filePath)} berhasil diterapkan (backup tersimpan).`,
  };
}

function rollbackOptimizerBackup(backupId) {
  const index = loadBackupsIndex();
  const entry = index.find((b) => b.id === backupId);
  if (!entry) {
    return { ok: false, error: 'Data backup tidak ditemukan.' };
  }
  if (!entry.backupPath || !fs.existsSync(entry.backupPath)) {
    return { ok: false, error: 'File backup .bak sudah tidak ada di disk.' };
  }

  const originalContent = fs.readFileSync(entry.backupPath, 'utf-8');
  fs.writeFileSync(entry.filePath, originalContent, 'utf-8');

  const nextIndex = index.map((b) =>
    b.id === backupId ? { ...b, restored: true, restoredAt: new Date().toISOString() } : b
  );
  saveBackupsIndex(nextIndex);

  return {
    ok: true,
    message: `Konfigurasi ${path.basename(entry.filePath)} dikembalikan ke kondisi sebelum patch.`,
    backups: listOptimizerBackups(entry.gameId),
  };
}

module.exports = {
  scanGameOptimizationContext,
  applySafeConfigPatch,
  listOptimizerBackups,
  rollbackOptimizerBackup,
};
