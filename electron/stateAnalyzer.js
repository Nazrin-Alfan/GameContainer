const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { streamAiChat } = require('./aiClient');
const { resetAcpSession } = require('./acpClient');
const { getMemoryProfilesDir, validateMemoryProfile, readLiveMemoryState } = require('./memoryReader');
const {
  scanGvasProperties,
  extractUtf16Strings,
  extractAiStateProfileBlock,
  validateStateProfile,
  loadStateProfile,
  saveStateProfile,
  saveSharedDecoderTemplate,
  tryMatchSharedDecoder,
  executeStateProfile,
} = require('./stateProfileEngine');

const SKIP_FILE_EXTS = new Set([
  '.exe', '.dll', '.pak', '.ucas', '.utoc', '.so', '.dylib',
  '.mp4', '.mkv', '.webm', '.avi', '.mov',
  '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tga', '.dds', '.ico',
  '.wav', '.ogg', '.mp3', '.flac', '.bnk', '.wem',
  '.log', '.tmp', '.pdb', '.lib', '.obj', '.zip', '.7z', '.rar', '.bak', '.settings', '.cfg', '.vdf',
]);

const SKIP_CONFIG_FILES = new Set([
  'engine.ini',
  'game.ini',
  'gameusersettings.ini',
  'input.ini',
  'scalability.ini',
  'hardware.ini',
  'motosynth.ini',
  'synthesis.ini',
  'physxvehicles.ini',
  'variantmanagercontent.ini',
  'editorscriptingutilities.ini',
  'deviceprofiles.ini',
  'compat.ini',
  'lightmass.ini',
  'apexdestruction.ini',
  'steam_autocloud.vdf',
  'remotecache.vdf',
  'desktop.ini',
  'steam_emu.ini',
  'rune.ini',
  'flt.ini',
  'codex.ini',
  'onlinefix.ini',
]);

const INTERNAL_SUBDIR_RE = /^(win64|win32|wingdk|binaries|x64|x86|bin|bin64|bin32|game|retail|release|shipping|build|backup)$/i;
const GENERIC_DIR_NAMES = new Set([
  'base', 'bin', 'bin64', 'bin32', 'x64', 'x86', 'game', 'engine', 'binaries',
  'content', 'paks', 'config', 'saved', 'plugins', 'data', 'dlc', 'backup', 'cache',
  'win64', 'win32', 'wingdk', 'retail', 'release', 'shipping', 'build', 'save', 'saves',
]);
const NOISY_APPDATA_DIRS = new Set([
  'microsoft', 'google', 'adobe', 'nvidia', 'amd', 'intel', 'packages', 'temp',
  'cache', 'programs', 'npm', 'electron', 'game-container', 'discord', 'spotify',
  'antigravity', 'local', 'locallow', 'roaming', 'my music', 'my pictures', 'my videos',
  'windows', 'crashdumps', 'crashpad', 'crashreporter', 'crashreportclient', 'crashes',
  'd3dscache', 'squirreltemp', 'steam', 'goldberg steamemu saves', 'gse saves',
  'reloaded-mod-loader-ii',
]);

const GENERIC_SINGLE_MATCH_WORDS = new Set([
  'fantasy', 'legend', 'legends', 'desert', 'shadow', 'shadows', 'world', 'worlds',
  'story', 'stories', 'online', 'reload', 'reloaded', 'chronicles', 'adventure',
  'adventures', 'kingdom', 'kingdoms', 'dragon', 'monster', 'pocket', 'hunter',
  'racing', 'enhanced', 'remake', 'remastered', 'definitive', 'launcher', 'studio',
]);

function isNoisyDirName(dirName = '') {
  const low = String(dirName || '').trim().toLowerCase();
  if (!low) return true;
  if (NOISY_APPDATA_DIRS.has(low)) return true;
  if (/^crash(?:pad|report|dumps|es)/i.test(low)) return true;
  return false;
}

