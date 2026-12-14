const channelListeners = new Map();
let eventSource = null;

function subscribeChannel(channel, callback) {
  if (typeof callback !== 'function') return () => {};
  let set = channelListeners.get(channel);
  if (!set) {
    set = new Set();
    channelListeners.set(channel, set);
  }
  set.add(callback);
  return () => {
    const current = channelListeners.get(channel);
    if (!current) return;
    current.delete(callback);
    if (current.size === 0) channelListeners.delete(channel);
  };
}

function emitChannel(channel, payload) {
  const set = channelListeners.get(channel);
  if (!set || set.size === 0) return;
  for (const cb of Array.from(set)) {
    try {
      cb(payload);
    } catch {
      // ignore subscriber errors
    }
  }
}

function notifyUnauthorized() {
  window.dispatchEvent(new CustomEvent('gc-mobile-unauthorized'));
}

async function callRpc(method, args = []) {
  const res = await fetch('/api/mobile/rpc', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method, args }),
  });

  if (res.status === 401) {
    notifyUnauthorized();
    throw new Error('Sesi berakhir. Silakan masukkan PIN pairing kembali.');
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    throw new Error(`Respons server tidak valid (${res.status}).`);
  }

  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || `Gagal menjalankan perintah (${res.status}).`);
  }

  return data.result;
}

export async function checkMobileSession() {
  const res = await fetch('/api/mobile/session', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) {
    return { authenticated: false, session: null, hostName: '' };
  }
  return res.json();
}

export async function pairMobileDevice(pin, deviceName = '') {
  const res = await fetch('/api/mobile/pair', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pin: String(pin || '').trim(),
      deviceName: String(deviceName || '').trim(),
    }),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || !data?.ok) {
    return {
      ok: false,
      status: res.status,
      error: data?.error || 'Gagal pairing dengan PC.',
    };
  }
  return data;
}

export async function logoutMobileSession() {
  disconnectMobileEventStream();
  try {
    await fetch('/api/mobile/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {
    // ignore network errors during logout
  }
}

export function disconnectMobileEventStream() {
  if (eventSource) {
    try {
      eventSource.close();
    } catch {}
    eventSource = null;
  }
}

export function connectMobileEventStream(onConnectionState) {
  disconnectMobileEventStream();
  if (typeof window.EventSource !== 'function') {
    onConnectionState?.('disconnected');
    return () => {};
  }

  onConnectionState?.('connecting');
  const es = new window.EventSource('/api/mobile/events', { withCredentials: true });
  eventSource = es;

  const markConnected = () => {
    if (eventSource === es) onConnectionState?.('connected');
  };

  es.addEventListener('open', markConnected);
  es.addEventListener('ready', markConnected);
  es.addEventListener('message', (evt) => {
    markConnected();
    try {
      const parsed = JSON.parse(evt.data);
      if (parsed && parsed.channel) {
        emitChannel(parsed.channel, parsed.payload);
      }
    } catch {
      // ignore malformed SSE frame
    }
  });
  es.addEventListener('error', () => {
    if (eventSource !== es) return;
    onConnectionState?.('reconnecting');
    checkMobileSession()
      .then((st) => {
        if (!st?.authenticated && eventSource === es) {
          disconnectMobileEventStream();
          onConnectionState?.('disconnected');
          notifyUnauthorized();
        }
      })
      .catch(() => {});
  });

  return () => {
    if (eventSource === es) {
      disconnectMobileEventStream();
      onConnectionState?.('disconnected');
    }
  };
}

export function registerMobileServiceWorker() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
}

