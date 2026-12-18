const fs = require('node:fs');
const fsPromises = fs.promises;
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

const execFileAsync = promisify(execFile);

const WINDOWS_RUNTIMES = {
  vcredist: {
    id: 'vcredist',
    label: 'Microsoft Visual C++ 2015-2022 Runtime (x64)',
    url: 'https://aka.ms/vc14/vc_redist.x64.exe',
    fileName: 'vc_redist.x64.exe',
    args: ['/install', '/passive', '/norestart'],
  },
  directx: {
    id: 'directx',
    label: 'DirectX End-User Runtime (June 2010)',
    url: 'https://download.microsoft.com/download/1/7/1/1718ccc4-6315-4d8e-9543-8e28a4e18c4c/dxwebsetup.exe',
    fileName: 'dxwebsetup.exe',
    args: ['/Q'],
  },
  dotnet8: {
    id: 'dotnet8',
    label: '.NET 8 Desktop Runtime (x64)',
    url: 'https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe',
    fileName: 'windowsdesktop-runtime-8-win-x64.exe',
    args: ['/install', '/passive', '/norestart'],
  },
  dotnet9: {
    id: 'dotnet9',
    label: '.NET 9 Desktop Runtime (x64)',
    url: 'https://aka.ms/dotnet/9.0/windowsdesktop-runtime-win-x64.exe',
    fileName: 'windowsdesktop-runtime-9-win-x64.exe',
    args: ['/install', '/passive', '/norestart'],
  },
  dotnet10: {
    id: 'dotnet10',
    label: '.NET 10 Desktop Runtime (x64)',
    url: 'https://aka.ms/dotnet/10.0/windowsdesktop-runtime-win-x64.exe',
    fileName: 'windowsdesktop-runtime-10-win-x64.exe',
    args: ['/install', '/passive', '/norestart'],
  },
};

const SKIP_DIRS = new Set([
  'versions',
  'saves backup',
  'mods',
  'decomp buddy mods',
  '.unrendered-mods-disabled',
  'paks',
  'content',
  'movies',
  'videos',
  'audio',
  'sounds',
  'textures',
  'shaders',
  'shadercache',
  'shader_cache',
  'romfs',
  'exefs',
  'assets',
  'data',
  'locales',
  'localization',
  'node_modules',
  '.git',
  'crash',
  'crashes',
  'logs',
  'temp',
  'cache',
  'build',
]);

const VC_DLL_RE = /\b(?:msvcp1[4-9]\d?|vcruntime14\d?(?:_1)?|concrt14\d?|vcomp14\d?)\.dll\b/gi;
const DX_DLL_RE = /\b(?:d3dx9_\d\d|d3dx10_\d\d|d3dx11_\d\d|d3dcompiler_4[0-3]|xinput1_[123]|xaudio2_[0-7]|x3daudio1_\d|xapofx1_\d)\.dll\b/gi;

const MAX_SCAN_ENTRIES = 400;
const MAX_NON_PE_BYTES_PER_FILE = 256 * 1024;
const MAX_NON_PE_TOTAL_BYTES = 4 * 1024 * 1024;
const CACHE_TTL_MS = 5 * 60 * 1000;

const runtimeScanCache = new Map();
let installedRuntimesCache = null;