function foldAscii(text = '') {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function extractSequelMarkers(text = '') {
  const rawTokens = foldAscii(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const markers = new Set();
  for (const tok of rawTokens) {
    if (/^(?:[2-9]|1[0-9]|ii|iii|iv|v|vi|vii|viii|ix|x|xi|xii|xiii|xiv|xv|xvi)$/i.test(tok)) {
      markers.add(tok);
    }
  }
  return markers;
}

function getGameRootDirs(game) {
  const roots = new Set();
  const starts = [game?.installDir, game?.path ? path.dirname(game.path) : ''].filter(
    (d) => d && fs.existsSync(d)
  );
  for (const start of starts) {
    let cur = path.normalize(start);
    roots.add(cur);
    for (let hop = 0; hop < 3; hop += 1) {
      const base = path.basename(cur);
      if (!INTERNAL_SUBDIR_RE.test(base)) break;
      const parent = path.dirname(cur);
      if (!parent || parent === cur) break;
      roots.add(parent);
      // Ascend once more if parent is a nested Unreal project folder whose parent is Binaries or game dir
      cur = parent;
    }
  }
  return Array.from(roots);
}

function normalizeMatchTokens(text = '') {
  return foldAscii(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !['the', 'and', 'for', 'edition', 'win64', 'shipping', 'game', 'recomp'].includes(t));
}

function isGoodDirNameMatch(dirName = '', tokens = [], collapsedGameName = '', exactAliases = [], gameName = '') {
  if (isNoisyDirName(dirName)) return false;
  const low = foldAscii(dirName);
  const collapsedDir = low.replace(/[^a-z0-9]/g, '');
  if (!collapsedDir) return false;

  const gameMarkers = extractSequelMarkers(gameName || tokens.join(' '));
  const dirMarkers = extractSequelMarkers(dirName);
  if (gameMarkers.size > 0 && dirMarkers.size > 0) {
    let sharedMarker = false;
    for (const m of dirMarkers) {
      if (gameMarkers.has(m)) {
        sharedMarker = true;
        break;
      }
    }
    if (!sharedMarker) return false;
  }

  if (collapsedGameName && collapsedGameName.length >= 4 && collapsedDir === collapsedGameName) {
    return true;
  }
  const aliasSet = new Set(
    (Array.isArray(exactAliases) ? exactAliases : [])
      .map((a) => foldAscii(a).replace(/[^a-z0-9]/g, ''))
      .filter((a) => a.length >= 3)
  );
  if (aliasSet.has(collapsedDir)) {
    return true;
  }

  const gameTokens = Array.isArray(tokens) ? tokens : [];
  const tokenSet = new Set(gameTokens);
  const adjacentPairSet = new Set();
  for (let i = 0; i + 1 < gameTokens.length; i += 1) {
    adjacentPairSet.add(`${gameTokens[i]}${gameTokens[i + 1]}`);
  }

  const dirTokens = low
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !['the', 'and', 'for', 'edition', 'win64', 'shipping', 'game', 'recomp'].includes(t));
  if (dirTokens.length === 0) return false;

  let hits = 0;
  let hasCompoundPairHit = false;
  for (const dt of dirTokens) {
    if (tokenSet.has(dt) || aliasSet.has(dt)) {
      hits += 1;
    } else if (dt.length >= 7 && adjacentPairSet.has(dt)) {
      hits += 1;
      hasCompoundPairHit = true;
    }
  }

  if (dirTokens.length >= 2) {
    if (hasCompoundPairHit && hits >= 1) return true;
    return hits >= 2 && hits / dirTokens.length >= 0.6;
  }

  const single = dirTokens[0];
  if (aliasSet.has(single)) return true;
  if (gameTokens.length === 1 && single === gameTokens[0]) return true;
  if (single.length >= 6 && tokenSet.has(single) && !GENERIC_SINGLE_MATCH_WORDS.has(single)) {
    return true;
  }
  return false;
}

function detectSteamAppIdFromInstallDir(game) {
  if (game?.source === 'steam' && /^\d{3,10}$/.test(String(game?.externalId || ''))) {
    return String(game.externalId);
  }

  const searchDirs = Array.from(
    new Set([
      ...getGameRootDirs(game),
      game?.installDir,
      game?.path ? path.dirname(game.path) : '',
    ].filter((d) => d && fs.existsSync(d)))
  );

  const candidateFiles = [
    'steam_appid.txt',
    path.join('steam_settings', 'steam_appid.txt'),
    'steam_emu.ini',
    'rune.ini',
    'flt.ini',
    'codex.ini',
    'onlinefix.ini',
  ];

  for (const dir of searchDirs) {
    for (const rel of candidateFiles) {
      const full = path.join(dir, rel);
      if (!fs.existsSync(full)) continue;
      try {
        const txt = fs.readFileSync(full, 'utf8').slice(0, 2048);
        if (rel.endsWith('steam_appid.txt')) {
          const m = txt.match(/\b(\d{3,10})\b/);
          if (m) return m[1];
        } else {
          const m = txt.match(/^\s*AppId\s*=\s*(\d{3,10})/im);
          if (m) return m[1];
        }
      } catch {}
    }
  }
  return '';
}

function detectUnrealProjectNames(game) {
  const names = new Set();
  const exeBase = game?.path ? path.basename(game.path, path.extname(game.path)) : '';
  if (exeBase) {
    const stripped = exeBase.replace(/[-_](Win64|Win32|WinGDK)[-_]?(Shipping|Test|Debug)?$/i, '');
    if (stripped && stripped.length >= 2 && !GENERIC_DIR_NAMES.has(stripped.toLowerCase())) {
      names.add(stripped);
    }
  }

  const dirsToInspect = getGameRootDirs(game);

  for (const d of dirsToInspect) {
    const base = path.basename(d);
    if (/^[A-Za-z0-9_]{2,40}$/.test(base) && !GENERIC_DIR_NAMES.has(base.toLowerCase())) {
      if (fs.existsSync(path.join(d, 'Content', 'Paks')) || fs.existsSync(path.join(d, 'Binaries'))) {
        names.add(base);
      }
    }
    try {
      const entries = fs.readdirSync(d, { withFileTypes: true });
      for (const ent of entries) {
        if (!ent.isDirectory() || GENERIC_DIR_NAMES.has(ent.name.toLowerCase())) continue;
        const sub = path.join(d, ent.name);
        if (fs.existsSync(path.join(sub, 'Content', 'Paks')) || fs.existsSync(path.join(sub, 'Binaries'))) {
          names.add(ent.name);
        }
      }
    } catch {}
  }

  return Array.from(names);
}

function detectGameEngine(game, unrealProjectNames = []) {
  const checkDirs = Array.from(
    new Set([
      ...getGameRootDirs(game),
      game?.installDir,
      game?.path ? path.dirname(game.path) : '',
    ].filter((d) => d && fs.existsSync(d)))
  );

  for (const d of checkDirs) {
    if (fs.existsSync(path.join(d, 'UnityPlayer.dll'))) return 'Unity';
    if (fs.existsSync(path.join(d, 're_chunk_000.pak')) || fs.existsSync(path.join(d, 're2_chunk_000.pak'))) {
      return 'RE Engine';
    }
    if (fs.existsSync(path.join(d, 'www', 'data')) || fs.existsSync(path.join(d, 'data', 'System.json'))) {
      return 'RPG Maker';
    }
  }

  if (
    unrealProjectNames.length > 0 &&
    checkDirs.some(
      (d) =>
        fs.existsSync(path.join(d, 'Content', 'Paks')) ||
        /-Win(?:64|32|GDK)-Shipping\.exe$/i.test(game?.path || '')
    )
  ) {
    return 'Unreal Engine';
  }
  if (game?.source === 'recomp' || game?.source === 'emulator') {
    return game.source === 'emulator' ? 'Emulator / Console ROM' : 'Console Recomp';
  }
  return 'Native PC';
}

function findZlibStart(buf, maxScan = 64) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return -1;
  const limit = Math.min(buf.length - 2, maxScan);
  for (let i = 0; i <= limit; i += 1) {
    if (buf[i] === 0x78 && (buf[i + 1] === 0x9c || buf[i + 1] === 0xda || buf[i + 1] === 0x01)) {
      return i;
    }
  }
  return -1;
}

