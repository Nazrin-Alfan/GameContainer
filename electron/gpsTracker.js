const fs = require('node:fs');
const path = require('node:path');
const { BOTW_HYRULE_TILE_PRESET, resolveTilePresetForGame } = require('./mapCatalog');
const { loadGameMapConfig } = require('./mapStore');
const { readGameProgressState } = require('./gameStateReader');
const { evaluateGameSafety } = require('./antiCheatDetector');
const { readBotwSavageWindPose } = require('./gameBarSystem');
const { findMatchingMemoryProfile, readLiveMemoryState } = require('./memoryReader');
const { loadCachedNativeMapPackSync, resolveLayerIdForElevation } = require('./nativeMapPack');

const U32_SCALE = 4294967296; // 2^32 (safe up to 2^53 without BigInt)

function readU64AsNumber(buf, off) {
  const lo = buf.readUInt32LE(off);
  const hi = buf.readUInt32LE(off + 4);
  return lo + hi * U32_SCALE;
}

/**
 * Statically parse `swgame_tables` from a Savage Wind `swgame.dll` without executing it.
 * Works across BotW 1.8.2 / 1.9.0 / future recomp builds.
 */
function parseSavageWindTables(gameDir = '') {
  const dir = String(gameDir || '').trim();
  if (!dir) return null;

  const candidates = [
    path.join(dir, 'extracted', 'swgame.dll'),
    path.join(dir, 'swgame.dll'),
  ];
  const dllPath = candidates.find((p) => fs.existsSync(p));
  if (!dllPath) return null;

  let fd;
  try {
    fd = fs.openSync(dllPath, 'r');
    const hdr = Buffer.alloc(4096);
    const hdrRead = fs.readSync(fd, hdr, 0, 4096, 0);
    if (hdrRead < 256 || hdr.readUInt16LE(0) !== 0x5a4d) return null;

    const peOff = hdr.readUInt32LE(0x3c);
    if (peOff + 160 >= hdrRead || hdr.readUInt32LE(peOff) !== 0x4550) return null;

    const numSec = hdr.readUInt16LE(peOff + 6);
    const optSize = hdr.readUInt16LE(peOff + 20);
    const optOff = peOff + 24;
    const magic = hdr.readUInt16LE(optOff);
    if (magic !== 0x20b) return null; // PE32+ only

    const imageBase = readU64AsNumber(hdr, optOff + 24);
    const exportRva = hdr.readUInt32LE(optOff + 112);
    if (!exportRva) return null;

    const secOff = optOff + optSize;
    const sections = [];
    for (let i = 0; i < numSec; i += 1) {
      const o = secOff + i * 40;
      if (o + 40 > hdrRead) break;
      sections.push({
        name: hdr.slice(o, o + 8).toString('ascii').replace(/\0/g, ''),
        vsize: hdr.readUInt32LE(o + 8),
        vaddr: hdr.readUInt32LE(o + 12),
        rsize: hdr.readUInt32LE(o + 16),
        roff: hdr.readUInt32LE(o + 20),
      });
    }

    const rvaToOff = (rva) => {
      for (const s of sections) {
        const span = Math.max(s.vsize, s.rsize);
        if (rva >= s.vaddr && rva < s.vaddr + span) {
          return s.roff + (rva - s.vaddr);
        }
      }
      return -1;
    };

    const readAtRva = (rva, len) => {
      const off = rvaToOff(rva);
      if (off < 0) return null;
      const b = Buffer.alloc(len);
      const got = fs.readSync(fd, b, 0, len, off);
      return got > 0 ? b.slice(0, got) : null;
    };

    const readCStrVa = (va) => {
      const rva = va - imageBase;
      if (rva < 0) return '';
      const b = readAtRva(rva, 128);
      if (!b) return '';
      const z = b.indexOf(0);
      return b.slice(0, z >= 0 ? z : 128).toString('utf8');
    };

    const expDir = readAtRva(exportRva, 40);
    if (!expDir || expDir.length < 40) return null;
    const numNames = expDir.readUInt32LE(24);
    const addrOfFuncs = expDir.readUInt32LE(28);
    const addrOfNames = expDir.readUInt32LE(32);
    const addrOfOrds = expDir.readUInt32LE(36);

    let tablesFnRva = 0;
    for (let i = 0; i < Math.min(numNames, 256); i += 1) {
      const nameRvaBuf = readAtRva(addrOfNames + i * 4, 4);
      if (!nameRvaBuf || nameRvaBuf.length < 4) continue;
      const nameBuf = readAtRva(nameRvaBuf.readUInt32LE(0), 64);
      if (!nameBuf) continue;
      const expName = nameBuf.toString('ascii').split('\0')[0];
      if (expName === 'swgame_tables') {
        const ordBuf = readAtRva(addrOfOrds + i * 2, 2);
        const ord = ordBuf ? ordBuf.readUInt16LE(0) : 0;
        const fnBuf = readAtRva(addrOfFuncs + ord * 4, 4);
        tablesFnRva = fnBuf ? fnBuf.readUInt32LE(0) : 0;
        break;
      }
    }
    if (!tablesFnRva) return null;

    // swgame_tables returns pointer to static GameLibTables via `lea rax, [rip + disp32]`
    const fnCode = readAtRva(tablesFnRva, 16);
    if (!fnCode || fnCode.length < 7 || fnCode[0] !== 0x48 || fnCode[1] !== 0x8d || fnCode[2] !== 0x05) {
      return null;
    }
    const disp = fnCode.readInt32LE(3);
    const tblRva = tablesFnRva + 7 + disp;
    const tbl = readAtRva(tblRva, 56);
    if (!tbl || tbl.length < 56) return null;

    const abi = tbl.readUInt32LE(0);
    const modsVa = readU64AsNumber(tbl, 16);
    const nmodsVa = readU64AsNumber(tbl, 24);
    const verVa = readU64AsNumber(tbl, 32);
    const sitesVa = readU64AsNumber(tbl, 40);
    const nsitesVa = readU64AsNumber(tbl, 48);

    const nmodsBuf = readAtRva(nmodsVa - imageBase, 4);
    const nsitesBuf = readAtRva(nsitesVa - imageBase, 4);
    const nmods = nmodsBuf ? nmodsBuf.readUInt32LE(0) : 0;
    const nsites = nsitesBuf ? nsitesBuf.readUInt32LE(0) : 0;
    const version = readCStrVa(verVa);

    const modules = [];
    if (nmods > 0 && nmods <= 64) {
      const modsBuf = readAtRva(modsVa - imageBase, nmods * 56);
      if (modsBuf) {
        for (let i = 0; i < nmods; i += 1) {
          const o = i * 56;
          if (o + 24 > modsBuf.length) break;
          modules.push({
            name: readCStrVa(readU64AsNumber(modsBuf, o)),
            base: readU64AsNumber(modsBuf, o + 8),
            size: readU64AsNumber(modsBuf, o + 16),
          });
        }
      }
    }

    const sites = {};
    if (nsites > 0 && nsites <= 512) {
      const sitesBuf = readAtRva(sitesVa - imageBase, nsites * 16);
      if (sitesBuf) {
        for (let i = 0; i < nsites; i += 1) {
          const o = i * 16;
          if (o + 16 > sitesBuf.length) break;
          const sname = readCStrVa(readU64AsNumber(sitesBuf, o));
          const saddr = readU64AsNumber(sitesBuf, o + 8);
          if (sname && saddr > 0) sites[sname] = saddr;
        }
      }
    }

    return {
      ok: true,
      dllPath,
      abi,
      version,
      modules,
      sites,
    };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
}

function clampPct(v) {
  if (!Number.isFinite(v)) return 50;
  return Math.round(Math.max(0, Math.min(100, v)) * 100) / 100;
}

function computeCalibrationFromTwoPoints(p1, p2) {
  if (!p1 || !p2) return null;
  const wx1 = Number(p1.worldX);
  const wz1 = Number(p1.worldZ);
  const mx1 = Number(p1.mapX);
  const my1 = Number(p1.mapY);
  const wx2 = Number(p2.worldX);
  const wz2 = Number(p2.worldZ);
  const mx2 = Number(p2.mapX);
  const my2 = Number(p2.mapY);
  if (
    ![wx1, wz1, mx1, my1, wx2, wz2, mx2, my2].every(Number.isFinite) ||
    Math.abs(wx2 - wx1) < 1 ||
    Math.abs(wz2 - wz1) < 1
  ) {
    return null;
  }
  return {
    p1: { worldX: wx1, worldZ: wz1, mapX: clampPct(mx1), mapY: clampPct(my1) },
    p2: { worldX: wx2, worldZ: wz2, mapX: clampPct(mx2), mapY: clampPct(my2) },
  };
}

function projectWorldToMapPercent(x, z, projection = null) {
  const wx = Number(x);
  const wz = Number(z);
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) {
    return { mapX: 50, mapY: 50, valid: false };
  }

  if (projection?.p1 && projection?.p2) {
    const cal = computeCalibrationFromTwoPoints(projection.p1, projection.p2);
    if (cal) {
      const rx = (wx - cal.p1.worldX) / (cal.p2.worldX - cal.p1.worldX);
      const rz = (wz - cal.p1.worldZ) / (cal.p2.worldZ - cal.p1.worldZ);
      return {
        mapX: clampPct(cal.p1.mapX + rx * (cal.p2.mapX - cal.p1.mapX)),
        mapY: clampPct(cal.p1.mapY + rz * (cal.p2.mapY - cal.p1.mapY)),
        valid: true,
      };
    }
  }

  const bounds = projection?.bounds || BOTW_HYRULE_TILE_PRESET.bounds;
  const spanX = bounds.maxX - bounds.minX || 12000;
  const spanZ = bounds.maxZ - bounds.minZ || 10000;
  return {
    mapX: clampPct(((wx - bounds.minX) / spanX) * 100),
    mapY: clampPct(((wz - bounds.minZ) / spanZ) * 100),
    valid: true,
  };
}

