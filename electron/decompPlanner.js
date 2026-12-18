const fs = require('node:fs');
const path = require('node:path');
const {
  parseForgeUrl,
  isAllowedForgeUrl,
  pickBestWindowsAsset,
  fetchRepoSnapshot,
} = require('./forgeClient');
const { normalizeConsoleName, defaultRomExtsForConsole } = require('./decompCatalog');
const { resolveUserDataDir, writeJsonAtomic } = require('./store');
const { sanitizeLaunchEnv } = require('./utils');
const { PORT_STRATEGIES, matchBuiltInRecipe, detectAssetInstallMode } = require('./decompRecipes');

const PLAN_SCHEMA_VERSION = 4;

function sanitizeRelativeSubpath(rawPath, fallback = '') {
  const s = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!s) return fallback;
  if (s === '.' || s === './') return '.';
  if (path.isAbsolute(s) || /^[a-zA-Z]:/.test(s)) return fallback;
  const rawParts = s.split('/').filter(Boolean);
  if (rawParts.some((p) => p === '..')) return fallback;
  const parts = rawParts.filter((p) => p !== '.');
  return parts.length > 0 ? parts.join('/') : fallback;
}

function sanitizeExecutableHint(rawName) {
  const base = path.basename(String(rawName || '').trim().replace(/\\/g, '/'));
  if (!base || base === '.' || base === '..') return '';
  if (!/\.exe$/i.test(base)) return '';
  return base;
}