function fingerprintSaveFile(filePath, size) {
  const readBytes = Math.min(size, 262144);
  const fd = fs.openSync(filePath, 'r');
  let buf;
  try {
    buf = Buffer.allocUnsafe(readBytes);
    const actual = fs.readSync(fd, buf, 0, readBytes, 0);
    buf = buf.subarray(0, actual);
  } finally {
    fs.closeSync(fd);
  }

  let detectedFormat = 'binary';
  let preview = '';

  const head4 = buf.subarray(0, 4).toString('ascii');
  const trimmedHead = buf.subarray(0, 96).toString('utf8').replace(/^\uFEFF/, '').trimStart();

  if (head4 === 'GVAS') {
    detectedFormat = 'gvas';
    const props = scanGvasProperties(buf, 45);
    preview =
      props.length > 0
        ? props.map((p) => `${p.name} (${p.type}) = ${JSON.stringify(p.value)}`).join('\n')
        : '(Header GVAS terdeteksi; properti terkompresi/nested atau di luar 256 KB awal)';
  } else if (trimmedHead.startsWith('{') || trimmedHead.startsWith('[')) {
    const fullStr = size <= 262144 ? buf.toString('utf8').replace(/^\uFEFF/, '') : '';
    try {
      const parsed = fullStr ? JSON.parse(fullStr) : null;
      detectedFormat = 'json';
      if (parsed && typeof parsed === 'object') {
        const topKeys = Array.isArray(parsed)
          ? `Array(${parsed.length})`
          : `Keys: ${Object.keys(parsed).slice(0, 20).join(', ')}`;
        preview = `${topKeys}\n${JSON.stringify(parsed, null, 2).slice(0, 1400)}`;
      }
    } catch {
      detectedFormat = 'regex_text';
      preview = buf.subarray(0, 1400).toString('utf8');
    }
  } else if (trimmedHead.startsWith('<?xml') || /^<[A-Za-z_][\w:-]*[\s>]/.test(trimmedHead)) {
    detectedFormat = 'xml';
    preview = buf.subarray(0, 1400).toString('utf8');
  } else if (buf.length >= 3 && buf[0] === 0x1f && buf[1] === 0x8b && buf[2] === 0x08) {
    try {
      const rawFull = size <= 4 * 1024 * 1024 ? fs.readFileSync(filePath) : buf;
      const inf = zlib.gunzipSync(rawFull);
      const t = inf.subarray(0, 64).toString('utf8').trimStart();
      if (t.startsWith('{') || t.startsWith('[')) {
        detectedFormat = 'gzip_json';
        preview = inf.subarray(0, 1400).toString('utf8');
      } else {
        detectedFormat = 'binary';
        preview = inf.subarray(0, 900).toString('utf8');
      }
    } catch {
      detectedFormat = 'binary';
    }
  } else if (findZlibStart(buf, 64) >= 0) {
    const zOff = findZlibStart(buf, 64);
    try {
      const rawFull = size <= 8 * 1024 * 1024 ? fs.readFileSync(filePath) : buf;
      const inf = zlib.inflateSync(rawFull.subarray(zOff));
      if (inf.subarray(0, 4).toString('ascii') === 'GVAS') {
        detectedFormat = 'zlib_gvas';
        const props = scanGvasProperties(inf, 45);
        preview = props.map((p) => `${p.name} (${p.type}) = ${JSON.stringify(p.value)}`).join('\n');
      } else if (inf.subarray(0, 32).toString('utf8').trimStart().startsWith('{')) {
        detectedFormat = 'zlib_json';
        preview = inf.subarray(0, 1400).toString('utf8');
      }
    } catch {
      detectedFormat = 'binary';
    }
  } else if (/^(\[[A-Za-z0-9_.\s-]+\]|\w+\s*=)/m.test(trimmedHead) && /^[\x09\x0a\x0d\x20-\x7e]+$/.test(buf.subarray(0, Math.min(buf.length, 512)).toString('latin1'))) {
    detectedFormat = 'ini';
    preview = buf.subarray(0, 1400).toString('utf8');
  } else if (/^[\x09\x0a\x0d\x20-\x7e]+$/.test(buf.subarray(0, Math.min(buf.length, 512)).toString('latin1'))) {
    detectedFormat = 'regex_text';
    preview = buf.subarray(0, 1400).toString('utf8');
  } else if (head4 === 'SNFH' || buf.subarray(0, 8).toString('ascii') === 'SNFHFZLC') {
    detectedFormat = 'lz4_strings';
    const strings = Array.from(
      new Set((buf.toString('latin1').match(/[A-Za-z0-9][A-Za-z0-9_./:\- ]{3,64}/g) || []).slice(0, 50))
    ).slice(0, 25);
    const hex = buf.subarray(0, 40).toString('hex');
    preview = `Header hex (REDengine LZ4): ${hex}${strings.length ? `\nStrings: ${strings.join(' | ')}` : ''}`;
  } else if (buf.subarray(0, 15).toString('ascii') === 'SQLite format 3') {
    detectedFormat = 'sqlite';
    preview = '(Database SQLite format 3 terdeteksi — cocok diinspeksi dengan REA inspect_sqlite_database)';
  }

  if (!preview) {
    const u16Le = extractUtf16Strings(buf, false, 8192);
    const u16Be = u16Le ? '' : extractUtf16Strings(buf, true, 8192);
    const u16Merged = u16Le || u16Be;
    if (u16Merged) {
      detectedFormat = 'binary_utf16';
    }
    const hex = buf.subarray(0, 40).toString('hex');
    const strings = Array.from(
      new Set((buf.toString('latin1').match(/[A-Za-z][A-Za-z0-9_./:-]{3,48}/g) || []).slice(0, 40))
    ).slice(0, 20);
    const parts = [`Header hex: ${hex}`];
    if (u16Merged) {
      parts.push(`UTF-16 Header Strings:\n${u16Merged.split('\n').slice(0, 15).join('\n')}`);
    }
    if (strings.length > 0) {
      parts.push(`ASCII Strings: ${strings.join(', ')}`);
    }
    preview = parts.join('\n');
  }

  return {
    detectedFormat,
    preview: preview.slice(0, 1600),
  };
}