function isBotwGame(game) {
  const txt = `${game?.name || ''} ${game?.path || ''}`;
  return /\b(?:breath of the wild|botw)\b|savagewind/i.test(txt);
}

function parseNumericField(raw) {
  if (raw === null || raw === undefined || raw === '') return NaN;
  if (typeof raw === 'number') return raw;
  const num = parseFloat(String(raw).trim());
  return Number.isFinite(num) ? num : NaN;
}

function extractCoordsFromMemoryFields(fields) {
  if (!fields || typeof fields !== 'object') return null;
  const pickNum = (keys) => {
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(fields, k)) {
        const val = parseNumericField(fields[k]);
        if (Number.isFinite(val)) return val;
      }
    }
    return NaN;
  };
  const x = pickNum(['gps_x', 'player_x', 'pos_x', 'world_x', 'x']);
  const z = pickNum(['gps_z', 'player_z', 'pos_z', 'world_z', 'z']);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  const y = pickNum(['gps_y', 'player_y', 'pos_y', 'world_y', 'y']);
  const heading = pickNum(['gps_heading', 'player_heading', 'heading', 'yaw']);
  let layerId = '';
  for (const lk of ['gps_layer', 'map_layer', 'layer', 'layerId']) {
    if (typeof fields[lk] === 'string' && fields[lk].trim()) {
      layerId = fields[lk].trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 32);
      break;
    }
  }
  return {
    x,
    y: Number.isFinite(y) ? y : 0,
    z,
    headingDeg: Number.isFinite(heading) ? heading : null,
    layerId,
  };
}