function sanitizeLaunchArgs(rawArgs) {
  const arr = Array.isArray(rawArgs)
    ? rawArgs
    : typeof rawArgs === 'string'
      ? rawArgs.trim().split(/\s+/)
      : [];
  const out = [];
  for (const item of arr) {
    const s = String(item || '').trim();
    if (!s || s.length > 160) continue;
    if (/[;&|`$><\r\n]/.test(s) || /\.\.[\\/]/.test(s)) continue;
    out.push(s);
    if (out.length >= 12) break;
  }
  return out;
}

function detectConsoleFromText(text = '', catalogItem = null) {
  if (catalogItem?.console && catalogItem.console !== 'PC Port') {
    return normalizeConsoleName(catalogItem.console);
  }
  const t = String(text || '');
  if (/\b(n64|nintendo\s*64|\.z64|\.v64|\.n64)\b/i.test(t)) return 'Nintendo 64';
  if (/\b(ps1|psx|playstation\s*1|psxrecomp|slus-|scus-|sles-)\b/i.test(t)) return 'PlayStation';
  if (/\b(ps2|playstation\s*2)\b/i.test(t)) return 'PlayStation 2';
  if (/\b(gamecube|\.gcm|dol)\b/i.test(t)) return 'GameCube';
  if (/\b(wii|wiiware)\b/i.test(t)) return 'Wii';
  if (/\b(gba|game\s*boy\s*advance|\.gba)\b/i.test(t)) return 'Game Boy Advance';
  if (/\b(nds|nintendo\s*ds|\.nds)\b/i.test(t)) return 'Nintendo DS';
  if (/\b(snes|super\s*nintendo|\.sfc|\.smc)\b/i.test(t)) return 'SNES';
  if (/\b(nes|famicom|\.nes)\b/i.test(t)) return 'NES';
  if (/\b(switch|nx|\.nsp|\.xci)\b/i.test(t)) return 'Nintendo Switch';
  if (/\b(xbox\s*360|xenia|xenonrecomp)\b/i.test(t)) return 'Xbox 360';
  return 'PC Port';
}

function detectRomFormatsFromText(text = '', consoleName = '') {
  const found = new Set(defaultRomExtsForConsole(consoleName));
  const matches = String(text || '').match(/\.(z64|n64|v64|iso|gcm|rvz|bin|cue|chd|gba|nds|nes|sfc|smc|nsp|xci)\b/gi);
  for (const m of matches || []) {
    found.add(m.toLowerCase());
  }
  return Array.from(found);
}

function buildHeuristicPlan(snapshot, catalogItem = null) {
  const ref = snapshot?.ref || {};
  const readmeText = String(snapshot?.readme || '');
  const descText = String(snapshot?.description || catalogItem?.description || '');
  const combinedText = `${catalogItem?.title || ''} ${snapshot?.name || ''} ${descText} ${readmeText}`;
  const consoleName = detectConsoleFromText(combinedText, catalogItem);
  const best = pickBestWindowsAsset(snapshot?.releases || []);
  const assetInstallMode = best ? detectAssetInstallMode(best.asset.name) : 'none';
  const modFolder = /\bmods\b/i.test(readmeText) ? 'mods' : catalogItem?.modHints?.folder || 'mods';
  const modFormats = catalogItem?.modHints?.formats?.length
    ? catalogItem.modHints.formats
    : ['.zip', '.7z', '.otr', '.o2r', '.rtz', '.pak'];

  const recipe = matchBuiltInRecipe(snapshot, catalogItem);
  if (recipe) {
    let installStrategy = recipe.installStrategy || 'place_files';
    if (!best) {
      installStrategy = catalogItem?.browserPlayable ? 'browser_only' : 'manual_external';
    } else if (!recipe.prepare && (assetInstallMode === 'msi_installer' || assetInstallMode === 'exe_installer')) {
      installStrategy = 'windows_installer';
    }
    const reqs = Array.isArray(recipe.requiredFiles) ? recipe.requiredFiles : [];
    const firstRunSteps = [
      best ? `Unduh dan pasang ${best.asset.name}` : 'Siapkan file port Windows',
      ...(reqs.length > 0 ? [`Siapkan ${reqs[0].label}`] : []),
      'Jalankan executable utama dari UNRENDERED LAUNCHER',
    ];
    return {
      planVersion: PLAN_SCHEMA_VERSION,
      repoKey: ref.key || catalogItem?.id || '',
      repoUrl: ref.repoUrl || catalogItem?.repoUrl || '',
      title: catalogItem?.title || snapshot?.name || ref.repo || 'Port PC',
      console: consoleName,
      releaseTag: best?.release?.tag || snapshot?.releases?.[0]?.tag || catalogItem?.latestTag || '',
      releaseAsset: best?.asset?.name || '',
      downloadUrl: best?.asset?.url || '',
      downloadDigest: best?.asset?.digest || '',
      downloadSize: Number(best?.asset?.size) || 0,
      installStrategy,
      assetInstallMode,
      family: recipe.family || '',
      recipeLabel: recipe.recipeLabel || '',
      portableMarker: recipe.portableMarker || '',
      executableHint: recipe.executableHint || '',
      launchArgs: Array.isArray(recipe.launchArgs) ? recipe.launchArgs : [],
      launchEnv: sanitizeLaunchEnv(recipe.launchEnv || {}),
      requiredRuntimes: Array.isArray(recipe.requiredRuntimes) ? recipe.requiredRuntimes : [],
      requiredFiles: reqs,
      firstRunSteps,
      modFolder: recipe.modFolder || modFolder,
      modFormats,
      saveHints: [],
      source: 'recipe',
    };
  }

  const formats = catalogItem?.romHints?.formats?.length
    ? catalogItem.romHints.formats
    : detectRomFormatsFromText(combinedText, consoleName);

  const isStandalonePc =
    consoleName === 'PC Port' &&
    !catalogItem?.requires &&
    !/\b(rom|iso|wad|mpq|nsp|xci|baserom|your own copy|game files|data files|required copy|disc image)\b/i.test(
      `${descText}\n${readmeText}`
    );

  const usesInAppWizard =
    /\b(built-in installer|installation wizard|select your (?:rom|game|copy) in (?:the )?menu|when prompted|browse for your rom)\b/i.test(
      readmeText
    );
  const dropIntoRoot = /\b(same folder as (?:the )?exe|next to (?:the )?exe|drop\b.*\bfolder\b|place\b.*\bfolder\b)\b/i.test(
    readmeText
  );

  const requiredFiles = [];
  if (!isStandalonePc && formats.length > 0) {
    requiredFiles.push({
      label: `${consoleName} Game File / ROM (Opsional)`,
      kind: 'game',
      inputType: 'file',
      acceptedFormats: formats,
      dropInto: dropIntoRoot ? '.' : 'Game Files',
      howProvided: usesInAppWizard ? 'in_app_picker' : 'in_app_picker',
      optional: true,
      expectedRegion: catalogItem?.romHints?.region || 'any',
      expectedSerial: catalogItem?.romHints?.serial || null,
      expectedHashes: [],
    });
  }

  let installStrategy = 'manual';
  if (!best) {
    installStrategy = catalogItem?.browserPlayable ? 'browser_only' : 'manual_external';
  } else if (assetInstallMode === 'msi_installer' || assetInstallMode === 'exe_installer') {
    installStrategy = 'windows_installer';
  } else if (requiredFiles.length === 0) {
    installStrategy = 'standalone';
  } else if (usesInAppWizard) {
    installStrategy = 'in_app_wizard';
  }

  const firstRunSteps = [
    best ? `Unduh dan ekstrak ${best.asset.name}` : 'Siapkan file port Windows',
    ...(requiredFiles.length > 0
      ? [`Siapkan ${requiredFiles[0].label} (${requiredFiles[0].acceptedFormats.join(', ')})`]
      : []),
    'Jalankan executable utama dari UNRENDERED LAUNCHER',
  ];

  return {
    planVersion: PLAN_SCHEMA_VERSION,
    repoKey: ref.key || catalogItem?.id || '',
    repoUrl: ref.repoUrl || catalogItem?.repoUrl || '',
    title: catalogItem?.title || snapshot?.name || ref.repo || 'Port PC',
    console: consoleName,
    releaseTag: best?.release?.tag || snapshot?.releases?.[0]?.tag || catalogItem?.latestTag || '',
    releaseAsset: best?.asset?.name || '',
    downloadUrl: best?.asset?.url || '',
    downloadDigest: best?.asset?.digest || '',
    downloadSize: Number(best?.asset?.size) || 0,
    installStrategy,
    assetInstallMode,
    family: '',
    recipeLabel: '',
    portableMarker: '',
    executableHint: '',
    launchArgs: [],
    launchEnv: {},
    requiredRuntimes: [],
    requiredFiles,
    firstRunSteps,
    modFolder,
    modFormats,
    saveHints: [],
    source: 'heuristic',
  };
}

function normalizeManifestInputExtensions(rawExts) {
  const flat = [];
  const pushItem = (val) => {
    if (!val) return;
    if (typeof val === 'string') {
      for (const part of val.split(/[,\s|]+/)) {
        if (part.trim()) flat.push(part.trim());
      }
    } else if (Array.isArray(val)) {
      for (const item of val) pushItem(item);
    } else if (typeof val === 'object') {
      // RecompLauncher v1 schema: { type: "file", extensions: ["xci", "nsp"] } or { type: "folder" }
      if (Array.isArray(val.extensions)) pushItem(val.extensions);
      if (Array.isArray(val.ext)) pushItem(val.ext);
    }
  };
  pushItem(rawExts);
  return Array.from(
    new Set(
      flat
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean)
        .map((e) => (e.startsWith('.') ? e : `.${e}`))
        .filter((e) => /^\.[a-z0-9]{1,8}$/.test(e))
    )
  );
}

function resolveExeHintFromStart(startObj = {}, merged = {}) {
  const candidates = [
    startObj.exe,
    ...(Array.isArray(startObj.program) ? startObj.program : startObj.program ? [startObj.program] : []),
    merged.exe,
    merged.executableHint,
  ];
  for (const c of candidates) {
    const clean = sanitizeExecutableHint(c);
    if (clean) return clean;
  }
  return '';
}

function sanitizeArgTemplate(rawArg) {
  const s = String(rawArg || '').trim();
  if (!s || s.length > 260) return '';
  if (/[;&|`$><\r\n]/.test(s) || /\.\.[\\/]/.test(s)) return '';
  return s;
}

function sanitizeInstallRelativeConfigPath(rawPath) {
  const s = String(rawPath || '').trim().replace(/\\/g, '/');
  if (!s || s.length > 260) return '';
  if (s.includes('..')) return '';
  // Reject placeholders outside {install} / {data} (such as {local} or {config})
  if (/\{(?!install\}|data\})[^}]*\}/i.test(s)) return '';
  const stripped = s.replace(/^\{(?:install|data)\}\/?/i, '');
  if (!stripped || path.isAbsolute(stripped) || /^[a-zA-Z]:/.test(stripped)) return '';
  const rel = sanitizeRelativeSubpath(stripped, '');
  return rel === '.' ? '' : rel;
}

