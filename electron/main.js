const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  protocol,
  net,
  session,
  shell,
  Tray,
  Menu,
  nativeImage,
  globalShortcut,
  screen,
} = require('electron');

// Preserve existing library/settings across dev and packaged builds
app.setPath('userData', path.join(app.getPath('appData'), 'game-container'));

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.exit(0);
}

const APP_USER_MODEL_ID = 'com.unrendered.launcher';
app.setName('UNRENDERED LAUNCHER');
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_USER_MODEL_ID);
}

// shortcut: append-only crash.log without rotation; add rotation if it grows past a few MB
function logCrash(tag, err) {
  try {
    const msg = err?.stack || err?.message || (typeof err === 'string' ? err : JSON.stringify(err));
    fs.appendFileSync(path.join(app.getPath('userData'), 'crash.log'), `[${new Date().toISOString()}] ${tag}: ${msg}\n`);
  } catch {}
}

process.on('uncaughtException', (err) => logCrash('uncaughtException', err));
process.on('unhandledRejection', (reason) => logCrash('unhandledRejection', reason));
app.on('render-process-gone', (_e, _wc, details) => logCrash('render-process-gone', details));
app.on('child-process-gone', (_e, details) => logCrash('child-process-gone', details));

const {
  migrateGameEntry,
  deduplicateAndMerge,
  pruneMissingGames,
  resolveSafeCoverPath,
  inferGameNameFromPath,
  isAllowedLaunchUri,
  isAllowedDownloadUri,
  isOnlineOrAntiCheatGame,
  validateAndBuildGameConfigPatch,
} = require('./utils');
const {
  loadGames,
  saveGames,
  loadSettings,
  saveSettings,
  loadDownloads,
  saveDownloads,
  loadCustomSources,
  saveCustomSources,
} = require('./store');
const {
  getCoversDir,
  getPreviewCoversDir,
  cacheCoverFromUrl,
  promotePreviewCoverToPermanent,
  cacheCoverFromFile,
  fetchBestMetadataAndCovers,
  ensureGameTrailer,
  searchMetadataCandidates,
  fetchMetadataByCandidate,
  searchCovers,
  testIgdbConnection,
} = require('./covers');
const { scanFolderForGames, scanEmulatorRoms, resolveSingleFile } = require('./scanner');
const { launchGame, getRunningIds, getActiveSessions, forceStopGameSession } = require('./launcher');
const {
  startGamepadHomeWatcher,
  stopGamepadHomeWatcher,
  getXboxGameBarHomeStatus,
  setXboxGameBarHomeSuppressed,
} = require('./gamepadWatcher');
const { getSystemTelemetry } = require('./telemetry');
const { getHardwareProfile } = require('./hardwareProfile');
const { capturePrimaryScreenJpeg } = require('./screenCapture');
const {
  scanGameOptimizationContext,
  scanGameOptimizationContextAsync,
  applySafeConfigPatch,
  listOptimizerBackups,
  rollbackOptimizerBackup,
} = require('./gameOptimizer');
const { loadAiChat, saveAiChat, clearAiChat } = require('./aiStore');
const {
  buildCompanionSystemPrompt,
  runAgenticAiChat,
  abortAiRequest,
  testAiConnection,
  listAiModels,
} = require('./aiClient');
const {
  respondAcpPermission,
  resetAcpSession,
  shutdownAcpClient,
  launchAcpLoginTerminal,
} = require('./acpClient');
const { getGameInspectionRoots } = require('./gameTools');
const {
  importSteamGames,
  importEpicGames,
  importRiotGames,
  importRockstarGames,
  importUbisoftGames,
  importGogGames,
  importDecompBuddyGames,
} = require('./importers');
const {
  getDecompCatalog,
  groupCatalogByGame,
  loadDecompGameMetadataCache,
  saveDecompGameMetadataEntry,
} = require('./decompCatalog');
const { fetchRepoSnapshot, parseForgeUrl } = require('./forgeClient');
const { analyzeDecompRepo } = require('./decompPlanner');
const {
  installDecompPort,
  registerActiveJob,
  unregisterActiveJob,
  cancelDecompInstall,
  checkPortUpdates,
  listPortVersions,
  rollbackPortVersion,
  readPortManifest,
} = require('./decompSetup');
const { verifyRomAgainstRequirement } = require('./romVerifier');
const {
  loadRomIndex,
  scanRomFolders,
  matchCatalogWithRomIndex,
  findBestRomForRequirement,
} = require('./romIndex');
const {
  KNOWN_THUNDERSTORE_COMMUNITIES,
  KNOWN_GAMEBANANA_GAMES,
  listInstalledMods,
  toggleMod,
  reorderMods,
  detectModConflicts,
  browseGameBananaMods,
  browseThunderstoreMods,
  installRemoteMod,
  addLocalModFile,
} = require('./modManager');
const { checkGameRuntimesLive, installWindowsRuntimes } = require('./winRuntimes');
const {
  inspectInstalledPortContext,
  inspectInstalledPortContextAsync,
  generateAiPortSetupPlan,
  diagnosePortSetupFailure,
  executeAiSetupAction,
  executeAiSetupBatch,
} = require('./decompAiAssistant');

let activeDecompJobState = null;

function emitDecompJobState(patch) {
  activeDecompJobState = activeDecompJobState
    ? { ...activeDecompJobState, ...patch, updatedAt: Date.now() }
    : { startedAt: Date.now(), updatedAt: Date.now(), ...patch };
  broadcastToWindows('decomp-setup-progress', activeDecompJobState);
  return activeDecompJobState;
}
const {
  expandSaveHint,
  listSaveBackups,
  createSaveBackup,
  restoreSaveBackup,
} = require('./portSaves');
const {
  fetchFreeToGameCatalog,
  searchSteamStoreCatalog,
  fetchAndValidateCustomSource,
  previewGameMetadata,
} = require('./catalog');
const {
  startDirectDownload,
  pauseDownload,
  cancelDownload,
  removeDownloadRecord,
} = require('./downloader');
const {
  parseNativeWindowHandle,
  computeGameBarBounds,
  resolveHomeAction,
  setGameBarHelperCacheDir,
  warmUpGameBarHelper,
  getForegroundWindow,
  forceFocusWindow,
  stopGameBarHelper,
  getAudioState,
  setMasterAudio,
  setMicAudio,
  setAppAudio,
  setDefaultAudioDevice,
  getMediaState,
  controlMedia,
  getLivePerformanceSample,
  listBackgroundProcesses,
  killUserProcess,
  getQuickSettings,
  setBrightness,
  setPowerPlan,
  setDoNotDisturb,
  setWindowsGameMode,
  checkRuntimeAntiCheatSafety,
  isProtectedSystemProcess,
} = require('./gameBarSystem');
const { evaluateGameSafety, evaluateGameSafetyAsync } = require('./antiCheatDetector');
const { readGameProgressState } = require('./gameStateReader');
const { clearMemoryAnchorCache } = require('./memoryReader');
const { analyzeGameStateWithAi } = require('./stateAnalyzer');
const { createDefaultAppUpdater } = require('./updater');
const activeStateAnalyses = new Map();
const {
  getCapturesDir,
  resolveSafeCapturePath,
  captureFullScreenshot,
  getPrimaryScreenCaptureSource,
  startRecordingFile,
  appendRecordingChunk,
  finishRecordingFile,
  saveReplayBuffer,
  listCaptures,
  deleteCapture,
  renameCapture,
  openCapturesFolder,
  revealCapture,
} = require('./capturesStore');
const { loadGameNotes, saveGameNotes, appendChecklistItems } = require('./notesStore');
const {
  loadLoreArchive,
  saveLoreEntry,
  deleteLoreEntry,
  extractLoreDocumentMeta,
} = require('./loreArchiveStore');
const { isSafeMapUrl, resolvePresetMapsForGame, resolveTilePresetForGame } = require('./mapCatalog');
const {
  loadGameMapConfig,
  saveGameMapConfig,
  addCustomMapUrl,
  readLocalMapImageDataUrl,
} = require('./mapStore');
const {
  loadCustomNativeMapPack,
  saveCustomNativeMapPack,
  loadCachedNativeMapPackSync,
  resolveNativeMapPackForGame,
  readSaveCollectedMarkers,
  computeWaypointNavigation,
} = require('./nativeMapPack');
const { createGpsTracker } = require('./gpsTracker');
const { compileWebMapRecipe } = require('./webMapImporter');
const {
  computeDaysSincePlayed,
  getCachedGameRecap,
  generateGameRecap,
} = require('./gameRecap');
const { detectGameCrashLogs, enrichCrashReportWithRuntimes, isLikelyCrashExit } = require('./crashDoctor');
const lastCrashReports = new Map();
let activeRomScanController = null;

const TRANSLATE_SCREEN_PROMPT =
  'Terjemahkan seluruh teks penting, dialog, menu, nama item, efek skill, atau status pada tangkapan layar ini ke Bahasa Indonesia yang natural. Jika ada istilah mekanik game, efek buff/debuff, atau stat, jelaskan maknanya secara ringkas dan anti-spoiler.';

const BOOK_TRANSLATE_PROMPT =
  'Identifikasi surat, buku, catatan, koran, atau dokumen pada tangkapan layar ini, cari teks lengkap aslinya di internet (dari awal sampai akhir halaman), lalu terjemahkan seluruh isinya secara UTUH ke Bahasa Indonesia tanpa diringkas, diikuti kotak ringkas Inti & Petunjuk Penting (anti-spoiler).';
const {
  createMobileBridge,
  ALLOWED_MOBILE_SETTINGS_KEYS,
  sanitizeSettingsForMobile,
} = require('./mobileBridge');

// Must be registered before app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'gamecover',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
  {
    scheme: 'gamecapture',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

let mainWindow = null;
let mainBigPictureActive = false;
let overlayWindow = null;
let overlayExpanded = false;
let overlayGame = null;
let overlayCapture = null;
let gameBarWindow = null;
let gameBarOpen = false;
let gameBarTogglePromise = null;
let pendingGameBarOpts = null;
let gameBarOpenedAt = 0;
let suppressGameBarBlur = false;
let gameBarState = { initialTab: 'home', capture: null, initialPrompt: '', documentMode: '' };
let previousForegroundHwnd = '';
let pinnedHudWindow = null;
let hudInteractiveActive = false;
let recordingHudStatus = {
  recording: false,
  recSeconds: 0,
  replayArmed: false,
  replayDurationSec: 30,
  micMuted: false,
};
let tray = null;
let isQuitting = false;
let activeProgressStage = null;
let mobileBridge = null;
let appUpdater = null;
let deferredWatcherTimer = null;
let deferredRegCheckTimer = null;
let startupPruneTimer = null;
let startupUpdateTimer = null;
let lastFocusPruneAt = 0;
let focusPruneInFlight = false;
const START_HIDDEN = process.argv.includes('--background');

const MOBILE_SYNC_CHANNELS = new Set([
  'ai-stream-event',
  'gamebar-toast',
  'library-updated',
  'state-analysis-progress',
  'game-status-changed',
  'ai-quick-capture',
  'map-config-updated',
  'map-collectibles-updated',
  'gps-position-updated',
  'notes-updated',
  'lore-archive-updated',
]);

const lastSaveCheckByGame = new Map();
const lastSaveMtimeByGame = new Map();

async function handleGpsPositionSideEffects(snapshot) {
  const key = String(snapshot?.gameId || '').trim();
  const pos = snapshot?.position;
  if (!key || !pos) return;
  const games = loadGames();
  const game = key !== 'global' ? games.find((g) => g.id === key) || null : null;
  const userDataDir = app.getPath('userData');
  const cfg = loadGameMapConfig(key, userDataDir);
  const tilePreset = game ? resolveTilePresetForGame(game) : null;
  const cachedPack = loadCachedNativeMapPackSync(game, userDataDir);

  if (cfg.activeWaypoint) {
    const nav = computeWaypointNavigation(pos, cfg.activeWaypoint, cachedPack?.bounds || tilePreset?.bounds);
    if (nav?.arrived) {
      const wp = cfg.activeWaypoint;
      const shouldMark = /^(shrine|tower|korok|pin)-/i.test(wp.id || '');
      const nextCompleted = shouldMark
        ? Array.from(new Set([wp.id, ...(cfg.completedMarkerIds || [])])).slice(0, 2000)
        : cfg.completedMarkerIds || [];
      saveGameMapConfig(key, { activeWaypoint: null, completedMarkerIds: nextCompleted }, userDataDir);
      const bundle = await handleGetGameMapBundle(key);
      broadcastToWindows('map-config-updated', bundle);
      syncPinnedHudWindow(loadSettings());
      broadcastToWindows('gamebar-toast', {
        title: 'Tujuan Tercapai',
        message: wp.label,
        ok: true,
      });
    }
  }

  const now = Date.now();
  if (game && cachedPack && now - (lastSaveCheckByGame.get(key) || 0) >= 4000) {
    lastSaveCheckByGame.set(key, now);
    const saveRes = readSaveCollectedMarkers(game, cachedPack);
    if (saveRes.saveMtimeMs > 0 && saveRes.saveMtimeMs !== lastSaveMtimeByGame.get(key)) {
      lastSaveMtimeByGame.set(key, saveRes.saveMtimeMs);
      broadcastToWindows('map-collectibles-updated', {
        gameId: key,
        collectedIds: saveRes.collectedIds,
        stats: saveRes.stats,
        saveLabel: saveRes.saveLabel,
        saveMtimeMs: saveRes.saveMtimeMs,
      });
    }
  }
}

const gpsTracker = createGpsTracker({
  onPositionUpdate: (snapshot) => {
    broadcastToWindows('gps-position-updated', snapshot);
    handleGpsPositionSideEffects(snapshot).catch(() => {});
  },
  getGameById: (id) => loadGames().find((g) => g.id === id) || null,
  getActiveSessions: () => getActiveSessions(),
  getSettings: () => loadSettings(),
  userDataDir: app.getPath('userData'),
});

function broadcastToWindows(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send(channel, payload);
  }
  if (gameBarWindow && !gameBarWindow.isDestroyed()) {
    gameBarWindow.webContents.send(channel, payload);
  }
  if (pinnedHudWindow && !pinnedHudWindow.isDestroyed()) {
    pinnedHudWindow.webContents.send(channel, payload);
  }
  if (mobileBridge && MOBILE_SYNC_CHANNELS.has(channel)) {
    mobileBridge.broadcastEvent(channel, payload);
  }
}

function buildGameBarStatePayload() {
  const settings = loadSettings();
  const games = loadGames();
  const sessions = getActiveSessions();
  const sessionMap = new Map(sessions.map((s) => [s.id, s]));
  const runningGames = sessions
    .map((s) => {
      const g = games.find((item) => item.id === s.id);
      if (!g) return null;
      return {
        ...g,
        startedAt: s.startedAt,
        elapsedMinutes: s.elapsedMinutes,
        safetyVerdict: evaluateGameSafety(g),
      };
    })
    .filter(Boolean);
  const activeGame = runningGames[0] || null;
  const wpCfg = loadGameMapConfig(activeGame?.id || 'global');
  const wpPack = activeGame ? loadCachedNativeMapPackSync(activeGame, app.getPath('userData')) : null;
  const wpTile = activeGame ? resolveTilePresetForGame(activeGame) : null;
  return {
    open: gameBarOpen,
    gameBarOpen: Boolean(gameBarOpen),
    activeGame,
    runningGames,
    games: games.map((g) => ({
      ...g,
      startedAt: sessionMap.get(g.id)?.startedAt || null,
    })),
    initialTab: gameBarState.initialTab || 'home',
    capture: gameBarState.capture || null,
    initialPrompt: gameBarState.initialPrompt || '',
    documentMode: gameBarState.documentMode || '',
    settings,
    recordingStatus: recordingHudStatus,
    activeWaypoint: wpCfg?.activeWaypoint || null,
    mapBounds: wpPack?.bounds || wpTile?.bounds || null,
  };
}

function pushGameBarState() {
  const payload = buildGameBarStatePayload();
  if (gameBarWindow && !gameBarWindow.isDestroyed()) {
    gameBarWindow.webContents.send('gamebar-state-changed', payload);
  }
  if (mobileBridge) {
    mobileBridge.broadcastEvent('gamebar-state-changed', {
      ...payload,
      settings: sanitizeSettingsForMobile(payload.settings),
    });
  }
}

function destroyGameBarAndHud() {
  gameBarOpen = false;
  if (gameBarWindow && !gameBarWindow.isDestroyed()) {
    try {
      gameBarWindow.destroy();
    } catch {}
  }
  gameBarWindow = null;
  if (pinnedHudWindow && !pinnedHudWindow.isDestroyed()) {
    try {
      pinnedHudWindow.destroy();
    } catch {}
  }
  pinnedHudWindow = null;
}

function getHudWindowBounds(position = 'top-left', wa = { x: 0, y: 0, width: 1280, height: 720 }, pins = {}) {
  const w = pins?.minimap ? 340 : 310;
  const h = pins?.minimap ? 540 : 360;
  const pad = 16;
  const isRight = position === 'top-right' || position === 'bottom-right';
  const isBottom = position === 'bottom-left' || position === 'bottom-right';
  return {
    x: isRight ? wa.x + wa.width - w - pad : wa.x + pad,
    y: isBottom ? wa.y + wa.height - h - pad : wa.y + pad,
    width: w,
    height: h,
  };
}

function attachWebviewSecurityGuard(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    params.partition = 'persist:gamemaps';
    if (params.src && !isSafeMapUrl(params.src)) {
      event.preventDefault();
    }
  });
}

