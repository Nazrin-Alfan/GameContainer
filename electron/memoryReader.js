const fs = require('node:fs');
const path = require('node:path');
const {
  getProcessModuleInfo,
  scanProcessModuleAob,
  readProcessPointerBatch,
} = require('./gameBarSystem');

const ALLOWED_VALUE_TYPES = new Set([
  'u8',
  'i8',
  'u16',
  'i16',
  'u32',
  'i32',
  'u64',
  'i64',
  'f32',
  'f64',
  'utf8',
  'utf16',
]);

const OFFSET_TOKEN_RE = /^[+-]?(?:0x[0-9a-f]+|\d+)$/i;

const profileDirCache = new Map();
const resolvedAnchorCache = new Map();

function parseAobPattern(patternStr = '') {
  const raw = String(patternStr || '').trim();
  if (!raw) {
    return { ok: false, error: 'Pola AOB kosong.' };
  }
  const tokens = raw.split(/[\s,]+/).filter(Boolean);
  if (tokens.length === 0 || tokens.length > 128) {
    return { ok: false, error: 'Panjang pola AOB harus 1 sampai 128 byte.' };
  }
  const parsed = [];
  for (const tok of tokens) {
    if (tok === '?' || tok === '??') {
      parsed.push(-1);
    } else if (/^[0-9a-f]{2}$/i.test(tok)) {
      parsed.push(parseInt(tok, 16));
    } else {
      return { ok: false, error: `Token AOB tidak valid: "${tok}"` };
    }
  }
  return {
    ok: true,
    tokens: parsed,
    byteLength: parsed.length,
    normalized: tokens.map((t) => (t === '?' || t === '??' ? '??' : t.toUpperCase())).join(' '),
  };
}

function validateMemoryProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Profil memori harus berupa objek JSON.' };
  }
  const id = String(raw.id || '').trim();
  if (!id || !/^[a-z0-9_.-]{2,64}$/i.test(id)) {
    return { ok: false, error: 'ID profil memori tidak valid.' };
  }

  const gameMatch = String(raw.gameMatch || '').trim();
  const processNames = Array.isArray(raw.processNames)
    ? raw.processNames.map((p) => String(p || '').trim().toLowerCase()).filter(Boolean)
    : [];
  if (!gameMatch && processNames.length === 0) {
    return { ok: false, error: 'Profil harus memiliki gameMatch atau processNames.' };
  }

  const anchors = {};
  if (raw.anchors && typeof raw.anchors === 'object') {
    for (const [k, anchorSpec] of Object.entries(raw.anchors)) {
      const aName = String(k || '').trim();
      if (!aName || !anchorSpec || typeof anchorSpec !== 'object') continue;
      if (anchorSpec.pattern) {
        const aobRes = parseAobPattern(anchorSpec.pattern);
        if (!aobRes.ok) {
          return { ok: false, error: `Anchor "${aName}": ${aobRes.error}` };
        }
        anchors[aName] = {
          kind: 'aob',
          moduleName: String(anchorSpec.moduleName || raw.moduleName || '').trim(),
          pattern: aobRes.normalized,
          maxScanBytes: Number(anchorSpec.maxScanBytes) || 0,
          ripOffset: Number.isFinite(Number(anchorSpec.ripOffset)) ? Number(anchorSpec.ripOffset) : -1,
          ripInstrLen: Number(anchorSpec.ripInstrLen) || 0,
          postOffset: Number(anchorSpec.postOffset) || 0,
        };
      } else {
        const modOffsetStr = String(anchorSpec.moduleOffset || '0').trim();
        if (!OFFSET_TOKEN_RE.test(modOffsetStr)) {
          return { ok: false, error: `Anchor "${aName}" memiliki moduleOffset tidak valid.` };
        }
        anchors[aName] = {
          kind: 'module',
          moduleName: String(anchorSpec.moduleName || raw.moduleName || '').trim(),
          moduleOffset: modOffsetStr,
        };
      }
    }
  }

  const rawFields = Array.isArray(raw.fields) ? raw.fields : [];
  if (rawFields.length === 0) {
    return { ok: false, error: 'Profil harus memiliki minimal 1 field untuk dibaca.' };
  }
  if (rawFields.length > 40) {
    return { ok: false, error: 'Maksimal 40 field per profil memori.' };
  }

  const fields = [];
  for (const f of rawFields) {
    if (!f || typeof f !== 'object') continue;
    const name = String(f.name || '').trim();
    const label = String(f.label || name).trim();
    const type = String(f.type || 'i32').trim().toLowerCase();
    if (!name || !ALLOWED_VALUE_TYPES.has(type)) {
      return { ok: false, error: `Field "${name || '?'}" memiliki tipe tidak valid: ${type}` };
    }
    const rawOffsets = Array.isArray(f.offsets) ? f.offsets : [];
    if (rawOffsets.length > 8) {
      return { ok: false, error: `Field "${name}" melebihi kedalaman pointer maksimal (8).` };
    }
    const offsets = rawOffsets.map((o) => String(o).trim());
    if (offsets.some((o) => !OFFSET_TOKEN_RE.test(o))) {
      return { ok: false, error: `Field "${name}" memiliki offset tidak valid.` };
    }
    fields.push({
      name,
      label,
      anchor: String(f.anchor || '').trim(),
      moduleName: String(f.moduleName || raw.moduleName || '').trim(),
      offsets: offsets.length > 0 ? offsets : ['0'],
      type,
      length: Math.max(4, Math.min(256, Number(f.length) || 64)),
      scale: typeof f.scale === 'number' && Number.isFinite(f.scale) ? f.scale : 1,
      unit: typeof f.unit === 'string' ? f.unit.trim() : '',
    });
  }

  return {
    ok: true,
    profile: {
      id,
      title: String(raw.title || id).trim(),
      gameMatch,
      processNames,
      moduleName: String(raw.moduleName || '').trim(),
      anchors,
      fields,
    },
  };
}