function sanitizeConfigKeyValues(rawObj) {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) return {};
  const out = {};
  for (const [rawKey, rawVal] of Object.entries(rawObj)) {
    const key = String(rawKey || '').trim();
    if (!key || !/^[a-zA-Z0-9_ .-]{1,64}(?:\/[a-zA-Z0-9_ .-]{1,64})?$/.test(key)) continue;
    if (/(?:^|\/)(?:__proto__|constructor|prototype)(?:$|\/)/i.test(key)) continue;
    if (rawVal == null || typeof rawVal === 'object') continue;
    out[key] = String(rawVal).replace(/[\r\n]/g, '').slice(0, 200);
    if (Object.keys(out).length >= 16) break;
  }
  return out;
}

function extractManifestConfigAndSettings(manifest = {}) {
  const rawConfigs = Array.isArray(manifest?.config) ? manifest.config : [];
  const manifestConfig = [];
  for (const cfg of rawConfigs) {
    if (!cfg || typeof cfg !== 'object') continue;
    const format = String(cfg.format || 'ini').trim().toLowerCase();
    if (format !== 'ini' && format !== 'json') continue;
    const fileArr = Array.isArray(cfg.file) ? cfg.file : cfg.file ? [cfg.file] : [];
    const files = [];
    for (const f of fileArr) {
      if (typeof f === 'string') {
        const clean = sanitizeInstallRelativeConfigPath(f);
        if (clean) files.push({ path: clean, ifPath: '' });
      } else if (f && typeof f === 'object') {
        const clean = sanitizeInstallRelativeConfigPath(f.path);
        const ifPath = f.if ? sanitizeInstallRelativeConfigPath(f.if) : '';
        if (clean && (!f.if || ifPath)) files.push({ path: clean, ifPath });
      }
      if (files.length >= 6) break;
    }
    if (files.length === 0) continue;
    manifestConfig.push({
      id: String(cfg.id || 'main').trim().slice(0, 40) || 'main',
      format,
      file: files,
    });
    if (manifestConfig.length >= 6) break;
  }

  const rawSettings = Array.isArray(manifest?.settings) ? manifest.settings : [];
  const manifestSettings = [];
  for (const s of rawSettings) {
    if (!s || typeof s !== 'object') continue;
    const id = String(s.id || '').trim().slice(0, 40);
    if (!id) continue;
    const settingIn = s.in === 'args' ? 'args' : 'config';
    const choices = (Array.isArray(s.choices) ? s.choices : [])
      .filter((c) => c && typeof c === 'object')
      .slice(0, 24)
      .map((c) => ({
        label: String(c.label || '').trim().slice(0, 120),
        set: sanitizeConfigKeyValues(c.set),
        args: sanitizeLaunchArgs(c.args || []),
      }))
      .filter((c) => c.label || Object.keys(c.set).length > 0 || c.args.length > 0);
    const defaults = sanitizeConfigKeyValues(s.defaults);
    if (choices.length === 0 && Object.keys(defaults).length === 0) continue;
    manifestSettings.push({
      id,
      label: String(s.label || id).trim().slice(0, 120),
      help: String(s.help || '').trim().slice(0, 220),
      in: settingIn,
      choices,
      defaults,
    });
    if (manifestSettings.length >= 16) break;
  }

  return { manifestConfig, manifestSettings };
}

