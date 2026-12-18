const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const {
  migrateGameEntry,
  parseVdfLibraryFolders,
  parseSteamAcfManifest,
  parseEpicManifest,
  cleanGameFolderName,
  parseRiotProductSettingsYaml,
} = require('./utils');
const {
  cacheCoverFromUrl,
  fetchSteamAppDetails,
  fetchBestMetadataAndCovers,
} = require('./covers');
const { walkExeFilesAsync, isBlacklistedExe, getExeIconDataUrl } = require('./scanner');

const EPIC_MANIFESTS_DIR = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';

function detectSteamPath(customPath = '') {
  if (customPath && fs.existsSync(path.join(customPath, 'steamapps', 'libraryfolders.vdf'))) {
    return customPath;
  }

  const defaultPath = 'C:\\Program Files (x86)\\Steam';
  if (fs.existsSync(path.join(defaultPath, 'steamapps', 'libraryfolders.vdf'))) {
    return defaultPath;
  }

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        "(Get-ItemProperty -Path 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue).SteamPath",
      ],
      { timeout: 5000, windowsHide: true },
      (err, stdout) => {
        if (!err && stdout && stdout.trim()) {
          const candidate = path.win32.normalize(stdout.trim());
          if (fs.existsSync(path.join(candidate, 'steamapps', 'libraryfolders.vdf'))) {
            return resolve(candidate);
          }
        }
        resolve('');
      }
    );
  });
}

async function findPrimaryExe(installDir) {
  if (!installDir) return '';
  try {
    await fs.promises.access(installDir);
  } catch {
    return '';
  }
  const candidates = (await walkExeFilesAsync(installDir)).filter((c) => !isBlacklistedExe(c.path));
  if (candidates.length === 0) return '';
  candidates.sort((a, b) => b.size - a.size);
  return candidates[0].path;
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

async function importSteamGames(settings = {}, onProgress = null) {
  if (onProgress) {
    onProgress({
      stage: 'steam',
      phase: 'discovering',
      current: 0,
      total: 0,
      label: 'Mendeteksi instalasi Steam...',
      detail: 'Membaca libraryfolders.vdf & manifest Steam',
    });
  }

  const steamRoot = await detectSteamPath(settings.steamPath);
  if (!steamRoot) {
    return { games: [], error: 'Instalasi Steam tidak ditemukan. Anda dapat mengatur folder Steam di Settings.' };
  }

  const vdfPath = path.join(steamRoot, 'steamapps', 'libraryfolders.vdf');
  let vdfContent = '';
  try {
    vdfContent = await fs.promises.readFile(vdfPath, 'utf-8');
  } catch {
    return { games: [], error: 'File libraryfolders.vdf Steam tidak ditemukan.' };
  }

  const libraries = parseVdfLibraryFolders(vdfContent);
  if (libraries.length === 0) libraries.push(steamRoot);

  const manifests = [];
  for (const lib of libraries) {
    const appsDir = path.join(lib, 'steamapps');
    let files;
    try {
      files = await fs.promises.readdir(appsDir);
    } catch {
      continue;
    }
    for (const file of files) {
      if (file.startsWith('appmanifest_') && file.endsWith('.acf')) {
        try {
          const acfText = await fs.promises.readFile(path.join(appsDir, file), 'utf-8');
          const parsed = parseSteamAcfManifest(acfText, lib);
          if (parsed) manifests.push(parsed);
        } catch {
          // ignore corrupted manifest
        }
      }
    }
    await new Promise((resolve) => setImmediate(resolve));
  }

  if (manifests.length === 0) {
    return { games: [], error: 'Tidak ada game Steam terinstal yang ditemukan.' };
  }

  if (onProgress) {
    onProgress({
      stage: 'steam',
      phase: 'enriching',
      current: 0,
      total: manifests.length,
      label: manifests[0].name,
      detail: 'Mengimpor cover, logo & metadata Steam...',
      foundCount: manifests.length,
    });
  }

  let completed = 0;
  const imported = await runWithConcurrency(manifests, 4, async (m) => {
    const primaryExe = await findPrimaryExe(m.installDir);
    const [icon, details] = await Promise.all([
      primaryExe ? getExeIconDataUrl(primaryExe) : '',
      fetchSteamAppDetails(m.appid),
    ]);

    let cover = details?.coverUrl ? await cacheCoverFromUrl(details.coverUrl, `steam-${m.appid}`) : null;
    if (!cover && details?.fallbackCoverUrl) {
      cover = await cacheCoverFromUrl(details.fallbackCoverUrl, `steam-${m.appid}-hdr`);
    }
    if (!cover) {
      cover = await cacheCoverFromUrl(
        `https://cdn.cloudflare.steamstatic.com/steam/apps/${m.appid}/library_600x900_2x.jpg`,
        `steam-${m.appid}`
      );
    }
    if (!cover) {
      cover = await cacheCoverFromUrl(
        `https://cdn.cloudflare.steamstatic.com/steam/apps/${m.appid}/header.jpg`,
        `steam-${m.appid}-hdr`
      );
    }

    const heroUrl = details?.heroUrl || `https://cdn.cloudflare.steamstatic.com/steam/apps/${m.appid}/library_hero.jpg`;
    const logoUrl = details?.logoUrl || `https://cdn.cloudflare.steamstatic.com/steam/apps/${m.appid}/logo.png`;
    const [heroRaw, logoRaw] = await Promise.all([
      cacheCoverFromUrl(heroUrl, `steam-${m.appid}-hero`),
      cacheCoverFromUrl(logoUrl, `steam-${m.appid}-logo`),
    ]);
    const hero = heroRaw || cover || '';

    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'steam',
        phase: 'enriching',
        current: completed,
        total: manifests.length,
        label: details?.officialName || m.name,
        detail: 'Mengimpor cover, logo & metadata Steam...',
        foundCount: manifests.length,
      });
    }

    return migrateGameEntry({
      name: details?.officialName || m.name,
      path: primaryExe || m.installDir,
      launchType: 'uri',
      launchUri: `steam://rungameid/${m.appid}`,
      installDir: m.installDir,
      processName: primaryExe ? path.basename(primaryExe) : '',
      source: 'steam',
      externalId: m.appid,
      icon,
      cover: cover || '',
      hero,
      logo: logoRaw || '',
      metadata: details?.metadata || undefined,
    });
  });

  return { games: imported };
}

