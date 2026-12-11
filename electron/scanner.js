const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { app, shell } = require('electron');
const {
  migrateGameEntry,
  parseUrlShortcut,
  cleanGameFolderName,
  inferGameNameFromPath,
  cleanRomTitle,
  isRomUpdateOrDlc,
} = require('./utils');
const { fetchBestMetadataAndCovers, cacheCoverFromFile } = require('./covers');

const EXE_BLACKLIST = [
  'setup', 'uninstall', 'unins000', 'crashreporter', 'crashpad', 'crashhandler', 'crashdump', 'crash_dump', 'crashlog', 'touchup', 'cleanup',
  'vc_redist', 'vcredist', 'redist', 'eac', 'easyanticheat', 'battleye',
  'installer', 'microsoft', 'directx', 'dxsetup', 'dxwebsetup', 'dotnet',
  'readme', 'patch', 'update', 'updater', 'config', 'configurator',
  'helper', 'support', 'repair', 'diagnostic', 'nvidia', 'amd', 'intel',
  'motionhand', 'c++', 'ueprereq', 'ue4prereq', 'unitycrashhandler', 'unityplayer',
  'runtime_il2cpp', 'il2cpp',
  'zig', 'clang', 'zaimport', 'zaprompts', 'swgen', 'hactool', 'python',
  'ryunet-bridge', 'bb-gpu-capabilities', 'configuration',
];

const SKIP_DIRS = new Set([
  'node_modules',
  '$recycle.bin',
  'system volume information',
  '__redist',
  '_commonredist',
  'redist',
  'directx',
  'vcredist',
  'dotnet',
  'paks',
  'movies',
  'videos',
  'audio',
  'sounds',
  'music',
  'textures',
  'shaders',
  'shadercache',
  'localization',
  'locales',
  'saves',
  'saved',
  'logs',
  'cache',
  '.git',
  'soundtrack',
  'artbook',
  'zig',
  'clang',
  'python',
  'setup',
  'setup-work',
  'versions',
  'extracted',
  'gamelib-src',
  'swgen',
  'lasgen',
  'zaimport',
  'zaprompts',
  'third_party',
  'tools',
  'spirv',
  'spirv-renodx',
  'romfs',
  'exefs',
]);

function isBlacklistedExe(filePath, productName = '', fileDescription = '') {
  const lowerName = path.basename(filePath).toLowerCase();
  const combinedMeta = `${productName} ${fileDescription}`.toLowerCase();
  return (
    EXE_BLACKLIST.some((kw) => lowerName.includes(kw)) ||
    EXE_BLACKLIST.some((kw) => combinedMeta.includes(kw))
  );
}

function batchGetExeMetadata(filePaths) {
  if (!Array.isArray(filePaths) || filePaths.length === 0) {
    return Promise.resolve(new Map());
  }

  return new Promise((resolve) => {
    const psScript = [
      "$raw = [Console]::In.ReadToEnd()",
      "$paths = $raw | ConvertFrom-Json",
      "if ($paths -is [string]) { $paths = @($paths) }",
      "$out = foreach ($p in $paths) {",
      "  try {",
      "    $vi = (Get-Item -LiteralPath $p).VersionInfo",
      "    [PSCustomObject]@{ path = $p; productName = [string]$vi.ProductName; fileDescription = [string]$vi.FileDescription }",
      "  } catch {",
      "    [PSCustomObject]@{ path = $p; productName = ''; fileDescription = '' }",
      "  }",
      "}",
      "$out | ConvertTo-Json -Compress",
    ].join('; ');

    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        const map = new Map();
        if (!err && stdout && stdout.trim()) {
          try {
            const parsed = JSON.parse(stdout.trim());
            const list = Array.isArray(parsed) ? parsed : [parsed];
            for (const row of list) {
              if (row && row.path) {
                map.set(row.path, {
                  productName: (row.productName || '').trim(),
                  fileDescription: (row.fileDescription || '').trim(),
                });
              }
            }
          } catch {
            // fallback to empty map
          }
        }
        resolve(map);
      }
    );

    if (child.stdin) {
      child.stdin.write(JSON.stringify(filePaths));
      child.stdin.end();
    }
  });
}

