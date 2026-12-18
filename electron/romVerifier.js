const fs = require('node:fs');
const fsPromises = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);
const { path7za } = require('7zip-bin');

const ROM_EXTENSIONS = new Set([
  '.z64',
  '.n64',
  '.v64',
  '.gba',
  '.gb',
  '.gbc',
  '.nds',
  '.3ds',
  '.cci',
  '.cxi',
  '.cia',
  '.nes',
  '.sfc',
  '.smc',
  '.iso',
  '.gcm',
  '.bin',
  '.cue',
  '.chd',
  '.rvz',
  '.nsp',
  '.xci',
  '.a26',
]);

const ARCHIVE_ROM_EXTENSIONS = new Set(['.zip', '.7z']);

function resolve7zaPath(overridePath = '') {
  if (overridePath) return overridePath;
  return String(path7za || '').replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
}

const REGION_BY_CODE = {
  E: 'USA',
  J: 'Japan',
  P: 'Europe',
  D: 'Europe',
  F: 'Europe',
  I: 'Europe',
  S: 'Europe',
  U: 'Europe',
  X: 'Europe',
  Y: 'Europe',
  K: 'Korea',
  A: 'any',
};

const CRC32_TABLE = (() => {
  const table = new Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function readHeadBytes(filePath, length) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, 0);
    return buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

function cleanAscii(buf, start, end) {
  return buf
    .subarray(start, end)
    .toString('latin1')
    .replace(/\0.*$/s, '')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

function identifyN64(buf) {
  if (buf.length < 0x40) return null;
  const magic = buf.readUInt32BE(0);
  const b = Buffer.from(buf);
  let endian = 'big-endian (.z64)';
  if (magic === 0x37804012) {
    b.swap16();
    endian = 'byte-swapped (.v64)';
  } else if (magic === 0x40123780) {
    b.swap32();
    endian = 'little-endian (.n64)';
  } else if (magic !== 0x80371240) {
    return null;
  }
  const title = cleanAscii(b, 0x20, 0x34);
  const gameCode = cleanAscii(b, 0x3b, 0x3f);
  const regionChar = gameCode.slice(-1).toUpperCase();
  return {
    system: 'Nintendo 64',
    title,
    gameCode,
    serial: gameCode,
    region: REGION_BY_CODE[regionChar] || 'unknown',
    endian,
  };
}

function identifyGba(buf) {
  if (buf.length < 0xc0) return null;
  const title = cleanAscii(buf, 0xa0, 0xac);
  const gameCode = cleanAscii(buf, 0xac, 0xb0);
  if (!/^[A-Z0-9]{4}$/.test(gameCode)) return null;
  let sum = 0;
  for (let i = 0xa0; i <= 0xbc; i += 1) {
    sum = (sum + buf[i]) & 0xff;
  }
  const expected = (-(sum + 0x19)) & 0xff;
  const checksumValid = buf[0xbd] === expected;
  const regionChar = gameCode.slice(-1).toUpperCase();
  return {
    system: 'Game Boy Advance',
    title,
    gameCode,
    serial: gameCode,
    region: REGION_BY_CODE[regionChar] || 'unknown',
    checksumValid,
  };
}

function identifyNds(buf) {
  if (buf.length < 0x20) return null;
  const title = cleanAscii(buf, 0x00, 0x0c);
  const gameCode = cleanAscii(buf, 0x0c, 0x10);
  if (!/^[A-Z0-9]{4}$/.test(gameCode)) return null;
  const regionChar = gameCode.slice(-1).toUpperCase();
  return {
    system: 'Nintendo DS',
    title,
    gameCode,
    serial: gameCode,
    region: REGION_BY_CODE[regionChar] || 'unknown',
  };
}

function identifyNes(buf) {
  if (buf.length < 16) return null;
  if (buf[0] !== 0x4e || buf[1] !== 0x45 || buf[2] !== 0x53 || buf[3] !== 0x1a) {
    return null;
  }
  return {
    system: 'NES',
    title: '',
    gameCode: '',
    serial: '',
    region: 'any',
  };
}

function identifyGcWii(buf) {
  if (buf.length < 0x60) return null;
  const wiiMagic = buf.readUInt32BE(0x18);
  const gcMagic = buf.readUInt32BE(0x1c);
  if (wiiMagic !== 0x5d1c9ea3 && gcMagic !== 0xc2339f3d) return null;
  const gameCode = cleanAscii(buf, 0x00, 0x06);
  const title = cleanAscii(buf, 0x20, 0x60);
  const regionChar = gameCode.charAt(3).toUpperCase();
  return {
    system: wiiMagic === 0x5d1c9ea3 ? 'Wii' : 'GameCube',
    title,
    gameCode,
    serial: gameCode,
    region: REGION_BY_CODE[regionChar] || 'unknown',
  };
}

function identifyPs1(filePath) {
  let targetFile = filePath;
  if (path.extname(filePath).toLowerCase() === '.cue') {
    try {
      const text = fs.readFileSync(filePath, 'utf8');
      const m = text.match(/FILE\s+(?:"([^"]+)"|(\S+))/i);
      if (m) {
        const ref = path.join(path.dirname(filePath), path.basename(m[1] || m[2]));
        if (fs.existsSync(ref)) targetFile = ref;
      }
    } catch {
      return null;
    }
  }
  try {
    const head = readHeadBytes(targetFile, 256 * 1024);
    const latin = head.toString('latin1');
    const serialMatch = latin.match(/\b(SLUS|SCUS|SLES|SCES|SLPS|SLPM|SCPS)[_-]?(\d{3})[\.]?(\d{2})\b/i);
    if (!serialMatch) return null;
    const prefix = serialMatch[1].toUpperCase();
    const serial = `${prefix}-${serialMatch[2]}${serialMatch[3]}`;
    const region = prefix.endsWith('US') ? 'USA' : prefix.endsWith('ES') ? 'Europe' : 'Japan';
    return {
      system: 'PlayStation',
      title: '',
      gameCode: serial,
      serial,
      region,
    };
  } catch {
    return null;
  }
}

function readReverseHexId(buf, offset) {
  if (!buf || buf.length < offset + 8) return '';
  const bytes = Buffer.from(buf.subarray(offset, offset + 8));
  bytes.reverse();
  return bytes.toString('hex').toUpperCase();
}

function identify3ds(filePath, ext) {
  const baseTitle = path.basename(filePath, ext);
  try {
    if (ext === '.3ds' || ext === '.cci') {
      const buf = readHeadBytes(filePath, 0x4200);
      if (buf.length >= 0x110 && buf.subarray(0x100, 0x104).toString('latin1') === 'NCSD') {
        const titleId = readReverseHexId(buf, 0x108);
        const productCode =
          buf.length >= 0x4160 && buf.subarray(0x4100, 0x4104).toString('latin1') === 'NCCH'
            ? cleanAscii(buf, 0x4150, 0x4160)
            : '';
        return {
          system: 'Nintendo 3DS',
          title: baseTitle,
          gameCode: productCode || titleId,
          serial: productCode || titleId,
          titleId,
          region: 'any',
        };
      }
    } else if (ext === '.cxi') {
      const buf = readHeadBytes(filePath, 0x200);
      if (buf.length >= 0x160 && buf.subarray(0x100, 0x104).toString('latin1') === 'NCCH') {
        const titleId = readReverseHexId(buf, 0x108);
        const productCode = cleanAscii(buf, 0x150, 0x160);
        return {
          system: 'Nintendo 3DS',
          title: baseTitle,
          gameCode: productCode || titleId,
          serial: productCode || titleId,
          titleId,
          region: 'any',
        };
      }
    } else if (ext === '.cia') {
      const buf = readHeadBytes(filePath, 16384);
      if (buf.length >= 4 && buf.readUInt32LE(0) === 0x2020) {
        let titleId = '';
        for (let i = 0x2000; i + 8 <= buf.length; i += 1) {
          if (buf[i] === 0x00 && buf[i + 1] === 0x04 && buf[i + 2] === 0x00 && buf[i + 3] <= 0x30) {
            titleId = buf.subarray(i, i + 8).toString('hex').toUpperCase();
            break;
          }
        }
        return {
          system: 'Nintendo 3DS',
          title: baseTitle,
          gameCode: titleId,
          serial: titleId,
          titleId,
          region: 'any',
        };
      }
    }
  } catch {}
  return {
    system: 'Nintendo 3DS',
    title: baseTitle,
    gameCode: '',
    serial: '',
    region: 'unknown',
  };
}

function identifySwitch(filePath, ext) {
  const baseTitle = path.basename(filePath, ext);
  try {
    const head = readHeadBytes(filePath, 65536);
    const validMagic =
      (ext === '.nsp' && head.length >= 4 && head.subarray(0, 4).toString('latin1') === 'PFS0') ||
      (ext === '.xci' && head.length >= 0x104 && head.subarray(0x100, 0x104).toString('latin1') === 'HEAD');
    const haystack = `${baseTitle} ${validMagic ? head.toString('latin1') : ''}`;
    const tidMatch = haystack.match(/\b(0100[0-9a-fA-F]{12})\b/);
    const titleId = tidMatch ? tidMatch[1].toUpperCase() : '';
    const isUpdateOrDlc = Boolean(titleId && !titleId.endsWith('000'));
    return {
      system: 'Nintendo Switch',
      title: baseTitle,
      gameCode: titleId,
      serial: titleId,
      titleId,
      isUpdateOrDlc,
      region: 'any',
    };
  } catch {
    return {
      system: 'Nintendo Switch',
      title: baseTitle,
      gameCode: '',
      serial: '',
      region: 'unknown',
    };
  }
}

function identifyAtari2600(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.a26') {
    return {
      system: 'Atari 2600',
      title: path.basename(filePath, ext),
      gameCode: '',
      serial: '',
      region: 'any',
    };
  }
  if ((ext === '.bin' || ext === '.rom') && /atari\s*2600|a2600/i.test(path.dirname(filePath))) {
    try {
      const st = fs.statSync(filePath);
      if (st.size > 0 && st.size <= 131072) {
        return {
          system: 'Atari 2600',
          title: path.basename(filePath, ext),
          gameCode: '',
          serial: '',
          region: 'any',
        };
      }
    } catch {}
  }
  return null;
}

function inferArchivedRomSystem(innerPath = '', archivePath = '') {
  const ext = path.extname(innerPath).toLowerCase();
  const hint = `${archivePath} ${innerPath}`.toLowerCase();
  switch (ext) {
    case '.z64':
    case '.n64':
    case '.v64':
      return 'Nintendo 64';
    case '.gba':
      return 'Game Boy Advance';
    case '.gb':
    case '.gbc':
      return 'Game Boy';
    case '.nds':
      return 'Nintendo DS';
    case '.3ds':
    case '.cci':
    case '.cxi':
    case '.cia':
      return 'Nintendo 3DS';
    case '.nsp':
    case '.xci':
      return 'Nintendo Switch';
    case '.nes':
      return 'NES';
    case '.sfc':
    case '.smc':
      return 'SNES';
    case '.gcm':
      return 'GameCube';
    case '.rvz':
      return /\bgc\b|gamecube/i.test(hint) ? 'GameCube' : 'Wii';
    case '.a26':
      return 'Atari 2600';
    case '.cue':
    case '.chd':
    case '.bin':
      if (/atari\s*2600|a2600/i.test(hint) && ext === '.bin') return 'Atari 2600';
      return 'PlayStation';
    case '.iso':
      if (/gamecube|\bgc\b/i.test(hint)) return 'GameCube';
      if (/\bwii\b/i.test(hint)) return 'Wii';
      if (/ps2|playstation\s*2/i.test(hint)) return 'PlayStation 2';
      if (/psp|playstation\s*portable/i.test(hint)) return 'PlayStation Portable';
      return 'PlayStation';
    default:
      return '';
  }
}

function parse7zArchivedRomsOutput(output, archivePath, maxEntries = 32) {
  const out = [];
  const blocks = String(output || '').split(/\r?\n\r?\n+/);
  for (const blk of blocks) {
    if (out.length >= maxEntries) break;
    const lines = blk.split(/\r?\n/);
    let innerPath = '';
    let size = 0;
    let crc = '';
    let isFolder = false;
    for (const line of lines) {
      const eq = line.indexOf(' = ');
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 3).trim();
      if (key === 'Path') innerPath = val;
      else if (key === 'Size') size = Number(val) || 0;
      else if (key === 'CRC') crc = val.toLowerCase();
      else if (key === 'Folder' && val === '+') isFolder = true;
    }
    if (!innerPath || isFolder || innerPath === archivePath) continue;
    if (innerPath.includes('..')) continue;
    const ext = path.extname(innerPath).toLowerCase();
    if (!ROM_EXTENSIONS.has(ext)) continue;

    out.push({
      innerPath: innerPath.replace(/\\/g, '/'),
      fileName: path.basename(innerPath),
      ext,
      size,
      crc32: /^[a-f0-9]{1,8}$/.test(crc) ? crc.padStart(8, '0') : '',
      system: inferArchivedRomSystem(innerPath, archivePath),
      title: path.basename(innerPath, ext),
    });
  }
  return out;
}