function extractManifestPrepare(manifest = {}) {
  const prep = manifest?.prepare;
  if (!prep || typeof prep !== 'object') return null;

  const rawProgs = Array.isArray(prep.program)
    ? prep.program
    : prep.program
      ? [prep.program]
      : [];
  const program = rawProgs
    .map((p) => sanitizeRelativeSubpath(p, ''))
    .filter(Boolean)
    .slice(0, 8);
  if (program.length === 0) return null;

  const args = (Array.isArray(prep.args) ? prep.args : [])
    .map((a) => sanitizeArgTemplate(a))
    .filter(Boolean)
    .slice(0, 20);

  const done = (Array.isArray(prep.done) ? prep.done : prep.done ? [prep.done] : [])
    .map((d) => String(d || '').trim())
    .filter((d) => d && !/\.\.[\\/]/.test(d))
    .slice(0, 6);

  const options = (Array.isArray(prep.options) ? prep.options : [])
    .filter((o) => o && typeof o === 'object')
    .slice(0, 10)
    .map((o) => ({
      id: String(o.id || '').trim().slice(0, 40),
      label: String(o.label || '').trim().slice(0, 120),
      gpu: String(o.gpu || '').trim().toLowerCase(),
      os: Array.isArray(o.os) ? o.os.map((x) => String(x || '').toLowerCase()).filter(Boolean) : [],
      args: (Array.isArray(o.args) ? o.args : []).map((a) => sanitizeArgTemplate(a)).filter(Boolean),
      default: Boolean(o.default),
    }));

  const rawTimeout = Number(prep.timeout);
  const timeoutSec =
    Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.min(43200, Math.max(60, Math.round(rawTimeout))) : 21600;
  const rawIdle = Number(prep.idle_timeout ?? prep.idleTimeout);
  const idleTimeoutSec =
    Number.isFinite(rawIdle) && rawIdle > 0 ? Math.min(7200, Math.max(60, Math.round(rawIdle))) : 1800;

  return {
    program,
    args,
    env: sanitizeLaunchEnv(prep.env || {}),
    timeoutSec,
    idleTimeoutSec,
    label: String(prep.label || '').trim().slice(0, 200),
    done,
    keepsCopy: Boolean(prep.keeps_copy ?? prep.keepsCopy),
    options,
  };
}