function getMemoryProfilesDir(userDataDir = '') {
  if (!userDataDir) return '';
  return path.join(userDataDir, 'memory-profiles');
}

function loadUserMemoryProfiles(userDataDir = '') {
  const dir = getMemoryProfilesDir(userDataDir);
  if (!dir || !fs.existsSync(dir)) return [];

  let dirMtimeMs = 0;
  let files = [];
  try {
    dirMtimeMs = fs.statSync(dir).mtimeMs;
    files = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile() && f.name.toLowerCase().endsWith('.json'));
  } catch {
    return [];
  }

  let newestFileMtime = dirMtimeMs;
  for (const f of files) {
    try {
      const st = fs.statSync(path.join(dir, f.name));
      if (st.mtimeMs > newestFileMtime) newestFileMtime = st.mtimeMs;
    } catch {}
  }

  const cached = profileDirCache.get(dir);
  if (cached && cached.mtimeMs === newestFileMtime) {
    return cached.profiles;
  }

  const profiles = [];
  for (const f of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(dir, f.name), 'utf8'));
      const check = validateMemoryProfile(parsed);
      if (check.ok) profiles.push(check.profile);
    } catch {
      // ignore malformed user profile files
    }
  }

  profileDirCache.set(dir, { mtimeMs: newestFileMtime, profiles });
  return profiles;
}

function findMatchingMemoryProfile(game, userDataDir = '') {
  if (!game) return null;
  const profiles = loadUserMemoryProfiles(userDataDir);
  if (profiles.length === 0) return null;

  const gameName = String(game.name || '').toLowerCase();
  const procName = String(
    game.processName || (game.path ? path.basename(game.path) : '')
  )
    .trim()
    .toLowerCase();

  for (const prof of profiles) {
    if (procName && prof.processNames.some((p) => p === procName || `${p}.exe` === procName)) {
      return prof;
    }
    if (prof.gameMatch) {
      try {
        if (new RegExp(prof.gameMatch, 'i').test(gameName)) {
          return prof;
        }
      } catch {
        if (gameName.includes(prof.gameMatch.toLowerCase())) return prof;
      }
    }
  }
  return null;
}

function parseSignedOffsetNum(tok = '0') {
  const s = String(tok || '0').trim();
  const neg = s.startsWith('-');
  const body = s.replace(/^[+-]/, '').trim();
  const val = body.toLowerCase().startsWith('0x') ? parseInt(body.slice(2), 16) : parseInt(body, 10);
  if (!Number.isFinite(val)) return 0;
  return neg ? -val : val;
}

