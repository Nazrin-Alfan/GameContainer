const fs = require('node:fs');
const fsPromises = fs.promises;
const path = require('node:path');
const { isOnlineOrAntiCheatGame } = require('./utils');

const SKIP_SCAN_DIRS = new Set([
  'paks',
  'content',
  'movies',
  'videos',
  'audio',
  'sounds',
  'textures',
  'shaders',
  'shadercache',
  'locales',
  'localization',
  'node_modules',
  '.git',
  'crash',
  'crashes',
  'logs',
  'temp',
  'cache',
  '$recycle.bin',
]);

const ANTI_CHEAT_FILE_RULES = [
  {
    engine: 'Easy Anti-Cheat',
    exact: new Set([
      'easyanticheat',
      'easyanticheat_eos',
      'easyanticheat_eos_setup.exe',
      'easyanticheat_setup.exe',
      'easyanticheat_x64.dll',
      'easyanticheat_x86.dll',
      'start_protected_game.exe',
      'eac_launcher.exe',
    ]),
    patterns: [/^easyanticheat/i],
  },
  {
    engine: 'BattlEye',
    exact: new Set([
      'battleye',
      'beservice.exe',
      'beservice_x64.exe',
      'beclient.dll',
      'beclient_x64.dll',
    ]),
    patterns: [/_be\.exe$/i, /^beservice/i, /^beclient/i],
  },
  {
    engine: 'Riot Vanguard',
    exact: new Set(['vanguard', 'vgc.exe', 'vgtray.exe', 'vgk.sys']),
    patterns: [],
  },
  {
    engine: 'EA AntiCheat',
    exact: new Set([
      'eaanticheat',
      'eaanticheat.gameservicelauncher.exe',
      'eaanticheat.installer.exe',
      'eaanticheat.dll',
    ]),
    patterns: [/^eaanticheat/i],
  },
  {
    engine: 'Tencent ACE',
    exact: new Set(['anticheatexpert', 'sguard64.exe', 'sguardsvc64.exe', 'ace-base.sys', 'ace-tray.exe']),
    patterns: [/^sguard/i, /^anticheatexpert/i],
  },
  {
    engine: 'nProtect GameGuard',
    exact: new Set(['gameguard', 'gameguard.des', 'gamemon.des', 'gamemon64.des']),
    patterns: [/^gamemon/i],
  },
  {
    engine: 'HoYoverse Protect',
    exact: new Set(['mhyprot2.sys', 'mhyprot3.sys', 'hoyokprotect.sys', 'zfgamebrowser.exe']),
    patterns: [/^mhyprot/i, /^hoyokprotect/i],
  },
  {
    engine: 'NetEase NeacProtect',
    exact: new Set(['neacprotect.sys', 'neacsafe64.sys', 'neacclient.exe']),
    patterns: [/^neac(protect|safe|client)/i],
  },
  {
    engine: 'XIGNCODE3',
    exact: new Set(['xigncode', 'x3.xem', 'xnina.xem', 'xxd-0.xem']),
    patterns: [/^xigncode/i],
  },
  {
    engine: 'Ricochet',
    exact: new Set(['randgrid.sys']),
    patterns: [],
  },
  {
    engine: 'Denuvo Anti-Cheat',
    exact: new Set(['denuvo-anti-cheat.sys', 'denuvoanticheat']),
    patterns: [/^denuvo[-_]?anti[-_]?cheat/i],
  },
  {
    engine: 'PunkBuster / EQU8',
    exact: new Set(['pbsvc.exe', 'pbcl.dll', 'equ8_client', 'equ8_anticheat']),
    patterns: [/^equ8/i],
  },
];