function pickDisplayName(filePath, meta = {}, scanRoot = '') {
  const inferred = inferGameNameFromPath(filePath, scanRoot);
  if (inferred && inferred.length >= 2) {
    return inferred;
  }
  const candidates = [meta.productName, meta.fileDescription];
  for (const c of candidates) {
    if (c && c.trim().length >= 2 && !/^(bootstrap|application|main|ue\d+|unreal)$/i.test(c.trim())) {
      return c.trim();
    }
  }
  const exeBase = path.basename(filePath, path.extname(filePath));
  return cleanGameFolderName(exeBase) || exeBase;
}

async function getExeIconDataUrl(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return '';
  try {
    const icon = await app.getFileIcon(filePath, { size: 'large' });
    return icon.toDataURL();
  } catch {
    return '';
  }
}

async function walkExeFilesAsync(rootDir, { maxDepth = 5, minSizeBytes = 5 * 1024 * 1024, onDir = null } = {}) {
  const found = [];
  const queue = [{ dir: rootDir, depth: 0 }];
  let visitedDirs = 0;

  while (queue.length > 0) {
    const { dir, depth } = queue.shift();
    if (depth > maxDepth) continue;
    if (onDir) onDir(dir, found.length);

    let items;
    try {
      items = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const item of items) {
      if (item.isDirectory()) {
        if (!SKIP_DIRS.has(item.name.toLowerCase())) {
          queue.push({ dir: path.join(dir, item.name), depth: depth + 1 });
        }
      } else if (item.isFile() && item.name.toLowerCase().endsWith('.exe')) {
        const fullPath = path.join(dir, item.name);
        try {
          const stat = await fs.promises.stat(fullPath);
          if (stat.size > minSizeBytes && !isBlacklistedExe(fullPath)) {
            found.push({ path: fullPath, size: stat.size });
          }
        } catch {
          // ignore unreadable file
        }
      }
    }

    visitedDirs += 1;
    if (visitedDirs % 6 === 0) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  return found;
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;

  async function next() {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

function walkExeFiles(rootDir) {
  const found = [];
  function walk(dir, depth) {
    if (depth > 5) return;
    let items;
    try {
      items = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const item of items) {
      if (item.isDirectory()) {
        if (!SKIP_DIRS.has(item.name.toLowerCase())) {
          walk(path.join(dir, item.name), depth + 1);
        }
      } else if (item.isFile() && item.name.toLowerCase().endsWith('.exe')) {
        const fullPath = path.join(dir, item.name);
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size > 5 * 1024 * 1024 && !isBlacklistedExe(fullPath)) {
            found.push({ path: fullPath, size: stat.size });
          }
        } catch {
          // ignore unreadable file
        }
      }
    }
  }
  walk(rootDir, 0);
  return found;
}

function hasSiblingDlls(dir) {
  try {
    const entries = fs.readdirSync(dir);
    return entries.some((name) => name.toLowerCase().endsWith('.dll'));
  } catch {
    return false;
  }
}

function pickBestExeCandidate(candidates, metaMap) {
  const valid = candidates.filter((c) => {
    const meta = metaMap.get(c.path) || {};
    return !isBlacklistedExe(c.path, meta.productName, meta.fileDescription);
  });
  if (valid.length === 0) return null;

  // Prefer Unreal *-Win64-Shipping.exe, then exes sitting beside real .dlls, then largest executable
  valid.sort((a, b) => {
    const aShip = /-win64-shipping\.exe$/i.test(a.path) ? 1 : 0;
    const bShip = /-win64-shipping\.exe$/i.test(b.path) ? 1 : 0;
    if (aShip !== bShip) return bShip - aShip;
    const aDll = hasSiblingDlls(path.dirname(a.path)) ? 1 : 0;
    const bDll = hasSiblingDlls(path.dirname(b.path)) ? 1 : 0;
    if (aDll !== bDll) return bDll - aDll;
    return b.size - a.size;
  });

  return valid[0];
}

async function enrichEntryWithArtwork(entry, settings) {
  const enriched = await fetchBestMetadataAndCovers(entry, settings);
  if (!enriched) return entry;

  return {
    ...entry,
    name: enriched.matchedName || entry.name,
    cover: enriched.cover || entry.cover,
    hero: enriched.hero || entry.hero,
    logo: enriched.logo || entry.logo || '',
    metadata: enriched.metadata || entry.metadata,
  };
}

async function pathExists(p) {
  try {
    await fs.promises.access(p);
    return true;
  } catch {
    return false;
  }
}

function cleanRecompDisplayName(raw = '') {
  return String(raw || '')
    .replace(/\bRecompiled\b/gi, '')
    .replace(/\s*-\s*PlayStation\s*\d+\b/gi, '')
    .replace(/\b(PlayStation\s*\d+|PS4|PS5|Switch|PC Port)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function findRootWrapperExe(dir) {
  try {
    const ents = await fs.promises.readdir(dir, { withFileTypes: true });
    for (const ent of ents) {
      if (ent.isFile() && ent.name.toLowerCase().endsWith('.exe')) {
        const fullPath = path.join(dir, ent.name);
        if (!isBlacklistedExe(fullPath)) {
          return fullPath;
        }
      }
    }
  } catch {
    // ignore
  }
  return '';
}

async function detectRecompEntry(gameRootDir) {
  if (!gameRootDir || !(await pathExists(gameRootDir))) return null;

  const fallbackName =
    cleanRecompDisplayName(cleanGameFolderName(path.basename(gameRootDir))) || path.basename(gameRootDir);
  const candidateDirs = [gameRootDir];

  try {
    const entries = await fs.promises.readdir(gameRootDir, { withFileTypes: true });
    for (const ent of entries) {
      if (ent.isDirectory() && !SKIP_DIRS.has(ent.name.toLowerCase())) {
        candidateDirs.push(path.join(gameRootDir, ent.name));
      }
    }
  } catch {
    return null;
  }

  // 1. Standard recomplauncher.json manifest
  for (const dir of candidateDirs) {
    const manifestPath = path.join(dir, 'recomplauncher.json');
    if (await pathExists(manifestPath)) {
      try {
        const raw = await fs.promises.readFile(manifestPath, 'utf-8');
        const json = JSON.parse(raw);
        const programs = Array.isArray(json?.start?.program)
          ? json.start.program
          : typeof json?.start?.program === 'string'
            ? [json.start.program]
            : [];
        for (const prog of programs) {
          const cleanProg = String(prog || '').trim();
          if (!cleanProg) continue;
          const tryNames = cleanProg.toLowerCase().endsWith('.exe') ? [cleanProg] : [cleanProg, `${cleanProg}.exe`];
          for (const fileName of tryNames) {
            const exePath = path.join(dir, fileName);
            if (await pathExists(exePath)) {
              const exeLower = path.basename(exePath).toLowerCase();
              const launchArgs = exeLower === 'mkw.exe' ? '--play' : '';
              return {
                path: exePath,
                displayName:
                  cleanRecompDisplayName(typeof json.name === 'string' ? json.name : '') || fallbackName,
                installDir: path.dirname(exePath),
                launchArgs,
                processName: path.basename(exePath),
                source: 'recomp',
              };
            }
          }
        }
      } catch {
        // ignore invalid json
      }
    }
  }

  // 2. Known Recomp runtimes: ZA Recomp (lasrecomp.exe), Savage Wind (savagewind.exe), CTR Decomp/Port (bin/sacredfire.exe)
  for (const dir of candidateDirs) {
    const lasExe = path.join(dir, 'lasrecomp.exe');
    if (await pathExists(lasExe)) {
      const hasExtracted = await pathExists(path.join(dir, 'extracted'));
      const zaName = /^pokemon$|^za(\s*recomp)?$/i.test(fallbackName) ? 'Pokémon Legends: Z-A' : fallbackName;
      return {
        path: lasExe,
        displayName: zaName,
        installDir: dir,
        launchArgs: hasExtracted ? 'extracted --play' : '',
        processName: path.basename(lasExe),
        source: 'recomp',
      };
    }

    const savageExe = path.join(dir, 'savagewind.exe');
    if (await pathExists(savageExe)) {
      const swName = /zelda|botw|savage\s*wind/i.test(fallbackName)
        ? 'The Legend of Zelda: Breath of the Wild'
        : fallbackName;
      return {
        path: savageExe,
        displayName: swName,
        installDir: dir,
        launchArgs: '',
        processName: path.basename(savageExe),
        source: 'recomp',
      };
    }

    const sacredExe = path.join(dir, 'bin', 'sacredfire.exe');
    if (await pathExists(sacredExe)) {
      const hasIni =
        (await pathExists(path.join(dir, 'launcher.ini'))) ||
        (await pathExists(path.join(dir, 'bbport.ini'))) ||
        (await pathExists(path.join(dir, 'decomp-buddy.json')));
      if (hasIni) {
        const wrapperExe = await findRootWrapperExe(dir);
        const localArt = {
          cover: path.join(dir, 'art', 'steamgrid', 'portada.png'),
          hero: path.join(dir, 'art', 'ctr-hero.png'),
          logo: path.join(dir, 'art', 'ctr-logo.png'),
        };
        if (wrapperExe) {
          return {
            path: wrapperExe,
            displayName: fallbackName,
            installDir: dir,
            launchArgs: '--launch',
            processName: 'sacredfire.exe',
            source: 'recomp',
            localArt,
          };
        }
        return {
          path: sacredExe,
          displayName: fallbackName,
          installDir: dir,
          launchArgs: '',
          processName: 'sacredfire.exe',
          source: 'recomp',
          localArt,
        };
      }
    }
  }

  return null;
}

async function scanFolderForGames(folderPath, settings = {}, onProgress = null) {
  if (!folderPath) return [];
  try {
    await fs.promises.access(folderPath);
  } catch {
    return [];
  }

  let entries;
  try {
    entries = await fs.promises.readdir(folderPath, { withFileTypes: true });
  } catch {
    return [];
  }

  // Phase 1: Discover recomp & standard executables asynchronously while yielding to the event loop
  const recompPicked = [];
  const subfolderGroups = [];
  const rootExeCandidates = [];
  const allPaths = [];
  const totalEntries = entries.length;

  for (let idx = 0; idx < entries.length; idx += 1) {
    const item = entries[idx];
    const fullPath = path.join(folderPath, item.name);

    if (onProgress) {
      onProgress({
        stage: 'scan',
        phase: 'discovering',
        current: idx + 1,
        total: totalEntries,
        label: item.name,
        detail: 'Memindai folder game...',
        foundCount: allPaths.length + recompPicked.length,
      });
    }

    if (item.isDirectory()) {
      if (!SKIP_DIRS.has(item.name.toLowerCase())) {
        const recomp = await detectRecompEntry(fullPath);
        if (recomp) {
          recompPicked.push(recomp);
        } else {
          let exes = await walkExeFilesAsync(fullPath);
          if (exes.length === 0) {
            exes = await walkExeFilesAsync(fullPath, { minSizeBytes: 1 * 1024 * 1024 });
          }
          if (exes.length > 0) {
            subfolderGroups.push({ dirName: item.name, exes });
            for (const x of exes) allPaths.push(x.path);
          }
        }
      }
    } else if (item.isFile() && item.name.toLowerCase().endsWith('.exe')) {
      try {
        const stat = await fs.promises.stat(fullPath);
        if (stat.size > 5 * 1024 * 1024 && !isBlacklistedExe(fullPath)) {
          rootExeCandidates.push({ path: fullPath, size: stat.size });
          allPaths.push(fullPath);
        }
      } catch {
        // ignore
      }
    }

    await new Promise((resolve) => setImmediate(resolve));
  }

  if (allPaths.length === 0 && recompPicked.length === 0) return [];

  // Phase 2: Batch read PE version metadata
  if (allPaths.length > 0 && onProgress) {
    onProgress({
      stage: 'scan',
      phase: 'analyzing',
      current: 0,
      total: allPaths.length,
      label: `${allPaths.length} file executable ditemukan`,
      detail: 'Menganalisis informasi versi executable...',
      foundCount: allPaths.length + recompPicked.length,
    });
  }

  const metaMap = allPaths.length > 0 ? await batchGetExeMetadata(allPaths) : new Map();
  const picked = [...recompPicked];

  for (const grp of subfolderGroups) {
    const best = pickBestExeCandidate(grp.exes, metaMap);
    if (best) {
      picked.push({
        path: best.path,
        displayName: cleanGameFolderName(grp.dirName) || pickDisplayName(best.path, metaMap.get(best.path), folderPath),
      });
    }
  }

  for (const rootExe of rootExeCandidates) {
    const meta = metaMap.get(rootExe.path) || {};
    if (!isBlacklistedExe(rootExe.path, meta.productName, meta.fileDescription)) {
      picked.push({
        path: rootExe.path,
        displayName: pickDisplayName(rootExe.path, meta, folderPath),
      });
    }
  }

  if (picked.length === 0) return [];

  // Phase 3: Extract icons & enrich metadata concurrently
  if (onProgress) {
    onProgress({
      stage: 'scan',
      phase: 'enriching',
      current: 0,
      total: picked.length,
      label: picked[0].displayName,
      detail: 'Mengambil cover, logo & metadata...',
      foundCount: picked.length,
    });
  }

  let completed = 0;
  const results = await runWithConcurrency(picked, 3, async (item) => {
    const {
      path: exePath,
      displayName,
      installDir: customInstallDir,
      launchArgs: customArgs,
      processName: customProcessName,
      source: customSource,
      localArt,
    } = item;
    const icon = await getExeIconDataUrl(exePath);
    let entry = migrateGameEntry({
      name: displayName,
      path: exePath,
      launchType: 'exe',
      launchArgs: customArgs || '',
      installDir: customInstallDir || path.dirname(exePath),
      processName: customProcessName || path.basename(exePath),
      source: customSource || 'scan',
      tags: customSource === 'recomp' ? ['Recomp'] : [],
      icon,
    });
    entry = await enrichEntryWithArtwork(entry, settings);
    if (localArt) {
      if (!entry.cover && localArt.cover && (await pathExists(localArt.cover))) {
        entry.cover = cacheCoverFromFile(localArt.cover, 'recomp-cover') || '';
      }
      if (!entry.hero && localArt.hero && (await pathExists(localArt.hero))) {
        entry.hero = cacheCoverFromFile(localArt.hero, 'recomp-hero') || '';
      }
      if (!entry.logo && localArt.logo && (await pathExists(localArt.logo))) {
        entry.logo = cacheCoverFromFile(localArt.logo, 'recomp-logo') || '';
      }
    }
    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'scan',
        phase: 'enriching',
        current: completed,
        total: picked.length,
        label: entry.name || displayName,
        detail: 'Mengambil cover, logo & metadata...',
        foundCount: picked.length,
      });
    }
    return entry;
  });

  return results;
}