function discoverGameSaveArtifacts(game, settings = {}, { pid = 0 } = {}) {
  const unrealProjectNames = detectUnrealProjectNames(game);
  const steamAppId = detectSteamAppIdFromInstallDir(game);
  const engine = detectGameEngine(game, unrealProjectNames);

  const localAppData = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';
  const userProfile = process.env.USERPROFILE || '';
  const publicDir = process.env.PUBLIC || 'C:\\Users\\Public';

  const collapsedGameName = foldAscii(game?.name || '').replace(/[^a-z0-9]/g, '');
  const exeStem = game?.path ? path.basename(game.path, path.extname(game.path)) : '';
  const strippedExeStem = exeStem.replace(/[-_](Win64|Win32|WinGDK)[-_]?(Shipping|Test|Debug)?$/i, '');
  const exactAliases = Array.from(
    new Set([...unrealProjectNames, exeStem, strippedExeStem].filter((s) => s && !GENERIC_DIR_NAMES.has(s.toLowerCase())))
  );
  const tokens = Array.from(
    new Set([
      ...normalizeMatchTokens(game?.name || ''),
      ...unrealProjectNames.flatMap((n) => normalizeMatchTokens(n)),
      ...normalizeMatchTokens(exeStem),
    ])
  );

  const dirSet = new Set();
  const addDirIfExists = (d) => {
    if (d && fs.existsSync(d)) {
      try {
        if (fs.statSync(d).isDirectory()) dirSet.add(path.normalize(d));
      } catch {}
    }
  };

  // 1. Install dir & bounded game root save folders
  const installBases = Array.from(
    new Set([
      ...getGameRootDirs(game),
      game?.installDir,
      game?.path ? path.dirname(game.path) : '',
    ].filter(Boolean))
  );
  for (const base of installBases) {
    for (const sub of ['save', 'saves', 'saved', path.join('Saved', 'SaveGames'), 'userdata', 'profiles', path.join('www', 'save')]) {
      addDirIfExists(path.join(base, sub));
    }
  }

  // 2. Direct & fuzzy %LOCALAPPDATA% Saved/SaveGames (strictly SaveGames or exact game match)
  if (localAppData && fs.existsSync(localAppData)) {
    for (const un of unrealProjectNames) {
      addDirIfExists(path.join(localAppData, un, 'Saved', 'SaveGames'));
    }
    try {
      const localDirs = fs.readdirSync(localAppData, { withFileTypes: true }).filter((d) => d.isDirectory());
      for (const d of localDirs) {
        if (isNoisyDirName(d.name)) continue;
        const sg = path.join(localAppData, d.name, 'Saved', 'SaveGames');
        if (fs.existsSync(sg) && isGoodDirNameMatch(d.name, tokens, collapsedGameName, exactAliases, game?.name)) {
          addDirIfExists(sg);
        } else if (isGoodDirNameMatch(d.name, tokens, collapsedGameName, exactAliases, game?.name)) {
          addDirIfExists(path.join(localAppData, d.name));
        }
      }
    } catch {}
  }

  // 3. %APPDATA%, LocalLow, Documents (+ My Games), Saved Games (depth 1 & depth 2 <Publisher>/<Game>)
  const userRoots = [
    appData,
    userProfile ? path.join(userProfile, 'AppData', 'LocalLow') : '',
    userProfile ? path.join(userProfile, 'Documents') : '',
    userProfile ? path.join(userProfile, 'Documents', 'My Games') : '',
    userProfile ? path.join(userProfile, 'Saved Games') : '',
  ].filter((r) => r && fs.existsSync(r));

  for (const root of userRoots) {
    let level1 = [];
    try {
      level1 = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory());
    } catch {
      continue;
    }
    for (const d1 of level1) {
      if (isNoisyDirName(d1.name)) continue;
      const p1 = path.join(root, d1.name);
      if (isGoodDirNameMatch(d1.name, tokens, collapsedGameName, exactAliases, game?.name)) {
        addDirIfExists(p1);
      }
      // Check depth 2 (<Publisher>/<Game>) e.g. SEGA/METAPHOR or Studio/Game
      try {
        const level2 = fs.readdirSync(p1, { withFileTypes: true }).filter((d) => d.isDirectory());
        for (const d2 of level2) {
          if (isNoisyDirName(d2.name)) continue;
          if (isGoodDirNameMatch(d2.name, tokens, collapsedGameName, exactAliases, game?.name)) {
            addDirIfExists(path.join(p1, d2.name));
          }
        }
      } catch {}
    }
  }

  // 4. Steam / SteamEmu / RUNE / GSE dirs by Steam AppId
  if (steamAppId) {
    const emuRoots = [
      appData ? path.join(appData, 'Goldberg SteamEmu Saves', steamAppId) : '',
      appData ? path.join(appData, 'GSE Saves', steamAppId) : '',
      path.join(publicDir, 'Documents', 'Steam', 'RUNE', steamAppId),
      path.join(publicDir, 'Documents', 'Steam', 'CODEX', steamAppId),
      path.join(publicDir, 'Documents', 'OnlineFix', steamAppId),
    ].filter(Boolean);
    for (const r of emuRoots) addDirIfExists(r);

    const steamUserdataRoots = [
      settings?.steamPath ? path.join(settings.steamPath, 'userdata') : '',
      localAppData ? path.join(localAppData, 'Steam', 'userdata') : '',
      'C:\\Program Files (x86)\\Steam\\userdata',
    ].filter((r) => r && fs.existsSync(r));

    for (const su of steamUserdataRoots) {
      try {
        for (const uid of fs.readdirSync(su, { withFileTypes: true })) {
          if (uid.isDirectory()) {
            addDirIfExists(path.join(su, uid.name, steamAppId, 'remote'));
            addDirIfExists(path.join(su, uid.name, steamAppId));
          }
        }
      } catch {}
    }
  }

  // Collect candidate files from discovered dirs (max depth 3, skipping config/cache boilerplate)
  const fileMap = new Map();
  const collectFiles = (dir, baseDir, depth) => {
    if (fileMap.size >= 120) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (
          depth < 3 &&
          !/^(cache|logs|crash|crashreport|shader|config|windowsnoeditor|webcache|gpucache|code cache|blob_storage|temp|tmp)$/i.test(
            ent.name
          )
        ) {
          collectFiles(full, baseDir, depth + 1);
        }
        continue;
      }
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (SKIP_FILE_EXTS.has(ext)) continue;
      if (SKIP_CONFIG_FILES.has(ent.name.toLowerCase())) continue;
      try {
        const st = fs.statSync(full);
        if (st.size > 0 && st.size <= 32 * 1024 * 1024 && !fileMap.has(full)) {
          fileMap.set(full, {
            path: full,
            dir: baseDir,
            name: ent.name,
            size: st.size,
            mtimeMs: st.mtimeMs,
          });
        }
      } catch {}
    }
  };

  for (const d of dirSet) {
    collectFiles(d, d, 0);
  }

  const scoreSavePriority = (f) => {
    const low = f.path.toLowerCase();
    const ext = path.extname(f.name).toLowerCase();
    let score = 0;
    if (/(save|slot|profile|progress|world|player|chapter|checkpoint|srdr3)/i.test(low)) score += 3;
    if (['.sav', '.json', '.zsav', '.sl2', '.dat', '.bin', '.xml', '.rpgsave'].includes(ext)) score += 2;
    return score;
  };

  const ranked = Array.from(fileMap.values())
    .sort((a, b) => scoreSavePriority(b) - scoreSavePriority(a) || b.mtimeMs - a.mtimeMs)
    .slice(0, 6);

  const files = ranked.map((f) => {
    let fp = { detectedFormat: 'binary', preview: '' };
    try {
      fp = fingerprintSaveFile(f.path, f.size);
    } catch {}
    return {
      path: f.path,
      dir: f.dir,
      name: f.name,
      size: f.size,
      mtimeIso: new Date(f.mtimeMs).toISOString(),
      detectedFormat: fp.detectedFormat,
      preview: fp.preview,
    };
  });

  return {
    engine,
    steamAppId,
    unrealProjectNames,
    candidateDirs: Array.from(dirSet),
    totalCandidateFiles: fileMap.size,
    files,
    activePid: Number(pid) > 4 ? Number(pid) : 0,
    processName: game?.processName || (game?.path ? path.basename(game.path) : ''),
  };
}

const READABLE_SAVE_FORMATS = new Set([
  'json',
  'zlib_json',
  'gzip_json',
  'gvas',
  'zlib_gvas',
  'ini',
  'xml',
  'regex_text',
  'binary_utf16',
  'lz4_strings',
]);