const ANTI_CHEAT_PROCESS_LABELS = {
  vgc: 'Riot Vanguard',
  vgtray: 'Riot Vanguard',
  vgk: 'Riot Vanguard',
  beservice: 'BattlEye',
  beservice_x64: 'BattlEye',
  easyanticheat: 'Easy Anti-Cheat',
  easyanticheat_eos: 'Easy Anti-Cheat (EOS)',
  'eaanticheat.gameservice': 'EA AntiCheat',
  'eaanticheat.gameservicelauncher': 'EA AntiCheat',
  eaanticheatservice: 'EA AntiCheat',
  sguard64: 'Tencent ACE',
  sguardsvc64: 'Tencent ACE',
  'ace-tray': 'Tencent ACE',
  'anticheatexpert service': 'Tencent ACE',
  gamemon: 'nProtect GameGuard',
  gamemon64: 'nProtect GameGuard',
  neacclient: 'NetEase NeacProtect',
  neacsafe64: 'NetEase NeacProtect',
  hoyokprotect: 'HoYoverse Protect',
  mhyprot2: 'HoYoverse Protect',
  mhyprot3: 'HoYoverse Protect',
  randgrid: 'Ricochet Anti-Cheat',
  faceitservice: 'FACEIT Anti-Cheat',
  pbsvc: 'PunkBuster',
  equ8_anticheat: 'EQU8 Anti-Cheat',
  'valorant-win64-shipping': 'Riot Vanguard (Valorant aktif)',
  valorant: 'Riot Vanguard (Valorant aktif)',
  'league of legends': 'Riot Vanguard (LoL aktif)',
};

const BOOT_RESIDENT_AC_SET = new Set(['vgtray', 'vgk', 'vgc', 'faceitservice']);

const EXPANDED_ONLINE_TITLE_RE =
  /\b(delta force|arena breakout|once human|nikke|goddess of victory|gta online|fivem|redm|strinova|fragpunk|spectre divide|supervive|smite 2|paladins|albion online|guild wars 2|elder scrolls online|new world|path of exile|honkai star rail|star rail|wuthering|blue protocol|tower of fantasy|throne & liberty|maple ?story|ragnarok online|point blank|crossfire|sudden attack|lineage)\b/i;

function resolveScanRootDir(installDir = '', gamePath = '') {
  let candidate = String(installDir || '').trim();
  if (!candidate && gamePath) {
    candidate = path.dirname(String(gamePath).trim());
  }
  if (!candidate) return '';

  const resolved = path.win32.resolve(candidate);
  const low = resolved.toLowerCase();
  if (low.endsWith('\\binaries\\win64') || low.endsWith('\\binaries\\win32')) {
    const upTwo = path.win32.resolve(resolved, '..', '..');
    if (fs.existsSync(upTwo)) return upTwo;
  }
  return resolved;
}

function matchAntiCheatEntryName(entryName = '') {
  const low = String(entryName || '').trim().toLowerCase();
  if (!low) return '';
  for (const rule of ANTI_CHEAT_FILE_RULES) {
    if (rule.exact.has(low) || rule.patterns.some((re) => re.test(low))) {
      return rule.engine;
    }
  }
  return '';
}

function scanInstallDirForAntiCheat(installDir, gamePath = '', { maxDepth = 3, maxEntries = 600 } = {}) {
  const rootDir = resolveScanRootDir(installDir, gamePath);
  const dirKey = rootDir ? rootDir.toLowerCase() : '';
  const checkedAt = new Date().toISOString();

  if (!rootDir || !fs.existsSync(rootDir)) {
    return {
      version: 1,
      dirKey,
      detected: false,
      engines: [],
      matchedFiles: [],
      checkedAt,
    };
  }

  const enginesSet = new Set();
  const matchedFiles = [];
  let visited = 0;

  function walk(dir, depth) {
    if (depth > maxDepth || visited >= maxEntries) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      if (visited >= maxEntries) break;
      visited += 1;

      const engine = matchAntiCheatEntryName(ent.name);
      if (engine) {
        enginesSet.add(engine);
        if (matchedFiles.length < 10) {
          matchedFiles.push(path.relative(rootDir, path.join(dir, ent.name)) || ent.name);
        }
      }

      if (ent.isDirectory() && depth < maxDepth) {
        const lowDir = ent.name.toLowerCase();
        if (SKIP_SCAN_DIRS.has(lowDir)) continue;
        walk(path.join(dir, ent.name), depth + 1);
      }
    }
  }

  walk(rootDir, 0);

  return {
    version: 1,
    dirKey,
    detected: enginesSet.size > 0,
    engines: Array.from(enginesSet),
    matchedFiles,
    checkedAt,
  };
}

