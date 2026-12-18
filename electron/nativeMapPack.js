const fs = require('node:fs');
const path = require('node:path');
const { BOTW_HYRULE_TILE_PRESET, isSafeMapUrl } = require('./mapCatalog');
const {
  botwCrc32,
  detectBotwEndianness,
  parseBotwHashPairs,
  findNewestBotwSaveSlot,
} = require('./gameStateReader');

const ZELDAMODS_STATIC_URL = 'https://objmap.zeldamods.org/game_files/map_summary/MainField/static.json';
const ZELDAMODS_DUNGEON_MSG_URL = 'https://objmap.zeldamods.org/game_files/text/StaticMsg/Dungeon.json';
const ZELDAMODS_LOCATION_MSG_URL = 'https://objmap.zeldamods.org/game_files/text/StaticMsg/LocationMarker.json';

const BOTW_SHOP_LABELS = {
  ShopBougu: 'Armor Shop',
  ShopColor: 'Dye Shop',
  ShopJewel: 'Jewelry Shop',
  ShopYadoya: 'Inn / Penginapan',
  ShopYorozu: 'General Store',
  Labo: 'Ancient Tech Lab',
};

const saveMatchCache = new Map();

function getNativeMapDir(userDataDir = '') {
  if (userDataDir) {
    return path.join(userDataDir, 'native-maps');
  }
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'native-maps');
}

function safePackKey(rawId = 'global') {
  return String(rawId || 'global').trim().replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80) || 'global';
}

function round1(n) {
  const num = Number(n);
  return Number.isFinite(num) ? Math.round(num * 10) / 10 : null;
}

function clampPct(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return null;
  return Math.round(Math.max(0, Math.min(100, num)) * 100) / 100;
}

function isBotwLikeGame(game) {
  const txt = [game?.name, game?.path, game?.installDir].filter(Boolean).join(' ');
  return /\b(?:breath of the wild|botw)\b|savage\s*wind/i.test(txt);
}

function sanitizeBounds(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const minX = Number(raw.minX);
  const maxX = Number(raw.maxX);
  const minZ = Number(raw.minZ);
  const maxZ = Number(raw.maxZ);
  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
    return null;
  }
  if (Math.abs(maxX - minX) < 1 || Math.abs(maxZ - minZ) < 1) return null;
  return { minX, maxX, minZ, maxZ };
}

function clampInt(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

function isSafeTileTemplate(raw = '') {
  const trimmed = String(raw || '').trim().slice(0, 400);
  if (!trimmed) return '';
  const probed = trimmed.replace(/\{(?:z|x|y|s)\}/gi, '0');
  if (!isSafeMapUrl(probed)) return '';
  return trimmed;
}

function sanitizeTileSpec(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let template = isSafeTileTemplate(raw.template || '');
  if (!template && raw.tileBaseUrl) {
    const safeBase = isSafeMapUrl(raw.tileBaseUrl);
    if (safeBase) {
      template = `${safeBase.replace(/\/+$/, '')}/{z}/{x}/{y}.png`;
    }
  }
  if (!template) return null;
  const zoom = clampInt(raw.zoom, 0, 8, 3);
  const cols = clampInt(raw.cols, 1, 32, 6);
  const rows = clampInt(raw.rows, 1, 32, 5);
  const hdZoom = clampInt(raw.hdZoom, 0, 8, Math.min(8, zoom + 1));
  const hdCols = clampInt(raw.hdCols, 1, 32, Math.min(32, cols * 2));
  const hdRows = clampInt(raw.hdRows, 1, 32, Math.min(32, rows * 2));
  const tileSize = clampInt(raw.tileSize, 64, 1024, 256);
  return {
    template,
    zoom,
    cols,
    rows,
    hdZoom,
    hdCols,
    hdRows,
    tileSize,
  };
}

function sanitizeLayerId(raw = '') {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 32);
}

function sanitizeMapLayers(rawLayers) {
  if (!Array.isArray(rawLayers)) return [];
  const layers = [];
  const seen = new Set();
  for (let i = 0; i < rawLayers.length && layers.length < 8; i += 1) {
    const l = rawLayers[i];
    if (!l || typeof l !== 'object') continue;
    const id = sanitizeLayerId(l.id || l.label || `layer-${i + 1}`);
    const label = String(l.label || id).trim().slice(0, 48);
    if (!id || !label || seen.has(id)) continue;
    seen.add(id);
    const minY = l.minY !== null && l.minY !== undefined && l.minY !== '' && Number.isFinite(Number(l.minY)) ? Number(l.minY) : null;
    const maxY = l.maxY !== null && l.maxY !== undefined && l.maxY !== '' && Number.isFinite(Number(l.maxY)) ? Number(l.maxY) : null;
    layers.push({
      id,
      label,
      minY,
      maxY,
      bounds: sanitizeBounds(l.bounds),
      tileSpec: sanitizeTileSpec(l.tileSpec),
      imageUrl: isSafeMapUrl(l.imageUrl || ''),
    });
  }
  return layers;
}

