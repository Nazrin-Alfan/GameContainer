const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { validateMemoryProfile } = require('./memoryReader');

const ALLOWED_STRATEGIES = new Set(['save_file', 'ram_only', 'unsupported']);
const ALLOWED_FORMATS = new Set([
  'json',
  'zlib_json',
  'gzip_json',
  'gvas',
  'zlib_gvas',
  'ini',
  'xml',
  'regex_text',
  'binary_strings',
  'binary_utf16',
  'lz4_strings',
  'binary_offsets',
]);
const ALLOWED_PICK_MODES = new Set(['newest', 'largest', 'exact']);
const ALLOWED_OFFSET_TYPES = new Set([
  'i8',
  'u8',
  'i16',
  'u16',
  'i32',
  'u32',
  'f32',
  'f64',
  'utf8',
  'utf16le',
  'utf16be',
]);
const OFFSET_TOKEN_RE = /^[+-]?(?:0x[0-9a-f]+|\d+)$/i;

const SKIP_SAVE_EXTS = new Set([
  '.exe', '.dll', '.pak', '.ucas', '.utoc', '.so', '.dylib',
  '.mp4', '.mkv', '.webm', '.avi', '.mov',
  '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tga', '.dds',
  '.wav', '.ogg', '.mp3', '.flac', '.bnk', '.wem',
  '.pdb', '.lib', '.obj', '.zip', '.7z', '.rar',
]);

const MAX_SAVE_BYTES = 32 * 1024 * 1024;
const UNSAFE_REGEX_RE = /(\([^)]*[+*][^)]*\)[+*]|([+*])\s*\2|\.\*\.\*)/;

function getStateProfilesDir(userDataDir = '') {
  if (!userDataDir) return '';
  return path.join(userDataDir, 'state-profiles');
}

