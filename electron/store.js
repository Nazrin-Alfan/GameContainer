const fs = require('node:fs');
const path = require('node:path');
const { app, safeStorage } = require('electron');
const { migrateGameEntry } = require('./utils');

const DEFAULT_SETTINGS = {
  rawgApiKey: '',
  igdbClientId: '',
  igdbClientSecret: '',
  steamGridDbApiKey: '',
  googleApiKey: '',
  googleCx: '',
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
  },
  gameBarHudOpacity: 85,
  gameBarHudClickThrough: true,
  gameBarHudPosition: 'top-left',
  themePreset: 'obsidian-ps5',
  ambientSoundscape: true,
  gamepadHaptics: true,
  attractModeMinutes: 2,
  defaultScanFolder: '',
  defaultDownloadFolder: '',
  steamPath: '',
  emulators: [],
  mobileCompanionEnabled: false,
  mobileCompanionPort: 47821,
  mobileCompanionInterfaceIp: '',
};

function getGamesFilePath() {
  return path.join(app.getPath('userData'), 'game-list.json');
}

function getSettingsFilePath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function getDownloadsFilePath() {
  return path.join(app.getPath('userData'), 'downloads.json');
}

function getCustomSourcesFilePath() {
  return path.join(app.getPath('userData'), 'custom-sources.json');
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

function loadGames() {
  const filePath = getGamesFilePath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const rawText = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(migrateGameEntry);
  } catch (err) {
    console.error('Gagal membaca game-list.json:', err);
    return [];
  }
}

function saveGames(games) {
  const normalized = (Array.isArray(games) ? games : []).map(migrateGameEntry);
  writeJsonAtomic(getGamesFilePath(), normalized);
  return normalized;
}

function decryptAiKey(encBase64) {
  if (!encBase64 || typeof encBase64 !== 'string') return '';
  try {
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
    if (safeStorage?.isEncryptionAvailable?.()) {
      return safeStorage.encryptString(plainKey).toString('base64');
    }
  } catch {
    return '';
  }
  return '';
}

function loadSettings() {
  const filePath = getSettingsFilePath();
  try {
    if (!fs.existsSync(filePath)) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    const merged = { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
    if (!merged.aiApiKey && merged.aiApiKeyEnc) {
      merged.aiApiKey = decryptAiKey(merged.aiApiKeyEnc);
    }
    return merged;
  } catch (err) {
    console.error('Gagal membaca settings.json:', err);
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(partialOrFull) {
  const current = loadSettings();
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
  };
  const rawOpacity = Number(next.gameBarHudOpacity);
  next.gameBarHudOpacity = Number.isFinite(rawOpacity)
    ? Math.max(30, Math.min(100, Math.round(rawOpacity)))
    : 85;
  next.gameBarHudClickThrough = next.gameBarHudClickThrough !== false;
  if (!['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(next.gameBarHudPosition)) {
    next.gameBarHudPosition = 'top-left';
  }
  if (!['obsidian-ps5', 'cyber-deck', 'frosted-glass'].includes(next.themePreset)) {
    next.themePreset = 'obsidian-ps5';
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
  next.aiProvider = String(next.aiProvider || 'gemini').trim() || 'gemini';
  if (!['gemini', 'openai', 'anthropic', 'ollama', 'acp'].includes(next.aiProtocol)) {
    next.aiProtocol = 'openai';
  }
  next.aiBaseUrl = String(next.aiBaseUrl || '').trim();
  next.aiModel = String(next.aiModel || '').trim();
  next.aiCustomHeaders = String(next.aiCustomHeaders || '').trim();
  next.aiAcpCommand = String(next.aiAcpCommand || 'agy').trim() || 'agy';
  next.aiAcpArgs = String(next.aiAcpArgs ?? 'acp').trim();
  if (!['ask', 'read-only', 'reject-all'].includes(next.aiAcpPermissionMode)) {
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

  const plainAiKey = String(next.aiApiKey || '').trim();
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

  writeJsonAtomic(getSettingsFilePath(), toPersist);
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
  loadGames,
  saveGames,
  loadSettings,
  saveSettings,
  loadDownloads,
  saveDownloads,
  loadCustomSources,
  saveCustomSources,
};