async function importEpicGames(settings = {}, onProgress = null) {
  if (onProgress) {
    onProgress({
      stage: 'epic',
      phase: 'discovering',
      current: 0,
      total: 0,
      label: 'Membaca manifest Epic Games...',
      detail: 'Mencari game Epic terinstal',
    });
  }

  let files;
  try {
    files = (await fs.promises.readdir(EPIC_MANIFESTS_DIR)).filter((f) => f.endsWith('.item'));
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { games: [], error: 'Folder manifest Epic Games tidak ditemukan di mesin ini.' };
    }
    return { games: [], error: `Gagal membaca manifest Epic Games: ${err.message}` };
  }

  const parsedItems = [];
  for (const file of files) {
    try {
      const content = await fs.promises.readFile(path.join(EPIC_MANIFESTS_DIR, file), 'utf-8');
      const parsed = parseEpicManifest(content);
      if (parsed) parsedItems.push(parsed);
    } catch {
      // ignore invalid .item
    }
  }

  if (parsedItems.length === 0) {
    return { games: [], error: 'Tidak ada game Epic Games terinstal yang ditemukan.' };
  }

  if (onProgress) {
    onProgress({
      stage: 'epic',
      phase: 'enriching',
      current: 0,
      total: parsedItems.length,
      label: parsedItems[0].name,
      detail: 'Mengimpor cover, logo & metadata Epic...',
      foundCount: parsedItems.length,
    });
  }

  let completed = 0;
  const imported = await runWithConcurrency(parsedItems, 3, async (item) => {
    const icon = item.path && fs.existsSync(item.path) ? await getExeIconDataUrl(item.path) : '';
    const baseEntry = migrateGameEntry({ ...item, icon });
    const enriched = await fetchBestMetadataAndCovers(baseEntry, settings);

    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'epic',
        phase: 'enriching',
        current: completed,
        total: parsedItems.length,
        label: item.name,
        detail: 'Mengimpor cover, logo & metadata Epic...',
        foundCount: parsedItems.length,
      });
    }

    return migrateGameEntry({
      ...baseEntry,
      cover: enriched?.cover || '',
      hero: enriched?.hero || '',
      logo: enriched?.logo || '',
      metadata: enriched?.metadata || baseEntry.metadata,
    });
  });

  return { games: imported };
}

