const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { decompressOodleSaveFile } = require('./gameBarSystem');
const { readLiveMemoryState, findMatchingMemoryProfile } = require('./memoryReader');
const { loadStateProfile, executeStateProfile } = require('./stateProfileEngine');

const stateReadCache = new Map();
let cachedOodleDll = null;

function readNullTerminatedUtf8(buf, offset, maxLen = 192) {
  if (!buf || !Number.isFinite(offset) || offset <= 0 || offset >= buf.length) return '';
  let end = offset;
  const limit = Math.min(buf.length, offset + maxLen);
  while (end < limit && buf[end] !== 0) {
    end += 1;
  }
  const slice = buf.subarray(offset, end);
  // Strip any leading non-printable bytes
  let clean = slice.toString('utf8').replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim();
  return clean;
}

function cleanIdentifierLabel(raw = '') {
  const s = String(raw || '')
    .replace(/^(Weapon|Item|Get|Quest|Main|Clear|Special|Product|Battle|Infra)_/i, '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  return s || String(raw || '');
}

// =====================================================================
// Longshot (Zelda: Ocarina of Time PC Port) Save Reader
// =====================================================================

function parseLongshotCaptionBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x30) return null;
  if (buf.readUInt32LE(0) !== 0x01020304) return null;

  const dataStart = buf.readUInt32LE(8);
  if (dataStart < 0x30 || dataStart > buf.length) return null;

  const map = new Map();
  for (let off = 0x28; off + 8 <= dataStart; off += 8) {
    const hash = buf.readUInt32LE(off);
    const val = buf.readUInt32LE(off + 4);
    if (hash !== 0) {
      map.set(hash, val);
    }
  }

  const currentQuarterHearts = map.get(0x74bd05d0) ?? null;
  const maxQuarterHearts = map.get(0x1e55ecc5) ?? null;
  const year = map.get(0x9811a3f7) ?? null;
  const month = map.get(0xdfd840d3) ?? null;
  const day = map.get(0xbd46f485) ?? null;
  const hour = map.get(0xdc941483) ?? null;
  const minute = map.get(0x5ee50bed) ?? null;
  const second = map.get(0x27853bf7) ?? null;

  const locationOff = map.get(0xf74e0e8e) || 0;
  const sceneOff = map.get(0x0cccc6cd) || 0;
  const posOff = map.get(0x8b26618e) || 0;

  const location = locationOff ? readNullTerminatedUtf8(buf, locationOff) : '';
  const scene = sceneOff ? readNullTerminatedUtf8(buf, sceneOff) : '';

  let coords = null;
  if (posOff > 0 && posOff + 12 <= buf.length) {
    const x = buf.readFloatLE(posOff);
    const y = buf.readFloatLE(posOff + 4);
    const z = buf.readFloatLE(posOff + 8);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      coords = {
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        z: Math.round(z * 10) / 10,
      };
    }
  }

  let saveTimestamp = '';
  if (year && month && day) {
    const pad = (n) => String(n || 0).padStart(2, '0');
    saveTimestamp = `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
  }

  return {
    currentHearts: currentQuarterHearts != null ? Number((currentQuarterHearts / 4).toFixed(2)) : null,
    maxHearts: maxQuarterHearts != null ? Number((maxQuarterHearts / 4).toFixed(2)) : null,
    location,
    scene,
    coords,
    saveTimestamp,
  };
}

function parseLongshotProgressBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x30) return null;
  if (buf.readUInt32LE(0) !== 0x01020304) return null;

  const dataStart = buf.readUInt32LE(8);
  if (dataStart < 0x30 || dataStart > buf.length) return null;

  const pool = buf.subarray(dataStart).toString('latin1');
  const rawMatches = pool.match(/[A-Za-z][A-Za-z0-9_]{3,60}/g) || [];
  const uniq = Array.from(new Set(rawMatches));

  const weapons = [];
  const items = [];
  const stonesAndMedallions = [];
  const questFlags = [];
  let era = '';

  for (const token of uniq) {
    if (/^Weapon_/i.test(token)) {
      weapons.push(cleanIdentifierLabel(token));
    } else if (/^Item_(Stone|Medallion)_/i.test(token)) {
      stonesAndMedallions.push(cleanIdentifierLabel(token));
    } else if (/^Item_/i.test(token)) {
      items.push(cleanIdentifierLabel(token));
    } else if (/^(Get|Quest|Main|Clear)_/i.test(token)) {
      questFlags.push(token);
    } else if (/^Adult$/i.test(token) || /_Adult$/i.test(token)) {
      era = 'Adult';
    } else if (!era && (/^Child$/i.test(token) || /_Child$/i.test(token))) {
      era = 'Child';
    }
  }

  return {
    era: era || 'Child',
    weapons: Array.from(new Set(weapons)),
    items: Array.from(new Set(items)),
    stonesAndMedallions: Array.from(new Set(stonesAndMedallions)),
    questFlags: Array.from(new Set(questFlags)),
  };
}

function isLongshotGame(game) {
  const hay = [game?.name, game?.path, game?.installDir, game?.processName].filter(Boolean).join(' ').toLowerCase();
  return /longshot|ocarina\s+of\s+time/.test(hay);
}

function readLongshotGameState(game) {
  const localAppData = process.env.LOCALAPPDATA || '';
  if (!localAppData) return null;
  const profilesDir = path.join(localAppData, 'Longshot', 'data', 'profiles');
  if (!fs.existsSync(profilesDir)) return null;

  const candidates = [];
  let profileDirs = [];
  try {
    profileDirs = fs.readdirSync(profilesDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return null;
  }

  for (const pDir of profileDirs) {
    const profBase = path.join(profilesDir, pDir.name);
    const saveBranches = [
      path.join(profBase, 'saves', 'save-work'),
      path.join(profBase, 'saves', 'save'),
    ];
    for (const branch of saveBranches) {
      if (!fs.existsSync(branch)) continue;
      let userDirs = [];
      try {
        userDirs = fs.readdirSync(branch, { withFileTypes: true }).filter((d) => d.isDirectory());
      } catch {
        continue;
      }
      for (const uDir of userDirs) {
        const uPath = path.join(branch, uDir.name);
        let slots = [];
        try {
          slots = fs
            .readdirSync(uPath, { withFileTypes: true })
            .filter((d) => d.isDirectory() && /^slot_/i.test(d.name));
        } catch {
          continue;
        }
        for (const sl of slots) {
          const slotPath = path.join(uPath, sl.name);
          const capPath = path.join(slotPath, 'caption.sav');
          const progPath = path.join(slotPath, 'progress.sav');
          const capStat = fs.existsSync(capPath) ? fs.statSync(capPath) : null;
          const progStat = fs.existsSync(progPath) ? fs.statSync(progPath) : null;
          const mtimeMs = Math.max(capStat?.mtimeMs || 0, progStat?.mtimeMs || 0);
          if (mtimeMs > 0) {
            candidates.push({
              profileName: pDir.name,
              profileJsonPath: path.join(profBase, 'profile.json'),
              slotName: sl.name,
              capPath: capStat ? capPath : '',
              progPath: progStat ? progPath : '',
              mtimeMs,
            });
          }
        }
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const newest = candidates[0];

  const cacheKey = `${game?.id || 'longshot'}:longshot:${Math.round(newest.mtimeMs)}`;
  if (stateReadCache.has(cacheKey)) {
    return stateReadCache.get(cacheKey);
  }

  const caption = newest.capPath ? parseLongshotCaptionBuffer(fs.readFileSync(newest.capPath)) : null;
  const progress = newest.progPath ? parseLongshotProgressBuffer(fs.readFileSync(newest.progPath)) : null;

  let activeMods = [];
  if (newest.profileJsonPath && fs.existsSync(newest.profileJsonPath)) {
    try {
      const pj = JSON.parse(fs.readFileSync(newest.profileJsonPath, 'utf8'));
      if (Array.isArray(pj.mods)) {
        activeMods = pj.mods.filter((m) => m?.on !== false && m?.id).map((m) => m.id);
      }
    } catch {}
  }

  const heartsText =
    caption?.currentHearts != null && caption?.maxHearts != null
      ? `${caption.currentHearts}/${caption.maxHearts} Hearts`
      : '';
  const locationText = caption?.location ? cleanIdentifierLabel(caption.location) : '';
  const eraText = progress?.era || (caption?.scene?.includes('_Adult') ? 'Adult' : 'Child');
  const questText = progress?.questFlags?.[0] ? cleanIdentifierLabel(progress.questFlags[0]) : '';

  const summaryParts = [];
  if (heartsText) summaryParts.push(`♥ ${heartsText}`);
  if (locationText) summaryParts.push(`${locationText} (${eraText})`);
  if (questText) summaryParts.push(`Misi: ${questText}`);
  if (progress) {
    summaryParts.push(`${progress.weapons.length} senjata, ${progress.items.length} item`);
  }

  const promptLines = [
    `Engine / Source Save: Longshot PC Port (${newest.slotName}, profil "${newest.profileName}")`,
    heartsText ? `Kesehatan: ${heartsText}` : '',
    locationText ? `Lokasi Saat Ini: ${locationText}${caption?.scene ? ` (${caption.scene})` : ''}` : '',
    `Era Karakter: ${eraText}`,
    caption?.coords ? `Koordinat Pemain: X=${caption.coords.x}, Y=${caption.coords.y}, Z=${caption.coords.z}` : '',
    progress?.stonesAndMedallions?.length
      ? `Spiritual Stones / Medallions: ${progress.stonesAndMedallions.join(', ')}`
      : '',
    progress?.weapons?.length ? `Senjata & Perisai: ${progress.weapons.join(', ')}` : '',
    progress?.items?.length ? `Item Inventori Kunci: ${progress.items.join(', ')}` : '',
    progress?.questFlags?.length
      ? `Flag Misi / Progres Aktif: ${progress.questFlags.map(cleanIdentifierLabel).join(', ')}`
      : '',
    activeMods.length ? `Mod Aktif: ${activeMods.join(', ')}` : '',
    caption?.saveTimestamp ? `Waktu Save Terakhir: ${caption.saveTimestamp}` : '',
  ].filter(Boolean);

  const result = {
    ok: true,
    gameType: 'longshot_zelda_oot',
    sourceLabel: `Save Longshot (${newest.slotName})`,
    summaryLine: summaryParts.join(' • ') || 'Save Longshot terbaca',
    fields: {
      slot: newest.slotName,
      hearts: heartsText,
      location: locationText,
      scene: caption?.scene || '',
      era: eraText,
      coords: caption?.coords || null,
      weapons: progress?.weapons || [],
      items: progress?.items || [],
      stonesAndMedallions: progress?.stonesAndMedallions || [],
      questFlags: progress?.questFlags || [],
      activeMods,
    },
    promptBlock: promptLines.join('\n'),
    updatedAt: new Date(newest.mtimeMs).toISOString(),
  };

  stateReadCache.set(cacheKey, result);
  return result;
}

// =====================================================================
// Palworld UE5 GVAS Binary Save Reader
// =====================================================================

function makeGvasFStringBuf(str) {
  const b = Buffer.from(`${str}\0`, 'ascii');
  const out = Buffer.allocUnsafe(4 + b.length);
  out.writeInt32LE(b.length, 0);
  b.copy(out, 4);
  return out;
}

function readGvasFString(buf, pos) {
  if (!buf || pos + 4 > buf.length) return { pos, value: '' };
  const len = buf.readInt32LE(pos);
  let cursor = pos + 4;
  if (len === 0) return { pos: cursor, value: '' };
  if (len > 0) {
    if (cursor + len > buf.length) return { pos: buf.length, value: '' };
    const value = buf.subarray(cursor, cursor + Math.max(0, len - 1)).toString('utf8');
    return { pos: cursor + len, value };
  }
  const byteLen = -len * 2;
  if (cursor + byteLen > buf.length) return { pos: buf.length, value: '' };
  const value = buf.subarray(cursor, cursor + Math.max(0, byteLen - 2)).toString('utf16le');
  return { pos: cursor + byteLen, value };
}

const GVAS_TYPE_INT = makeGvasFStringBuf('IntProperty');
const GVAS_TYPE_STR = makeGvasFStringBuf('StrProperty');
const GVAS_TYPE_ARRAY = makeGvasFStringBuf('ArrayProperty');
const GVAS_TYPE_MAP = makeGvasFStringBuf('MapProperty');
const GVAS_TYPE_NAME = makeGvasFStringBuf('NameProperty');
const GVAS_TYPE_BOOL = makeGvasFStringBuf('BoolProperty');

function findGvasPropertyHeader(buf, propName, expectedTypeBuf, startAt = 0, endAt = buf.length) {
  const nameBuf = makeGvasFStringBuf(propName);
  let idx = Math.max(0, startAt);
  const bound = Math.min(buf.length, endAt);
  while (idx < bound) {
    const hit = buf.indexOf(nameBuf, idx);
    if (hit < 0 || hit >= bound) return null;
    const typePos = hit + nameBuf.length;
    if (
      typePos + expectedTypeBuf.length + 9 <= buf.length &&
      buf.subarray(typePos, typePos + expectedTypeBuf.length).equals(expectedTypeBuf)
    ) {
      const sizeOffset = typePos + expectedTypeBuf.length;
      const payloadSize = Number(buf.readBigUInt64LE(sizeOffset));
      return { nameStart: hit, sizeOffset, payloadSize, afterSize: sizeOffset + 8 };
    }
    idx = hit + 4;
  }
  return null;
}

function skipGvasPropertyGuid(buf, pos) {
  if (pos >= buf.length) return pos;
  const hasGuid = buf[pos];
  return pos + 1 + (hasGuid === 1 ? 16 : 0);
}

function readGvasIntProperty(buf, propName, startAt = 0) {
  const hdr = findGvasPropertyHeader(buf, propName, GVAS_TYPE_INT, startAt);
  if (!hdr) return null;
  const valOffset = skipGvasPropertyGuid(buf, hdr.afterSize);
  if (valOffset + 4 > buf.length) return null;
  return buf.readInt32LE(valOffset);
}

function readGvasStrProperty(buf, propName, startAt = 0) {
  const hdr = findGvasPropertyHeader(buf, propName, GVAS_TYPE_STR, startAt);
  if (!hdr) return '';
  const valOffset = skipGvasPropertyGuid(buf, hdr.afterSize);
  return readGvasFString(buf, valOffset).value;
}

function readGvasNameArrayProperty(buf, propName, startAt = 0) {
  const hdr = findGvasPropertyHeader(buf, propName, GVAS_TYPE_ARRAY, startAt);
  if (!hdr) return [];
  const inner = readGvasFString(buf, hdr.afterSize);
  if (inner.value !== 'NameProperty') return [];
  let pos = skipGvasPropertyGuid(buf, inner.pos);
  if (pos + 4 > buf.length) return [];
  const count = buf.readUInt32LE(pos);
  pos += 4;
  const out = [];
  const cap = Math.min(count, 500);
  for (let i = 0; i < cap && pos < buf.length; i += 1) {
    const item = readGvasFString(buf, pos);
    pos = item.pos;
    if (item.value) out.push(item.value);
  }
  return out;
}

function readGvasNameIntMap(buf, propName, startAt = 0) {
  const hdr = findGvasPropertyHeader(buf, propName, GVAS_TYPE_MAP, startAt);
  if (!hdr) return [];
  const kType = readGvasFString(buf, hdr.afterSize);
  const vType = readGvasFString(buf, kType.pos);
  if (kType.value !== 'NameProperty' || vType.value !== 'IntProperty') return [];
  let pos = skipGvasPropertyGuid(buf, vType.pos);
  if (pos + 8 > buf.length) return [];
  pos += 4; // numKeysToRemove
  const count = buf.readUInt32LE(pos);
  pos += 4;
  const entries = [];
  const cap = Math.min(count, 400);
  for (let i = 0; i < cap && pos + 8 <= buf.length; i += 1) {
    const key = readGvasFString(buf, pos);
    pos = key.pos;
    if (pos + 4 > buf.length) break;
    const val = buf.readInt32LE(pos);
    pos += 4;
    if (key.value) entries.push({ name: key.value, count: val });
  }
  return entries;
}

function readGvasNameBoolMap(buf, propName, startAt = 0) {
  const hdr = findGvasPropertyHeader(buf, propName, GVAS_TYPE_MAP, startAt);
  if (!hdr) return [];
  const kType = readGvasFString(buf, hdr.afterSize);
  const vType = readGvasFString(buf, kType.pos);
  if (kType.value !== 'NameProperty' || vType.value !== 'BoolProperty') return [];
  let pos = skipGvasPropertyGuid(buf, vType.pos);
  if (pos + 8 > buf.length) return [];
  pos += 4; // numKeysToRemove
  const count = buf.readUInt32LE(pos);
  pos += 4;
  const entries = [];
  const cap = Math.min(count, 600);
  for (let i = 0; i < cap && pos < buf.length; i += 1) {
    const key = readGvasFString(buf, pos);
    pos = key.pos;
    if (pos + 1 > buf.length) break;
    const val = buf[pos] !== 0;
    pos += 1;
    if (key.value) entries.push({ name: key.value, value: val });
  }
  return entries;
}

function extractOrderedQuestNames(buf, startAt = 0) {
  const startHdr = findGvasPropertyHeader(buf, 'OrderedQuestArray_FullRelease', GVAS_TYPE_ARRAY, startAt);
  if (!startHdr) return { activeQuests: [], hiddenTriggers: 0 };

  const endHdr = findGvasPropertyHeader(
    buf,
    'CompletedQuestArray_FullRelease',
    GVAS_TYPE_ARRAY,
    startHdr.afterSize
  );
  const sliceEnd = endHdr ? endHdr.nameStart : buf.length;
  const qNameBuf = makeGvasFStringBuf('QuestName');
  const activeQuests = [];
  let hiddenTriggers = 0;
  let pos = startHdr.afterSize;

  while (pos < sliceEnd) {
    const hit = buf.indexOf(qNameBuf, pos);
    if (hit < 0 || hit >= sliceEnd) break;
    const typePos = hit + qNameBuf.length;
    if (
      typePos + GVAS_TYPE_NAME.length + 9 <= sliceEnd &&
      buf.subarray(typePos, typePos + GVAS_TYPE_NAME.length).equals(GVAS_TYPE_NAME)
    ) {
      const valOff = skipGvasPropertyGuid(buf, typePos + GVAS_TYPE_NAME.length + 8);
      const qStr = readGvasFString(buf, valOff);
      if (qStr.value) {
        if (/^Hidden_/i.test(qStr.value)) hiddenTriggers += 1;
        else activeQuests.push(qStr.value);
      }
      pos = Math.max(hit + 4, qStr.pos);
    } else {
      pos = hit + 4;
    }
  }

  return {
    activeQuests: Array.from(new Set(activeQuests)),
    hiddenTriggers,
  };
}

function parsePalworldLevelMetaGvas(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 32) return null;
  if (buf.subarray(0, 4).toString('ascii') !== 'GVAS') return null;

  const anchor = Math.max(0, buf.indexOf(Buffer.from('PalWorldBaseInfoSaveData', 'ascii')));
  return {
    worldName: readGvasStrProperty(buf, 'WorldName', anchor),
    hostPlayerName: readGvasStrProperty(buf, 'HostPlayerName', anchor),
    hostPlayerLevel: readGvasIntProperty(buf, 'HostPlayerLevel', anchor),
    inGameDay: readGvasIntProperty(buf, 'InGameDay', anchor),
  };
}

function parsePalworldPlayerGvas(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 64) return null;
  if (buf.subarray(0, 4).toString('ascii') !== 'GVAS') return null;

  const anchor = Math.max(0, buf.indexOf(Buffer.from('PalWorldPlayerSaveData', 'ascii')));
  const technologyPoints = readGvasIntProperty(buf, 'TechnologyPoint', anchor);
  const unlockedRecipes = readGvasNameArrayProperty(buf, 'UnlockedRecipeTechnologyNames', anchor);
  const palCaptureEntries = readGvasNameIntMap(buf, 'PalCaptureCount', anchor);
  const relicCount = readGvasIntProperty(buf, 'RelicPossessNum', anchor);
  const fastTravelEntries = readGvasNameBoolMap(buf, 'FastTravelPointUnlockFlag', anchor);
  const areaEntries = readGvasNameBoolMap(buf, 'FindAreaFlagMap', anchor);
  const orderedQuests = extractOrderedQuestNames(buf, anchor);
  const completedQuests = readGvasNameArrayProperty(buf, 'CompletedQuestArray_FullRelease', anchor);

  const totalPalsCaptured = palCaptureEntries.reduce((acc, p) => acc + Math.max(0, Number(p.count) || 0), 0);
  const topCapturedPals = [...palCaptureEntries]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((p) => `${cleanIdentifierLabel(p.name)} (${p.count})`);

  return {
    technologyPoints,
    unlockedRecipesCount: unlockedRecipes.length,
    recentRecipes: unlockedRecipes.slice(-6).map(cleanIdentifierLabel),
    uniquePalsCaptured: palCaptureEntries.length,
    totalPalsCaptured,
    topCapturedPals,
    lifmunkEffigies: relicCount,
    fastTravelCount: fastTravelEntries.filter((e) => e.value).length,
    discoveredAreas: areaEntries.filter((e) => e.value).map((e) => cleanIdentifierLabel(e.name)),
    activeQuests: orderedQuests.activeQuests,
    hiddenQuestTriggers: orderedQuests.hiddenTriggers,
    completedQuests,
  };
}

function findOodleDllPath(game = null, settings = {}) {
  if (cachedOodleDll && fs.existsSync(cachedOodleDll)) {
    return cachedOodleDll;
  }

  const roots = [];
  const addRoot = (dir) => {
    if (dir && typeof dir === 'string' && fs.existsSync(dir)) {
      const clean = path.win32.resolve(dir);
      if (!roots.some((r) => r.toLowerCase() === clean.toLowerCase())) roots.push(clean);
    }
  };

  if (game?.installDir) addRoot(game.installDir);
  if (game?.path) addRoot(path.dirname(game.path));
  if (settings?.defaultScanFolder) addRoot(settings.defaultScanFolder);
  for (const dir of ['D:\\GAME', 'D:\\Games', 'D:\\Game Directory', 'C:\\Program Files (x86)\\Steam\\steamapps\\common']) {
    addRoot(dir);
  }

  const targetNames = ['oo2core_9_win64.dll', 'oo2core_8_win64.dll', 'oo2core_7_win64.dll'];
  const skipDirs = new Set(['content', 'movies', 'paks', 'textures', 'node_modules', '$recycle.bin']);

  for (const root of roots) {
    let found = '';
    const walk = (dir, depth) => {
      if (found || depth > 4) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (found) break;
        const full = path.join(dir, ent.name);
        if (ent.isFile() && targetNames.includes(ent.name.toLowerCase())) {
          found = full;
          break;
        }
        if (ent.isDirectory() && depth < 4 && !skipDirs.has(ent.name.toLowerCase())) {
          walk(full, depth + 1);
        }
      }
    };
    walk(root, 0);
    if (found) {
      cachedOodleDll = found;
      return found;
    }
  }
  return '';
}

async function decompressPalworldSavFile(filePath, game, settings) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath);
  if (raw.length < 13) return null;
  if (raw.subarray(0, 4).toString('ascii') === 'GVAS') return raw;

  const magic = raw.subarray(8, 11).toString('ascii');
  const saveType = raw[11];

  if (magic === 'PlZ') {
    let out = zlib.inflateSync(raw.subarray(12));
    if (saveType === 0x32) out = zlib.inflateSync(out);
    return out;
  }

  if (magic === 'PlM') {
    const dllPath = findOodleDllPath(game, settings);
    if (!dllPath) return null;
    return decompressOodleSaveFile(dllPath, filePath);
  }

  return null;
}

function isPalworldGame(game) {
  const hay = [game?.name, game?.path, game?.installDir, game?.processName].filter(Boolean).join(' ').toLowerCase();
  return /\bpalworld\b|palserver/i.test(hay);
}

async function readPalworldGameState(game, settings = {}) {
  const localAppData = process.env.LOCALAPPDATA || '';
  if (!localAppData) return null;
  const saveGamesDir = path.join(localAppData, 'Pal', 'Saved', 'SaveGames');
  if (!fs.existsSync(saveGamesDir)) return null;

  const worlds = [];
  const walkWorlds = (dir, depth) => {
    if (depth > 3) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      if (['backup', 'local', 'world', 'players'].includes(ent.name.toLowerCase())) continue;
      const full = path.join(dir, ent.name);
      const lmPath = path.join(full, 'LevelMeta.sav');
      if (fs.existsSync(lmPath)) {
        const playersDir = path.join(full, 'Players');
        let newestPlayer = '';
        let maxMtime = fs.statSync(lmPath).mtimeMs;
        if (fs.existsSync(playersDir)) {
          try {
            const pFiles = fs
              .readdirSync(playersDir, { withFileTypes: true })
              .filter((f) => f.isFile() && f.name.toLowerCase().endsWith('.sav'))
              .map((f) => {
                const fp = path.join(playersDir, f.name);
                return { fp, mtimeMs: fs.statSync(fp).mtimeMs };
              })
              .sort((a, b) => b.mtimeMs - a.mtimeMs);
            if (pFiles[0]) {
              newestPlayer = pFiles[0].fp;
              maxMtime = Math.max(maxMtime, pFiles[0].mtimeMs);
            }
          } catch {}
        }
        worlds.push({ worldDir: full, levelMetaPath: lmPath, playerPath: newestPlayer, mtimeMs: maxMtime });
      } else {
        walkWorlds(full, depth + 1);
      }
    }
  };
  walkWorlds(saveGamesDir, 0);

  if (worlds.length === 0) return null;
  worlds.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const activeWorld = worlds[0];

  const cacheKey = `${game?.id || 'palworld'}:palworld:${Math.round(activeWorld.mtimeMs)}`;
  if (stateReadCache.has(cacheKey)) {
    return stateReadCache.get(cacheKey);
  }

  const [lmBuf, plBuf] = await Promise.all([
    decompressPalworldSavFile(activeWorld.levelMetaPath, game, settings),
    activeWorld.playerPath ? decompressPalworldSavFile(activeWorld.playerPath, game, settings) : Promise.resolve(null),
  ]);

  const meta = lmBuf ? parsePalworldLevelMetaGvas(lmBuf) : null;
  const player = plBuf ? parsePalworldPlayerGvas(plBuf) : null;
  if (!meta && !player) return null;

  const summaryParts = [];
  if (meta?.hostPlayerLevel != null) summaryParts.push(`Lv. ${meta.hostPlayerLevel}`);
  if (meta?.inGameDay != null) summaryParts.push(`Hari ${meta.inGameDay}`);
  if (meta?.worldName) summaryParts.push(meta.worldName);
  if (player) summaryParts.push(`${player.uniquePalsCaptured} spesies Pal`);
  if (player?.activeQuests?.length) {
    summaryParts.push(`Misi: ${player.activeQuests.map(cleanIdentifierLabel).join(', ')}`);
  }

  const promptLines = [
    `Engine / Source Save: Palworld GVAS (World "${meta?.worldName || 'Unknown'}")`,
    meta?.hostPlayerName || meta?.hostPlayerLevel != null
      ? `Pemain: ${meta?.hostPlayerName || 'Player'} | Level ${meta?.hostPlayerLevel ?? '?'} | Hari ke-${meta?.inGameDay ?? '?'}`
      : '',
    player?.technologyPoints != null
      ? `Technology Points: ${player.technologyPoints} | Resep Terbuka: ${player.unlockedRecipesCount}`
      : '',
    player?.recentRecipes?.length ? `Teknologi Terbaru: ${player.recentRecipes.join(', ')}` : '',
    player
      ? `Pal Tertangkap: ${player.uniquePalsCaptured} spesies (Total ${player.totalPalsCaptured} kali)${
          player.topCapturedPals.length ? ` — Terbanyak: ${player.topCapturedPals.join(', ')}` : ''
        }`
      : '',
    player?.lifmunkEffigies != null ? `Lifmunk Effigy (Relic): ${player.lifmunkEffigies}` : '',
    player ? `Fast Travel Terbuka: ${player.fastTravelCount} titik` : '',
    player?.discoveredAreas?.length ? `Area Ditemukan (${player.discoveredAreas.length}): ${player.discoveredAreas.slice(0, 12).join(', ')}` : '',
    player?.activeQuests?.length ? `Misi Aktif: ${player.activeQuests.map(cleanIdentifierLabel).join(', ')}` : '',
    player?.completedQuests?.length
      ? `Misi Selesai: ${player.completedQuests.map(cleanIdentifierLabel).join(', ')}`
      : '',
  ].filter(Boolean);

  const result = {
    ok: true,
    gameType: 'palworld',
    sourceLabel: `Palworld World (${meta?.worldName || path.basename(activeWorld.worldDir)})`,
    summaryLine: summaryParts.join(' • ') || 'Save Palworld terbaca',
    fields: {
      worldName: meta?.worldName || '',
      playerName: meta?.hostPlayerName || '',
      level: meta?.hostPlayerLevel ?? null,
      inGameDay: meta?.inGameDay ?? null,
      technologyPoints: player?.technologyPoints ?? null,
      unlockedRecipesCount: player?.unlockedRecipesCount ?? 0,
      uniquePalsCaptured: player?.uniquePalsCaptured ?? 0,
      totalPalsCaptured: player?.totalPalsCaptured ?? 0,
      topCapturedPals: player?.topCapturedPals || [],
      lifmunkEffigies: player?.lifmunkEffigies ?? null,
      fastTravelCount: player?.fastTravelCount ?? 0,
      activeQuests: (player?.activeQuests || []).map(cleanIdentifierLabel),
      completedQuests: (player?.completedQuests || []).map(cleanIdentifierLabel),
    },
    promptBlock: promptLines.join('\n'),
    updatedAt: new Date(activeWorld.mtimeMs).toISOString(),
  };

  stateReadCache.set(cacheKey, result);
  return result;
}

// =====================================================================
// Persona 3 Reload (UE4/5 XOR + Bit-Swap GVAS) Save Reader
// =====================================================================

const P3R_SAVE_XOR_KEY = Buffer.from('ae5zeitaix1joowooNgie3fahP5Ohph', 'ascii');
const P3R_MONTH_NAMES = [
  '', 'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];
const P3R_TIMEZONE_LABELS = {
  EarlyMorning: 'Pagi Buta',
  Morning: 'Pagi',
  Noon: 'Siang',
  AfterSchool: 'Sepulang Sekolah',
  Evening: 'Sore / Malam Awal',
  Night: 'Malam',
  Shadow: 'Dark Hour / Tartarus',
};
const P3R_DIFFICULTY_LABELS = {
  0: 'Peaceful',
  1: 'Easy',
  2: 'Normal',
  3: 'Hard',
  4: 'Merciless',
};
const P3R_FIELD_MAJOR_NAMES = {
  101: 'Gekkoukan High School',
  102: 'Iwatodai Dorm',
  103: 'Paulownia Mall',
  104: 'Iwatodai Station',
  105: 'Naganaki Shrine',
  106: 'Port Island Station',
  107: 'Tatsumi Memorial Hospital',
  108: 'Moonlight Bridge',
  201: 'Tartarus',
  202: 'Tartarus (Lobby)',
};

const GVAS_TYPE_UINT32 = makeGvasFStringBuf('UInt32Property');
const GVAS_TYPE_UINT16 = makeGvasFStringBuf('UInt16Property');
const GVAS_TYPE_INT8 = makeGvasFStringBuf('Int8Property');
const GVAS_TYPE_ENUM = makeGvasFStringBuf('EnumProperty');

function decryptP3RSaveBuffer(raw) {
  if (!Buffer.isBuffer(raw) || raw.length < 16) return null;
  if (raw.subarray(0, 4).toString('ascii') === 'GVAS') return raw;

  const out = Buffer.allocUnsafe(raw.length);
  const keyLen = P3R_SAVE_XOR_KEY.length;
  for (let i = 0; i < raw.length; i += 1) {
    const x = raw[i] ^ P3R_SAVE_XOR_KEY[i % keyLen];
    out[i] = ((x >> 4) & 3) | ((x & 3) << 4) | (x & 0xcc);
  }
  return out.subarray(0, 4).toString('ascii') === 'GVAS' ? out : null;
}

function readGvasUInt32Property(buf, propName, startAt = 0, endAt = buf.length) {
  const hdr = findGvasPropertyHeader(buf, propName, GVAS_TYPE_UINT32, startAt, endAt);
  if (!hdr) return null;
  const valOff = skipGvasPropertyGuid(buf, hdr.afterSize);
  if (valOff + 4 > buf.length) return null;
  return buf.readUInt32LE(valOff);
}

function readGvasUInt16Property(buf, propName, startAt = 0, endAt = buf.length) {
  const hdr = findGvasPropertyHeader(buf, propName, GVAS_TYPE_UINT16, startAt, endAt);
  if (!hdr) return null;
  const valOff = skipGvasPropertyGuid(buf, hdr.afterSize);
  if (valOff + 2 > buf.length) return null;
  return buf.readUInt16LE(valOff);
}

function readGvasEnumValue(buf, propName, startAt = 0, endAt = buf.length) {
  const hdr = findGvasPropertyHeader(buf, propName, GVAS_TYPE_ENUM, startAt, endAt);
  if (!hdr) return '';
  const enumType = readGvasFString(buf, hdr.afterSize);
  const valOff = skipGvasPropertyGuid(buf, enumType.pos);
  const enumVal = readGvasFString(buf, valOff).value;
  const parts = enumVal.split('::');
  return (parts[parts.length - 1] || enumVal).trim();
}

function readGvasInt8ByteArray(buf, propName, startAt = 0, endAt = buf.length) {
  const nameBuf = makeGvasFStringBuf(propName);
  const bytes = [];
  let pos = Math.max(0, startAt);
  const bound = Math.min(buf.length, endAt);

  while (pos < bound) {
    const hit = buf.indexOf(nameBuf, pos);
    if (hit < 0 || hit >= bound) break;
    const typePos = hit + nameBuf.length;
    if (
      typePos + GVAS_TYPE_INT8.length + 9 <= bound &&
      buf.subarray(typePos, typePos + GVAS_TYPE_INT8.length).equals(GVAS_TYPE_INT8)
    ) {
      const valOff = skipGvasPropertyGuid(buf, typePos + GVAS_TYPE_INT8.length + 8);
      if (valOff < bound) {
        const ch = buf[valOff];
        if (ch !== 0) bytes.push(ch);
      }
      pos = Math.max(hit + 4, valOff + 1);
    } else {
      pos = hit + 4;
    }
  }
  return Buffer.from(bytes).toString('utf8').replace(/\0/g, '').trim();
}

function parseP3RSaveGvas(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 64) return null;
  if (buf.subarray(0, 4).toString('ascii') !== 'GVAS') return null;

  const headerAnchor = Math.max(0, buf.indexOf(Buffer.from('SaveDataHeadder', 'ascii')));
  const areaAnchor = buf.indexOf(Buffer.from('SaveDataArea', 'ascii'), headerAnchor);
  const endBound = areaAnchor > headerAnchor ? areaAnchor : Math.min(buf.length, headerAnchor + 4096);

  const firstName = readGvasInt8ByteArray(buf, 'FirstName', headerAnchor, endBound);
  const lastName = readGvasInt8ByteArray(buf, 'LastName', headerAnchor, endBound);
  const protagonistName = [firstName, lastName].filter(Boolean).join(' ').trim();

  const month = readGvasIntProperty(buf, 'Month', headerAnchor);
  const day = readGvasIntProperty(buf, 'Day', headerAnchor);
  const fldMajor = readGvasIntProperty(buf, 'FldMajorID', headerAnchor);
  const fldMinor = readGvasIntProperty(buf, 'FldMinorID', headerAnchor);
  const level = readGvasUInt32Property(buf, 'PlayerLevel', headerAnchor, endBound);
  const diffNum = readGvasUInt16Property(buf, 'Difficulty', headerAnchor, endBound);
  const playTicks = readGvasUInt32Property(buf, 'PlayTime', headerAnchor, endBound);
  const week = readGvasEnumValue(buf, 'Week', headerAnchor, endBound);
  const rawTimeZone = readGvasEnumValue(buf, 'TimeZone', headerAnchor, endBound);
  const moonAge = readGvasEnumValue(buf, 'Age', headerAnchor, endBound);
  const saveSlotName = readGvasStrProperty(buf, 'SaveSlotName', headerAnchor);

  const timeZoneLabel = P3R_TIMEZONE_LABELS[rawTimeZone] || rawTimeZone;
  const monthLabel = month && P3R_MONTH_NAMES[month] ? P3R_MONTH_NAMES[month] : String(month || '');
  const calendar = day && monthLabel ? `${day} ${monthLabel}${week ? ` (${week})` : ''}` : '';
  const difficulty = diffNum != null ? P3R_DIFFICULTY_LABELS[diffNum] || `Level ${diffNum}` : '';
  const totalSeconds = playTicks != null ? Math.round(playTicks / 30) : null;
  const playTimeText =
    totalSeconds != null
      ? `${Math.floor(totalSeconds / 3600)}j ${Math.floor((totalSeconds % 3600) / 60)}m`
      : '';
  const location =
    fldMajor != null
      ? P3R_FIELD_MAJOR_NAMES[fldMajor] || `Area #${fldMajor}-${fldMinor ?? 0}`
      : '';

  return {
    saveSlotName,
    protagonistName,
    level,
    calendar,
    month,
    day,
    week,
    timeZone: timeZoneLabel,
    rawTimeZone,
    moonAge,
    fldMajor,
    fldMinor,
    location,
    difficulty,
    playTimeText,
  };
}