function hasReadablePrimarySave(files = []) {
  const list = Array.isArray(files) ? files : [];
  if (list.length === 0) return false;
  const saveExtFiles = list.filter((f) => /\.(sav|sl2|zsav|rpgsave)$/i.test(f?.name || ''));
  if (saveExtFiles.length > 0) {
    return saveExtFiles.some((f) => READABLE_SAVE_FORMATS.has(f?.detectedFormat));
  }
  const primarySaveFiles = list.filter(
    (f) =>
      /\.(bin|dat)$/i.test(f?.name || '') ||
      /(save|slot|progress|account|profile|world|srdr3)/i.test(f?.name || '')
  );
  const filesToJudge = primarySaveFiles.length > 0 ? primarySaveFiles : list;
  return filesToJudge.some((f) => READABLE_SAVE_FORMATS.has(f?.detectedFormat));
}

function buildStateAnalyzerPrompts(game, recon, options = {}) {
  const opts = typeof options === 'string' ? { retryError: options } : options || {};
  const retryError = String(opts.retryError || '');
  const useDeepRea = Boolean(opts.useDeepRea);

  const deepReaRules = useDeepRea
    ? [
        'MODE ANALISIS MENDALAM (/reverse-engineer-anything + REA MCP):',
        '- Anda diperbolehkan memakai skill `/reverse-engineer-anything` dan tool MCP `rea` / read-only (`inspect_artifact`, `inspect_sqlite_database`, `open_binary`, `binary_overview`, `search_strings`, `read_bytes`, `analyze_function`, `inspect_pe_resources`, dll.) pada file save atau executable game offline ini.',
        '- BATASAN KEAMANAN KETAT: HANYA analisa **read-only** untuk telemetri progres/stats offline (HP, Stamina, Level, Uang/Rupee, Misi/Chapter, Lokasi, Persen Progres). DILARANG keras memodifikasi/patch biner, menulis ke memori proses, atau menyentuh DRM/anti-cheat.',
        '- BATAS EFISIENSI TOKEN: Maksimal 10 langkah tool; begitu struktur save atau offset RAM ditemukan, langsung hentikan tool dan tutup jawaban dengan blok ```gc-state-profile JSON.',
        '- Jika executable terproteksi/packed (mis. Denuvo), JANGAN langsung menyerah: periksa file save lokal dan terapkan algoritma dekripsi/dekompresi standar engine atau game tersebut (mis. XOR + bit-swap, AES, zlib/gzip/LZ4, atau chunk anchor) menggunakan `"format": "custom_decoder"` atau `"compression"` + `anchorText`/`anchorHex` dan verifikasi pada file save nyata.',
        '- Jika game memakai database SQLite, header biner khusus (`binary_offsets` / `binary_utf16` / `lz4_strings`), decoder JS sandbox (`custom_decoder`), atau struct memori statis yang stabil di executable, hasilkan `saveSource` dan/atau `ramProfile` di dalam blok ```gc-state-profile.',
      ]
    : [
        '- Semua folder, file save, format, dan cuplikan properti NYATA sudah dikumpulkan pada pesan user di bawah.',
        '- JANGAN memanggil tool eksternal/shell/terminal apa pun — cukup analisa data yang diberikan dan langsung kembalikan JSON.',
      ];

  const systemPrompt = [
    'Kamu adalah Analis Format Save & Memori Game otomatis di GameContainer.',
    'Tugasmu: berdasarkan dossier hasil pemindaian lokal (dan investigasi REA bila aktif), tentukan cara membaca state/progress game secara deklaratif atau melalui sandbox decoder agar launcher bisa membacanya langsung tanpa memanggil AI lagi di masa depan.',
    '',
    'ATURAN KETAT:',
    ...deepReaRules,
    '- Kembalikan TEPAT 1 blok fenced ```gc-state-profile ... ``` berisi JSON valid.',
    '- Pilih HANYA field/path/offset/regex yang benar-benar terbukti ada di file save atau hasil inspeksi REA nyata. Jangan mengarang key/offset!',
    '',
    'SKEMA JSON `gc-state-profile`:',
    '{',
    '  "version": 1,',
    `  "engine": "${recon.engine}",`,
    '  "strategy": "save_file" | "ram_only" | "unsupported",',
    '  "summary": "Penjelasan singkat 1 kalimat Bahasa Indonesia tentang lokasi & isi save atau RAM yang dibaca",',
    '  "saveSource": {',
    '    "dir": "<EXACT directory path file save>",',
    '    "filePattern": "<nama file atau glob sederhana seperti *.sav, *.json, atau SRDR3*>",',
    '    "recursive": true,',
    '    "pick": "newest" | "largest" | "exact",',
    '    "format": "json" | "zlib_json" | "gzip_json" | "gvas" | "zlib_gvas" | "ini" | "xml" | "regex_text" | "binary_strings" | "binary_utf16" | "lz4_strings" | "binary_offsets" | "custom_decoder",',
    '    "compression": "none" | "zlib" | "gzip" | "lz4",',
    '    "headerOffset": 0,',
    '    "xorKey": "",',
    '    "decoderCode": "<opsional, khusus custom_decoder: body fungsi JS yang mengembalikan { fields, summaryLine }>"',
    '  },',
    '  "fields": [',
    '    { "name": "mission", "label": "Misi / Progres", "path": "<key/path/regex>", "offset": "0x04", "anchorText": "", "anchorHex": "", "valueType": "utf16le", "unit": "" }',
    '  ],',
    '  "ramProfile": null',
    '}',
    '',
    'Catatan format `fields` & `custom_decoder`:',
    '- `json`/`zlib_json`/`gzip_json`: `path` pakai dot-path (misal `player.level`).',
    '- `gvas`/`zlib_gvas`: `path` pakai nama properti GVAS (misal `CurrentDay`).',
    '- `ini`/`xml`: `path` pakai `Section.Key` atau nama tag/atribut.',
    '- `regex_text`/`binary_strings`/`binary_utf16`/`lz4_strings`: `path` pakai regex singkat ber-capture group `(...)` maks 120 karakter.',
    '- `binary_offsets`: wajib isi `"offset"` (hex/int seperti `"0x04"` atau `"-0x08"`), `"valueType"` (`i8|u8|i16|u16|i32|u32|f32|f64|utf8|utf16le|utf16be`), optional `"endian": "LE"|"BE"`, dan optional `"anchorText"` atau `"anchorHex"` agar offset dibaca relatif terhadap penanda chunk/teks tersebut.',
    '- `custom_decoder`: isi `saveSource.decoderCode` (dijalankan di sandbox `node:vm` read-only 300ms dengan parameter `(data, helpers, fileName, files)` di mana `data` adalah `Uint8Array`, `files` berisi file sefolder, dan `helpers` menyediakan `inflateZlib`, `gunzip`, `decompressLz4`, `applyXor`, `scanGvas`, `readUtf16`, `aesDecrypt`, `toUtf8`, `toLatin1`, `toHex`, `findBytes`; kembalikan `{ fields: [{ name, label, value }], summaryLine }`, tanpa `require`/`process`/`fs`/`eval`/`constructor`).',
    '- `ramProfile` (opsional, untuk game berjalan via Read-Only RAM): `{ "id": "<slug>", "title": "<judul>", "gameMatch": "<regex>", "processNames": ["<exe>"], "moduleName": "<exe>", "anchors": { "base": { "pattern": "48 8B 05 ?? ?? ?? ??", "ripOffset": 3, "ripInstrLen": 7 } }, "fields": [{ "name": "hp", "label": "HP", "anchor": "base", "offsets": ["0x10"], "type": "i32", "unit": "" }] }`.',
    '- Maksimal 8 field paling informatif. Jika benar-benar terenkripsi penuh tanpa pola atau belum ada save/anchor RAM, set `"strategy": "unsupported"`.',
    '- PENTING: di dalam string JSON, escape semua backslash menjadi dua backslash (`C:\\\\Users\\\\...` dan regex `\\\\d+`, `\\\\(`), lalu tutup jawaban dengan blok ```gc-state-profile JSON yang valid.',
  ].join('\n');

  const fileBlocks =
    recon.files.length > 0
      ? recon.files
          .map(
            (f, idx) =>
              `[File #${idx + 1}] ${f.name}\n- Path: ${f.path}\n- Dir: ${f.dir}\n- Size: ${f.size} bytes | Updated: ${f.mtimeIso}\n- Format Terdeteksi: ${f.detectedFormat}\n- Cuplikan Struktur/Properti:\n${f.preview}`
          )
          .join('\n\n')
      : '(Tidak ditemukan file save lokal di direktori game maupun AppData/SteamEmu/Documents standar).';

  const userLines = [
    `Game: ${game?.name || 'Unknown'}`,
    `Path EXE: ${game?.path || '-'}`,
    `Install Dir: ${game?.installDir || '-'}`,
    `Process Name: ${recon.processName || '-'}${recon.activePid ? ` (PID aktif: ${recon.activePid})` : ''}`,
    `Engine Terdeteksi: ${recon.engine}`,
    recon.steamAppId ? `Steam AppID: ${recon.steamAppId}` : '',
    recon.unrealProjectNames.length > 0 ? `Unreal Project: ${recon.unrealProjectNames.join(', ')}` : '',
    `Folder Kandidat (${recon.candidateDirs.length}): ${recon.candidateDirs.join(' | ') || '(kosong)'}`,
    '',
    '=== SAMPEL FILE SAVE LOKAL ===',
    fileBlocks,
  ].filter(Boolean);

  if (retryError) {
    userLines.push(
      '',
      `=== KOREKSI WAJIB ===`,
      `Profil JSON sebelumnya gagal diuji dengan error: ${retryError}`,
      'Perbaiki `saveSource` / `fields` / `ramProfile` agar benar-benar valid dan cocok dengan file/biner nyata.'
    );
  }

  return {
    systemPrompt,
    userPrompt: userLines.join('\n'),
  };
}