async function queryRegistrySubkeys(psScript) {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { timeout: 8000, maxBuffer: 2 * 1024 * 1024, windowsHide: true },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) return resolve([]);
        try {
          const parsed = JSON.parse(stdout.trim());
          return resolve(Array.isArray(parsed) ? parsed : [parsed]);
        } catch {
          return resolve([]);
        }
      }
    );
  });
}

async function dirOrFileExists(p) {
  if (!p) return false;
  try {
    await fs.promises.access(p);
    return true;
  } catch {
    return false;
  }
}

const RIOT_PRODUCT_MAP = {
  valorant: { baseName: 'VALORANT', processName: 'VALORANT-Win64-Shipping.exe' },
  league_of_legends: { baseName: 'League of Legends', processName: 'LeagueClientUx.exe' },
  bacon: { baseName: 'Legends of Runeterra', processName: 'LoR.exe' },
  lion: { baseName: '2XKO', processName: 'Lion-Win64-Shipping.exe' },
  teamfighttactics: { baseName: 'Teamfight Tactics', processName: 'LeagueClientUx.exe' },
};

async function importRiotGames(settings = {}, onProgress = null) {
  if (onProgress) {
    onProgress({
      stage: 'riot',
      phase: 'discovering',
      current: 0,
      total: 0,
      label: 'Membaca instalasi Riot Games...',
      detail: 'Mencari Riot Client & produk terinstal',
    });
  }

  const riotRoot = 'C:\\ProgramData\\Riot Games';
  const installsPath = path.join(riotRoot, 'RiotClientInstalls.json');
  const metadataDir = path.join(riotRoot, 'Metadata');

  let riotClientExe = '';
  let associatedClient = {};
  if (await dirOrFileExists(installsPath)) {
    try {
      const json = JSON.parse(await fs.promises.readFile(installsPath, 'utf-8'));
      associatedClient = json?.associated_client || {};
      const candidates = [json?.rc_default, json?.rc_live, ...Object.values(associatedClient)].filter(Boolean);
      for (const c of candidates) {
        const normalized = path.win32.normalize(String(c));
        if (await dirOrFileExists(normalized)) {
          riotClientExe = normalized;
          break;
        }
      }
    } catch {
      // ignore invalid JSON
    }
  }

  if (!riotClientExe && (await dirOrFileExists('C:\\Riot Games\\Riot Client\\RiotClientServices.exe'))) {
    riotClientExe = 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe';
  }

  if (!riotClientExe) {
    return { games: [], error: 'Instalasi Riot Client tidak ditemukan di mesin ini.' };
  }

  if (!(await dirOrFileExists(metadataDir))) {
    return { games: [], error: 'Folder Metadata Riot Games tidak ditemukan.' };
  }

  let subdirs = [];
  try {
    subdirs = await fs.promises.readdir(metadataDir, { withFileTypes: true });
  } catch {
    return { games: [], error: 'Gagal membaca Metadata Riot Games.' };
  }

  const rawCandidates = [];
  const lolPatchlines = new Set();

  for (const ent of subdirs) {
    if (!ent.isDirectory()) continue;
    const folderName = ent.name;
    if (/riot client|riotgamesapi/i.test(folderName)) continue;

    const parts = folderName.split('.');
    const product = (parts[0] || '').toLowerCase();
    const patchline = (parts[1] || 'live').toLowerCase();
    const metaFolder = path.join(metadataDir, folderName);
    const yamlPath = path.join(metaFolder, `${folderName}.product_settings.yaml`);
    if (!(await dirOrFileExists(yamlPath))) continue;

    let installDir = '';
    try {
      const yamlText = await fs.promises.readFile(yamlPath, 'utf-8');
      installDir = parseRiotProductSettingsYaml(yamlText).installPath;
    } catch {
      continue;
    }
    if (!installDir || !(await dirOrFileExists(installDir))) continue;

    if (product === 'league_of_legends') {
      lolPatchlines.add(patchline);
    }

    const icoPath = path.join(metaFolder, `${folderName}.ico`);
    rawCandidates.push({
      product,
      patchline,
      installDir,
      icoPath: (await dirOrFileExists(icoPath)) ? icoPath : '',
    });
  }

  const candidates = rawCandidates.filter(
    (c) => !(c.product === 'teamfighttactics' && lolPatchlines.has(c.patchline))
  );

  if (candidates.length === 0) {
    return { games: [], error: 'Tidak ada game Riot terinstal aktif yang ditemukan.' };
  }

  if (onProgress) {
    onProgress({
      stage: 'riot',
      phase: 'enriching',
      current: 0,
      total: candidates.length,
      label: RIOT_PRODUCT_MAP[candidates[0].product]?.baseName || candidates[0].product,
      detail: 'Mengimpor cover, logo & metadata Riot Games...',
      foundCount: candidates.length,
    });
  }

  let completed = 0;
  const imported = await runWithConcurrency(candidates, 3, async (item) => {
    const known = RIOT_PRODUCT_MAP[item.product] || {
      baseName: cleanGameFolderName(item.product),
      processName: '',
    };
    const displayName =
      item.patchline && item.patchline !== 'live'
        ? `${known.baseName} (${item.patchline.toUpperCase()})`
        : known.baseName;

    const icon = await getExeIconDataUrl(item.icoPath || riotClientExe);
    const baseEntry = migrateGameEntry({
      name: displayName,
      path: riotClientExe,
      launchType: 'exe',
      launchArgs: `--launch-product=${item.product} --launch-patchline=${item.patchline}`,
      installDir: item.installDir,
      processName: known.processName || path.basename(riotClientExe),
      source: 'riot',
      externalId: `${item.product}.${item.patchline}`,
      icon,
    });

    const enriched = await fetchBestMetadataAndCovers(baseEntry, settings);
    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'riot',
        phase: 'enriching',
        current: completed,
        total: candidates.length,
        label: enriched?.matchedName || displayName,
        detail: 'Mengimpor cover, logo & metadata Riot Games...',
        foundCount: candidates.length,
      });
    }

    return migrateGameEntry({
      ...baseEntry,
      cover: enriched?.cover || '',
      hero: enriched?.hero || '',
      logo: enriched?.logo || '',
      metadata: enriched?.metadata || baseEntry.metadata,
    });
  });

  return { games: imported };
}

