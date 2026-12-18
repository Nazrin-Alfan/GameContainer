const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { getSystemTelemetry } = require('./telemetry');

const PROTECTED_PROCESS_NAMES = new Set([
  'system',
  'idle',
  'registry',
  'memory compression',
  'csrss',
  'wininit',
  'services',
  'lsass',
  'smss',
  'winlogon',
  'svchost',
  'dwm',
  'explorer',
  'fontdrvhost',
  'sihost',
  'ctfmon',
  'audiodg',
  'taskmgr',
  'gamecontainer',
  'electron',
]);

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parsePowerCfgList(stdout = '') {
  const plans = [];
  const lines = String(stdout || '').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(
      /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\s+\(([^)]+)\)\s*(\*)?/i
    );
    if (match) {
      plans.push({
        guid: match[1].toLowerCase(),
        name: match[2].trim(),
        active: Boolean(match[3]),
      });
    }
  }
  return plans;
}

function parseNvidiaSmiOutput(stdout = '') {
  const line = String(stdout || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!line) return null;
  const parts = line.split(',').map((p) => p.trim());
  if (parts.length < 4) return null;

  const gpuPercent = Number(parts[0]);
  const vramUsedMb = Number(parts[1]);
  const vramTotalMb = Number(parts[2]);
  const gpuTempC = Number(parts[3]);
  const gpuName = parts[4] || '';

  if (!Number.isFinite(gpuPercent) && !Number.isFinite(vramUsedMb)) return null;

  return {
    gpuPercent: Number.isFinite(gpuPercent) ? Math.max(0, Math.min(100, Math.round(gpuPercent))) : null,
    vramUsedMb: Number.isFinite(vramUsedMb) ? Math.round(vramUsedMb) : null,
    vramTotalMb: Number.isFinite(vramTotalMb) ? Math.round(vramTotalMb) : null,
    gpuTempC: Number.isFinite(gpuTempC) ? Math.round(gpuTempC) : null,
    gpuName,
  };
}

function isProtectedSystemProcess(name = '', pid = 0, ownPid = process.pid) {
  const numPid = Number(pid);
  if (!Number.isFinite(numPid) || numPid <= 4 || numPid === ownPid) {
    return true;
  }
  const clean = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\.exe$/i, '');
  if (!clean) return true;
  return PROTECTED_PROCESS_NAMES.has(clean);
}

function execFilePromise(cmd, args = [], timeout = 4000) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { windowsHide: true, timeout, encoding: 'utf8' },
      (err, stdout, stderr) => {
        resolve({
          ok: !err,
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          error: err ? err.message : '',
        });
      }
    );
  });
}

let helperChild = null;
let helperStdoutBuf = '';
let helperStopping = false;
let helperCacheDir = '';
let nextReqId = 1;
const pendingHelperReqs = new Map();

function setGameBarHelperCacheDir(dir) {
  helperCacheDir = typeof dir === 'string' ? dir.trim() : '';
}

function rejectAllHelperReqs(err) {
  for (const [id, entry] of pendingHelperReqs.entries()) {
    pendingHelperReqs.delete(id);
    if (entry.timer) clearTimeout(entry.timer);
    entry.reject(err);
  }
}

function resolveHelperScriptPath() {
  const rawScriptPath = path.join(__dirname, 'gamebar-helper.ps1');
  const unpackedPath = rawScriptPath.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
  return fs.existsSync(unpackedPath) ? unpackedPath : rawScriptPath;
}