function resolveLayerIdForElevation(pack, y) {
  if (!pack || !Array.isArray(pack.layers) || pack.layers.length === 0) return '';
  const numY = y !== null && y !== undefined && y !== '' ? Number(y) : NaN;
  if (Number.isFinite(numY)) {
    for (let i = 0; i < pack.layers.length; i += 1) {
      const layer = pack.layers[i];
      const minOk = layer.minY === null || layer.minY === undefined || numY >= Number(layer.minY);
      const maxOk = layer.maxY === null || layer.maxY === undefined || numY <= Number(layer.maxY);
      if (minOk && maxOk) return layer.id;
    }
    return pack.layers[0].id || '';
  }
  return '';
}

function sanitizeNativeMapPack(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const bounds = sanitizeBounds(src.bounds);
  const tileSpec = sanitizeTileSpec(src.tileSpec);
  const layers = sanitizeMapLayers(src.layers);
  const categories = Array.isArray(src.categories)
    ? src.categories
        .map((c) => {
          if (!c || typeof c !== 'object') return null;
          const id = String(c.id || '').trim().toLowerCase().slice(0, 32);
          const label = String(c.label || id).trim().slice(0, 48);
          if (!id || !label) return null;
          const color = /^#[0-9a-fA-F]{3,8}$/.test(String(c.color || '').trim())
            ? String(c.color).trim()
            : '#D8FF3D';
          return { id, label, color };
        })
        .filter(Boolean)
        .slice(0, 16)
    : [];

  const markers = [];
  if (Array.isArray(src.markers)) {
    for (let i = 0; i < src.markers.length && markers.length < 12000; i += 1) {
      const m = src.markers[i];
      if (!m || typeof m !== 'object') continue;
      const cat = String(m.cat || 'point').trim().toLowerCase().slice(0, 32) || 'point';
      const label = String(m.label || '').trim().slice(0, 120);
      if (!label) continue;
      const x = round1(m.x);
      const y = round1(m.y);
      const z = round1(m.z);
      const mapX = clampPct(m.mapX);
      const mapY = clampPct(m.mapY);
      if ((x === null || z === null) && (mapX === null || mapY === null)) continue;
      const id = String(m.id || `${cat}-${i}`).trim().slice(0, 80);
      const hashId = Number.isFinite(Number(m.hashId)) && Number(m.hashId) > 0 ? Math.trunc(Number(m.hashId)) : 0;
      const layer = sanitizeLayerId(m.layer || '');
      markers.push({
        id,
        cat,
        label,
        sub: String(m.sub || '').trim().slice(0, 120),
        x,
        y,
        z,
        mapX,
        mapY,
        layer,
        flag: String(m.flag || '').trim().slice(0, 96),
        hashId,
      });
    }
  }

  const recipe =
    src.recipe && typeof src.recipe === 'object'
      ? {
          sourceUrl: isSafeMapUrl(src.recipe.sourceUrl || ''),
          importedAt: typeof src.recipe.importedAt === 'string' ? src.recipe.importedAt.slice(0, 64) : '',
        }
      : null;

  return {
    schemaVersion: 2,
    id: String(src.id || 'native-pack').trim().slice(0, 64),
    label: String(src.label || 'Peta Native').trim().slice(0, 100),
    attribution: String(src.attribution || '').trim().slice(0, 140),
    source: ['open-source', 'web-imported', 'rea-extracted', 'custom'].includes(src.source) ? src.source : 'custom',
    bounds,
    tileSpec,
    layers,
    recipe,
    categories,
    markers,
    updatedAt: typeof src.updatedAt === 'string' && src.updatedAt ? src.updatedAt : new Date().toISOString(),
  };
}

function readPackFile(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (!parsed || !Array.isArray(parsed.markers) || parsed.markers.length === 0) return null;
    return sanitizeNativeMapPack(parsed);
  } catch {
    return null;
  }
}