function buildPlanFromRecompManifest(manifest, snapshot = null, heuristicPlan = null, catalogItem = null) {
  if (!manifest || typeof manifest !== 'object') return null;
  const gamesArr = Array.isArray(manifest.games) ? manifest.games.filter((g) => g && typeof g === 'object') : [];
  let entry = null;
  if (gamesArr.length > 0) {
    const targetTitle = String(catalogItem?.title || '').toLowerCase();
    const targetConsole = normalizeConsoleName(catalogItem?.console || '').toLowerCase();
    entry =
      gamesArr.find((g) => {
        const gt = String(g.name || g.title || '').toLowerCase();
        const gc = normalizeConsoleName(g.console || g.origin || '').toLowerCase();
        return Boolean(targetTitle && gt && (targetTitle.includes(gt) || gt.includes(targetTitle)) && (!targetConsole || gc === targetConsole));
      }) ||
      gamesArr.find((g) => {
        const gt = String(g.name || g.title || '').toLowerCase();
        return Boolean(targetTitle && gt && (targetTitle.includes(gt) || gt.includes(targetTitle)));
      }) ||
      gamesArr[0];
  }
  const merged = entry ? { ...manifest, ...entry } : manifest;
  const startObj = merged.start && typeof merged.start === 'object' ? merged.start : {};

  const consoleName = merged.console || merged.origin ? normalizeConsoleName(merged.console || merged.origin) : heuristicPlan?.console || 'PC Port';
  const rawInputs = Array.isArray(merged.inputs)
    ? [...merged.inputs]
    : Array.isArray(merged.setup?.inputs)
      ? [...merged.setup.inputs]
      : Array.isArray(merged.files)
        ? [...merged.files]
        : [];

  // Support deprecated top-level `game` object (RecompLauncher schema v1 legacy)
  if (merged.game && typeof merged.game === 'object' && !rawInputs.some((i) => i?.id === 'game' || i?.role === 'game')) {
    const gKind = String(merged.game.kind || 'iso').toLowerCase();
    rawInputs.unshift({
      id: 'game',
      role: 'game',
      label: merged.game.label || `${consoleName} Game`,
      accepts: gKind === 'folder' ? 'folder' : gKind === 'iso_or_folder' ? 'file or folder' : 'file',
      formats:
        gKind === 'folder'
          ? [{ type: 'folder' }]
          : gKind === 'iso_or_folder'
            ? [{ type: 'file', extensions: defaultRomExtsForConsole(consoleName).map((e) => e.replace(/^\./, '')) }, { type: 'folder' }]
            : [{ type: 'file', extensions: defaultRomExtsForConsole(consoleName).map((e) => e.replace(/^\./, '')) }],
      check: merged.game.check || {},
    });
    if (merged.game.update && typeof merged.game.update === 'object' && !rawInputs.some((i) => i?.id === 'update' || i?.role === 'update')) {
      const u = merged.game.update;
      rawInputs.push({
        id: 'update',
        role: 'update',
        label: u.label || 'Game Update',
        into: u.into || 'update',
        accepts: u.accepts || 'file',
        optional: Boolean(u.optional),
      });
    }
  }

  const requiredFiles = rawInputs
    .filter((inp) => inp && typeof inp === 'object')
    .slice(0, 6)
    .map((inp) => {
      const role = String(inp.kind || inp.role || 'game').toLowerCase();
      const mappedKind =
        role === 'update'
          ? 'update'
          : role === 'dlc'
            ? 'dlc'
            : role === 'key' || role === 'bios'
              ? 'bios'
              : role === 'other' || role === 'companion'
                ? 'companion'
                : 'game';
      const rawFormats = inp.formats || inp.ext || inp.extensions || inp.accept;
      const formatTypes = new Set(
        Array.isArray(rawFormats)
          ? rawFormats.filter((f) => f && typeof f === 'object' && f.type).map((f) => String(f.type).toLowerCase())
          : []
      );
      const acceptsStr = String(inp.accepts || '').toLowerCase();
      let inputType = 'file';
      if (acceptsStr === 'folder' || (formatTypes.size === 1 && formatTypes.has('folder'))) {
        inputType = 'folder';
      } else if (acceptsStr === 'file or folder' || (formatTypes.has('file') && formatTypes.has('folder'))) {
        inputType = 'file_or_folder';
      }

      const parsedExts = normalizeManifestInputExtensions(rawFormats);
      const acceptedFormats =
        inputType === 'folder'
          ? []
          : parsedExts.length > 0
            ? parsedExts
            : role === 'key' || (inp.shared && String(inp.shared).includes('key'))
              ? ['.keys']
              : defaultRomExtsForConsole(consoleName);

      const check = inp.check && typeof inp.check === 'object' ? inp.check : {};
      const expectedHashes = [];
      for (const algo of ['sha256', 'sha1', 'crc32', 'md5']) {
        const val = check[algo] || inp[algo];
        if (typeof val === 'string' && /^[a-f0-9]+$/i.test(val.trim())) {
          expectedHashes.push({ algo, value: val.trim().toLowerCase() });
        }
      }
      const expectedSerial = check.n64_id || check.title_id || check.serial || inp.serial || null;
      return {
        id: String(inp.id || '').trim().slice(0, 40),
        label: String(inp.label || inp.name || `${consoleName} Game File`).slice(0, 80),
        kind: mappedKind,
        inputType,
        optional: Boolean(inp.optional),
        acceptedFormats,
        destination: sanitizeRelativeSubpath(inp.destination, ''),
        dropInto: sanitizeRelativeSubpath(inp.into || inp.dest || inp.dir || inp.dropInto, 'Game Files'),
        howProvided: 'folder',
        help: String(inp.help || '').trim().slice(0, 220),
        shared: String(inp.shared || '').trim().slice(0, 40),
        checkFile: sanitizeRelativeSubpath(check.file, ''),
        expectedRegion: String(inp.region || 'any').slice(0, 32),
        expectedSerial: expectedSerial ? String(expectedSerial).slice(0, 32) : null,
        expectedHashes,
      };
    });

  const rawSaves = Array.isArray(merged.saves)
    ? merged.saves
    : typeof merged.saves === 'string'
      ? [merged.saves]
      : Array.isArray(merged.android_saves)
        ? merged.android_saves
        : [];

  const prepare = extractManifestPrepare(merged);
  const { manifestConfig, manifestSettings } = extractManifestConfigAndSettings(merged);
  const installStrategy = prepare ? 'prepare_command' : requiredFiles.length === 0 ? 'standalone' : 'place_files';

  const rawPlan = {
    title: merged.name || merged.title || heuristicPlan?.title,
    console: consoleName,
    executableHint: resolveExeHintFromStart(startObj, merged),
    launchArgs: startObj.args || merged.args || [],
    launchEnv: sanitizeLaunchEnv(startObj.env || merged.env || {}),
    prepare,
    manifestConfig,
    manifestSettings,
    installStrategy,
    modFolder: merged.mods_dir || merged.mod_dir || merged.modFolder || heuristicPlan?.modFolder || 'mods',
    saveHints: rawSaves.map(String),
    requiredFiles,
    source: 'manifest',
  };

  return validateSetupPlan(rawPlan, snapshot, heuristicPlan);
}