async function importRockstarGames(settings = {}, onProgress = null) {
  if (onProgress) {
    onProgress({
      stage: 'rockstar',
      phase: 'discovering',
      current: 0,
      total: 0,
      label: 'Membaca registry Rockstar Games...',
      detail: 'Mencari Rockstar Games Launcher & game terinstal',
    });
  }

  const rows = await queryRegistrySubkeys(
    "$items = Get-ChildItem 'HKLM:\\SOFTWARE\\WOW6432Node\\Rockstar Games' -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue; [PSCustomObject]@{ name = $_.PSChildName; installFolder = [string]$p.InstallFolder; installPath = [string]$p.InstallPath } }; $items | ConvertTo-Json -Compress"
  );

  let launcherExe = '';
  const candidates = [];
  for (const row of rows) {
    const keyName = String(row?.name || '').trim();
    const dir = String(row?.installFolder || row?.installPath || '').trim();
    if (!keyName || !dir) continue;

    if (keyName === 'Launcher') {
      const candidateExe = path.join(dir, 'Launcher.exe');
      if (await dirOrFileExists(candidateExe)) launcherExe = candidateExe;
      continue;
    }
    if (/social club/i.test(keyName)) continue;
    if (await dirOrFileExists(dir)) {
      candidates.push({ name: keyName, installDir: dir });
    }
  }

  if (candidates.length === 0) {
    return { games: [], error: 'Tidak ada game Rockstar terinstal aktif yang ditemukan di registry.' };
  }

  if (onProgress) {
    onProgress({
      stage: 'rockstar',
      phase: 'enriching',
      current: 0,
      total: candidates.length,
      label: candidates[0].name,
      detail: 'Mengimpor cover, logo & metadata Rockstar Games...',
      foundCount: candidates.length,
    });
  }

  let completed = 0;
  const imported = await runWithConcurrency(candidates, 3, async (item) => {
    const primaryExe = await findPrimaryExe(item.installDir);
    const launchExe = launcherExe || primaryExe;
    const launchArgs = launcherExe ? `-launchTitleInFolder "${item.installDir}"` : '';
    const trackedExe = primaryExe ? path.basename(primaryExe) : path.basename(launchExe);
    const icon = await getExeIconDataUrl(primaryExe || launchExe);

    const baseEntry = migrateGameEntry({
      name: cleanGameFolderName(item.name) || item.name,
      path: launchExe,
      launchType: 'exe',
      launchArgs,
      installDir: item.installDir,
      processName: trackedExe,
      source: 'rockstar',
      externalId: item.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
      icon,
    });
    const enriched = await fetchBestMetadataAndCovers(baseEntry, settings);

    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'rockstar',
        phase: 'enriching',
        current: completed,
        total: candidates.length,
        label: item.name,
        detail: 'Mengimpor cover, logo & metadata Rockstar Games...',
        foundCount: candidates.length,
      });
    }

    return migrateGameEntry({
      ...baseEntry,
      cover: enriched?.cover || '',
      hero: enriched?.hero || '',
      logo: enriched?.logo || '',
      metadata: enriched?.metadata || baseEntry.metadata,
    });
  });

  return { games: imported };
}