function finalizeAnalyzedState(execRes) {
  const lines = String(execRes.promptBlock || '').split(/\r?\n/);
  const kept = [];
  let len = 0;
  for (const line of lines) {
    const next = len + (kept.length > 0 ? 1 : 0) + line.length;
    if (next > 750) break;
    kept.push(line);
    len = next;
  }
  const promptBlock = kept.length > 0 ? kept.join('\n') : String(execRes.promptBlock || '').slice(0, 750);
  const signature = crypto
    .createHash('sha1')
    .update(`${execRes.summaryLine || ''}\n${promptBlock}`)
    .digest('hex')
    .slice(0, 12);
  return { ...execRes, promptBlock, signature };
}

function persistRamProfileIfPresent(profile, userDataDir) {
  if (!profile?.ramProfile || !userDataDir) return null;
  const memCheck = validateMemoryProfile(profile.ramProfile);
  if (!memCheck.ok) return null;
  const mpDir = getMemoryProfilesDir(userDataDir);
  fs.mkdirSync(mpDir, { recursive: true });
  fs.writeFileSync(
    path.join(mpDir, `${memCheck.profile.id}.json`),
    JSON.stringify(memCheck.profile, null, 2),
    'utf8'
  );
  return memCheck.profile;
}

async function analyzeGameStateWithAi({
  game,
  settings = {},
  userDataDir = '',
  pid = 0,
  mode = 'auto',
  force = false,
  getPermissionMode = null,
  onProgress,
} = {}) {
  if (!game?.id) {
    return { ok: false, error: 'Game tidak valid.' };
  }

  const chatKey = `state-analyzer:${game.id}`;
  const requestId = `analyze-${game.id}-${Date.now()}`;

  if (!force && userDataDir) {
    const existingProfile = loadStateProfile(game.id, userDataDir);
    if (existingProfile && existingProfile.strategy === 'save_file') {
      onProgress?.({
        gameId: game.id,
        requestId,
        stage: 'scanning',
        message: `Memeriksa tool pembaca tersimpan untuk ${game.name}...`,
      });
      const existingExec = executeStateProfile(existingProfile);
      if (existingExec?.ok) {
        const savedRam = existingProfile.ramProfile ? persistRamProfileIfPresent(existingProfile, userDataDir) : null;
        const reusedState = finalizeAnalyzedState({
          ...existingExec,
          ramProfileAvailable: Boolean(savedRam),
          ramProfileTitle: savedRam?.title || '',
        });
        onProgress?.({
          gameId: game.id,
          requestId,
          stage: 'done',
          ok: true,
          state: reusedState,
          summary: existingProfile.summary,
          message: `Memakai tool tersimpan! ${reusedState.summaryLine}`,
        });
        return {
          ok: true,
          analyzed: false,
          reusedSavedTool: true,
          profile: existingProfile,
          state: reusedState,
          summary: existingProfile.summary,
        };
      }
    } else if (existingProfile && existingProfile.strategy === 'ram_only' && existingProfile.ramProfile) {
      const savedRam = persistRamProfileIfPresent(existingProfile, userDataDir);
      if (savedRam) {
        let liveRam = null;
        if (Number(pid) > 4) {
          liveRam = await readLiveMemoryState(game, Number(pid), userDataDir);
        }
        const reusedRamState = liveRam?.ok
          ? finalizeAnalyzedState({
              ...liveRam,
              ramProfileAvailable: true,
              ramProfileTitle: savedRam.title,
              analysisSummary: existingProfile.summary,
            })
          : {
              ok: true,
              gameType: 'ram_profile_ready',
              ramAttached: false,
              ramProfileAvailable: true,
              ramProfileTitle: savedRam.title,
              sourceLabel: `Profil RAM Siap (${savedRam.title})`,
              summaryLine: `Profil RAM "${savedRam.title}" tersimpan — jalankan game untuk membaca RAM langsung`,
              fields: {},
              analysisSummary: existingProfile.summary,
              promptBlock: '',
              updatedAt: new Date().toISOString(),
            };
        onProgress?.({
          gameId: game.id,
          requestId,
          stage: 'done',
          ok: true,
          state: reusedRamState,
          summary: existingProfile.summary,
          message: reusedRamState.summaryLine,
        });
        return {
          ok: true,
          analyzed: false,
          reusedSavedTool: true,
          profile: existingProfile,
          state: reusedRamState,
          summary: existingProfile.summary,
        };
      }
    }
  }

  onProgress?.({
    gameId: game.id,
    requestId,
    stage: 'scanning',
    message: `Memindai folder game & lokasi file save ${game.name}...`,
  });

  const recon = discoverGameSaveArtifacts(game, settings, { pid });

  if (!force && userDataDir && recon.files.length > 0) {
    onProgress?.({
      gameId: game.id,
      requestId,
      stage: 'scanning',
      message: `Memeriksa pustaka tool decoder untuk format save serupa...`,
    });
    const sharedHit = tryMatchSharedDecoder(game, recon, userDataDir);
    if (sharedHit?.ok) {
      const savedRam = sharedHit.profile.ramProfile ? persistRamProfileIfPresent(sharedHit.profile, userDataDir) : null;
      const sharedState = finalizeAnalyzedState({
        ...sharedHit.execRes,
        sourceLabel: `${sharedHit.execRes.sourceLabel} · Pustaka (${sharedHit.template.originGameName})`,
        ramProfileAvailable: Boolean(savedRam),
        ramProfileTitle: savedRam?.title || '',
      });
      onProgress?.({
        gameId: game.id,
        requestId,
        stage: 'done',
        ok: true,
        state: sharedState,
        summary: sharedHit.profile.summary,
        message: `Berhasil memakai tool pustaka (${sharedHit.template.originGameName})! ${sharedState.summaryLine}`,
      });
      return {
        ok: true,
        analyzed: false,
        reusedSavedTool: true,
        reusedSharedDecoder: true,
        originGameName: sharedHit.template.originGameName,
        profile: sharedHit.profile,
        state: sharedState,
        summary: sharedHit.profile.summary,
      };
    }
  }

  const isAcp = settings?.aiProtocol === 'acp' || settings?.aiProvider === 'antigravity';
  if (mode === 'deep_rea' && !isAcp) {
    const msg = 'Deep REA membutuhkan provider Antigravity ACP. Pilih Antigravity ACP di Pengaturan → AI Companion.';
    onProgress?.({ gameId: game.id, requestId, stage: 'error', ok: false, error: msg });
    return { ok: false, analyzed: true, error: msg };
  }

  const hasReadableLocalSave = hasReadablePrimarySave(recon.files);
  const useDeepRea = Boolean(isAcp && mode === 'deep_rea');

  if (!useDeepRea && recon.files.length > 0 && !hasReadableLocalSave) {
    const msg =
      'File save utama berformat biner yang belum terbaca langsung. Klik tombol Deep REA untuk membedah formatnya dan menyimpan tool pembacanya.';
    onProgress?.({ gameId: game.id, requestId, stage: 'error', ok: false, needsDeepRea: true, error: msg });
    return { ok: false, analyzed: true, needsDeepRea: true, error: msg };
  }

  let scanMessage;
  if (useDeepRea) {
    scanMessage = `Menjalankan analisis mendalam (REA /reverse-engineer-anything) untuk ${game.name}...`;
  } else if (recon.files.length === 0) {
    scanMessage = `Belum ditemukan file save lokal — AI sedang menganalisa struktur ${game.name}...`;
  } else if ((recon.totalCandidateFiles || recon.files.length) > recon.files.length) {
    scanMessage = `Menganalisa ${recon.files.length} sampel teratas dari ${recon.totalCandidateFiles} file kandidat...`;
  } else {
    scanMessage = `Ditemukan ${recon.files.length} file kandidat — AI sedang menganalisa strukturnya...`;
  }

  onProgress?.({
    gameId: game.id,
    requestId,
    deepRea: useDeepRea,
    stage: 'analyzing',
    message: scanMessage,
  });

  let lastRetryError = '';
  let lastRawReplySnippet = '';
  let lastDeniedTools = [];
  let lastStopReason = '';
  let needsSynthesisFollowUp = false;
  let finalProfile = null;
  let finalExec = null;
  const sessionChatKey = `${chatKey}:session`;

  const effectivePermResolver = () => {
    if (!useDeepRea) return 'reject-all';
    const userMode = typeof getPermissionMode === 'function' ? getPermissionMode() : settings?.aiAcpPermissionMode;
    return userMode === 'auto-allow' ? 'auto-allow' : 'read-only';
  };

  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const isSynthesisFollowUp = attempt === 1 && useDeepRea && needsSynthesisFollowUp;
      const { systemPrompt, userPrompt } = buildStateAnalyzerPrompts(game, recon, {
        retryError: lastRetryError,
        useDeepRea: isSynthesisFollowUp ? false : useDeepRea,
      });

      const promptMessages = isSynthesisFollowUp
        ? [
            {
              id: `u-${attempt}`,
              role: 'user',
              content:
                'Hentikan pemanggilan tool. Berdasarkan hasil inspeksi yang sudah kamu lakukan pada sesi ini, langsung tulis TEPAT 1 blok fenced ```gc-state-profile JSON yang valid (gunakan "strategy": "unsupported" dan jelaskan alasannya di "summary" jika file save benar-benar terenkripsi penuh tanpa offset/RAM yang terbaca).',
            },
          ]
        : [{ id: `u-${attempt}`, role: 'user', content: userPrompt }];

      if (isSynthesisFollowUp) {
        onProgress?.({
          gameId: game.id,
          requestId,
          deepRea: true,
          stage: 'analyzing',
          message: `Menyusun blok profil JSON dari hasil inspeksi Deep REA ${game.name}...`,
        });
      }

      const aiRes = await streamAiChat({
        requestId,
        settings,
        systemPrompt,
        messages: promptMessages,
        chatKey: sessionChatKey,
        cwd: game.installDir || (game.path ? path.dirname(game.path) : ''),
        getPermissionMode: isSynthesisFollowUp ? () => 'reject-all' : effectivePermResolver,
        onToolEvent:
          useDeepRea && !isSynthesisFollowUp
            ? (toolEvt) => {
                onProgress?.({
                  gameId: game.id,
                  requestId,
                  deepRea: true,
                  stage: 'analyzing',
                  message: `REA (${toolEvt.status === 'done' ? 'selesai' : 'jalan'}): ${toolEvt.label || toolEvt.tool}`,
                });
              }
            : undefined,
      });

      if (aiRes?.aborted) {
        const msg = 'Analisis AI dibatalkan oleh pengguna.';
        onProgress?.({ gameId: game.id, requestId, stage: 'error', ok: false, error: msg });
        return { ok: false, aborted: true, error: msg };
      }

      if (Array.isArray(aiRes?.deniedTools) && aiRes.deniedTools.length > 0) {
        lastDeniedTools = aiRes.deniedTools;
      }
      if (aiRes?.stopReason) {
        lastStopReason = aiRes.stopReason;
      }

      const rawOutput = String(aiRes?.rawText || aiRes?.text || '');
      const extracted = extractAiStateProfileBlock(rawOutput);
      if (!extracted) {
        const compactSnippet = rawOutput.replace(/\s+/g, ' ').trim().slice(0, 180);
        lastRawReplySnippet = compactSnippet;
        if (compactSnippet) {
          console.warn(`[StateAnalyzer] Non-JSON reply for ${game.name}:`, rawOutput.slice(0, 600));
        }
        if (attempt === 0 && useDeepRea) {
          needsSynthesisFollowUp = true;
        }
        if (compactSnippet) {
          lastRetryError = `Respon AI tidak mengandung blok gc-state-profile JSON yang valid. Balasan AI: "${compactSnippet}"`;
        } else if (lastDeniedTools.length > 0) {
          lastRetryError = `Deep REA berhenti tanpa jawaban teks karena izin tool ditolak di mode latar belakang (${lastDeniedTools.slice(0, 3).join(', ')}). Ubah Izin ACP ke Auto-Allow di Pengaturan → AI Companion lalu coba lagi.`;
        } else if (lastStopReason) {
          lastRetryError = `Deep REA berhenti tanpa jawaban teks (stopReason: ${lastStopReason}). Coba ulang atau periksa koneksi/izin Antigravity ACP.`;
        } else {
          lastRetryError =
            'AI mengembalikan respon kosong tanpa blok gc-state-profile JSON. Coba ulang atau ubah Izin ACP ke Auto-Allow di Pengaturan → AI Companion.';
        }
        continue;
      }
      needsSynthesisFollowUp = false;

      const candidate = {
        ...extracted,
        gameId: game.id,
        gameName: game.name,
        sourceMode: useDeepRea ? 'deep_rea' : 'ai',
        analyzedAt: new Date().toISOString(),
      };
      const valCheck = validateStateProfile(candidate);
      if (!valCheck.ok) {
        lastRetryError = valCheck.error;
        continue;
      }

      finalProfile = valCheck.profile;

      if (finalProfile.strategy === 'unsupported') {
        const msg = finalProfile.summary || `Game ${game.name} belum memiliki file save atau RAM profile yang bisa dibaca.`;
        onProgress?.({ gameId: game.id, requestId, stage: 'error', ok: false, error: msg, summary: msg });
        return { ok: false, analyzed: true, unsupported: true, summary: msg, error: msg };
      }

      if (finalProfile.strategy === 'ram_only' && finalProfile.ramProfile) {
        const savedRam = persistRamProfileIfPresent(finalProfile, userDataDir);
        if (savedRam) {
          saveStateProfile(finalProfile, userDataDir);
          let liveRam = null;
          if (Number(pid) > 4 && userDataDir) {
            liveRam = await readLiveMemoryState(game, Number(pid), userDataDir);
          }
          const readyState = liveRam?.ok
            ? finalizeAnalyzedState({
                ...liveRam,
                ramProfileAvailable: true,
                ramProfileTitle: savedRam.title,
                analysisSummary: finalProfile.summary,
              })
            : {
                ok: true,
                gameType: 'ram_profile_ready',
                ramAttached: false,
                ramProfileAvailable: true,
                ramProfileTitle: savedRam.title,
                sourceLabel: `Profil RAM Siap (${savedRam.title})`,
                summaryLine: `Profil RAM "${savedRam.title}" tersimpan — jalankan game untuk membaca RAM langsung`,
                fields: {},
                analysisSummary: finalProfile.summary,
                promptBlock: '',
                updatedAt: new Date().toISOString(),
              };

          onProgress?.({
            gameId: game.id,
            requestId,
            stage: 'done',
            ok: true,
            state: readyState,
            summary: finalProfile.summary,
            message: readyState.summaryLine,
          });
          return {
            ok: true,
            analyzed: true,
            profile: finalProfile,
            state: readyState,
            summary: finalProfile.summary,
          };
        }
      }

      onProgress?.({
        gameId: game.id,
        requestId,
        deepRea: useDeepRea,
        stage: 'verifying',
        message: `Menguji profil pembaca AI pada file save nyata ${game.name}...`,
      });

      const execRes = executeStateProfile(finalProfile);
      if (execRes.ok) {
        const savedRam = persistRamProfileIfPresent(finalProfile, userDataDir);
        finalExec = finalizeAnalyzedState({
          ...execRes,
          ramProfileAvailable: Boolean(savedRam),
          ramProfileTitle: savedRam?.title || '',
        });
        break;
      }
      lastRetryError = execRes.error || 'Field gagal terbaca dari file save.';
    }
  } catch (err) {
    const errMsg = err?.message || 'AI gagal menganalisa state game.';
    onProgress?.({ gameId: game.id, requestId, stage: 'error', ok: false, error: errMsg });
    return { ok: false, analyzed: true, error: errMsg };
  } finally {
    try {
      resetAcpSession(sessionChatKey);
      resetAcpSession(chatKey);
    } catch {}
  }

  if (!finalExec || !finalProfile) {
    const errMsg =
      lastRetryError ||
      (lastRawReplySnippet
        ? `AI belum menghasilkan profil valid (${lastRawReplySnippet}).`
        : `AI belum dapat menyusun profil pembaca otomatis untuk ${game.name} (pastikan game sudah pernah di-save minimal 1x).`);
    onProgress?.({ gameId: game.id, requestId, stage: 'error', ok: false, error: errMsg });
    return { ok: false, analyzed: true, error: errMsg, summary: finalProfile?.summary || '' };
  }

  if (userDataDir) {
    saveStateProfile(finalProfile, userDataDir);
    saveSharedDecoderTemplate(finalProfile, userDataDir, {
      sampleFilePath: finalExec?.filePath || '',
      engine: recon?.engine || '',
    });
    persistRamProfileIfPresent(finalProfile, userDataDir);
  }

  onProgress?.({
    gameId: game.id,
    requestId,
    stage: 'done',
    ok: true,
    state: finalExec,
    summary: finalProfile.summary,
    message: `Berhasil! ${finalExec.summaryLine}`,
  });

  return {
    ok: true,
    analyzed: true,
    profile: finalProfile,
    state: finalExec,
    summary: finalProfile.summary,
  };
}

module.exports = {
  getGameRootDirs,
  normalizeMatchTokens,
  isGoodDirNameMatch,
  detectSteamAppIdFromInstallDir,
  detectUnrealProjectNames,
  detectGameEngine,
  discoverGameSaveArtifacts,
  hasReadablePrimarySave,
  buildStateAnalyzerPrompts,
  analyzeGameStateWithAi,
};
