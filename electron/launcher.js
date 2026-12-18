const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { shell } = require('electron');
const { parseLaunchArgs, sanitizeLaunchEnv, isAllowedLaunchUri } = require('./utils');

const runningSessions = new Map();

function isProcessRunning(processName) {
  if (!processName) return Promise.resolve(false);
  return new Promise((resolve) => {
    execFile(
      'tasklist',
      ['/FI', `IMAGENAME eq ${processName}`, '/FO', 'CSV', '/NH'],
      { timeout: 4000, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) return resolve(false);
        const lower = stdout.toLowerCase();
        resolve(lower.includes(processName.toLowerCase()) && !lower.includes('no tasks are running'));
      }
    );
  });
}

function restoreMainWindow(mainWindow, behavior) {
  if (behavior !== 'minimize-restore') return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function sendStatusChanged(mainWindow, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('game-status-changed', payload);
  }
}

function getRunningIds() {
  return Array.from(runningSessions.keys());
}

function getActiveSessions() {
  return Array.from(runningSessions.entries()).map(([id, s]) => ({
    id,
    pid: s.pid || null,
    startedAt: s.startedAt,
    elapsedMinutes: Math.max(0, Math.round((Date.now() - s.startedAt) / 60000)),
  }));
}

async function launchGame(game, settings = {}, mainWindow = null, onSessionEnd = null) {
  if (!game || !game.id) {
    return { success: false, error: 'Data game tidak valid.' };
  }
  if (runningSessions.has(game.id)) {
    return { success: false, error: `${game.name} sedang berjalan.` };
  }

  const behavior = settings.launchBehavior || 'minimize-restore';
  const startedAt = Date.now();
  const lastPlayedAt = new Date(startedAt).toISOString();

  const finishSession = (recordPlaytime = true, exitMeta = {}) => {
    const session = runningSessions.get(game.id);
    if (!session) return;
    if (session.pollTimer) clearInterval(session.pollTimer);
    runningSessions.delete(game.id);

    const elapsedMs = Date.now() - session.startedAt;
    const durationSec = Math.max(0, Math.round(elapsedMs / 1000));
    const addedMinutes = recordPlaytime && elapsedMs >= 5000 ? Math.max(1, Math.round(elapsedMs / 60000)) : 0;

    sendStatusChanged(mainWindow, {
      id: game.id,
      running: false,
      addedMinutes,
      lastPlayedAt: session.lastPlayedAt,
    });

    if (typeof onSessionEnd === 'function') {
      onSessionEnd({
        id: game.id,
        pid: session.pid || null,
        addedMinutes,
        lastPlayedAt: session.lastPlayedAt,
        durationSec,
        startedAt: session.startedAt,
        exitCode: typeof exitMeta.exitCode === 'number' ? exitMeta.exitCode : null,
        signal: exitMeta.signal || null,
        forceClosed: Boolean(session.forceClosed),
      });
    }
    restoreMainWindow(mainWindow, behavior);
  };

  const startProcessMonitor = (processName, gracePeriodMs = 60000) => {
    const existing = runningSessions.get(game.id);
    if (existing) {
      if (existing.pollTimer) clearInterval(existing.pollTimer);
      existing.processName = processName || existing.processName || '';
      existing.finishSession = finishSession;
    } else {
      runningSessions.set(game.id, {
        startedAt,
        lastPlayedAt,
        seenRunning: false,
        pollTimer: null,
        child: null,
        pid: null,
        processName: processName || '',
        forceClosed: false,
        finishSession,
      });
      sendStatusChanged(mainWindow, { id: game.id, running: true, lastPlayedAt });
    }

    const pollTimer = setInterval(async () => {
      const session = runningSessions.get(game.id);
      if (!session || session.forceClosed) return;

      const alive = await isProcessRunning(processName);
      if (session.forceClosed) return;
      if (alive) {
        session.seenRunning = true;
        return;
      }

      if (session.seenRunning) {
        finishSession(true);
      } else if (Date.now() - session.startedAt > gracePeriodMs) {
        finishSession(false);
      }
    }, 5000);

    const active = runningSessions.get(game.id);
    if (active) active.pollTimer = pollTimer;
  };

  // URI launch (Steam, Epic, Ubisoft, etc.)
  if (game.launchType === 'uri' && game.launchUri) {
    if (!isAllowedLaunchUri(game.launchUri)) {
      return { success: false, error: 'Skema URI game tidak diizinkan.' };
    }

    if ((behavior === 'minimize-restore' || behavior === 'minimize-only') && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }

    try {
      await shell.openExternal(game.launchUri);
    } catch (err) {
      restoreMainWindow(mainWindow, behavior);
      return { success: false, error: `Gagal membuka URI game: ${err.message}` };
    }

    if (!game.processName) {
      if (typeof onSessionEnd === 'function') {
        onSessionEnd({ id: game.id, addedMinutes: 0, lastPlayedAt });
      }
      sendStatusChanged(mainWindow, { id: game.id, running: true, lastPlayedAt });
      setTimeout(() => {
        sendStatusChanged(mainWindow, { id: game.id, running: false, addedMinutes: 0, lastPlayedAt });
      }, 3000);
      return { success: true };
    }

    startProcessMonitor(game.processName, 60000);
    return { success: true };
  }

  // Standalone .exe launch (including third-party launcher wrappers & emulators)
  if (!game.path || !fs.existsSync(game.path)) {
    return { success: false, error: `File game tidak ditemukan: ${game.path || '(kosong)'}` };
  }

  const cwd = game.installDir && fs.existsSync(game.installDir) ? game.installDir : path.dirname(game.path);
  const args = parseLaunchArgs(game.launchArgs);
  const customEnv = sanitizeLaunchEnv(game.launchEnv);
  const hasCustomEnv = Object.keys(customEnv).length > 0;

  let child;
  try {
    child = spawn(game.path, args, {
      cwd,
      ...(hasCustomEnv ? { env: { ...process.env, ...customEnv } } : {}),
      detached: false,
      windowsHide: false,
      stdio: 'ignore',
    });
  } catch (err) {
    return { success: false, error: `Gagal menjalankan game: ${err.message}` };
  }

  if ((behavior === 'minimize-restore' || behavior === 'minimize-only') && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }

  const launchedExe = path.basename(game.path);
  const trackedExe = (game.processName || '').trim();
  const trackChildHandoff = Boolean(trackedExe && trackedExe.toLowerCase() !== launchedExe.toLowerCase());

  runningSessions.set(game.id, {
    startedAt,
    lastPlayedAt,
    seenRunning: false,
    pollTimer: null,
    child,
    pid: child.pid || null,
    processName: trackedExe || launchedExe,
    forceClosed: false,
    finishSession,
  });
  sendStatusChanged(mainWindow, { id: game.id, running: true, lastPlayedAt });

  child.on('error', (err) => {
    console.error('Game spawn error:', err);
    finishSession(false);
  });

  child.on('exit', (code, signal) => {
    const session = runningSessions.get(game.id);
    if (session?.forceClosed) return;
    if (trackChildHandoff) {
      // Launcher wrapper exited after handing off to the real game executable
      startProcessMonitor(trackedExe, 90000);
    } else {
      finishSession(true, { exitCode: code, signal });
    }
  });

  return { success: true };
}