async function resolveProfileAnchors(pid, profile) {
  const cacheKey = `${pid}:${profile.id}`;
  const existing = resolvedAnchorCache.get(cacheKey);
  if (existing) return existing;

  const resolvedMap = new Map();
  const modCache = new Map();

  const getModBase = async (modName) => {
    const key = String(modName || '').toLowerCase();
    if (modCache.has(key)) return modCache.get(key);
    const info = await getProcessModuleInfo(pid, modName);
    const baseNum = info.ok && info.baseAddress ? Number(info.baseAddress) : 0;
    modCache.set(key, baseNum);
    return baseNum;
  };

  for (const [anchorName, spec] of Object.entries(profile.anchors || {})) {
    if (spec.kind === 'module') {
      const modBase = await getModBase(spec.moduleName);
      if (modBase > 0) {
        resolvedMap.set(anchorName, String(modBase + parseSignedOffsetNum(spec.moduleOffset)));
      }
    } else if (spec.kind === 'aob') {
      const scan = await scanProcessModuleAob(pid, {
        moduleName: spec.moduleName,
        pattern: spec.pattern,
        maxScanBytes: spec.maxScanBytes,
        ripOffset: spec.ripOffset,
        ripInstrLen: spec.ripInstrLen,
      });
      if (scan.found) {
        const target = Number(scan.resolvedAddress || scan.address) + (spec.postOffset || 0);
        if (Number.isFinite(target) && target > 0x10000) {
          resolvedMap.set(anchorName, String(Math.round(target)));
        }
      }
    }
  }

  const defaultBase = await getModBase(profile.moduleName || '');
  const entry = { anchors: resolvedMap, defaultBase };
  resolvedAnchorCache.set(cacheKey, entry);
  return entry;
}

async function readLiveMemoryState(game, pid, userDataDir = '') {
  const numPid = Number(pid);
  if (!game || !Number.isFinite(numPid) || numPid <= 4) return null;

  const profile = findMatchingMemoryProfile(game, userDataDir);
  if (!profile) return null;

  const anchorInfo = await resolveProfileAnchors(numPid, profile);
  const batchRequests = [];
  for (const f of profile.fields) {
    let baseAddr = '';
    if (f.anchor) {
      baseAddr = anchorInfo.anchors.get(f.anchor) || '';
    } else if (anchorInfo.defaultBase > 0) {
      baseAddr = String(anchorInfo.defaultBase);
    }
    if (!baseAddr) continue;
    batchRequests.push({
      name: f.name,
      baseAddress: baseAddr,
      offsets: f.offsets,
      type: f.type,
      length: f.length,
    });
  }

  if (batchRequests.length === 0) return null;
  const batchRes = await readProcessPointerBatch(numPid, batchRequests);
  if (!batchRes.ok) return null;

  const fields = {};
  const lines = [`Sumber RAM Live: ${profile.title} (PID ${numPid}, Read-Only)`];
  const summaryParts = [];

  for (const spec of profile.fields) {
    let rawVal = batchRes.values[spec.name];
    if (rawVal === null || rawVal === undefined || rawVal === '') continue;
    if (typeof rawVal === 'number' && spec.scale !== 1) {
      rawVal = Math.round(rawVal * spec.scale * 100) / 100;
    }
    const formattedVal = spec.unit ? `${rawVal}${spec.unit}` : rawVal;
    fields[spec.name] = formattedVal;
    lines.push(`${spec.label}: ${formattedVal}`);
    if (summaryParts.length < 4) {
      summaryParts.push(`${spec.label} ${formattedVal}`);
    }
  }

  if (summaryParts.length === 0) return null;

  return {
    ok: true,
    gameType: 'ram_profile',
    ramAttached: true,
    sourceLabel: `RAM Live (${profile.title})`,
    summaryLine: summaryParts.join(' • '),
    fields,
    promptBlock: lines.join('\n'),
    updatedAt: new Date().toISOString(),
  };
}

function clearMemoryAnchorCache(pid = 0) {
  const cleanPid = Number(pid);
  if (cleanPid > 0) {
    const prefix = `${cleanPid}:`;
    for (const key of resolvedAnchorCache.keys()) {
      if (key.startsWith(prefix)) resolvedAnchorCache.delete(key);
    }
    return;
  }
  resolvedAnchorCache.clear();
}

module.exports = {
  parseAobPattern,
  validateMemoryProfile,
  getMemoryProfilesDir,
  loadUserMemoryProfiles,
  findMatchingMemoryProfile,
  readLiveMemoryState,
  clearMemoryAnchorCache,
};
