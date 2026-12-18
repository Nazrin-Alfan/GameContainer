const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { shell } = require('electron');
const {
  isAllowedDownloadUri,
  sanitizeDownloadFilename,
} = require('./utils');
const { loadDownloads, saveDownloads } = require('./store');

const activeDownloads = new Map(); // id -> { controller, mode: 'run' | 'pause' | 'cancel' }

function emitProgress(mainWindow, item) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('download-progress', item);
  }
}

function upsertDownloadRecord(record) {
  const list = loadDownloads();
  const idx = list.findIndex((d) => d.id === record.id);
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...record };
  } else {
    list.unshift(record);
  }
  saveDownloads(list);
  return idx >= 0 ? list[idx] : list[0];
}

function parseFilenameFromHeaders(res, url) {
  const disp = res.headers.get('content-disposition') || '';
  const utfMatch = disp.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch) {
    try {
      return sanitizeDownloadFilename(decodeURIComponent(utfMatch[1]));
    } catch {
      // ignore decode error
    }
  }
  const asciiMatch = disp.match(/filename="?([^";]+)"?/i);
  if (asciiMatch) {
    return sanitizeDownloadFilename(asciiMatch[1]);
  }
  try {
    const pathname = new URL(url).pathname;
    const base = path.posix.basename(pathname);
    if (base && base.includes('.')) {
      return sanitizeDownloadFilename(decodeURIComponent(base));
    }
  } catch {
    // ignore
  }
  return 'game-download.zip';
}

function extractZipArchive(zipPath, destDir) {
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Expand-Archive -LiteralPath $env:GC_ZIP_SRC -DestinationPath $env:GC_ZIP_DST -Force',
      ],
      {
        timeout: 10 * 60 * 1000,
        windowsHide: true,
        env: { ...process.env, GC_ZIP_SRC: zipPath, GC_ZIP_DST: destDir },
      },
      (err, _stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        resolve();
      }
    );
  });
}

