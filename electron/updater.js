function normalizeReleaseNotes(raw) {
  let text = '';
  if (typeof raw === 'string') {
    text = raw;
  } else if (Array.isArray(raw)) {
    text = raw
      .map((item) => {
        if (!item) return '';
        if (typeof item === 'string') return item;
        const ver = item.version ? `v${String(item.version).replace(/^v/i, '')}: ` : '';
        const note = typeof item.note === 'string' ? item.note : '';
        return note ? `${ver}${note}` : '';
      })
      .filter(Boolean)
      .join('\n\n');
  }
  if (!text) return '';
  return text
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
    .slice(0, 1200);
}

function formatUpdaterError(err) {
  const msg = String(err?.message || err || '').trim();
  const lower = msg.toLowerCase();
  if (!msg) return 'Gagal memeriksa pembaruan.';
  if (lower.includes('404') || lower.includes('no published versions') || lower.includes('cannot find latest.yml')) {
    return 'Belum ada rilis resmi di GitHub Releases.';
  }
  if (
    lower.includes('enotfound') ||
    lower.includes('err_internet_disconnected') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('eai_again')
  ) {
    return 'Tidak dapat terhubung ke GitHub. Periksa koneksi internet Anda.';
  }
  if (lower.includes('403') || lower.includes('rate limit')) {
    return 'Batas permintaan GitHub tercapai. Coba lagi beberapa saat lagi.';
  }
  return msg.slice(0, 220);
}

function createAppUpdater({
  autoUpdater = null,
  currentVersion = '0.0.0',
  isPackaged = false,
  onStateChange = null,
  beforeInstall = null,
} = {}) {
  let state = {
    status: 'idle',
    currentVersion: String(currentVersion || '0.0.0'),
    latestVersion: '',
    releaseName: '',
    releaseNotes: '',
    releaseDate: '',
    progressPercent: 0,
    bytesPerSecond: 0,
    transferredBytes: 0,
    totalBytes: 0,
    checkedAt: '',
    error: '',
    isPackaged: Boolean(isPackaged),
  };
  let lastCheckWasManual = false;

  const setState = (patch) => {
    state = { ...state, ...patch };
    if (typeof onStateChange === 'function') {
      try {
        onStateChange({ ...state });
      } catch {
        // Non-fatal UI listener error
      }
    }
    return { ...state };
  };

  const getState = () => ({ ...state });

  if (autoUpdater) {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.allowPrerelease = false;

    autoUpdater.on('checking-for-update', () => {
      setState({ status: 'checking', error: '' });
    });

    autoUpdater.on('update-available', (info) => {
      setState({
        status: 'available',
        latestVersion: String(info?.version || ''),
        releaseName: String(info?.releaseName || ''),
        releaseNotes: normalizeReleaseNotes(info?.releaseNotes),
        releaseDate: String(info?.releaseDate || ''),
        progressPercent: 0,
        bytesPerSecond: 0,
        transferredBytes: 0,
        totalBytes: 0,
        checkedAt: new Date().toISOString(),
        error: '',
      });
    });

    autoUpdater.on('update-not-available', (info) => {
      setState({
        status: 'not-available',
        latestVersion: String(info?.version || state.currentVersion),
        releaseNotes: '',
        progressPercent: 0,
        checkedAt: new Date().toISOString(),
        error: '',
      });
    });

    autoUpdater.on('download-progress', (p) => {
      setState({
        status: 'downloading',
        progressPercent: Math.max(0, Math.min(100, Math.round(Number(p?.percent) || 0))),
        bytesPerSecond: Math.max(0, Number(p?.bytesPerSecond) || 0),
        transferredBytes: Math.max(0, Number(p?.transferred) || 0),
        totalBytes: Math.max(0, Number(p?.total) || 0),
        error: '',
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      setState({
        status: 'downloaded',
        latestVersion: String(info?.version || state.latestVersion),
        progressPercent: 100,
        bytesPerSecond: 0,
        error: '',
      });
    });

    autoUpdater.on('error', (err) => {
      if (!lastCheckWasManual && state.status !== 'downloading') {
        setState({
          status: 'idle',
          error: '',
          checkedAt: new Date().toISOString(),
        });
        return;
      }
      setState({
        status: 'error',
        error: formatUpdaterError(err),
        checkedAt: new Date().toISOString(),
      });
    });
  }

  async function checkForUpdates({ manual = false } = {}) {
    if (!isPackaged || !autoUpdater) {
      if (manual) {
        setState({
          status: 'unsupported',
          error: 'Auto-update hanya aktif pada versi terinstal (EXE), bukan mode development.',
          checkedAt: new Date().toISOString(),
        });
        return { ok: false, state: getState() };
      }
      return { ok: false, skipped: true, state: getState() };
    }

    if (state.status === 'checking' || state.status === 'downloading') {
      return { ok: true, busy: true, state: getState() };
    }

    lastCheckWasManual = Boolean(manual);
    setState({ status: 'checking', error: '' });
    try {
      await autoUpdater.checkForUpdates();
      return { ok: true, state: getState() };
    } catch (err) {
      if (!lastCheckWasManual) {
        setState({ status: 'idle', error: '', checkedAt: new Date().toISOString() });
        return { ok: false, skipped: true, state: getState() };
      }
      const next = setState({
        status: 'error',
        error: formatUpdaterError(err),
        checkedAt: new Date().toISOString(),
      });
      return { ok: false, state: next };
    }
  }

  async function downloadUpdate() {
    if (!isPackaged || !autoUpdater) {
      return { ok: false, error: 'Auto-update hanya tersedia di versi terinstal.', state: getState() };
    }
    if (state.status !== 'available' && !(state.status === 'error' && state.latestVersion)) {
      return { ok: false, error: 'Belum ada pembaruan yang siap diunduh.', state: getState() };
    }

    lastCheckWasManual = true;
    setState({
      status: 'downloading',
      progressPercent: 0,
      bytesPerSecond: 0,
      transferredBytes: 0,
      totalBytes: 0,
      error: '',
    });
    try {
      await autoUpdater.downloadUpdate();
      return { ok: true, state: getState() };
    } catch (err) {
      const next = setState({
        status: 'error',
        error: formatUpdaterError(err),
      });
      return { ok: false, error: next.error, state: next };
    }
  }

  function installUpdate() {
    if (!isPackaged || !autoUpdater || state.status !== 'downloaded') {
      return { ok: false, error: 'Paket pembaruan belum selesai diunduh.', state: getState() };
    }
    if (typeof beforeInstall === 'function') {
      beforeInstall();
    }
    autoUpdater.quitAndInstall(false, true);
    return { ok: true, state: getState() };
  }

  return {
    getState,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
  };
}

function createDefaultAppUpdater({ app, onStateChange, beforeInstall } = {}) {
  let rawUpdater = null;
  try {
    ({ autoUpdater: rawUpdater } = require('electron-updater'));
    if (rawUpdater) {
      rawUpdater.logger = null;
    }
  } catch {
    rawUpdater = null;
  }
  return createAppUpdater({
    autoUpdater: rawUpdater,
    currentVersion: app?.getVersion?.() || '0.0.0',
    isPackaged: Boolean(app?.isPackaged),
    onStateChange,
    beforeInstall,
  });
}

module.exports = {
  normalizeReleaseNotes,
  formatUpdaterError,
  createAppUpdater,
  createDefaultAppUpdater,
};
