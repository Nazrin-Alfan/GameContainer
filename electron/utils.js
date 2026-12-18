const path = require('node:path');
const crypto = require('node:crypto');
const { validateImportRecipe } = require('./webMapImporter');

const ALLOWED_URI_PROTOCOLS = new Set([
  'steam:',
  'com.epicgames.launcher:',
  'riotclient:',
  'uplay:',
  'battlenet:',
  'origin2:',
  'origin:',
  'goggalaxy:',
  'rockstar:',
  'http:',
  'https:',
]);

const STEAM_IGNORED_APPIDS = new Set(['228980']); // Steamworks Common Redistributables
const STEAM_IGNORED_NAME_RE = /\b(proton|steam linux runtime|steamworks common redistributables|dedicated server|sdk)\b/i;

function normalizeGameName(name) {
  return String(name || '')
    .replace(/™|®|©/gi, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizePathKey(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  return path.win32.normalize(filePath).trim().toLowerCase();
}

const BLOCKED_LAUNCH_ENV_KEYS = new Set([
  'PATH',
  'PATHEXT',
  'COMSPEC',
  'SYSTEMROOT',
  'WINDIR',
  'TEMP',
  'TMP',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
  'HOME',
  'NODE_OPTIONS',
  'ELECTRON_RUN_AS_NODE',
  'LD_PRELOAD',
  'LD_LIBRARY_PATH',
]);

function sanitizeLaunchEnv(rawEnv) {
  if (!rawEnv || typeof rawEnv !== 'object' || Array.isArray(rawEnv)) return {};
  const out = {};
  for (const [rawKey, rawVal] of Object.entries(rawEnv)) {
    const key = String(rawKey || '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(key)) continue;
    const upper = key.toUpperCase();
    if (BLOCKED_LAUNCH_ENV_KEYS.has(upper) || upper.startsWith('RECOMPLAUNCHER_')) continue;
    if (rawVal == null) continue;
    const val = String(rawVal).replace(/[\r\n]/g, '').slice(0, 512);
    out[key] = val;
    if (Object.keys(out).length >= 24) break;
  }
  return out;
}

function migrateGameEntry(raw) {
  const item = raw && typeof raw === 'object' ? raw : {};
  const rawPath = typeof item.path === 'string' ? item.path.trim() : '';
  const rawLaunchUri = typeof item.launchUri === 'string' ? item.launchUri.trim() : '';
  const launchType = item.launchType === 'uri' || (!rawPath && rawLaunchUri) ? 'uri' : 'exe';

  const fallbackName = rawPath ? path.win32.basename(rawPath, path.win32.extname(rawPath)) : 'Untitled Game';
  const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : fallbackName;

  const installDir =
    typeof item.installDir === 'string' && item.installDir.trim()
      ? item.installDir.trim()
      : rawPath
        ? path.win32.dirname(rawPath)
        : '';

  const processName =
    typeof item.processName === 'string' && item.processName.trim()
      ? item.processName.trim()
      : rawPath && rawPath.toLowerCase().endsWith('.exe')
        ? path.win32.basename(rawPath)
        : '';

  const rawMeta = item.metadata && typeof item.metadata === 'object' ? item.metadata : {};
  const genres = Array.isArray(rawMeta.genres)
    ? rawMeta.genres.filter((g) => typeof g === 'string' && g.trim()).map((g) => g.trim())
    : [];

  const rating = typeof rawMeta.rating === 'number' && Number.isFinite(rawMeta.rating) ? rawMeta.rating : null;
  const released = typeof rawMeta.released === 'string' ? rawMeta.released : '';
  const description = typeof rawMeta.description === 'string' ? rawMeta.description : '';
  const screenshots = Array.isArray(rawMeta.screenshots)
    ? rawMeta.screenshots.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()).slice(0, 6)
    : [];
  const trailerUrl = typeof rawMeta.trailerUrl === 'string' ? rawMeta.trailerUrl.trim() : '';
  const rawSignals = rawMeta.storeSignals && typeof rawMeta.storeSignals === 'object' ? rawMeta.storeSignals : null;
  const storeSignals = rawSignals
    ? {
        steamCategoryIds: Array.isArray(rawSignals.steamCategoryIds)
          ? rawSignals.steamCategoryIds.map((n) => Number(n)).filter((n) => Number.isFinite(n))
          : [],
        steamDrmNotice: typeof rawSignals.steamDrmNotice === 'string' ? rawSignals.steamDrmNotice.slice(0, 300) : '',
        steamAccountNotice:
          typeof rawSignals.steamAccountNotice === 'string' ? rawSignals.steamAccountNotice.slice(0, 300) : '',
        igdbGameModes: Array.isArray(rawSignals.igdbGameModes)
          ? rawSignals.igdbGameModes.map((m) => String(m || '').trim()).filter(Boolean)
          : [],
      }
    : undefined;

  const rawSafetyCache = item.safetyCache && typeof item.safetyCache === 'object' ? item.safetyCache : null;
  const safetyCache =
    rawSafetyCache && rawSafetyCache.version === 1
      ? {
          version: 1,
          dirKey: typeof rawSafetyCache.dirKey === 'string' ? rawSafetyCache.dirKey : '',
          detected: Boolean(rawSafetyCache.detected),
          engines: Array.isArray(rawSafetyCache.engines) ? rawSafetyCache.engines.map(String) : [],
          matchedFiles: Array.isArray(rawSafetyCache.matchedFiles) ? rawSafetyCache.matchedFiles.map(String) : [],
          checkedAt: typeof rawSafetyCache.checkedAt === 'string' ? rawSafetyCache.checkedAt : '',
        }
      : null;

  const tags = Array.isArray(item.tags)
    ? Array.from(new Set(item.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim())))
    : [];

  const VALID_SOURCES = [
    'manual',
    'scan',
    'steam',
    'epic',
    'riot',
    'rockstar',
    'ubisoft',
    'gog',
    'emulator',
    'recomp',
  ];
  const source = VALID_SOURCES.includes(item.source) ? item.source : 'manual';

  // Legacy default-cover.jpg paths should resolve cleanly to empty so Generated Typographic Poster renders
  let cover = typeof item.cover === 'string' ? item.cover.trim() : '';
  if (cover === 'assets/default-cover.jpg' || cover === './assets/default-cover.jpg') {
    cover = '';
  }

  const launchEnv = sanitizeLaunchEnv(item.launchEnv);

  return {
    id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : crypto.randomUUID(),
    name,
    path: rawPath,
    launchType,
    launchUri: rawLaunchUri,
    launchArgs: typeof item.launchArgs === 'string' ? item.launchArgs : '',
    ...(Object.keys(launchEnv).length ? { launchEnv } : {}),
    installDir,
    processName,
    romPath: typeof item.romPath === 'string' ? item.romPath.trim() : '',
    source,
    externalId: typeof item.externalId === 'string' ? item.externalId : String(item.externalId || ''),
    icon: typeof item.icon === 'string' ? item.icon : '',
    cover,
    hero: typeof item.hero === 'string' ? item.hero.trim() : '',
    logo: typeof item.logo === 'string' ? item.logo.trim() : '',
    favorite: Boolean(item.favorite),
    disableAiOverlay: Boolean(item.disableAiOverlay),
    liveStateReaderEnabled: Boolean(item.liveStateReaderEnabled),
    safetyCache,
    tags,
    playtimeMinutes:
      typeof item.playtimeMinutes === 'number' && Number.isFinite(item.playtimeMinutes) && item.playtimeMinutes >= 0
        ? Math.round(item.playtimeMinutes)
        : 0,
    lastPlayedAt: typeof item.lastPlayedAt === 'string' && item.lastPlayedAt ? item.lastPlayedAt : null,
    metadata: {
      genres,
      rating,
      released,
      description,
      screenshots,
      trailerUrl,
      ...(storeSignals ? { storeSignals } : {}),
    },
    addedAt: typeof item.addedAt === 'string' && item.addedAt ? item.addedAt : new Date().toISOString(),
  };
}

function getGameDedupeKeys(game) {
  const keys = [];
  if (game.source && game.externalId) {
    keys.push(`ext:${game.source}:${String(game.externalId).toLowerCase()}`);
  }
  if (game.romPath) {
    keys.push(`rom:${normalizePathKey(game.romPath)}`);
  } else if (game.path && game.launchArgs && game.launchArgs.trim()) {
    keys.push(`path:${normalizePathKey(game.path)}|args:${game.launchArgs.trim().toLowerCase()}`);
  } else if (game.path) {
    keys.push(`path:${normalizePathKey(game.path)}`);
  }
  if (game.launchType === 'uri' && game.launchUri) {
    keys.push(`uri:${game.launchUri.trim().toLowerCase()}`);
  }
  return keys;
}

function deduplicateAndMerge(existingGames, incomingGames) {
  const merged = existingGames.map(migrateGameEntry);
  const seen = new Set();

  for (const g of merged) {
    for (const k of getGameDedupeKeys(g)) {
      seen.add(k);
    }
  }

  let addedCount = 0;
  let skippedCount = 0;

  for (const raw of incomingGames) {
    const entry = migrateGameEntry(raw);
    const keys = getGameDedupeKeys(entry);
    const isDuplicate = keys.some((k) => seen.has(k));

    if (isDuplicate) {
      skippedCount += 1;
      continue;
    }

    merged.push(entry);
    for (const k of keys) {
      seen.add(k);
    }
    addedCount += 1;
  }

  return { merged, addedCount, skippedCount };
}

function parseLaunchArgs(argsStr) {
  if (!argsStr || typeof argsStr !== 'string') return [];
  const args = [];
  let current = '';
  let quoteChar = null;

  for (let i = 0; i < argsStr.length; i += 1) {
    const ch = argsStr[i];
    if (quoteChar) {
      if (ch === quoteChar) {
        quoteChar = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quoteChar = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        args.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }

  if (current.length > 0) {
    args.push(current);
  }
  return args;
}

function isAllowedLaunchUri(uri) {
  if (!uri || typeof uri !== 'string') return false;
  try {
    const parsed = new URL(uri.trim());
    return ALLOWED_URI_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

function resolveSafeCoverPath(coversDir, requestedFilename) {
  if (!coversDir || !requestedFilename || typeof requestedFilename !== 'string') return null;

  let decoded;
  try {
    decoded = decodeURIComponent(requestedFilename).replace(/^\/+/, '');
  } catch {
    return null;
  }

  if (!decoded || decoded.includes('/') || decoded.includes('\\') || decoded.includes('..') || decoded.includes('\0')) {
    return null;
  }

  const base = path.basename(decoded);
  if (base !== decoded || base === '.' || base === '..') {
    return null;
  }

  const root = path.resolve(coversDir);
  const resolved = path.resolve(root, base);
  if (!resolved.startsWith(root + path.sep)) {
    return null;
  }
  return resolved;
}

function parseUrlShortcut(content) {
  if (!content || typeof content !== 'string') return null;
  const urlMatch = content.match(/^\s*URL\s*=\s*(.+?)\s*$/im);
  if (!urlMatch) return null;
  const iconMatch = content.match(/^\s*IconFile\s*=\s*(.+?)\s*$/im);
  return {
    url: urlMatch[1].trim(),
    iconFile: iconMatch ? iconMatch[1].trim() : '',
  };
}

function parseVdfLibraryFolders(content) {
  if (!content || typeof content !== 'string') return [];
  const paths = [];
  const seen = new Set();
  const re = /"path"\s+"([^"]+)"/gi;
  let match;
  while ((match = re.exec(content)) !== null) {
    const rawPath = match[1].replace(/\\\\/g, '\\').trim();
    const norm = normalizePathKey(rawPath);
    if (rawPath && !seen.has(norm)) {
      seen.add(norm);
      paths.push(rawPath);
    }
  }
  return paths;
}

function parseSteamAcfManifest(content, libraryPath) {
  if (!content || typeof content !== 'string') return null;
  const getField = (key) => {
    const m = content.match(new RegExp(`"${key}"\\s+"([^"]*)"`, 'i'));
    return m ? m[1].trim() : '';
  };

  const appid = getField('appid');
  const name = getField('name');
  const installdir = getField('installdir');

  if (!appid || !name || !installdir) return null;
  if (STEAM_IGNORED_APPIDS.has(appid) || STEAM_IGNORED_NAME_RE.test(name)) {
    return null;
  }

  const fullInstallDir = libraryPath
    ? path.win32.join(libraryPath, 'steamapps', 'common', installdir)
    : installdir;

  return {
    appid,
    name,
    installdir,
    installDir: fullInstallDir,
    sizeOnDisk: Number(getField('SizeOnDisk')) || 0,
  };
}

function parseEpicManifest(jsonStr) {
  if (!jsonStr || typeof jsonStr !== 'string') return null;
  let data;
  try {
    data = JSON.parse(jsonStr);
  } catch {
    return null;
  }

  if (!data || typeof data !== 'object') return null;
  if (data.bIsIncompleteInstall === true) return null;

  const name = typeof data.DisplayName === 'string' ? data.DisplayName.trim() : '';
  const appName = typeof data.AppName === 'string' ? data.AppName.trim() : '';
  const launchExe = typeof data.LaunchExecutable === 'string' ? data.LaunchExecutable.trim() : '';
  const installLocation = typeof data.InstallLocation === 'string' ? data.InstallLocation.trim() : '';

  if (!name || !appName || !launchExe || !installLocation) return null;

  const fullExePath = path.win32.join(installLocation, launchExe);

  return {
    name,
    path: fullExePath,
    launchType: 'uri',
    launchUri: `com.epicgames.launcher://apps/${encodeURIComponent(appName)}?action=launch&silent=true`,
    installDir: installLocation,
    processName: path.win32.basename(launchExe),
    source: 'epic',
    externalId: appName,
  };
}

const GENERIC_ROOT_DIRS = new Set([
  'games',
  'game',
  'game directory',
  'my games',
  'pc games',
  'steam',
  'steamapps',
  'common',
  'epic',
  'epic games',
  'program files',
  'program files (x86)',
  'programs',
  'ps4',
  'ps5',
  'pc',
  'repacks',
]);

const TECHNICAL_SUBDIRS = new Set([
  'bin',
  'bin32',
  'bin64',
  'binaries',
  'win32',
  'win64',
  'x64',
  'x86',
  'base',
  'game',
  'pal',
  'engine',
  'backup',
  'publish',
  'release',
  'retail',
  'shipping',
  'content',
]);

function cleanGameFolderName(rawName) {
  let s = String(rawName || '').trim();
  if (!s) return '';

  // Remove bracketed/parenthesized tags and repack/version suffixes
  s = s
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b(ankergames|fitgirl|dodi|steamrip|elamigos|codex|rune|tenoke|repack|portable|build\s*\d+|v\d+(?:\.\d+)+)\b/gi, ' ');

  // Replace underscores & dash separators
  s = s.replace(/_/g, ' ').replace(/\s*-\s*/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();

  // Split CamelCase and lowercase-to-digit boundaries only for single concatenated folder names
  if (!s.includes(' ')) {
    s = s
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/([a-z])(\d)/g, '$1 $2');
  }

  return s.replace(/\s+/g, ' ').trim();
}

function inferGameNameFromPath(exePath, scanRoot = '') {
  if (!exePath || typeof exePath !== 'string') return '';
  const normExe = path.win32.normalize(exePath);

  if (scanRoot && typeof scanRoot === 'string') {
    const normRoot = path.win32.normalize(scanRoot).replace(/[\\\/]+$/, '');
    if (normExe.toLowerCase().startsWith(normRoot.toLowerCase() + '\\')) {
      const rel = normExe.slice(normRoot.length + 1);
      const parts = rel.split(/[\\\/]+/).filter(Boolean);
      if (parts.length > 1) {
        const cleaned = cleanGameFolderName(parts[0]);
        if (cleaned) return cleaned;
      }
    }
  }

  const dir = path.win32.dirname(normExe);
  const rawSegments = dir
    .replace(/^[a-zA-Z]:[\\\/]*/, '')
    .split(/[\\\/]+/)
    .filter(Boolean);

  for (const seg of rawSegments) {
    const lower = seg.toLowerCase();
    if (GENERIC_ROOT_DIRS.has(lower)) continue;
    if (/^new folder(\s*\(\d+\))?$/i.test(lower)) continue;
    if (TECHNICAL_SUBDIRS.has(lower)) continue;
    const cleaned = cleanGameFolderName(seg);
    if (cleaned) return cleaned;
  }

  return cleanGameFolderName(path.win32.basename(normExe, path.win32.extname(normExe)));
}

function tokenizeTitle(str) {
  const norm = normalizeGameName(str).toLowerCase();
  if (!norm) return [];
  return norm
    .split(' ')
    .filter((w) => w.length >= 2 || /^[0-9ivx]$/.test(w));
}

function isGoodTitleMatch(queryName, candidateName) {
  const qNorm = normalizeGameName(queryName).toLowerCase();
  const cNorm = normalizeGameName(candidateName).toLowerCase();
  if (!qNorm || !cNorm) return false;
  if (qNorm === cNorm) return true;
  if (qNorm.length >= 5 && cNorm.includes(qNorm)) return true;

  const qTokens = tokenizeTitle(queryName);
  const cTokens = new Set(tokenizeTitle(candidateName));
  if (qTokens.length === 0 || cTokens.size === 0) return false;

  let matched = 0;
  for (const tok of qTokens) {
    if (cTokens.has(tok)) matched += 1;
  }
  return matched / qTokens.length >= 0.6;
}

const UNOFFICIAL_METADATA_RE =
  /\b(unreal engine|fan\s*(?:remake|game|recreation)|recomp(?:iled)?|decomp(?:ilation)?|randomizer|rom\s*hack|hd\s*texture|mod|beta|demo|alpha|soundtrack|ost|artbook|expansion\s*pass|dlc|online)\b/i;

const CONSOLE_PLATFORM_RULES = {
  'Nintendo Switch 2': { ids: [508], re: /\bnintendo\s*switch\s*2\b|\bswitch\s*2\b|\bns2\b/i },
  'Nintendo Switch': { ids: [130], re: /\bnintendo\s*switch\b(?!\s*2)|\bswitch\b(?!\s*2)|\bnx\b/i },
  'Nintendo 64': { ids: [4], re: /\bnintendo\s*64\b|\bn64\b/i },
  'Nintendo 3DS': { ids: [37, 137], re: /\b(?:new\s*)?nintendo\s*3ds\b|\b3ds\b/i },
  'Nintendo DS': { ids: [20, 159], re: /\bnintendo\s*ds\b|\bnds\b/i },
  GameCube: { ids: [21], re: /\bgamecube\b|\bngc\b/i },
  Wii: { ids: [5], re: /\bnintendo\s*wii\b(?!\s*u)|\bwii\b(?!\s*u)/i },
  'Wii U': { ids: [41], re: /\bwii\s*u\b|\bwiiu\b/i },
  SNES: { ids: [19, 58], re: /\bsnes\b|\bsuper\s*nintendo\b|\bsuper\s*famicom\b/i },
  NES: { ids: [18, 99], re: /\bnes\b|\bfamicom\b|\bnintendo\s*entertainment\s*system\b/i },
  'Game Boy Advance': { ids: [24], re: /\bgame\s*boy\s*advance\b|\bgba\b/i },
  'Game Boy': { ids: [33, 22], re: /\bgame\s*boy(?:\s*color)?\b(?!\s*advance)|\bgbc?\b/i },
  PlayStation: { ids: [7], re: /(?:^playstation$|\bplaystation\s*1\b|\bps1\b|\bpsx\b|\bsony\s*playstation\b(?!\s*[2345]))/i },
  'PlayStation 2': { ids: [8], re: /\bplaystation\s*2\b|\bps2\b/i },
  'PlayStation 3': { ids: [9], re: /\bplaystation\s*3\b|\bps3\b/i },
  'PlayStation 4': { ids: [48], re: /\bplaystation\s*4\b|\bps4\b/i },
  'PlayStation 5': { ids: [167], re: /\bplaystation\s*5\b|\bps5\b/i },
  'PlayStation Portable': { ids: [38], re: /\bplaystation\s*portable\b|\bpsp\b/i },
  'Xbox 360': { ids: [12], re: /\bxbox\s*360\b|\bx360\b/i },
  Xbox: { ids: [11], re: /(?:^xbox$|\bxbox\b(?!\s*(?:360|one|series))|\bog\s*xbox\b)/i },
  Dreamcast: { ids: [23], re: /\bdreamcast\b/i },
  'Sega Saturn': { ids: [32], re: /\bsaturn\b/i },
  'Sega Genesis': { ids: [29], re: /\bgenesis\b|\bmega\s*drive\b/i },
  'MS-DOS': { ids: [13], re: /\bdos\b|\bms-dos\b/i },
};

const MODERN_REMAKE_CONSOLES = new Set([
  'Nintendo Switch 2',
  'Nintendo Switch',
  'Nintendo 3DS',
  'PlayStation 4',
  'PlayStation 5',
  'Wii U',
  'Xbox 360',
]);

function scoreMetadataCandidate(queryName, candidate = {}, context = {}) {
  const qNorm = normalizeGameName(queryName).toLowerCase();
  const cNorm = normalizeGameName(candidate?.name || '').toLowerCase();
  if (!qNorm || !cNorm) return { ok: false, score: -999 };

  const altNorms = Array.isArray(candidate?.alternativeNames)
    ? candidate.alternativeNames.map((a) => normalizeGameName(a).toLowerCase()).filter(Boolean)
    : [];

  const qTokens = tokenizeTitle(queryName);
  const cTokens = tokenizeTitle(candidate?.name || '');
  if (qTokens.length === 0 || cTokens.length === 0) return { ok: false, score: -999 };

  const cSet = new Set(cTokens);
  const qSet = new Set(qTokens);
  let matchedInQ = 0;
  for (const tok of qTokens) {
    if (cSet.has(tok)) matchedInQ += 1;
  }

  const exactMain = cNorm === qNorm;
  const exactAlt = !exactMain && altNorms.includes(qNorm);

  if (!exactMain && !exactAlt && matchedInQ / qTokens.length < 0.6) {
    return { ok: false, score: -999 };
  }

  let score = 0;
  if (exactMain) {
    score += 100;
  } else if (exactAlt) {
    score += 88;
  } else {
    const qCov = matchedInQ / qTokens.length;
    const cCov = matchedInQ / cTokens.length;
    score += Math.round(qCov * 55 + cCov * 35);
    const extraTokens = cTokens.filter((t) => !qSet.has(t)).length;
    if (extraTokens > 1) {
      score -= Math.min(30, (extraTokens - 1) * 10);
    }
  }

  // Penalize fan-made, beta, recomp, mod, or DLC strings not requested in query
  let unofficialHit = false;
  const candRaw = `${candidate?.name || ''} ${(candidate?.alternativeNames || []).join(' ')}`;
  const cUnof = normalizeGameName(candRaw).match(UNOFFICIAL_METADATA_RE);
  if (cUnof) {
    const tokenWord = cUnof[1].toLowerCase();
    const qHasSameWord = normalizeGameName(queryName).toLowerCase().includes(tokenWord);
    if (!qHasSameWord) {
      score -= 90;
      unofficialHit = true;
    }
  }

  // IGDB game_type / category preference
  const gt = typeof candidate?.gameType === 'number'
    ? candidate.gameType
    : typeof candidate?.category === 'number'
      ? candidate.category
      : null;

  const consoleName = String(context?.consoleName || '').trim();
  if (gt === 0) {
    score += 25;
  } else if (gt === 8 || gt === 9) {
    score += 25;
    if (MODERN_REMAKE_CONSOLES.has(consoleName)) score += 10;
  } else if (gt === 10 || gt === 11) {
    score += 10;
  } else if (gt === 4) {
    score += 5;
  } else if (gt === 1 || gt === 2 || gt === 3 || gt === 13 || gt === 14) {
    score -= 45;
  } else if (gt === 5 || gt === 12) {
    score -= 90;
    unofficialHit = true;
  }

  // Platform / console matching
  if (consoleName && consoleName !== 'PC Port') {
    const rule = CONSOLE_PLATFORM_RULES[consoleName];
    const pIds = Array.isArray(candidate?.platformIds) ? candidate.platformIds : [];
    const pNames = Array.isArray(candidate?.platforms) ? candidate.platforms.map((p) => String(p || '')) : [];
    const hasPlatformInfo = pIds.length > 0 || pNames.length > 0;

    if (rule && hasPlatformInfo) {
      const idHit = rule.ids.some((id) => pIds.includes(id));
      const strHit = pNames.some((pn) => rule.re.test(pn));
      if (idHit || strHit) {
        score += 70;
      } else {
        const pcOnly =
          (pIds.length > 0 && pIds.every((id) => id === 6 || id === 14 || id === 3 || id === 13)) ||
          (pNames.length > 0 && pNames.every((pn) => /\b(pc|windows|mac|linux|web|browser)\b/i.test(pn)));
        score -= pcOnly ? 30 : 15;
      }
    }
  }

  // Popularity, cover, and year tie-breakers
  const popMetric = Math.max(
    0,
    (Number(candidate?.ratingCount) || 0) +
      (Number(candidate?.follows) || 0) +
      (Number(candidate?.hypes) || 0)
  );
  if (popMetric > 0) {
    score += Math.min(35, Math.round(Math.log10(1 + popMetric) * 11));
  }
  if (candidate?.hasCover) score += 8;

  const targetYear = Number(context?.year) || 0;
  const candYearMatch = String(candidate?.released || '').match(/^(\d{4})/);
  const candYear = candYearMatch ? Number(candYearMatch[1]) : 0;
  if (targetYear > 1970 && candYear > 1970 && Math.abs(targetYear - candYear) <= 1) {
    score += 15;
  }

  return {
    ok: score >= 45 && !(unofficialHit && !exactMain),
    score,
  };
}

const ALLOWED_DOWNLOAD_PROTOCOLS = new Set(['http:', 'https:', 'magnet:']);

function isAllowedDownloadUri(uri) {
  if (!uri || typeof uri !== 'string') return false;
  try {
    const parsed = new URL(uri.trim());
    return ALLOWED_DOWNLOAD_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

function sanitizeDownloadFilename(name, fallback = 'download.bin') {
  const raw = String(name || '').trim();
  if (!raw) return fallback;
  const cleaned = raw
    .replace(/\.\.+/g, '.')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

function parseCustomCatalogFeed(jsonData, sourceUrl = '') {
  if (!jsonData || typeof jsonData !== 'object') {
    throw new Error('Format JSON feed tidak valid.');
  }

  const rawList = Array.isArray(jsonData)
    ? jsonData
    : Array.isArray(jsonData.downloads)
      ? jsonData.downloads
      : Array.isArray(jsonData.items)
        ? jsonData.items
        : null;

  if (!rawList) {
    throw new Error('JSON feed harus berupa array atau memiliki properti "downloads" / "items".');
  }

  let fallbackName = 'Custom Source';
  if (sourceUrl) {
    try {
      fallbackName = new URL(sourceUrl).hostname;
    } catch {
      fallbackName = 'Custom Source';
    }
  }

  const feedName =
    !Array.isArray(jsonData) && typeof jsonData.name === 'string' && jsonData.name.trim()
      ? jsonData.name.trim()
      : fallbackName;

  const items = [];
  for (let i = 0; i < rawList.length; i += 1) {
    const row = rawList[i];
    if (!row || typeof row !== 'object') continue;
    const title = String(row.title || row.name || '').trim();
    if (!title) continue;

    const candidateUris = [];
    if (Array.isArray(row.uris)) {
      for (const u of row.uris) {
        if (typeof u === 'string' && isAllowedDownloadUri(u)) candidateUris.push(u.trim());
      }
    }
    if (typeof row.uri === 'string' && isAllowedDownloadUri(row.uri)) {
      candidateUris.push(row.uri.trim());
    }
    if (typeof row.url === 'string' && isAllowedDownloadUri(row.url)) {
      candidateUris.push(row.url.trim());
    }

    const uris = Array.from(new Set(candidateUris));
    if (uris.length === 0) continue;

    items.push({
      id: String(row.id || `custom-${i}-${title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12)}`),
      title,
      uris,
      fileSize: typeof row.fileSize === 'string' ? row.fileSize : typeof row.size === 'string' ? row.size : '',
      uploadDate: typeof row.uploadDate === 'string' ? row.uploadDate : '',
      genre: typeof row.genre === 'string' ? row.genre : '',
      thumbnail: typeof row.thumbnail === 'string' ? row.thumbnail : '',
      description: typeof row.description === 'string' ? row.description : '',
      source: 'custom',
      sourceName: feedName,
    });
  }

  return {
    name: feedName,
    url: sourceUrl,
    items,
  };
}

function getDriveRoot(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return '';
  const trimmed = targetPath.trim();
  if (!trimmed) return '';
  return path.win32.parse(trimmed).root || '';
}

function pruneMissingGames(games, existsFn) {
  const list = Array.isArray(games) ? games.map(migrateGameEntry) : [];
  const checkExists = typeof existsFn === 'function' ? existsFn : () => true;
  const kept = [];
  const removed = [];

  for (const game of list) {
    let shouldRemove = false;

    if (game.launchType === 'exe') {
      if (game.romPath) {
        const romRoot = getDriveRoot(game.romPath);
        const romRootMounted = !romRoot || Boolean(checkExists(romRoot));
        if (romRootMounted && !checkExists(game.romPath)) {
          shouldRemove = true;
        }
      }
      if (!shouldRemove && game.path) {
        const root = getDriveRoot(game.path);
        const rootMounted = !root || Boolean(checkExists(root));
        if (rootMounted && !checkExists(game.path)) {
          shouldRemove = true;
        }
      }
    } else if (game.launchType === 'uri') {
      if (game.source === 'steam' || game.source === 'epic') {
        const target = game.installDir || game.path;
        if (target) {
          const root = getDriveRoot(target);
          const rootMounted = !root || Boolean(checkExists(root));
          if (rootMounted) {
            if (game.installDir) {
              const dirMissing = !checkExists(game.installDir);
              const pathMissing = !game.path || !checkExists(game.path);
              if (dirMissing && pathMissing) {
                shouldRemove = true;
              }
            } else if (game.path && !checkExists(game.path)) {
              shouldRemove = true;
            }
          }
        }
      } else if (game.path && game.path.toLowerCase().endsWith('.url')) {
        const root = getDriveRoot(game.path);
        const rootMounted = !root || Boolean(checkExists(root));
        if (rootMounted && !checkExists(game.path)) {
          shouldRemove = true;
        }
      }
    }

    if (shouldRemove) {
      removed.push(game);
    } else {
      kept.push(game);
    }
  }

  return {
    kept,
    removed,
    removedCount: removed.length,
  };
}

function cleanRomTitle(filename) {
  if (!filename || typeof filename !== 'string') return '';
  let base = path.basename(filename, path.extname(filename));
  base = base
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\((?:USA|Europe|Japan|World|Rev\s*[^)]+|v\d[^)]*|Disc\s*\d+|En(?:,[A-Za-z]+)+)\)/gi, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[._]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base || path.basename(filename, path.extname(filename));
}

function isRomUpdateOrDlc(filename) {
  const base = path.basename(String(filename || ''), path.extname(String(filename || '')));
  return /\b(update|upd|dlc|patch)\b/i.test(base) || /\[(upd|dlc)\]/i.test(base);
}

function parseRiotProductSettingsYaml(yamlText) {
  if (!yamlText || typeof yamlText !== 'string') return { installPath: '', installRoot: '' };
  const fullMatch = yamlText.match(/^\s*product_install_full_path:\s*["']?([^"'\r\n]+)["']?/m);
  const rootMatch = yamlText.match(/^\s*product_install_root:\s*["']?([^"'\r\n]+)["']?/m);
  return {
    installPath: fullMatch ? path.win32.normalize(fullMatch[1].trim()) : '',
    installRoot: rootMatch ? path.win32.normalize(rootMatch[1].trim()) : '',
  };
}

function pickBestRawgTrailer(moviesPayload, detailPayload) {
  const results = Array.isArray(moviesPayload?.results) ? moviesPayload.results : [];
  const scored = results
    .map((m, idx) => {
      const hasMax = typeof m?.data?.max === 'string' && /^https?:\/\//i.test(m.data.max.trim());
      const rawUrl = hasMax ? m.data.max : m?.data?.['480'] || '';
      if (typeof rawUrl !== 'string') return null;
      const trimmed = rawUrl.trim();
      if (!/^https?:\/\//i.test(trimmed)) return null;

      const name = String(m?.name || '');
      let score = 0;
      if (hasMax) score += 2;
      if (/\b(official|main|launch|announcement|reveal|gameplay|trailer|1080p|2k|4k)\b/i.test(name)) score += 4;
      if (/\b(teaser|accolades|patch|soundtrack)\b/i.test(name)) score -= 3;
      return { url: trimmed, score, idx };
    })
    .filter(Boolean)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

  if (scored.length > 0) {
    return scored[0].url;
  }

  const clip = detailPayload?.clip;
  if (clip && typeof clip === 'object') {
    const clipCandidates = [
      clip.clips?.full,
      clip.clips?.['640'],
      clip.clip,
      clip.clips?.['320'],
    ];
    for (const candidate of clipCandidates) {
      if (typeof candidate === 'string' && /^https?:\/\//i.test(candidate.trim())) {
        return candidate.trim();
      }
    }
  }

  return '';
}

function extractRawgScreenshots(screenshotsPayload, limit = 6) {
  const results = Array.isArray(screenshotsPayload?.results) ? screenshotsPayload.results : [];
  const seen = new Set();
  const out = [];

  for (const item of results) {
    if (!item || item.is_deleted || typeof item.image !== 'string') continue;
    const trimmed = item.image.trim();
    if (!/^https?:\/\//i.test(trimmed) || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= limit) break;
  }

  return out;
}

const EDITION_SUFFIX_PATTERN =
  /\b(?:anniversary\s+edition|special\s+edition|definitive\s+edition|complete\s+edition|enhanced\s+edition|game\s+of\s+the\s+year\s+edition|game\s+of\s+the\s+year|goty\s+edition|goty|ultimate\s+edition|deluxe\s+edition|collector'?s\s+edition|collectors\s+edition|director'?s\s+cut|directors\s+cut|hd\s+remaster|remastered)\b/gi;

function stripEditionSuffixes(name = '') {
  if (!name || typeof name !== 'string') return '';
  return name
    .replace(EDITION_SUFFIX_PATTERN, ' ')
    .replace(/\benhanced\s*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractYouTubeVideoId(url = '') {
  if (!url || typeof url !== 'string') return '';
  const match = url.match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#&\s]*&)*v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})(?:[?&#/\s]|$)/i
  );
  return match ? match[1] : '';
}

const YT_STOPWORDS = new Set(['the', 'of', 'and', 'for', 'edition']);

function pickBestYouTubeTrailerFromHtml(html = '', gameName = '', maxCandidates = 4) {
  if (!html || typeof html !== 'string') return [];

  const re =
    /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]{0,900}?"title":\{"runs":\[\{"text":"([^"]+)"/g;
  const rawTokens = normalizeGameName(gameName || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !YT_STOPWORDS.has(t));

  const seen = new Set();
  const candidates = [];
  let match;
  let scanned = 0;

  while ((match = re.exec(html)) && scanned < 25) {
    scanned += 1;
    const videoId = match[1];
    if (seen.has(videoId)) continue;
    seen.add(videoId);

    const rawTitle = match[2]
      .replace(/\\u0026/g, '&')
      .replace(/\\u003d/gi, '=')
      .replace(/\\"/g, '"')
      .trim();

    const titleNorm = normalizeGameName(rawTitle).toLowerCase();
    const titleWords = new Set(titleNorm.split(/\s+/).filter(Boolean));
    let score = 0;

    if (rawTokens.length > 0) {
      let matched = 0;
      for (const tok of rawTokens) {
        if (titleWords.has(tok) || titleNorm.includes(tok)) matched += 1;
      }
      const overlapRatio = matched / rawTokens.length;
      if (overlapRatio >= 0.6) score += 6;
      else if (overlapRatio >= 0.35) score += 3;
      else score -= 6;
    }

    if (/\b(official|launch|reveal|announcement|overview)\s+(game\s+)?trailer\b/i.test(rawTitle)) {
      score += 6;
    } else if (/\b(trailer|nintendo direct|teaser)\b/i.test(rawTitle)) {
      score += 4;
    }

    if (
      /\b(soundtrack|ost|walkthrough|longplay|full gameplay|full game|review|reaction|tier list|speedrun|unboxing|let'?s play|guide|tips|part\s*1|episode\s*1|boss fight|ending)\b/i.test(
        rawTitle
      )
    ) {
      score -= 9;
    }

    if (score >= 0) {
      candidates.push({
        videoId,
        title: rawTitle,
        score,
        idx: candidates.length,
        url: `https://www.youtube.com/watch?v=${videoId}`,
      });
    }
  }

  return candidates
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
    .slice(0, maxCandidates)
    .map(({ videoId, title, url }) => ({ videoId, title, url }));
}

function buildIgdbImageUrl(imageId, size = 't_cover_big_2x') {
  if (typeof imageId !== 'string' || typeof size !== 'string') return '';
  const cleanId = imageId.trim();
  const cleanSize = size.trim();
  if (!/^[a-zA-Z0-9_-]+$/.test(cleanId) || !/^[a-zA-Z0-9_]+$/.test(cleanSize)) return '';
  return `https://images.igdb.com/igdb/image/upload/${cleanSize}/${cleanId}.jpg`;
}

function pickBestIgdbTrailer(videos = []) {
  if (!Array.isArray(videos) || videos.length === 0) return '';
  const scored = videos
    .map((v, idx) => {
      const vid = typeof v?.video_id === 'string' ? v.video_id.trim() : '';
      if (!/^[a-zA-Z0-9_-]{11}$/.test(vid)) return null;
      const name = String(v?.name || '');
      let score = 0;
      if (/\b(official|launch|reveal|announcement|overview)\s+(game\s+)?trailer\b/i.test(name)) score += 6;
      else if (/\b(trailer|gameplay)\b/i.test(name)) score += 3;
      if (/\b(teaser|soundtrack|ost|behind the scenes|dev diary|interview)\b/i.test(name)) score -= 4;
      return { vid, score, idx };
    })
    .filter(Boolean)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

  return scored[0] ? `https://www.youtube.com/watch?v=${scored[0].vid}` : '';
}

function parseIgdbGamePayload(game) {
  if (!game || !game.id) return null;

  const coverId = game.cover?.image_id || '';
  const coverUrl = buildIgdbImageUrl(coverId, 't_cover_big_2x');
  const coverThumb = buildIgdbImageUrl(coverId, 't_cover_big');

  const artworkUrls = (Array.isArray(game.artworks) ? game.artworks : [])
    .map((a) => buildIgdbImageUrl(a?.image_id, 't_1080p'))
    .filter(Boolean);
  const screenshotUrls = (Array.isArray(game.screenshots) ? game.screenshots : [])
    .map((s) => buildIgdbImageUrl(s?.image_id, 't_1080p'))
    .filter(Boolean);

  const heroUrl = artworkUrls[0] || screenshotUrls[0] || coverUrl;
  const heroThumb =
    buildIgdbImageUrl(game.artworks?.[0]?.image_id || game.screenshots?.[0]?.image_id, 't_screenshot_med') ||
    coverThumb;

  const seenShots = new Set();
  const screenshots = [];
  for (const url of [...screenshotUrls, ...artworkUrls]) {
    if (!url || seenShots.has(url)) continue;
    seenShots.add(url);
    screenshots.push(url);
    if (screenshots.length >= 6) break;
  }

  const trailerUrl = pickBestIgdbTrailer(game.videos);
  const genres = (Array.isArray(game.genres) ? game.genres : [])
    .map((g) => g?.name)
    .filter(Boolean)
    .slice(0, 4);
  const rating =
    typeof game.total_rating === 'number'
      ? Math.round(game.total_rating)
      : typeof game.aggregated_rating === 'number'
        ? Math.round(game.aggregated_rating)
        : null;
  const released =
    typeof game.first_release_date === 'number'
      ? new Date(game.first_release_date * 1000).toISOString().slice(0, 10)
      : '';
  const description = String(game.summary || '').trim().slice(0, 600);
  const platforms = (Array.isArray(game.platforms) ? game.platforms : [])
    .map((p) => p?.abbreviation || p?.name)
    .filter(Boolean)
    .slice(0, 3);
  const igdbGameModes = (Array.isArray(game.game_modes) ? game.game_modes : [])
    .map((m) => String(m?.name || '').trim())
    .filter(Boolean);

  return {
    id: String(game.id),
    officialName: game.name || '',
    coverUrl,
    coverThumb,
    fallbackCoverUrl: coverThumb || heroUrl,
    heroUrl,
    heroThumb,
    logoUrl: '',
    platforms,
    metadata: {
      genres,
      rating,
      released,
      description,
      screenshots,
      trailerUrl,
      storeSignals: {
        steamCategoryIds: [],
        steamDrmNotice: '',
        steamAccountNotice: '',
        igdbGameModes,
      },
    },
  };
}

const AI_PROVIDER_PRESETS = {
  antigravity: {
    id: 'antigravity',
    label: 'Antigravity (ACP)',
    protocol: 'acp',
    baseUrl: '',
    defaultModel: '',
    acpCommand: 'agy',
    acpArgs: 'acp',
    requiresKey: false,
    note: 'Resmi via agy acp (Agent Client Protocol) — pakai login Antigravity lokal, tanpa API key.',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    requiresKey: true,
    note: 'Cepat, mendukung Vision (Lihat Layar), tersedia free tier.',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI (GPT)',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true,
    note: 'OpenAI API resmi (mendukung Vision & chat).',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    requiresKey: true,
    note: 'Satu API key untuk berbagai model (Claude, Gemini, Llama, DeepSeek).',
  },
  groq: {
    id: 'groq',
    label: 'Groq Cloud',
    protocol: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    requiresKey: true,
    note: 'Inferensi super cepat & ada kuota gratis.',
  },
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    requiresKey: true,
    note: 'Model DeepSeek API resmi.',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-7-sonnet-latest',
    requiresKey: true,
    note: 'Claude API resmi (mendukung Vision & analisis konfigurasi).',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (Lokal)',
    protocol: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    defaultModel: 'qwen2.5:7b',
    requiresKey: false,
    note: '100% gratis & offline di PC Anda (gunakan model qwen2.5vl/llava untuk Vision).',
  },
  lmstudio: {
    id: 'lmstudio',
    label: 'LM Studio (Lokal)',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModel: 'local-model',
    requiresKey: false,
    note: 'Server lokal OpenAI-compatible di port 1234.',
  },
  custom: {
    id: 'custom',
    label: 'Custom URL / Proxy',
    protocol: 'openai',
    baseUrl: 'https://api.example.com/v1',
    defaultModel: '',
    requiresKey: false,
    note: 'Endpoint custom (vLLM, LiteLLM, Azure proxy, self-hosted API).',
  },
};

function extractAiActionProposals(markdownText = '') {
  if (!markdownText || typeof markdownText !== 'string') {
    return { cleanText: '', proposals: [] };
  }

  const proposals = [];
  const cleanText = markdownText
    .replace(/```gc-action\s*([\s\S]*?)```/gi, (_full, body) => {
      try {
        const parsed = JSON.parse(String(body || '').trim());
        if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') {
          if (parsed.type === 'add_checklist_items') {
            const items = Array.isArray(parsed.items)
              ? parsed.items
                  .map((item) => (typeof item === 'string' ? item.trim().slice(0, 220) : ''))
                  .filter(Boolean)
                  .slice(0, 12)
              : [];
            if (items.length > 0) {
              proposals.push({
                ...parsed,
                title: typeof parsed.title === 'string' ? parsed.title.trim().slice(0, 80) : '',
                items,
                pinHud: parsed.pinHud !== false,
                reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 180) : '',
              });
            }
          } else if (parsed.type === 'set_game_map') {
            try {
              const u = new URL(String(parsed.url || '').trim());
              if (u.protocol === 'https:' && !/^(?:localhost|127\.|10\.|192\.168\.)/i.test(u.hostname)) {
                proposals.push({
                  ...parsed,
                  url: u.href,
                  label: typeof parsed.label === 'string' ? parsed.label.trim().slice(0, 80) : u.hostname,
                  reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 180) : '',
                });
              }
            } catch {
              // Ignore invalid map URL in gc-action
            }
          } else if (parsed.type === 'save_native_map_pack') {
            if (Array.isArray(parsed.markers) && parsed.markers.length > 0) {
              proposals.push({
                ...parsed,
                label:
                  typeof parsed.label === 'string' && parsed.label.trim()
                    ? parsed.label.trim().slice(0, 100)
                    : 'Peta Native Ekstraksi AI',
                localImagePath:
                  typeof parsed.localImagePath === 'string' ? parsed.localImagePath.trim().slice(0, 500) : '',
                categories: Array.isArray(parsed.categories) ? parsed.categories.slice(0, 16) : [],
                markers: parsed.markers.slice(0, 3000),
                reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 180) : '',
              });
            }
          } else if (parsed.type === 'import_native_map_recipe') {
            const validated = validateImportRecipe(parsed);
            if (validated.ok) {
              proposals.push({
                ...parsed,
                ...validated.recipe,
                type: 'import_native_map_recipe',
                gameId: typeof parsed.gameId === 'string' ? parsed.gameId.trim() : '',
                reason: typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 180) : '',
              });
            }
          } else {
            proposals.push(parsed);
          }
        }
      } catch {
        // Ignore malformed gc-action JSON blocks cleanly
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanText, proposals };
}

function patchIniContent(rawText = '', changes = []) {
  const input = String(rawText || '');
  const list = Array.isArray(changes) ? changes.filter((c) => c && c.key) : [];
  if (list.length === 0) {
    return { nextText: input, diffs: [] };
  }

  const newline = input.includes('\r\n') ? '\r\n' : '\n';
  const lines = input ? input.split(/\r?\n/) : [];
  const diffs = [];

  for (const change of list) {
    const targetSection = String(change.section || '').trim();
    const targetKey = String(change.key || '').trim();
    const nextValue = String(change.value ?? '').trim();
    if (!targetKey) continue;

    let currentSection = '';
    let foundIdx = -1;
    let sectionHeaderIdx = -1;
    let sectionEndIdx = -1;

    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      const secMatch = trimmed.match(/^\[([^\]]+)\]$/);
      if (secMatch) {
        if (sectionHeaderIdx >= 0 && sectionEndIdx === -1) {
          sectionEndIdx = i;
        }
        currentSection = secMatch[1].trim();
        if (targetSection && currentSection.toLowerCase() === targetSection.toLowerCase()) {
          sectionHeaderIdx = i;
          sectionEndIdx = -1;
        }
        continue;
      }

      if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) continue;
      const eqPos = lines[i].indexOf('=');
      if (eqPos === -1) continue;

      const keyPart = lines[i].slice(0, eqPos).trim();
      const sameSection =
        (!targetSection && !currentSection) ||
        (targetSection && currentSection.toLowerCase() === targetSection.toLowerCase());

      if (sameSection && keyPart.toLowerCase() === targetKey.toLowerCase()) {
        foundIdx = i;
        const beforeVal = lines[i].slice(eqPos + 1).trim();
        lines[i] = `${keyPart}=${nextValue}`;
        diffs.push({ section: targetSection, key: keyPart, before: beforeVal, after: nextValue });
        break;
      }
    }

    if (foundIdx === -1) {
      if (!targetSection) {
        lines.unshift(`${targetKey}=${nextValue}`);
      } else if (sectionHeaderIdx >= 0) {
        const insertAt = sectionEndIdx >= 0 ? sectionEndIdx : lines.length;
        lines.splice(insertAt, 0, `${targetKey}=${nextValue}`);
      } else {
        if (lines.length > 0 && lines[lines.length - 1].trim() !== '') {
          lines.push('');
        }
        lines.push(`[${targetSection}]`, `${targetKey}=${nextValue}`);
      }
      diffs.push({ section: targetSection, key: targetKey, before: '(tidak ada)', after: nextValue });
    }
  }

  return {
    nextText: lines.join(newline),
    diffs,
  };
}