async function importUbisoftGames(settings = {}, onProgress = null) {
  if (onProgress) {
    onProgress({
      stage: 'ubisoft',
      phase: 'discovering',
      current: 0,
      total: 0,
      label: 'Membaca registry Ubisoft Connect...',
      detail: 'Mencari game Ubisoft terinstal',
    });
  }

  const rows = await queryRegistrySubkeys(
    "$items = Get-ChildItem 'HKLM:\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs' -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue; [PSCustomObject]@{ id = $_.PSChildName; installDir = [string]$p.InstallDir } }; $items | ConvertTo-Json -Compress"
  );

  const candidates = [];
  for (const row of rows) {
    const id = String(row?.id || '').trim();
    const installDir = String(row?.installDir || '').trim();
    if (id && installDir && (await dirOrFileExists(installDir))) {
      candidates.push({
        id,
        installDir,
        name: cleanGameFolderName(path.basename(installDir)) || `Ubisoft Game ${id}`,
      });
    }
  }

  if (candidates.length === 0) {
    return { games: [], error: 'Tidak ada game Ubisoft Connect terinstal yang ditemukan.' };
  }

  if (onProgress) {
    onProgress({
      stage: 'ubisoft',
      phase: 'enriching',
      current: 0,
      total: candidates.length,
      label: candidates[0].name,
      detail: 'Mengimpor cover, logo & metadata Ubisoft...',
      foundCount: candidates.length,
    });
  }

  let completed = 0;
  const imported = await runWithConcurrency(candidates, 3, async (item) => {
    const primaryExe = await findPrimaryExe(item.installDir);
    const icon = primaryExe ? await getExeIconDataUrl(primaryExe) : '';
    const baseEntry = migrateGameEntry({
      name: item.name,
      path: primaryExe || item.installDir,
      launchType: 'uri',
      launchUri: `uplay://launch/${item.id}/0`,
      installDir: item.installDir,
      processName: primaryExe ? path.basename(primaryExe) : '',
      source: 'ubisoft',
      externalId: item.id,
      icon,
    });
    const enriched = await fetchBestMetadataAndCovers(baseEntry, settings);

    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'ubisoft',
        phase: 'enriching',
        current: completed,
        total: candidates.length,
        label: enriched?.matchedName || item.name,
        detail: 'Mengimpor cover, logo & metadata Ubisoft...',
        foundCount: candidates.length,
      });
    }

    return migrateGameEntry({
      ...baseEntry,
      name: enriched?.matchedName || item.name,
      cover: enriched?.cover || '',
      hero: enriched?.hero || '',
      logo: enriched?.logo || '',
      metadata: enriched?.metadata || baseEntry.metadata,
    });
  });

  return { games: imported };
}