function runTaskkill(args) {
  return new Promise((resolve) => {
    execFile('taskkill', args, { windowsHide: true, timeout: 4000 }, (err, _stdout, stderr) => {
      resolve({
        ok: !err,
        error: err ? String(stderr || err.message || 'Gagal menutup proses.').trim() : '',
      });
    });
  });
}

async function forceStopGameSession(gameId, fallbackProcessName = '') {
  const id = String(gameId || '').trim();
  const session = id ? runningSessions.get(id) : null;
  const pid = session?.pid || null;
  const child = session?.child || null;
  const targetProcName = String(session?.processName || fallbackProcessName || '').trim();

  let sessionEnded = false;
  if (session) {
    session.forceClosed = true;
    if (session.pollTimer) {
      clearInterval(session.pollTimer);
      session.pollTimer = null;
    }
    if (typeof session.finishSession === 'function') {
      session.finishSession(true);
    } else {
      runningSessions.delete(id);
    }
    sessionEnded = true;
  }

  let killedByPid = false;
  let killedByName = false;
  let lastError = '';

  if (pid && Number.isFinite(Number(pid)) && Number(pid) > 4) {
    const pidRes = await runTaskkill(['/PID', String(pid), '/F', '/T']);
    killedByPid = pidRes.ok;
    if (!pidRes.ok && pidRes.error) lastError = pidRes.error;
    if (child && !child.killed) {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore child kill errors after taskkill
      }
    }
  }

  if (targetProcName) {
    const cleanProc = path.basename(targetProcName);
    const lowerProc = cleanProc.toLowerCase();
    const blocked = new Set(['explorer.exe', 'csrss.exe', 'svchost.exe', 'dwm.exe', 'winlogon.exe', 'lsass.exe']);
    if (!blocked.has(lowerProc)) {
      const nameRes = await runTaskkill(['/IM', cleanProc, '/F', '/T']);
      killedByName = nameRes.ok;
      if (!nameRes.ok && nameRes.error) lastError = nameRes.error;
    }
  }

  if (!sessionEnded && !killedByPid && !killedByName) {
    return {
      ok: false,
      killedByPid,
      killedByName,
      sessionEnded,
      error: lastError || 'Proses game tidak ditemukan atau sudah tertutup.',
    };
  }

  return {
    ok: true,
    killedByPid,
    killedByName,
    sessionEnded,
  };
}

module.exports = {
  launchGame,
  getRunningIds,
  getActiveSessions,
  forceStopGameSession,
};