function writePackFileAtomic(filePath, pack) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const text = JSON.stringify(pack);
  const tmp = `${filePath}.tmp`;
  try {
    fs.writeFileSync(tmp, text, 'utf-8');
    fs.renameSync(tmp, filePath);
  } catch {
    fs.writeFileSync(filePath, text, 'utf-8');
  }
}

function buildBotwPackFromZeldaMods({ staticData, dungeonMsg = {}, locationMsg = {} } = {}) {
  const groups = staticData?.markers && typeof staticData.markers === 'object' ? staticData.markers : {};
  const categories = [
    { id: 'shrine', label: 'Shrine', color: '#2FA8FF' },
    { id: 'tower', label: 'Tower', color: '#D8FF3D' },
    { id: 'place', label: 'Desa & Stable', color: '#FFB020' },
    { id: 'shop', label: 'Lab & Toko', color: '#C7A6FF' },
    { id: 'korok', label: 'Korok Seed', color: '#5CE65C' },
  ];

  const markers = [];

  for (let i = 0; i < (groups.Dungeon || []).length; i += 1) {
    const it = groups.Dungeon[i];
    const msgId = String(it?.MessageID || '').trim();
    const saveFlag = String(it?.SaveFlag || '').trim();
    const numMatch = saveFlag.match(/(\d+)$/) || msgId.match(/(\d+)$/);
    const num = numMatch ? numMatch[1].padStart(3, '0') : String(i).padStart(3, '0');
    markers.push({
      id: `shrine-${num}`,
      cat: 'shrine',
      label: dungeonMsg[msgId] || locationMsg[msgId] || msgId || `Shrine ${num}`,
      sub: dungeonMsg[`${msgId}_sub`] || '',
      x: it?.Translate?.X,
      z: it?.Translate?.Z,
      flag: `Clear_Dungeon${num}`,
      hashId: 0,
    });
  }

  for (let i = 0; i < (groups.Tower || []).length; i += 1) {
    const it = groups.Tower[i];
    const msgId = String(it?.MessageID || '').trim();
    markers.push({
      id: `tower-${msgId || i}`,
      cat: 'tower',
      label: locationMsg[msgId] || msgId || 'Sheikah Tower',
      sub: 'Sheikah Tower',
      x: it?.Translate?.X,
      z: it?.Translate?.Z,
      flag: String(it?.SaveFlag || '').trim(),
      hashId: 0,
    });
  }

  for (let i = 0; i < (groups.Place || []).length; i += 1) {
    const it = groups.Place[i];
    const msgId = String(it?.MessageID || '').trim();
    markers.push({
      id: `place-${msgId || i}`,
      cat: 'place',
      label: locationMsg[msgId] || msgId || 'Lokasi',
      sub: String(it?.Icon || 'Landmark'),
      x: it?.Translate?.X,
      z: it?.Translate?.Z,
      flag: '',
      hashId: 0,
    });
  }

  const shopsAndLabs = [...(groups.Labo || []), ...(groups.Shop || [])];
  for (let i = 0; i < shopsAndLabs.length; i += 1) {
    const it = shopsAndLabs[i];
    const msgId = String(it?.MessageID || '').trim();
    const icon = String(it?.Icon || '').trim();
    markers.push({
      id: `shop-${msgId || icon || 'store'}-${i}`,
      cat: 'shop',
      label: locationMsg[msgId] || BOTW_SHOP_LABELS[icon] || msgId || icon || 'Toko',
      sub: icon || 'Toko',
      x: it?.Translate?.X,
      z: it?.Translate?.Z,
      flag: '',
      hashId: 0,
    });
  }

  for (let i = 0; i < (groups.Korok || []).length; i += 1) {
    const it = groups.Korok[i];
    const hashId = Number(it?.hash_id) || 0;
    const korokCode = String(it?.id || '').trim();
    markers.push({
      id: `korok-${hashId || korokCode || i}`,
      cat: 'korok',
      label: korokCode ? `Korok ${korokCode}` : `Korok #${i + 1}`,
      sub: String(it?.map_name || 'Hyrule'),
      x: it?.Translate?.X,
      z: it?.Translate?.Z,
      flag: '',
      hashId,
    });
  }

  return sanitizeNativeMapPack({
    id: 'botw-hyrule-native',
    label: 'Hyrule Native Map (ZeldaMods Open-Source)',
    attribution: 'ZeldaMods (Open Source)',
    source: 'open-source',
    bounds: BOTW_HYRULE_TILE_PRESET.bounds,
    tileSpec: {
      tileBaseUrl: BOTW_HYRULE_TILE_PRESET.tileBaseUrl,
      zoom: BOTW_HYRULE_TILE_PRESET.zoom,
      cols: BOTW_HYRULE_TILE_PRESET.cols,
      rows: BOTW_HYRULE_TILE_PRESET.rows,
      tileSize: BOTW_HYRULE_TILE_PRESET.tileSize,
    },
    categories,
    markers,
    updatedAt: new Date().toISOString(),
  });
}