async function importGogGames(settings = {}, onProgress = null) {
  if (onProgress) {
    onProgress({
      stage: 'gog',
      phase: 'discovering',
      current: 0,
      total: 0,
      label: 'Membaca registry GOG Galaxy...',
      detail: 'Mencari game GOG terinstal',
    });
  }

  const rows = await queryRegistrySubkeys(
    "$items = Get-ChildItem 'HKLM:\\SOFTWARE\\WOW6432Node\\GOG.com\\Games' -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue; [PSCustomObject]@{ id = $_.PSChildName; gameName = [string]$p.gameName; exe = [string]$p.exe; dir = [string]$p.path; workingDir = [string]$p.workingDir; gameID = [string]$p.gameID } }; $items | ConvertTo-Json -Compress"
  );

  const candidates = [];
  for (const row of rows) {
    const exe = String(row?.exe || '').trim();
    if (!exe || !(await dirOrFileExists(exe))) continue;
    const rawName = String(row?.gameName || '').trim();
    candidates.push({
      id: String(row?.gameID || row?.id || '').trim(),
      name: cleanGameFolderName(rawName) || rawName || path.basename(exe, '.exe'),
      exe,
      installDir: String(row?.workingDir || row?.dir || path.dirname(exe)).trim(),
    });
  }

  if (candidates.length === 0) {
    return { games: [], error: 'Tidak ada game GOG terinstal yang ditemukan.' };
  }

  if (onProgress) {
    onProgress({
      stage: 'gog',
      phase: 'enriching',
      current: 0,
      total: candidates.length,
      label: candidates[0].name,
      detail: 'Mengimpor cover, logo & metadata GOG...',
      foundCount: candidates.length,
    });
  }

  let completed = 0;
  const imported = await runWithConcurrency(candidates, 3, async (item) => {
    const icon = await getExeIconDataUrl(item.exe);
    const baseEntry = migrateGameEntry({
      name: item.name,
      path: item.exe,
      launchType: 'exe',
      installDir: item.installDir,
      processName: path.basename(item.exe),
      source: 'gog',
      externalId: item.id,
      icon,
    });
    const enriched = await fetchBestMetadataAndCovers(baseEntry, settings);

    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'gog',
        phase: 'enriching',
        current: completed,
        total: candidates.length,
        label: item.name,
        detail: 'Mengimpor cover, logo & metadata GOG...',
        foundCount: candidates.length,
      });
    }

    return migrateGameEntry({
      ...baseEntry,
      cover: enriched?.cover || '',
      hero: enriched?.hero || '',
      logo: enriched?.logo || '',
      metadata: enriched?.metadata || baseEntry.metadata,
    });
  });

  return { games: imported };
}

