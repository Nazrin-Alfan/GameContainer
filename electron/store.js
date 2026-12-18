const fs = require('node:fs');
const path = require('node:path');
const { migrateGameEntry } = require('./utils');

function resolveUserDataDir(userDataDir = '') {
  if (userDataDir && typeof userDataDir === 'string') {
    return userDataDir;
  }
  const { app } = require('electron');
  return app.getPath('userData');
}

function getSafeStorage() {
  try {
    return require('electron').safeStorage || null;
  } catch {
    return null;
  }
}

const DEFAULT_SETTINGS = {
  rawgApiKey: '',
  igdbClientId: '',
  igdbClientSecret: '',
  steamGridDbApiKey: '',
  googleApiKey: '',
  googleCx: '',
  aiEnabled: false,
  aiProvider: 'gemini',
  aiProtocol: 'gemini',
  aiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  aiModel: 'gemini-2.5-flash',
  aiApiKey: '',
  aiApiKeyEnc: '',
  aiCustomHeaders: '',
  aiAcpCommand: 'agy',
  aiAcpArgs: 'acp',
  aiAcpPermissionMode: 'ask',
  aiSpoilerFree: true,
  aiGoogleSearch: true,
  inGameAiOverlay: true,
  aiTemperature: 0.4,
  launchBehavior: 'minimize-restore',
  autoBigPictureOnGamepad: false,
  uiSounds: true,
  autoPlayTrailers: true,
  launchOnStartup: true,
  autoCheckUpdates: true,
  runInBackground: true,
  controllerHomeWake: true,
  openBigPictureOnHome: true,
  suppressXboxGameBarHome: true,
  homeOpensGameBarInGame: true,
  capturesFolder: '',
  replayDurationSec: 30,
  breakReminderMinutes: 0,
  gameBarPinnedWidgets: {
    performance: false,
    clock: false,
    media: false,
    notes: false,
    minimap: false,
  },
  gameBarHudOpacity: 85,
  gameBarHudClickThrough: true,
  gameBarHudPosition: 'top-left',
  gameBarHudLayout: {},
  themePreset: 'unrendered',
  ambientSoundscape: true,
  gamepadHaptics: true,
  attractModeMinutes: 2,
  defaultScanFolder: '',
  defaultDownloadFolder: '',
  decompInstallFolder: '',
  decompCatalogUrl: '',
  romLibraryFolders: [],
  sharedKeys: {},
  githubToken: '',
  githubTokenEnc: '',
  steamPath: '',
  emulators: [],
  mobileCompanionEnabled: false,
  mobileCompanionPort: 47821,
  mobileCompanionInterfaceIp: '',
};

function getGamesFilePath(userDataDir = '') {
  return path.join(resolveUserDataDir(userDataDir), 'game-list.json');
}

function getSettingsFilePath(userDataDir = '') {
  return path.join(resolveUserDataDir(userDataDir), 'settings.json');
}

function getDownloadsFilePath(userDataDir = '') {
  return path.join(resolveUserDataDir(userDataDir), 'downloads.json');
}