const ALLOWED_CONFIG_EXTENSIONS = new Set(['.ini', '.cfg', '.conf', '.json', '.yml', '.yaml', '.txt', '.toml']);

function isSafeConfigFilePath(targetPath, allowedRoots = []) {
  if (!targetPath || typeof targetPath !== 'string') return false;
  const resolved = path.win32.resolve(targetPath.trim());
  if (!resolved) return false;

  const lower = resolved.toLowerCase();
  if (lower.startsWith('c:\\windows\\') || lower.includes('\\system32\\')) {
    return false;
  }

  const ext = path.win32.extname(lower);
  if (!ALLOWED_CONFIG_EXTENSIONS.has(ext)) return false;

  const roots = Array.isArray(allowedRoots) ? allowedRoots.filter(Boolean) : [];
  if (roots.length === 0) return false;

  return roots.some((root) => {
    const cleanRoot = path.win32.resolve(String(root).trim()).toLowerCase().replace(/\\+$/, '');
    if (!cleanRoot) return false;
    return lower === cleanRoot || lower.startsWith(`${cleanRoot}\\`);
  });
}

const KNOWN_ONLINE_TITLE_RE =
  /\b(valorant|league of legends|teamfight tactics|2xko|counter-strike|cs2|cs:go|apex legends|fortnite|dota 2|overwatch|pubg|destiny 2|warframe|genshin impact|honkai|wuthering waves|zenless zone zero|helldivers 2|dead by daylight|rainbow six siege|call of duty|warzone|rocket league|ea sports fc|fifa \d+|fall guys|roblox|final fantasy xiv|world of warcraft|lost ark|naraka|marvel rivals|the finals|escape from tarkov|rust|dayz|sea of thieves|world of tanks|world of warships|throne and liberty|black desert)\b/i;