function parsePeMetadata(headerBuf, fileSize) {
  if (!headerBuf || headerBuf.length < 0x40) return null;
  if (headerBuf[0] !== 0x4d || headerBuf[1] !== 0x5a) return null; // 'MZ'

  const eLfanew = headerBuf.readUInt32LE(0x3c);
  if (eLfanew < 0x40 || eLfanew + 24 > fileSize || eLfanew + 24 > headerBuf.length) {
    return { isPe: false };
  }
  if (
    headerBuf[eLfanew] !== 0x50 ||
    headerBuf[eLfanew + 1] !== 0x45 ||
    headerBuf[eLfanew + 2] !== 0x00 ||
    headerBuf[eLfanew + 3] !== 0x00
  ) {
    return { isPe: false }; // 'PE\0\0'
  }

  const coffOffset = eLfanew + 4;
  const numberOfSections = Math.min(96, headerBuf.readUInt16LE(coffOffset + 2));
  const sizeOfOptionalHeader = headerBuf.readUInt16LE(coffOffset + 16);
  const optOffset = coffOffset + 20;
  if (optOffset + 2 > headerBuf.length) return { isPe: false };

  const magic = headerBuf.readUInt16LE(optOffset);
  let importDirEntryOffset = -1;
  if (magic === 0x10b && sizeOfOptionalHeader >= 112) {
    importDirEntryOffset = optOffset + 104;
  } else if (magic === 0x20b && sizeOfOptionalHeader >= 128) {
    importDirEntryOffset = optOffset + 120;
  } else if (magic === 0x10b || magic === 0x20b) {
    return { isPe: true, importRva: 0, importSize: 0, sections: [] };
  } else {
    return { isPe: false };
  }

  const secTableOffset = optOffset + sizeOfOptionalHeader;
  const secTableEnd = secTableOffset + numberOfSections * 40;
  if (secTableEnd > headerBuf.length) {
    return { needHeaderBytes: Math.min(65536, secTableEnd) };
  }

  const importRva = headerBuf.readUInt32LE(importDirEntryOffset);
  const importSize = headerBuf.readUInt32LE(importDirEntryOffset + 4);
  if (!importRva) {
    return { isPe: true, importRva: 0, importSize: 0, sections: [] };
  }

  const sections = [];
  for (let i = 0; i < numberOfSections; i += 1) {
    const off = secTableOffset + i * 40;
    const virtualSize = headerBuf.readUInt32LE(off + 8);
    const virtualAddress = headerBuf.readUInt32LE(off + 12);
    const sizeOfRawData = headerBuf.readUInt32LE(off + 16);
    const pointerToRawData = headerBuf.readUInt32LE(off + 20);
    const span = Math.max(virtualSize, sizeOfRawData);
    if (span > 0 && pointerToRawData > 0) {
      sections.push({
        va: virtualAddress,
        size: span,
        raw: pointerToRawData,
        rawSize: sizeOfRawData,
      });
    }
  }

  return { isPe: true, importRva, importSize, sections };
}

function rvaToFileOffset(rva, sections, fileSize) {
  if (!rva || rva >= fileSize) return -1;
  for (const s of sections) {
    if (rva >= s.va && rva < s.va + s.size) {
      const rel = rva - s.va;
      if (s.rawSize > 0 && rel >= s.rawSize) return -1;
      const off = s.raw + rel;
      return off < fileSize ? off : -1;
    }
  }
  return rva < fileSize ? rva : -1;
}

function readNullTermAscii(buf, offset, maxLen = 256) {
  if (!buf || offset < 0 || offset >= buf.length) return '';
  let end = offset;
  const limit = Math.min(buf.length, offset + maxLen);
  while (end < limit && buf[end] !== 0) {
    if (buf[end] < 0x20 || buf[end] > 0x7e) return '';
    end += 1;
  }
  return end > offset ? buf.subarray(offset, end).toString('ascii') : '';
}

function parsePeImportedDllsFromChunks(meta, fileSize, readChunkSyncOrAsync) {
  // Helper only used via explicit sync/async wrappers below
  return { meta, fileSize, readChunkSyncOrAsync };
}
void parsePeImportedDllsFromChunks;

