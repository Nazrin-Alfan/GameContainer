const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

const GAME_BAR_REG_KEY = 'HKCU\\Software\\Microsoft\\GameBar';
const GAME_BAR_NEXUS_VALUE = 'UseNexusForGameBarEnabled';

function parseGameBarRegistryOutput(stdout = '') {
  const match = String(stdout || '').match(/UseNexusForGameBarEnabled\s+REG_DWORD\s+0x([0-9a-f]+)/i);
  if (!match) {
    return { found: false, enabled: true };
  }
  const value = parseInt(match[1], 16);
  return { found: true, enabled: value !== 0 };
}

function getXboxGameBarHomeStatus() {
  if (process.platform !== 'win32') {
    return Promise.resolve({
      ok: true,
      supported: false,
      suppressed: false,
      gameBarControllerEnabled: false,
    });
  }

  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      ['query', GAME_BAR_REG_KEY, '/v', GAME_BAR_NEXUS_VALUE],
      { windowsHide: true, timeout: 4000, encoding: 'utf8' },
      (err, stdout) => {
        const parsed = parseGameBarRegistryOutput(err ? '' : stdout);
        resolve({
          ok: true,
          supported: true,
          suppressed: !parsed.enabled,
          gameBarControllerEnabled: parsed.enabled,
        });
      }
    );
  });
}

function setXboxGameBarHomeSuppressed(suppressed) {
  if (process.platform !== 'win32') {
    return Promise.resolve({ ok: false, error: 'Hanya didukung di Windows.' });
  }
  const flag = Boolean(suppressed);

  return new Promise((resolve) => {
    execFile(
      'reg.exe',
      [
        'add',
        GAME_BAR_REG_KEY,
        '/v',
        GAME_BAR_NEXUS_VALUE,
        '/t',
        'REG_DWORD',
        '/d',
        flag ? '0' : '1',
        '/f',
      ],
      { windowsHide: true, timeout: 4000, encoding: 'utf8' },
      (err, _stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            error: String(stderr || err.message || 'Gagal memperbarui pengaturan Game Bar Windows.').trim(),
          });
          return;
        }
        resolve({
          ok: true,
          supported: true,
          suppressed: flag,
          gameBarControllerEnabled: !flag,
          message: flag
            ? 'Tombol Home controller kini diprioritaskan untuk GameContainer (Xbox Game Bar dinonaktifkan di tombol Home). Jika Game Bar masih muncul, sign-out atau restart Windows sekali.'
            : 'Tombol Home controller dikembalikan ke default Windows (Xbox Game Bar aktif).',
        });
      }
    );
  });
}

let watcherChild = null;
let restartTimer = null;
let activeCallback = null;
let activeCacheDir = '';
let stopped = true;
let crashCount = 0;

function spawnWatcherProcess() {
  if (stopped || watcherChild) return;

  const rawScriptPath = path.join(__dirname, 'gamepad-home-watcher.ps1');
  const unpackedPath = rawScriptPath.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
  const scriptPath = fs.existsSync(unpackedPath) ? unpackedPath : rawScriptPath;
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
  if (activeCacheDir) {
    psArgs.push('-CacheDir', activeCacheDir);
  }
  let child;
  try {
    child = spawn(
      'powershell.exe',
      psArgs,
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );
  } catch (err) {
    console.error('Gagal memulai controller Home watcher:', err.message);
    return;
  }

  watcherChild = child;
  let buffer = '';

  if (child.stdout) {
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        if (line.trim() === 'HOME_PRESSED' && typeof activeCallback === 'function') {
          activeCallback();
        }
      }
    });
  }

  child.on('exit', (code) => {
    if (watcherChild === child) {
      watcherChild = null;
    }
    if (stopped || restartTimer) return;
    if (code !== 0 && code !== null) {
      crashCount += 1;
      if (crashCount >= 3) {
        console.error(`Controller Home watcher berhenti (${crashCount}x crash, kode ${code}); auto-restart dimatikan.`);
        return;
      }
    }
    restartTimer = setTimeout(() => {
      restartTimer = null;
      spawnWatcherProcess();
    }, 3000);
  });

  child.on('error', () => {
    if (watcherChild === child) {
      watcherChild = null;
    }
  });
}

function startGamepadHomeWatcher(onHomePressed, { cacheDir = '' } = {}) {
  activeCallback = onHomePressed;
  if (typeof cacheDir === 'string' && cacheDir.trim()) {
    activeCacheDir = cacheDir.trim();
  }
  if (!stopped && watcherChild) return;
  stopped = false;
  crashCount = 0;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  spawnWatcherProcess();
}

function stopGamepadHomeWatcher() {
  stopped = true;
  crashCount = 0;
  if (restartTimer) {
    clearTimeout(restartTimer);
    restartTimer = null;
  }
  if (watcherChild) {
    try {
      watcherChild.kill();
    } catch {
      // ignore kill error
    }
    watcherChild = null;
  }
}

module.exports = {
  startGamepadHomeWatcher,
  stopGamepadHomeWatcher,
  parseGameBarRegistryOutput,
  getXboxGameBarHomeStatus,
  setXboxGameBarHomeSuppressed,
};