async function fetchJsonWithTimeout(fetchImpl, url) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(15000) });
  if (!res?.ok) {
    throw new Error(`HTTP ${res?.status || 'error'} saat mengunduh ${url}`);
  }
  return res.json();
}

async function ensureBotwOpenSourcePack(userDataDir = '', { fetchImpl = fetch, forceRefresh = false } = {}) {
  const cachePath = path.join(getNativeMapDir(userDataDir), 'preset-botw-hyrule.json');
  if (!forceRefresh) {
    const cached = readPackFile(cachePath);
    if (cached) return cached;
  }

  try {
    const [staticData, dungeonMsg, locationMsg] = await Promise.all([
      fetchJsonWithTimeout(fetchImpl, ZELDAMODS_STATIC_URL),
      fetchJsonWithTimeout(fetchImpl, ZELDAMODS_DUNGEON_MSG_URL).catch(() => ({})),
      fetchJsonWithTimeout(fetchImpl, ZELDAMODS_LOCATION_MSG_URL).catch(() => ({})),
    ]);
    const pack = buildBotwPackFromZeldaMods({ staticData, dungeonMsg, locationMsg });
    if (pack.markers.length > 0) {
      writePackFileAtomic(cachePath, pack);
      return pack;
    }
  } catch {
    const fallbackCached = readPackFile(cachePath);
    if (fallbackCached) return fallbackCached;
  }
  return null;
}

function loadCustomNativeMapPack(gameId = 'global', userDataDir = '') {
  const filePath = path.join(getNativeMapDir(userDataDir), `custom-${safePackKey(gameId)}.json`);
  return readPackFile(filePath);
}

function saveCustomNativeMapPack(gameId = 'global', rawPack = {}, userDataDir = '') {
  const key = safePackKey(gameId);
  const pack = sanitizeNativeMapPack({
    ...rawPack,
    id: rawPack?.id || `custom-${key}`,
    source: rawPack?.source || 'rea-extracted',
    updatedAt: new Date().toISOString(),
  });
  if (pack.markers.length === 0) {
    return { ok: false, error: 'Native map pack minimal harus memiliki 1 marker valid.' };
  }
  const filePath = path.join(getNativeMapDir(userDataDir), `custom-${key}.json`);
  writePackFileAtomic(filePath, pack);
  return { ok: true, pack, filePath };
}

function loadCachedNativeMapPackSync(game, userDataDir = '') {
  if (!game) return null;
  const custom = loadCustomNativeMapPack(game.id, userDataDir);
  if (custom) return custom;
  if (isBotwLikeGame(game)) {
    return readPackFile(path.join(getNativeMapDir(userDataDir), 'preset-botw-hyrule.json'));
  }
  return null;
}

async function resolveNativeMapPackForGame(game, userDataDir = '', opts = {}) {
  if (!game) return null;
  const custom = loadCustomNativeMapPack(game.id, userDataDir);
  if (custom) return custom;
  if (isBotwLikeGame(game)) {
    return ensureBotwOpenSourcePack(userDataDir, opts);
  }
  return null;
}

function matchBotwSaveCollectibles(gameDataBuf, pack) {
  if (!Buffer.isBuffer(gameDataBuf) || !pack || !Array.isArray(pack.markers)) {
    return { collectedIds: [], stats: {} };
  }
  const meta = detectBotwEndianness(gameDataBuf);
  if (!meta) return { collectedIds: [], stats: {} };

  const gdMap = parseBotwHashPairs(gameDataBuf, meta.isBE);
  const isFlagSet = (flagName) => {
    const arr = gdMap.get(botwCrc32(flagName));
    return Boolean(arr && arr.length > 0 && (arr[0].v >>> 0) > 0);
  };

  const collectedIds = [];
  const stats = {};

  for (let i = 0; i < pack.markers.length; i += 1) {
    const m = pack.markers[i];
    const isCollectible = Boolean((m.cat === 'korok' && m.hashId) || m.flag);
    if (!isCollectible) continue;

    if (!stats[m.cat]) stats[m.cat] = { done: 0, total: 0 };
    stats[m.cat].total += 1;

    let done = false;
    if (m.cat === 'korok' && m.hashId) {
      done =
        isFlagSet(`MainField_Npc_HiddenKorokGround_${m.hashId}`) ||
        isFlagSet(`MainField_Npc_HiddenKorokFly_${m.hashId}`);
    } else if (m.flag) {
      done = isFlagSet(m.flag);
    }

    if (done) {
      collectedIds.push(m.id);
      stats[m.cat].done += 1;
    }
  }

  return { collectedIds, stats };
}