function extractPeImportedDllsSync(filePath, fileSize) {
  if (fileSize < 0x40) return { isPe: false, dlls: [] };
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const readRange = (offset, length) => {
      const toRead = Math.max(0, Math.min(length, fileSize - offset));
      if (toRead <= 0) return Buffer.alloc(0);
      const buf = Buffer.allocUnsafe(toRead);
      const n = fs.readSync(fd, buf, 0, toRead, offset);
      return n === toRead ? buf : buf.subarray(0, n);
    };

    let headerBuf = readRange(0, 4096);
    let meta = parsePeMetadata(headerBuf, fileSize);
    if (meta?.needHeaderBytes) {
      headerBuf = readRange(0, meta.needHeaderBytes);
      meta = parsePeMetadata(headerBuf, fileSize);
    }
    if (!meta || !meta.isPe) return { isPe: false, dlls: [] };
    if (!meta.importRva) return { isPe: true, dlls: [] };

    const impOffset = rvaToFileOffset(meta.importRva, meta.sections, fileSize);
    if (impOffset < 0) return { isPe: true, dlls: [] };

    const impReadLen = Math.max(20, Math.min(65536, meta.importSize || 4096));
    const windowStart = impOffset;
    const impBuf = readRange(windowStart, Math.max(impReadLen, 16384));
    const dlls = [];
    const maxDescriptors = Math.min(256, Math.floor(impBuf.length / 20));

    for (let idx = 0; idx < maxDescriptors; idx += 1) {
      const base = idx * 20;
      const oft = impBuf.readUInt32LE(base);
      const ts = impBuf.readUInt32LE(base + 4);
      const fc = impBuf.readUInt32LE(base + 8);
      const nameRva = impBuf.readUInt32LE(base + 12);
      const ft = impBuf.readUInt32LE(base + 16);
      if (oft === 0 && ts === 0 && fc === 0 && nameRva === 0 && ft === 0) break;
      if (!nameRva) continue;

      const nameOff = rvaToFileOffset(nameRva, meta.sections, fileSize);
      if (nameOff < 0) continue;

      let dllName = '';
      if (nameOff >= windowStart && nameOff < windowStart + impBuf.length) {
        dllName = readNullTermAscii(impBuf, nameOff - windowStart);
      }
      if (!dllName) {
        const nameChunk = readRange(nameOff, 256);
        dllName = readNullTermAscii(nameChunk, 0);
      }
      if (dllName) dlls.push(dllName);
    }

    return { isPe: true, dlls };
  } catch {
    return { isPe: false, dlls: [] };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
  }
}

async function extractPeImportedDllsAsync(filePath, fileSize) {
  if (fileSize < 0x40) return { isPe: false, dlls: [] };
  let fh;
  try {
    fh = await fsPromises.open(filePath, 'r');
    const readRange = async (offset, length) => {
      const toRead = Math.max(0, Math.min(length, fileSize - offset));
      if (toRead <= 0) return Buffer.alloc(0);
      const buf = Buffer.allocUnsafe(toRead);
      const res = await fh.read(buf, 0, toRead, offset);
      return res.bytesRead === toRead ? buf : buf.subarray(0, res.bytesRead);
    };

    let headerBuf = await readRange(0, 4096);
    let meta = parsePeMetadata(headerBuf, fileSize);
    if (meta?.needHeaderBytes) {
      headerBuf = await readRange(0, meta.needHeaderBytes);
      meta = parsePeMetadata(headerBuf, fileSize);
    }
    if (!meta || !meta.isPe) return { isPe: false, dlls: [] };
    if (!meta.importRva) return { isPe: true, dlls: [] };

    const impOffset = rvaToFileOffset(meta.importRva, meta.sections, fileSize);
    if (impOffset < 0) return { isPe: true, dlls: [] };

    const impReadLen = Math.max(20, Math.min(65536, meta.importSize || 4096));
    const windowStart = impOffset;
    const impBuf = await readRange(windowStart, Math.max(impReadLen, 16384));
    const dlls = [];
    const maxDescriptors = Math.min(256, Math.floor(impBuf.length / 20));

    for (let idx = 0; idx < maxDescriptors; idx += 1) {
      const base = idx * 20;
      const oft = impBuf.readUInt32LE(base);
      const ts = impBuf.readUInt32LE(base + 4);
      const fc = impBuf.readUInt32LE(base + 8);
      const nameRva = impBuf.readUInt32LE(base + 12);
      const ft = impBuf.readUInt32LE(base + 16);
      if (oft === 0 && ts === 0 && fc === 0 && nameRva === 0 && ft === 0) break;
      if (!nameRva) continue;

      const nameOff = rvaToFileOffset(nameRva, meta.sections, fileSize);
      if (nameOff < 0) continue;

      let dllName = '';
      if (nameOff >= windowStart && nameOff < windowStart + impBuf.length) {
        dllName = readNullTermAscii(impBuf, nameOff - windowStart);
      }
      if (!dllName) {
        const nameChunk = await readRange(nameOff, 256);
        dllName = readNullTermAscii(nameChunk, 0);
      }
      if (dllName) dlls.push(dllName);
    }

    return { isPe: true, dlls };
  } catch {
    return { isPe: false, dlls: [] };
  } finally {
    if (fh) {
      try {
        await fh.close();
      } catch {}
    }
  }
}