async function scanEmulatorRoms(profile, settings = {}, onProgress = null) {
  const exePath = String(profile?.executablePath || '').trim();
  const romsFolder = String(profile?.romsFolder || '').trim();
  const emuName = String(profile?.name || 'Emulator').trim();
  const argsTemplate = String(profile?.argsTemplate || '"{rom}"');

  if (!exePath || !(await pathExists(exePath))) {
    return { games: [], error: 'File executable (.exe) emulator tidak ditemukan.' };
  }
  if (!romsFolder || !(await pathExists(romsFolder))) {
    return { games: [], error: 'Folder ROM tidak ditemukan.' };
  }

  const rawExts = Array.isArray(profile.extensions)
    ? profile.extensions
    : String(profile.extensions || '.iso,.chd,.nsp,.xci,.rvz').split(',');
  const allowedExts = new Set(
    rawExts
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .map((s) => (s.startsWith('.') ? s : `.${s}`))
  );

  if (allowedExts.size === 0) {
    return { games: [], error: 'Ekstensi file ROM tidak boleh kosong.' };
  }

  if (onProgress) {
    onProgress({
      stage: 'emulator',
      phase: 'discovering',
      current: 0,
      total: 0,
      label: emuName,
      detail: `Memindai ROM di ${romsFolder}...`,
      foundCount: 0,
    });
  }

  const romFiles = [];
  const queue = [{ dir: romsFolder, depth: 0 }];
  let visitedDirs = 0;

  while (queue.length > 0) {
    const { dir, depth } = queue.shift();
    if (depth > 3) continue;

    let items;
    try {
      items = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const item of items) {
      const fullPath = path.join(dir, item.name);
      if (item.isDirectory()) {
        if (!SKIP_DIRS.has(item.name.toLowerCase())) {
          queue.push({ dir: fullPath, depth: depth + 1 });
        }
      } else if (item.isFile()) {
        const ext = path.extname(item.name).toLowerCase();
        if (allowedExts.has(ext) && !isRomUpdateOrDlc(item.name)) {
          romFiles.push({ fullPath, fileName: item.name });
        }
      }
    }

    visitedDirs += 1;
    if (visitedDirs % 6 === 0) {
      if (onProgress) {
        onProgress({
          stage: 'emulator',
          phase: 'discovering',
          current: 0,
          total: 0,
          label: `${emuName} (${romFiles.length} ROM ditemukan)`,
          detail: `Memindai ROM di ${romsFolder}...`,
          foundCount: romFiles.length,
        });
      }
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  if (romFiles.length === 0) {
    return { games: [], error: `Tidak ada file ROM yang cocok ditemukan di ${romsFolder}.` };
  }

  if (onProgress) {
    onProgress({
      stage: 'emulator',
      phase: 'enriching',
      current: 0,
      total: romFiles.length,
      label: cleanRomTitle(romFiles[0].fileName),
      detail: `Mengambil cover & metadata ROM (${emuName})...`,
      foundCount: romFiles.length,
    });
  }

  const emuIcon = await getExeIconDataUrl(exePath);
  const emuDir = path.dirname(exePath);
  const emuProcess = path.basename(exePath);

  let completed = 0;
  const imported = await runWithConcurrency(romFiles, 3, async ({ fullPath, fileName }) => {
    const title = cleanRomTitle(fileName);
    const launchArgs = argsTemplate.replace(/\{rom\}/gi, fullPath);

    let entry = migrateGameEntry({
      name: title,
      path: exePath,
      launchType: 'exe',
      launchArgs,
      installDir: emuDir,
      processName: emuProcess,
      romPath: fullPath,
      source: 'emulator',
      tags: [emuName],
      icon: emuIcon,
    });
    entry = await enrichEntryWithArtwork(entry, settings);

    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'emulator',
        phase: 'enriching',
        current: completed,
        total: romFiles.length,
        label: entry.name || title,
        detail: `Mengambil cover & metadata ROM (${emuName})...`,
        foundCount: romFiles.length,
      });
    }
    return entry;
  });

  return { games: imported };
}