async function scanInstallDirForAntiCheatAsync(installDir, gamePath = '', { maxDepth = 3, maxEntries = 600 } = {}) {
  const rootDir = resolveScanRootDir(installDir, gamePath);
  const dirKey = rootDir ? rootDir.toLowerCase() : '';
  const checkedAt = new Date().toISOString();

  if (!rootDir) {
    return {
      version: 1,
      dirKey,
      detected: false,
      engines: [],
      matchedFiles: [],
      checkedAt,
    };
  }
  try {
    await fsPromises.access(rootDir);
  } catch {
    return {
      version: 1,
      dirKey,
      detected: false,
      engines: [],
      matchedFiles: [],
      checkedAt,
    };
  }

  const enginesSet = new Set();
  const matchedFiles = [];
  let visited = 0;

  async function walk(dir, depth) {
    if (depth > maxDepth || visited >= maxEntries) return;
    let entries;
    try {
      entries = await fsPromises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const ent of entries) {
      if (visited >= maxEntries) break;
      visited += 1;

      const engine = matchAntiCheatEntryName(ent.name);
      if (engine) {
        enginesSet.add(engine);
        if (matchedFiles.length < 10) {
          matchedFiles.push(path.relative(rootDir, path.join(dir, ent.name)) || ent.name);
        }
      }

      if (ent.isDirectory() && depth < maxDepth) {
        const lowDir = ent.name.toLowerCase();
        if (SKIP_SCAN_DIRS.has(lowDir)) continue;
        await walk(path.join(dir, ent.name), depth + 1);
      }
    }
  }

  await walk(rootDir, 0);

  return {
    version: 1,
    dirKey,
    detected: enginesSet.size > 0,
    engines: Array.from(enginesSet),
    matchedFiles,
    checkedAt,
  };
}

function detectAntiCheatNamesInText(text = '') {
  const raw = String(text || '');
  if (!raw) return [];
  const hits = [];
  if (/easy\s*anti[\s-]*cheat|\beac\b/i.test(raw)) hits.push('Easy Anti-Cheat');
  if (/battl\s*eye/i.test(raw)) hits.push('BattlEye');
  if (/ea\s*anti[\s-]*cheat|ea\s*javelin/i.test(raw)) hits.push('EA AntiCheat');
  if (/vanguard/i.test(raw)) hits.push('Riot Vanguard');
  if (/gameguard|nprotect/i.test(raw)) hits.push('nProtect GameGuard');
  if (/anti[\s-]*cheat\s*expert|tencent\s*ace/i.test(raw)) hits.push('Tencent ACE');
  if (/ricochet/i.test(raw)) hits.push('Ricochet');
  if (/punkbuster/i.test(raw)) hits.push('PunkBuster');
  if (/denuvo\s*anti[\s-]*cheat/i.test(raw)) hits.push('Denuvo Anti-Cheat');
  if (/valve\s*anti[\s-]*cheat|\bvac\b/i.test(raw)) hits.push('Valve Anti-Cheat (VAC)');
  return Array.from(new Set(hits));
}

