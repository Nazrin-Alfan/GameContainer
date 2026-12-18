const fs = require('node:fs');
const path = require('node:path');

const PORT_STRATEGIES = Object.freeze([
  'manual',
  'prepare_command',
  'place_files',
  'in_app_wizard',
  'standalone',
  'windows_installer',
  'manual_external',
  'browser_only',
]);

const STANDALONE_REPO_KEYS = new Set([
  'openttd/openttd',
  'warzone2100/warzone2100',
  'cleverraven/cataclysm-dda',
  'ppy/osu',
  'space-wizards/space-station-14',
  'funkincrew/funkin',
  'pixelguys/cubyz',
  'freedoom/freedoom',
  'flareteam/flare-game',
  'doukutsu-rs/doukutsu-rs',
  'cxong/cdogs-sdl',
  'unvanquished/unvanquished',
  'opensoldat/opensoldat',
  'triplea-game/triplea',
  'openra/openra',
  'supertuxkart/stk-code',
  'luanti-org/luanti',
  'minetest/minetest',
  'endless-sky/endless-sky',
  '0ad/0ad',
  'veloren/veloren',
  'anuken/mindustry',
  'ipodtouch0218/nsmb-mariovsluigi',
  'sfttech/openage',
  'terrycavanagh/vvvvvv',
]);