function validateSetupPlan(rawPlan = {}, snapshot = null, fallbackPlan = null) {
  const base = fallbackPlan || buildHeuristicPlan(snapshot || {});
  const raw = rawPlan && typeof rawPlan === 'object' ? rawPlan : {};

  // Build allowlist of valid asset URLs from snapshot releases
  const releaseAssets = (snapshot?.releases || []).flatMap((r) =>
    (r.assets || []).map((a) => ({ ...a, tag: r.tag }))
  );

  let downloadUrl = base.downloadUrl;
  let releaseAsset = base.releaseAsset;
  let releaseTag = base.releaseTag;
  let downloadDigest = base.downloadDigest;
  let downloadSize = base.downloadSize;

  if (raw.releaseAsset) {
    const matched = releaseAssets.find((a) => a.name === String(raw.releaseAsset).trim());
    if (matched) {
      downloadUrl = matched.url;
      releaseAsset = matched.name;
      releaseTag = matched.tag || releaseTag;
      downloadDigest = matched.digest || downloadDigest;
      downloadSize = Number(matched.size) || downloadSize;
    }
  } else if (raw.downloadUrl && isAllowedForgeUrl(raw.downloadUrl)) {
    const matched = releaseAssets.find((a) => a.url === raw.downloadUrl);
    if (matched) {
      downloadUrl = matched.url;
      releaseAsset = matched.name;
      releaseTag = matched.tag || releaseTag;
      downloadDigest = matched.digest || downloadDigest;
      downloadSize = Number(matched.size) || downloadSize;
    }
  }

  const hasExplicitRequiredFiles = Array.isArray(raw.requiredFiles);
  const requiredFiles = hasExplicitRequiredFiles
    ? raw.requiredFiles
        .filter((f) => f && typeof f === 'object')
        .slice(0, 6)
        .map((f) => ({
          id: String(f.id || '').trim().slice(0, 40),
          label: String(f.label || 'Game File').slice(0, 80),
          kind: ['game', 'bios', 'update', 'dlc', 'companion'].includes(f.kind) ? f.kind : 'game',
          inputType: ['file', 'folder', 'file_or_folder'].includes(f.inputType) ? f.inputType : 'file',
          optional: Boolean(f.optional),
          acceptedFormats: Array.isArray(f.acceptedFormats)
            ? f.acceptedFormats.map((e) => String(e).toLowerCase()).filter((e) => /^\.[a-z0-9]{1,8}$/.test(e))
            : [],
          destination: sanitizeRelativeSubpath(f.destination, ''),
          dropInto: sanitizeRelativeSubpath(f.dropInto, 'Game Files'),
          howProvided: ['folder', 'in_app_picker', 'command_line'].includes(f.howProvided)
            ? f.howProvided
            : 'folder',
          help: String(f.help || '').trim().slice(0, 220),
          shared: String(f.shared || '').trim().slice(0, 40),
          checkFile: sanitizeRelativeSubpath(f.checkFile, ''),
          expectedRegion: String(f.expectedRegion || 'any').slice(0, 32),
          expectedSerial: f.expectedSerial ? String(f.expectedSerial).slice(0, 32) : null,
          expectedHashes: Array.isArray(f.expectedHashes)
            ? f.expectedHashes
                .filter((h) => h && ['sha1', 'md5', 'sha256', 'crc32'].includes(h.algo) && /^[a-f0-9]+$/i.test(h.value || ''))
                .map((h) => ({ algo: h.algo, value: String(h.value).toLowerCase() }))
            : [],
        }))
    : base.requiredFiles;

  const firstRunSteps = Array.isArray(raw.firstRunSteps)
    ? raw.firstRunSteps.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 8)
    : base.firstRunSteps;

  const requestedStrategy = String(raw.installStrategy || base.installStrategy || 'place_files');
  const installStrategy = PORT_STRATEGIES.includes(requestedStrategy) ? requestedStrategy : 'place_files';
  const prepare = raw.prepare || base.prepare || null;

  return {
    ...base,
    planVersion: PLAN_SCHEMA_VERSION,
    title: String(raw.title || base.title).trim() || base.title,
    console: raw.console ? normalizeConsoleName(raw.console) : base.console,
    releaseTag,
    releaseAsset,
    downloadUrl,
    downloadDigest,
    downloadSize,
    installStrategy: prepare ? 'prepare_command' : installStrategy,
    assetInstallMode: raw.assetInstallMode || base.assetInstallMode || (downloadUrl ? detectAssetInstallMode(releaseAsset) : 'none'),
    family: String(raw.family || base.family || ''),
    recipeLabel: String(raw.recipeLabel || base.recipeLabel || ''),
    portableMarker: sanitizeRelativeSubpath(raw.portableMarker || base.portableMarker, ''),
    executableHint: sanitizeExecutableHint(raw.executableHint) || base.executableHint,
    launchArgs: sanitizeLaunchArgs(raw.launchArgs || base.launchArgs),
    launchEnv: sanitizeLaunchEnv(raw.launchEnv || base.launchEnv || {}),
    requiredRuntimes: Array.isArray(raw.requiredRuntimes)
      ? raw.requiredRuntimes.map(String)
      : Array.isArray(base.requiredRuntimes)
        ? base.requiredRuntimes
        : [],
    prepare,
    manifestConfig: Array.isArray(raw.manifestConfig)
      ? raw.manifestConfig
      : Array.isArray(base.manifestConfig)
        ? base.manifestConfig
        : [],
    manifestSettings: Array.isArray(raw.manifestSettings)
      ? raw.manifestSettings
      : Array.isArray(base.manifestSettings)
        ? base.manifestSettings
        : [],
    requiredFiles: hasExplicitRequiredFiles ? requiredFiles : base.requiredFiles,
    firstRunSteps: firstRunSteps.length > 0 ? firstRunSteps : base.firstRunSteps,
    modFolder: sanitizeRelativeSubpath(raw.modFolder, base.modFolder || 'mods'),
    modFormats: Array.isArray(raw.modFormats) && raw.modFormats.length ? raw.modFormats.map(String) : base.modFormats,
    saveHints: Array.isArray(raw.saveHints) ? raw.saveHints.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 5) : base.saveHints,
    source: raw.source || base.source,
  };
}