function evaluateStoreOnlineSignals(metadata = {}) {
  const storeSignals = metadata?.storeSignals || {};
  const catIds = new Set(
    (Array.isArray(storeSignals.steamCategoryIds) ? storeSignals.steamCategoryIds : [])
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n))
  );
  const noticeText = [storeSignals.steamDrmNotice, storeSignals.steamAccountNotice].filter(Boolean).join(' | ');
  const igdbModes = (Array.isArray(storeSignals.igdbGameModes) ? storeSignals.igdbGameModes : []).map((m) =>
    String(m || '').trim().toLowerCase()
  );

  const engines = new Set(detectAntiCheatNamesInText(noticeText));
  const reasons = [];
  let isOnlineOnly = false;

  if (catIds.has(8)) {
    engines.add('Valve Anti-Cheat (VAC)');
    reasons.push('Terdeteksi Valve Anti-Cheat (VAC) di metadata Steam');
  }

  for (const eng of engines) {
    if (eng === 'Valve Anti-Cheat (VAC)' && catIds.has(8)) continue;
    reasons.push(`Metadata Steam mencantumkan anti-cheat: ${eng}`);
  }

  if (catIds.has(20)) {
    isOnlineOnly = true;
    reasons.push('Game MMO (Steam)');
  } else if ((catIds.has(36) || catIds.has(49)) && !catIds.has(2)) {
    isOnlineOnly = true;
    reasons.push('Mode Online PvP terdeteksi (Steam)');
  } else if ((catIds.has(1) || catIds.has(38)) && !catIds.has(2)) {
    isOnlineOnly = true;
    reasons.push('Game Multiplayer Online tanpa mode Single-Player (Steam)');
  }

  const hasSinglePlayerIgdb = igdbModes.some((m) => m.includes('single player'));
  const hasMmoOrBrIgdb = igdbModes.some((m) => m.includes('massively multiplayer') || m === 'mmo' || m.includes('battle royale'));
  const hasMultiIgdb = igdbModes.some((m) => m.includes('multiplayer') || m.includes('co-operative'));

  if (hasMmoOrBrIgdb) {
    isOnlineOnly = true;
    reasons.push('Mode MMO / Battle Royale (IGDB)');
  } else if (hasMultiIgdb && !hasSinglePlayerIgdb) {
    isOnlineOnly = true;
    reasons.push('Game Multiplayer tanpa mode Single-Player (IGDB)');
  }

  return {
    hasAntiCheat: engines.size > 0,
    isOnlineOnly,
    engines: Array.from(engines),
    reasons: Array.from(new Set(reasons)),
  };
}

function evaluateStaticOnlineSignals(game = null) {
  if (!game) return { isOnline: false, reasons: [] };
  const reasons = [];

  if (game.source === 'riot') {
    reasons.push('Game Riot Client (memerlukan Riot Vanguard)');
  }

  const title = String(game.name || '');
  if (isOnlineOrAntiCheatGame(game) || EXPANDED_ONLINE_TITLE_RE.test(title)) {
    if (game.source !== 'riot') {
      reasons.push('Teridentifikasi sebagai game online / kompetitif / live-service');
    }
  }

  return {
    isOnline: reasons.length > 0,
    reasons: Array.from(new Set(reasons)),
  };
}

function evaluateRuntimeSafetySnapshot(snapshot = null) {
  if (!snapshot || typeof snapshot !== 'object') {
    return { blocked: false, engines: [], reasons: [], warnings: [] };
  }

  const rawProcs = Array.isArray(snapshot.runningAntiCheat) ? snapshot.runningAntiCheat : [];
  const activeBlocking = [];
  const bootResident = [];

  for (const p of rawProcs) {
    const clean = String(p || '').trim().toLowerCase().replace(/\.exe$/i, '');
    if (!clean) continue;
    const label = ANTI_CHEAT_PROCESS_LABELS[clean] || String(p || '').trim();
    if (BOOT_RESIDENT_AC_SET.has(clean)) {
      bootResident.push(label);
    } else {
      activeBlocking.push(label);
    }
  }

  const engines = Array.from(new Set(activeBlocking));
  const reasons = [];
  if (engines.length > 0) {
    reasons.push(`Anti-Cheat sedang aktif di Windows: ${engines.join(', ')}`);
  }

  const warnings = [];
  if (bootResident.length > 0) {
    warnings.push(
      'Layanan anti-cheat background terdeteksi (Riot Vanguard / FACEIT). Aman untuk game offline selama game kompetitif tidak sedang berjalan.'
    );
  }
  const extConns = Number(snapshot.activeExternalConnections) || 0;
  if (extConns > 0) {
    warnings.push(`Game memiliki ${extConns} koneksi internet aktif (telemetry/cloud/online).`);
  }

  return {
    blocked: engines.length > 0,
    engines,
    reasons,
    warnings,
  };
}