function ensureHelperRunning() {
  if (process.platform !== 'win32') {
    return null;
  }
  if (helperChild && helperChild.exitCode === null && !helperChild.killed) {
    return helperChild;
  }

  const scriptPath = resolveHelperScriptPath();
  if (!fs.existsSync(scriptPath)) {
    return null;
  }

  helperStdoutBuf = '';
  helperStopping = false;
  const psArgs = [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-File',
    scriptPath,
    '-ParentPid',
    String(process.pid),
  ];
  if (helperCacheDir) {
    psArgs.push('-CacheDir', helperCacheDir);
  }
  const child = spawn(
    'powershell.exe',
    psArgs,
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    }
  );
  helperChild = child;

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    helperStdoutBuf += chunk;
    let nlIdx;
    while ((nlIdx = helperStdoutBuf.indexOf('\n')) !== -1) {
      const rawLine = helperStdoutBuf.slice(0, nlIdx).replace(/\r$/, '').trim();
      helperStdoutBuf = helperStdoutBuf.slice(nlIdx + 1);
      if (!rawLine) continue;
      let msg;
      try {
        msg = JSON.parse(rawLine);
      } catch {
        continue;
      }
      const pending = pendingHelperReqs.get(msg.id);
      if (!pending) continue;
      pendingHelperReqs.delete(msg.id);
      if (pending.timer) clearTimeout(pending.timer);
      if (msg.ok) {
        pending.resolve(msg.data);
      } else {
        pending.reject(new Error(msg.error || 'GameBar helper error'));
      }
    }
  });

  child.on('exit', (code) => {
    if (!helperStopping && code !== 0 && code !== null) {
      console.error(`GameBar helper keluar tak terduga (kode ${code}).`);
    }
    if (helperChild === child) helperChild = null;
    rejectAllHelperReqs(new Error('GameBar helper exited'));
  });

  child.on('error', (err) => {
    if (helperChild === child) helperChild = null;
    rejectAllHelperReqs(err);
  });

  return child;
}

function sendHelperCommand(cmd, args = {}, timeoutMs = 8000) {
  if (process.platform !== 'win32') {
    return Promise.reject(new Error('Hanya didukung di Windows.'));
  }
  const child = ensureHelperRunning();
  if (!child || !child.stdin || child.stdin.destroyed) {
    return Promise.reject(new Error('Helper Windows GameBar tidak tersedia.'));
  }

  return new Promise((resolve, reject) => {
    const id = nextReqId;
    nextReqId += 1;

    const timer = setTimeout(() => {
      pendingHelperReqs.delete(id);
      reject(new Error(`Timeout helper command: ${cmd}`));
    }, timeoutMs);

    pendingHelperReqs.set(id, { resolve, reject, timer });
    try {
      child.stdin.write(`${JSON.stringify({ id, cmd, args })}\n`);
    } catch (err) {
      pendingHelperReqs.delete(id);
      clearTimeout(timer);
      reject(err);
    }
  });
}

function stopGameBarHelper() {
  helperStopping = true;
  rejectAllHelperReqs(new Error('GameBar helper dihentikan.'));
  if (helperChild) {
    try {
      helperChild.stdin?.end();
    } catch {}
    try {
      if (helperChild.exitCode === null && !helperChild.killed) {
        helperChild.kill();
      }
    } catch {}
    helperChild = null;
  }
}

function parseNativeWindowHandle(buf) {
  if (!buf || typeof buf.length !== 'number') return '';
  try {
    if (buf.length >= 8 && typeof buf.readBigInt64LE === 'function') {
      const val = buf.readBigInt64LE(0);
      return val === 0n ? '' : val.toString();
    }
    if (buf.length >= 4 && typeof buf.readInt32LE === 'function') {
      const val = buf.readInt32LE(0);
      return val === 0 ? '' : String(val);
    }
  } catch {
    return '';
  }
  return '';
}

function computeGameBarBounds(workArea, desiredWidth = 464, margin = 12, desiredHeight = null) {
  const wa = workArea && typeof workArea === 'object' ? workArea : {};
  const waX = Number.isFinite(Number(wa.x)) ? Number(wa.x) : 0;
  const waY = Number.isFinite(Number(wa.y)) ? Number(wa.y) : 0;
  const waW = Math.max(384, Number(wa.width) || 1280);
  const waH = Math.max(444, Number(wa.height) || 720);
  const m = Math.max(0, Math.round(Number(margin) || 12));
  const width = Math.max(360, Math.min(Math.round(Number(desiredWidth) || 464), Math.max(360, waW - m * 2)));
  const maxH = Math.max(96, waH - m * 2);
  const parsedH = desiredHeight == null ? NaN : Number(desiredHeight);
  const height =
    Number.isFinite(parsedH) && parsedH > 0
      ? Math.max(96, Math.min(Math.round(parsedH), maxH))
      : Math.max(420, maxH);
  return {
    x: waX + Math.round((waW - width) / 2),
    y: waY + m,
    width,
    height,
  };
}