function detectDecompBuddyGamesDir(customPath = '') {
  const candidates = [];
  if (customPath && typeof customPath === 'string') {
    candidates.push(customPath);
  }
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const settingsCandidates = [
    path.join(appData, 'Decomp Buddy', 'settings.json'),
    path.join(appData, 'decomp-buddy', 'settings.json'),
  ];
  for (const cfgPath of settingsCandidates) {
    try {
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (cfg?.outDir) candidates.push(cfg.outDir);
        if (cfg?.gamesDir) candidates.push(cfg.gamesDir);
      }
    } catch {}
  }
  candidates.push(
    path.join(os.homedir(), 'Documents', 'Decomp Buddy'),
    path.join(os.homedir(), 'Games', 'Decomp Buddy')
  );
  for (const dir of candidates) {
    if (dir && fs.existsSync(dir)) return dir;
  }
  return '';
}

async function importDecompBuddyGames(settings = {}, onProgress = null, { gamesDirOverride = '' } = {}) {
  const rootDir = detectDecompBuddyGamesDir(gamesDirOverride);
  if (!rootDir) {
    return {
      games: [],
      error: 'Folder instalasi Decomp Buddy tidak ditemukan.',
    };
  }

  let entries;
  try {
    entries = await fs.promises.readdir(rootDir, { withFileTypes: true });
  } catch {
    return { games: [], error: 'Gagal membaca folder Decomp Buddy.' };
  }

  const found = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const gameDir = path.join(rootDir, ent.name);
    const manifestPath = path.join(gameDir, 'decomp-buddy.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      let exePath = '';
      if (manifest.executable) {
        const cand = path.join(gameDir, path.basename(manifest.executable));
        if (fs.existsSync(cand)) exePath = cand;
      }
      if (!exePath) {
        exePath = await findPrimaryExe(gameDir);
      }
      if (!exePath) continue;

      found.push({
        name: String(manifest.title || manifest.game_title || ent.name).trim(),
        exePath,
        installDir: gameDir,
        externalId: String(manifest.repo || manifest.repoKey || gameDir),
        consoleName: String(manifest.console || 'PC Port'),
        version: String(manifest.release?.tag || manifest.tag || ''),
      });
    } catch {
      // ignore corrupted manifest
    }
  }

  if (found.length === 0) {
    return { games: [], error: 'Tidak ada game Decomp Buddy (decomp-buddy.json) ditemukan.' };
  }

  let completed = 0;
  const imported = await runWithConcurrency(found, 3, async (item) => {
    const icon = await getExeIconDataUrl(item.exePath);
    const baseEntry = migrateGameEntry({
      name: item.name,
      path: item.exePath,
      launchType: 'exe',
      installDir: item.installDir,
      processName: path.basename(item.exePath),
      source: 'recomp',
      externalId: item.externalId,
      icon,
      tags: ['Decomp Buddy', item.consoleName].filter(Boolean),
    });
    const enriched = await fetchBestMetadataAndCovers(baseEntry, settings).catch(() => null);

    completed += 1;
    if (onProgress) {
      onProgress({
        stage: 'decomp-buddy',
        phase: 'enriching',
        current: completed,
        total: found.length,
        label: item.name,
        detail: 'Mengimpor game dari Decomp Buddy...',
        foundCount: found.length,
      });
    }

    return migrateGameEntry({
      ...baseEntry,
      cover: enriched?.cover || '',
      hero: enriched?.hero || '',
      logo: enriched?.logo || '',
      metadata: enriched?.metadata || baseEntry.metadata,
    });
  });

  return { games: imported };
}

module.exports = {
  EPIC_MANIFESTS_DIR,
  detectSteamPath,
  detectDecompBuddyGamesDir,
  importSteamGames,
  importEpicGames,
  importRiotGames,
  importRockstarGames,
  importUbisoftGames,
  importGogGames,
  importDecompBuddyGames,
};
