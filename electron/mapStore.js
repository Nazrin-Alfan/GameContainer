const fs = require('node:fs');
const path = require('node:path');
const { isSafeMapUrl } = require('./mapCatalog');

const VALID_PIN_CATEGORIES = new Set(['quest', 'boss', 'loot', 'note']);
const VALID_MAP_MODES = new Set(['gps', 'web', 'local', 'native']);

function sanitizeCalibrationPoint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const worldX = Number(raw.worldX);
  const worldZ = Number(raw.worldZ);
  const mapX = Number(raw.mapX);
  const mapY = Number(raw.mapY);
  if (
    !Number.isFinite(worldX) ||
    !Number.isFinite(worldZ) ||
    !Number.isFinite(mapX) ||
    !Number.isFinite(mapY)
  ) {
    return null;
  }
  return {
    worldX: Math.round(worldX * 100) / 100,
    worldZ: Math.round(worldZ * 100) / 100,
    mapX: clampCoord(mapX),
    mapY: clampCoord(mapY),
  };
}

function sanitizeCalibration(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const p1 = sanitizeCalibrationPoint(raw.p1);
  const p2 = sanitizeCalibrationPoint(raw.p2);
  if (!p1 || !p2) return null;
  if (Math.abs(p2.worldX - p1.worldX) < 1 || Math.abs(p2.worldZ - p1.worldZ) < 1) return null;
  return { p1, p2 };
}
const ALLOWED_IMAGE_EXTS = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};
const MAX_LOCAL_IMAGE_BYTES = 20 * 1024 * 1024;

function getMapStoreFilePath(userDataDir = '') {
  if (userDataDir) {
    return path.join(userDataDir, 'game-maps.json');
  }
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'game-maps.json');
}

function clampCoord(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 50;
  return Math.round(Math.max(0, Math.min(100, num)) * 100) / 100;
}

function sanitizeCustomUrlEntry(item, idx = 0) {
  if (!item || typeof item !== 'object') return null;
  const safeUrl = isSafeMapUrl(item.url);
  if (!safeUrl) return null;
  const label =
    typeof item.label === 'string' && item.label.trim()
      ? item.label.trim().slice(0, 80)
      : safeUrl.replace(/^https?:\/\//i, '').slice(0, 60);
  const id =
    typeof item.id === 'string' && item.id.trim()
      ? item.id.trim().slice(0, 64)
      : `cmap-${idx}-${Date.now()}`;
  return { id, label, url: safeUrl };
}

function sanitizeLocalPin(pin, idx = 0) {
  if (!pin || typeof pin !== 'object') return null;
  const label = typeof pin.label === 'string' ? pin.label.trim().slice(0, 120) : '';
  if (!label) return null;
  const cat = String(pin.category || 'note').toLowerCase();
  return {
    id:
      typeof pin.id === 'string' && pin.id.trim()
        ? pin.id.trim().slice(0, 64)
        : `pin-${idx}-${Date.now()}`,
    x: clampCoord(pin.x),
    y: clampCoord(pin.y),
    label,
    category: VALID_PIN_CATEGORIES.has(cat) ? cat : 'note',
    done: Boolean(pin.done),
  };
}

function sanitizeWaypoint(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 120) : '';
  if (!label) return null;
  const wx = Number(raw.worldX);
  const wz = Number(raw.worldZ);
  const color = /^#[0-9a-fA-F]{3,8}$/.test(String(raw.color || '').trim())
    ? String(raw.color).trim()
    : '#D8FF3D';
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 80) : `wp-${Date.now()}`,
    label,
    category: typeof raw.category === 'string' ? raw.category.trim().slice(0, 32) : 'waypoint',
    color,
    worldX: Number.isFinite(wx) ? Math.round(wx * 10) / 10 : null,
    worldZ: Number.isFinite(wz) ? Math.round(wz * 10) / 10 : null,
    mapX: clampCoord(raw.mapX),
    mapY: clampCoord(raw.mapY),
  };
}

function sanitizeGameMapConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const selectedUrl = isSafeMapUrl(src.selectedUrl);
  const customUrls = [];
  const seenUrls = new Set();
  if (Array.isArray(src.customUrls)) {
    for (let i = 0; i < src.customUrls.length && customUrls.length < 15; i += 1) {
      const clean = sanitizeCustomUrlEntry(src.customUrls[i], i);
      if (clean && !seenUrls.has(clean.url)) {
        seenUrls.add(clean.url);
        customUrls.push(clean);
      }
    }
  }

  const localImagePath =
    typeof src.localImagePath === 'string' && src.localImagePath.trim()
      ? src.localImagePath.trim().slice(0, 500)
      : '';
  const mode = VALID_MAP_MODES.has(src.mode) ? src.mode : '';
  const activeLayerId =
    typeof src.activeLayerId === 'string'
      ? src.activeLayerId
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, '')
          .slice(0, 32)
      : '';
  const gpsEnabled = typeof src.gpsEnabled === 'boolean' ? src.gpsEnabled : false;
  const hideCompleted = typeof src.hideCompleted === 'boolean' ? src.hideCompleted : true;
  const hiddenCategories = Array.isArray(src.hiddenCategories)
    ? Array.from(
        new Set(
          src.hiddenCategories
            .map((c) => (typeof c === 'string' ? c.trim().toLowerCase().slice(0, 32) : ''))
            .filter(Boolean)
        )
      ).slice(0, 16)
    : [];
  const completedMarkerIds = Array.isArray(src.completedMarkerIds)
    ? Array.from(
        new Set(
          src.completedMarkerIds
            .map((id) => (typeof id === 'string' ? id.trim().slice(0, 80) : ''))
            .filter(Boolean)
        )
      ).slice(0, 5000)
    : [];
  const calibration = sanitizeCalibration(src.calibration);
  const activeWaypoint = sanitizeWaypoint(src.activeWaypoint);

  const localPins = Array.isArray(src.localPins)
    ? src.localPins
        .map((p, idx) => sanitizeLocalPin(p, idx))
        .filter(Boolean)
        .slice(0, 200)
    : [];

  const updatedAt =
    typeof src.updatedAt === 'string' && src.updatedAt ? src.updatedAt : new Date().toISOString();

  return {
    selectedUrl,
    customUrls,
    mode,
    activeLayerId,
    gpsEnabled,
    hideCompleted,
    hiddenCategories,
    completedMarkerIds,
    calibration,
    activeWaypoint,
    localImagePath,
    localPins,
    updatedAt,
  };
}