function classifyImportedDlls(dllNames, localDlls, required) {
  for (const rawDll of dllNames) {
    const low = String(rawDll || '').trim().toLowerCase();
    if (!low) continue;
    if (localDlls.has(low)) continue;
    if (!required.has('vcredist') && VC_DLL_RE.test(low)) {
      required.add('vcredist');
    }
    VC_DLL_RE.lastIndex = 0;
    if (!required.has('directx') && DX_DLL_RE.test(low)) {
      required.add('directx');
    }
    DX_DLL_RE.lastIndex = 0;
    if (required.has('vcredist') && required.has('directx')) break;
  }
}

function parseDotnetRuntimeConfig(rawText, required) {
  try {
    const cfg = JSON.parse(rawText);
    const fw = cfg?.runtimeOptions?.framework;
    const fws = Array.isArray(cfg?.runtimeOptions?.frameworks) ? cfg.runtimeOptions.frameworks : fw ? [fw] : [];
    for (const f of fws) {
      if (!/(?:windowsdesktop|netcore)\.app/i.test(f?.name || '')) continue;
      const ver = String(f?.version || '');
      if (ver.startsWith('8.')) required.add('dotnet8');
      else if (ver.startsWith('9.')) required.add('dotnet9');
      else if (ver.startsWith('10.')) required.add('dotnet10');
    }
  } catch {}
}

function matchDllRegexesInText(text, localDlls, required) {
  if (!required.has('vcredist')) {
    for (const m of text.matchAll(VC_DLL_RE)) {
      if (!localDlls.has(m[0].toLowerCase())) {
        required.add('vcredist');
        break;
      }
    }
  }
  if (!required.has('directx')) {
    for (const m of text.matchAll(DX_DLL_RE)) {
      if (!localDlls.has(m[0].toLowerCase())) {
        required.add('directx');
        break;
      }
    }
  }
}

function detectRequiredRuntimes(installDir, { maxBytes = MAX_NON_PE_TOTAL_BYTES, forceRefresh = false } = {}) {
  if (!installDir || !fs.existsSync(installDir)) return [];

  const normKey = path.resolve(installDir).toLowerCase();
  let dirMtimeMs = 0;
  try {
    dirMtimeMs = fs.statSync(installDir).mtimeMs || 0;
  } catch {}
  const now = Date.now();
  const cached = !forceRefresh ? runtimeScanCache.get(normKey) : null;
  if (cached && cached.mtimeMs === dirMtimeMs && now < cached.expiresAt) {
    return [...cached.required];
  }

  const runtimeCfgFiles = [];
  const exeFiles = [];
  const dllFiles = [];
  const localDlls = new Set();
  let visited = 0;

  const walk = (dir, depth) => {
    if (depth > 3 || visited >= MAX_SCAN_ENTRIES) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      if (visited >= MAX_SCAN_ENTRIES) break;
      visited += 1;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name.toLowerCase())) walk(full, depth + 1);
      } else if (ent.isFile()) {
        const lower = ent.name.toLowerCase();
        if (lower.endsWith('.runtimeconfig.json')) runtimeCfgFiles.push(full);
        else if (lower.endsWith('.exe')) exeFiles.push(full);
        else if (lower.endsWith('.dll')) {
          localDlls.add(lower);
          dllFiles.push(full);
        }
      }
    }
  };
  walk(installDir, 0);

  const required = new Set();
  for (const file of runtimeCfgFiles) {
    try {
      parseDotnetRuntimeConfig(fs.readFileSync(file, 'utf8'), required);
    } catch {}
  }

  let nonPeScannedBytes = 0;
  const binaryFiles = [...exeFiles, ...dllFiles];
  for (const file of binaryFiles) {
    if (required.has('vcredist') && required.has('directx')) break;
    try {
      const st = fs.statSync(file);
      if (st.size <= 0) continue;
      const peRes = extractPeImportedDllsSync(file, st.size);
      if (peRes.isPe) {
        classifyImportedDlls(peRes.dlls, localDlls, required);
        continue;
      }
      if (st.size > MAX_NON_PE_BYTES_PER_FILE || nonPeScannedBytes + st.size > maxBytes) continue;
      nonPeScannedBytes += st.size;
      const text = fs.readFileSync(file).toString('latin1');
      matchDllRegexesInText(text, localDlls, required);
    } catch {}
  }

  const out = Array.from(required);
  runtimeScanCache.set(normKey, { mtimeMs: dirMtimeMs, expiresAt: now + CACHE_TTL_MS, required: out });
  return out;
}