async function startDirectDownload(params, mainWindow, onCompleted = null) {
  const {
    id: existingId,
    title,
    url,
    targetDir,
    autoExtract = true,
    autoAddToLibrary = true,
    cover = '',
    hero = '',
    metadata = null,
    resume = false,
  } = params || {};

  const cleanTitle = String(title || '').trim() || 'Game Download';
  const cleanUrl = String(url || '').trim();

  if (!isAllowedDownloadUri(cleanUrl)) {
    return { success: false, error: 'URL download tidak valid. Gunakan link http://, https://, atau magnet:.' };
  }

  const lowerUrl = cleanUrl.toLowerCase();
  const isMagnetOrTorrentFile = lowerUrl.startsWith('magnet:') || lowerUrl.split('?')[0].endsWith('.torrent');

  if (isMagnetOrTorrentFile) {
    const id = existingId || crypto.randomUUID();
    const safeTarget = targetDir ? path.resolve(targetDir) : '';
    if (safeTarget) {
      fs.mkdirSync(safeTarget, { recursive: true });
    }
    try {
      await shell.openExternal(cleanUrl);
    } catch (err) {
      return { success: false, error: `Gagal membuka aplikasi torrent default: ${err.message}` };
    }

    const record = upsertDownloadRecord({
      id,
      title: cleanTitle,
      url: cleanUrl,
      targetDir: safeTarget,
      destFolder: safeTarget,
      destFile: '',
      status: 'handed-off',
      downloadedBytes: 0,
      totalBytes: 0,
      percent: 100,
      speedBps: 0,
      etaSeconds: 0,
      autoExtract: Boolean(autoExtract),
      autoAddToLibrary: Boolean(autoAddToLibrary),
      cover,
      hero,
      metadata,
      error: '',
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });
    emitProgress(mainWindow, record);
    return { success: true, item: record, handedOff: true };
  }

  if (!targetDir || !String(targetDir).trim()) {
    return { success: false, error: 'Pilih folder tujuan download terlebih dahulu.' };
  }

  const id = existingId || crypto.randomUUID();
  if (activeDownloads.has(id)) {
    return { success: false, error: 'Download ini sudah sedang berjalan.' };
  }

  const safeFolderName = sanitizeDownloadFilename(cleanTitle, 'Game');
  const destFolder = path.join(path.resolve(targetDir), safeFolderName);
  fs.mkdirSync(destFolder, { recursive: true });

  const existingRecord = loadDownloads().find((d) => d.id === id);
  let destFile = existingRecord?.destFile || '';
  let existingBytes = 0;

  if (resume && destFile && fs.existsSync(destFile)) {
    try {
      existingBytes = fs.statSync(destFile).size;
    } catch {
      existingBytes = 0;
    }
  }

  const controller = new AbortController();
  activeDownloads.set(id, { controller, mode: 'run' });

  const initialRecord = upsertDownloadRecord({
    id,
    title: cleanTitle,
    url: cleanUrl,
    targetDir: path.resolve(targetDir),
    destFolder,
    destFile,
    status: 'downloading',
    downloadedBytes: existingBytes,
    totalBytes: existingRecord?.totalBytes || 0,
    percent: existingRecord?.totalBytes
      ? Math.min(99, Math.round((existingBytes / existingRecord.totalBytes) * 100))
      : 0,
    speedBps: 0,
    etaSeconds: 0,
    autoExtract: Boolean(autoExtract),
    autoAddToLibrary: Boolean(autoAddToLibrary),
    cover,
    hero,
    metadata,
    error: '',
    createdAt: existingRecord?.createdAt || new Date().toISOString(),
    completedAt: null,
  });
  emitProgress(mainWindow, initialRecord);

  // Run streaming download asynchronously so IPC returns promptly with the created item
  (async () => {
    let writeStream = null;
    let streamErr = null;
    try {
      const headers = {};
      if (resume && existingBytes > 0) {
        headers.Range = `bytes=${existingBytes}-`;
      }

      const res = await fetch(cleanUrl, {
        headers,
        signal: controller.signal,
        redirect: 'follow',
      });

      if (!res.ok && res.status !== 206) {
        throw new Error(`Server mengembalikan HTTP ${res.status}`);
      }

      const isPartial = res.status === 206 && existingBytes > 0;
      if (!destFile) {
        const fname = parseFilenameFromHeaders(res, cleanUrl);
        destFile = path.join(destFolder, fname);
      }

      const contentLen = Number(res.headers.get('content-length') || 0);
      const totalBytes = isPartial
        ? existingBytes + contentLen
        : contentLen;
      let downloadedBytes = isPartial ? existingBytes : 0;

      let currentRecord = upsertDownloadRecord({
        id,
        destFile,
        totalBytes,
        downloadedBytes,
      });

      writeStream = fs.createWriteStream(destFile, { flags: isPartial ? 'a' : 'w' });
      writeStream.on('error', (err) => {
        streamErr = err;
        try {
          controller.abort();
        } catch {}
      });
      const reader = res.body.getReader();

      let lastTick = Date.now();
      let lastPersistTick = lastTick;
      let lastBytes = downloadedBytes;

      const waitForDrain = () =>
        new Promise((resolve, reject) => {
          if (streamErr) return reject(streamErr);
          const cleanup = () => {
            writeStream.off('drain', onDrain);
            writeStream.off('error', onError);
            writeStream.off('close', onClose);
          };
          const onDrain = () => {
            cleanup();
            resolve();
          };
          const onError = (err) => {
            cleanup();
            reject(err);
          };
          const onClose = () => {
            cleanup();
            reject(streamErr || new Error('Stream file ditutup sebelum selesai.'));
          };
          writeStream.on('drain', onDrain);
          writeStream.on('error', onError);
          writeStream.on('close', onClose);
        });

      while (true) {
        if (streamErr) throw streamErr;
        const { done, value } = await reader.read();
        if (streamErr) throw streamErr;
        if (done) break;

        if (value && value.length > 0) {
          const canContinue = writeStream.write(Buffer.from(value));
          downloadedBytes += value.length;
          if (!canContinue) {
            await waitForDrain();
          }
        }

        const now = Date.now();
        if (now - lastTick >= 250) {
          const dt = (now - lastTick) / 1000;
          const speedBps = dt > 0 ? Math.round((downloadedBytes - lastBytes) / dt) : 0;
          const percent = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
          const etaSeconds =
            totalBytes > 0 && speedBps > 0 ? Math.round((totalBytes - downloadedBytes) / speedBps) : 0;

          lastTick = now;
          lastBytes = downloadedBytes;

          currentRecord = {
            ...currentRecord,
            status: 'downloading',
            downloadedBytes,
            totalBytes,
            percent,
            speedBps,
            etaSeconds,
          };
          if (now - lastPersistTick >= 5000) {
            lastPersistTick = now;
            currentRecord = upsertDownloadRecord(currentRecord);
          }
          emitProgress(mainWindow, currentRecord);
        }
      }

      if (streamErr) throw streamErr;
      await new Promise((resolve, reject) => {
        writeStream.once('finish', resolve);
        writeStream.once('error', reject);
        writeStream.end();
      });
      writeStream = null;

      // Auto-extract .zip if enabled
      if (autoExtract && destFile.toLowerCase().endsWith('.zip')) {
        const extractingRec = upsertDownloadRecord({
          id,
          status: 'extracting',
          downloadedBytes,
          totalBytes: totalBytes || downloadedBytes,
          percent: 100,
          speedBps: 0,
          etaSeconds: 0,
        });
        emitProgress(mainWindow, extractingRec);
        await extractZipArchive(destFile, destFolder);
      }

      const finalRec = upsertDownloadRecord({
        id,
        status: 'completed',
        downloadedBytes,
        totalBytes: totalBytes || downloadedBytes,
        percent: 100,
        speedBps: 0,
        etaSeconds: 0,
        completedAt: new Date().toISOString(),
      });
      activeDownloads.delete(id);
      emitProgress(mainWindow, finalRec);

      if (typeof onCompleted === 'function') {
        await onCompleted(finalRec);
      }
    } catch (err) {
      if (writeStream) {
        try {
          writeStream.close();
        } catch {
          // ignore
        }
      }

      const state = activeDownloads.get(id);
      activeDownloads.delete(id);

      if (state?.mode === 'pause') {
        const pausedRec = upsertDownloadRecord({
          id,
          status: 'paused',
          speedBps: 0,
          etaSeconds: 0,
        });
        emitProgress(mainWindow, pausedRec);
        return;
      }

      if (state?.mode === 'cancel') {
        if (destFile && fs.existsSync(destFile)) {
          try {
            fs.unlinkSync(destFile);
          } catch {
            // ignore
          }
        }
        const canceledRec = upsertDownloadRecord({
          id,
          status: 'canceled',
          speedBps: 0,
          etaSeconds: 0,
        });
        emitProgress(mainWindow, canceledRec);
        return;
      }

      const reportErr = streamErr || err;
      const errRec = upsertDownloadRecord({
        id,
        status: 'error',
        speedBps: 0,
        etaSeconds: 0,
        error: reportErr?.message || 'Download gagal.',
      });
      emitProgress(mainWindow, errRec);
    }
  })();

  return { success: true, item: initialRecord };
}

function pauseDownload(id) {
  const active = activeDownloads.get(id);
  if (!active) return { success: false };
  active.mode = 'pause';
  active.controller.abort();
  return { success: true };
}

function cancelDownload(id) {
  const active = activeDownloads.get(id);
  if (active) {
    active.mode = 'cancel';
    active.controller.abort();
    return { success: true };
  }
  const list = loadDownloads();
  const item = list.find((d) => d.id === id);
  if (item?.destFile && fs.existsSync(item.destFile)) {
    try {
      fs.unlinkSync(item.destFile);
    } catch {
      // ignore
    }
  }
  const updated = upsertDownloadRecord({ id, status: 'canceled', speedBps: 0, etaSeconds: 0 });
  return { success: true, item: updated };
}

function removeDownloadRecord(id) {
  if (activeDownloads.has(id)) {
    cancelDownload(id);
  }
  const next = loadDownloads().filter((d) => d.id !== id);
  saveDownloads(next);
  return next;
}

module.exports = {
  startDirectDownload,
  pauseDownload,
  cancelDownload,
  removeDownloadRecord,
};