function resolveHomeAction({
  gameBarOpen = false,
  hasRunningGame = false,
  homeOpensGameBarInGame = true,
  isBigPictureFocused = false,
  openBigPictureOnHome = true,
} = {}) {
  if (gameBarOpen) return 'close_gamebar';
  if (hasRunningGame && homeOpensGameBarInGame) return 'open_gamebar';
  if (isBigPictureFocused) return 'exit_big_picture';
  if (openBigPictureOnHome) return 'enter_big_picture';
  return 'focus_desktop';
}

function warmUpGameBarHelper() {
  if (process.platform !== 'win32') return;
  sendHelperCommand('ping', {}, 6000).catch(() => {});
}

async function getForegroundWindow(timeoutMs = 800) {
  try {
    const timeout = Math.max(80, Number(timeoutMs) || 800);
    const data = await sendHelperCommand('window_get_foreground', {}, timeout);
    const hwnd = String(data?.hwnd || '').trim();
    const pid = Number(data?.pid) || 0;
    return {
      ok: Boolean(hwnd && hwnd !== '0'),
      hwnd: hwnd && hwnd !== '0' ? hwnd : '',
      pid,
    };
  } catch {
    return { ok: false, hwnd: '', pid: 0 };
  }
}

async function forceFocusWindow(hwnd) {
  const clean = String(hwnd || '').trim();
  if (!/^-?\d+$/.test(clean) || clean === '0') {
    return { ok: false, focused: false };
  }
  try {
    const data = await sendHelperCommand('window_focus', { hwnd: clean }, 1200);
    return { ok: true, focused: Boolean(data?.focused) };
  } catch {
    return { ok: false, focused: false };
  }
}

// --- Audio & Mic (WASAPI) ---
async function getAudioState() {
  try {
    const data = await sendHelperCommand('audio_state', {}, 10000);
    return { ok: true, ...data };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Gagal membaca audio Windows.',
      output: { defaultId: '', volume: 100, muted: false, devices: [] },
      input: { defaultId: '', volume: 100, muted: false, devices: [] },
      sessions: [],
    };
  }
}