async function detectRequiredRuntimesAsync(installDir, { maxBytes = MAX_NON_PE_TOTAL_BYTES, forceRefresh = false } = {}) {
  if (!installDir) return [];
  let dirStat;
  try {
    dirStat = await fsPromises.stat(installDir);
  } catch {
    return [];
  }

  const normKey = path.resolve(installDir).toLowerCase();
  const dirMtimeMs = dirStat.mtimeMs || 0;
  const now = Date.now();
  const cached = !forceRefresh ? runtimeScanCache.get(normKey) : null;
  if (cached && cached.mtimeMs === dirMtimeMs && now < cached.expiresAt) {
    return [...cached.required];
  }

  const runtimeCfgFiles = [];
  const exeFiles = [];
  const dllFiles = [];
  const localDlls = new Set();
  let visited = 0;

  const walk = async (dir, depth) => {
    if (depth > 3 || visited >= MAX_SCAN_ENTRIES) return;
    let ents;
    try {
      ents = await fsPromises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      if (visited >= MAX_SCAN_ENTRIES) break;
      visited += 1;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP_DIRS.has(ent.name.toLowerCase())) await walk(full, depth + 1);
      } else if (ent.isFile()) {
        const lower = ent.name.toLowerCase();
        if (lower.endsWith('.runtimeconfig.json')) runtimeCfgFiles.push(full);
        else if (lower.endsWith('.exe')) exeFiles.push(full);
        else if (lower.endsWith('.dll')) {
          localDlls.add(lower);
          dllFiles.push(full);
        }
      }
    }
  };
  await walk(installDir, 0);

  const required = new Set();
  for (const file of runtimeCfgFiles) {
    try {
      parseDotnetRuntimeConfig(await fsPromises.readFile(file, 'utf8'), required);
    } catch {}
  }

  let nonPeScannedBytes = 0;
  const binaryFiles = [...exeFiles, ...dllFiles];
  for (const file of binaryFiles) {
    if (required.has('vcredist') && required.has('directx')) break;
    try {
      const st = await fsPromises.stat(file);
      if (st.size <= 0) continue;
      const peRes = await extractPeImportedDllsAsync(file, st.size);
      if (peRes.isPe) {
        classifyImportedDlls(peRes.dlls, localDlls, required);
        continue;
      }
      if (st.size > MAX_NON_PE_BYTES_PER_FILE || nonPeScannedBytes + st.size > maxBytes) continue;
      nonPeScannedBytes += st.size;
      const text = (await fsPromises.readFile(file)).toString('latin1');
      matchDllRegexesInText(text, localDlls, required);
    } catch {}
  }

  const out = Array.from(required);
  runtimeScanCache.set(normKey, { mtimeMs: dirMtimeMs, expiresAt: Date.now() + CACHE_TTL_MS, required: out });
  return out;
}

