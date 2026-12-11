const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const CAPTURE_MEDIA_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webm', '.mp4']);
const CAPTURE_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg']);
const activeRecStreams = new Map();

function sanitizeCaptureFilename(name, fallbackExt = '.png') {
  const raw = String(name || '').trim();
  const safeExt = CAPTURE_MEDIA_EXTS.has(path.extname(raw).toLowerCase())
    ? path.extname(raw).toLowerCase()
    : fallbackExt;
  const baseRaw = path.basename(raw, path.extname(raw)) || 'Capture';
  const cleanedBase = baseRaw
    .replace(/\.\.+/g, '.')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 80);
  const finalBase = cleanedBase && cleanedBase !== '.' && cleanedBase !== '..' ? cleanedBase : 'Capture';
  return `${finalBase}${safeExt}`;
}

function resolveSafeCapturePath(capturesDir, requestedFilename) {
  if (!capturesDir || !requestedFilename || typeof requestedFilename !== 'string') return null;

  let decoded;
  try {
    decoded = decodeURIComponent(requestedFilename).replace(/^\/+/, '');
  } catch {
    return null;
  }

  if (!decoded || decoded.includes('/') || decoded.includes('\\') || decoded.includes('..') || decoded.includes('\0')) {
    return null;
  }

  const base = path.basename(decoded);
  if (base !== decoded || base === '.' || base === '..') {
    return null;
  }

  const root = path.resolve(capturesDir);
  const resolved = path.resolve(root, base);
  if (!resolved.startsWith(root + path.sep)) {
    return null;
  }
  return resolved;
}

function getCapturesDir(settings = {}) {
  const custom = typeof settings?.capturesFolder === 'string' ? settings.capturesFolder.trim() : '';
  let dir = custom;
  if (!dir) {
    const { app } = require('electron');
    dir = path.join(app.getPath('videos'), 'GameContainer Captures');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function formatTimestampTag() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function buildCaptureItem(filePath) {
  const filename = path.basename(filePath);
  const ext = path.extname(filename).toLowerCase();
  let st = null;
  try {
    st = fs.statSync(filePath);
  } catch {}
  return {
    filename,
    type: CAPTURE_IMAGE_EXTS.has(ext) ? 'image' : 'video',
    sizeBytes: st?.size || 0,
    createdAt: (st?.birthtimeMs ? new Date(st.birthtimeMs) : st?.mtime || new Date()).toISOString(),
    url: `gamecapture://media/${encodeURIComponent(filename)}`,
  };
}

async function captureFullScreenshot({ gameName = 'Desktop', settings = {} } = {}) {
  try {
    const { desktopCapturer, screen } = require('electron');
    const disp = screen.getPrimaryDisplay();
    const scale = disp?.scaleFactor || 1;
    const width = Math.max(1280, Math.round((disp?.size?.width || 1920) * scale));
    const height = Math.max(720, Math.round((disp?.size?.height || 1080) * scale));

    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width, height },
      fetchWindowIcons: false,
    });
    const first = sources && sources[0];
    if (!first || !first.thumbnail || first.thumbnail.isEmpty()) {
      return { ok: false, error: 'Gagal menangkap layar penuh.' };
    }

    const dir = getCapturesDir(settings);
    const baseName = `${String(gameName || 'Desktop').trim()}_Screenshot_${formatTimestampTag()}.png`;
    const filename = sanitizeCaptureFilename(baseName, '.png');
    const targetPath = resolveSafeCapturePath(dir, filename);
    if (!targetPath) {
      return { ok: false, error: 'Path target tangkapan layar tidak valid.' };
    }

    const pngBuf = first.thumbnail.toPNG();
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, pngBuf);
    fs.renameSync(tmpPath, targetPath);

    return { ok: true, item: buildCaptureItem(targetPath) };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal menyimpan screenshot.' };
  }
}

async function getPrimaryScreenCaptureSource() {
  try {
    const { desktopCapturer, screen } = require('electron');
    const disp = screen.getPrimaryDisplay();
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 160, height: 90 },
      fetchWindowIcons: false,
    });
    const first = sources && sources[0];
    if (!first) {
      return { ok: false, error: 'Layar utama tidak tersedia untuk perekaman.' };
    }
    return {
      ok: true,
      sourceId: first.id,
      width: disp?.size?.width || 1920,
      height: disp?.size?.height || 1080,
    };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengakses sumber layar.' };
  }
}

function startRecordingFile({ gameName = 'Gameplay', kind = 'Recording', settings = {} } = {}) {
  try {
    const dir = getCapturesDir(settings);
    const filename = sanitizeCaptureFilename(`${gameName}_${kind}_${formatTimestampTag()}.webm`, '.webm');
    const filePath = resolveSafeCapturePath(dir, filename);
    if (!filePath) return { ok: false, error: 'Nama file rekaman tidak valid.' };

    const recordingId = `rec-${crypto.randomUUID().slice(0, 8)}`;
    const stream = fs.createWriteStream(filePath);
    activeRecStreams.set(recordingId, { stream, filePath, filename });
    return { ok: true, recordingId, filename, filePath };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal memulai file rekaman.' };
  }
}