function resolveRepoOwnerAndSlug(snapshot = null, catalogItem = null) {
  const rawKey = String(snapshot?.ref?.key || catalogItem?.id || '').toLowerCase();
  let owner = String(snapshot?.ref?.owner || catalogItem?.owner || '').trim().toLowerCase();
  let repo = String(snapshot?.ref?.repo || catalogItem?.repo || '').trim().toLowerCase();
  if (!owner || !repo) {
    const parts = rawKey.replace(/^[^:]+:/, '').split('/').filter(Boolean);
    if (parts.length >= 2) [owner, repo] = parts;
  }
  if (!owner || !repo) {
    const m = String(snapshot?.ref?.repoUrl || catalogItem?.repoUrl || '').match(/https?:\/\/[^/]+\/([^/]+)\/([^/?#]+)/i);
    if (m) {
      owner = m[1].toLowerCase();
      repo = m[2].replace(/\.git$/i, '').toLowerCase();
    }
  }
  return { owner, repo, slug: owner && repo ? `${owner}/${repo}` : '' };
}

function detectAssetInstallMode(assetName = '') {
  const name = String(assetName || '').trim().toLowerCase();
  if (!name) return 'none';
  if (/\.(zip|7z|rar|tar\.gz|tgz|tar\.xz|tar\.bz2)$/i.test(name)) return 'archive';
  if (/\.msi$/i.test(name)) return 'msi_installer';
  if (/\.exe$/i.test(name)) {
    return /(?:^|[-_. ])(setup|install|installer|nsis|inno)(?:$|[-_.0-9 ])/i.test(name)
      ? 'exe_installer'
      : 'portable_exe';
  }
  return 'none';
}

/**
 * Matches only broad toolchain/family conventions (never per-game hardcodes).
 */
function matchBuiltInRecipe(snapshot = null, catalogItem = null) {
  const { owner, repo, slug } = resolveRepoOwnerAndSlug(snapshot, catalogItem);
  const toolchain = String(catalogItem?.toolchain || '').trim().toLowerCase();
  const sourceTags = Array.isArray(catalogItem?.sourceTags) ? catalogItem.sourceTags : [];

  if (slug && STANDALONE_REPO_KEYS.has(slug)) {
    return {
      family: 'standalone',
      recipeLabel: 'Game Standalone (Tanpa ROM)',
      installStrategy: 'standalone',
      requiredFiles: [],
    };
  }

  if (owner === 'harbourmasters' || /^(shipwright|2ship2harkinian|starship|spaghettikart)$/i.test(repo)) {
    return {
      family: 'harbourmasters',
      recipeLabel: 'HarbourMasters (Mode Portabel)',
      installStrategy: 'place_files',
      launchEnv: { SHIP_HOME: '{install}' },
      modFolder: 'mods',
      requiredFiles: [
        {
          id: 'game',
          label: 'ROM Nintendo 64 (.z64 / .n64 / .v64)',
          kind: 'game',
          inputType: 'file',
          acceptedFormats: ['.z64', '.n64', '.v64'],
          dropInto: '.',
          howProvided: 'folder',
          optional: true,
          expectedRegion: catalogItem?.romHints?.region || 'any',
          expectedSerial: catalogItem?.romHints?.serial || null,
          expectedHashes: [],
          help: 'Diletakkan langsung di folder port; SHIP_HOME diatur otomatis ke folder ini.',
        },
      ],
    };
  }

  if (
    ['zelda64recomp/zelda64recomp', 'banjorecomp/banjorecomp', 'hedge-dev/unleashedrecomp', 'sonicnext-dev/marathonrecomp'].includes(slug) ||
    ['n64recomp', 'xenonrecomp', 'rexglue'].includes(toolchain)
  ) {
    return {
      family: toolchain || 'recomp-wizard',
      recipeLabel: 'Wizard Bawaan Port + Mode Portabel',
      installStrategy: 'in_app_wizard',
      portableMarker: 'portable.txt',
      modFolder: 'mods',
      requiredFiles: [],
    };
  }

  if (toolchain === 'psxrecomp' || sourceTags.includes('psxrecomp')) {
    return {
      family: 'psxrecomp',
      recipeLabel: 'PSXRecomp (PlayStation)',
      installStrategy: 'place_files',
      modFolder: 'mods',
      requiredFiles: [
        {
          id: 'game',
          label: 'Disc PS1 (.cue / .bin / .chd / .iso)',
          kind: 'game',
          inputType: 'file',
          acceptedFormats: ['.cue', '.bin', '.chd', '.iso'],
          dropInto: '.',
          howProvided: 'folder',
          optional: true,
          expectedRegion: catalogItem?.romHints?.region || 'any',
          expectedSerial: catalogItem?.romHints?.serial || null,
          expectedHashes: [],
          help: 'Opsional: salin disc ke root port atau atur setelah terpasang.',
        },
      ],
    };
  }

  return null;
}

/**
 * Shallow post-extraction scan (depth <= 2) for recomplauncher.json or portable/env markers.
 */
function inspectExtractedPort(installDir) {
  const result = {
    diskManifestPath: '',
    diskManifest: null,
    family: '',
    portableMarker: '',
    launchEnv: {},
    defaultDropInto: '',
  };
  if (!installDir || !fs.existsSync(installDir)) return result;

  const fileNamesLower = new Map();
  let manifestPath = '';

  const visit = (dir, depth) => {
    if (depth > 2) return;
    let ents;
    try {
      ents = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of ents) {
      const full = path.join(dir, ent.name);
      const lower = ent.name.toLowerCase();
      if (ent.isFile()) {
        if (!fileNamesLower.has(lower)) fileNamesLower.set(lower, full);
        if (lower === 'recomplauncher.json' && depth <= 1 && !manifestPath) manifestPath = full;
      } else if (ent.isDirectory() && depth < 2 && !['versions', 'mods', '.unrendered-staging'].includes(lower)) {
        visit(full, depth + 1);
      }
    }
  };
  visit(installDir, 0);

  if (manifestPath) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        result.diskManifestPath = manifestPath;
        result.diskManifest = parsed;
      }
    } catch {}
  }

  const names = Array.from(fileNamesLower.keys());
  if (names.some((n) => ['soh.exe', '2s2h.exe', 'starship.exe', 'spaghettikart.exe'].includes(n))) {
    result.family = 'harbourmasters';
    result.launchEnv = { SHIP_HOME: '{install}' };
    result.defaultDropInto = '.';
  } else if (
    names.some((n) => /recompiled\.exe$/i.test(n)) &&
    (fileNamesLower.has('recompcontrollerdb.txt') || names.some((n) => n.includes('rt64')))
  ) {
    result.family = 'n64recomp';
    result.portableMarker = 'portable.txt';
    result.defaultDropInto = '.';
  } else if (names.some((n) => ['unleashedrecomp.exe', 'marathonrecomp.exe'].includes(n))) {
    result.family = 'xenonrecomp';
    result.portableMarker = 'portable.txt';
  }

  return result;
}

module.exports = {
  PORT_STRATEGIES,
  STANDALONE_REPO_KEYS,
  detectAssetInstallMode,
  matchBuiltInRecipe,
  inspectExtractedPort,
};