function syncPinnedHudWindow(settings = loadSettings()) {
  const pins = settings?.gameBarPinnedWidgets || {};
  const games = loadGames();
  const sessions = getActiveSessions();
  const activeGame = sessions.length > 0 ? games.find((g) => g.id === sessions[0].id) || null : null;
  const wpCfg = loadGameMapConfig(activeGame?.id || 'global');
  const wpPack = activeGame ? loadCachedNativeMapPackSync(activeGame, app.getPath('userData')) : null;
  const wpTile = activeGame ? resolveTilePresetForGame(activeGame) : null;
  const activeWaypoint = wpCfg?.activeWaypoint || null;

  const anyPinned = Boolean(
    pins.performance ||
      pins.clock ||
      pins.media ||
      pins.notes ||
      pins.minimap ||
      activeWaypoint ||
      recordingHudStatus.recording ||
      recordingHudStatus.replayArmed ||
      recordingHudStatus.micMuted
  );

  if (!anyPinned) {
    hudInteractiveActive = false;
    if (pinnedHudWindow && !pinnedHudWindow.isDestroyed()) {
      pinnedHudWindow.setIgnoreMouseEvents(true, { forward: true });
      pinnedHudWindow.hide();
    }
    return;
  }

  const wa = getActiveDisplayWorkArea(gameBarWindow && !gameBarWindow.isDestroyed() ? gameBarWindow : null);
  const bounds = { x: wa.x, y: wa.y, width: wa.width, height: wa.height };
  const payload = {
    settings,
    gameBarOpen: Boolean(gameBarOpen),
    activeGame: activeGame ? { ...activeGame, startedAt: sessions[0].startedAt } : null,
    recordingStatus: recordingHudStatus,
    activeWaypoint,
    mapBounds: wpPack?.bounds || wpTile?.bounds || null,
  };

  if (!pinnedHudWindow || pinnedHudWindow.isDestroyed()) {
    pinnedHudWindow = new BrowserWindow({
      ...bounds,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      focusable: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webviewTag: true,
      },
    });
    attachWebviewSecurityGuard(pinnedHudWindow);
    pinnedHudWindow.setAlwaysOnTop(true, 'screen-saver');
    pinnedHudWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    pinnedHudWindow.setIgnoreMouseEvents(!hudInteractiveActive, { forward: true });

    pinnedHudWindow.once('ready-to-show', () => {
      if (pinnedHudWindow && !pinnedHudWindow.isDestroyed()) {
        pinnedHudWindow.showInactive();
        pinnedHudWindow.webContents.send('hud-state-changed', payload);
      }
    });
    pinnedHudWindow.on('closed', () => {
      hudInteractiveActive = false;
      pinnedHudWindow = null;
    });

    if (process.env.VITE_DEV_SERVER_URL) {
      pinnedHudWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}?mode=hud`);
    } else {
      pinnedHudWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
        query: { mode: 'hud' },
      });
    }
  } else {
    pinnedHudWindow.setBounds(bounds);
    pinnedHudWindow.setFocusable(false);
    pinnedHudWindow.setIgnoreMouseEvents(!hudInteractiveActive, { forward: true });
    pinnedHudWindow.setAlwaysOnTop(true, 'screen-saver');
    pinnedHudWindow.showInactive();
    pinnedHudWindow.webContents.send('hud-state-changed', payload);
  }
}

function getActiveDisplayWorkArea(targetWin = null) {
  try {
    if (targetWin && !targetWin.isDestroyed() && targetWin.isVisible()) {
      return screen.getDisplayMatching(targetWin.getBounds())?.workArea || { x: 0, y: 0, width: 1280, height: 720 };
    }
    const pt = screen.getCursorScreenPoint();
    return screen.getDisplayNearestPoint(pt)?.workArea || screen.getPrimaryDisplay()?.workArea || { x: 0, y: 0, width: 1280, height: 720 };
  } catch {
    return { x: 0, y: 0, width: 1280, height: 720 };
  }
}

const GAMEBAR_COMPACT_HEIGHT = 118;

function resolveGameBarTabWidth(tab = 'home') {
  if (tab === 'map') return 764;
  if (tab === 'ai') return 540;
  return 464;
}

function resolveGameBarInitialHeight(tab = 'home', hasDirectPayload = false, wa = { height: 720 }) {
  if (hasDirectPayload || tab === 'map' || tab === 'ai') {
    const maxH = Math.max(420, (Number(wa?.height) || 720) - 24);
    return Math.min(tab === 'map' ? 760 : 740, maxH);
  }
  return GAMEBAR_COMPACT_HEIGHT;
}

function applyGameBarBounds(win, bounds) {
  if (!win || win.isDestroyed() || !bounds) return;
  try {
    // Windows ignores setBounds width/height changes while resizable === false
    win.setResizable(true);
    win.setBounds(bounds);
    win.setResizable(false);
  } catch {
    try {
      win.setBounds(bounds);
    } catch {}
  }
}

function setGameBarBounds({ width, height } = {}) {
  const nextWidth = Math.max(400, Math.min(900, Math.round(Number(width) || 464)));
  const nextHeight = height == null ? null : Math.max(96, Math.min(1000, Math.round(Number(height) || GAMEBAR_COMPACT_HEIGHT)));
  if (gameBarWindow && !gameBarWindow.isDestroyed() && gameBarOpen) {
    applyGameBarBounds(
      gameBarWindow,
      computeGameBarBounds(getActiveDisplayWorkArea(gameBarWindow), nextWidth, 12, nextHeight)
    );
  }
  return { width: nextWidth, height: nextHeight };
}

function setGameBarWidth(width) {
  return setGameBarBounds({ width }).width;
}

async function hideGameBarTemporarily(delayMs = 90) {
  if (!gameBarWindow || gameBarWindow.isDestroyed() || !gameBarOpen) return false;
  suppressGameBarBlur = true;
  gameBarWindow.hide();
  await new Promise((r) => setTimeout(r, delayMs));
  return true;
}

async function focusBrowserWindowStrongly(win, { keepAlwaysOnTop = false } = {}) {
  if (!win || win.isDestroyed()) return false;
  if (keepAlwaysOnTop) {
    try {
      win.setAlwaysOnTop(true, 'screen-saver');
    } catch {}
  }
  try {
    if (win.isMinimized()) win.restore();
  } catch {}
  win.show();
  try {
    if (typeof win.moveTop === 'function') win.moveTop();
  } catch {}
  win.focus();
  const hwnd = parseNativeWindowHandle(win.getNativeWindowHandle?.());
  if (hwnd) {
    await forceFocusWindow(hwnd);
    if (!win.isDestroyed()) {
      win.focus();
    }
    return true;
  }
  return false;
}

async function toggleGameBar(opts = {}) {
  if (gameBarTogglePromise) {
    pendingGameBarOpts = opts;
    return gameBarTogglePromise;
  }
  const run = async (curOpts) => {
    try {
      return await executeToggleGameBar(curOpts);
    } finally {
      if (pendingGameBarOpts) {
        const nextOpts = pendingGameBarOpts;
        pendingGameBarOpts = null;
        gameBarTogglePromise = run(nextOpts);
      } else {
        gameBarTogglePromise = null;
      }
    }
  };
  gameBarTogglePromise = run(opts);
  return gameBarTogglePromise;
}

async function executeToggleGameBar({
  open,
  initialTab = 'home',
  capture = null,
  initialPrompt = '',
  documentMode = '',
  restoreFocus = true,
} = {}) {
  const wasOpen = gameBarOpen;
  const nextOpen = typeof open === 'boolean' ? open : !wasOpen;
  gameBarOpen = nextOpen;

  if (nextOpen) {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.hide();
    }
    const resolvedTab = initialTab || 'home';
    const hasDirectPayload = Boolean(capture?.base64 || initialPrompt);
    const targetWidth = resolveGameBarTabWidth(resolvedTab);
    const activeWa = getActiveDisplayWorkArea();
    const targetHeight = resolveGameBarInitialHeight(resolvedTab, hasDirectPayload, activeWa);
    gameBarState = {
      initialTab: resolvedTab,
      capture: capture || null,
      initialPrompt: typeof initialPrompt === 'string' ? initialPrompt : '',
      documentMode: typeof documentMode === 'string' ? documentMode : '',
    };

    if (!wasOpen) {
      const fg = await getForegroundWindow(150);
      if (fg?.ok && fg.hwnd && fg.pid !== process.pid) {
        previousForegroundHwnd = fg.hwnd;
      }
    }

    const bounds = computeGameBarBounds(activeWa, targetWidth, 12, targetHeight);

    if (!gameBarWindow || gameBarWindow.isDestroyed()) {
      gameBarWindow = new BrowserWindow({
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        frame: false,
        transparent: true,
        resizable: false,
        skipTaskbar: true,
        hasShadow: false,
        alwaysOnTop: true,
        focusable: true,
        show: false,
        webPreferences: {
          preload: path.join(__dirname, 'preload.js'),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webviewTag: true,
        },
      });
      attachWebviewSecurityGuard(gameBarWindow);
      gameBarWindow.setAlwaysOnTop(true, 'screen-saver');
      gameBarWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

      gameBarWindow.on('blur', () => {
        // shortcut: clicking outside the blade hides Game Bar immediately (outside 250ms open guard & HUD drag interaction)
        if (
          !isQuitting &&
          !suppressGameBarBlur &&
          !hudInteractiveActive &&
          !gameBarTogglePromise &&
          gameBarOpen &&
          Date.now() - gameBarOpenedAt > 250
        ) {
          toggleGameBar({ open: false, restoreFocus: false }).catch(() => {});
        }
      });

      gameBarWindow.on('close', (event) => {
        if (!isQuitting) {
          event.preventDefault();
          toggleGameBar({ open: false });
        }
      });

      gameBarWindow.once('ready-to-show', async () => {
        if (gameBarWindow && !gameBarWindow.isDestroyed() && gameBarOpen) {
          suppressGameBarBlur = true;
          try {
            const waNow = getActiveDisplayWorkArea();
            const freshBounds = computeGameBarBounds(
              waNow,
              targetWidth,
              12,
              resolveGameBarInitialHeight(resolvedTab, hasDirectPayload, waNow)
            );
            gameBarWindow.webContents.setBackgroundThrottling(false);
            gameBarWindow.setFocusable(true);
            applyGameBarBounds(gameBarWindow, freshBounds);
            pushGameBarState();
            syncPinnedHudWindow(loadSettings());
            await focusBrowserWindowStrongly(gameBarWindow, { keepAlwaysOnTop: true });
            gameBarOpenedAt = Date.now();
          } finally {
            suppressGameBarBlur = false;
          }
        }
      });

      gameBarWindow.on('closed', () => {
        gameBarWindow = null;
        gameBarOpen = false;
        if (overlayWindow && !overlayWindow.isDestroyed() && loadSettings().inGameCapsuleMode !== 'hidden') {
          positionAndConfigureOverlay(false);
        }
      });

      if (process.env.VITE_DEV_SERVER_URL) {
        gameBarWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}?mode=gamebar`);
      } else {
        gameBarWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
          query: { mode: 'gamebar' },
        });
      }
    } else {
      suppressGameBarBlur = true;
      try {
        gameBarWindow.webContents.setBackgroundThrottling(false);
        gameBarWindow.setFocusable(true);
        applyGameBarBounds(gameBarWindow, bounds);
        pushGameBarState();
        syncPinnedHudWindow(loadSettings());
        await focusBrowserWindowStrongly(gameBarWindow, { keepAlwaysOnTop: true });
        gameBarOpenedAt = Date.now();
      } finally {
        suppressGameBarBlur = false;
      }
    }
  } else {
    const restoreHwnd = restoreFocus ? previousForegroundHwnd : '';
    previousForegroundHwnd = '';
    gameBarState.capture = null;
    gameBarState.initialPrompt = '';
    gameBarState.documentMode = '';
    if (gameBarWindow && !gameBarWindow.isDestroyed()) {
      suppressGameBarBlur = true;
      try {
        try {
          gameBarWindow.blur();
        } catch {}
        gameBarWindow.hide();
        try {
          gameBarWindow.setAlwaysOnTop(false);
          gameBarWindow.setFocusable(false);
          gameBarWindow.webContents.setBackgroundThrottling(true);
        } catch {}
        pushGameBarState();
      } finally {
        suppressGameBarBlur = false;
      }
    }
    hudInteractiveActive = false;
    syncPinnedHudWindow(loadSettings());
    if (restoreHwnd) {
      await new Promise((r) => setTimeout(r, 20));
      const curFg = await getForegroundWindow(150);
      if (!curFg.ok || curFg.hwnd !== restoreHwnd) {
        await forceFocusWindow(restoreHwnd);
      }
    }
    if (overlayWindow && !overlayWindow.isDestroyed() && loadSettings().inGameCapsuleMode !== 'hidden') {
      positionAndConfigureOverlay(false);
    }
  }
  return buildGameBarStatePayload();
}

function resolveLiveOverlayGame() {
  const sessions = getActiveSessions();
  if (sessions.length > 0) {
    const live = loadGames().find((g) => g.id === sessions[0].id);
    if (live) overlayGame = live;
  }
  return overlayGame;
}

function positionAndConfigureOverlay(expanded) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  overlayExpanded = Boolean(expanded);
  const disp = screen.getPrimaryDisplay();
  const wa = disp?.workArea || { x: 0, y: 0, width: 1280, height: 720 };

  if (overlayExpanded) {
    const w = Math.min(440, wa.width - 32);
    const h = Math.min(680, wa.height - 48);
    const x = wa.x + wa.width - w - 16;
    const y = wa.y + 18;
    overlayWindow.setFocusable(true);
    overlayWindow.setBounds({ x, y, width: w, height: h });
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.show();
    overlayWindow.focus();
  } else {
    const w = 188;
    const h = 44;
    const x = wa.x + wa.width - w - 18;
    const y = wa.y + 18;
    overlayWindow.setFocusable(false);
    overlayWindow.setBounds({ x, y, width: w, height: h });
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    if (gameBarOpen || loadSettings().inGameCapsuleMode === 'hidden') {
      overlayWindow.hide();
    } else {
      overlayWindow.showInactive();
    }
  }

  if (!overlayWindow.isDestroyed()) {
    overlayWindow.webContents.send('overlay-state-changed', {
      expanded: overlayExpanded,
      game: resolveLiveOverlayGame(),
      capture: overlayCapture,
    });
  }
}

function destroyInGameOverlay() {
  overlayExpanded = false;
  overlayGame = null;
  overlayCapture = null;
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    try {
      overlayWindow.destroy();
    } catch {
      // ignore destroy errors
    }
  }
  overlayWindow = null;
}

function isGameEligibleForInGameOverlay(game, settings = {}) {
  if (!game) return false;
  if (!evaluateGameSafety(game).allowed) return false;
  const optCheck = scanGameOptimizationContext(game, settings, null);
  if (optCheck?.antiCheatProtected) return false;
  return true;
}

function isGameEligibleForOverlay(game, settings = {}) {
  if (!settings?.aiEnabled) return false;
  if (!game || settings.inGameAiOverlay === false || game.disableAiOverlay) return false;
  return isGameEligibleForInGameOverlay(game, settings);
}

async function evaluateAndCacheGameSafety(gameId, { includeRuntime = false, forceDiskScan = false } = {}) {
  const games = loadGames();
  const idx = games.findIndex((g) => g.id === gameId);
  if (idx < 0) {
    return {
      ok: false,
      error: 'Game tidak ditemukan.',
      verdict: evaluateGameSafety(null),
    };
  }

  const game = games[idx];
  let liveRuntime = null;
  if (includeRuntime) {
    const active = getActiveSessions().find((s) => s.id === gameId);
    liveRuntime = await checkRuntimeAntiCheatSafety(active?.pid || 0);
  }

  const verdict = await evaluateGameSafetyAsync(game, { liveRuntime, forceDiskScan });
  const prevCacheJson = JSON.stringify(game.safetyCache || null);
  const nextCacheJson = JSON.stringify(verdict.diskSignature || null);
  const mustForceDisable = !verdict.allowed && Boolean(game.liveStateReaderEnabled);

  if (prevCacheJson !== nextCacheJson || mustForceDisable) {
    games[idx] = migrateGameEntry({
      ...game,
      safetyCache: verdict.diskSignature,
      liveStateReaderEnabled: mustForceDisable ? false : Boolean(game.liveStateReaderEnabled),
    });
    saveGames(games);
  }

  return {
    ok: true,
    game: games[idx],
    games,
    verdict,
  };
}

function createOrShowInGameOverlay(game, { expanded = false, capture = null } = {}) {
  const settings = loadSettings();
  if (!isGameEligibleForOverlay(game, settings)) {
    destroyInGameOverlay();
    return false;
  }
  if (settings.inGameCapsuleMode === 'hidden' && !expanded) {
    destroyInGameOverlay();
    return false;
  }

  overlayGame = game;
  if (capture) overlayCapture = capture;

  if (!overlayWindow || overlayWindow.isDestroyed()) {
    const disp = screen.getPrimaryDisplay();
    const wa = disp?.workArea || { x: 0, y: 0, width: 1280, height: 720 };
    overlayExpanded = Boolean(expanded);
    const w = overlayExpanded ? Math.min(440, wa.width - 32) : 188;
    const h = overlayExpanded ? Math.min(680, wa.height - 48) : 44;

    overlayWindow = new BrowserWindow({
      width: w,
      height: h,
      x: wa.x + wa.width - w - 18,
      y: wa.y + 18,
      frame: false,
      transparent: true,
      resizable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      focusable: overlayExpanded,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

    overlayWindow.once('ready-to-show', () => {
      positionAndConfigureOverlay(overlayExpanded);
    });

    overlayWindow.on('closed', () => {
      overlayWindow = null;
      overlayExpanded = false;
    });

    if (process.env.VITE_DEV_SERVER_URL) {
      overlayWindow.loadURL(`${process.env.VITE_DEV_SERVER_URL}?mode=overlay`);
    } else {
      overlayWindow.loadFile(path.join(__dirname, '../dist/index.html'), {
        query: { mode: 'overlay' },
      });
    }
  } else {
    positionAndConfigureOverlay(expanded);
  }

  return true;
}

function createFallbackTrayBitmap() {
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > 15.2) {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 0;
      } else if (dist > 13.6) {
        buf[idx] = 216;
        buf[idx + 1] = 255;
        buf[idx + 2] = 61;
        buf[idx + 3] = 230;
      } else if (dist <= 6.2 && dist >= 3.2) {
        buf[idx] = 216;
        buf[idx + 1] = 255;
        buf[idx + 2] = 61;
        buf[idx + 3] = 255;
      } else if (dist < 3.2) {
        buf[idx] = 255;
        buf[idx + 1] = 255;
        buf[idx + 2] = 255;
        buf[idx + 3] = 255;
      } else {
        buf[idx] = 7;
        buf[idx + 1] = 24;
        buf[idx + 2] = 1;
        buf[idx + 3] = 255;
      }
    }
  }

  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function loadAppIcon(size = 0) {
  try {
    const candidates = [
      path.join(__dirname, '..', 'assets', 'icon.png'),
      path.join(app.getAppPath(), 'assets', 'icon.png'),
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (img && !img.isEmpty()) {
          return size > 0 ? img.resize({ width: size, height: size }) : img;
        }
      }
    }
  } catch {
    // fallback to procedural icon
  }
  return createFallbackTrayBitmap();
}

function createTrayIcon() {
  return loadAppIcon(32);
}

function applyStartupSetting(enabled) {
  try {
    const appPath = app.isPackaged ? process.execPath : app.getAppPath();
    const args = app.isPackaged ? ['--background'] : [appPath, '--background'];
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args,
    });
  } catch (err) {
    console.error('Gagal mengatur auto-start Windows:', err.message);
  }
}

function bringWindowToFront({ enterBigPicture = false, forceNativeFocus = false } = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow(false);
  }
  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (forceNativeFocus) {
    focusBrowserWindowStrongly(mainWindow, { keepAlwaysOnTop: false }).catch(() => {});
  } else {
    try {
      if (mainWindow.isMinimized()) mainWindow.restore();
    } catch {}
    mainWindow.show();
    try {
      if (typeof mainWindow.moveTop === 'function') mainWindow.moveTop();
    } catch {}
    mainWindow.focus();
  }

  if (enterBigPicture) {
    mainBigPictureActive = true;
    const sendHome = () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setFullScreen(true);
        mainWindow.webContents.send('controller-home-pressed', { openBigPicture: true });
      }
    };
    if (mainWindow.webContents.isLoading()) {
      mainWindow.webContents.once('did-finish-load', sendHome);
    } else {
      sendHome();
    }
  }
}

async function toggleBigPictureWindow({ preferBigPicture = true } = {}) {
  if (gameBarOpen) {
    await toggleGameBar({ open: false, restoreFocus: false });
  }
  if (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    mainWindow.isVisible() &&
    !mainWindow.isMinimized() &&
    mainWindow.isFocused() &&
    mainBigPictureActive
  ) {
    mainBigPictureActive = false;
    mainWindow.setFullScreen(false);
    mainWindow.webContents.send('controller-home-pressed', { openBigPicture: false });
    return;
  }
  bringWindowToFront({ enterBigPicture: Boolean(preferBigPicture) });
}