function isPersona3ReloadGame(game) {
  const hay = [game?.name, game?.path, game?.installDir, game?.processName].filter(Boolean).join(' ').toLowerCase();
  return /persona\s*3\s*reload|\bp3r\b/.test(hay);
}

function readPersona3ReloadGameState(game) {
  const appData = process.env.APPDATA || '';
  if (!appData) return null;
  const p3rSteamDir = path.join(appData, 'SEGA', 'P3R', 'Steam');
  if (!fs.existsSync(p3rSteamDir)) return null;

  const candidates = [];
  let userDirs = [];
  try {
    userDirs = fs.readdirSync(p3rSteamDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  } catch {
    return null;
  }

  for (const uDir of userDirs) {
    if (/copy/i.test(uDir.name)) continue;
    const uPath = path.join(p3rSteamDir, uDir.name);
    let files = [];
    try {
      files = fs.readdirSync(uPath, { withFileTypes: true }).filter((f) => f.isFile() && /^SaveData\d+\.sav$/i.test(f.name));
    } catch {
      continue;
    }
    for (const f of files) {
      const fp = path.join(uPath, f.name);
      try {
        const st = fs.statSync(fp);
        candidates.push({ fp, fileName: f.name, userDir: uDir.name, mtimeMs: st.mtimeMs });
      } catch {}
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const newest = candidates[0];

  const cacheKey = `${game?.id || 'p3r'}:p3r:${Math.round(newest.mtimeMs)}`;
  if (stateReadCache.has(cacheKey)) {
    return stateReadCache.get(cacheKey);
  }

  const raw = fs.readFileSync(newest.fp);
  const dec = decryptP3RSaveBuffer(raw);
  if (!dec) return null;
  const parsed = parseP3RSaveGvas(dec);
  if (!parsed) return null;

  const summaryParts = [];
  if (parsed.level != null) summaryParts.push(`Lv. ${parsed.level}`);
  if (parsed.calendar) summaryParts.push(`${parsed.calendar}${parsed.timeZone ? ` • ${parsed.timeZone}` : ''}`);
  if (parsed.location) summaryParts.push(parsed.location);
  if (parsed.playTimeText) summaryParts.push(parsed.playTimeText);

  const promptLines = [
    `Engine / Source Save: Persona 3 Reload (${newest.fileName}, Slot "${parsed.saveSlotName || newest.fileName}")`,
    parsed.protagonistName ? `Protagonis: ${parsed.protagonistName}` : '',
    parsed.level != null ? `Level Pemain: ${parsed.level}` : '',
    parsed.calendar ? `Tanggal & Waktu: ${parsed.calendar}${parsed.timeZone ? ` — ${parsed.timeZone}` : ''}` : '',
    parsed.moonAge ? `Fase Bulan: ${parsed.moonAge}` : '',
    parsed.location ? `Lokasi Saat Ini: ${parsed.location} (FldID ${parsed.fldMajor}/${parsed.fldMinor})` : '',
    parsed.difficulty ? `Tingkat Kesulitan: ${parsed.difficulty}` : '',
    parsed.playTimeText ? `Durasi Save Game: ${parsed.playTimeText}` : '',
  ].filter(Boolean);

  const result = {
    ok: true,
    gameType: 'persona3_reload',
    sourceLabel: `Save P3R (${parsed.saveSlotName || newest.fileName})`,
    summaryLine: summaryParts.join(' • ') || 'Save Persona 3 Reload terbaca',
    fields: {
      protagonistName: parsed.protagonistName,
      level: parsed.level,
      calendar: parsed.calendar,
      timeZone: parsed.timeZone,
      location: parsed.location,
      difficulty: parsed.difficulty,
      playTimeText: parsed.playTimeText,
      moonAge: parsed.moonAge,
    },
    promptBlock: promptLines.join('\n'),
    updatedAt: new Date(newest.mtimeMs).toISOString(),
  };

  stateReadCache.set(cacheKey, result);
  return result;
}

// =====================================================================
// The Legend of Zelda: Breath of the Wild (Savage Wind / Switch / Cemu)
// =====================================================================

const BOTW_CRC32_TABLE = (() => {
  const table = new Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? (0xedb88320 ^ (c >>> 1)) >>> 0 : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function botwCrc32(str = '') {
  const text = String(str || '');
  let c = 0xffffffff;
  for (let i = 0; i < text.length; i += 1) {
    c = BOTW_CRC32_TABLE[(c ^ text.charCodeAt(i)) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

const BOTW_DISTRICT_NAMES = {
  MapArea_CentralHyrule: 'Central Hyrule',
  MapArea_Hateno: 'Hateno',
  MapArea_Lanayru: 'Lanayru',
  MapArea_Eldin: 'Eldin',
  MapArea_Akkala: 'Akkala',
  MapArea_Faron: 'Faron',
  MapArea_Gerudo: 'Gerudo',
  MapArea_Hebra: 'Hebra',
  MapArea_Tabantha: 'Tabantha',
  MapArea_Woodland: 'Woodland',
  MapArea_Ridgeland: 'Ridgeland',
  MapArea_Lake: 'Lake',
  MapArea_Wasteland: 'Wasteland',
  MapArea_DuelingPeaks: 'Dueling Peaks',
  MapArea_GreatPlateau: 'Great Plateau',
};

const BOTW_LOCATION_NAMES = {
  HopesPlateau: 'Great Plateau',
  ShrineOfResurrection: 'Shrine of Resurrection',
  KakarikoVillage: 'Kakariko Village',
  HatenoVillage: 'Hateno Village',
  ZorasDomain: "Zora's Domain",
  GoronCity: 'Goron City',
  RitoVillage: 'Rito Village',
  GerudoTown: 'Gerudo Town',
  TarreyTown: 'Tarrey Town',
  KorokForest: 'Korok Forest',
  HyruleCastle: 'Hyrule Castle',
};

const BOTW_ITEM_NAMES = {
  Weapon_Sword_044: 'Tree Branch',
  Weapon_Sword_004: 'Boko Club',
  Weapon_Sword_001: "Traveler's Sword",
  Weapon_Sword_002: "Soldier's Broadsword",
  Weapon_Sword_003: "Knight's Broadsword",
  Weapon_Sword_024: "Royal Broadsword",
  Weapon_Sword_070: 'Master Sword',
  Weapon_Lsword_032: "Woodcutter's Axe",
  Weapon_Lsword_001: "Traveler's Claymore",
  Weapon_Bow_001: "Traveler's Bow",
  Weapon_Bow_004: 'Boko Bow',
  Weapon_Shield_040: 'Pot Lid',
  Weapon_Shield_004: 'Boko Shield',
  Weapon_Shield_030: 'Hylian Shield',
  Armor_043_Upper: 'Old Shirt',
  Armor_043_Lower: 'Well-Worn Trousers',
  Armor_001_Head: 'Hylian Hood',
  Armor_001_Upper: 'Hylian Tunic',
  Armor_001_Lower: 'Hylian Trousers',
  Armor_044_Upper: "Champion's Tunic",
  Item_Mushroom_E: 'Hylian Shroom',
  Obj_DRStone_Get: 'Sheikah Slate',
  PlayerStole2: 'Paraglider',
};

function formatBotwItemLabel(rawId = '') {
  const id = String(rawId || '').trim();
  if (!id) return '';
  if (BOTW_ITEM_NAMES[id]) return BOTW_ITEM_NAMES[id];
  return id
    .replace(/^(Weapon|Armor|Item|Obj)_/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatBotwLocationLabel(raw = '') {
  const clean = String(raw || '').trim();
  if (!clean) return '';
  if (BOTW_LOCATION_NAMES[clean]) return BOTW_LOCATION_NAMES[clean];
  return clean
    .replace(/^MapArea_/i, '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectBotwEndianness(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 0x18) return null;
  const markerLE = buf.readUInt32LE(4);
  const markerBE = buf.readUInt32BE(4);
  if (markerLE === 0xffffffff) {
    const verLE = buf.readUInt32LE(0);
    if (verLE >= 0x2000 && verLE <= 0x10000) return { isBE: false, version: verLE };
  }
  if (markerBE === 0xffffffff) {
    const verBE = buf.readUInt32BE(0);
    if (verBE >= 0x2000 && verBE <= 0x10000) return { isBE: true, version: verBE };
  }
  return null;
}

function parseBotwHashPairs(buf, isBE) {
  const map = new Map();
  for (let off = 0x0c; off + 8 <= buf.length; off += 8) {
    const h = isBE ? buf.readUInt32BE(off) : buf.readUInt32LE(off);
    const v = isBE ? buf.readUInt32BE(off + 4) : buf.readUInt32LE(off + 4);
    let arr = map.get(h);
    if (!arr) {
      arr = [];
      map.set(h, arr);
    }
    arr.push({ off, v });
  }
  return map;
}

function readBotwInt(map, name) {
  const arr = map?.get(botwCrc32(name));
  return arr && arr.length > 0 ? arr[0].v | 0 : null;
}

function readBotwFloat(buf, map, name, isBE) {
  const arr = map?.get(botwCrc32(name));
  if (!arr || arr.length === 0) return null;
  const val = isBE ? buf.readFloatBE(arr[0].off + 4) : buf.readFloatLE(arr[0].off + 4);
  return Number.isFinite(val) ? val : null;
}

function readBotwString(map, name, maxWords = 16, isBE = false) {
  const arr = map?.get(botwCrc32(name));
  if (!arr || arr.length === 0) return '';
  const words = Math.min(arr.length, maxWords);
  const out = Buffer.allocUnsafe(words * 4);
  for (let i = 0; i < words; i += 1) {
    if (isBE) {
      out.writeUInt32BE(arr[i].v >>> 0, i * 4);
    } else {
      out.writeUInt32LE(arr[i].v >>> 0, i * 4);
    }
  }
  const nulIdx = out.indexOf(0);
  const raw = (nulIdx >= 0 ? out.subarray(0, nulIdx) : out).toString('utf8');
  return raw.replace(/[\x00-\x1f\x7f-\x9f]/g, '').trim();
}

function parseBotwSaveBuffers(gameDataBuf, captionBuf = null) {
  const gdMeta = detectBotwEndianness(gameDataBuf);
  if (!gdMeta) return null;

  const gdMap = parseBotwHashPairs(gameDataBuf, gdMeta.isBE);
  const capMeta = captionBuf ? detectBotwEndianness(captionBuf) : null;
  const capMap = capMeta ? parseBotwHashPairs(captionBuf, capMeta.isBE) : null;

  const capIsBE = capMeta ? capMeta.isBE : gdMeta.isBE;
  const gdIsBE = gdMeta.isBE;

  const rawDistrict =
    (capMap ? readBotwString(capMap, 'SaveDistrictName', 16, capIsBE) : '') ||
    readBotwString(gdMap, 'SaveDistrictName', 16, gdIsBE);
  const rawLocation =
    (capMap ? readBotwString(capMap, 'SaveLocationName', 16, capIsBE) : '') ||
    readBotwString(gdMap, 'SaveLocationName', 16, gdIsBE);

  const district = BOTW_DISTRICT_NAMES[rawDistrict] || formatBotwLocationLabel(rawDistrict);
  const location = formatBotwLocationLabel(rawLocation);
  const isAutoSave = capMap ? readBotwInt(capMap, 'IsSaveByAuto') : readBotwInt(gdMap, 'IsSaveByAuto');
  const saveEpochSec = capMap ? readBotwInt(capMap, 'LastSaveTime_Lower') : readBotwInt(gdMap, 'LastSaveTime_Lower');

  const currentQuarterHearts = readBotwInt(gdMap, 'CurrentHart');
  const maxQuarterHearts = readBotwInt(gdMap, 'MaxHartValue');
  const currentHearts = currentQuarterHearts != null ? Number((currentQuarterHearts / 4).toFixed(2)) : null;
  const maxHearts = maxQuarterHearts != null ? Number((maxQuarterHearts / 4).toFixed(2)) : null;

  const staminaRaw = readBotwFloat(gameDataBuf, gdMap, 'StaminaMax', gdIsBE);
  const staminaWheels = staminaRaw != null && staminaRaw > 0 ? Number((staminaRaw / 1000).toFixed(2)) : null;
  const rupees = readBotwInt(gdMap, 'CurrentRupee');
  const shrinesCleared = readBotwInt(gdMap, 'DungeonClearCounter');

  let coords = null;
  const posArr = gdMap.get(botwCrc32('PlayerSavePos'));
  if (posArr && posArr.length >= 3) {
    const readF = (off) => (gdIsBE ? gameDataBuf.readFloatBE(off + 4) : gameDataBuf.readFloatLE(off + 4));
    const x = readF(posArr[0].off);
    const y = readF(posArr[1].off);
    const z = readF(posArr[2].off);
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      coords = {
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        z: Math.round(z * 10) / 10,
      };
    }
  }

  const hasSheikahSlate = (readBotwInt(gdMap, 'IsGet_Obj_DRStone_Get') || 0) > 0;
  const hasParaglider = (readBotwInt(gdMap, 'IsGet_PlayerStole2') || 0) > 0;
  const hasMasterSword = (readBotwInt(gdMap, 'IsGet_Weapon_Sword_070') || 0) > 0;

  const divineBeastsCleared = [];
  if ((readBotwInt(gdMap, 'Clear_RemainsWind') || 0) > 0) divineBeastsCleared.push('Vah Medoh');
  if ((readBotwInt(gdMap, 'Clear_RemainsElectric') || 0) > 0) divineBeastsCleared.push('Vah Naboris');
  if ((readBotwInt(gdMap, 'Clear_RemainsFire') || 0) > 0) divineBeastsCleared.push('Vah Rudania');
  if ((readBotwInt(gdMap, 'Clear_RemainsWater') || 0) > 0) divineBeastsCleared.push('Vah Ruta');

  const porchArr = gdMap.get(botwCrc32('PorchItem')) || [];
  const valArr = gdMap.get(botwCrc32('PorchItem_Value1')) || [];
  const equipArr = gdMap.get(botwCrc32('PorchItem_EquipFlag')) || [];

  const equippedWeapons = [];
  const equippedArmor = [];
  const bagItems = [];
  let korokSeeds = readBotwInt(gdMap, 'KorokNutsNum');
  let spiritOrbs = null;
  let inventoryCount = 0;

  const slotCount = Math.floor(porchArr.length / 16);
  const slotBuf = Buffer.allocUnsafe(64);
  for (let i = 0; i < slotCount; i += 1) {
    for (let w = 0; w < 16; w += 1) {
      const word = porchArr[i * 16 + w].v >>> 0;
      if (gdIsBE) {
        slotBuf.writeUInt32BE(word, w * 4);
      } else {
        slotBuf.writeUInt32LE(word, w * 4);
      }
    }
    const nulIdx = slotBuf.indexOf(0);
    const rawId = (nulIdx >= 0 ? slotBuf.subarray(0, nulIdx) : slotBuf)
      .toString('utf8')
      .replace(/[\x00-\x1f\x7f-\x9f]/g, '')
      .trim();
    if (!rawId) continue;

    inventoryCount += 1;
    const val = valArr[i] ? valArr[i].v | 0 : 0;
    const equipped = equipArr[i] ? (equipArr[i].v | 0) > 0 : false;
    const label = formatBotwItemLabel(rawId);

    if (rawId === 'Obj_KorokNuts') {
      korokSeeds = val;
    } else if (rawId === 'Obj_DungeonClearSeal') {
      spiritOrbs = val;
    } else if (equipped && /^Weapon_/i.test(rawId)) {
      equippedWeapons.push(label);
    } else if (equipped && /^Armor_/i.test(rawId)) {
      equippedArmor.push(label);
    } else if (/^Item_/i.test(rawId)) {
      bagItems.push(val > 1 ? `${label} x${val}` : label);
    }
  }

  return {
    version: gdMeta.version,
    endian: gdIsBE ? 'BE' : 'LE',
    district,
    location,
    isAutoSave: isAutoSave === 1,
    saveTimestamp:
      saveEpochSec && saveEpochSec > 1000000000 ? new Date(saveEpochSec * 1000).toISOString() : '',
    currentHearts,
    maxHearts,
    staminaWheels,
    rupees,
    shrinesCleared: shrinesCleared ?? 0,
    korokSeeds: korokSeeds ?? 0,
    spiritOrbs: spiritOrbs ?? 0,
    coords,
    hasSheikahSlate,
    hasParaglider,
    hasMasterSword,
    divineBeastsCleared,
    equippedWeapons,
    equippedArmor,
    bagItems,
    inventoryCount,
  };
}

function isBotwGame(game) {
  const hay = [game?.name, game?.path, game?.installDir, game?.processName].filter(Boolean).join(' ').toLowerCase();
  if (/breath\s+of\s+the\s+wild|\bbotw\b|savage\s*wind/i.test(hay)) {
    return true;
  }
  const baseDir =
    game?.installDir && fs.existsSync(game.installDir)
      ? game.installDir
      : game?.path && fs.existsSync(path.dirname(game.path))
        ? path.dirname(game.path)
        : '';
  return Boolean(baseDir && fs.existsSync(path.join(baseDir, 'save', 'save_0')));
}

function findNewestBotwSaveSlot(game) {
  const candidateRoots = Array.from(
    new Set(
      [game?.installDir, game?.path ? path.dirname(game.path) : ''].filter(
        (d) => d && fs.existsSync(d)
      )
    )
  );
  if (candidateRoots.length === 0) return null;

  const saveRoots = [];
  for (const root of candidateRoots) {
    const s0 = path.join(root, 'save', 'save_0');
    const sFlat = path.join(root, 'save');
    if (fs.existsSync(s0)) saveRoots.push(s0);
    else if (fs.existsSync(sFlat)) saveRoots.push(sFlat);
  }
  if (saveRoots.length === 0) return null;

  const candidates = [];
  for (const sr of saveRoots) {
    let entries = [];
    try {
      entries = fs.readdirSync(sr, { withFileTypes: true }).filter((d) => d.isDirectory());
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!/^\d+$/.test(ent.name)) continue;
      const slotDir = path.join(sr, ent.name);
      const gdPath = path.join(slotDir, 'game_data.sav');
      if (!fs.existsSync(gdPath)) continue;
      try {
        const st = fs.statSync(gdPath);
        if (st.size > 0x20) {
          const capPath = path.join(slotDir, 'caption.sav');
          candidates.push({
            slotName: ent.name,
            gdPath,
            capPath: fs.existsSync(capPath) ? capPath : '',
            mtimeMs: st.mtimeMs,
            size: st.size,
          });
        }
      } catch {}
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return candidates[0];
}

function readBotwGameState(game) {
  const newest = findNewestBotwSaveSlot(game);
  if (!newest) return null;

  const cacheKey = `${game?.id || 'botw'}:botw:${newest.gdPath}:${Math.round(newest.mtimeMs)}:${newest.size}`;
  if (stateReadCache.has(cacheKey)) {
    return stateReadCache.get(cacheKey);
  }

  const gdBuf = fs.readFileSync(newest.gdPath);
  const capBuf = newest.capPath ? fs.readFileSync(newest.capPath) : null;
  const parsed = parseBotwSaveBuffers(gdBuf, capBuf);
  if (!parsed) return null;

  const heartsText =
    parsed.currentHearts != null && parsed.maxHearts != null
      ? `${parsed.currentHearts}/${parsed.maxHearts} Hearts`
      : '';
  const locationText =
    parsed.location && parsed.district && parsed.location.toLowerCase() !== parsed.district.toLowerCase()
      ? `${parsed.location} (${parsed.district})`
      : parsed.location || parsed.district || '';

  const summaryParts = [];
  if (heartsText) summaryParts.push(`♥ ${heartsText}`);
  if (parsed.staminaWheels != null) summaryParts.push(`Stamina ${parsed.staminaWheels}x`);
  if (locationText) summaryParts.push(locationText);
  if (parsed.rupees != null) summaryParts.push(`${parsed.rupees} Rupee`);
  summaryParts.push(`${parsed.shrinesCleared} Shrine`);

  const keyItems = [];
  if (parsed.hasSheikahSlate) keyItems.push('Sheikah Slate');
  if (parsed.hasParaglider) keyItems.push('Paraglider');
  if (parsed.hasMasterSword) keyItems.push('Master Sword');

  const promptLines = [
    `Engine / Source Save: Zelda BotW (Slot ${newest.slotName}, ${parsed.isAutoSave ? 'Auto-Save' : 'Manual Save'})`,
    heartsText ? `Kesehatan: ${heartsText}${parsed.staminaWheels != null ? ` | Stamina: ${parsed.staminaWheels} wheel` : ''}` : '',
    locationText ? `Lokasi Saat Ini: ${locationText}` : '',
    parsed.coords ? `Koordinat Pemain: X=${parsed.coords.x}, Y=${parsed.coords.y}, Z=${parsed.coords.z}` : '',
    `Rupee: ${parsed.rupees ?? 0} | Shrine Selesai: ${parsed.shrinesCleared} | Spirit Orb: ${parsed.spiritOrbs} | Korok Seed: ${parsed.korokSeeds}`,
    keyItems.length > 0 ? `Key Item: ${keyItems.join(', ')}` : '',
    parsed.divineBeastsCleared.length > 0 ? `Divine Beasts Selesai (${parsed.divineBeastsCleared.length}/4): ${parsed.divineBeastsCleared.join(', ')}` : '',
    parsed.equippedWeapons.length > 0 ? `Senjata Terpasang: ${parsed.equippedWeapons.join(', ')}` : '',
    parsed.equippedArmor.length > 0 ? `Armor Terpasang: ${parsed.equippedArmor.join(', ')}` : '',
    parsed.bagItems.length > 0 ? `Material/Item (${parsed.inventoryCount} slot): ${parsed.bagItems.slice(0, 8).join(', ')}` : '',
  ].filter(Boolean);

  const result = {
    ok: true,
    gameType: 'zelda_botw',
    sourceLabel: `Save BotW (Slot ${newest.slotName}${parsed.isAutoSave ? ' • Auto' : ''})`,
    summaryLine: summaryParts.join(' • ') || 'Save Zelda: Breath of the Wild terbaca',
    fields: parsed,
    promptBlock: promptLines.join('\n'),
    updatedAt: new Date(newest.mtimeMs).toISOString(),
  };

  stateReadCache.set(cacheKey, result);
  return result;
}

// =====================================================================
// Generic Text / JSON Save Fallback & Entrypoint
// =====================================================================

function readGenericTextSaveState(game) {
  const dirs = [game?.installDir, game?.path ? path.dirname(game.path) : ''].filter(
    (d) => d && fs.existsSync(d)
  );
  if (dirs.length === 0) return null;

  let newest = null;
  for (const root of dirs) {
    let entries;
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      const low = ent.name.toLowerCase();
      if (!/\.(json|xml)$/i.test(low) || !/(save|progress|profile|slot|player)/i.test(low)) continue;
      const full = path.join(root, ent.name);
      try {
        const st = fs.statSync(full);
        if (st.size > 0 && st.size <= 65536 && (!newest || st.mtimeMs > newest.mtimeMs)) {
          newest = { path: full, name: ent.name, mtimeMs: st.mtimeMs };
        }
      } catch {}
    }
  }
  if (!newest) return null;

  const raw = fs.readFileSync(newest.path, 'utf8').slice(0, 1800);
  return {
    ok: true,
    gameType: 'generic_text_save',
    sourceLabel: `File Save (${newest.name})`,
    summaryLine: `File progres ${newest.name} terbaca`,
    fields: { file: newest.name },
    promptBlock: `File Save Terbaru (${newest.name}):\n${raw}`,
    updatedAt: new Date(newest.mtimeMs).toISOString(),
  };
}

function compactPromptBlock(text = '', maxChars = 750) {
  const raw = String(text || '').trim();
  if (!raw || raw.length <= maxChars) return raw;
  const lines = raw.split(/\r?\n/);
  const kept = [];
  let len = 0;
  for (const line of lines) {
    const nextLen = len + (kept.length > 0 ? 1 : 0) + line.length;
    if (nextLen > maxChars) break;
    kept.push(line);
    len = nextLen;
  }
  return kept.length > 0 ? kept.join('\n') : raw.slice(0, maxChars);
}

function computeStateSignature(stateObj) {
  if (!stateObj || !stateObj.ok) return '';
  const payload = `${stateObj.summaryLine || ''}\n${stateObj.promptBlock || ''}`;
  return crypto.createHash('sha1').update(payload).digest('hex').slice(0, 12);
}

function formatStateForAiPrompt(stateObj) {
  if (!stateObj || !stateObj.ok || !stateObj.promptBlock) return '';
  return stateObj.promptBlock;
}

function finalizeStateResult(res) {
  if (!res || !res.ok) return res;
  const promptBlock = compactPromptBlock(res.promptBlock || '', 750);
  const finalized = { ...res, promptBlock };
  finalized.signature = computeStateSignature(finalized);
  return finalized;
}

async function readGameProgressState(game, settings = {}, { pid = 0, userDataDir = '' } = {}) {
  if (!game) {
    return { ok: false, error: 'Game tidak valid.' };
  }

  try {
    let saveState = null;

    if (isLongshotGame(game)) {
      saveState = readLongshotGameState(game);
    } else if (isBotwGame(game)) {
      saveState = readBotwGameState(game);
    } else if (isPalworldGame(game)) {
      saveState = await readPalworldGameState(game, settings);
    } else if (isPersona3ReloadGame(game)) {
      saveState = readPersona3ReloadGameState(game);
    }

    if (!saveState && userDataDir && game?.id) {
      const aiProfile = loadStateProfile(game.id, userDataDir);
      if (aiProfile && aiProfile.strategy === 'save_file') {
        const profRes = executeStateProfile(aiProfile);
        if (profRes?.ok) {
          saveState = profRes;
        }
      }
    }

    if (!saveState) {
      saveState = readGenericTextSaveState(game);
    }

    const matchedRamProf = userDataDir ? findMatchingMemoryProfile(game, userDataDir) : null;
    let ramState = null;
    if (Number(pid) > 4 && userDataDir) {
      ramState = await readLiveMemoryState(game, Number(pid), userDataDir);
    }

    if (ramState?.ok && saveState?.ok) {
      return finalizeStateResult({
        ok: true,
        gameType: saveState.gameType || ramState.gameType,
        sourceMode: saveState.sourceMode || '',
        ramAttached: true,
        ramProfileAvailable: true,
        ramProfileTitle: matchedRamProf?.title || '',
        sourceLabel: `${ramState.sourceLabel} + ${saveState.sourceLabel}`,
        summaryLine: `${ramState.summaryLine} | ${saveState.summaryLine}`,
        fields: { ...(saveState.fields || {}), ...(ramState.fields || {}) },
        displayFields: saveState.displayFields || ramState.displayFields || null,
        analysisSummary: saveState.analysisSummary || '',
        promptBlock: `${ramState.promptBlock}\n${saveState.promptBlock}`,
        updatedAt: ramState.updatedAt || saveState.updatedAt,
      });
    }

    if (ramState?.ok) {
      return finalizeStateResult({
        ...ramState,
        ramProfileAvailable: true,
        ramProfileTitle: matchedRamProf?.title || '',
      });
    }
    if (saveState?.ok) {
      return finalizeStateResult({
        ...saveState,
        ramProfileAvailable: Boolean(matchedRamProf),
        ramProfileTitle: matchedRamProf?.title || '',
      });
    }

    if (matchedRamProf) {
      return {
        ok: true,
        gameType: 'ram_profile_ready',
        ramAttached: false,
        ramProfileAvailable: true,
        ramProfileTitle: matchedRamProf.title || matchedRamProf.id,
        sourceLabel: `Profil RAM Siap (${matchedRamProf.title || matchedRamProf.id})`,
        summaryLine: `Profil RAM "${matchedRamProf.title || matchedRamProf.id}" siap — jalankan game untuk membaca live RAM`,
        fields: {},
        promptBlock: '',
        signature: '',
        updatedAt: new Date().toISOString(),
      };
    }

    return {
      ok: false,
      error: `Belum ditemukan profil pembaca save/memori aktif untuk ${game.name}.`,
    };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Gagal membaca data progress game.',
    };
  }
}

module.exports = {
  parseLongshotCaptionBuffer,
  parseLongshotProgressBuffer,
  botwCrc32,
  detectBotwEndianness,
  parseBotwHashPairs,
  findNewestBotwSaveSlot,
  parseBotwSaveBuffers,
  parsePalworldLevelMetaGvas,
  parsePalworldPlayerGvas,
  decryptP3RSaveBuffer,
  parseP3RSaveGvas,
  compactPromptBlock,
  computeStateSignature,
  formatStateForAiPrompt,
  readGameProgressState,
};