function sanitizeProfileFileId(gameId = '') {
  const clean = String(gameId || '')
    .trim()
    .replace(/[^a-z0-9_.-]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return clean || 'game';
}

function getStateProfilePath(gameId, userDataDir = '') {
  const dir = getStateProfilesDir(userDataDir);
  if (!dir || !gameId) return '';
  return path.join(dir, `${sanitizeProfileFileId(gameId)}.json`);
}

function isUnsafeRegexPattern(pattern = '') {
  const s = String(pattern || '');
  if (!s || s.length > 120) return true;
  if (UNSAFE_REGEX_RE.test(s)) return true;
  return false;
}

function globToRegExp(glob = '*') {
  const raw = String(glob || '*').trim() || '*';
  const escaped = raw
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${escaped}$`, 'i');
}

function findZlibHeaderOffset(buf, maxScan = 64) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return -1;
  const limit = Math.min(buf.length - 2, maxScan);
  for (let i = 0; i <= limit; i += 1) {
    if (buf[i] === 0x78 && (buf[i + 1] === 0x9c || buf[i + 1] === 0xda || buf[i + 1] === 0x01)) {
      return i;
    }
  }
  return -1;
}

function findGzipHeaderOffset(buf, maxScan = 32) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return -1;
  const limit = Math.min(buf.length - 3, maxScan);
  for (let i = 0; i <= limit; i += 1) {
    if (buf[i] === 0x1f && buf[i + 1] === 0x8b && buf[i + 2] === 0x08) {
      return i;
    }
  }
  return -1;
}

function readGvasFStringAt(buf, offset) {
  if (!Buffer.isBuffer(buf) || offset < 0 || offset + 4 > buf.length) {
    return { value: '', pos: offset };
  }
  const len = buf.readInt32LE(offset);
  if (len === 0) return { value: '', pos: offset + 4 };
  if (len > 0 && len < 4096 && offset + 4 + len <= buf.length) {
    const raw = buf.subarray(offset + 4, offset + 4 + len - 1).toString('utf8');
    return { value: raw.replace(/[\x00-\x1f]/g, '').trim(), pos: offset + 4 + len };
  }
  if (len < 0 && -len < 2048 && offset + 4 + (-len) * 2 <= buf.length) {
    const byteLen = (-len) * 2;
    const raw = buf.subarray(offset + 4, offset + 4 + byteLen - 2).toString('utf16le');
    return { value: raw.replace(/[\x00-\x1f]/g, '').trim(), pos: offset + 4 + byteLen };
  }
  return { value: '', pos: offset };
}

function readUInt64ApproxLE(buf, offset) {
  if (!Buffer.isBuffer(buf) || offset < 0 || offset + 8 > buf.length) return 0;
  const lo = buf.readUInt32LE(offset);
  const hi = buf.readUInt32LE(offset + 4);
  return hi * 4294967296 + lo;
}

function readInt64ApproxLE(buf, offset) {
  if (!Buffer.isBuffer(buf) || offset < 0 || offset + 8 > buf.length) return 0;
  const lo = buf.readUInt32LE(offset);
  const hi = buf.readInt32LE(offset + 4);
  return hi * 4294967296 + lo;
}

function scanGvasProperties(buf, maxProps = 60) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return [];
  if (buf.subarray(0, 4).toString('ascii') !== 'GVAS') return [];

  const KNOWN_TYPES = [
    'IntProperty',
    'UInt32Property',
    'Int64Property',
    'UInt64Property',
    'FloatProperty',
    'DoubleProperty',
    'StrProperty',
    'BoolProperty',
    'EnumProperty',
    'NameProperty',
  ];

  const candidates = [];
  const seenOffsets = new Set();

  for (const typeName of KNOWN_TYPES) {
    const byteLen = Buffer.byteLength(typeName, 'ascii') + 1;
    const pat = Buffer.alloc(4 + byteLen);
    pat.writeInt32LE(byteLen, 0);
    pat.write(`${typeName}\0`, 4, 'ascii');

    let pos = 0;
    while (pos < buf.length) {
      const idx = buf.indexOf(pat, pos);
      if (idx < 0) break;
      pos = idx + 4;
      if (idx < 5 || seenOffsets.has(idx)) continue;

      let nameStart = -1;
      let propName = '';
      for (let lookback = 5; lookback <= 96 && idx - lookback >= 0; lookback += 1) {
        const candidateOff = idx - lookback;
        const strLen = buf.readInt32LE(candidateOff);
        if (strLen === lookback - 4 && strLen >= 2 && strLen <= 92) {
          const rawName = buf.subarray(candidateOff + 4, idx - 1).toString('ascii');
          if (buf[idx - 1] === 0 && /^[A-Za-z_][A-Za-z0-9_.\-]{0,88}$/.test(rawName)) {
            nameStart = candidateOff;
            propName = rawName;
            break;
          }
        }
      }
      if (nameStart < 0 || !propName || propName === 'None') continue;

      const afterType = idx + pat.length;
      if (afterType + 9 > buf.length) continue;

      const propSize = readUInt64ApproxLE(buf, afterType);
      const afterSize = afterType + 8;

      let value = null;
      if (typeName === 'BoolProperty') {
        if (afterSize + 1 <= buf.length) {
          value = buf[afterSize] === 1;
        }
      } else if (typeName === 'IntProperty') {
        const valOff = afterSize + 1;
        if (valOff + 4 <= buf.length) value = buf.readInt32LE(valOff);
      } else if (typeName === 'UInt32Property') {
        const valOff = afterSize + 1;
        if (valOff + 4 <= buf.length) value = buf.readUInt32LE(valOff);
      } else if (typeName === 'Int64Property') {
        const valOff = afterSize + 1;
        if (valOff + 8 <= buf.length) value = readInt64ApproxLE(buf, valOff);
      } else if (typeName === 'UInt64Property') {
        const valOff = afterSize + 1;
        if (valOff + 8 <= buf.length) value = readUInt64ApproxLE(buf, valOff);
      } else if (typeName === 'FloatProperty') {
        const valOff = afterSize + 1;
        if (valOff + 4 <= buf.length) {
          const fv = buf.readFloatLE(valOff);
          value = Number.isFinite(fv) ? Math.round(fv * 1000) / 1000 : null;
        }
      } else if (typeName === 'DoubleProperty') {
        const valOff = afterSize + 1;
        if (valOff + 8 <= buf.length) {
          const dv = buf.readDoubleLE(valOff);
          value = Number.isFinite(dv) ? Math.round(dv * 1000) / 1000 : null;
        }
      } else if (typeName === 'StrProperty' || typeName === 'NameProperty') {
        if (propSize >= 4 && propSize <= 1024 && afterSize + 1 + 4 <= buf.length) {
          const s = readGvasFStringAt(buf, afterSize + 1);
          if (s.pos > afterSize + 1) value = s.value;
        }
      } else if (typeName === 'EnumProperty') {
        const enumType = readGvasFStringAt(buf, afterSize);
        if (enumType.pos > afterSize && enumType.pos + 1 < buf.length) {
          const enumVal = readGvasFStringAt(buf, enumType.pos + 1);
          if (enumVal.pos > enumType.pos + 1) {
            const parts = enumVal.value.split('::');
            value = (parts[parts.length - 1] || enumVal.value).trim();
          }
        }
      }

      if (value !== null && value !== undefined && value !== '') {
        seenOffsets.add(idx);
        candidates.push({ offset: nameStart, name: propName, type: typeName, value });
      }
    }
  }

  candidates.sort((a, b) => a.offset - b.offset);
  const deduped = [];
  const nameCounts = new Map();
  for (const item of candidates) {
    const count = nameCounts.get(item.name) || 0;
    if (count >= 2) continue;
    nameCounts.set(item.name, count + 1);
    deduped.push({ name: item.name, type: item.type, value: item.value });
    if (deduped.length >= maxProps) break;
  }
  return deduped;
}

function sanitizeLlmJsonString(candidate = '') {
  const raw = String(candidate || '').trim();
  if (!raw) return '';

  let out = '';
  let inString = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (!inString) {
      if (ch === '"') inString = true;
      out += ch;
      continue;
    }

    if (ch === '"') {
      inString = false;
      out += ch;
      continue;
    }

    if (ch === '\\') {
      const next = raw[i + 1];
      if (next === undefined) {
        out += '\\\\';
      } else if (next === '\\' || next === '"' || next === '/' || next === 'b' || next === 'f' || next === 'n' || next === 'r' || next === 't') {
        out += ch + next;
        i += 1;
      } else if (next === 'u' && /^[0-9a-f]{4}$/i.test(raw.slice(i + 2, i + 6))) {
        out += raw.slice(i, i + 6);
        i += 5;
      } else {
        out += '\\\\';
      }
      continue;
    }

    out += ch;
  }

  return out.replace(/,(\s*[}\]])/g, '$1');
}

function tryParseRelaxedJson(candidate = '') {
  const trimmed = String(candidate || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {}
  try {
    const repaired = sanitizeLlmJsonString(trimmed);
    const parsed = JSON.parse(repaired);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {}
  return null;
}

function isProfileLikeObject(obj) {
  return Boolean(obj && typeof obj === 'object' && !Array.isArray(obj) && (obj.strategy || obj.saveSource || obj.ramProfile));
}

function extractAiStateProfileBlock(text = '') {
  const raw = String(text || '');
  if (!raw) return null;

  // 1. Prefer explicit ```gc-state-profile ... ``` fences
  const taggedRe = /```gc-state-profile[^\n]*\r?\n([\s\S]*?)```/gi;
  let m;
  let last = null;
  while ((m = taggedRe.exec(raw)) !== null) {
    const parsed = tryParseRelaxedJson(m[1]);
    if (parsed) last = parsed;
  }
  if (last) return last;

  // 2. Fallback: any fenced code block (```json or plain ```) containing a profile object
  const fenceRe = /```[^\n]*\r?\n([\s\S]*?)```/gi;
  while ((m = fenceRe.exec(raw)) !== null) {
    const parsed = tryParseRelaxedJson(m[1]);
    if (isProfileLikeObject(parsed)) {
      last = parsed;
    }
  }
  if (last) return last;

  // 3. Fallback: balanced bare JSON objects emitted without code fences
  let depth = 0;
  let startIdx = -1;
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      if (depth === 0) startIdx = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && startIdx >= 0) {
          const slice = raw.slice(startIdx, i + 1);
          const parsed = tryParseRelaxedJson(slice);
          if (isProfileLikeObject(parsed)) {
            last = parsed;
          }
          startIdx = -1;
        }
      }
    }
  }
  return last;
}

function extractUtf16Strings(buf, isBE = false, maxBytes = 65536) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return '';
  const sliceLen = Math.min(buf.length - (buf.length % 2), maxBytes);
  const segs = [];
  for (const align of [0, 1]) {
    const avail = sliceLen - align;
    const evenLen = avail - (avail % 2);
    if (evenLen < 6) continue;
    let slice = buf.subarray(align, align + evenLen);
    if (isBE) {
      slice = Buffer.from(slice);
      slice.swap16();
    }
    const decoded = slice.toString('utf16le');
    const matches = decoded.match(/[\x20-\x7e]{3,160}/g) || [];
    for (const s of matches) {
      const clean = s.trim();
      if (clean.length >= 3 && /[A-Za-z0-9]/.test(clean) && !segs.includes(clean)) {
        segs.push(clean);
        if (segs.length >= 120) break;
      }
    }
    if (segs.length >= 120) break;
  }
  return segs.join('\n');
}

function applyXorKey(buf, xorKeyStr = '') {
  if (!Buffer.isBuffer(buf) || !xorKeyStr) return buf;
  const rawSpec = String(xorKeyStr).trim();
  if (!rawSpec) return buf;
  let keyBuf;
  if (/^hex:/i.test(rawSpec)) {
    const hexClean = rawSpec.slice(4).replace(/[^0-9a-f]/gi, '');
    if (hexClean.length < 2 || hexClean.length % 2 !== 0) return buf;
    keyBuf = Buffer.from(hexClean, 'hex');
  } else {
    keyBuf = Buffer.from(rawSpec, 'utf8');
  }
  if (!keyBuf || keyBuf.length === 0) return buf;
  const out = Buffer.allocUnsafe(buf.length);
  for (let i = 0; i < buf.length; i += 1) {
    out[i] = buf[i] ^ keyBuf[i % keyBuf.length];
  }
  return out;
}

function decompressLz4Block(src, maxOut = 524288) {
  if (!Buffer.isBuffer(src) || src.length === 0) return Buffer.alloc(0);
  const out = [];
  let i = 0;

  while (i < src.length && out.length < maxOut) {
    const token = src[i];
    i += 1;

    let literalLen = token >>> 4;
    if (literalLen === 15) {
      while (i < src.length) {
        const extra = src[i];
        i += 1;
        literalLen += extra;
        if (extra !== 255) break;
      }
    }

    if (literalLen > 0) {
      if (i + literalLen > src.length) break;
      const copyEnd = i + literalLen;
      while (i < copyEnd && out.length < maxOut) {
        out.push(src[i]);
        i += 1;
      }
    }

    if (i >= src.length) break;
    if (i + 2 > src.length) break;

    const offset = src[i] | (src[i + 1] << 8);
    i += 2;
    if (offset === 0 || offset > out.length) break;

    let matchLen = (token & 0x0f) + 4;
    if ((token & 0x0f) === 15) {
      while (i < src.length) {
        const extra = src[i];
        i += 1;
        matchLen += extra;
        if (extra !== 255) break;
      }
    }

    for (let m = 0; m < matchLen && out.length < maxOut; m += 1) {
      out.push(out[out.length - offset]);
    }
  }

  return Buffer.from(out);
}

function extractLz4ReadableText(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return '';
  const chunks = [];
  const collectReadable = (b) => {
    if (!b || b.length === 0) return;
    const ascii = b.toString('latin1').match(/[\x20-\x7e]{4,160}/g) || [];
    for (const s of ascii) {
      const clean = s.trim();
      if (clean.length >= 4 && !chunks.includes(clean)) chunks.push(clean);
      if (chunks.length >= 250) break;
    }
  };

  // Try raw LZ4 at common offsets + REDengine SNFHFZLC header offsets (0x00, 0x04, 0x10, 0x14, 0x20)
  for (const off of [0, 4, 8, 12, 16, 20, 24, 32]) {
    if (off >= buf.length) continue;
    try {
      const decomp = decompressLz4Block(buf.subarray(off, Math.min(buf.length, off + 262144)), 262144);
      if (decomp.length > 32) collectReadable(decomp);
    } catch {}
  }

  collectReadable(buf.subarray(0, Math.min(buf.length, 262144)));
  const u16 = extractUtf16Strings(buf, false, 65536);
  if (u16) chunks.push(u16);
  return chunks.join('\n');
}

function validateStateProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Profil state harus berupa objek JSON.' };
  }

  const gameId = String(raw.gameId || '').trim();
  if (!gameId) {
    return { ok: false, error: 'gameId wajib diisi pada profil state.' };
  }

  const strategy = String(raw.strategy || '').trim();
  if (!ALLOWED_STRATEGIES.has(strategy)) {
    return { ok: false, error: `Strategi profil tidak valid: "${strategy || '?'}"` };
  }

  let saveSource = null;
  const format = raw.saveSource ? String(raw.saveSource.format || '').trim().toLowerCase() : '';

  if (strategy === 'save_file') {
    if (!raw.saveSource || typeof raw.saveSource !== 'object') {
      return { ok: false, error: 'saveSource wajib ada untuk strategi save_file.' };
    }
    const dirRaw = String(raw.saveSource.dir || '').trim();
    if (!dirRaw || !path.isAbsolute(dirRaw)) {
      return { ok: false, error: 'saveSource.dir harus berupa path absolut yang valid.' };
    }
    const normalizedParts = dirRaw.split(/[\\/]+/);
    if (normalizedParts.includes('..')) {
      return { ok: false, error: 'saveSource.dir tidak boleh mengandung path traversal (..).' };
    }
    if (!ALLOWED_FORMATS.has(format)) {
      return { ok: false, error: `Format save tidak didukung: "${format || '?'}"` };
    }
    const filePattern = String(raw.saveSource.filePattern || '*').trim() || '*';
    if (filePattern.includes('..') || filePattern.includes('/') || filePattern.includes('\\')) {
      return { ok: false, error: 'saveSource.filePattern tidak boleh mengandung path separator.' };
    }
    const pick = ALLOWED_PICK_MODES.has(String(raw.saveSource.pick || 'newest'))
      ? String(raw.saveSource.pick || 'newest')
      : 'newest';

    let headerOffset = 0;
    if (raw.saveSource.headerOffset !== undefined && raw.saveSource.headerOffset !== null && raw.saveSource.headerOffset !== '') {
      const parsedOff = parseNumericToken(String(raw.saveSource.headerOffset));
      if (parsedOff < 0 || parsedOff > 1048576) {
        return { ok: false, error: 'saveSource.headerOffset tidak valid (harus 0 sampai 1MB).' };
      }
      headerOffset = parsedOff;
    }
    const xorKey = typeof raw.saveSource.xorKey === 'string' ? raw.saveSource.xorKey.slice(0, 128) : '';

    saveSource = {
      dir: path.normalize(dirRaw),
      filePattern,
      recursive: raw.saveSource.recursive !== false,
      pick,
      format,
      headerOffset,
      xorKey,
    };
  }

  const rawFields = Array.isArray(raw.fields) ? raw.fields : [];
  if (strategy === 'save_file' && rawFields.length === 0) {
    return { ok: false, error: 'Profil save_file harus memiliki minimal 1 field untuk dibaca.' };
  }
  if (rawFields.length > 16) {
    return { ok: false, error: 'Maksimal 16 field per profil state.' };
  }

  const fields = [];
  for (let i = 0; i < rawFields.length; i += 1) {
    const f = rawFields[i];
    if (!f || typeof f !== 'object') continue;
    const name = String(f.name || f.key || `field_${i + 1}`).trim();
    const label = String(f.label || name).trim();
    const fieldPath = String(f.path || f.key || '').trim();
    const offsetStr = f.offset !== undefined && f.offset !== null ? String(f.offset).trim() : '';

    if (format === 'binary_offsets') {
      if (!offsetStr || !OFFSET_TOKEN_RE.test(offsetStr)) {
        return { ok: false, error: `Field "${name}" membutuhkan offset hex/numerik yang valid.` };
      }
      const valueType = String(f.valueType || f.type || 'i32').trim().toLowerCase();
      if (!ALLOWED_OFFSET_TYPES.has(valueType)) {
        return { ok: false, error: `Field "${name}" memiliki valueType tidak valid: ${valueType}` };
      }
    } else if (strategy === 'save_file') {
      if (!fieldPath) {
        return { ok: false, error: `Field "${name}" wajib memiliki path/key.` };
      }
      if (
        (format === 'regex_text' || format === 'binary_strings' || format === 'binary_utf16' || format === 'lz4_strings') &&
        isUnsafeRegexPattern(fieldPath)
      ) {
        return { ok: false, error: `Pola regex pada field "${name}" terlalu panjang atau tidak aman.` };
      }
    }

    fields.push({
      name,
      label,
      path: fieldPath,
      type: String(f.type || 'auto').trim().toLowerCase(),
      offset: offsetStr,
      valueType: String(f.valueType || 'i32').trim().toLowerCase(),
      endian: String(f.endian || 'LE').toUpperCase() === 'BE' ? 'BE' : 'LE',
      length: Math.max(4, Math.min(128, Number(f.length) || 64)),
      scale: typeof f.scale === 'number' && Number.isFinite(f.scale) ? f.scale : 1,
      unit: typeof f.unit === 'string' ? f.unit.trim().slice(0, 24) : '',
    });
  }

  let ramProfile = null;
  if (raw.ramProfile && typeof raw.ramProfile === 'object') {
    const ramCheck = validateMemoryProfile(raw.ramProfile);
    if (!ramCheck.ok) {
      return { ok: false, error: `ramProfile tidak valid: ${ramCheck.error}` };
    }
    ramProfile = ramCheck.profile;
  }

  return {
    ok: true,
    profile: {
      version: Number(raw.version) || 1,
      gameId,
      gameName: String(raw.gameName || '').trim(),
      engine: String(raw.engine || '').trim(),
      strategy,
      summary: String(raw.summary || '').trim().slice(0, 320),
      analyzedAt: String(raw.analyzedAt || new Date().toISOString()),
      saveSource,
      fields,
      ramProfile,
    },
  };
}

function loadStateProfile(gameId, userDataDir = '') {
  const filePath = getStateProfilePath(gameId, userDataDir);
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const check = validateStateProfile(raw);
    return check.ok ? check.profile : null;
  } catch {
    return null;
  }
}

function saveStateProfile(profile, userDataDir = '') {
  const check = validateStateProfile(profile);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  const dir = getStateProfilesDir(userDataDir);
  if (!dir) return { ok: false, error: 'userDataDir tidak valid.' };
  fs.mkdirSync(dir, { recursive: true });
  const filePath = getStateProfilePath(check.profile.gameId, userDataDir);
  fs.writeFileSync(filePath, JSON.stringify(check.profile, null, 2), 'utf8');
  return { ok: true, filePath, profile: check.profile };
}

function deleteStateProfile(gameId, userDataDir = '') {
  const filePath = getStateProfilePath(gameId, userDataDir);
  if (filePath && fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
    return true;
  }
  return false;
}

function findMatchingSaveFile(saveSource) {
  if (!saveSource?.dir || !fs.existsSync(saveSource.dir)) return null;
  const matcher = globToRegExp(saveSource.filePattern || '*');
  const maxDepth = saveSource.recursive === false ? 0 : 3;
  const exactName = saveSource.pick === 'exact' ? String(saveSource.filePattern || '').toLowerCase() : '';
  const candidates = [];

  const walk = (dir, depth) => {
    if (candidates.length >= 250) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (depth < maxDepth) walk(full, depth + 1);
        continue;
      }
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (SKIP_SAVE_EXTS.has(ext)) continue;
      if (exactName && ent.name.toLowerCase() !== exactName) continue;
      if (!exactName && !matcher.test(ent.name)) continue;
      try {
        const st = fs.statSync(full);
        if (st.size > 0 && st.size <= MAX_SAVE_BYTES) {
          candidates.push({ path: full, name: ent.name, size: st.size, mtimeMs: st.mtimeMs });
        }
      } catch {}
    }
  };

  walk(saveSource.dir, 0);
  if (candidates.length === 0) return null;

  if (saveSource.pick === 'largest') {
    candidates.sort((a, b) => b.size - a.size || b.mtimeMs - a.mtimeMs);
  } else {
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  }
  return candidates[0];
}

function resolveJsonPath(root, pathExpr) {
  if (root === null || root === undefined) return undefined;
  const rawPath = String(pathExpr || '').trim();
  if (!rawPath) return undefined;

  const normalized = rawPath.replace(/\[(\d+)\]/g, '.$1').replace(/^\.+/, '');
  const parts = normalized.split('.').filter(Boolean);

  let cur = root;
  for (const part of parts) {
    if (cur === null || cur === undefined) {
      cur = undefined;
      break;
    }
    if (Array.isArray(cur) && /^\d+$/.test(part)) {
      cur = cur[Number(part)];
    } else if (typeof cur === 'object') {
      if (Object.prototype.hasOwnProperty.call(cur, part)) {
        cur = cur[part];
      } else {
        const lowPart = part.toLowerCase();
        const ciKey = Object.keys(cur).find((k) => k.toLowerCase() === lowPart);
        cur = ciKey !== undefined ? cur[ciKey] : undefined;
      }
    } else {
      cur = undefined;
      break;
    }
  }
  if (cur !== undefined) return cur;

  // Fallback recursive case-insensitive search for single-key or tail key (max depth 5)
  const targetKey = (parts[parts.length - 1] || rawPath).toLowerCase();
  const queue = [{ node: root, depth: 0 }];
  let visited = 0;
  while (queue.length > 0 && visited < 400) {
    const { node, depth } = queue.shift();
    visited += 1;
    if (!node || typeof node !== 'object') continue;
    if (!Array.isArray(node)) {
      for (const [k, v] of Object.entries(node)) {
        if (k.toLowerCase() === targetKey && (v === null || typeof v !== 'object')) {
          return v;
        }
        if (depth < 5 && v && typeof v === 'object') {
          queue.push({ node: v, depth: depth + 1 });
        }
      }
    } else if (depth < 5) {
      for (let i = 0; i < Math.min(node.length, 20); i += 1) {
        if (node[i] && typeof node[i] === 'object') {
          queue.push({ node: node[i], depth: depth + 1 });
        }
      }
    }
  }
  return undefined;
}

function parseIniSections(text = '') {
  const flat = new Map();
  let section = '';
  for (const line of String(text || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith(';') || trimmed.startsWith('#')) continue;
    const secMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      section = secMatch[1].trim().toLowerCase();
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const k = trimmed.slice(0, eqIdx).trim().toLowerCase();
    const v = trimmed.slice(eqIdx + 1).trim();
    if (section) flat.set(`${section}.${k}`, v);
    if (!flat.has(k)) flat.set(k, v);
  }
  return flat;
}

function parseNumericToken(tok = '0') {
  const s = String(tok || '0').trim();
  const val = s.toLowerCase().startsWith('0x') ? parseInt(s.slice(2), 16) : parseInt(s, 10);
  return Number.isFinite(val) ? val : -1;
}

function formatExtractedValue(rawVal, spec) {
  if (rawVal === undefined || rawVal === null || rawVal === '') return null;
  if (typeof rawVal === 'boolean') return rawVal ? 'Ya' : 'Tidak';

  let val = rawVal;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    if (spec.scale !== 1 && /^-?\d+(?:\.\d+)?$/.test(trimmed)) {
      val = Number(trimmed);
    } else {
      return spec.unit ? `${trimmed} ${spec.unit}` : trimmed;
    }
  }

  if (typeof val === 'number' && Number.isFinite(val)) {
    const scaled = spec.scale !== 1 ? Math.round(val * spec.scale * 100) / 100 : Math.round(val * 1000) / 1000;
    return spec.unit ? `${scaled} ${spec.unit}` : scaled;
  }

  if (Array.isArray(val)) {
    const compact = val
      .slice(0, 6)
      .filter((x) => x !== null && x !== undefined && typeof x !== 'object')
      .join(', ');
    return compact || `${val.length} item`;
  }

  return null;
}

function executeStateProfile(profile) {
  const check = validateStateProfile(profile);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  const valid = check.profile;
  if (valid.strategy !== 'save_file' || !valid.saveSource) {
    return { ok: false, error: 'Profil ini tidak memakai strategi save_file.' };
  }

  const targetFile = findMatchingSaveFile(valid.saveSource);
  if (!targetFile) {
    return {
      ok: false,
      error: `File save (${valid.saveSource.filePattern}) tidak ditemukan di ${valid.saveSource.dir}.`,
    };
  }

  let buf;
  try {
    buf = fs.readFileSync(targetFile.path);
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal membaca file save.' };
  }

  const fmt = valid.saveSource.format;
  let workBuf = buf;

  if (valid.saveSource.headerOffset > 0 && valid.saveSource.headerOffset < workBuf.length) {
    workBuf = workBuf.subarray(valid.saveSource.headerOffset);
  }
  if (valid.saveSource.xorKey) {
    workBuf = applyXorKey(workBuf, valid.saveSource.xorKey);
  }

  if (fmt === 'zlib_json' || fmt === 'zlib_gvas') {
    const zOff = findZlibHeaderOffset(workBuf, 64);
    if (zOff < 0) {
      return { ok: false, error: 'Header kompresi zlib tidak ditemukan di file save.' };
    }
    try {
      workBuf = zlib.inflateSync(workBuf.subarray(zOff));
    } catch (err) {
      return { ok: false, error: `Gagal dekompresi zlib: ${err?.message || 'corrupt'}` };
    }
  } else if (fmt === 'gzip_json') {
    const gOff = findGzipHeaderOffset(workBuf, 32);
    if (gOff < 0) {
      return { ok: false, error: 'Header kompresi gzip tidak ditemukan di file save.' };
    }
    try {
      workBuf = zlib.gunzipSync(workBuf.subarray(gOff));
    } catch (err) {
      return { ok: false, error: `Gagal dekompresi gzip: ${err?.message || 'corrupt'}` };
    }
  }

  let parsedJson = null;
  let gvasMap = null;
  let iniMap = null;
  let textBody = '';
  let latinBody = '';
  let utf16Body = '';
  let lz4Body = '';

  if (fmt === 'json' || fmt === 'zlib_json' || fmt === 'gzip_json') {
    try {
      parsedJson = JSON.parse(workBuf.toString('utf8').replace(/^\uFEFF/, ''));
    } catch (err) {
      return { ok: false, error: `Isi JSON save tidak valid: ${err?.message || 'parse error'}` };
    }
  } else if (fmt === 'gvas' || fmt === 'zlib_gvas') {
    const props = scanGvasProperties(workBuf, 500);
    if (props.length === 0) {
      return { ok: false, error: 'Properti GVAS tidak terbaca dari buffer save.' };
    }
    gvasMap = new Map();
    for (const p of props) {
      gvasMap.set(p.name, p.value);
      const low = p.name.toLowerCase();
      if (!gvasMap.has(low)) gvasMap.set(low, p.value);
    }
  } else if (fmt === 'ini') {
    iniMap = parseIniSections(workBuf.subarray(0, 524288).toString('utf8'));
  } else if (fmt === 'xml' || fmt === 'regex_text') {
    textBody = workBuf.subarray(0, 524288).toString('utf8');
  } else if (fmt === 'binary_strings') {
    latinBody = workBuf.subarray(0, 524288).toString('latin1').replace(/[^\x20-\x7e\r\n]/g, ' ');
  } else if (fmt === 'binary_utf16') {
    const u16Le = extractUtf16Strings(workBuf, false, 131072);
    const u16Be = u16Le ? '' : extractUtf16Strings(workBuf, true, 131072);
    utf16Body = [u16Le, u16Be].filter(Boolean).join('\n');
  } else if (fmt === 'lz4_strings') {
    lz4Body = extractLz4ReadableText(workBuf);
  }

  const fields = {};
  const displayFields = [];
  const summaryParts = [];
  const promptLines = [
    `Engine / Source Save: ${valid.engine || 'AI State Profile'} (${targetFile.name})`,
  ];

  for (const spec of valid.fields) {
    let rawVal;
    if (parsedJson !== null) {
      rawVal = resolveJsonPath(parsedJson, spec.path);
    } else if (gvasMap) {
      rawVal = gvasMap.has(spec.path) ? gvasMap.get(spec.path) : gvasMap.get(spec.path.toLowerCase());
    } else if (iniMap) {
      rawVal = iniMap.get(spec.path.toLowerCase());
    } else if (fmt === 'xml') {
      const escaped = spec.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const tagMatch = textBody.match(new RegExp(`<${escaped}[^>]*>([^<]{1,120})</${escaped}>`, 'i'));
      const attrMatch = !tagMatch
        ? textBody.match(new RegExp(`\\b${escaped}\\s*=\\s*["']([^"']{1,120})["']`, 'i'))
        : null;
      rawVal = tagMatch ? tagMatch[1].trim() : attrMatch ? attrMatch[1].trim() : undefined;
    } else if (fmt === 'regex_text' || fmt === 'binary_strings' || fmt === 'binary_utf16' || fmt === 'lz4_strings') {
      try {
        const re = new RegExp(spec.path, 'i');
        const haystack =
          fmt === 'regex_text'
            ? textBody
            : fmt === 'binary_utf16'
              ? utf16Body
              : fmt === 'lz4_strings'
                ? lz4Body
                : latinBody;
        const m = haystack.match(re);
        if (m) rawVal = (m[1] !== undefined ? m[1] : m[0]).trim();
      } catch {
        rawVal = undefined;
      }
    } else if (fmt === 'binary_offsets') {
      const off = parseNumericToken(spec.offset);
      const isBE = spec.endian === 'BE';
      if (off >= 0 && off < workBuf.length) {
        if (spec.valueType === 'i8' && off + 1 <= workBuf.length) {
          rawVal = workBuf.readInt8(off);
        } else if (spec.valueType === 'u8' && off + 1 <= workBuf.length) {
          rawVal = workBuf.readUInt8(off);
        } else if (spec.valueType === 'i16' && off + 2 <= workBuf.length) {
          rawVal = isBE ? workBuf.readInt16BE(off) : workBuf.readInt16LE(off);
        } else if (spec.valueType === 'u16' && off + 2 <= workBuf.length) {
          rawVal = isBE ? workBuf.readUInt16BE(off) : workBuf.readUInt16LE(off);
        } else if (spec.valueType === 'i32' && off + 4 <= workBuf.length) {
          rawVal = isBE ? workBuf.readInt32BE(off) : workBuf.readInt32LE(off);
        } else if (spec.valueType === 'u32' && off + 4 <= workBuf.length) {
          rawVal = isBE ? workBuf.readUInt32BE(off) : workBuf.readUInt32LE(off);
        } else if (spec.valueType === 'f32' && off + 4 <= workBuf.length) {
          rawVal = isBE ? workBuf.readFloatBE(off) : workBuf.readFloatLE(off);
        } else if (spec.valueType === 'f64' && off + 8 <= workBuf.length) {
          rawVal = isBE ? workBuf.readDoubleBE(off) : workBuf.readDoubleLE(off);
        } else if (spec.valueType === 'utf8') {
          const endLimit = Math.min(workBuf.length, off + spec.length);
          let end = off;
          while (end < endLimit && workBuf[end] !== 0) end += 1;
          rawVal = workBuf.subarray(off, end).toString('utf8').replace(/[\x00-\x1f]/g, '').trim();
        } else if (spec.valueType === 'utf16le' || spec.valueType === 'utf16be') {
          const byteCap = Math.min(workBuf.length - off, spec.length * 2);
          const evenCap = byteCap - (byteCap % 2);
          if (evenCap >= 2) {
            let slice = workBuf.subarray(off, off + evenCap);
            if (spec.valueType === 'utf16be') {
              slice = Buffer.from(slice);
              slice.swap16();
            }
            const u = slice.toString('utf16le');
            const nul = u.indexOf('\0');
            rawVal = (nul >= 0 ? u.slice(0, nul) : u).replace(/[\x00-\x1f]/g, '').trim();
          }
        }
      }
    }

    const formatted = formatExtractedValue(rawVal, spec);
    if (formatted === null) continue;

    fields[spec.name] = formatted;
    displayFields.push({ name: spec.name, label: spec.label, value: formatted });
    promptLines.push(`${spec.label}: ${formatted}`);
    if (summaryParts.length < 4) {
      summaryParts.push(`${spec.label}: ${formatted}`);
    }
  }

  if (displayFields.length === 0) {
    return {
      ok: false,
      filePath: targetFile.path,
      error: `Profil "${valid.engine || fmt}" tidak mengekstrak field apa pun dari ${targetFile.name}.`,
    };
  }

  return {
    ok: true,
    gameType: 'ai_state_profile',
    profileId: valid.gameId,
    sourceLabel: `AI State (${targetFile.name})`,
    summaryLine: summaryParts.join(' • '),
    fields,
    displayFields,
    promptBlock: promptLines.join('\n'),
    analysisSummary: valid.summary || '',
    updatedAt: new Date(targetFile.mtimeMs).toISOString(),
  };
}

module.exports = {
  getStateProfilesDir,
  getStateProfilePath,
  scanGvasProperties,
  extractUtf16Strings,
  applyXorKey,
  decompressLz4Block,
  extractAiStateProfileBlock,
  validateStateProfile,
  loadStateProfile,
  saveStateProfile,
  deleteStateProfile,
  findMatchingSaveFile,
  executeStateProfile,
};