function loadAllMapConfigs(userDataDir = '') {
  try {
    const file = getMapStoreFilePath(userDataDir);
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllMapConfigs(all = {}, userDataDir = '') {
  const file = getMapStoreFilePath(userDataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const payload = JSON.stringify(all, null, 2);
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, payload, 'utf-8');
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, payload, 'utf-8');
  }
}

function loadGameMapConfig(gameId = 'global', userDataDir = '') {
  const key = String(gameId || 'global').trim() || 'global';
  const all = loadAllMapConfigs(userDataDir);
  return sanitizeGameMapConfig(all[key] || {});
}

function saveGameMapConfig(gameId = 'global', partial = {}, userDataDir = '') {
  const key = String(gameId || 'global').trim() || 'global';
  const all = loadAllMapConfigs(userDataDir);
  const current = sanitizeGameMapConfig(all[key] || {});
  const next = sanitizeGameMapConfig({
    ...current,
    ...(partial && typeof partial === 'object' ? partial : {}),
    updatedAt: new Date().toISOString(),
  });
  all[key] = next;
  writeAllMapConfigs(all, userDataDir);
  return next;
}

function addCustomMapUrl(gameId = 'global', { label = '', url = '', select = true } = {}, userDataDir = '') {
  const safeUrl = isSafeMapUrl(url);
  if (!safeUrl) {
    return { ok: false, error: 'URL peta harus valid dan menggunakan HTTPS.', config: loadGameMapConfig(gameId, userDataDir) };
  }
  const cur = loadGameMapConfig(gameId, userDataDir);
  const filtered = cur.customUrls.filter((c) => c.url !== safeUrl);
  const entry = sanitizeCustomUrlEntry({ label, url: safeUrl }, filtered.length);
  const nextCustom = [entry, ...filtered].slice(0, 15);
  const saved = saveGameMapConfig(
    gameId,
    {
      customUrls: nextCustom,
      ...(select ? { selectedUrl: safeUrl, mode: 'web' } : {}),
    },
    userDataDir
  );
  return { ok: true, entry, config: saved };
}

function removeCustomMapUrl(gameId = 'global', urlOrId = '', userDataDir = '') {
  const cur = loadGameMapConfig(gameId, userDataDir);
  const target = String(urlOrId || '').trim();
  const nextCustom = cur.customUrls.filter((c) => c.id !== target && c.url !== target);
  const nextSelected =
    cur.selectedUrl && nextCustom.every((c) => c.url !== cur.selectedUrl) && !cur.selectedUrl.startsWith('https://')
      ? ''
      : cur.selectedUrl && cur.customUrls.some((c) => (c.id === target || c.url === target) && c.url === cur.selectedUrl)
        ? ''
        : cur.selectedUrl;
  return saveGameMapConfig(
    gameId,
    { customUrls: nextCustom, selectedUrl: nextSelected },
    userDataDir
  );
}

function upsertLocalMapPin(gameId = 'global', pin = {}, userDataDir = '') {
  const clean = sanitizeLocalPin(pin, 0);
  if (!clean) {
    return { ok: false, error: 'Label pin tidak boleh kosong.' };
  }
  const cur = loadGameMapConfig(gameId, userDataDir);
  const idx = cur.localPins.findIndex((p) => p.id === clean.id);
  const nextPins =
    idx >= 0
      ? cur.localPins.map((p, i) => (i === idx ? clean : p))
      : [clean, ...cur.localPins].slice(0, 200);
  const saved = saveGameMapConfig(gameId, { localPins: nextPins }, userDataDir);
  return { ok: true, pin: clean, config: saved };
}

function deleteLocalMapPin(gameId = 'global', pinId = '', userDataDir = '') {
  const cur = loadGameMapConfig(gameId, userDataDir);
  const targetId = String(pinId || '').trim();
  const nextPins = cur.localPins.filter((p) => p.id !== targetId);
  const saved = saveGameMapConfig(gameId, { localPins: nextPins }, userDataDir);
  return { ok: true, config: saved };
}

function readLocalMapImageDataUrl(imagePath = '') {
  const p = String(imagePath || '').trim();
  if (!p || !fs.existsSync(p)) return '';
  try {
    const ext = path.extname(p).toLowerCase();
    const mime = ALLOWED_IMAGE_EXTS[ext];
    if (!mime) return '';
    const st = fs.statSync(p);
    if (!st.isFile() || st.size <= 0 || st.size > MAX_LOCAL_IMAGE_BYTES) return '';
    const b64 = fs.readFileSync(p).toString('base64');
    return `data:${mime};base64,${b64}`;
  } catch {
    return '';
  }
}

module.exports = {
  sanitizeGameMapConfig,
  loadGameMapConfig,
  saveGameMapConfig,
  addCustomMapUrl,
  removeCustomMapUrl,
  upsertLocalMapPin,
  deleteLocalMapPin,
  readLocalMapImageDataUrl,
};