function buildSafetyVerdictFromDiskScan(game, diskScan, expectedDirKey, liveRuntime) {
  const storeEval = evaluateStoreOnlineSignals(game.metadata);
  const staticEval = evaluateStaticOnlineSignals(game);
  const runtimeEval = liveRuntime ? evaluateRuntimeSafetySnapshot(liveRuntime) : null;

  const antiCheatEngines = Array.from(
    new Set([
      ...(Array.isArray(diskScan.engines) ? diskScan.engines : []),
      ...(storeEval.engines || []),
      ...(runtimeEval?.engines || []),
      ...(game.source === 'riot' ? ['Riot Vanguard'] : []),
    ])
  );

  const reasons = [];
  if (diskScan.detected && diskScan.engines?.length > 0) {
    reasons.push(`Terdeteksi file Anti-Cheat di folder game: ${diskScan.engines.join(', ')}`);
  }
  for (const r of storeEval.reasons) reasons.push(r);
  for (const r of staticEval.reasons) reasons.push(r);
  if (runtimeEval?.reasons?.length) {
    for (const r of runtimeEval.reasons) reasons.push(r);
  }

  const uniqueReasons = Array.from(new Set(reasons));
  const hasAntiCheat = antiCheatEngines.length > 0 || storeEval.hasAntiCheat || Boolean(runtimeEval?.blocked);
  const allowed = uniqueReasons.length === 0;
  const level = allowed ? 'safe_offline' : hasAntiCheat ? 'blocked_anticheat' : 'blocked_online';

  const layersChecked = [1, 2, 3];
  if (liveRuntime) {
    layersChecked.push(4, 5);
  }

  return {
    allowed,
    level,
    reasons: uniqueReasons,
    warnings: runtimeEval?.warnings || [],
    antiCheatEngines,
    layersChecked,
    checkedAt: new Date().toISOString(),
    diskSignature: {
      version: 1,
      dirKey: diskScan.dirKey || expectedDirKey,
      detected: Boolean(diskScan.detected),
      engines: Array.isArray(diskScan.engines) ? diskScan.engines : [],
      matchedFiles: Array.isArray(diskScan.matchedFiles) ? diskScan.matchedFiles : [],
      checkedAt: diskScan.checkedAt || new Date().toISOString(),
    },
  };
}

function evaluateGameSafety(game, { liveRuntime = null, forceDiskScan = false } = {}) {
  if (!game) {
    return {
      allowed: false,
      level: 'blocked_online',
      reasons: ['Data game tidak valid.'],
      warnings: [],
      antiCheatEngines: [],
      layersChecked: [],
      checkedAt: new Date().toISOString(),
      diskSignature: null,
    };
  }

  const expectedRoot = resolveScanRootDir(game.installDir, game.path);
  const expectedDirKey = expectedRoot ? expectedRoot.toLowerCase() : '';
  const cached = game.safetyCache;
  const cacheUsable =
    !forceDiskScan &&
    cached &&
    cached.version === 1 &&
    typeof cached.dirKey === 'string' &&
    cached.dirKey === expectedDirKey;

  const diskScan = cacheUsable
    ? cached
    : scanInstallDirForAntiCheat(game.installDir, game.path);

  return buildSafetyVerdictFromDiskScan(game, diskScan, expectedDirKey, liveRuntime);
}

async function evaluateGameSafetyAsync(game, { liveRuntime = null, forceDiskScan = false } = {}) {
  if (!game) {
    return {
      allowed: false,
      level: 'blocked_online',
      reasons: ['Data game tidak valid.'],
      warnings: [],
      antiCheatEngines: [],
      layersChecked: [],
      checkedAt: new Date().toISOString(),
      diskSignature: null,
    };
  }

  const expectedRoot = resolveScanRootDir(game.installDir, game.path);
  const expectedDirKey = expectedRoot ? expectedRoot.toLowerCase() : '';
  const cached = game.safetyCache;
  const cacheUsable =
    !forceDiskScan &&
    cached &&
    cached.version === 1 &&
    typeof cached.dirKey === 'string' &&
    cached.dirKey === expectedDirKey;

  const diskScan = cacheUsable
    ? cached
    : await scanInstallDirForAntiCheatAsync(game.installDir, game.path);

  return buildSafetyVerdictFromDiskScan(game, diskScan, expectedDirKey, liveRuntime);
}

module.exports = {
  ANTI_CHEAT_PROCESS_LABELS,
  scanInstallDirForAntiCheat,
  scanInstallDirForAntiCheatAsync,
  evaluateStoreOnlineSignals,
  evaluateStaticOnlineSignals,
  evaluateRuntimeSafetySnapshot,
  evaluateGameSafety,
  evaluateGameSafetyAsync,
};