async function getInstalledRuntimes({ platform = process.platform, env = process.env, forceRefresh = false } = {}) {
  if (platform !== 'win32') return Object.keys(WINDOWS_RUNTIMES);
  const useCache = !forceRefresh && platform === process.platform && env === process.env;
  if (useCache && installedRuntimesCache && Date.now() < installedRuntimesCache.expiresAt) {
    return [...installedRuntimesCache.value];
  }

  const installed = new Set();

  // Check Visual C++ 2015-2022 x64 registry
  try {
    const { stdout } = await execFileAsync(
      'reg.exe',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\VisualStudio\\14.0\\VC\\Runtimes\\x64', '/v', 'Installed'],
      { timeout: 5000, windowsHide: true }
    );
    if (/0x1\b/i.test(stdout)) installed.add('vcredist');
  } catch {
    const sys32 = path.join(env.WINDIR || 'C:\\Windows', 'System32');
    if (fs.existsSync(path.join(sys32, 'vcruntime140.dll')) && fs.existsSync(path.join(sys32, 'msvcp140.dll'))) {
      installed.add('vcredist');
    }
  }

  // Check DirectX June 2010 legacy DLLs
  const sys32 = path.join(env.WINDIR || 'C:\\Windows', 'System32');
  if (fs.existsSync(path.join(sys32, 'd3dx9_43.dll')) && fs.existsSync(path.join(sys32, 'xinput1_3.dll'))) {
    installed.add('directx');
  }

  // Check .NET 8/9/10 Desktop & Core Runtimes
  for (const sub of ['Microsoft.WindowsDesktop.App', 'Microsoft.NETCore.App']) {
    const dotnetDir = path.join(env['ProgramFiles'] || 'C:\\Program Files', 'dotnet', 'shared', sub);
    try {
      const dirs = await fsPromises.readdir(dotnetDir);
      if (dirs.some((d) => d.startsWith('8.'))) installed.add('dotnet8');
      if (dirs.some((d) => d.startsWith('9.'))) installed.add('dotnet9');
      if (dirs.some((d) => d.startsWith('10.'))) installed.add('dotnet10');
    } catch {}
  }

  const out = Array.from(installed);
  if (useCache) {
    installedRuntimesCache = { expiresAt: Date.now() + CACHE_TTL_MS, value: out };
  }
  return out;
}

function checkGameRuntimes(installDir, { installedOverride = null } = {}) {
  const required = detectRequiredRuntimes(installDir);
  if (Array.isArray(installedOverride)) {
    const set = new Set(installedOverride);
    return {
      required,
      installed: required.filter((r) => set.has(r)),
      missing: required.filter((r) => !set.has(r)),
    };
  }
  return { required, installed: [], missing: required };
}

async function checkGameRuntimesLive(installDir, extraRequired = [], { forceRefresh = false } = {}) {
  const [detected, installed] = await Promise.all([
    detectRequiredRuntimesAsync(installDir, { forceRefresh }),
    getInstalledRuntimes({ forceRefresh }),
  ]);
  const extra = (Array.isArray(extraRequired) ? extraRequired : []).filter((id) => Boolean(WINDOWS_RUNTIMES[id]));
  const required = Array.from(new Set([...detected, ...extra]));
  const set = new Set(installed);
  return {
    required: required.map((id) => ({ id, label: WINDOWS_RUNTIMES[id]?.label || id })),
    installed: required.filter((id) => set.has(id)),
    missing: required.filter((id) => !set.has(id)).map((id) => ({ id, label: WINDOWS_RUNTIMES[id]?.label || id })),
  };
}

async function installWindowsRuntimes(runtimeIds = [], { fetchImpl = fetch, execFileImpl = execFileAsync } = {}) {
  const results = [];
  for (const id of Array.isArray(runtimeIds) ? runtimeIds : []) {
    const spec = WINDOWS_RUNTIMES[id];
    if (!spec) continue;
    const tmpFile = path.join(os.tmpdir(), `unrendered-${Date.now()}-${spec.fileName}`);
    try {
      const res = await fetchImpl(spec.url, { redirect: 'follow' });
      if (!res.ok) throw new Error(`Gagal mengunduh ${spec.label} (HTTP ${res.status})`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(tmpFile, buf);
      await execFileImpl(tmpFile, spec.args, { timeout: 5 * 60 * 1000, windowsHide: true });
      results.push({ id, ok: true });
    } catch (err) {
      results.push({ id, ok: false, error: err?.message || 'Instalasi gagal' });
    } finally {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {}
    }
  }
  installedRuntimesCache = null;
  return results;
}

module.exports = {
  WINDOWS_RUNTIMES,
  detectRequiredRuntimes,
  detectRequiredRuntimesAsync,
  getInstalledRuntimes,
  checkGameRuntimes,
  checkGameRuntimesLive,
  installWindowsRuntimes,
};