function inspectArchivedRoms(archivePath, { maxEntries = 32, path7zaOverride = '' } = {}) {
  if (!archivePath || !fs.existsSync(archivePath)) return [];
  const exe = resolve7zaPath(path7zaOverride);
  let output = '';
  try {
    output = execFileSync(exe, ['l', '-slt', archivePath], {
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch {
    return [];
  }

  return parse7zArchivedRomsOutput(output, archivePath, maxEntries);
}

async function inspectArchivedRomsAsync(archivePath, { maxEntries = 32, path7zaOverride = '' } = {}) {
  if (!archivePath) return [];
  try {
    await fsPromises.access(archivePath);
  } catch {
    return [];
  }
  const exe = resolve7zaPath(path7zaOverride);
  let output = '';
  try {
    const res = await execFileAsync(exe, ['l', '-slt', archivePath], {
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true,
      maxBuffer: 4 * 1024 * 1024,
    });
    output = res?.stdout || '';
  } catch {
    return [];
  }

  return parse7zArchivedRomsOutput(output, archivePath, maxEntries);
}

function identifyRomHeader(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).toLowerCase();
  try {
    if (['.z64', '.n64', '.v64'].includes(ext)) return identifyN64(readHeadBytes(filePath, 0x40));
    if (ext === '.gba') return identifyGba(readHeadBytes(filePath, 0xc0));
    if (ext === '.nds') return identifyNds(readHeadBytes(filePath, 0x20));
    if (['.3ds', '.cci', '.cxi', '.cia'].includes(ext)) return identify3ds(filePath, ext);
    if (['.nsp', '.xci'].includes(ext)) return identifySwitch(filePath, ext);
    if (ext === '.nes') return identifyNes(readHeadBytes(filePath, 16));
    const atari = identifyAtari2600(filePath);
    if (atari) return atari;
    if (['.iso', '.gcm'].includes(ext)) return identifyGcWii(readHeadBytes(filePath, 0x60)) || identifyPs1(filePath);
    if (['.bin', '.cue'].includes(ext)) return identifyPs1(filePath);
    if (ext === '.rvz' || ext === '.chd') {
      return {
        system: ext === '.rvz' ? 'Wii' : 'Compressed Disc',
        title: path.basename(filePath, ext),
        gameCode: '',
        serial: '',
        region: 'unknown',
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function hashRomFile(filePath, { algos = ['sha1', 'crc32'], signal } = {}) {
  const wantSha1 = algos.includes('sha1');
  const wantMd5 = algos.includes('md5');
  const wantSha256 = algos.includes('sha256');
  const wantCrc32 = algos.includes('crc32');

  const sha1Hash = wantSha1 ? crypto.createHash('sha1') : null;
  const md5Hash = wantMd5 ? crypto.createHash('md5') : null;
  const sha256Hash = wantSha256 ? crypto.createHash('sha256') : null;
  let crc = 0xffffffff;

  await new Promise((resolve, reject) => {
    const rs = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    if (signal) {
      if (signal.aborted) {
        rs.destroy();
        return reject(new Error('Dibatalkan.'));
      }
      signal.addEventListener('abort', () => {
        rs.destroy();
        reject(new Error('Dibatalkan.'));
      }, { once: true });
    }
    rs.on('data', (chunk) => {
      if (sha1Hash) sha1Hash.update(chunk);
      if (md5Hash) md5Hash.update(chunk);
      if (sha256Hash) sha256Hash.update(chunk);
      if (wantCrc32) {
        for (let i = 0; i < chunk.length; i += 1) {
          crc = CRC32_TABLE[(crc ^ chunk[i]) & 0xff] ^ (crc >>> 8);
        }
      }
    });
    rs.on('error', reject);
    rs.on('end', resolve);
  });

  const result = {};
  if (sha1Hash) result.sha1 = sha1Hash.digest('hex');
  if (md5Hash) result.md5 = md5Hash.digest('hex');
  if (sha256Hash) result.sha256 = sha256Hash.digest('hex');
  if (wantCrc32) result.crc32 = ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
  return result;
}

async function verifyRomAgainstRequirement(filePath, requirement = {}) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { ok: false, warnings: ['File atau folder tidak ditemukan.'] };
  }

  let st;
  try {
    st = fs.statSync(filePath);
  } catch {
    return { ok: false, warnings: ['Gagal membaca info file/folder.'] };
  }

  if (st.isDirectory()) {
    const checkFile = String(requirement?.checkFile || '').trim();
    if (checkFile) {
      const resolvedRoot = path.resolve(filePath);
      const target = path.resolve(resolvedRoot, checkFile);
      const rel = path.relative(resolvedRoot, target);
      if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(target)) {
        return {
          ok: false,
          isDirectory: true,
          matchesFormat: false,
          warnings: [`Folder tidak berisi file wajib: ${checkFile}`],
        };
      }
    }
    return { ok: true, isDirectory: true, matchesFormat: true, warnings: [] };
  }

  const ext = path.extname(filePath).toLowerCase();
  const accepted = Array.isArray(requirement.acceptedFormats)
    ? requirement.acceptedFormats.map((e) => String(e).toLowerCase())
    : [];
  const matchesFormat = accepted.length === 0 || accepted.includes(ext);

  const header = identifyRomHeader(filePath);
  const warnings = [];
  if (!matchesFormat) {
    warnings.push(`Ekstensi ${ext} tidak termasuk format yang disarankan (${accepted.join(', ')}).`);
  }

  const expectedHashes = Array.isArray(requirement.expectedHashes) ? requirement.expectedHashes : [];
  let hashes = null;
  let matchesHash = null;
  if (expectedHashes.length > 0) {
    const algos = Array.from(new Set(expectedHashes.map((h) => h.algo).filter(Boolean)));
    hashes = await hashRomFile(filePath, { algos });
    matchesHash = expectedHashes.some((h) => hashes[h.algo] && hashes[h.algo] === String(h.value).toLowerCase());
    if (!matchesHash) {
      warnings.push('Checksum ROM tidak cocok dengan hash yang direkomendasikan proyek.');
    }
  }

  let matchesRegion = true;
  const reqRegion = String(requirement.expectedRegion || 'any');
  if (reqRegion !== 'any' && reqRegion !== 'unknown' && header?.region && header.region !== 'unknown' && header.region !== 'any') {
    matchesRegion = header.region.toLowerCase() === reqRegion.toLowerCase();
    if (!matchesRegion) {
      warnings.push(`Region ROM (${header.region}) berbeda dengan yang diminta (${reqRegion}).`);
    }
  }

  let matchesSerial = true;
  if (requirement.expectedSerial && header?.serial) {
    matchesSerial = header.serial.toUpperCase() === String(requirement.expectedSerial).toUpperCase();
    if (!matchesSerial) {
      warnings.push(`Serial disc (${header.serial}) berbeda dengan ${requirement.expectedSerial}.`);
    }
  }

  if (header && header.checksumValid === false) {
    warnings.push('Checksum header ROM tidak valid.');
  }

  const ok = matchesFormat && matchesHash !== false && matchesRegion && matchesSerial && header?.checksumValid !== false;
  return {
    ok,
    matchesFormat,
    matchesHash,
    matchesRegion,
    matchesSerial,
    header,
    hashes,
    warnings,
  };
}

module.exports = {
  ROM_EXTENSIONS,
  ARCHIVE_ROM_EXTENSIONS,
  identifyRomHeader,
  inspectArchivedRoms,
  inspectArchivedRomsAsync,
  hashRomFile,
  verifyRomAgainstRequirement,
};