function getCustomSourcesFilePath(userDataDir = '') {
  return path.join(resolveUserDataDir(userDataDir), 'custom-sources.json');
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.tmp`;
  try {
    fs.writeFileSync(tmpPath, payload, 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.writeFileSync(filePath, payload, 'utf-8');
  }
}

let gamesCache = null;

function loadGames() {
  const filePath = getGamesFilePath();
  try {
    let stat;
    try {
      stat = fs.statSync(filePath);
    } catch {
      gamesCache = null;
      return [];
    }
    if (
      gamesCache &&
      gamesCache.filePath === filePath &&
      gamesCache.mtimeMs === stat.mtimeMs &&
      gamesCache.size === stat.size
    ) {
      return gamesCache.value.map((g) => ({ ...g }));
    }
    const rawText = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) return [];
    const normalized = parsed.map(migrateGameEntry);
    gamesCache = {
      filePath,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      value: normalized,
    };
    return normalized.map((g) => ({ ...g }));
  } catch (err) {
    console.error('Gagal membaca game-list.json:', err);
    return [];
  }
}

function saveGames(games) {
  const filePath = getGamesFilePath();
  const normalized = (Array.isArray(games) ? games : []).map(migrateGameEntry);
  writeJsonAtomic(filePath, normalized);
  try {
    const stat = fs.statSync(filePath);
    gamesCache = {
      filePath,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      value: normalized,
    };
  } catch {
    gamesCache = null;
  }
  return normalized;
}

function decryptAiKey(encBase64) {
  if (!encBase64 || typeof encBase64 !== 'string') return '';
  try {
    const safeStorage = getSafeStorage();
    if (safeStorage?.isEncryptionAvailable?.()) {
      return safeStorage.decryptString(Buffer.from(encBase64, 'base64'));
    }
  } catch {
    return '';
  }
  return '';
}

function encryptAiKey(plainKey) {
  if (!plainKey || typeof plainKey !== 'string') return '';
  try {
    const safeStorage = getSafeStorage();
    if (safeStorage?.isEncryptionAvailable?.()) {
      return safeStorage.encryptString(plainKey).toString('base64');
    }
  } catch {
    return '';
  }
  return '';
}

let settingsCache = null;

function loadSettings(userDataDir = '') {
  const filePath = getSettingsFilePath(userDataDir);
  try {
    const stat = fs.statSync(filePath);
    if (
      settingsCache &&
      settingsCache.filePath === filePath &&
      settingsCache.mtimeMs === stat.mtimeMs &&
      settingsCache.size === stat.size
    ) {
      return { ...settingsCache.value };
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const merged = { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    if (!merged.aiApiKey && merged.aiApiKeyEnc) {
      merged.aiApiKey = decryptAiKey(merged.aiApiKeyEnc);
    }
    if (!merged.githubToken && merged.githubTokenEnc) {
      merged.githubToken = decryptAiKey(merged.githubTokenEnc);
    }
    // Preserve AI enabled state for existing users who already configured a provider before aiEnabled existed
    if (parsed && typeof parsed === 'object' && typeof parsed.aiEnabled !== 'boolean') {
      merged.aiEnabled = Boolean(
        merged.aiApiKey ||
          merged.aiApiKeyEnc ||
          merged.aiProtocol === 'ollama' ||
          merged.aiProtocol === 'acp'
      );
    } else {
      merged.aiEnabled = Boolean(merged.aiEnabled);
    }
    settingsCache = {
      filePath,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      value: merged,
    };
    return { ...merged };
  } catch (err) {
    settingsCache = null;
    if (err?.code !== 'ENOENT') {
      console.error('Gagal membaca settings.json:', err);
    }
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(partialOrFull, userDataDir = '') {
  const current = loadSettings(userDataDir);
  const next = {
    ...current,
    ...(partialOrFull && typeof partialOrFull === 'object' ? partialOrFull : {}),
  };
  if (!['minimize-restore', 'minimize-only', 'stay-open'].includes(next.launchBehavior)) {
    next.launchBehavior = 'minimize-restore';
  }
  next.autoBigPictureOnGamepad = Boolean(next.autoBigPictureOnGamepad);
  next.uiSounds = next.uiSounds !== false;
  next.autoPlayTrailers = next.autoPlayTrailers !== false;
  next.launchOnStartup = next.launchOnStartup !== false;
  next.autoCheckUpdates = next.autoCheckUpdates !== false;
  next.runInBackground = next.runInBackground !== false;
  next.controllerHomeWake = next.controllerHomeWake !== false;
  next.openBigPictureOnHome = next.openBigPictureOnHome !== false;
  next.suppressXboxGameBarHome = next.suppressXboxGameBarHome !== false;
  next.homeOpensGameBarInGame = next.homeOpensGameBarInGame !== false;
  next.capturesFolder = String(next.capturesFolder || '').trim();
  const rawReplay = Number(next.replayDurationSec);
  next.replayDurationSec = [30, 60, 120].includes(rawReplay) ? rawReplay : 30;
  const rawBreak = Number(next.breakReminderMinutes);
  next.breakReminderMinutes = [0, 30, 45, 60, 90].includes(rawBreak) ? rawBreak : 0;
  const rawPins =
    next.gameBarPinnedWidgets && typeof next.gameBarPinnedWidgets === 'object'
      ? next.gameBarPinnedWidgets
      : {};
  next.gameBarPinnedWidgets = {
    performance: Boolean(rawPins.performance),
    clock: Boolean(rawPins.clock),
    media: Boolean(rawPins.media),
    notes: Boolean(rawPins.notes),
    minimap: Boolean(rawPins.minimap),
  };
  const rawOpacity = Number(next.gameBarHudOpacity);
  next.gameBarHudOpacity = Number.isFinite(rawOpacity)
    ? Math.max(30, Math.min(100, Math.round(rawOpacity)))
    : 85;
  next.gameBarHudClickThrough = next.gameBarHudClickThrough !== false;
  if (!['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(next.gameBarHudPosition)) {
    next.gameBarHudPosition = 'top-left';
  }
  const allowedHudIds = ['status', 'waypoint', 'performance', 'clock', 'media', 'notes', 'minimap'];
  const rawLayout =
    next.gameBarHudLayout && typeof next.gameBarHudLayout === 'object' && !Array.isArray(next.gameBarHudLayout)
      ? next.gameBarHudLayout
      : {};
  const sanitizedLayout = {};
  for (const id of allowedHudIds) {
    const entry = rawLayout[id];
    if (!entry || typeof entry !== 'object') continue;
    const x = Number(entry.x);
    const y = Number(entry.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    sanitizedLayout[id] = {
      x: Math.round(x),
      y: Math.round(y),
      locked: entry.locked !== false,
    };
  }
  next.gameBarHudLayout = sanitizedLayout;
  if (!['unrendered', 'cinema-vault', 'obsidian-ps5', 'cyber-deck', 'frosted-glass'].includes(next.themePreset)) {
    next.themePreset = 'unrendered';
  }
  next.ambientSoundscape = next.ambientSoundscape !== false;
  next.gamepadHaptics = next.gamepadHaptics !== false;
  const rawAttract = Number(next.attractModeMinutes);
  next.attractModeMinutes = Number.isFinite(rawAttract) ? Math.max(0, Math.min(30, Math.round(rawAttract))) : 2;
  next.emulators = Array.isArray(next.emulators)
    ? next.emulators
        .filter((e) => e && typeof e === 'object')
        .map((e) => ({
          id: String(e.id || '').trim() || `emu-${Date.now()}`,
          name: String(e.name || 'Custom Emulator').trim(),
          executablePath: String(e.executablePath || '').trim(),
          romsFolder: String(e.romsFolder || '').trim(),
          argsTemplate: String(e.argsTemplate || '"{rom}"'),
          extensions: String(e.extensions || '.iso,.chd,.nsp,.xci,.rvz'),
        }))
    : [];
  next.aiEnabled = Boolean(next.aiEnabled);
  next.aiProvider = String(next.aiProvider || 'gemini').trim() || 'gemini';
  if (!['gemini', 'openai', 'anthropic', 'ollama', 'acp'].includes(next.aiProtocol)) {
    next.aiProtocol = 'openai';
  }
  next.aiBaseUrl = String(next.aiBaseUrl || '').trim();
  next.aiModel = String(next.aiModel || '').trim();
  next.aiCustomHeaders = String(next.aiCustomHeaders || '').trim();
  next.aiAcpCommand = String(next.aiAcpCommand || 'agy').trim() || 'agy';
  next.aiAcpArgs = String(next.aiAcpArgs ?? 'acp').trim();
  if (!['ask', 'read-only', 'auto-allow', 'reject-all'].includes(next.aiAcpPermissionMode)) {
    next.aiAcpPermissionMode = 'ask';
  }
  next.aiSpoilerFree = next.aiSpoilerFree !== false;
  next.aiGoogleSearch = next.aiGoogleSearch !== false;
  next.inGameAiOverlay = next.inGameAiOverlay !== false;
  const rawTemp = Number(next.aiTemperature);
  next.aiTemperature = Number.isFinite(rawTemp) ? Math.max(0, Math.min(2, Number(rawTemp.toFixed(2)))) : 0.4;
  next.mobileCompanionEnabled = Boolean(next.mobileCompanionEnabled);
  const rawMobilePort = Number(next.mobileCompanionPort);
  next.mobileCompanionPort =
    Number.isInteger(rawMobilePort) && rawMobilePort >= 1024 && rawMobilePort <= 65535 ? rawMobilePort : 47821;
  next.mobileCompanionInterfaceIp = String(next.mobileCompanionInterfaceIp || '').trim();
  next.decompInstallFolder = String(next.decompInstallFolder || '').trim();
  next.decompCatalogUrl = String(next.decompCatalogUrl || '').trim();
  next.romLibraryFolders = Array.isArray(next.romLibraryFolders)
    ? Array.from(new Set(next.romLibraryFolders.map((f) => String(f || '').trim()).filter(Boolean)))
    : [];

  const plainAiKey = String(next.aiApiKey || '').trim();
  const plainGithubToken = String(next.githubToken || '').trim();
  const toPersist = { ...next };
  if (plainAiKey) {
    const encrypted = encryptAiKey(plainAiKey);
    if (encrypted) {
      toPersist.aiApiKeyEnc = encrypted;
      toPersist.aiApiKey = '';
      next.aiApiKeyEnc = encrypted;
      next.aiApiKey = plainAiKey;
    } else {
      toPersist.aiApiKeyEnc = '';
      toPersist.aiApiKey = plainAiKey;
    }
  } else {
    toPersist.aiApiKeyEnc = '';
    toPersist.aiApiKey = '';
    next.aiApiKeyEnc = '';
    next.aiApiKey = '';
  }

  if (plainGithubToken) {
    const encryptedGh = encryptAiKey(plainGithubToken);
    if (encryptedGh) {
      toPersist.githubTokenEnc = encryptedGh;
      toPersist.githubToken = '';
      next.githubTokenEnc = encryptedGh;
      next.githubToken = plainGithubToken;
    } else {
      toPersist.githubTokenEnc = '';
      toPersist.githubToken = plainGithubToken;
    }
  } else {
    toPersist.githubTokenEnc = '';
    toPersist.githubToken = '';
    next.githubTokenEnc = '';
    next.githubToken = '';
  }

  const settingsPath = getSettingsFilePath(userDataDir);
  writeJsonAtomic(settingsPath, toPersist);
  settingsCache = null;
  return next;
}

function loadDownloads() {
  try {
    const filePath = getDownloadsFilePath();
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDownloads(list) {
  const safeList = Array.isArray(list) ? list : [];
  writeJsonAtomic(getDownloadsFilePath(), safeList);
  return safeList;
}

function loadCustomSources() {
  try {
    const filePath = getCustomSourcesFilePath();
    if (!fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCustomSources(list) {
  const safeList = Array.isArray(list) ? list : [];
  writeJsonAtomic(getCustomSourcesFilePath(), safeList);
  return safeList;
}

module.exports = {
  DEFAULT_SETTINGS,
  resolveUserDataDir,
  writeJsonAtomic,
  loadGames,
  saveGames,
  loadSettings,
  saveSettings,
  loadDownloads,
  saveDownloads,
  loadCustomSources,
  saveCustomSources,
};