function appendRecordingChunk({ recordingId, dataBase64 } = {}) {
  const entry = activeRecStreams.get(recordingId);
  if (!entry || !dataBase64) return { ok: false };
  try {
    const buf = Buffer.from(dataBase64, 'base64');
    if (buf.length > 0) {
      entry.stream.write(buf);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal menulis chunk rekaman.' };
  }
}

function finishRecordingFile({ recordingId } = {}) {
  const entry = activeRecStreams.get(recordingId);
  if (!entry) return { ok: false, error: 'Sesi rekaman tidak ditemukan.' };
  activeRecStreams.delete(recordingId);

  return new Promise((resolve) => {
    entry.stream.end(() => {
      if (!fs.existsSync(entry.filePath)) {
        resolve({ ok: false, error: 'File rekaman tidak ditemukan setelah selesai.' });
        return;
      }
      resolve({ ok: true, item: buildCaptureItem(entry.filePath) });
    });
  });
}

function saveReplayBuffer({ gameName = 'Gameplay', dataBase64 = '', settings = {} } = {}) {
  if (!dataBase64) {
    return { ok: false, error: 'Buffer Instant Replay masih kosong.' };
  }
  try {
    const dir = getCapturesDir(settings);
    const filename = sanitizeCaptureFilename(`${gameName}_Replay_${formatTimestampTag()}.webm`, '.webm');
    const targetPath = resolveSafeCapturePath(dir, filename);
    if (!targetPath) return { ok: false, error: 'Path replay tidak valid.' };

    const buf = Buffer.from(dataBase64, 'base64');
    if (buf.length < 512) {
      return { ok: false, error: 'Buffer Instant Replay belum mencukupi.' };
    }
    const tmpPath = `${targetPath}.tmp`;
    fs.writeFileSync(tmpPath, buf);
    fs.renameSync(tmpPath, targetPath);
    return { ok: true, item: buildCaptureItem(targetPath) };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal menyimpan Instant Replay.' };
  }
}

function listCaptures(settings = {}) {
  try {
    const dir = getCapturesDir(settings);
    const ents = fs.readdirSync(dir, { withFileTypes: true });
    const items = [];
    for (const ent of ents) {
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!CAPTURE_MEDIA_EXTS.has(ext)) continue;
      items.push(buildCaptureItem(path.join(dir, ent.name)));
    }
    items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    return { ok: true, dir, items };
  } catch (err) {
    return { ok: false, dir: '', items: [], error: err?.message || 'Gagal membaca galeri capture.' };
  }
}

function deleteCapture(filename, settings = {}) {
  try {
    const dir = getCapturesDir(settings);
    const target = resolveSafeCapturePath(dir, filename);
    if (!target || !fs.existsSync(target)) {
      return { ok: false, error: 'File capture tidak ditemukan.' };
    }
    fs.unlinkSync(target);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal menghapus file capture.' };
  }
}

function renameCapture(filename, newBaseName, settings = {}) {
  try {
    const dir = getCapturesDir(settings);
    const oldPath = resolveSafeCapturePath(dir, filename);
    if (!oldPath || !fs.existsSync(oldPath)) {
      return { ok: false, error: 'File capture tidak ditemukan.' };
    }
    const ext = path.extname(oldPath).toLowerCase();
    const nextFilename = sanitizeCaptureFilename(`${newBaseName}${ext}`, ext);
    const nextPath = resolveSafeCapturePath(dir, nextFilename);
    if (!nextPath) return { ok: false, error: 'Nama file baru tidak valid.' };
    if (nextPath.toLowerCase() !== oldPath.toLowerCase() && fs.existsSync(nextPath)) {
      return { ok: false, error: 'Sudah ada file lain dengan nama tersebut.' };
    }
    fs.renameSync(oldPath, nextPath);
    return { ok: true, item: buildCaptureItem(nextPath) };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengganti nama capture.' };
  }
}

async function openCapturesFolder(settings = {}) {
  try {
    const { shell } = require('electron');
    const dir = getCapturesDir(settings);
    await shell.openPath(dir);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal membuka folder captures.' };
  }
}

function revealCapture(filename, settings = {}) {
  try {
    const { shell } = require('electron');
    const dir = getCapturesDir(settings);
    const target = resolveSafeCapturePath(dir, filename);
    if (!target || !fs.existsSync(target)) {
      return { ok: false, error: 'File tidak ditemukan.' };
    }
    shell.showItemInFolder(target);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal menampilkan file.' };
  }
}

module.exports = {
  sanitizeCaptureFilename,
  resolveSafeCapturePath,
  getCapturesDir,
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
};