async function resolveSingleFile(filePath, settings = {}) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const ext = path.extname(filePath).toLowerCase();

  if (ext === '.lnk') {
    const shortcut = shell.readShortcutLink(filePath);
    const target = shortcut.target || '';
    const linkName = cleanGameFolderName(path.basename(filePath, '.lnk')) || path.basename(filePath, '.lnk');
    const isExeTarget = target.toLowerCase().endsWith('.exe') && fs.existsSync(target);
    const icon = isExeTarget ? await getExeIconDataUrl(target) : await getExeIconDataUrl(filePath);
    let entry = migrateGameEntry({
      name: linkName,
      path: target || filePath,
      launchType: 'exe',
      launchArgs: shortcut.args || '',
      installDir: shortcut.cwd || (target ? path.dirname(target) : path.dirname(filePath)),
      processName: isExeTarget ? path.basename(target) : '',
      source: 'manual',
      icon,
    });
    return enrichEntryWithArtwork(entry, settings);
  }

  if (ext === '.url') {
    const content = fs.readFileSync(filePath, 'utf-8');
    const parsed = parseUrlShortcut(content);
    if (!parsed || !parsed.url) return null;
    const linkName = path.basename(filePath, '.url');
    const icon = parsed.iconFile && fs.existsSync(parsed.iconFile) ? await getExeIconDataUrl(parsed.iconFile) : '';
    let entry = migrateGameEntry({
      name: linkName,
      path: filePath,
      launchType: 'uri',
      launchUri: parsed.url,
      installDir: path.dirname(filePath),
      processName: '',
      source: parsed.url.startsWith('steam://') ? 'steam' : parsed.url.startsWith('com.epicgames.launcher://') ? 'epic' : 'manual',
      icon,
    });
    return enrichEntryWithArtwork(entry, settings);
  }

  // Default .exe
  const metaMap = await batchGetExeMetadata([filePath]);
  const meta = metaMap.get(filePath) || {};
  const displayName = pickDisplayName(filePath, meta);
  const icon = await getExeIconDataUrl(filePath);
  let entry = migrateGameEntry({
    name: displayName,
    path: filePath,
    launchType: 'exe',
    installDir: path.dirname(filePath),
    processName: path.basename(filePath),
    source: 'manual',
    icon,
  });
  return enrichEntryWithArtwork(entry, settings);
}

module.exports = {
  isBlacklistedExe,
  pickDisplayName,
  getExeIconDataUrl,
  walkExeFiles,
  walkExeFilesAsync,
  detectRecompEntry,
  scanFolderForGames,
  scanEmulatorRoms,
  resolveSingleFile,
};