function readSaveCollectedMarkers(game, pack) {
  if (!game || !pack || !isBotwLikeGame(game)) {
    return { collectedIds: [], stats: {}, saveLabel: '', saveMtimeMs: 0 };
  }

  const slot = findNewestBotwSaveSlot(game);
  if (!slot) {
    return { collectedIds: [], stats: {}, saveLabel: '', saveMtimeMs: 0 };
  }

  const cacheKey = `${game.id}:${slot.gdPath}:${Math.round(slot.mtimeMs)}:${slot.size}`;
  if (saveMatchCache.has(cacheKey)) {
    return saveMatchCache.get(cacheKey);
  }

  try {
    const buf = fs.readFileSync(slot.gdPath);
    const matched = matchBotwSaveCollectibles(buf, pack);
    const res = {
      collectedIds: matched.collectedIds,
      stats: matched.stats,
      saveLabel: `Slot ${slot.slotName}`,
      saveMtimeMs: Math.round(slot.mtimeMs),
    };
    saveMatchCache.set(cacheKey, res);
    if (saveMatchCache.size > 24) {
      const oldestKey = saveMatchCache.keys().next().value;
      if (oldestKey) saveMatchCache.delete(oldestKey);
    }
    return res;
  } catch {
    return { collectedIds: [], stats: {}, saveLabel: '', saveMtimeMs: 0 };
  }
}

function computeWaypointNavigation(position, waypoint, bounds = null) {
  if (!position || !waypoint) return null;

  let dx = null;
  let dz = null;
  if (
    Number.isFinite(Number(position.x)) &&
    Number.isFinite(Number(position.z)) &&
    Number.isFinite(Number(waypoint.worldX)) &&
    Number.isFinite(Number(waypoint.worldZ))
  ) {
    dx = Number(waypoint.worldX) - Number(position.x);
    dz = Number(waypoint.worldZ) - Number(position.z);
  } else if (
    Number.isFinite(Number(position.mapX)) &&
    Number.isFinite(Number(position.mapY)) &&
    Number.isFinite(Number(waypoint.mapX)) &&
    Number.isFinite(Number(waypoint.mapY))
  ) {
    const b = sanitizeBounds(bounds) || BOTW_HYRULE_TILE_PRESET.bounds;
    dx = ((Number(waypoint.mapX) - Number(position.mapX)) / 100) * (b.maxX - b.minX);
    dz = ((Number(waypoint.mapY) - Number(position.mapY)) / 100) * (b.maxZ - b.minZ);
  }

  if (dx === null || dz === null) return null;

  const distanceM = Math.round(Math.hypot(dx, dz));
  // Game world compass: North = -Z (0°), East = +X (90°), South = +Z (180°), West = -X (270°)
  const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  const heading = Number(position.headingDeg);
  const relativeDeg = Number.isFinite(heading) ? (((bearingDeg - heading) % 360) + 360) % 360 : bearingDeg;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const cardinal = dirs[Math.round(bearingDeg / 45) % 8];

  return {
    distanceM,
    bearingDeg: Math.round(bearingDeg),
    relativeDeg: Math.round(relativeDeg),
    cardinal,
    arrived: distanceM <= 12,
  };
}

module.exports = {
  getNativeMapDir,
  isSafeTileTemplate,
  sanitizeTileSpec,
  sanitizeMapLayers,
  resolveLayerIdForElevation,
  sanitizeNativeMapPack,
  buildBotwPackFromZeldaMods,
  ensureBotwOpenSourcePack,
  loadCustomNativeMapPack,
  saveCustomNativeMapPack,
  loadCachedNativeMapPackSync,
  resolveNativeMapPackForGame,
  matchBotwSaveCollectibles,
  readSaveCollectedMarkers,
  computeWaypointNavigation,
};