function rebuildTrayMenu(settingsArg) {
  if (!tray || tray.isDestroyed()) return;
  const settings = settingsArg || loadSettings();
  const menu = Menu.buildFromTemplate([
    {
      label: 'Buka UNRENDERED LAUNCHER',
      click: () => bringWindowToFront({ enterBigPicture: false }),
    },
    {
      label: 'Buka Mode Konsol (Big Picture)',
      click: () => bringWindowToFront({ enterBigPicture: true }),
    },
    { type: 'separator' },
    {
      label: 'Aktif saat Windows Menyala',
      type: 'checkbox',
      checked: settings.launchOnStartup !== false,
      click: (item) => {
        const saved = saveSettings({ launchOnStartup: Boolean(item.checked) });
        syncBackgroundServices(saved);
      },
    },
    {
      label: 'Tombol Home Controller',
      type: 'checkbox',
      checked: settings.controllerHomeWake !== false,
      click: (item) => {
        const saved = saveSettings({ controllerHomeWake: Boolean(item.checked) });
        syncBackgroundServices(saved);
      },
    },
    { type: 'separator' },
    {
      label: 'Keluar Sepenuhnya',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createSystemTray(settingsArg) {
  if (tray && !tray.isDestroyed()) return;
  tray = new Tray(createTrayIcon());
  tray.setToolTip('UNRENDERED LAUNCHER • Klik untuk buka (Ctrl+Shift+G)');
  tray.on('click', () => bringWindowToFront({ enterBigPicture: false }));
  rebuildTrayMenu(settingsArg);
}

function syncBackgroundServices(
  settings,
  { deferWatcherMs = 0, skipRegistrySync = false, skipTrayRebuild = false } = {}
) {
  const s = settings || loadSettings();
  applyStartupSetting(s.launchOnStartup !== false);
  if (deferredWatcherTimer) {
    clearTimeout(deferredWatcherTimer);
    deferredWatcherTimer = null;
  }

  if (s.controllerHomeWake !== false) {
    if (!skipRegistrySync && s.suppressXboxGameBarHome !== false) {
      setXboxGameBarHomeSuppressed(true).catch(() => {});
    }
    const psCacheDir = path.join(app.getPath('userData'), 'ps-cache');
    const startWatcherNow = () => {
      startGamepadHomeWatcher(
        () => {
          const latest = loadSettings();
          const isBigPictureFocused = Boolean(
            mainWindow &&
              !mainWindow.isDestroyed() &&
              mainWindow.isVisible() &&
              !mainWindow.isMinimized() &&
              mainWindow.isFocused() &&
              mainBigPictureActive
          );
          const action = resolveHomeAction({
            gameBarOpen,
            hasRunningGame: getRunningIds().length > 0,
            homeOpensGameBarInGame: latest.homeOpensGameBarInGame !== false,
            isBigPictureFocused,
            openBigPictureOnHome: latest.openBigPictureOnHome !== false,
          });
          if (action === 'close_gamebar') {
            toggleGameBar({ open: false }).catch(() => {});
          } else if (action === 'open_gamebar') {
            toggleGameBar({ open: true, initialTab: 'home' }).catch(() => {});
          } else if (action === 'exit_big_picture') {
            mainBigPictureActive = false;
            mainWindow.setFullScreen(false);
            mainWindow.webContents.send('controller-home-pressed', { openBigPicture: false });
          } else {
            bringWindowToFront({ enterBigPicture: action === 'enter_big_picture', forceNativeFocus: true });
          }
        },
        { cacheDir: psCacheDir }
      );
    };
    if (deferWatcherMs > 0) {
      deferredWatcherTimer = setTimeout(() => {
        deferredWatcherTimer = null;
        startWatcherNow();
      }, deferWatcherMs);
    } else {
      startWatcherNow();
    }
  } else {
    stopGamepadHomeWatcher();
  }
  if (!skipTrayRebuild) {
    rebuildTrayMenu(s);
  }
}

if (gotSingleInstanceLock) {
  app.on('second-instance', () => {
    bringWindowToFront({ enterBigPicture: false });
  });
}

async function runBackgroundPrune({ force = false } = {}) {
  const now = Date.now();
  if (focusPruneInFlight || activeProgressStage || (!force && now - lastFocusPruneAt < 120000)) {
    return;
  }
  focusPruneInFlight = true;
  lastFocusPruneAt = now;
  try {
    const current = loadGames();
    const { kept, removed, removedCount } = await pruneMissingGamesOnDisk(current);
    if (removedCount > 0) {
      saveGames(kept);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('library-updated', {
          games: kept,
          removedCount,
          removedNames: removed.map((g) => g.name),
        });
      }
    }
  } catch {
    // ignore background focus prune errors
  } finally {
    focusPruneInFlight = false;
  }
}

function createMainWindow(startHidden = START_HIDDEN) {
  lastFocusPruneAt = Date.now();
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    title: 'UNRENDERED LAUNCHER',
    frame: false,
    backgroundColor: '#071801',
    icon: loadAppIcon(256),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });
  attachWebviewSecurityGuard(mainWindow);

  if (process.platform === 'win32' && typeof mainWindow.setAppDetails === 'function') {
    const iconSource = app.isPackaged
      ? process.execPath
      : path.join(__dirname, '..', 'assets', 'icon.ico');
    const details = {
      appId: APP_USER_MODEL_ID,
      appIconPath: iconSource,
      appIconIndex: 0,
      relaunchDisplayName: 'UNRENDERED LAUNCHER',
    };
    if (app.isPackaged) {
      details.relaunchCommand = `"${process.execPath}"`;
    }
    mainWindow.setAppDetails(details);
  }

  mainWindow.once('ready-to-show', () => {
    if (!startHidden && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.on('close', (event) => {
    const settings = loadSettings();
    if (!isQuitting && settings.runInBackground !== false) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  const emitWindowState = (eventName = '') => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('window-state-changed', {
        isMaximized: mainWindow.isMaximized(),
        isFullScreen: mainWindow.isFullScreen(),
        leftFullScreen: eventName === 'leave-full-screen',
      });
    }
  };

  mainWindow.on('maximize', () => emitWindowState('maximize'));
  mainWindow.on('unmaximize', () => emitWindowState('unmaximize'));
  mainWindow.on('enter-full-screen', () => emitWindowState('enter-full-screen'));
  mainWindow.on('leave-full-screen', () => {
    mainBigPictureActive = false;
    emitWindowState('leave-full-screen');
  });

  let lastVisKey = '';
  const emitVisibility = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const visible = mainWindow.isVisible() && !mainWindow.isMinimized();
      const focused = mainWindow.isFocused();
      const key = `${visible}:${focused}`;
      if (key === lastVisKey) return;
      lastVisKey = key;
      mainWindow.webContents.send('window-visibility-changed', { visible, focused });
    }
  };
  let focusPruneTimer = null;
  const clearFocusPruneTimer = () => {
    if (focusPruneTimer) {
      clearTimeout(focusPruneTimer);
      focusPruneTimer = null;
    }
  };
  mainWindow.on('minimize', () => {
    clearFocusPruneTimer();
    emitVisibility();
  });
  mainWindow.on('hide', () => {
    clearFocusPruneTimer();
    emitVisibility();
  });
  mainWindow.on('blur', () => {
    clearFocusPruneTimer();
    emitVisibility();
  });
  mainWindow.on('restore', emitVisibility);
  mainWindow.on('show', emitVisibility);
  mainWindow.on('focus', emitVisibility);
  mainWindow.on('closed', clearFocusPruneTimer);

  mainWindow.on('focus', () => {
    clearFocusPruneTimer();
    focusPruneTimer = setTimeout(() => {
      focusPruneTimer = null;
      runBackgroundPrune().catch(() => {});
    }, 2500);
  });

  mainWindow.webContents.once('did-finish-load', () => {
    if (startupPruneTimer) {
      clearTimeout(startupPruneTimer);
      startupPruneTimer = null;
    }
    startupPruneTimer = setTimeout(() => {
      startupPruneTimer = null;
      runBackgroundPrune({ force: true }).catch(() => {});
    }, 3500);

    if (startupUpdateTimer) {
      clearTimeout(startupUpdateTimer);
      startupUpdateTimer = null;
    }
    startupUpdateTimer = setTimeout(() => {
      startupUpdateTimer = null;
      if (loadSettings().autoCheckUpdates !== false) {
        ensureAppUpdater().checkForUpdates({ manual: false }).catch(() => {});
      }
    }, 8000);
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  // Serve cached cover images safely via gamecover://media/<filename>
  protocol.handle('gamecover', async (request) => {
    try {
      const url = new URL(request.url);
      const rawName = url.pathname.replace(/^\/+/, '');
      const baseDir = url.hostname === 'preview' ? getPreviewCoversDir() : getCoversDir();
      const safePath = resolveSafeCoverPath(baseDir, rawName);
      if (!safePath || !fs.existsSync(safePath)) {
        return new Response('Not Found', { status: 404 });
      }
      const res = await net.fetch(pathToFileURL(safePath).href);
      const headers = new Headers(res.headers);
      headers.set('Access-Control-Allow-Origin', '*');
      return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
      });
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });

  // Serve screenshots and recordings safely via gamecapture://media/<filename>
  protocol.handle('gamecapture', (request) => {
    try {
      const url = new URL(request.url);
      const rawName = url.pathname.replace(/^\/+/, '');
      const safePath = resolveSafeCapturePath(getCapturesDir(loadSettings()), rawName);
      if (!safePath || !fs.existsSync(safePath)) {
        return new Response('Not Found', { status: 404 });
      }
      return net.fetch(pathToFileURL(safePath).href);
    } catch {
      return new Response('Bad Request', { status: 400 });
    }
  });

  // Allow YouTube privacy-enhanced embeds under Electron file:// or localhost origins
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.youtube.com/*', '*://*.youtube-nocookie.com/*'] },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      const ref = headers.Referer || headers.referer || '';
      if (!ref || ref.startsWith('file://') || ref.startsWith('http://localhost')) {
        delete headers.referer;
        headers.Referer = 'https://www.youtube-nocookie.com/';
      }
      callback({ requestHeaders: headers });
    }
  );

  app.on('web-contents-created', (_event, contents) => {
    if (contents.getType() !== 'webview') return;
    contents.setWindowOpenHandler(({ url }) => {
      if (isSafeMapUrl(url)) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });
    contents.on('will-navigate', (navEvent, navUrl) => {
      if (!isSafeMapUrl(navUrl)) {
        navEvent.preventDefault();
      }
    });
  });

  registerIpcHandlers();
  createMainWindow(START_HIDDEN);
  const initialSettings = loadSettings();
  createSystemTray(initialSettings);
  setGameBarHelperCacheDir(path.join(app.getPath('userData'), 'ps-cache'));
  syncBackgroundServices(initialSettings, {
    deferWatcherMs: 2500,
    skipRegistrySync: true,
    skipTrayRebuild: true,
  });
  syncPinnedHudWindow(initialSettings);
  if (deferredRegCheckTimer) {
    clearTimeout(deferredRegCheckTimer);
    deferredRegCheckTimer = null;
  }
  deferredRegCheckTimer = setTimeout(async () => {
    deferredRegCheckTimer = null;
    try {
      const latest = loadSettings();
      if (latest.controllerHomeWake !== false && latest.suppressXboxGameBarHome !== false) {
        const status = await getXboxGameBarHomeStatus();
        if (status?.gameBarControllerEnabled === true) {
          await setXboxGameBarHomeSuppressed(true);
        }
      }
    } catch {
      // ignore background registry check errors
    }
  }, 5000);
  ensureMobileBridge();
  if (initialSettings.mobileCompanionEnabled) {
    mobileBridge
      .start({
        port: initialSettings.mobileCompanionPort,
        preferredIp: initialSettings.mobileCompanionInterfaceIp,
      })
      .catch(() => {});
  }

  try {
    globalShortcut.register('CommandOrControl+Shift+G', () => {
      const s = loadSettings();
      toggleBigPictureWindow({ preferBigPicture: s.openBigPictureOnHome !== false }).catch(() => {});
    });
    globalShortcut.register('CommandOrControl+Shift+O', () => {
      toggleGameBar({ initialTab: 'home' }).catch(() => {});
    });
    globalShortcut.register('CommandOrControl+Shift+S', async () => {
      const sessions = getActiveSessions();
      const runningId = sessions[0]?.id || '';
      const activeRunning = runningId ? loadGames().find((g) => g.id === runningId) || null : null;
      const res = await captureFullScreenshot({
        gameName: activeRunning?.name || 'Desktop',
        settings: loadSettings(),
      });
      broadcastToWindows('gamebar-toast', {
        ok: Boolean(res?.ok),
        title: res?.ok ? 'Screenshot Tersimpan' : 'Gagal Screenshot',
        message: res?.ok ? res.item?.filename || 'Berhasil disimpan' : res?.error || 'Gagal menyimpan layar.',
      });
    });
    syncAiGlobalShortcuts(loadSettings());
    globalShortcut.register('CommandOrControl+Shift+M', () => {
      const sessions = getActiveSessions();
      const runningId = sessions[0]?.id || '';
      const activeRunningGame = runningId ? loadGames().find((g) => g.id === runningId) || null : null;
      const settings = loadSettings();

      if (activeRunningGame && isGameEligibleForInGameOverlay(activeRunningGame, settings)) {
        toggleGameBar({ open: true, initialTab: 'map' });
        return;
      }
      if (activeRunningGame && isOnlineOrAntiCheatGame(activeRunningGame)) {
        return;
      }
      bringWindowToFront({ enterBigPicture: false });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('open-interactive-map', {
          gameId: activeRunningGame?.id || '',
        });
      }
    });
  } catch (err) {
    console.error('Gagal mendaftarkan shortcut global:', err.message);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow(false);
    else bringWindowToFront({ enterBigPicture: false });
  });
});

app.on('window-all-closed', () => {
  const s = loadSettings();
  if (!isQuitting && s.runInBackground !== false) return;
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
  if (deferredWatcherTimer) {
    clearTimeout(deferredWatcherTimer);
    deferredWatcherTimer = null;
  }
  if (deferredRegCheckTimer) {
    clearTimeout(deferredRegCheckTimer);
    deferredRegCheckTimer = null;
  }
  if (startupPruneTimer) {
    clearTimeout(startupPruneTimer);
    startupPruneTimer = null;
  }
  if (startupUpdateTimer) {
    clearTimeout(startupUpdateTimer);
    startupUpdateTimer = null;
  }
  if (mobileBridge) {
    mobileBridge.stop().catch(() => {});
  }
  shutdownAcpClient();
  gpsTracker.stop();
  stopGameBarHelper();
  destroyGameBarAndHud();
  destroyInGameOverlay();
  stopGamepadHomeWatcher();
  try {
    globalShortcut.unregisterAll();
  } catch {
    // ignore cleanup error
  }
});

function emitImportProgress(progress) {
  activeProgressStage = progress ? progress.stage || 'working' : null;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('import-progress', progress);
  }
}

async function pruneMissingGamesOnDisk(games) {
  const list = Array.isArray(games) ? games : [];
  if (list.length === 0) {
    return { kept: [], removed: [], removedCount: 0 };
  }

  const pathsToCheck = new Set();
  for (const g of list) {
    for (const p of [g?.path, g?.installDir]) {
      if (typeof p === 'string' && p.trim()) {
        const clean = p.trim();
        pathsToCheck.add(clean);
        const root = path.win32.parse(clean).root;
        if (root) pathsToCheck.add(root);
      }
    }
  }

  const existsMap = new Map();
  await Promise.all(
    Array.from(pathsToCheck).map(async (targetPath) => {
      try {
        await fs.promises.access(targetPath);
        existsMap.set(targetPath, true);
      } catch {
        existsMap.set(targetPath, false);
      }
    })
  );

  return pruneMissingGames(list, (p) => existsMap.get(String(p || '').trim()) === true);
}

const AI_GLOBAL_SHORTCUTS = [
  'CommandOrControl+Shift+A',
  'CommandOrControl+Shift+T',
  'CommandOrControl+Shift+B',
];

function syncAiGlobalShortcuts(settings = {}) {
  try {
    if (!app?.isReady?.()) return;
    for (const acc of AI_GLOBAL_SHORTCUTS) {
      if (globalShortcut.isRegistered(acc)) {
        globalShortcut.unregister(acc);
      }
    }
    if (!settings?.aiEnabled) return;
    globalShortcut.register('CommandOrControl+Shift+A', async () => {
      const curSettings = loadSettings();
      if (!curSettings.aiEnabled) return;
      const sessions = getActiveSessions();
      const runningId = sessions[0]?.id || '';
      const activeRunningGame = runningId ? loadGames().find((g) => g.id === runningId) || null : null;

      if (activeRunningGame && isGameEligibleForOverlay(activeRunningGame, curSettings)) {
        await hideGameBarTemporarily(90);
        if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide();
        let capture;
        try {
          capture = await capturePrimaryScreenJpeg();
        } finally {
          suppressGameBarBlur = false;
        }
        await toggleGameBar({ open: true, initialTab: 'ai', capture });
        return;
      }

      if (activeRunningGame && isOnlineOrAntiCheatGame(activeRunningGame)) {
        return;
      }

      const capture = await capturePrimaryScreenJpeg();
      bringWindowToFront({ enterBigPicture: false });
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('ai-quick-capture', capture);
      }
    });
    globalShortcut.register('CommandOrControl+Shift+T', () => {
      triggerQuickScreenTranslate().catch(() => {});
    });
    globalShortcut.register('CommandOrControl+Shift+B', () => {
      triggerQuickBookTranslate().catch(() => {});
    });
  } catch (err) {
    console.error('Gagal menyinkronkan shortcut global AI:', err.message);
  }
}

async function triggerQuickScreenAiAction({ prompt, documentMode = '', mode = 'translate' } = {}) {
  const sessions = getActiveSessions();
  const runningId = sessions[0]?.id || '';
  const activeRunningGame = runningId ? loadGames().find((g) => g.id === runningId) || null : null;
  const settings = loadSettings();

  if (!settings.aiEnabled) {
    return { ok: false, error: 'Fitur AI sedang dinonaktifkan di Pengaturan.' };
  }

  if (activeRunningGame && isOnlineOrAntiCheatGame(activeRunningGame)) {
    return { ok: false, blocked: true, error: 'Dinonaktifkan otomatis untuk game online/anti-cheat.' };
  }

  await hideGameBarTemporarily(90);
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide();

  let capture;
  try {
    capture = await capturePrimaryScreenJpeg();
  } finally {
    suppressGameBarBlur = false;
  }
  if (!capture?.ok) {
    broadcastToWindows('gamebar-toast', {
      ok: false,
      title: 'Gagal Tangkap Layar',
      message: capture?.error || 'Tidak dapat menangkap layar.',
    });
    return { ok: false, error: capture?.error || 'Gagal menangkap layar.' };
  }

  if (activeRunningGame && isGameEligibleForOverlay(activeRunningGame, settings)) {
    await toggleGameBar({
      open: true,
      initialTab: 'ai',
      capture,
      initialPrompt: prompt,
      documentMode,
    });
    return { ok: true, target: 'gamebar' };
  }

  bringWindowToFront({ enterBigPicture: false });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('ai-quick-capture', {
      ...capture,
      initialPrompt: prompt,
      documentMode,
      mode,
    });
  }
  return { ok: true, target: 'main' };
}

function triggerQuickScreenTranslate() {
  return triggerQuickScreenAiAction({
    prompt: TRANSLATE_SCREEN_PROMPT,
    documentMode: '',
    mode: 'translate',
  });
}

function triggerQuickBookTranslate() {
  return triggerQuickScreenAiAction({
    prompt: BOOK_TRANSLATE_PROMPT,
    documentMode: 'full_document',
    mode: 'book',
  });
}

async function handleLaunchGame(gameId) {
  const games = loadGames();
  const game = games.find((g) => g.id === gameId);
  if (!game) return { success: false, error: 'Game tidak ditemukan di library.' };

  const settings = loadSettings();
  const res = await launchGame(
    game,
    settings,
    mainWindow,
    async ({ id, pid, addedMinutes, lastPlayedAt, durationSec, startedAt, exitCode, forceClosed }) => {
      const latest = loadGames();
      const idx = latest.findIndex((g) => g.id === id);
      let endedGame = game;
      if (idx >= 0) {
        latest[idx] = {
          ...latest[idx],
          playtimeMinutes: (latest[idx].playtimeMinutes || 0) + (addedMinutes || 0),
          lastPlayedAt: lastPlayedAt || latest[idx].lastPlayedAt,
        };
        endedGame = latest[idx];
        saveGames(latest);
      }
      if (getRunningIds().length === 0 || (overlayGame && overlayGame.id === id)) {
        destroyInGameOverlay();
      }
      if (pid) clearMemoryAnchorCache(pid);
      gpsTracker.stop(id);
      pushGameBarState();
      syncPinnedHudWindow(loadSettings());

      if (isLikelyCrashExit({ durationSec, exitCode, forceClosed })) {
        try {
          const baseReport = detectGameCrashLogs(endedGame, {
            startedAt,
            durationSec,
            exitCode,
            forceClosed,
          });
          const report = await enrichCrashReportWithRuntimes(baseReport, endedGame);
          if (report?.hasLog || report?.missingRuntimes?.length > 0 || (typeof exitCode === 'number' && exitCode !== 0) || durationSec < 45) {
            lastCrashReports.set(id, report);
            broadcastToWindows('game-crash-detected', report);
            const aiOn = Boolean(loadSettings().aiEnabled);
            broadcastToWindows('gamebar-toast', {
              ok: false,
              title: 'Crash Doctor',
              message: aiOn
                ? `${endedGame.name} berhenti tak terduga (${durationSec}d). Klik Diagnosa AI.`
                : `${endedGame.name} berhenti tak terduga (${durationSec}d). Buka halaman game untuk melihat log.`,
            });
          }
        } catch {
          // ignore crash log scan failure
        }
      }
    }
  );
  if (res?.success && isGameEligibleForOverlay(game, settings)) {
    createOrShowInGameOverlay(game, { expanded: false });
  }
  if (res?.success) {
    warmUpGameBarHelper();
    pushGameBarState();
    syncPinnedHudWindow(settings);
    if (evaluateGameSafety(game).allowed) {
      const mapCfg = loadGameMapConfig(game.id);
      if (mapCfg.gpsEnabled && Boolean(settings.gameBarPinnedWidgets?.minimap)) {
        gpsTracker.start(game.id);
      }
    }
    if (game.liveStateReaderEnabled) {
      setTimeout(async () => {
        try {
          const check = await evaluateAndCacheGameSafety(game.id, { includeRuntime: true });
          if (check?.ok && !check.verdict?.allowed) {
            broadcastToWindows('library-updated', { games: check.games });
            pushGameBarState();
            broadcastToWindows('gamebar-toast', {
              ok: false,
              title: 'Baca State Dinonaktifkan',
              message: check.verdict.reasons?.[0] || 'Anti-cheat terdeteksi aktif saat game berjalan.',
            });
          }
        } catch {}
      }, 2500);
    }
  }
  return res;
}

async function handleReadGameLiveState(gameId) {
  const game = loadGames().find((g) => g.id === gameId);
  if (!game) return { ok: false, error: 'Game tidak ditemukan.' };
  const verdict = evaluateGameSafety(game);
  if (!verdict.allowed) {
    return {
      ok: false,
      blocked: true,
      error: verdict.reasons?.[0] || 'Dikunci karena game online atau memakai anti-cheat.',
    };
  }
  if (!game.liveStateReaderEnabled) {
    return { ok: false, disabled: true, error: 'Mode Baca State Game belum diaktifkan.' };
  }
  const active = getActiveSessions().find((s) => s.id === gameId);
  const state = await readGameProgressState(game, loadSettings(), {
    pid: active?.pid || 0,
    userDataDir: app.getPath('userData'),
  });
  return state?.ok
    ? { ok: true, state }
    : { ok: false, error: state?.error || 'Data progress game belum ditemukan.' };
}

async function handleSetLiveStateReader({ gameId, enabled } = {}) {
  const wantEnabled = Boolean(enabled);
  if (!gameId) {
    return { ok: false, blocked: true, error: 'ID game tidak valid.' };
  }

  if (wantEnabled) {
    const checked = await evaluateAndCacheGameSafety(gameId, {
      includeRuntime: true,
      forceDiskScan: true,
    });
    if (!checked.ok) return checked;

    if (!checked.verdict.allowed) {
      const games = loadGames();
      const idx = games.findIndex((g) => g.id === gameId);
      if (idx >= 0 && games[idx].liveStateReaderEnabled) {
        games[idx] = migrateGameEntry({ ...games[idx], liveStateReaderEnabled: false });
        saveGames(games);
      }
      const finalGames = idx >= 0 ? games : checked.games;
      const finalGame = idx >= 0 ? games[idx] : checked.game;
      broadcastToWindows('library-updated', { games: finalGames });
      pushGameBarState();
      return {
        ok: false,
        blocked: true,
        game: finalGame,
        games: finalGames,
        verdict: checked.verdict,
        error:
          checked.verdict.reasons?.[0] ||
          'Fitur ini dikunci karena game terdeteksi online atau memakai anti-cheat.',
      };
    }

    const games = loadGames();
    const idx = games.findIndex((g) => g.id === gameId);
    if (idx < 0) return { ok: false, error: 'Game tidak ditemukan.' };
    games[idx] = migrateGameEntry({
      ...games[idx],
      safetyCache: checked.verdict.diskSignature,
      liveStateReaderEnabled: true,
    });
    const savedGames = saveGames(games);
    broadcastToWindows('library-updated', { games: savedGames });
    pushGameBarState();

    const active = getActiveSessions().find((s) => s.id === gameId);
    const initialState = await readGameProgressState(games[idx], loadSettings(), {
      pid: active?.pid || 0,
      userDataDir: app.getPath('userData'),
    }).catch(() => null);

    return {
      ok: true,
      blocked: false,
      game: games[idx],
      games: savedGames,
      verdict: checked.verdict,
      initialState: initialState?.ok ? initialState : null,
      needsAiAnalysis: !initialState?.ok,
    };
  }

  const games = loadGames();
  const idx = games.findIndex((g) => g.id === gameId);
  if (idx < 0) return { ok: false, error: 'Game tidak ditemukan.' };
  games[idx] = migrateGameEntry({ ...games[idx], liveStateReaderEnabled: false });
  const savedGames = saveGames(games);
  const verdict = evaluateGameSafety(games[idx]);
  broadcastToWindows('library-updated', { games: savedGames });
  pushGameBarState();
  return {
    ok: true,
    blocked: false,
    game: games[idx],
    games: savedGames,
    verdict,
  };
}

async function handleAnalyzeGameState(gameId, opts = {}) {
  if (!gameId) return { ok: false, error: 'ID game tidak valid.' };
  if (activeStateAnalyses.has(gameId)) {
    return activeStateAnalyses.get(gameId);
  }

  const taskPromise = (async () => {
    const game = loadGames().find((g) => g.id === gameId);
    if (!game) return { ok: false, error: 'Game tidak ditemukan.' };
    const verdict = evaluateGameSafety(game);
    if (!verdict.allowed) {
      const msg = verdict.reasons?.[0] || 'Dikunci karena game online atau memakai anti-cheat.';
      broadcastToWindows('state-analysis-progress', {
        gameId,
        stage: 'error',
        ok: false,
        error: msg,
      });
      return { ok: false, blocked: true, error: msg };
    }
    if (!game.liveStateReaderEnabled) {
      return { ok: false, disabled: true, error: 'Aktifkan Baca State Game terlebih dahulu.' };
    }

    const active = getActiveSessions().find((s) => s.id === gameId);
    const result = await analyzeGameStateWithAi({
      game,
      settings: loadSettings(),
      userDataDir: app.getPath('userData'),
      pid: active?.pid || 0,
      mode: String(opts?.mode || 'auto'),
      force: Boolean(opts?.force),
      getPermissionMode: () => loadSettings().aiAcpPermissionMode || 'read-only',
      onProgress: (payload) => {
        broadcastToWindows('state-analysis-progress', payload);
      },
    });
    if (result?.ok) {
      pushGameBarState();
    }
    return result;
  })();

  activeStateAnalyses.set(gameId, taskPromise);
  try {
    return await taskPromise;
  } finally {
    activeStateAnalyses.delete(gameId);
  }
}

const activeAiRuns = new Map();

function buildAiChatState(gameId) {
  const key = String(gameId || 'global').trim() || 'global';
  const messages = loadAiChat(key);
  const run = activeAiRuns.get(key) || null;
  return {
    messages,
    activeRun: run
      ? {
          requestId: run.requestId,
          streamingText: run.streamingText,
          toolSteps: [...run.toolSteps],
          pendingPermissions: [...run.pendingPermissions],
        }
      : null,
  };
}

function handleAiClearChat(gameId) {
  const key = String(gameId || 'global').trim() || 'global';
  const running = activeAiRuns.get(key);
  activeAiRuns.delete(key);
  if (running?.requestId) {
    abortAiRequest(running.requestId);
  }
  resetAcpSession(key);
  const cleared = clearAiChat(key);
  broadcastToWindows('ai-stream-event', { chatKey: key, type: 'cleared' });
  return cleared;
}

function handleAiRespondPermission(payload = {}) {
  const rememberMode = String(payload?.rememberMode || '').trim();
  let updatedSettings = null;
  if (['ask', 'read-only', 'auto-allow', 'reject-all'].includes(rememberMode)) {
    updatedSettings = saveSettings({ aiAcpPermissionMode: rememberMode });
    pushGameBarState();
  }
  const res = respondAcpPermission(payload || {});
  return updatedSettings ? { ...res, settings: updatedSettings } : res;
}

async function handleAiSendMessage(payload = {}) {
  const requestId = String(payload.requestId || `req-${crypto.randomUUID().slice(0, 8)}`);
  const chatKey = payload.gameId || 'global';
  const promptText = String(payload.prompt || '').trim();
  const imageBase64 = typeof payload.imageBase64 === 'string' ? payload.imageBase64 : '';
  const attachedPath = typeof payload.attachedPath === 'string' ? payload.attachedPath.trim() : '';
  if (!promptText && !imageBase64 && !attachedPath) {
    return { ok: false, error: 'Pesan atau tangkapan layar masih kosong.' };
  }

  const settings = loadSettings();
  const games = loadGames();
  const hardwareProfile = await getHardwareProfile();
  const activeSessions = getActiveSessions();
  const activeGame =
    activeSessions.length > 0 ? games.find((g) => g.id === activeSessions[0].id) || null : null;
  const selectedGame = payload.gameId ? games.find((g) => g.id === payload.gameId) || null : null;
  const focusGame = activeGame || selectedGame;

  const optimizerContext =
    focusGame && (payload.includeOptimizer || /optim|grafis|fps|setting|stutter|ini|config|lag|drop/i.test(promptText))
      ? scanGameOptimizationContext(focusGame, settings, hardwareProfile)
      : null;

  let liveGameState = null;
  if (focusGame?.liveStateReaderEnabled && evaluateGameSafety(focusGame).allowed) {
    const focusSession = activeSessions.find((s) => s.id === focusGame.id);
    liveGameState = await readGameProgressState(focusGame, settings, {
      pid: focusSession?.pid || 0,
      userDataDir: app.getPath('userData'),
    });
  }

  const gamesSummary = games.map((g) => ({
    id: g.id,
    name: g.name,
    source: g.source,
    genres: g.metadata?.genres || [],
    playtimeMinutes: g.playtimeMinutes || 0,
    favorite: Boolean(g.favorite),
  }));

  const existingHistory = loadAiChat(chatKey);
  const userMessage = {
    id: `user-${Date.now()}`,
    role: 'user',
    content:
      promptText ||
      (attachedPath
        ? `Pindai dan konfigurasikan game dari: ${attachedPath}`
        : 'Analisis tangkapan layar ini dan bantu saya.'),
    proposals: [],
    hasScreenCapture: Boolean(imageBase64),
    createdAt: new Date().toISOString(),
  };
  const nextHistory = [...existingHistory, userMessage];
  saveAiChat(chatKey, nextHistory);

  const runState = {
    requestId,
    streamingText: '',
    toolSteps: [],
    pendingPermissions: [],
  };
  activeAiRuns.set(chatKey, runState);

  const extraPaths = attachedPath ? [attachedPath] : [];
  const allowedRoots = getGameInspectionRoots(focusGame, settings, extraPaths);
  const spoilerFreeFlag =
    payload.spoilerFree !== undefined ? Boolean(payload.spoilerFree) : settings.aiSpoilerFree !== false;
  const hintLevelNum = Number(payload.hintLevel) || 1;
  const spoilerKey = `${spoilerFreeFlag}:${hintLevelNum}`;

  let acpCwd = '';
  if (attachedPath && fs.existsSync(attachedPath)) {
    try {
      acpCwd = fs.statSync(attachedPath).isDirectory() ? attachedPath : path.dirname(attachedPath);
    } catch {
      acpCwd = '';
    }
  }
  if (!acpCwd && focusGame?.installDir && fs.existsSync(focusGame.installDir)) {
    acpCwd = focusGame.installDir;
  } else if (!acpCwd && focusGame?.path && fs.existsSync(path.dirname(focusGame.path))) {
    acpCwd = path.dirname(focusGame.path);
  } else if (!acpCwd) {
    acpCwd = path.join(app.getPath('userData'), 'acp-workspace');
    fs.mkdirSync(acpCwd, { recursive: true });
  }

  const documentMode =
    String(payload.documentMode || '').trim() ||
    (imageBase64 && /(?:cari\s+(?:di\s+)?internet|teks\s+lengkap).*(?:surat|buku|jurnal|catatan|dokumen)/i.test(promptText)
      ? 'full_document'
      : '');

  const systemPrompt = buildCompanionSystemPrompt({
    hardwareProfile,
    activeGame,
    selectedGame,
    gamesSummary,
    optimizerContext,
    allowedRoots,
    attachedPath,
    emulators: settings.emulators || [],
    spoilerFree: spoilerFreeFlag,
    hintLevel: hintLevelNum,
    liveGameState,
    documentMode,
  });

  broadcastToWindows('ai-stream-event', {
    requestId,
    chatKey,
    type: 'user_message',
    message: userMessage,
  });

  try {
    const result = await runAgenticAiChat({
      requestId,
      settings,
      systemPrompt,
      messages: nextHistory,
      imageBase64,
      allowedRoots,
      focusGame,
      allGames: games,
      chatKey,
      cwd: acpCwd,
      spoilerKey,
      liveStateSig: liveGameState?.signature || '',
      liveStateDeltaBlock: liveGameState?.promptBlock || '',
      documentMode,
      getPermissionMode: () => loadSettings().aiAcpPermissionMode || 'ask',
      onToolEvent: (toolEvt) => {
        if (activeAiRuns.get(chatKey) === runState) {
          const evId = toolEvt.id || '';
          const idx = evId ? runState.toolSteps.findIndex((item) => item.id && item.id === evId) : -1;
          if (idx >= 0) {
            runState.toolSteps[idx] = {
              ...runState.toolSteps[idx],
              label: toolEvt.label || runState.toolSteps[idx].label,
              status: toolEvt.status || runState.toolSteps[idx].status,
            };
          } else {
            runState.toolSteps = [
              ...runState.toolSteps.slice(-5),
              { id: evId, label: toolEvt.label, status: toolEvt.status },
            ];
          }
        }
        broadcastToWindows('ai-stream-event', {
          requestId,
          chatKey,
          type: 'tool',
          id: toolEvt.id || '',
          label: toolEvt.label,
          status: toolEvt.status,
        });
      },
      onPermissionRequest: (perm) => {
        if (activeAiRuns.get(chatKey) === runState && perm.permissionId) {
          if (!runState.pendingPermissions.some((p) => p.permissionId === perm.permissionId)) {
            runState.pendingPermissions.push({
              permissionId: perm.permissionId,
              toolCall: perm.toolCall || {},
              options: Array.isArray(perm.options) ? perm.options : [],
            });
          }
        }
        broadcastToWindows('ai-stream-event', {
          requestId,
          chatKey,
          type: 'permission_request',
          permissionId: perm.permissionId,
          toolCall: perm.toolCall,
          options: perm.options,
        });
      },
      onPermissionResolved: (permissionId) => {
        if (activeAiRuns.get(chatKey) === runState && permissionId) {
          runState.pendingPermissions = runState.pendingPermissions.filter(
            (p) => p.permissionId !== permissionId
          );
        }
        broadcastToWindows('ai-stream-event', {
          requestId,
          chatKey,
          type: 'permission_resolved',
          permissionId,
        });
      },
      onResetStream: () => {
        if (activeAiRuns.get(chatKey) === runState) {
          runState.streamingText = '';
        }
        broadcastToWindows('ai-stream-event', {
          requestId,
          chatKey,
          type: 'reset_stream',
        });
      },
      onDelta: (chunk) => {
        if (activeAiRuns.get(chatKey) === runState) {
          runState.streamingText += chunk || '';
        }
        broadcastToWindows('ai-stream-event', {
          requestId,
          chatKey,
          type: 'delta',
          chunk,
        });
      },
    });

    const clearedMidRun = activeAiRuns.get(chatKey) !== runState;
    if (clearedMidRun) {
      return { ok: true, requestId, messages: loadAiChat(chatKey), assistantMessage: null };
    }

    let loreEntry = null;
    if (documentMode === 'full_document' && !result.aborted && result.text && result.text.trim().length >= 80) {
      const meta = extractLoreDocumentMeta(result.text, {
        fallbackTitle: result.documentMeta?.title || '',
        sourceUrl: result.documentMeta?.url || '',
      });
      const archived = saveLoreEntry(chatKey, {
        ...meta,
        gameName: focusGame?.name || 'Umum',
      });
      if (archived.ok && archived.entry) {
        loreEntry = archived.entry;
        broadcastToWindows('lore-archive-updated', {
          gameId: chatKey,
          entries: archived.entries,
        });
      }
    }

    const assistantMessage = {
      id: `ai-${Date.now()}`,
      role: 'assistant',
      content: result.text || (result.aborted ? '(Dihentikan oleh pengguna)' : ''),
      proposals: result.proposals || [],
      ...(loreEntry ? { loreEntry } : {}),
      hasScreenCapture: false,
      createdAt: new Date().toISOString(),
    };
    const savedMessages = saveAiChat(chatKey, [...nextHistory, assistantMessage]);

    if (activeAiRuns.get(chatKey) === runState) {
      activeAiRuns.delete(chatKey);
    }
    broadcastToWindows('ai-stream-event', {
      requestId,
      chatKey,
      type: 'done',
      message: assistantMessage,
    });
    return { ok: true, requestId, messages: savedMessages, assistantMessage };
  } catch (err) {
    if (activeAiRuns.get(chatKey) === runState) {
      activeAiRuns.delete(chatKey);
    }
    const errMsg = err?.message || 'Gagal menghubungi layanan AI.';
    broadcastToWindows('ai-stream-event', {
      requestId,
      chatKey,
      type: 'error',
      error: errMsg,
    });
    return { ok: false, requestId, error: errMsg };
  } finally {
    if (activeAiRuns.get(chatKey) === runState) {
      activeAiRuns.delete(chatKey);
    }
  }
}

async function handleAiApplyAction(action = {}) {
  const games = loadGames();
  const settings = loadSettings();
  const gameId = String(action.gameId || '').trim();

  if (action.type === 'update_launch_args') {
    const idx = games.findIndex((g) => g.id === gameId);
    if (idx < 0) return { ok: false, error: 'Game tidak ditemukan di library.' };
    const updated = migrateGameEntry({
      ...games[idx],
      launchArgs: String(action.launchArgs || '').trim(),
    });
    games[idx] = updated;
    const savedGames = saveGames(games);
    broadcastToWindows('library-updated', { games: savedGames });
    return {
      ok: true,
      games: savedGames,
      game: updated,
      message: `Launch arguments untuk ${updated.name} diperbarui.`,
    };
  }

  if (action.type === 'update_process_name') {
    const idx = games.findIndex((g) => g.id === gameId);
    if (idx < 0) return { ok: false, error: 'Game tidak ditemukan di library.' };
    const updated = migrateGameEntry({
      ...games[idx],
      processName: String(action.processName || '').trim(),
    });
    games[idx] = updated;
    const savedGames = saveGames(games);
    broadcastToWindows('library-updated', { games: savedGames });
    return {
      ok: true,
      games: savedGames,
      game: updated,
      message: `Target proses pelacakan untuk ${updated.name} diperbarui.`,
    };
  }

  if (action.type === 'update_game_path') {
    const idx = games.findIndex((g) => g.id === gameId);
    if (idx < 0) return { ok: false, error: 'Game tidak ditemukan di library.' };
    const nextPath = action.path ? String(action.path).trim() : games[idx].path;
    const nextInstallDir = action.installDir
      ? String(action.installDir).trim()
      : nextPath
        ? path.dirname(nextPath)
        : games[idx].installDir;
    const updated = migrateGameEntry({
      ...games[idx],
      path: nextPath,
      installDir: nextInstallDir,
      processName: action.processName ? String(action.processName).trim() : games[idx].processName,
    });
    games[idx] = updated;
    const savedGames = saveGames(games);
    broadcastToWindows('library-updated', { games: savedGames });
    return {
      ok: true,
      games: savedGames,
      game: updated,
      message: `Path executable untuk ${updated.name} diperbarui.`,
    };
  }

  if (action.type === 'configure_game') {
    let idx = gameId ? games.findIndex((g) => g.id === gameId) : -1;
    if (idx < 0 && typeof action.gameName === 'string' && action.gameName.trim()) {
      const q = action.gameName.trim().toLowerCase();
      idx = games.findIndex((g) => String(g.name || '').toLowerCase() === q);
    }
    if (idx < 0) return { ok: false, error: 'Game tidak ditemukan di library.' };

    const patchRes = validateAndBuildGameConfigPatch(games[idx], action, (p) => fs.existsSync(p));
    if (!patchRes.ok) {
      return { ok: false, error: patchRes.error };
    }

    let updated = patchRes.updatedGame;
    if (action.refreshMetadata === true) {
      try {
        const enriched = await fetchBestMetadataAndCovers(updated, settings);
        if (enriched) {
          updated = migrateGameEntry({
            ...updated,
            cover: updated.cover || enriched.cover || '',
            hero: updated.hero || enriched.hero || '',
            logo: updated.logo || enriched.logo || '',
            metadata: {
              ...(updated.metadata || {}),
              ...(enriched.metadata || {}),
              screenshots:
                (enriched.metadata?.screenshots && enriched.metadata.screenshots.length > 0
                  ? enriched.metadata.screenshots
                  : updated.metadata?.screenshots) || [],
              trailerUrl: enriched.metadata?.trailerUrl || updated.metadata?.trailerUrl || '',
            },
          });
        }
      } catch {
        // ignore metadata fetch failures during config apply
      }
    }

    games[idx] = updated;
    const savedGames = saveGames(games);
    broadcastToWindows('library-updated', { games: savedGames });
    return {
      ok: true,
      games: savedGames,
      game: updated,
      changedFields: patchRes.changedFields,
      message: `Konfigurasi ${updated.name} diperbarui (${patchRes.changedFields.length || 1} perubahan).`,
    };
  }

  if (action.type === 'add_game') {
    const addRes = validateAndBuildGameConfigPatch(null, action, (p) => fs.existsSync(p));
    if (!addRes.ok) {
      return { ok: false, error: addRes.error };
    }

    let candidate = addRes.updatedGame;
    if (action.refreshMetadata !== false) {
      try {
        const enriched = await fetchBestMetadataAndCovers(candidate, settings);
        if (enriched) {
          candidate = migrateGameEntry({
            ...candidate,
            name: !action.name && enriched.matchedName ? enriched.matchedName : candidate.name,
            cover: candidate.cover || enriched.cover || '',
            hero: candidate.hero || enriched.hero || '',
            logo: candidate.logo || enriched.logo || '',
            metadata: {
              ...(candidate.metadata || {}),
              ...(enriched.metadata || {}),
              screenshots:
                (enriched.metadata?.screenshots && enriched.metadata.screenshots.length > 0
                  ? enriched.metadata.screenshots
                  : candidate.metadata?.screenshots) || [],
              trailerUrl: enriched.metadata?.trailerUrl || candidate.metadata?.trailerUrl || '',
            },
          });
        }
      } catch {
        // ignore metadata fetch failures during add_game
      }
    }

    const { merged, addedCount } = deduplicateAndMerge(games, [candidate]);
    const savedGames = saveGames(merged);
    broadcastToWindows('library-updated', { games: savedGames, addedCount });
    return {
      ok: true,
      games: savedGames,
      addedCount,
      game: candidate,
      message:
        addedCount > 0
          ? `${candidate.name} berhasil ditambahkan dan dikonfigurasi ke library.`
          : `${candidate.name} sudah ada di library (tidak diduplikasi).`,
    };
  }

  if (action.type === 'patch_config') {
    const game = games.find((g) => g.id === gameId);
    if (!game) return { ok: false, error: 'Game tidak ditemukan di library.' };
    return applySafeConfigPatch(game, settings, action);
  }

  if (action.type === 'add_checklist_items') {
    const items = Array.isArray(action.items) ? action.items : [];
    if (items.length === 0) {
      return { ok: false, error: 'Daftar checklist kosong.' };
    }
    const targetGameId = String(gameId || '').trim() || 'global';
    const result = appendChecklistItems(targetGameId, items, { title: action.title || '' });
    if (action.pinHud !== false) {
      const currentSettings = loadSettings();
      const nextPinned = {
        ...(currentSettings.gameBarPinnedWidgets || {}),
        notes: true,
      };
      const savedSettings = saveSettings({ gameBarPinnedWidgets: nextPinned });
      syncPinnedHudWindow(savedSettings);
      pushGameBarState();
    }
    broadcastToWindows('notes-updated', { gameId: targetGameId, notes: result.notes });
    return {
      ok: true,
      notes: result.notes,
      addedCount: result.addedCount,
      message:
        result.addedCount > 0
          ? `${result.addedCount} item ditambahkan ke Checklist HUD.`
          : 'Semua item checklist sudah ada di Notes.',
    };
  }

  if (action.type === 'set_game_map') {
    const safeUrl = isSafeMapUrl(action.url);
    if (!safeUrl) {
      return { ok: false, error: 'URL peta interaktif tidak valid atau harus memakai HTTPS.' };
    }
    const targetGameId = String(gameId || '').trim() || 'global';
    const addRes = addCustomMapUrl(targetGameId, {
      label: action.label || '',
      url: safeUrl,
      select: true,
    });
    if (!addRes.ok) {
      return { ok: false, error: addRes.error || 'Gagal menyimpan URL peta.' };
    }
    const bundle = await handleGetGameMapBundle(targetGameId);
    broadcastToWindows('map-config-updated', bundle);
    return {
      ok: true,
      bundle,
      message: `Peta interaktif "${addRes.entry?.label || safeUrl}" disimpan untuk game ini.`,
    };
  }

  if (action.type === 'save_native_map_pack') {
    const targetGameId = String(gameId || '').trim() || 'global';
    const userDataDir = app.getPath('userData');
    const savedPack = saveCustomNativeMapPack(
      targetGameId,
      {
        label: action.label || 'Peta Native Ekstraksi AI',
        source: 'rea-extracted',
        bounds: action.bounds || null,
        categories: action.categories || [],
        markers: action.markers || [],
      },
      userDataDir
    );
    if (!savedPack.ok) {
      return { ok: false, error: savedPack.error || 'Gagal menyimpan paket peta native.' };
    }
    const cfgPatch = { mode: 'native' };
    if (action.localImagePath && fs.existsSync(action.localImagePath)) {
      cfgPatch.localImagePath = action.localImagePath;
    }
    saveGameMapConfig(targetGameId, cfgPatch, userDataDir);
    const bundle = await handleGetGameMapBundle(targetGameId);
    broadcastToWindows('map-config-updated', bundle);
    syncPinnedHudWindow(loadSettings());
    return {
      ok: true,
      bundle,
      message: `Paket Peta Native "${savedPack.pack.label}" (${savedPack.pack.markers.length} marker) berhasil dirakit.`,
    };
  }

  if (action.type === 'import_native_map_recipe') {
    const targetGameId = String(gameId || '').trim() || 'global';
    const userDataDir = app.getPath('userData');
    const compiled = await compileWebMapRecipe(action);
    if (!compiled.ok) {
      return { ok: false, error: compiled.error || 'Gagal mengompilasi resep peta web.' };
    }
    const savedPack = saveCustomNativeMapPack(targetGameId, compiled.pack, userDataDir);
    if (!savedPack.ok) {
      return { ok: false, error: savedPack.error || 'Gagal menyimpan paket peta native.' };
    }
    const firstLayerId = savedPack.pack.layers?.[0]?.id || '';
    saveGameMapConfig(targetGameId, { mode: 'native', activeLayerId: firstLayerId }, userDataDir);
    const bundle = await handleGetGameMapBundle(targetGameId);
    broadcastToWindows('map-config-updated', bundle);
    syncPinnedHudWindow(loadSettings());
    return {
      ok: true,
      bundle,
      message: `Peta Native "${savedPack.pack.label}" (${savedPack.pack.markers.length} marker) berhasil diimpor dari resep web.`,
    };
  }

  return { ok: false, error: 'Jenis aksi tidak dikenali.' };
}

async function handleGetNativeMapPack(gameId = 'global', opts = {}) {
  const key = String(gameId || 'global').trim() || 'global';
  const games = loadGames();
  const game = key !== 'global' ? games.find((g) => g.id === key) || null : null;
  if (!game) {
    return { ok: true, gameId: key, hasPack: false, pack: null, collectedIds: [], stats: {}, saveLabel: '' };
  }
  const userDataDir = app.getPath('userData');
  const pack = await resolveNativeMapPackForGame(game, userDataDir, {
    forceRefresh: Boolean(opts?.forceRefresh),
  });
  if (!pack) {
    return { ok: true, gameId: key, hasPack: false, pack: null, collectedIds: [], stats: {}, saveLabel: '' };
  }
  const saveRes = readSaveCollectedMarkers(game, pack);
  if (saveRes.saveMtimeMs > 0) {
    lastSaveMtimeByGame.set(key, saveRes.saveMtimeMs);
  }
  return {
    ok: true,
    gameId: key,
    hasPack: true,
    pack,
    collectedIds: saveRes.collectedIds,
    stats: saveRes.stats,
    saveLabel: saveRes.saveLabel,
    saveMtimeMs: saveRes.saveMtimeMs,
  };
}

async function handleGetGameMapBundle(gameId = 'global') {
  const key = String(gameId || 'global').trim() || 'global';
  const games = loadGames();
  const game = key !== 'global' ? games.find((g) => g.id === key) || null : null;
  const presets = game ? resolvePresetMapsForGame(game) : [];
  const tilePreset = game ? resolveTilePresetForGame(game) : null;
  const userDataDir = app.getPath('userData');
  const hasNativePack = Boolean(game && (tilePreset || loadCustomNativeMapPack(key, userDataDir)));
  const config = loadGameMapConfig(key);
  const activeUrl =
    config.selectedUrl ||
    config.customUrls?.[0]?.url ||
    presets?.[0]?.url ||
    '';
  const localImageDataUrl = config.localImagePath
    ? readLocalMapImageDataUrl(config.localImagePath)
    : '';

  let liveStateSummary = '';
  if (game?.liveStateReaderEnabled && evaluateGameSafety(game).allowed) {
    try {
      const stateRes = await readGameProgressState(game, loadSettings(), {
        userDataDir: app.getPath('userData'),
      });
      if (stateRes?.ok && stateRes.summaryLine) {
        liveStateSummary = stateRes.summaryLine;
      }
    } catch {
      liveStateSummary = '';
    }
  }

  if (
    game &&
    config.gpsEnabled &&
    evaluateGameSafety(game).allowed &&
    getActiveSessions().some((s) => s.id === key) &&
    !gpsTracker.getSnapshot(key).enabled
  ) {
    gpsTracker.start(key);
  }

  return {
    ok: true,
    gameId: key,
    gameName: game?.name || 'Umum',
    presets,
    tilePreset,
    hasNativePack,
    config,
    activeUrl,
    localImageDataUrl,
    liveStateSummary,
    gpsSnapshot: gpsTracker.getSnapshot(key),
  };
}

async function handleSaveGameMapConfig({ gameId = 'global', partial = {} } = {}) {
  const key = String(gameId || 'global').trim() || 'global';
  let nextPartial = partial && typeof partial === 'object' ? { ...partial } : {};
  const game = key !== 'global' ? loadGames().find((g) => g.id === key) || null : null;
  if (
    nextPartial.activeWaypoint &&
    game &&
    evaluateGameSafety(game).allowed &&
    getActiveSessions().some((s) => s.id === key) &&
    !gpsTracker.getSnapshot(key).enabled
  ) {
    const started = gpsTracker.start(key);
    if (started?.ok) nextPartial.gpsEnabled = true;
  }
  const nextCfg = saveGameMapConfig(key, nextPartial);
  if (typeof nextPartial?.gpsEnabled === 'boolean') {
    if (nextCfg.gpsEnabled) {
      gpsTracker.start(key);
    } else {
      gpsTracker.stop(key);
    }
  }
  const bundle = await handleGetGameMapBundle(key);
  broadcastToWindows('map-config-updated', bundle);
  syncPinnedHudWindow(loadSettings());
  return bundle;
}

async function handleOpenMainLauncher({ enterBigPicture = false } = {}) {
  await toggleGameBar({ open: false, restoreFocus: false });
  bringWindowToFront({ enterBigPicture: Boolean(enterBigPicture) });
  return true;
}

async function handleForceCloseGame(gameId) {
  const game = loadGames().find((g) => g.id === gameId);
  if (!game) return { ok: false, error: 'Game tidak ditemukan.' };

  previousForegroundHwnd = '';
  if (!overlayGame || overlayGame.id === gameId || getRunningIds().length <= 1) {
    destroyInGameOverlay();
  }

  const rawProcName =
    game.processName ||
    (game.path && game.path.toLowerCase().endsWith('.exe') ? path.basename(game.path) : '');
  const safeProcName = rawProcName && !isProtectedSystemProcess(rawProcName, 99999) ? rawProcName : '';

  const res = await forceStopGameSession(gameId, safeProcName);
  if (getRunningIds().length === 0) {
    destroyInGameOverlay();
  }
  pushGameBarState();
  syncPinnedHudWindow(loadSettings());

  if (!res?.ok) {
    return {
      ok: false,
      error: res?.error || 'Nama proses game tidak diketahui atau dilindungi.',
    };
  }
  return { ok: true, message: `${game.name} ditutup paksa.` };
}

function handleGetQuickSettings() {
  const disp = screen.getPrimaryDisplay();
  return getQuickSettings(
    disp
      ? {
          width: disp.size?.width,
          height: disp.size?.height,
          refreshRateHz: disp.displayFrequency || 60,
          scaleFactor: disp.scaleFactor || 1,
          colorDepth: disp.colorDepth || 24,
        }
      : null
  );
}

async function handleCaptureTakeScreenshot({ gameName } = {}) {
  const wasOpen = await hideGameBarTemporarily(90);
  let res;
  try {
    res = await captureFullScreenshot({ gameName: gameName || 'Desktop', settings: loadSettings() });
    if (wasOpen && gameBarWindow && !gameBarWindow.isDestroyed() && gameBarOpen) {
      gameBarWindow.setFocusable(true);
      await focusBrowserWindowStrongly(gameBarWindow, { keepAlwaysOnTop: true });
      gameBarOpenedAt = Date.now();
    }
  } finally {
    suppressGameBarBlur = false;
  }
  broadcastToWindows('gamebar-toast', {
    ok: Boolean(res?.ok),
    title: res?.ok ? 'Screenshot Tersimpan' : 'Gagal Screenshot',
    message: res?.ok ? res.item?.filename || 'Berhasil disimpan' : res?.error || 'Gagal menyimpan layar.',
  });
  return res;
}

function handleMobileSaveSettings(partial = {}) {
  const filtered = {};
  if (partial && typeof partial === 'object') {
    for (const key of ALLOWED_MOBILE_SETTINGS_KEYS) {
      if (Object.prototype.hasOwnProperty.call(partial, key)) {
        filtered[key] = partial[key];
      }
    }
  }
  const saved = saveSettings(filtered);
  syncPinnedHudWindow(saved);
  pushGameBarState();
  return sanitizeSettingsForMobile(saved);
}

function ensureAppUpdater() {
  if (appUpdater) return appUpdater;
  appUpdater = createDefaultAppUpdater({
    app,
    onStateChange: (state) => {
      broadcastToWindows('updater-state-changed', state);
    },
    beforeInstall: () => {
      isQuitting = true;
    },
  });
  return appUpdater;
}

function ensureMobileBridge() {
  if (mobileBridge) return mobileBridge;
  mobileBridge = createMobileBridge({
    distDir: path.join(__dirname, '../dist'),
    assetsDir: path.join(__dirname, '../assets'),
    devServerUrl: process.env.VITE_DEV_SERVER_URL || '',
    loadSettings,
    getCoversDir,
    getCapturesDir,
    resolveSafeCoverPath,
    resolveSafeCapturePath,
    onStatusChanged: (status) => {
      broadcastToWindows('mobile-status-changed', status);
    },
    rpcHandlers: {
      aiLoadChat: (gameId) => buildAiChatState(gameId),
      aiClearChat: (gameId) => handleAiClearChat(gameId),
      aiSendMessage: (payload) => handleAiSendMessage(payload || {}),
      aiAbort: (requestId) => abortAiRequest(requestId),
      aiRespondPermission: (payload) => handleAiRespondPermission(payload || {}),
      aiCaptureScreen: () => capturePrimaryScreenJpeg(),
      aiApplyAction: (action) => handleAiApplyAction(action || {}),
      gameBarGetState: () => {
        const payload = buildGameBarStatePayload();
        return {
          ...payload,
          settings: sanitizeSettingsForMobile(payload.settings),
        };
      },
      gameBarToggle: (opts) => toggleGameBar(opts || {}),
      gameBarClose: () => toggleGameBar({ open: false }),
      gameBarOpenMainLauncher: (opts) => handleOpenMainLauncher(opts || {}),
      launchGame: (gameId) => handleLaunchGame(gameId),
      gameBarForceCloseGame: (gameId) => handleForceCloseGame(gameId),
      setLiveStateReader: (opts) => handleSetLiveStateReader(opts || {}),
      readGameLiveState: (gameId) => handleReadGameLiveState(gameId),
      analyzeGameState: (gameId, opts) => handleAnalyzeGameState(gameId, opts || {}),
      gameBarGetAudioState: () => getAudioState(),
      gameBarSetMasterAudio: (opts) => setMasterAudio(opts || {}),
      gameBarSetMicAudio: (opts) => setMicAudio(opts || {}),
      gameBarSetAppAudio: (opts) => setAppAudio(opts || {}),
      gameBarSetDefaultAudioDevice: (deviceId) => setDefaultAudioDevice(deviceId),
      gameBarGetMediaState: () => getMediaState(),
      gameBarControlMedia: (action) => controlMedia(action),
      gameBarGetPerformance: () => getLivePerformanceSample(),
      gameBarListProcesses: () => listBackgroundProcesses(),
      gameBarKillProcess: ({ pid, name } = {}) => killUserProcess(pid, name),
      gameBarGetQuickSettings: () => handleGetQuickSettings(),
      gameBarSetBrightness: (level) => setBrightness(level),
      gameBarSetPowerPlan: (guid) => setPowerPlan(guid),
      gameBarSetDoNotDisturb: (enabled) => setDoNotDisturb(enabled),
      gameBarSetWindowsGameMode: (enabled) => setWindowsGameMode(enabled),
      gameBarUpdateHudConfig: (partial) => handleMobileSaveSettings(partial || {}),
      captureTakeScreenshot: (opts) => handleCaptureTakeScreenshot(opts || {}),
      captureList: () => listCaptures(loadSettings()),
      captureDelete: (filename) => deleteCapture(filename, loadSettings()),
      captureRename: ({ filename, newName } = {}) => renameCapture(filename, newName, loadSettings()),
      notesLoad: (gameId) => loadGameNotes(gameId),
      notesSave: ({ gameId, notes } = {}) => {
        const saved = saveGameNotes(gameId, notes);
        syncPinnedHudWindow(loadSettings());
        broadcastToWindows('notes-updated', { gameId: gameId || 'global', notes: saved });
        return saved;
      },
      loreList: (gameId) => loadLoreArchive(gameId),
      loreDelete: ({ gameId, entryId } = {}) => {
        const key = String(gameId || 'global').trim() || 'global';
        const res = deleteLoreEntry(key, entryId);
        broadcastToWindows('lore-archive-updated', { gameId: key, entries: res.entries });
        return res;
      },
      mapGetBundle: (gameId) => handleGetGameMapBundle(gameId),
      mapSaveConfig: (opts) => handleSaveGameMapConfig(opts || {}),
      mapGetNativePack: (gameId, opts) => handleGetNativeMapPack(gameId, opts),
      gpsGetState: (gameId) => gpsTracker.getSnapshot(gameId),
      gpsStart: (gameId) => {
        const res = gpsTracker.start(gameId);
        if (res?.ok && gameId) saveGameMapConfig(gameId, { gpsEnabled: true });
        return res;
      },
      gpsStop: (gameId) => {
        if (gameId) saveGameMapConfig(gameId, { gpsEnabled: false });
        return gpsTracker.stop(gameId);
      },
      gpsClearTrail: (gameId) => gpsTracker.clearTrail(gameId),
      loadGames: () => loadGames(),
      getHardwareProfile: (forceRefresh = false) =>
        getHardwareProfile({ forceRefresh: Boolean(forceRefresh) }),
      saveSettings: (partial) => handleMobileSaveSettings(partial || {}),
    },
    onGpsTelemetry: (payload) => gpsTracker.ingestTelemetry(payload || {}),
  });
  return mobileBridge;
}

function registerIpcHandlers() {
  // Window controls
  ipcMain.handle('window:minimize', () => {
    if (mainWindow) mainWindow.minimize();
  });

  ipcMain.handle('window:toggleMaximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow) mainWindow.close();
  });

  ipcMain.handle('window:setFullscreen', (_event, flag) => {
    if (!mainWindow) return false;
    const next = Boolean(flag);
    mainBigPictureActive = next;
    mainWindow.setFullScreen(next);
    return mainWindow.isFullScreen();
  });

  ipcMain.handle('window:getState', () => ({
    isMaximized: mainWindow ? mainWindow.isMaximized() : false,
    isFullScreen: mainWindow ? mainWindow.isFullScreen() : false,
    runningIds: getRunningIds(),
  }));

  // Library CRUD
  ipcMain.handle('library:load', () => loadGames());

  ipcMain.handle('library:pruneMissing', async () => {
    const games = loadGames();
    const { kept, removed, removedCount } = await pruneMissingGamesOnDisk(games);
    if (removedCount > 0) {
      saveGames(kept);
    }
    return {
      games: kept,
      removedCount,
      removedNames: removed.map((g) => g.name),
    };
  });

  ipcMain.handle('library:saveGame', (_event, updatedGame) => {
    const games = loadGames();
    const migrated = migrateGameEntry(updatedGame);
    const idx = games.findIndex((g) => g.id === migrated.id);
    if (idx >= 0) {
      games[idx] = migrated;
    } else {
      games.unshift(migrated);
    }
    saveGames(games);
    return { games, game: migrated };
  });

  ipcMain.handle('library:deleteGame', (_event, gameId) => {
    const games = loadGames().filter((g) => g.id !== gameId);
    saveGames(games);
    return { games };
  });

  ipcMain.handle('library:scanFolder', async (_event, explicitFolder) => {
    let targetFolder = explicitFolder;
    if (!targetFolder) {
      const settings = loadSettings();
      const result = await dialog.showOpenDialog(mainWindow, {
        defaultPath: settings.defaultScanFolder || undefined,
        properties: ['openDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, games: loadGames(), addedCount: 0, skippedCount: 0 };
      }
      targetFolder = result.filePaths[0];
    }

    const settings = loadSettings();
    emitImportProgress({
      stage: 'scan',
      phase: 'discovering',
      current: 0,
      total: 0,
      label: path.basename(targetFolder) || targetFolder,
      detail: 'Memulai pemindaian folder...',
      foundCount: 0,
    });

    try {
      const scanned = await scanFolderForGames(targetFolder, settings, emitImportProgress);
      const { kept, removedCount } = await pruneMissingGamesOnDisk(loadGames());
      const { merged, addedCount, skippedCount } = deduplicateAndMerge(kept, scanned);
      saveGames(merged);
      return { canceled: false, games: merged, addedCount, skippedCount, removedCount };
    } finally {
      emitImportProgress(null);
    }
  });

  ipcMain.handle('library:addSingleFile', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [
        { name: 'Game & Shortcut', extensions: ['exe', 'lnk', 'url'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, games: loadGames(), addedCount: 0 };
    }

    const settings = loadSettings();
    emitImportProgress({
      stage: 'add',
      phase: 'enriching',
      current: 0,
      total: 1,
      label: path.basename(result.filePaths[0]),
      detail: 'Mengambil ikon & metadata game...',
      foundCount: 1,
    });

    try {
      const resolved = await resolveSingleFile(result.filePaths[0], settings);
      if (!resolved) {
        return { canceled: false, games: loadGames(), addedCount: 0, error: 'File tidak valid atau gagal dibaca.' };
      }

      const { merged, addedCount, skippedCount } = deduplicateAndMerge(loadGames(), [resolved]);
      saveGames(merged);
      return { canceled: false, games: merged, addedCount, skippedCount, addedGame: addedCount > 0 ? resolved : null };
    } finally {
      emitImportProgress(null);
    }
  });

  ipcMain.handle('library:importSteam', async () => {
    const settings = loadSettings();
    try {
      const res = await importSteamGames(settings, emitImportProgress);
      if (res.error && res.games.length === 0) {
        return { games: loadGames(), addedCount: 0, skippedCount: 0, removedCount: 0, error: res.error };
      }
      const { kept, removedCount } = await pruneMissingGamesOnDisk(loadGames());
      const { merged, addedCount, skippedCount } = deduplicateAndMerge(kept, res.games);
      saveGames(merged);
      return { games: merged, addedCount, skippedCount, removedCount };
    } finally {
      emitImportProgress(null);
    }
  });

  ipcMain.handle('library:importEpic', async () => {
    const settings = loadSettings();
    try {
      const res = await importEpicGames(settings, emitImportProgress);
      if (res.error && res.games.length === 0) {
        return { games: loadGames(), addedCount: 0, skippedCount: 0, removedCount: 0, error: res.error };
      }
      const { kept, removedCount } = await pruneMissingGamesOnDisk(loadGames());
      const { merged, addedCount, skippedCount } = deduplicateAndMerge(kept, res.games);
      saveGames(merged);
      return { games: merged, addedCount, skippedCount, removedCount };
    } finally {
      emitImportProgress(null);
    }
  });

  async function runSourceImporter(importerFn) {
    const settings = loadSettings();
    try {
      const res = await importerFn(settings, emitImportProgress);
      if (res.error && res.games.length === 0) {
        return { games: loadGames(), addedCount: 0, skippedCount: 0, removedCount: 0, error: res.error };
      }
      const { kept, removedCount } = await pruneMissingGamesOnDisk(loadGames());
      const { merged, addedCount, skippedCount } = deduplicateAndMerge(kept, res.games);
      saveGames(merged);
      return { games: merged, addedCount, skippedCount, removedCount };
    } finally {
      emitImportProgress(null);
    }
  }

  ipcMain.handle('library:importRiot', () => runSourceImporter(importRiotGames));
  ipcMain.handle('library:importRockstar', () => runSourceImporter(importRockstarGames));
  ipcMain.handle('library:importUbisoft', () => runSourceImporter(importUbisoftGames));
  ipcMain.handle('library:importGog', () => runSourceImporter(importGogGames));
  ipcMain.handle('library:importDecompBuddy', () => runSourceImporter(importDecompBuddyGames));

  ipcMain.handle('library:scanEmulator', async (_event, profile) => {
    const settings = loadSettings();
    try {
      const res = await scanEmulatorRoms(profile, settings, emitImportProgress);
      if (res.error && res.games.length === 0) {
        return { games: loadGames(), addedCount: 0, skippedCount: 0, removedCount: 0, error: res.error };
      }
      const { kept, removedCount } = await pruneMissingGamesOnDisk(loadGames());
      const { merged, addedCount, skippedCount } = deduplicateAndMerge(kept, res.games);
      saveGames(merged);
      return { games: merged, addedCount, skippedCount, removedCount };
    } finally {
      emitImportProgress(null);
    }
  });

  ipcMain.handle('library:exportJson', async () => {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export UNRENDERED LAUNCHER Library',
      defaultPath: 'unrendered-launcher-backup.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    const games = loadGames();
    fs.writeFileSync(result.filePath, JSON.stringify(games, null, 2), 'utf-8');
    return { canceled: false, count: games.length, filePath: result.filePath };
  });

  ipcMain.handle('library:importJson', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import / Merge UNRENDERED LAUNCHER Library',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return { canceled: true, games: loadGames() };
    try {
      const parsed = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf-8'));
      if (!Array.isArray(parsed)) {
        return { canceled: false, error: 'Format file JSON harus berupa array daftar game.', games: loadGames() };
      }
      const { merged, addedCount, skippedCount } = deduplicateAndMerge(loadGames(), parsed);
      saveGames(merged);
      return { canceled: false, games: merged, addedCount, skippedCount };
    } catch (err) {
      return { canceled: false, error: `Gagal membaca file JSON: ${err.message}`, games: loadGames() };
    }
  });

  // Game actions
  ipcMain.handle('game:launch', (_event, gameId) => handleLaunchGame(gameId));

  ipcMain.handle('game:evaluateSafety', (_event, gameId, opts) =>
    evaluateAndCacheGameSafety(gameId, opts || {})
  );

  ipcMain.handle('game:readLiveState', (_event, gameId) => handleReadGameLiveState(gameId));

  ipcMain.handle('game:setLiveStateReader', (_event, opts) => handleSetLiveStateReader(opts || {}));

  ipcMain.handle('game:analyzeStateReader', (_event, gameId, opts) => handleAnalyzeGameState(gameId, opts || {}));

  ipcMain.handle('game:openFolder', async (_event, gameId) => {
    const game = loadGames().find((g) => g.id === gameId);
    if (!game) return { success: false, error: 'Game tidak ditemukan.' };
    const targetDir = game.installDir && fs.existsSync(game.installDir)
      ? game.installDir
      : game.path && fs.existsSync(path.dirname(game.path))
        ? path.dirname(game.path)
        : '';
    if (!targetDir) return { success: false, error: 'Folder instalasi tidak ditemukan.' };
    await shell.openPath(targetDir);
    return { success: true };
  });

  ipcMain.handle('game:refreshMetadata', async (_event, gameId) => {
    const settings = loadSettings();
    const games = loadGames();
    const idx = games.findIndex((g) => g.id === gameId);
    if (idx < 0) return { success: false, error: 'Game tidak ditemukan.' };

    const game = games[idx];
    const enriched = await fetchBestMetadataAndCovers(game, settings);
    if (!enriched) {
      return {
        success: false,
        error: 'Metadata tidak ditemukan otomatis. Coba ubah nama game atau cari manual di Edit & Cover.',
      };
    }

    const exeBase = game.path ? path.basename(game.path, path.extname(game.path)).toLowerCase() : '';
    const isRawName =
      (game.source === 'scan' || game.source === 'manual') &&
      (/-win64-shipping$/i.test(game.name) || game.name.toLowerCase() === exeBase);

    const updated = migrateGameEntry({
      ...game,
      safetyCache: null,
      name: isRawName && enriched.matchedName ? enriched.matchedName : game.name,
      cover: game.cover || enriched.cover || '',
      hero: game.hero || enriched.hero || '',
      logo: game.logo || enriched.logo || '',
      metadata: {
        ...(game.metadata || {}),
        ...(enriched.metadata || {}),
        screenshots:
          (enriched.metadata?.screenshots && enriched.metadata.screenshots.length > 0
            ? enriched.metadata.screenshots
            : game.metadata?.screenshots) || [],
        trailerUrl: enriched.metadata?.trailerUrl || game.metadata?.trailerUrl || '',
      },
    });
    games[idx] = updated;
    saveGames(games);
    return { success: true, game: updated, games };
  });

  ipcMain.handle('game:ensureTrailer', async (_event, gameId) => {
    const games = loadGames();
    const idx = games.findIndex((g) => g.id === gameId);
    if (idx < 0) return { trailerUrl: '' };

    const game = games[idx];
    if (game.metadata?.trailerUrl) {
      return { trailerUrl: game.metadata.trailerUrl, game };
    }

    const res = await ensureGameTrailer(game, loadSettings());
    if (!res || (!res.trailerUrl && !res.logoUrl && (!res.screenshots || res.screenshots.length === 0))) {
      return { trailerUrl: '' };
    }

    const cachedLogo = !game.logo && res.logoUrl ? await cacheCoverFromUrl(res.logoUrl, 'logo') : '';
    const updated = migrateGameEntry({
      ...game,
      logo: game.logo || cachedLogo || '',
      metadata: {
        ...(game.metadata || {}),
        ...(res.metadata || {}),
        screenshots:
          (game.metadata?.screenshots && game.metadata.screenshots.length > 0
            ? game.metadata.screenshots
            : res.screenshots) || [],
        trailerUrl: res.trailerUrl || game.metadata?.trailerUrl || '',
      },
    });
    games[idx] = updated;
    saveGames(games);
    return { trailerUrl: updated.metadata.trailerUrl, game: updated, games };
  });

  ipcMain.handle('library:refreshAllMetadata', async () => {
    const settings = loadSettings();
    const games = loadGames();
    const targets = [];

    for (let i = 0; i < games.length; i += 1) {
      const g = games[i];
      const missingArt = !g.cover || !g.hero || !g.logo;
      const missingMeta =
        (!g.metadata?.description && (g.metadata?.genres || []).length === 0) ||
        !(g.metadata?.screenshots && g.metadata.screenshots.length > 0) ||
        !g.metadata?.trailerUrl;
      const isRawShipping = /-win64-shipping$/i.test(g.name || '');
      if (missingArt || missingMeta || isRawShipping) {
        targets.push(i);
      }
    }

    if (targets.length === 0) {
      return { games, updatedCount: 0, totalChecked: 0 };
    }

    emitImportProgress({
      stage: 'metadata',
      phase: 'enriching',
      current: 0,
      total: targets.length,
      label: games[targets[0]]?.name || 'Mempersiapkan...',
      detail: 'Memperbarui cover, logo, trailer & screenshot...',
      foundCount: targets.length,
    });

    let completed = 0;
    let updatedCount = 0;
    let nextPtr = 0;

    async function worker() {
      while (nextPtr < targets.length) {
        const idx = targets[nextPtr];
        nextPtr += 1;
        const g = games[idx];

        const exeBase = g.path ? path.basename(g.path, path.extname(g.path)).toLowerCase() : '';
        const isRawName =
          (g.source === 'scan' || g.source === 'manual') &&
          (/-win64-shipping$/i.test(g.name) || g.name.toLowerCase() === exeBase);
        const inferred = isRawName && g.path ? inferGameNameFromPath(g.path) : '';

        const enriched = await fetchBestMetadataAndCovers(
          inferred ? { ...g, name: inferred } : g,
          settings
        );

        if (enriched) {
          const nextName =
            isRawName && enriched.matchedName
              ? enriched.matchedName
              : isRawName && inferred
                ? inferred
                : g.name;
          games[idx] = migrateGameEntry({
            ...g,
            safetyCache: null,
            name: nextName,
            cover: g.cover || enriched.cover || '',
            hero: g.hero || enriched.hero || '',
            logo: g.logo || enriched.logo || '',
            metadata: {
              ...(g.metadata || {}),
              ...(enriched.metadata || {}),
              screenshots:
                (enriched.metadata?.screenshots && enriched.metadata.screenshots.length > 0
                  ? enriched.metadata.screenshots
                  : g.metadata?.screenshots) || [],
              trailerUrl: enriched.metadata?.trailerUrl || g.metadata?.trailerUrl || '',
            },
          });
          updatedCount += 1;
        } else if (isRawName && inferred && inferred !== g.name) {
          games[idx] = migrateGameEntry({ ...g, name: inferred });
          updatedCount += 1;
        }

        completed += 1;
        emitImportProgress({
          stage: 'metadata',
          phase: 'enriching',
          current: completed,
          total: targets.length,
          label: games[idx].name,
          detail: 'Memperbarui cover, logo, trailer & screenshot...',
          foundCount: targets.length,
        });
      }
    }

    try {
      await Promise.all(Array.from({ length: Math.min(3, targets.length) }, () => worker()));
      saveGames(games);
      return { games, updatedCount, totalChecked: targets.length };
    } finally {
      emitImportProgress(null);
    }
  });

  // Covers & Metadata Picker
  ipcMain.handle('cover:search', async (_event, params) => {
    const settings = loadSettings();
    return searchCovers({ ...(params || {}), settings });
  });

  ipcMain.handle('metadata:searchCandidates', async (_event, params) => {
    const settings = loadSettings();
    return searchMetadataCandidates({ ...(params || {}), settings });
  });

  ipcMain.handle('metadata:fetchByCandidate', async (_event, params) => {
    const settings = loadSettings();
    return fetchMetadataByCandidate({ ...(params || {}), settings });
  });

  ipcMain.handle('cover:pickLocal', async (_event, target = 'cover') => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] }],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const prefix = target === 'hero' ? 'hero' : target === 'logo' ? 'logo' : 'cover';
    return cacheCoverFromFile(result.filePaths[0], prefix);
  });

  ipcMain.handle('cover:cacheUrl', async (_event, { url, target = 'cover' }) => {
    if (!url) return null;
    const prefix = target === 'hero' ? 'hero' : target === 'logo' ? 'logo' : 'cover';
    return cacheCoverFromUrl(url, prefix);
  });

  // Settings & dialogs
  ipcMain.handle('settings:load', () => loadSettings());
  ipcMain.handle('settings:save', (_event, partial) => {
    const prev = loadSettings();
    const saved = saveSettings(partial);
    if (
      prev.aiEnabled !== saved.aiEnabled ||
      prev.aiProtocol !== saved.aiProtocol ||
      prev.aiAcpCommand !== saved.aiAcpCommand ||
      prev.aiAcpArgs !== saved.aiAcpArgs
    ) {
      shutdownAcpClient();
    }
    if (prev.aiEnabled !== saved.aiEnabled) {
      syncAiGlobalShortcuts(saved);
    }
    if (
      prev.suppressXboxGameBarHome !== saved.suppressXboxGameBarHome ||
      prev.controllerHomeWake !== saved.controllerHomeWake
    ) {
      setXboxGameBarHomeSuppressed(saved.suppressXboxGameBarHome !== false && saved.controllerHomeWake !== false).catch(
        () => {}
      );
    }
    syncBackgroundServices(saved);
    syncPinnedHudWindow(saved);
    pushGameBarState();
    if (!saved.aiEnabled || saved.inGameAiOverlay === false || saved.inGameCapsuleMode === 'hidden') {
      destroyInGameOverlay();
    } else if (prev.inGameCapsuleMode !== saved.inGameCapsuleMode && overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('overlay-state-changed', {
        expanded: overlayExpanded,
        game: overlayGame,
        capture: overlayCapture,
        settings: saved,
      });
    }
    return saved;
  });
  ipcMain.handle('settings:testIgdb', async (_event, creds) => testIgdbConnection(creds || {}));
  ipcMain.handle('app:quit', () => {
    isQuitting = true;
    app.quit();
  });
  ipcMain.handle('system:getTelemetry', () => getSystemTelemetry());
  ipcMain.handle('system:getGameBarHomeStatus', () => getXboxGameBarHomeStatus());
  ipcMain.handle('system:setGameBarHomeSuppressed', async (_event, suppressed) => {
    const flag = Boolean(suppressed);
    saveSettings({ suppressXboxGameBarHome: flag });
    return setXboxGameBarHomeSuppressed(flag);
  });
  ipcMain.handle('system:openWindowsGameBarSettings', async () => {
    await shell.openExternal('ms-settings:gaming-gamebar');
    return { ok: true };
  });

  ipcMain.handle('dialog:pickFolder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:pickExecutable', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [
        { name: 'Executable (.exe)', extensions: ['exe'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  // Catalog & Metadata Preview
  ipcMain.handle('catalog:freeToGame', (_event, forceRefresh = false) =>
    fetchFreeToGameCatalog(Boolean(forceRefresh))
  );

  ipcMain.handle('catalog:searchSteam', (_event, query) => searchSteamStoreCatalog(query));

  ipcMain.handle('catalog:previewMetadata', (_event, title) => previewGameMetadata(title));

  // Custom BYOS JSON Feeds
  ipcMain.handle('sources:list', () => loadCustomSources());

  ipcMain.handle('sources:add', async (_event, feedUrl) => {
    const existing = loadCustomSources();
    const res = await fetchAndValidateCustomSource(feedUrl);
    if (res.error) return { error: res.error, sources: existing };

    const deduped = existing.filter((s) => s.url !== res.source.url);
    const next = [res.source, ...deduped];
    saveCustomSources(next);
    return { sources: next, source: res.source, items: res.items };
  });

  ipcMain.handle('sources:refresh', async (_event, sourceId) => {
    const existing = loadCustomSources();
    const target = existing.find((s) => s.id === sourceId);
    if (!target) return { error: 'Sumber tidak ditemukan.', sources: existing, items: [] };

    const res = await fetchAndValidateCustomSource(target.url, target.id);
    if (res.error) return { error: res.error, sources: existing, items: [] };

    const next = existing.map((s) => (s.id === sourceId ? res.source : s));
    saveCustomSources(next);
    return { sources: next, source: res.source, items: res.items };
  });

  ipcMain.handle('sources:remove', (_event, sourceId) => {
    const next = loadCustomSources().filter((s) => s.id !== sourceId);
    saveCustomSources(next);
    return { sources: next };
  });

  async function addDownloadedFolderToLibrary(downloadRecord) {
    const scanDir = downloadRecord?.destFolder || downloadRecord?.targetDir;
    if (!scanDir || !fs.existsSync(scanDir)) {
      return { addedCount: 0, games: loadGames(), error: 'Folder hasil download tidak ditemukan.' };
    }

    const settings = loadSettings();
    const scanned = await scanFolderForGames(scanDir, settings, emitImportProgress);
    emitImportProgress(null);

    if (scanned.length === 0) {
      return { addedCount: 0, games: loadGames(), error: 'Belum ditemukan file .exe game di folder tersebut.' };
    }

    const [cachedCover, cachedHero] = await Promise.all([
      downloadRecord.cover ? cacheCoverFromUrl(downloadRecord.cover, 'dl') : null,
      downloadRecord.hero ? cacheCoverFromUrl(downloadRecord.hero, 'dl-hero') : null,
    ]);

    const enriched = scanned.map((entry) => ({
      ...entry,
      name: scanned.length === 1 && downloadRecord.title ? downloadRecord.title : entry.name,
      cover: entry.cover || cachedCover || '',
      hero: entry.hero || cachedHero || cachedCover || '',
      metadata:
        entry.metadata && (entry.metadata.description || entry.metadata.genres?.length)
          ? entry.metadata
          : downloadRecord.metadata || entry.metadata,
    }));

    const { merged, addedCount, skippedCount } = deduplicateAndMerge(loadGames(), enriched);
    saveGames(merged);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('library-updated', { games: merged, addedCount });
    }
    return { addedCount, skippedCount, games: merged };
  }

  // Downloads Manager
  ipcMain.handle('downloads:list', () => loadDownloads());

  ipcMain.handle('downloads:start', (_event, params) =>
    startDirectDownload(params, mainWindow, async (completedItem) => {
      if (completedItem.autoAddToLibrary) {
        await addDownloadedFolderToLibrary(completedItem);
      }
    })
  );

  ipcMain.handle('downloads:pause', (_event, id) => pauseDownload(id));

  ipcMain.handle('downloads:resume', async (_event, id) => {
    const item = loadDownloads().find((d) => d.id === id);
    if (!item) return { success: false, error: 'Item download tidak ditemukan.' };
    return startDirectDownload({ ...item, resume: true }, mainWindow, async (completedItem) => {
      if (completedItem.autoAddToLibrary) {
        await addDownloadedFolderToLibrary(completedItem);
      }
    });
  });

  ipcMain.handle('downloads:cancel', (_event, id) => cancelDownload(id));

  ipcMain.handle('downloads:remove', (_event, id) => ({ downloads: removeDownloadRecord(id) }));

  ipcMain.handle('downloads:openFolder', async (_event, id) => {
    const item = loadDownloads().find((d) => d.id === id);
    const folder = item?.destFolder || item?.targetDir;
    if (!folder || !fs.existsSync(folder)) {
      return { success: false, error: 'Folder download tidak ditemukan.' };
    }
    await shell.openPath(folder);
    return { success: true };
  });

  ipcMain.handle('downloads:scanToLibrary', async (_event, id) => {
    const item = loadDownloads().find((d) => d.id === id);
    if (!item) return { addedCount: 0, games: loadGames(), error: 'Item download tidak ditemukan.' };
    return addDownloadedFolderToLibrary(item);
  });

  ipcMain.handle('downloads:openExternal', async (_event, url) => {
    if (!isAllowedLaunchUri(url) && !isAllowedDownloadUri(url)) {
      return { success: false, error: 'URL tidak diizinkan.' };
    }
    await shell.openExternal(url);
    return { success: true };
  });

  // Hardware Profiler, Smart Optimizer & AI Companion
  function mergeAiConfigWithSaved(cfg = {}) {
    const saved = loadSettings();
    return {
      ...saved,
      ...(cfg && typeof cfg === 'object' ? cfg : {}),
      aiApiKey: cfg?.aiApiKey !== undefined ? cfg.aiApiKey : saved.aiApiKey,
    };
  }

  ipcMain.handle('system:getHardwareProfile', (_event, forceRefresh = false) =>
    getHardwareProfile({ forceRefresh: Boolean(forceRefresh) })
  );

  ipcMain.handle('ai:testConnection', (_event, cfg) => testAiConnection(mergeAiConfigWithSaved(cfg)));
  ipcMain.handle('ai:listModels', (_event, cfg) => listAiModels(mergeAiConfigWithSaved(cfg)));
  ipcMain.handle('ai:loadChat', (_event, gameId) => buildAiChatState(gameId));
  ipcMain.handle('ai:clearChat', (_event, gameId) => handleAiClearChat(gameId));
  ipcMain.handle('ai:abort', (_event, requestId) => abortAiRequest(requestId));
  ipcMain.handle('ai:respondPermission', (_event, payload) => handleAiRespondPermission(payload || {}));
  ipcMain.handle('ai:acpLogin', (_event, cfg) => launchAcpLoginTerminal(mergeAiConfigWithSaved(cfg)));
  ipcMain.handle('ai:captureScreen', () => capturePrimaryScreenJpeg());

  ipcMain.handle('ai:sendMessage', (_event, payload) => handleAiSendMessage(payload || {}));

  ipcMain.handle('ai:applyAction', (_event, action) => handleAiApplyAction(action || {}));

  ipcMain.handle('ai:getCachedRecap', (_event, gameId) => {
    const game = loadGames().find((g) => g.id === gameId) || null;
    return {
      ok: true,
      recap: getCachedGameRecap(gameId, app.getPath('userData')),
      daysSincePlayed: computeDaysSincePlayed(game?.lastPlayedAt),
    };
  });

  ipcMain.handle('ai:generateRecap', async (_event, { gameId, force } = {}) => {
    const games = loadGames();
    const game = games.find((g) => g.id === gameId);
    if (!game) return { ok: false, error: 'Game tidak ditemukan di library.' };

    const settings = loadSettings();
    const notes = loadGameNotes(game.id);
    const captureListRes = listCaptures(settings);
    const allCaptures = Array.isArray(captureListRes?.items)
      ? captureListRes.items
      : Array.isArray(captureListRes)
        ? captureListRes
        : [];
    const tokens = game.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3);
    const recentCaptures = allCaptures
      .filter((c) => {
        const lower = String(c.filename || c.name || '').toLowerCase();
        return tokens.some((tok) => lower.includes(tok));
      })
      .slice(0, 5);

    let liveState = null;
    if (game.liveStateReaderEnabled && evaluateGameSafety(game).allowed) {
      try {
        liveState = await readGameProgressState(game, settings, {
          userDataDir: app.getPath('userData'),
        });
      } catch {
        liveState = null;
      }
    }

    return generateGameRecap({
      game,
      settings,
      liveState,
      notes,
      recentCaptures,
      force: Boolean(force),
      userDataDir: app.getPath('userData'),
    });
  });

  ipcMain.handle('game:checkCrashLogs', async (_event, gameId) => {
    const game = loadGames().find((g) => g.id === gameId);
    if (!game) return { ok: false, detected: false, hasLog: false, error: 'Game tidak ditemukan.' };
    const baseReport = detectGameCrashLogs(game, { manual: true });
    const report = await enrichCrashReportWithRuntimes(baseReport, game);
    if (report?.hasLog || report?.missingRuntimes?.length > 0) {
      lastCrashReports.set(game.id, report);
    }
    return report;
  });
  ipcMain.handle('game:getLastCrashReport', (_event, gameId) => ({
    ok: true,
    report: lastCrashReports.get(gameId) || null,
  }));
  ipcMain.handle('game:dismissCrashReport', (_event, gameId) => {
    lastCrashReports.delete(gameId);
    return { ok: true };
  });

  ipcMain.handle('overlay:getState', () => ({
    expanded: overlayExpanded,
    game: resolveLiveOverlayGame(),
    capture: overlayCapture,
  }));

  ipcMain.handle('overlay:setExpanded', async (_event, { expanded, captureScreen } = {}) => {
    const liveGame = resolveLiveOverlayGame();
    if (expanded && captureScreen) {
      if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.hide();
      await new Promise((r) => setTimeout(r, 90));
      const cap = await capturePrimaryScreenJpeg();
      if (cap?.ok) overlayCapture = cap;
    } else if (!expanded) {
      overlayCapture = null;
    }
    positionAndConfigureOverlay(Boolean(expanded));
    return { expanded: overlayExpanded, game: liveGame, capture: overlayCapture };
  });

  ipcMain.handle('overlay:openSettings', () => {
    positionAndConfigureOverlay(false);
    bringWindowToFront({ enterBigPicture: false });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('open-settings-tab', 'ai');
    }
    return true;
  });

  ipcMain.handle('optimizer:scanGame', async (_event, gameId) => {
    const settings = loadSettings();
    const game = loadGames().find((g) => g.id === gameId);
    if (!game) return null;
    const hw = await getHardwareProfile();
    return scanGameOptimizationContextAsync(game, settings, hw);
  });

  ipcMain.handle('optimizer:listBackups', (_event, gameId) => listOptimizerBackups(gameId));
  ipcMain.handle('optimizer:rollback', (_event, backupId) => rollbackOptimizerBackup(backupId));

  // GameContainer Game Bar (Overlay, Audio, Captures, Perf, Quick Settings, Media, Notes)
  ipcMain.handle('gamebar:getState', () => buildGameBarStatePayload());
  ipcMain.handle('gamebar:toggle', (_event, opts) => toggleGameBar(opts || {}));
  ipcMain.handle('gamebar:close', () => toggleGameBar({ open: false }));
  ipcMain.handle('gamebar:setWidth', (_event, width) => setGameBarWidth(width));
  ipcMain.handle('gamebar:setBounds', (_event, opts) => setGameBarBounds(opts || {}));
  ipcMain.handle('gamebar:openMainLauncher', (_event, opts) => handleOpenMainLauncher(opts || {}));
  ipcMain.handle('gamebar:forceCloseGame', (_event, gameId) => handleForceCloseGame(gameId));
  ipcMain.handle('gamebar:quickTranslate', () => triggerQuickScreenTranslate());
  ipcMain.handle('gamebar:quickBookTranslate', () => triggerQuickBookTranslate());

  ipcMain.handle('gamebar:getAudioState', () => getAudioState());
  ipcMain.handle('gamebar:setMasterAudio', (_event, opts) => setMasterAudio(opts || {}));
  ipcMain.handle('gamebar:setMicAudio', (_event, opts) => setMicAudio(opts || {}));
  ipcMain.handle('gamebar:setAppAudio', (_event, opts) => setAppAudio(opts || {}));
  ipcMain.handle('gamebar:setDefaultAudioDevice', (_event, deviceId) => setDefaultAudioDevice(deviceId));

  ipcMain.handle('gamebar:getMediaState', () => getMediaState());
  ipcMain.handle('gamebar:controlMedia', (_event, action) => controlMedia(action));

  ipcMain.handle('gamebar:getPerformance', () => getLivePerformanceSample());
  ipcMain.handle('gamebar:listProcesses', () => listBackgroundProcesses());
  ipcMain.handle('gamebar:killProcess', (_event, { pid, name } = {}) => killUserProcess(pid, name));

  ipcMain.handle('gamebar:getQuickSettings', () => handleGetQuickSettings());
  ipcMain.handle('gamebar:setBrightness', (_event, level) => setBrightness(level));
  ipcMain.handle('gamebar:setPowerPlan', (_event, guid) => setPowerPlan(guid));
  ipcMain.handle('gamebar:setDoNotDisturb', (_event, enabled) => setDoNotDisturb(enabled));
  ipcMain.handle('gamebar:setWindowsGameMode', (_event, enabled) => setWindowsGameMode(enabled));

  ipcMain.handle('gamebar:updateHudConfig', (_event, partial = {}) => {
    const saved = saveSettings(partial);
    syncPinnedHudWindow(saved);
    pushGameBarState();
    return saved;
  });
  ipcMain.handle('hud:setInteractive', (_event, interactive) => {
    hudInteractiveActive = Boolean(interactive);
    if (!pinnedHudWindow || pinnedHudWindow.isDestroyed()) return false;
    pinnedHudWindow.setIgnoreMouseEvents(!hudInteractiveActive, { forward: true });
    return true;
  });
  ipcMain.handle('gamebar:setRecordingStatus', (_event, status = {}) => {
    recordingHudStatus = {
      ...recordingHudStatus,
      ...(status && typeof status === 'object' ? status : {}),
    };
    syncPinnedHudWindow(loadSettings());
    return recordingHudStatus;
  });

  // Captures & Gallery
  ipcMain.handle('capture:takeScreenshot', (_event, opts) => handleCaptureTakeScreenshot(opts || {}));
  ipcMain.handle('capture:getScreenSource', () => getPrimaryScreenCaptureSource());
  ipcMain.handle('capture:startRecordingFile', (_event, opts) =>
    startRecordingFile({ ...(opts || {}), settings: loadSettings() })
  );
  ipcMain.handle('capture:appendRecordingChunk', (_event, opts) => appendRecordingChunk(opts || {}));
  ipcMain.handle('capture:finishRecordingFile', (_event, opts) => finishRecordingFile(opts || {}));
  ipcMain.handle('capture:saveReplayBuffer', (_event, opts) =>
    saveReplayBuffer({ ...(opts || {}), settings: loadSettings() })
  );
  ipcMain.handle('capture:list', () => listCaptures(loadSettings()));
  ipcMain.handle('capture:delete', (_event, filename) => deleteCapture(filename, loadSettings()));
  ipcMain.handle('capture:rename', (_event, { filename, newName } = {}) =>
    renameCapture(filename, newName, loadSettings())
  );
  ipcMain.handle('capture:openFolder', () => openCapturesFolder(loadSettings()));
  ipcMain.handle('capture:reveal', (_event, filename) => revealCapture(filename, loadSettings()));

  // Per-Game Notes & Checklist
  ipcMain.handle('notes:load', (_event, gameId) => loadGameNotes(gameId));
  ipcMain.handle('notes:save', (_event, { gameId, notes } = {}) => {
    const saved = saveGameNotes(gameId, notes);
    syncPinnedHudWindow(loadSettings());
    broadcastToWindows('notes-updated', { gameId: gameId || 'global', notes: saved });
    return saved;
  });

  // Per-Game Lore / Book & Letter Archive
  ipcMain.handle('lore:list', (_event, gameId) => loadLoreArchive(gameId));
  ipcMain.handle('lore:save', (_event, { gameId, entry } = {}) => {
    const key = String(gameId || 'global').trim() || 'global';
    const res = saveLoreEntry(key, entry);
    if (res.ok) {
      broadcastToWindows('lore-archive-updated', { gameId: key, entries: res.entries });
    }
    return res;
  });
  ipcMain.handle('lore:delete', (_event, { gameId, entryId } = {}) => {
    const key = String(gameId || 'global').trim() || 'global';
    const res = deleteLoreEntry(key, entryId);
    broadcastToWindows('lore-archive-updated', { gameId: key, entries: res.entries });
    return res;
  });

  // Per-Game Interactive Map & Live GPS
  ipcMain.handle('map:getBundle', (_event, gameId) => handleGetGameMapBundle(gameId));
  ipcMain.handle('map:saveConfig', (_event, opts) => handleSaveGameMapConfig(opts || {}));
  ipcMain.handle('map:getNativePack', (_event, gameId, opts) => handleGetNativeMapPack(gameId, opts));
  ipcMain.handle('map:importRecipe', async (_event, { gameId, recipe } = {}) => {
    const targetGameId = String(gameId || '').trim() || 'global';
    const userDataDir = app.getPath('userData');
    const compiled = await compileWebMapRecipe(recipe);
    if (!compiled.ok) {
      return { ok: false, error: compiled.error || 'Gagal mengompilasi resep peta web.' };
    }
    const savedPack = saveCustomNativeMapPack(targetGameId, compiled.pack, userDataDir);
    if (!savedPack.ok) {
      return { ok: false, error: savedPack.error || 'Gagal menyimpan paket peta native.' };
    }
    const firstLayerId = savedPack.pack.layers?.[0]?.id || '';
    saveGameMapConfig(targetGameId, { mode: 'native', activeLayerId: firstLayerId }, userDataDir);
    const bundle = await handleGetGameMapBundle(targetGameId);
    broadcastToWindows('map-config-updated', bundle);
    syncPinnedHudWindow(loadSettings());
    return { ok: true, bundle, pack: savedPack.pack };
  });
  ipcMain.handle('gps:getState', (_event, gameId) => gpsTracker.getSnapshot(gameId));
  ipcMain.handle('gps:start', (_event, gameId) => {
    const res = gpsTracker.start(gameId);
    if (res?.ok && gameId) saveGameMapConfig(gameId, { gpsEnabled: true });
    return res;
  });
  ipcMain.handle('gps:stop', (_event, gameId) => {
    if (gameId) saveGameMapConfig(gameId, { gpsEnabled: false });
    return gpsTracker.stop(gameId);
  });
  ipcMain.handle('gps:clearTrail', (_event, gameId) => gpsTracker.clearTrail(gameId));
  ipcMain.handle('gps:ingestTelemetry', (_event, payload) => gpsTracker.ingestTelemetry(payload || {}));
  ipcMain.handle('map:pickLocalImage', async (_event, gameId) => {
    const targetWindow = BrowserWindow.getFocusedWindow() || mainWindow;
    const res = await dialog.showOpenDialog(targetWindow, {
      title: 'Pilih Gambar Peta Game Offline',
      properties: ['openFile'],
      filters: [{ name: 'Gambar Peta', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    });
    if (res.canceled || !res.filePaths?.[0]) {
      return { ok: false, canceled: true };
    }
    return handleSaveGameMapConfig({
      gameId,
      partial: {
        localImagePath: res.filePaths[0],
        mode: 'local',
      },
    });
  });

  // Mobile Companion Bridge (LAN Wi-Fi PWA)
  ipcMain.handle('mobile:getStatus', () => ensureMobileBridge().getStatus());
  ipcMain.handle('mobile:setConfig', async (_event, opts = {}) => {
    const bridge = ensureMobileBridge();
    const current = loadSettings();
    const nextEnabled =
      opts.enabled !== undefined ? Boolean(opts.enabled) : Boolean(current.mobileCompanionEnabled);
    const nextPort =
      opts.port !== undefined ? Number(opts.port) : Number(current.mobileCompanionPort || 47821);
    const nextIp =
      opts.preferredIp !== undefined
        ? String(opts.preferredIp || '').trim()
        : String(current.mobileCompanionInterfaceIp || '').trim();

    let saved = saveSettings({
      mobileCompanionEnabled: nextEnabled,
      mobileCompanionPort: nextPort,
      mobileCompanionInterfaceIp: nextIp,
    });

    if (saved.mobileCompanionEnabled) {
      const startRes = await bridge.start({
        port: saved.mobileCompanionPort,
        preferredIp: saved.mobileCompanionInterfaceIp,
      });
      if (!startRes.ok) {
        saved = saveSettings({ mobileCompanionEnabled: false });
        return { ...startRes, settings: saved };
      }
      return { ...startRes, settings: saved };
    }

    const stoppedStatus = await bridge.stop();
    return { ...stoppedStatus, ok: true, settings: saved };
  });
  ipcMain.handle('mobile:rotatePin', () => ensureMobileBridge().rotatePin());
  ipcMain.handle('mobile:revokeSessions', (_event, sessionId) =>
    ensureMobileBridge().revokeSessions(sessionId)
  );

  // Auto Updater (GitHub Releases with user confirmation)
  ipcMain.handle('updater:getState', () => ensureAppUpdater().getState());
  ipcMain.handle('updater:check', () => ensureAppUpdater().checkForUpdates({ manual: true }));
  ipcMain.handle('updater:download', () => ensureAppUpdater().downloadUpdate());
  ipcMain.handle('updater:install', () => ensureAppUpdater().installUpdate());

  // Decomp & Recomp Hub
  function buildDecompCatalogResponse(res) {
    const romIndex = loadRomIndex();
    const romMatches = matchCatalogWithRomIndex(res.items || [], romIndex);
    const metaCache = loadDecompGameMetadataCache();
    const games = groupCatalogByGame(res.items || [], metaCache, res.gamesMeta || {});
    const gameRomMatches = {};
    for (const g of games) {
      const matchedRepo = (g.repos || []).find((r) => romMatches[r.id]?.playable);
      if (matchedRepo) {
        gameRomMatches[g.gameKey] = romMatches[matchedRepo.id];
      }
    }
    return { ...res, games, romMatches, gameRomMatches };
  }

  ipcMain.handle('decomp:getCatalog', async (_event, opts = {}) => {
    const settings = loadSettings();
    const res = await getDecompCatalog({
      forceRefresh: Boolean(opts?.forceRefresh),
      catalogUrl: settings.decompCatalogUrl || '',
    });
    return buildDecompCatalogResponse(res);
  });

  ipcMain.handle('decomp:refreshCatalog', async () => {
    const settings = loadSettings();
    const res = await getDecompCatalog({
      forceRefresh: true,
      catalogUrl: settings.decompCatalogUrl || '',
    });
    return buildDecompCatalogResponse(res);
  });

  ipcMain.handle('decomp:fetchGameMetadata', async (_event, opts = {}) => {
    const title = String(opts?.title || '').trim();
    const gameKey = String(opts?.gameKey || '').trim().toLowerCase();
    const consoleName = String(opts?.consoleName || '').trim();
    const year = Number.isFinite(Number(opts?.year)) && Number(opts?.year) > 1970 ? Number(opts.year) : null;
    if (!title || !gameKey) return { ok: false, error: 'Judul game tidak valid.' };

    if (!opts?.force) {
      const cache = loadDecompGameMetadataCache();
      const cached = cache[gameKey];
      if (cached) {
        if (!cached.notFound) {
          return { ok: true, fromCache: true, ...cached };
        }
        const age = Date.now() - Date.parse(cached.fetchedAt || '');
        if (Number.isFinite(age) && age < 7 * 24 * 60 * 60 * 1000) {
          return { ok: true, fromCache: true, ...cached };
        }
      }
    }

    try {
      const settings = loadSettings();
      const meta = await fetchBestMetadataAndCovers(
        { name: title, source: 'recomp', consoleName, year },
        settings,
        { forceCover: true, previewCache: true }
      );
      const hasUseful = Boolean(
        meta && (meta.cover || meta.metadata?.description || meta.metadata?.genres?.length)
      );
      if (!hasUseful) {
        const notFoundEntry = {
          gameKey,
          igdbId: '',
          matchedName: '',
          cover: '',
          hero: '',
          logo: '',
          metadata: null,
          notFound: true,
          fetchedAt: new Date().toISOString(),
        };
        saveDecompGameMetadataEntry(gameKey, notFoundEntry);
        return { ok: true, fromCache: false, ...notFoundEntry };
      }
      const entry = {
        gameKey,
        igdbId: meta?.igdbId || '',
        matchedName: meta?.matchedName || title,
        cover: meta?.cover || '',
        hero: meta?.hero || '',
        logo: meta?.logo || '',
        metadata: meta?.metadata || null,
        fetchedAt: new Date().toISOString(),
      };
      saveDecompGameMetadataEntry(gameKey, entry);
      return { ok: true, fromCache: false, ...entry };
    } catch (err) {
      return { ok: false, error: err?.message || 'Gagal mengambil metadata dari API.' };
    }
  });

  ipcMain.handle('decomp:inspectRepo', async (_event, repoUrl) => {
    const ref = parseForgeUrl(repoUrl);
    if (!ref) return { ok: false, error: 'URL repositori tidak valid.' };
    const settings = loadSettings();
    const snapshot = await fetchRepoSnapshot(ref, { token: settings.githubToken || '' });
    return { ok: true, snapshot };
  });

  ipcMain.handle('decomp:analyzeRepo', async (_event, opts = {}) => {
    try {
      const settings = loadSettings();
      const res = await analyzeDecompRepo({
        repoUrl: opts?.repoUrl || '',
        catalogItem: opts?.catalogItem || null,
        useAi: opts?.useAi !== false,
        forceRefresh: Boolean(opts?.forceRefresh),
        settings,
      });
      const romIndex = loadRomIndex();
      const sharedKeys = settings.sharedKeys && typeof settings.sharedKeys === 'object' ? settings.sharedKeys : {};
      const autoMatchedRoms = (res.plan?.requiredFiles || []).map((req) => {
        const romMatch = findBestRomForRequirement(romIndex, req, res.plan?.title, res.plan?.console);
        if (romMatch) return romMatch;
        const sharedId =
          req.shared ||
          (req.kind === 'bios' && Array.isArray(req.acceptedFormats) && req.acceptedFormats.includes('.keys')
            ? req.id === 'title_keys' || /title\.keys/i.test(req.label || '')
              ? 'switch.title-keys'
              : 'switch.prod-keys'
            : '');
        const savedKeyPath = sharedId ? sharedKeys[sharedId] : '';
        if (savedKeyPath && fs.existsSync(savedKeyPath)) {
          return { path: savedKeyPath, fileName: path.basename(savedKeyPath), autoMatchedKey: true, sharedId };
        }
        return null;
      });
      return { ok: true, ...res, autoMatchedRoms };
    } catch (err) {
      return { ok: false, error: err?.message || 'Gagal menganalisis repositori.' };
    }
  });

  ipcMain.handle('decomp:installPort', async (_event, opts = {}) => {
    const settings = loadSettings();
    const jobId = opts?.jobId || crypto.randomUUID();
    const targetBaseDir =
      opts?.targetBaseDir ||
      settings.decompInstallFolder ||
      settings.defaultDownloadFolder ||
      path.join(app.getPath('documents'), 'UNRENDERED Ports');

    activeDecompJobState = null;
    emitDecompJobState({
      jobId,
      title: opts?.plan?.title || 'Port PC',
      gameKey: opts?.gameKey || '',
      repoUrl: opts?.plan?.repoUrl || '',
      mode: opts?.skipPrepare ? 'ai-extract' : 'manual',
      status: 'running',
      phase: 'connecting',
      percent: 0,
      detail: opts?.localPackagePath ? 'Memproses paket lokal...' : 'Menghubungkan ke server rilis...',
      error: '',
      installDir: '',
      installedGameId: '',
      actionResults: {},
    });

    try {
      const hardwareProfile = await getHardwareProfile().catch(() => null);
      const userFiles = Array.isArray(opts?.userFiles) ? opts.userFiles : [];
      const res = await installDecompPort({
        jobId,
        plan: opts?.plan,
        targetBaseDir,
        userFiles,
        cover: opts?.cover || '',
        hero: opts?.hero || '',
        metadata: opts?.metadata || null,
        hardwareProfile,
        localPackagePath: opts?.localPackagePath || '',
        selectedPrepareOptions: Array.isArray(opts?.selectedPrepareOptions) ? opts.selectedPrepareOptions : null,
        selectedSettings:
          opts?.selectedSettings && typeof opts.selectedSettings === 'object' ? opts.selectedSettings : {},
        skipPrepare: Boolean(opts?.skipPrepare),
        forceRedownload: Boolean(opts?.forceRedownload),
        onProgress: (p) => emitDecompJobState({ ...p, jobId, status: 'running' }),
      });

      // Persist default global port install folder and shared console keys
      const settingsPatch = {};
      if ((opts?.saveAsDefaultDir || !settings.decompInstallFolder) && targetBaseDir) {
        settingsPatch.decompInstallFolder = targetBaseDir;
      }
      const nextSharedKeys = { ...(settings.sharedKeys || {}) };
      let keysChanged = false;
      for (const uf of userFiles) {
        if (!uf?.filePath || !fs.existsSync(uf.filePath)) continue;
        const baseLower = path.basename(uf.filePath).toLowerCase();
        const sid =
          uf.shared ||
          (baseLower === 'prod.keys'
            ? 'switch.prod-keys'
            : baseLower === 'title.keys'
              ? 'switch.title-keys'
              : baseLower.endsWith('.keys') && uf.inputId === 'keys'
                ? 'switch.prod-keys'
                : '');
        if (sid && nextSharedKeys[sid] !== uf.filePath) {
          nextSharedKeys[sid] = uf.filePath;
          keysChanged = true;
        }
      }
      if (keysChanged) settingsPatch.sharedKeys = nextSharedKeys;
      if (Object.keys(settingsPatch).length > 0) {
        saveSettings(settingsPatch);
      }

      let enrichedEntry = res.gameEntry;
      const hasOfficialMeta = Boolean(
        opts?.cover?.startsWith('gamecover://') ||
          opts?.metadata?.screenshots?.length ||
          opts?.metadata?.rating != null
      );

      if (hasOfficialMeta) {
        enrichedEntry = migrateGameEntry({
          ...enrichedEntry,
          cover: opts.cover || enrichedEntry.cover || '',
          hero: opts.hero || opts.cover || enrichedEntry.hero || '',
          logo: opts.logo || '',
          metadata: {
            ...(enrichedEntry.metadata || {}),
            ...(opts.metadata || {}),
          },
        });
      } else {
        try {
          const meta = await fetchBestMetadataAndCovers(enrichedEntry, settings, { forceCover: true });
          if (meta) {
            enrichedEntry = migrateGameEntry({
              ...enrichedEntry,
              cover: meta.cover || enrichedEntry.cover || '',
              hero: meta.hero || enrichedEntry.hero || '',
              logo: meta.logo || '',
              metadata: {
                ...(enrichedEntry.metadata || {}),
                ...(meta.metadata || {}),
                description: meta.metadata?.description || enrichedEntry.metadata?.description || '',
                genres: meta.metadata?.genres?.length
                  ? meta.metadata.genres
                  : enrichedEntry.metadata?.genres || [],
                released: meta.metadata?.released || enrichedEntry.metadata?.released || '',
              },
            });
          }
        } catch {}
      }

      if (enrichedEntry.cover?.startsWith('gamecover://preview/')) {
        enrichedEntry.cover = promotePreviewCoverToPermanent(enrichedEntry.cover) || enrichedEntry.cover;
      } else if (enrichedEntry.cover && /^https?:\/\//i.test(enrichedEntry.cover)) {
        const cachedCov = await cacheCoverFromUrl(enrichedEntry.cover, 'recomp').catch(() => '');
        if (cachedCov) enrichedEntry.cover = cachedCov;
      }
      if (enrichedEntry.hero?.startsWith('gamecover://preview/')) {
        enrichedEntry.hero = promotePreviewCoverToPermanent(enrichedEntry.hero) || enrichedEntry.hero;
      } else if (enrichedEntry.hero && /^https?:\/\//i.test(enrichedEntry.hero)) {
        const cachedHero = await cacheCoverFromUrl(enrichedEntry.hero, 'recomp-hero').catch(() => '');
        if (cachedHero) enrichedEntry.hero = cachedHero;
      }
      if (enrichedEntry.logo?.startsWith('gamecover://preview/')) {
        enrichedEntry.logo = promotePreviewCoverToPermanent(enrichedEntry.logo) || enrichedEntry.logo;
      }

      const currentGames = loadGames();
      const existingIdx = currentGames.findIndex(
        (g) => g.source === 'recomp' && g.externalId && g.externalId === enrichedEntry.externalId
      );
      let nextGames;
      let installedGame;
      if (existingIdx >= 0) {
        installedGame = {
          ...currentGames[existingIdx],
          ...enrichedEntry,
          id: currentGames[existingIdx].id,
          playtimeMinutes: currentGames[existingIdx].playtimeMinutes,
        };
        nextGames = currentGames.map((g, i) => (i === existingIdx ? installedGame : g));
      } else {
        const deduped = deduplicateAndMerge(currentGames, [enrichedEntry]);
        nextGames = deduped.merged;
        installedGame =
          nextGames.find((g) => g.externalId === enrichedEntry.externalId) || nextGames[nextGames.length - 1];
      }
      saveGames(nextGames);
      broadcastToWindows('library-updated', { games: nextGames, addedCount: existingIdx >= 0 ? 0 : 1 });
      emitDecompJobState({
        jobId,
        status: opts?.skipPrepare ? 'extracted' : 'done',
        phase: 'done',
        percent: 100,
        detail: opts?.skipPrepare
          ? 'Ekstraksi selesai, lanjutkan analisis AI.'
          : `${enrichedEntry.name} siap dimainkan!`,
        installDir: res.installDir || '',
        installedGameId: installedGame?.id || '',
        error: '',
      });
      return {
        ...res,
        games: nextGames,
        installedGame,
        missingRuntimes: res.missingRuntimes || [],
        installStrategy: res.installStrategy || opts?.plan?.installStrategy || '',
      };
    } catch (err) {
      const errMsg = err?.message || 'Instalasi port gagal.';
      emitDecompJobState({
        jobId,
        status: /dibatalkan/i.test(errMsg) ? 'canceled' : 'error',
        error: errMsg,
        detail: errMsg,
      });
      return { ok: false, error: errMsg };
    }
  });

  ipcMain.handle('decomp:cancelInstall', (_event, jobId) => cancelDecompInstall(jobId));

  ipcMain.handle('decomp:pickLocalPackage', async () => {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Pilih Paket Port Lokal (.zip / .7z / .exe / .msi)',
      properties: ['openFile'],
      filters: [
        { name: 'Paket Port Windows', extensions: ['zip', '7z', 'rar', 'exe', 'msi'] },
        { name: 'Semua File', extensions: ['*'] },
      ],
    });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    return { canceled: false, filePath: picked.filePaths[0] };
  });

  ipcMain.handle('decomp:checkUpdates', async () => {
    const settings = loadSettings();
    const games = loadGames();
    const updates = await checkPortUpdates(games, { token: settings.githubToken || '' });
    return { ok: true, updates };
  });

  ipcMain.handle('decomp:listVersions', (_event, installDir) => {
    if (!installDir) return [];
    return listPortVersions(installDir);
  });

  ipcMain.handle('decomp:rollbackVersion', (_event, opts = {}) => {
    const res = rollbackPortVersion(opts?.installDir, opts?.tag);
    if (res.ok && res.executablePath) {
      const games = loadGames().map((g) =>
        g.installDir === opts?.installDir ? { ...g, path: res.executablePath } : g
      );
      saveGames(games);
      broadcastToWindows('library-updated', { games, addedCount: 0 });
    }
    return res;
  });

  ipcMain.handle('decomp:getManifest', (_event, installDir) => {
    if (!installDir) return null;
    return readPortManifest(installDir);
  });

  ipcMain.handle('decomp:aiPlanSetup', async (_event, opts = {}) => {
    try {
      const installDir = String(opts?.installDir || '').trim();
      if (!installDir || !fs.existsSync(installDir)) {
        return { ok: false, error: 'Folder port belum ditemukan di disk.' };
      }
      const settings = loadSettings();
      const toolsDir = path.join(app.getPath('userData'), 'tools');
      const [hardwareProfile, runtimes] = await Promise.all([
        getHardwareProfile().catch(() => null),
        checkGameRuntimesLive(installDir, opts?.plan?.requiredRuntimes || []).catch(() => ({ missing: [] })),
      ]);
      const ctx = await inspectInstalledPortContextAsync(installDir, {
        plan: opts?.plan || null,
        romIndex: loadRomIndex(),
        hardwareProfile,
        runtimes,
        userFiles: Array.isArray(opts?.userFiles) ? opts.userFiles : [],
        sharedKeys: settings.sharedKeys && typeof settings.sharedKeys === 'object' ? settings.sharedKeys : {},
        toolsDir,
      });
      const planRes = await generateAiPortSetupPlan(ctx, settings);
      return {
        ...planRes,
        diskConfigPaths: ctx.diskConfigPaths,
        matchedRoms: ctx.matchedRoms,
        missingRuntimes: ctx.missingRuntimes,
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'Gagal menyusun rencana AI Setup.' };
    }
  });

  ipcMain.handle('decomp:aiDiagnoseError', async (_event, opts = {}) => {
    try {
      const installDir = String(opts?.installDir || '').trim();
      if (!installDir || !fs.existsSync(installDir)) {
        return { ok: false, error: 'Folder port tidak ditemukan.' };
      }
      const settings = loadSettings();
      const toolsDir = path.join(app.getPath('userData'), 'tools');
      return await diagnosePortSetupFailure(
        installDir,
        {
          errorMessage: opts?.errorMessage || '',
          tailLogs: Array.isArray(opts?.tailLogs) ? opts.tailLogs : [],
          plan: opts?.plan || null,
          userFiles: Array.isArray(opts?.userFiles) ? opts.userFiles : [],
          sharedKeys: settings.sharedKeys && typeof settings.sharedKeys === 'object' ? settings.sharedKeys : {},
          toolsDir,
        },
        settings
      );
    } catch (err) {
      return { ok: false, error: err?.message || 'Gagal mendiagnosa error dengan AI.' };
    }
  });

  ipcMain.handle('decomp:aiExecuteAction', async (_event, opts = {}) => {
    const jobId = opts?.jobId || '';
    const controller = jobId ? new AbortController() : null;
    if (controller) registerActiveJob(jobId, controller);
    try {
      const installDir = String(opts?.installDir || '').trim();
      if (!installDir || !fs.existsSync(installDir)) {
        return { ok: false, error: 'Folder port tidak ditemukan.' };
      }
      const settings = loadSettings();
      const toolsDir = path.join(app.getPath('userData'), 'tools');
      const hardwareProfile = await getHardwareProfile().catch(() => null);
      return await executeAiSetupAction(installDir, opts?.action, {
        userFiles: Array.isArray(opts?.userFiles) ? opts.userFiles : [],
        sharedKeys: settings.sharedKeys && typeof settings.sharedKeys === 'object' ? settings.sharedKeys : {},
        toolsDir,
        hardwareProfile,
        signal: controller?.signal,
        onProgress: (p) => emitDecompJobState({ ...p, ...(jobId ? { jobId, status: 'running' } : {}) }),
      });
    } catch (err) {
      return { ok: false, error: err?.message || 'Eksekusi aksi AI gagal.' };
    } finally {
      if (jobId) unregisterActiveJob(jobId);
    }
  });

  ipcMain.handle('decomp:aiExecuteBatch', async (_event, opts = {}) => {
    const installDir = String(opts?.installDir || '').trim();
    if (!installDir || !fs.existsSync(installDir)) {
      return { ok: false, error: 'Folder port tidak ditemukan.' };
    }
    const jobId = opts?.jobId || `ai-${crypto.randomUUID()}`;
    const controller = new AbortController();
    registerActiveJob(jobId, controller);

    const settings = loadSettings();
    const toolsDir = path.join(app.getPath('userData'), 'tools');
    const userFiles = Array.isArray(opts?.userFiles) ? opts.userFiles : [];

    // Persist newly picked Switch keys so later runs reuse them automatically
    const nextSharedKeys = { ...(settings.sharedKeys || {}) };
    let keysChanged = false;
    for (const uf of userFiles) {
      if (!uf?.filePath || !fs.existsSync(uf.filePath)) continue;
      const baseLower = path.basename(uf.filePath).toLowerCase();
      const sid =
        uf.shared ||
        (baseLower === 'prod.keys'
          ? 'switch.prod-keys'
          : baseLower === 'title.keys'
            ? 'switch.title-keys'
            : baseLower.endsWith('.keys') && uf.inputId === 'keys'
              ? 'switch.prod-keys'
              : '');
      if (sid && nextSharedKeys[sid] !== uf.filePath) {
        nextSharedKeys[sid] = uf.filePath;
        keysChanged = true;
      }
    }
    if (keysChanged) saveSettings({ sharedKeys: nextSharedKeys });

    activeDecompJobState = null;
    emitDecompJobState({
      jobId,
      title: opts?.title || 'Port PC',
      gameKey: opts?.gameKey || '',
      repoUrl: opts?.repoUrl || '',
      installDir,
      installedGameId: opts?.installedGameId || '',
      mode: 'ai',
      status: 'running',
      phase: 'preparing',
      percent: 1,
      detail: 'Memulai setup & optimasi AI...',
      error: '',
      actionResults: {},
    });

    try {
      const hardwareProfile = await getHardwareProfile().catch(() => null);
      const batchRes = await executeAiSetupBatch(installDir, Array.isArray(opts?.actions) ? opts.actions : [], {
        userFiles,
        sharedKeys: nextSharedKeys,
        toolsDir,
        hardwareProfile,
        signal: controller.signal,
        onProgress: (p) => emitDecompJobState({ ...p, jobId, status: 'running' }),
        onActionUpdate: (actId, st) =>
          emitDecompJobState({
            jobId,
            actionResults: { ...(activeDecompJobState?.actionResults || {}), [actId]: st },
          }),
      });

      if (batchRes.updatedLaunchArgs || batchRes.updatedLaunchEnv) {
        const currentGames = loadGames();
        let changed = false;
        const nextGames = currentGames.map((g) => {
          const matchesDir = g.installDir && path.resolve(g.installDir) === path.resolve(installDir);
          const matchesId = opts?.installedGameId && g.id === opts.installedGameId;
          if (!matchesDir && !matchesId) return g;
          changed = true;
          return {
            ...g,
            ...(batchRes.updatedLaunchArgs ? { launchArgs: batchRes.updatedLaunchArgs } : {}),
            ...(batchRes.updatedLaunchEnv ? { launchEnv: batchRes.updatedLaunchEnv } : {}),
          };
        });
        if (changed) {
          saveGames(nextGames);
          broadcastToWindows('library-updated', { games: nextGames, addedCount: 0 });
        }
      }

      emitDecompJobState({
        jobId,
        status: 'done',
        phase: 'done',
        percent: 100,
        detail: `${opts?.title || 'Port'} selesai di-setup & dioptimasi oleh AI!`,
        error: '',
      });
      return {
        ok: true,
        jobId,
        results: batchRes.results,
        updatedLaunchArgs: batchRes.updatedLaunchArgs || '',
        updatedLaunchEnv: batchRes.updatedLaunchEnv || null,
      };
    } catch (err) {
      const errMsg = err?.message || 'Eksekusi aksi AI gagal.';
      emitDecompJobState({
        jobId,
        status: /dibatalkan/i.test(errMsg) ? 'canceled' : 'error',
        error: errMsg,
        detail: errMsg,
      });
      return { ok: false, jobId, error: errMsg, actionResults: activeDecompJobState?.actionResults || {} };
    } finally {
      unregisterActiveJob(jobId);
    }
  });

  ipcMain.handle('decomp:getActiveJob', () => activeDecompJobState);

  ipcMain.handle('decomp:clearActiveJob', () => {
    if (activeDecompJobState && activeDecompJobState.status !== 'running') {
      activeDecompJobState = null;
    }
    return { ok: true };
  });

  // ROM Verifier & Indexer
  ipcMain.handle('rom:getStatus', () => loadRomIndex());

  ipcMain.handle('rom:setFolders', (_event, folders = []) => {
    const saved = saveSettings({ romLibraryFolders: Array.isArray(folders) ? folders : [] });
    return { ok: true, folders: saved.romLibraryFolders };
  });

  ipcMain.handle('rom:scan', async () => {
    if (activeRomScanController) activeRomScanController.abort();
    activeRomScanController = new AbortController();
    const settings = loadSettings();
    try {
      const res = await scanRomFolders(settings.romLibraryFolders || [], {
        onProgress: (p) => broadcastToWindows('rom-scan-progress', p),
        signal: activeRomScanController.signal,
      });
      return { ok: true, ...res };
    } catch (err) {
      return { ok: false, error: err?.message || 'Pemindaian ROM dibatalkan.' };
    } finally {
      activeRomScanController = null;
    }
  });

  ipcMain.handle('rom:cancelScan', () => {
    if (activeRomScanController) {
      activeRomScanController.abort();
      activeRomScanController = null;
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('rom:verifyFile', (_event, opts = {}) =>
    verifyRomAgainstRequirement(opts?.filePath, opts?.requirement || {})
  );

  ipcMain.handle('rom:pickFile', async (_event, opts = {}) => {
    const isFolder = opts?.inputType === 'folder';
    const exts = Array.isArray(opts?.acceptedFormats)
      ? opts.acceptedFormats.map((e) => String(e).replace(/^\./, '')).filter(Boolean)
      : [];
    const filters =
      !isFolder && exts.length > 0
        ? [{ name: 'Game ROM / Disc', extensions: exts }, { name: 'Semua File', extensions: ['*'] }]
        : [{ name: 'Semua File', extensions: ['*'] }];
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: opts?.title || (isFolder ? 'Pilih Folder Game / Aset' : 'Pilih File Game / ROM'),
      properties: [isFolder ? 'openDirectory' : 'openFile'],
      ...(isFolder ? {} : { filters }),
    });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    const filePath = picked.filePaths[0];
    const verification = await verifyRomAgainstRequirement(filePath, opts?.requirement || {});
    return { canceled: false, filePath, verification };
  });

  // Mod & Texture Pack Manager
  ipcMain.handle('mods:list', (_event, opts = {}) => {
    if (!opts?.installDir) return [];
    const manifest = readPortManifest(opts.installDir);
    return listInstalledMods(opts.installDir, opts?.modFolder || manifest?.modFolder || 'mods');
  });

  ipcMain.handle('mods:toggle', (_event, opts = {}) => {
    const manifest = readPortManifest(opts?.installDir || '');
    const mods = toggleMod(
      opts?.installDir,
      opts?.modName,
      Boolean(opts?.enabled),
      opts?.modFolder || manifest?.modFolder || 'mods'
    );
    return { ok: true, mods };
  });

  ipcMain.handle('mods:reorder', (_event, opts = {}) => {
    const manifest = readPortManifest(opts?.installDir || '');
    const mods = reorderMods(
      opts?.installDir,
      opts?.orderedBaseNames || [],
      opts?.modFolder || manifest?.modFolder || 'mods'
    );
    return { ok: true, mods };
  });

  ipcMain.handle('mods:checkConflicts', async (_event, opts = {}) => {
    const manifest = readPortManifest(opts?.installDir || '');
    const conflicts = await detectModConflicts(
      opts?.installDir,
      opts?.modFolder || manifest?.modFolder || 'mods'
    );
    return { ok: true, conflicts };
  });

  ipcMain.handle('mods:browseRemote', async (_event, opts = {}) => {
    try {
      const repoKey = String(opts?.repoKey || '').replace(/^github:/, '').toLowerCase();
      if (opts?.provider === 'thunderstore') {
        const community = opts?.community || KNOWN_THUNDERSTORE_COMMUNITIES[repoKey] || '';
        if (!community) return { ok: true, mods: [], community: '' };
        const res = await browseThunderstoreMods({ community, query: opts?.query || '' });
        return { ok: true, ...res };
      }
      const gameId = opts?.gameId || KNOWN_GAMEBANANA_GAMES[repoKey] || 0;
      const res = await browseGameBananaMods({
        gameId,
        query: opts?.query || opts?.title || '',
        page: opts?.page || 1,
        sort: opts?.sort || 'popular',
      });
      return { ok: true, ...res };
    } catch (err) {
      return { ok: false, mods: [], error: err?.message || 'Gagal memuat daftar mod.' };
    }
  });

  ipcMain.handle('mods:installRemote', async (_event, opts = {}) => {
    try {
      const manifest = readPortManifest(opts?.installDir || '');
      const res = await installRemoteMod({
        installDir: opts?.installDir,
        modFolder: opts?.modFolder || manifest?.modFolder || 'mods',
        downloadUrl: opts?.downloadUrl,
        fileName: opts?.fileName,
        expectedMd5: opts?.expectedMd5 || '',
        onProgress: (p) => broadcastToWindows('mods-install-progress', p),
      });
      return res;
    } catch (err) {
      return { ok: false, error: err?.message || 'Gagal mengunduh mod.' };
    }
  });

  ipcMain.handle('mods:addLocal', async (_event, opts = {}) => {
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Tambah File Mod / Texture Pack',
      properties: ['openFile'],
      filters: [
        { name: 'Mod / Texture Files', extensions: ['zip', '7z', 'rar', 'otr', 'o2r', 'rtz', 'pak', 'mod', 'hts', 'htc'] },
        { name: 'Semua File', extensions: ['*'] },
      ],
    });
    if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
    const manifest = readPortManifest(opts?.installDir || '');
    const mods = addLocalModFile(
      opts?.installDir,
      picked.filePaths[0],
      opts?.modFolder || manifest?.modFolder || 'mods'
    );
    return { canceled: false, ok: true, mods };
  });

  // Windows Runtimes & Port Save Backups
  ipcMain.handle('runtimes:checkGame', (_event, installDir) => checkGameRuntimesLive(installDir));
  ipcMain.handle('runtimes:install', (_event, runtimeIds) => installWindowsRuntimes(runtimeIds));

  ipcMain.handle('saves:listBackups', (_event, installDir) => listSaveBackups(installDir));
  ipcMain.handle('saves:createBackup', async (_event, opts = {}) => {
    try {
      const manifest = readPortManifest(opts?.installDir || '');
      const hints = Array.isArray(opts?.savePaths) && opts.savePaths.length
        ? opts.savePaths
        : manifest?.saveHints || [];
      const expanded = hints.map((h) => expandSaveHint(h, { installDir: opts?.installDir })).filter(Boolean);
      const targets = expanded.length > 0 ? expanded : [path.join(opts?.installDir, 'saves')];
      return await createSaveBackup(opts?.installDir, targets, { reason: opts?.reason || 'manual' });
    } catch (err) {
      return { ok: false, error: err?.message || 'Gagal membuat backup save.' };
    }
  });
  ipcMain.handle('saves:restoreBackup', async (_event, opts = {}) => {
    try {
      return await restoreSaveBackup(opts?.installDir, opts?.fileName, { targetDir: opts?.targetDir });
    } catch (err) {
      return { ok: false, error: err?.message || 'Gagal memulihkan save.' };
    }
  });
}