async function setMasterAudio({ volume, muted } = {}) {
  try {
    const data = await sendHelperCommand('audio_set_master', {
      volume: typeof volume === 'number' ? Math.max(0, Math.min(100, Math.round(volume))) : null,
      muted: typeof muted === 'boolean' ? muted : null,
    });
    return { ok: true, ...data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengubah volume utama.' };
  }
}

async function setMicAudio({ volume, muted } = {}) {
  try {
    const data = await sendHelperCommand('audio_set_mic', {
      volume: typeof volume === 'number' ? Math.max(0, Math.min(100, Math.round(volume))) : null,
      muted: typeof muted === 'boolean' ? muted : null,
    });
    return { ok: true, ...data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengubah mikrofon.' };
  }
}

async function setAppAudio({ pid, volume, muted } = {}) {
  try {
    const data = await sendHelperCommand('audio_set_session', {
      pid: Number(pid),
      volume: typeof volume === 'number' ? Math.max(0, Math.min(100, Math.round(volume))) : null,
      muted: typeof muted === 'boolean' ? muted : null,
    });
    return { ok: true, ...data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengubah volume aplikasi.' };
  }
}

async function setDefaultAudioDevice(deviceId) {
  try {
    const data = await sendHelperCommand('audio_set_default_device', { deviceId: String(deviceId || '') });
    return { ok: Boolean(data?.updated), ...data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengganti perangkat audio.' };
  }
}

// --- Media (SMTC + Media Keys) ---
async function getMediaState() {
  try {
    const data = await sendHelperCommand('media_state', {}, 6000);
    return { ok: true, ...data };
  } catch {
    return { ok: false, hasSession: false, supported: false };
  }
}

async function controlMedia(action = 'play_pause') {
  const valid = ['play_pause', 'next', 'prev'].includes(action) ? action : 'play_pause';
  try {
    const data = await sendHelperCommand('media_action', { action: valid }, 6000);
    return { ok: true, ...data };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengirim kontrol media.' };
  }
}

// --- Performance & FPS (Non-Injection) ---
let prevDwmSample = null;
let nvidiaSmiMissing = false;
let nvidiaSmiWorking = false;

async function queryNvidiaSmi() {
  if (nvidiaSmiMissing || process.platform !== 'win32') return null;
  const res = await execFilePromise(
    'nvidia-smi',
    [
      '--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu,name',
      '--format=csv,noheader,nounits',
    ],
    2200
  );
  if (!res.ok) {
    if (/ENOENT|not recognized/i.test(res.error)) nvidiaSmiMissing = true;
    return null;
  }
  return parseNvidiaSmiOutput(res.stdout);
}

async function getLivePerformanceSample() {
  const sys = getSystemTelemetry();
  const [nv, nativePerf] = await Promise.all([
    queryNvidiaSmi(),
    sendHelperCommand('perf_native', { skipGpuCounter: nvidiaSmiWorking }, 6000).catch(() => null),
  ]);
  nvidiaSmiWorking = nv?.gpuPercent != null;

  let fps = null;
  let frameTimeMs = null;
  let refreshHz = nativePerf?.dwm?.refreshHz || null;

  if (nativePerf?.dwm?.ok && nativePerf?.timestampMs) {
    const frames = Number(nativePerf.dwm.cFramesDisplayed || 0);
    const ts = Number(nativePerf.timestampMs);
    if (prevDwmSample && ts > prevDwmSample.ts && frames >= prevDwmSample.frames) {
      const dtSec = (ts - prevDwmSample.ts) / 1000;
      const dFrames = frames - prevDwmSample.frames;
      if (dtSec >= 0.3 && dFrames > 0) {
        const calcFps = Math.round(dFrames / dtSec);
        if (calcFps > 0 && calcFps <= 1000) {
          fps = calcFps;
          frameTimeMs = Number((1000 / calcFps).toFixed(1));
        }
      }
    }
    prevDwmSample = { frames, ts };
  }

  return {
    ...sys,
    gpuPercent: nv?.gpuPercent ?? nativePerf?.gpuPercentFallback ?? null,
    vramUsedGb: nv?.vramUsedMb != null ? Number((nv.vramUsedMb / 1024).toFixed(1)) : null,
    vramTotalGb: nv?.vramTotalMb != null ? Number((nv.vramTotalMb / 1024).toFixed(1)) : null,
    gpuTempC: nv?.gpuTempC ?? null,
    gpuName: nv?.gpuName || '',
    fps,
    frameTimeMs,
    refreshHz,
    power: nativePerf?.power || {
      hasBattery: false,
      batteryPercent: -1,
      acOnline: true,
      charging: false,
      controllerBattery: 'none',
    },
    sampledAt: Date.now(),
  };
}

// --- Background Processes ---
async function listBackgroundProcesses() {
  try {
    const raw = await sendHelperCommand('processes_top', {}, 8000);
    const list = (Array.isArray(raw) ? raw : []).map((p) => ({
      ...p,
      protected: isProtectedSystemProcess(p.name, p.pid),
    }));
    return { ok: true, processes: list };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal memuat daftar proses.', processes: [] };
  }
}

async function killUserProcess(pid, processName = '') {
  const numPid = Number(pid);
  if (isProtectedSystemProcess(processName, numPid)) {
    return { ok: false, error: 'Proses sistem penting Windows dilindungi dan tidak dapat ditutup.' };
  }
  const res = await execFilePromise('taskkill', ['/PID', String(numPid), '/F'], 4000);
  if (!res.ok) {
    try {
      process.kill(numPid);
      return { ok: true, message: `Proses ${processName || numPid} ditutup.` };
    } catch (err) {
      return { ok: false, error: res.stderr || err?.message || 'Gagal menutup proses.' };
    }
  }
  return { ok: true, message: `Proses ${processName || numPid} berhasil ditutup.` };
}

// --- Quick System Settings (Brightness, Power Plan, DND, Game Mode, Display) ---
const NOTIF_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Notifications\\Settings';
const GAMEBAR_REG_KEY = 'HKCU\\Software\\Microsoft\\GameBar';

async function readRegDword(keyPath, valueName, defaultEnabled = true) {
  const res = await execFilePromise('reg.exe', ['query', keyPath, '/v', valueName], 3000);
  if (!res.ok) return defaultEnabled;
  const m = res.stdout.match(new RegExp(`${valueName}\\s+REG_DWORD\\s+0x([0-9a-f]+)`, 'i'));
  if (!m) return defaultEnabled;
  return parseInt(m[1], 16) !== 0;
}

async function writeRegDword(keyPath, valueName, val) {
  return execFilePromise(
    'reg.exe',
    ['add', keyPath, '/v', valueName, '/t', 'REG_DWORD', '/d', val ? '1' : '0', '/f'],
    3000
  );
}

async function getQuickSettings(displayInfo = null) {
  const [brightness, powerRes, toastsEnabled, gameModeEnabled] = await Promise.all([
    sendHelperCommand('brightness_get', {}, 5000).catch(() => ({ supported: false, level: -1 })),
    execFilePromise('powercfg', ['/list'], 3000),
    readRegDword(NOTIF_REG_KEY, 'NOC_GLOBAL_SETTING_TOASTS_ENABLED', true),
    readRegDword(GAMEBAR_REG_KEY, 'AutoGameModeEnabled', true),
  ]);

  return {
    ok: true,
    brightness,
    powerPlans: parsePowerCfgList(powerRes.stdout),
    dndEnabled: !toastsEnabled,
    gameModeEnabled,
    display: displayInfo || null,
  };
}

async function setBrightness(level) {
  try {
    const res = await sendHelperCommand('brightness_set', { level: Number(level) }, 5000);
    return { ok: Boolean(res?.supported), ...res };
  } catch (err) {
    return { ok: false, supported: false, error: err?.message || 'Gagal mengatur kecerahan.' };
  }
}

async function setPowerPlan(guid) {
  const clean = String(guid || '').trim();
  if (!GUID_RE.test(clean)) {
    return { ok: false, error: 'GUID Power Plan tidak valid.' };
  }
  const res = await execFilePromise('powercfg', ['/setactive', clean], 4000);
  if (!res.ok) {
    return { ok: false, error: res.stderr || res.error || 'Gagal mengganti Power Plan.' };
  }
  const listRes = await execFilePromise('powercfg', ['/list'], 3000);
  return { ok: true, powerPlans: parsePowerCfgList(listRes.stdout) };
}

async function setDoNotDisturb(enabled) {
  const flag = Boolean(enabled);
  const res = await writeRegDword(NOTIF_REG_KEY, 'NOC_GLOBAL_SETTING_TOASTS_ENABLED', !flag);
  return { ok: res.ok, dndEnabled: flag, error: res.ok ? '' : res.stderr || res.error };
}

async function setWindowsGameMode(enabled) {
  const flag = Boolean(enabled);
  const res = await writeRegDword(GAMEBAR_REG_KEY, 'AutoGameModeEnabled', flag);
  return { ok: res.ok, gameModeEnabled: flag, error: res.ok ? '' : res.stderr || res.error };
}

async function checkRuntimeAntiCheatSafety(targetPid = 0) {
  try {
    const data = await sendHelperCommand('safety_runtime_check', { pid: Number(targetPid) || 0 }, 3500);
    return {
      ok: true,
      runningAntiCheat: Array.isArray(data?.runningAntiCheat) ? data.runningAntiCheat : [],
      activeExternalConnections: Number(data?.activeExternalConnections) || 0,
    };
  } catch {
    return {
      ok: false,
      runningAntiCheat: [],
      activeExternalConnections: 0,
    };
  }
}

async function decompressOodleSaveFile(dllPath, filePath) {
  if (!dllPath || !filePath) return null;
  try {
    const data = await sendHelperCommand('oodle_decompress_file', { dllPath, filePath }, 6000);
    const b64 = String(data?.base64 || '');
    if (!b64) return null;
    return Buffer.from(b64, 'base64');
  } catch {
    return null;
  }
}

async function getProcessModuleInfo(pid, moduleName = '') {
  const cleanPid = Number(pid);
  if (!Number.isFinite(cleanPid) || cleanPid <= 4) {
    return { ok: false };
  }
  try {
    const data = await sendHelperCommand(
      'memory_module_info',
      { pid: cleanPid, moduleName: String(moduleName || '').trim() },
      2500
    );
    return data && data.ok
      ? {
          ok: true,
          moduleName: String(data.moduleName || ''),
          baseAddress: String(data.baseAddress || ''),
          moduleSize: Number(data.moduleSize) || 0,
        }
      : { ok: false };
  } catch {
    return { ok: false };
  }
}

async function scanProcessModuleAob(
  pid,
  { moduleName = '', pattern = '', maxScanBytes = 0, ripOffset = -1, ripInstrLen = 0 } = {}
) {
  const cleanPid = Number(pid);
  if (!Number.isFinite(cleanPid) || cleanPid <= 4 || !pattern) {
    return { found: false };
  }
  try {
    const data = await sendHelperCommand(
      'memory_aob_scan',
      {
        pid: cleanPid,
        moduleName: String(moduleName || '').trim(),
        pattern: String(pattern || '').trim(),
        maxScanBytes: Number(maxScanBytes) || 0,
        ripOffset: Number.isFinite(Number(ripOffset)) ? Number(ripOffset) : -1,
        ripInstrLen: Number(ripInstrLen) || 0,
      },
      6000
    );
    return data && data.found
      ? {
          found: true,
          moduleName: String(data.moduleName || ''),
          address: String(data.address || ''),
          resolvedAddress: String(data.resolvedAddress || data.address || ''),
          rva: String(data.rva || '0'),
        }
      : { found: false };
  } catch {
    return { found: false };
  }
}

async function readProcessPointerBatch(pid, fields = []) {
  const cleanPid = Number(pid);
  const list = Array.isArray(fields) ? fields.slice(0, 40) : [];
  if (!Number.isFinite(cleanPid) || cleanPid <= 4 || list.length === 0) {
    return { ok: false, values: {} };
  }
  try {
    const normalized = list.map((f) => ({
      name: String(f.name || ''),
      baseAddress: String(f.baseAddress || '0'),
      offsetsCsv: Array.isArray(f.offsets) ? f.offsets.map((o) => String(o)).join(',') : String(f.offsetsCsv || ''),
      type: String(f.type || 'i32'),
      length: Number(f.length) || 64,
    }));
    const data = await sendHelperCommand(
      'memory_read_batch',
      { pid: cleanPid, fields: normalized },
      2500
    );
    return {
      ok: Boolean(data?.ok),
      values: data?.values && typeof data.values === 'object' ? data.values : {},
    };
  } catch {
    return { ok: false, values: {} };
  }
}

async function readBotwSavageWindPose(
  pid,
  {
    playerInfoAddr = '0',
    hintX = null,
    hintY = null,
    hintZ = null,
    cachedActorOff = -1,
    cachedMtxOff = -1,
  } = {}
) {
  const cleanPid = Number(pid);
  if (!Number.isFinite(cleanPid) || cleanPid <= 4 || !playerInfoAddr || String(playerInfoAddr) === '0') {
    return { ok: false };
  }
  // Never queue low-priority GPS reads behind UI/focus/audio/perf helper commands
  if (pendingHelperReqs.size > 0) {
    return { ok: false, skipped: true };
  }
  try {
    const data = await sendHelperCommand(
      'gps_read_botw_sw',
      {
        pid: cleanPid,
        playerInfoAddr: String(playerInfoAddr),
        hintX: Number.isFinite(Number(hintX)) ? Number(hintX) : null,
        hintY: Number.isFinite(Number(hintY)) ? Number(hintY) : null,
        hintZ: Number.isFinite(Number(hintZ)) ? Number(hintZ) : null,
        cachedActorOff: Number.isFinite(Number(cachedActorOff)) ? Number(cachedActorOff) : -1,
        cachedMtxOff: Number.isFinite(Number(cachedMtxOff)) ? Number(cachedMtxOff) : -1,
      },
      1200
    );
    return data && data.ok ? data : { ok: false };
  } catch {
    return { ok: false };
  }
}

module.exports = {
  parsePowerCfgList,
  parseNvidiaSmiOutput,
  isProtectedSystemProcess,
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
  decompressOodleSaveFile,
  getProcessModuleInfo,
  scanProcessModuleAob,
  readProcessPointerBatch,
  readBotwSavageWindPose,
};