const ONLINE_GENRE_RE = /\b(mmo|massively multiplayer|moba|battle royale|mmorpg)\b/i;

function isOnlineOrAntiCheatGame(game, { hasAntiCheatFiles = false } = {}) {
  if (!game) return false;
  if (hasAntiCheatFiles) return true;
  if (game.source === 'riot') return true;

  const title = String(game.name || '');
  if (KNOWN_ONLINE_TITLE_RE.test(title)) return true;

  const genres = Array.isArray(game.metadata?.genres) ? game.metadata.genres : [];
  if (genres.some((g) => ONLINE_GENRE_RE.test(String(g || '')))) return true;

  const tags = Array.isArray(game.tags) ? game.tags : [];
  if (tags.some((t) => /\b(online|mmo|multiplayer|pvp|competitive)\b/i.test(String(t || '')))) {
    return true;
  }

  return false;
}

function extractAiToolCalls(markdownText = '') {
  if (!markdownText || typeof markdownText !== 'string') {
    return { cleanText: '', toolCalls: [] };
  }

  const toolCalls = [];
  const cleanText = markdownText
    .replace(/```gc-tool\s*([\s\S]*?)```/gi, (_full, body) => {
      try {
        const parsed = JSON.parse(String(body || '').trim());
        if (parsed && typeof parsed === 'object' && typeof parsed.tool === 'string') {
          toolCalls.push(parsed);
        }
      } catch {
        // Ignore malformed gc-tool block cleanly
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanText, toolCalls };
}

const BLOCKED_SYSTEM_PATH_PARTS = ['\\windows\\', '\\system32\\', '\\syswow64\\'];
const UNSAFE_JSON_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isBlockedSystemPath(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return false;
  const resolved = path.win32.resolve(targetPath.trim()).toLowerCase();
  return BLOCKED_SYSTEM_PATH_PARTS.some((part) => resolved.includes(part));
}

function validateAndBuildGameConfigPatch(existingGame, action = {}, existsFn = null) {
  const isNew = !existingGame;
  const base = existingGame && typeof existingGame === 'object' ? { ...existingGame } : {};
  const merged = { ...base };
  const changedFields = [];
  const act = action && typeof action === 'object' ? action : {};

  if (typeof act.name === 'string' && act.name.trim()) {
    const nextName = act.name.trim();
    if (nextName !== (base.name || '')) changedFields.push('name');
    merged.name = nextName;
  }

  if (act.launchType === 'exe' || act.launchType === 'uri') {
    if (act.launchType !== (base.launchType || '')) changedFields.push('launchType');
    merged.launchType = act.launchType;
  }

  let pathChanged = false;
  if (typeof act.path === 'string') {
    const nextPath = act.path.trim();
    if (nextPath) {
      if (isBlockedSystemPath(nextPath)) {
        return { ok: false, error: 'Path executable di folder sistem Windows tidak diizinkan.' };
      }
      if (typeof existsFn === 'function' && !existsFn(nextPath)) {
        return { ok: false, error: `File executable tidak ditemukan di disk: ${nextPath}` };
      }
    }
    pathChanged = nextPath !== (base.path || '');
    if (pathChanged) changedFields.push('path');
    merged.path = nextPath;
  }

  if (typeof act.romPath === 'string') {
    const nextRomPath = act.romPath.trim();
    if (nextRomPath) {
      if (isBlockedSystemPath(nextRomPath)) {
        return { ok: false, error: 'Path ROM di folder sistem Windows tidak diizinkan.' };
      }
      if (typeof existsFn === 'function' && !existsFn(nextRomPath)) {
        return { ok: false, error: `File ROM tidak ditemukan di disk: ${nextRomPath}` };
      }
    }
    if (nextRomPath !== (base.romPath || '')) changedFields.push('romPath');
    merged.romPath = nextRomPath;
  }

  if (typeof act.installDir === 'string') {
    const nextDir = act.installDir.trim();
    if (nextDir) {
      if (isBlockedSystemPath(nextDir)) {
        return { ok: false, error: 'Working directory di folder sistem Windows tidak diizinkan.' };
      }
      if (typeof existsFn === 'function' && !existsFn(nextDir)) {
        return { ok: false, error: `Folder instalasi tidak ditemukan di disk: ${nextDir}` };
      }
    }
    if (nextDir !== (base.installDir || '')) changedFields.push('installDir');
    merged.installDir = nextDir;
  } else if (pathChanged && merged.path) {
    const derivedDir = path.win32.dirname(merged.path);
    if (derivedDir && !isBlockedSystemPath(derivedDir)) {
      if (derivedDir !== (base.installDir || '')) changedFields.push('installDir');
      merged.installDir = derivedDir;
    }
  }

  if (typeof act.launchUri === 'string') {
    const nextUri = act.launchUri.trim();
    if (nextUri && !isAllowedLaunchUri(nextUri)) {
      return { ok: false, error: 'Launch URI tidak diizinkan.' };
    }
    if (nextUri !== (base.launchUri || '')) changedFields.push('launchUri');
    merged.launchUri = nextUri;
  }

  if (typeof act.launchArgs === 'string') {
    const nextArgs = act.launchArgs.trim();
    if (nextArgs !== (base.launchArgs || '')) changedFields.push('launchArgs');
    merged.launchArgs = nextArgs;
  }

  if (typeof act.processName === 'string') {
    const nextProc = act.processName.trim();
    if (nextProc !== (base.processName || '')) changedFields.push('processName');
    merged.processName = nextProc;
  } else if (pathChanged && merged.path && merged.path.toLowerCase().endsWith('.exe') && !merged.romPath) {
    const derivedProc = path.win32.basename(merged.path);
    if (derivedProc !== (base.processName || '')) changedFields.push('processName');
    merged.processName = derivedProc;
  }

  if (isNew && typeof act.source === 'string' && act.source.trim()) {
    merged.source = act.source.trim();
  }

  if (Array.isArray(act.tags)) {
    merged.tags = Array.from(
      new Set(act.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()))
    );
    changedFields.push('tags');
  }

  if (typeof act.favorite === 'boolean') {
    if (act.favorite !== Boolean(base.favorite)) changedFields.push('favorite');
    merged.favorite = act.favorite;
  }

  if (typeof act.disableAiOverlay === 'boolean') {
    if (act.disableAiOverlay !== Boolean(base.disableAiOverlay)) changedFields.push('disableAiOverlay');
    merged.disableAiOverlay = act.disableAiOverlay;
  }

  if (isNew && !merged.path && !merged.launchUri) {
    return { ok: false, error: 'Menambah game baru membutuhkan path executable atau Launch URI yang valid.' };
  }

  const updatedGame = migrateGameEntry(merged);
  return { ok: true, updatedGame, changedFields };
}

function applyJsonConfigChanges(jsonObj = {}, changes = []) {
  const nextObj =
    jsonObj && typeof jsonObj === 'object' && !Array.isArray(jsonObj)
      ? JSON.parse(JSON.stringify(jsonObj))
      : {};
  const list = Array.isArray(changes) ? changes : [];
  const diffs = [];

  for (const c of list) {
    if (!c || typeof c.key !== 'string') continue;
    const parts = c.key
      .split('.')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0 || parts.some((p) => UNSAFE_JSON_KEYS.has(p))) continue;

    let cur = nextObj;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const part = parts[i];
      if (!cur[part] || typeof cur[part] !== 'object' || Array.isArray(cur[part])) {
        cur[part] = {};
      }
      cur = cur[part];
    }

    const leafKey = parts[parts.length - 1];
    const before = cur[leafKey] !== undefined ? String(cur[leafKey]) : '(tidak ada)';
    let parsedVal = c.value;
    if (typeof parsedVal !== 'boolean' && typeof parsedVal !== 'number') {
      if (parsedVal === 'true') parsedVal = true;
      else if (parsedVal === 'false') parsedVal = false;
      else if (parsedVal !== '' && parsedVal !== null && parsedVal !== undefined && !Number.isNaN(Number(parsedVal))) {
        parsedVal = Number(parsedVal);
      }
    }
    cur[leafKey] = parsedVal;
    diffs.push({
      section: parts.slice(0, -1).join('.'),
      key: leafKey,
      before,
      after: String(parsedVal),
    });
  }

  return { nextObj, diffs };
}