function getPlansCachePath(userDataDir = '') {
  return path.join(resolveUserDataDir(userDataDir), 'decomp-plans-cache.json');
}

function loadPlansCache(userDataDir = '') {
  try {
    const file = getPlansCachePath(userDataDir);
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function savePlanToCache(repoKey, tag, plan, userDataDir = '') {
  if (!repoKey) return;
  const cache = loadPlansCache(userDataDir);
  cache[`${repoKey}@${tag || 'latest'}`] = {
    savedAt: new Date().toISOString(),
    plan,
  };
  writeJsonAtomic(getPlansCachePath(userDataDir), cache);
}

function extractJsonObject(text = '') {
  const s = String(text || '');
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : s;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function defaultAiPlanInvoker(snapshot, heuristicPlan, settings) {
  const { streamAiChat, resolveAiConfig } = require('./aiClient');
  const cfg = resolveAiConfig(settings);
  if (!cfg.apiKey && cfg.protocol !== 'ollama') {
    throw new Error('AI API key belum dikonfigurasi.');
  }

  const assetList = (snapshot.releases || [])
    .slice(0, 2)
    .map((r) => `Release ${r.tag}: ${(r.assets || []).map((a) => `${a.name} (${a.size}B)`).join(', ')}`)
    .join('\n');

  const prompt = [
    `Analisis repositori port/decomp PC Windows berikut dan keluarkan HANYA 1 objek JSON valid tanpa markdown tambahan:`,
    `Repo: ${snapshot.ref?.repoUrl}`,
    `Deskripsi: ${snapshot.description || '-'}`,
    `Rilis:\n${assetList || '-'}`,
    `README (ringkas):\n${(snapshot.readme || '').slice(0, 6000)}`,
    `Schema JSON: {"title":string,"console":string,"releaseAsset":string,"executableHint":string,"modFolder":string,"saveHints":string[],"firstRunSteps":string[],"requiredFiles":[{"label":string,"kind":"game"|"bios"|"update"|"dlc"|"companion","acceptedFormats":string[],"dropInto":string,"howProvided":"folder"|"in_app_picker","expectedRegion":string}]}`,
  ].join('\n\n');

  let fullText = '';
  await streamAiChat({
    settings,
    systemPrompt: 'Kamu adalah analis konfigurasi PC Port/Decomp. Balas hanya dengan JSON valid.',
    messages: [{ role: 'user', content: prompt }],
    onDelta: (d) => {
      fullText += d;
    },
  });

  const parsed = extractJsonObject(fullText);
  if (!parsed) throw new Error('Respons AI tidak berisi JSON valid.');
  return { ...parsed, source: 'ai' };
}

async function analyzeDecompRepo({
  repoUrl,
  catalogItem = null,
  useAi = true,
  forceRefresh = false,
  settings = {},
  userDataDir = '',
  fetchImpl = fetch,
  aiInvoker = null,
} = {}) {
  const ref = parseForgeUrl(repoUrl || catalogItem?.repoUrl || '');
  if (!ref) {
    throw new Error('URL repositori tidak valid. Gunakan link HTTPS GitHub, GitLab, atau Codeberg.');
  }

  const snapshot = await fetchRepoSnapshot(ref, {
    token: settings.githubToken || '',
    forceRefresh: Boolean(forceRefresh),
    fetchImpl,
  });
  const latestTag = snapshot.releases?.[0]?.tag || catalogItem?.latestTag || 'latest';

  if (!forceRefresh) {
    const cache = loadPlansCache(userDataDir);
    const cached = cache[`${ref.key}@${latestTag}`];
    const hasMissingUrlDespiteReleases = Boolean(
      cached?.plan && !cached.plan.downloadUrl && (snapshot.releases || []).length > 0
    );
    const outdatedSchema = Boolean(cached?.plan && cached.plan.planVersion !== PLAN_SCHEMA_VERSION);
    const supersededByManifest = Boolean(
      cached?.plan && snapshot.recompManifest && cached.plan.source !== 'manifest' && !(useAi && cached.plan.source === 'ai' && cached.plan.downloadUrl)
    );
    if (
      cached?.plan &&
      !outdatedSchema &&
      !hasMissingUrlDespiteReleases &&
      !supersededByManifest &&
      (cached.plan.source === 'manifest' || !useAi || cached.plan.source === 'ai')
    ) {
      return {
        plan: cached.plan,
        snapshot,
        usedAi: cached.plan.source === 'ai',
        fromCache: true,
        rateLimited: Boolean(snapshot.rateLimited),
      };
    }
  }

  const heuristic = buildHeuristicPlan(snapshot, catalogItem);
  const manifestPlan = snapshot?.recompManifest
    ? buildPlanFromRecompManifest(snapshot.recompManifest, snapshot, heuristic, catalogItem)
    : null;
  let finalPlan = manifestPlan || heuristic;
  let usedAi = false;
  let aiFallbackReason = '';

  const canTryAi =
    !manifestPlan &&
    Boolean(useAi) &&
    Boolean(aiInvoker || settings.aiApiKey || settings.aiProtocol === 'ollama');

  if (canTryAi) {
    try {
      const rawAi = aiInvoker
        ? await aiInvoker(snapshot, heuristic, settings)
        : await defaultAiPlanInvoker(snapshot, heuristic, settings);
      finalPlan = validateSetupPlan({ ...rawAi, source: 'ai' }, snapshot, heuristic);
      usedAi = true;
    } catch (err) {
      aiFallbackReason = err?.message || 'AI analisis gagal';
      finalPlan = heuristic;
    }
  }

  if (finalPlan.downloadUrl || !snapshot.rateLimited) {
    savePlanToCache(ref.key, latestTag, finalPlan, userDataDir);
  }
  return {
    plan: finalPlan,
    snapshot,
    usedAi,
    aiFallbackReason,
    fromCache: false,
    rateLimited: Boolean(snapshot.rateLimited),
  };
}

module.exports = {
  PLAN_SCHEMA_VERSION,
  sanitizeRelativeSubpath,
  sanitizeExecutableHint,
  sanitizeLaunchArgs,
  resolveExeHintFromStart,
  extractManifestConfigAndSettings,
  extractManifestPrepare,
  buildHeuristicPlan,
  buildPlanFromRecompManifest,
  validateSetupPlan,
  loadPlansCache,
  savePlanToCache,
  analyzeDecompRepo,
};