export function installMobileApiShim() {
  if (window.api) return window.api;

  const shim = {
    aiLoadChat: (gameId) => callRpc('aiLoadChat', [gameId]),
    aiClearChat: (gameId) => callRpc('aiClearChat', [gameId]),
    aiSendMessage: (payload) => callRpc('aiSendMessage', [payload]),
    aiAbort: (requestId) => callRpc('aiAbort', [requestId]),
    aiRespondPermission: (payload) => callRpc('aiRespondPermission', [payload]),
    aiCaptureScreen: () => callRpc('aiCaptureScreen'),
    aiApplyAction: (action) => callRpc('aiApplyAction', [action]),

    gameBarGetState: () => callRpc('gameBarGetState'),
    gameBarToggle: (opts) => callRpc('gameBarToggle', [opts]),
    gameBarClose: () => callRpc('gameBarClose'),
    gameBarOpenMainLauncher: (opts) => callRpc('gameBarOpenMainLauncher', [opts]),
    launchGame: (gameId) => callRpc('launchGame', [gameId]),
    gameBarForceCloseGame: (gameId) => callRpc('gameBarForceCloseGame', [gameId]),
    setLiveStateReader: (opts) => callRpc('setLiveStateReader', [opts]),
    readGameLiveState: (gameId) => callRpc('readGameLiveState', [gameId]),
    analyzeGameState: (gameId, opts) => callRpc('analyzeGameState', [gameId, opts]),

    gameBarGetAudioState: () => callRpc('gameBarGetAudioState'),
    gameBarSetMasterAudio: (opts) => callRpc('gameBarSetMasterAudio', [opts]),
    gameBarSetMicAudio: (opts) => callRpc('gameBarSetMicAudio', [opts]),
    gameBarSetAppAudio: (opts) => callRpc('gameBarSetAppAudio', [opts]),
    gameBarSetDefaultAudioDevice: (deviceId) => callRpc('gameBarSetDefaultAudioDevice', [deviceId]),

    gameBarGetMediaState: () => callRpc('gameBarGetMediaState'),
    gameBarControlMedia: (action) => callRpc('gameBarControlMedia', [action]),

    gameBarGetPerformance: () => callRpc('gameBarGetPerformance'),
    gameBarListProcesses: () => callRpc('gameBarListProcesses'),
    gameBarKillProcess: (opts) => callRpc('gameBarKillProcess', [opts]),

    gameBarGetQuickSettings: () => callRpc('gameBarGetQuickSettings'),
    gameBarSetBrightness: (level) => callRpc('gameBarSetBrightness', [level]),
    gameBarSetPowerPlan: (guid) => callRpc('gameBarSetPowerPlan', [guid]),
    gameBarSetDoNotDisturb: (enabled) => callRpc('gameBarSetDoNotDisturb', [enabled]),
    gameBarSetWindowsGameMode: (enabled) => callRpc('gameBarSetWindowsGameMode', [enabled]),
    gameBarUpdateHudConfig: (partial) => callRpc('gameBarUpdateHudConfig', [partial]),

    captureTakeScreenshot: (opts) => callRpc('captureTakeScreenshot', [opts]),
    captureList: () => callRpc('captureList'),
    captureDelete: (filename) => callRpc('captureDelete', [filename]),
    captureRename: (opts) => callRpc('captureRename', [opts]),

    notesLoad: (gameId) => callRpc('notesLoad', [gameId]),
    notesSave: (opts) => callRpc('notesSave', [opts]),
    loreList: (gameId) => callRpc('loreList', [gameId]),
    loreDelete: (opts) => callRpc('loreDelete', [opts]),
    mapGetBundle: (gameId) => callRpc('mapGetBundle', [gameId]),
    mapSaveConfig: (opts) => callRpc('mapSaveConfig', [opts]),
    mapGetNativePack: (gameId, opts) => callRpc('mapGetNativePack', [gameId, opts]),
    gpsGetState: (gameId) => callRpc('gpsGetState', [gameId]),
    gpsStart: (gameId) => callRpc('gpsStart', [gameId]),
    gpsStop: (gameId) => callRpc('gpsStop', [gameId]),
    gpsClearTrail: (gameId) => callRpc('gpsClearTrail', [gameId]),

    loadGames: () => callRpc('loadGames'),
    getHardwareProfile: (forceRefresh) => callRpc('getHardwareProfile', [forceRefresh]),
    saveSettings: (partial) => callRpc('saveSettings', [partial]),

    onAiStreamEvent: (cb) => subscribeChannel('ai-stream-event', cb),
    onGameBarStateChanged: (cb) => subscribeChannel('gamebar-state-changed', cb),
    onGameBarToast: (cb) => subscribeChannel('gamebar-toast', cb),
    onLibraryUpdated: (cb) => subscribeChannel('library-updated', cb),
    onStateAnalysisProgress: (cb) => subscribeChannel('state-analysis-progress', cb),
    onGameStatusChanged: (cb) => subscribeChannel('game-status-changed', cb),
    onNotesUpdated: (cb) => subscribeChannel('notes-updated', cb),
    onLoreArchiveUpdated: (cb) => subscribeChannel('lore-archive-updated', cb),
    onMapConfigUpdated: (cb) => subscribeChannel('map-config-updated', cb),
    onMapCollectiblesUpdated: (cb) => subscribeChannel('map-collectibles-updated', cb),
    onGpsPositionUpdated: (cb) => subscribeChannel('gps-position-updated', cb),

    pickFolder: async () => null,
    pickExecutable: async () => null,
    overlayOpenSettings: async () => false,
  };

  window.api = shim;
  return shim;
}