module.exports = {
  ALLOWED_URI_PROTOCOLS,
  ALLOWED_DOWNLOAD_PROTOCOLS,
  normalizeGameName,
  normalizePathKey,
  cleanGameFolderName,
  inferGameNameFromPath,
  isGoodTitleMatch,
  scoreMetadataCandidate,
  isAllowedDownloadUri,
  sanitizeDownloadFilename,
  parseCustomCatalogFeed,
  migrateGameEntry,
  deduplicateAndMerge,
  getDriveRoot,
  pruneMissingGames,
  cleanRomTitle,
  isRomUpdateOrDlc,
  parseRiotProductSettingsYaml,
  parseLaunchArgs,
  sanitizeLaunchEnv,
  isAllowedLaunchUri,
  resolveSafeCoverPath,
  parseUrlShortcut,
  parseVdfLibraryFolders,
  parseSteamAcfManifest,
  parseEpicManifest,
  pickBestRawgTrailer,
  extractRawgScreenshots,
  stripEditionSuffixes,
  extractYouTubeVideoId,
  pickBestYouTubeTrailerFromHtml,
  buildIgdbImageUrl,
  pickBestIgdbTrailer,
  parseIgdbGamePayload,
  AI_PROVIDER_PRESETS,
  extractAiActionProposals,
  extractAiToolCalls,
  isOnlineOrAntiCheatGame,
  patchIniContent,
  isSafeConfigFilePath,
  validateAndBuildGameConfigPatch,
  applyJsonConfigChanges,
};