function createGpsTracker({
  onPositionUpdate,
  getGameById,
  getActiveSessions,
  getSettings,
  userDataDir = '',
  readPose = readBotwSavageWindPose,
  readMemoryState = readLiveMemoryState,
  findMemoryProfile = findMatchingMemoryProfile,
} = {}) {
  const stateByGame = new Map();
  let activeGameId = '';
  let pollTimer = null;
  let pollingBusy = false;
  let tickCount = 0;

  // Per-session BotW Savage Wind discovery cache
  let swTablesCache = null; // { gameId, playerInfoAddr }
  let swCachedOffsets = { actorOff: -1, mtxOff: -1, lastFailStreak: 0 };
  let lastSavePollAt = 0;
  let lastHintCoords = null;

  const getProjectionForGame = (game, layerId = '') => {
    const cfg = loadGameMapConfig(game?.id || 'global', userDataDir);
    if ((cfg?.mode === 'local' || cfg?.mode === 'native') && cfg.calibration) {
      return cfg.calibration;
    }
    const cachedPack = loadCachedNativeMapPackSync(game, userDataDir);
    if (cachedPack) {
      if (layerId && Array.isArray(cachedPack.layers)) {
        const layerMatch = cachedPack.layers.find((l) => l.id === layerId && l.bounds);
        if (layerMatch?.bounds) return { bounds: layerMatch.bounds };
      }
      if (cachedPack.bounds) {
        return { bounds: cachedPack.bounds };
      }
    }
    const tilePreset = resolveTilePresetForGame(game);
    if (tilePreset?.bounds) {
      return { bounds: tilePreset.bounds };
    }
    return cfg?.calibration || null;
  };

  const ensureEntry = (gameId) => {
    const key = String(gameId || 'global').trim() || 'global';
    let cur = stateByGame.get(key);
    if (!cur) {
      cur = {
        gameId: key,
        enabled: false,
        source: 'idle', // 'live-ram' | 'telemetry' | 'save' | 'idle'
        statusText: 'GPS belum aktif',
        position: null,
        trail: [],
      };
      stateByGame.set(key, cur);
    }
    return cur;
  };

  const emitSnapshot = (gameId) => {
    const snap = getSnapshot(gameId);
    onPositionUpdate?.(snap);
    return snap;
  };

  const commitPosition = (game, { x, y = 0, z, headingDeg = null, layerId = '', source = 'save', statusText = '' }) => {
    const entry = ensureEntry(game.id);
    const cachedPack = loadCachedNativeMapPackSync(game, userDataDir);
    const cleanExplicitLayer =
      typeof layerId === 'string' && layerId.trim()
        ? layerId.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '').slice(0, 32)
        : '';
    const resolvedLayerId = cleanExplicitLayer || resolveLayerIdForElevation(cachedPack, y) || '';
    const proj = getProjectionForGame(game, resolvedLayerId);
    const { mapX, mapY } = projectWorldToMapPercent(x, z, proj);
    const nextPos = {
      x: Math.round(Number(x) * 10) / 10,
      y: Math.round(Number(y) * 10) / 10,
      z: Math.round(Number(z) * 10) / 10,
      headingDeg: Number.isFinite(Number(headingDeg)) ? Math.round(Number(headingDeg)) : null,
      layerId: resolvedLayerId,
      mapX,
      mapY,
      updatedAt: new Date().toISOString(),
    };
    if (Number.isFinite(Number(headingDeg))) {
      nextPos.headingDeg = Math.round(Number(headingDeg) * 10) / 10;
    }

    const prev = entry.position;
    const changed =
      !prev ||
      entry.source !== source ||
      (prev.layerId || '') !== resolvedLayerId ||
      Math.abs(prev.x - nextPos.x) >= 0.4 ||
      Math.abs(prev.z - nextPos.z) >= 0.4 ||
      (nextPos.headingDeg !== null && Math.abs((prev.headingDeg ?? 0) - nextPos.headingDeg) >= 2.5);

    entry.source = source;
    entry.statusText = statusText || entry.statusText;
    entry.position = nextPos;

    const lastTrail = entry.trail[entry.trail.length - 1];
    if (
      !lastTrail ||
      Math.hypot(lastTrail.mapX - mapX, lastTrail.mapY - mapY) >= 0.18
    ) {
      entry.trail = [...entry.trail.slice(-79), { mapX, mapY }];
    }

    if (changed) {
      emitSnapshot(game.id);
    }
    return changed;
  };

  const pollSaveFallback = async (game) => {
    try {
      const state = await readGameProgressState(game, getSettings?.() || {}, { userDataDir });
      const coords = state?.fields?.coords;
      if (coords && Number.isFinite(Number(coords.x)) && Number.isFinite(Number(coords.z))) {
        lastHintCoords = {
          x: Number(coords.x),
          y: Number(coords.y || 0),
          z: Number(coords.z),
        };
        const entry = ensureEntry(game.id);
        if (entry.source !== 'live-ram' && entry.source !== 'telemetry') {
          commitPosition(game, {
            x: coords.x,
            y: coords.y || 0,
            z: coords.z,
            source: 'save',
            statusText: `Posisi Save (${state.fields.location || state.sourceLabel || 'Offline'})`,
          });
        }
      }
    } catch {
      // ignore save fallback read failure
    }
  };

  const pollTick = async () => {
    if (pollingBusy || !activeGameId) return;
    const game = getGameById?.(activeGameId);
    if (!game) {
      stop();
      return;
    }

    const entry = ensureEntry(activeGameId);
    if (!entry.enabled) {
      stop();
      return;
    }

    const verdict = evaluateGameSafety(game);
    if (!verdict.allowed) {
      entry.enabled = false;
      entry.source = 'idle';
      entry.statusText = 'Terkunci oleh proteksi anti-cheat';
      emitSnapshot(game.id);
      stop();
      return;
    }

    pollingBusy = true;
    tickCount += 1;
    let nextDelayMs = 2000;
    try {
      const now = Date.now();
      const sessions = getActiveSessions?.() || [];
      const activeSess = sessions.find((s) => s.id === game.id);
      const pid = Number(activeSess?.pid || 0);

      const saveIntervalMs = entry.source === 'live-ram' ? 20000 : 6000;
      if (!lastHintCoords || now - lastSavePollAt >= saveIntervalMs) {
        lastSavePollAt = now;
        await pollSaveFallback(game);
        if (!activeGameId || !entry.enabled) return;
      }

      const startedAtMs =
        typeof activeSess?.startedAt === 'number'
          ? activeSess.startedAt
          : Date.parse(activeSess?.startedAt || '');
      const booting = Boolean(Number.isFinite(startedAtMs) && now - startedAtMs < 8000);
      if (pid > 4 && isBotwGame(game) && !booting) {
        if (!swTablesCache || swTablesCache.gameId !== game.id) {
          const root = game.installDir || (game.path ? path.dirname(game.path) : '');
          const parsed = parseSavageWindTables(root);
          swTablesCache = {
            gameId: game.id,
            playerInfoAddr: parsed?.sites?.player_info || 0,
          };
        }

        if (swTablesCache.playerInfoAddr > 0) {
          const pose = await readPose(pid, {
            playerInfoAddr: String(swTablesCache.playerInfoAddr),
            hintX: lastHintCoords?.x ?? null,
            hintY: lastHintCoords?.y ?? null,
            hintZ: lastHintCoords?.z ?? null,
            cachedActorOff: swCachedOffsets.actorOff,
            cachedMtxOff: swCachedOffsets.mtxOff,
          });
          if (!activeGameId || !entry.enabled) return;

          if (pose?.ok) {
            swCachedOffsets = {
              actorOff: Number.isFinite(Number(pose.actorOff)) ? Number(pose.actorOff) : -1,
              mtxOff: Number.isFinite(Number(pose.mtxOff)) ? Number(pose.mtxOff) : -1,
              lastFailStreak: 0,
            };
            commitPosition(game, {
              x: pose.x,
              y: pose.y,
              z: pose.z,
              headingDeg: pose.headingDeg,
              source: 'live-ram',
              statusText: 'GPS Live Aktif (Savage Wind)',
            });
            nextDelayMs = 350;
            return;
          }

          if (pose?.skipped) {
            nextDelayMs = 500;
            return;
          }

          swCachedOffsets.lastFailStreak += 1;
          if (swCachedOffsets.lastFailStreak >= 10) {
            swCachedOffsets = { actorOff: -1, mtxOff: -1, lastFailStreak: 0 };
          }
          nextDelayMs = 2000;
          return;
        }
      } else if (pid > 4 && !booting) {
        const memProfile = findMemoryProfile?.(game, userDataDir);
        if (memProfile) {
          const memState = await readMemoryState?.(game, pid, userDataDir);
          if (!activeGameId || !entry.enabled) return;
          const coords = extractCoordsFromMemoryFields(memState?.fields);
          if (coords) {
            commitPosition(game, {
              x: coords.x,
              y: coords.y,
              z: coords.z,
              headingDeg: coords.headingDeg,
              layerId: coords.layerId,
              source: 'live-ram',
              statusText: `GPS Live Aktif (${memState?.sourceLabel || memProfile.title || 'Memory Profile'})`,
            });
            nextDelayMs = 400;
            return;
          }
        }
        if (entry.source === 'idle') {
          entry.statusText = 'Menunggu koordinat save / telemetry...';
          if (tickCount === 1) emitSnapshot(game.id);
        }
      } else if (entry.source === 'idle') {
        entry.statusText = booting
          ? 'Menunggu inisialisasi game...'
          : pid > 4
            ? 'Menunggu koordinat save / telemetry...'
            : 'Menunggu game dijalankan...';
        if (tickCount === 1) emitSnapshot(game.id);
      }
    } finally {
      pollingBusy = false;
      if (activeGameId && ensureEntry(activeGameId).enabled) {
        pollTimer = setTimeout(() => {
          pollTimer = null;
          pollTick().catch(() => {});
        }, nextDelayMs);
      }
    }
  };

  function getSnapshot(gameId = activeGameId || 'global') {
    const entry = ensureEntry(gameId);
    return {
      ...entry,
      position: entry.position ? { ...entry.position } : null,
      trail: [...entry.trail],
    };
  }

  function start(gameId) {
    const game = getGameById?.(gameId);
    if (!game) {
      return { ok: false, error: 'Game tidak ditemukan.' };
    }
    const verdict = evaluateGameSafety(game);
    if (!verdict.allowed) {
      return {
        ok: false,
        blocked: true,
        error: verdict.reasons?.[0] || 'GPS Live dikunci untuk game online atau anti-cheat.',
      };
    }

    if (activeGameId && activeGameId !== game.id) {
      const prev = ensureEntry(activeGameId);
      prev.enabled = false;
    }

    activeGameId = game.id;
    pollingBusy = false;
    swTablesCache = null;
    swCachedOffsets = { actorOff: -1, mtxOff: -1, lastFailStreak: 0 };
    lastSavePollAt = 0;
    lastHintCoords = null;
    tickCount = 0;

    const entry = ensureEntry(game.id);
    entry.enabled = true;
    entry.statusText = 'Mengaktifkan GPS Tracker...';

    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    pollTick().catch(() => {});

    return { ok: true, snapshot: emitSnapshot(game.id) };
  }

  function stop(gameId = '') {
    const targetId = gameId || activeGameId;
    if ((!gameId || gameId === activeGameId) && pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (targetId) {
      const entry = ensureEntry(targetId);
      entry.enabled = false;
      if (entry.source === 'live-ram') entry.source = 'save';
      entry.statusText = 'GPS dijeda';
      emitSnapshot(targetId);
    }
    if (!gameId || gameId === activeGameId) {
      activeGameId = '';
    }
    return { ok: true, snapshot: targetId ? getSnapshot(targetId) : null };
  }

  function clearTrail(gameId = activeGameId || 'global') {
    const entry = ensureEntry(gameId);
    entry.trail = entry.position ? [{ mapX: entry.position.mapX, mapY: entry.position.mapY }] : [];
    return emitSnapshot(gameId);
  }

  function ingestTelemetry({ gameId = '', x, y = 0, z, headingDeg = null, layerId = '' } = {}) {
    const targetId = String(gameId || activeGameId || '').trim();
    const game = targetId ? getGameById?.(targetId) : null;
    if (!game) return { ok: false, error: 'Game target telemetry tidak ditemukan.' };
    const verdict = evaluateGameSafety(game);
    if (!verdict.allowed) return { ok: false, blocked: true, error: 'Terkunci oleh anti-cheat.' };
    if (!Number.isFinite(Number(x)) || !Number.isFinite(Number(z))) {
      return { ok: false, error: 'Koordinat x/z tidak valid.' };
    }
    const entry = ensureEntry(game.id);
    entry.enabled = true;
    commitPosition(game, {
      x: Number(x),
      y: Number(y || 0),
      z: Number(z),
      headingDeg,
      layerId,
      source: 'telemetry',
      statusText: 'GPS Telemetry Bridge Aktif',
    });
    return { ok: true, snapshot: getSnapshot(game.id) };
  }

  return {
    start,
    stop,
    clearTrail,
    getSnapshot,
    ingestTelemetry,
  };
}

module.exports = {
  parseSavageWindTables,
  computeCalibrationFromTwoPoints,
  projectWorldToMapPercent,
  isBotwGame,
  extractCoordsFromMemoryFields,
  createGpsTracker,
};
