const fs = require('node:fs');
const path = require('node:path');
const { parseForgeUrl } = require('./forgeClient');
const { resolveUserDataDir, writeJsonAtomic } = require('./store');

const CATALOG_SCHEMA_VERSION = 5;
const METADATA_CACHE_SCHEMA_VERSION = 2;

const DEFAULT_CATALOG_URL =
  'https://raw.githubusercontent.com/Nazrin-Alfan/GameContainer/catalog/decomp-catalog.json';

const AWESOME_DECOMP_URL =
  'https://raw.githubusercontent.com/SubmitGame/awesome-decomp-games/main/data/games.json';
const AWESOME_DECOMP_RAW_BASE =
  'https://raw.githubusercontent.com/SubmitGame/awesome-decomp-games/main/';

const CATALOG_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const NON_GAME_REPO_SLUGS = new Set([
  'cemu-project/cemu',
  'azahar-emu/azahar',
  'azaharplus/azaharplus',
  'melonds-emu/melonds',
  'flyinghead/flycast',
  'bsnes-emu/bsnes',
  'sarah-walker-pcem/pcem',
  'scummvm/scummvm',
  'shonumi/gbe-plus',
  'dolphin-emu/dolphin',
  'libretro/retroarch',
  'ly05010419/macnativegames',
  'collapselauncher/collapse',
  'r2northstar/northstarlauncher',
  'crypto137/mhserveremu',
]);

function isNonGameCatalogEntry(item = null) {
  if (!item || typeof item !== 'object') return false;
  let owner = String(item.owner || '').trim().toLowerCase();
  let repo = String(item.repo || '').trim().toLowerCase();
  if ((!owner || !repo) && item.id) {
    const slugPart = String(item.id).toLowerCase().replace(/^[^:]+:/, '');
    const parts = slugPart.split('/').filter(Boolean);
    if (parts.length >= 2) {
      owner = parts[0];
      repo = parts[1];
    }
  }
  if ((!owner || !repo) && item.repoUrl) {
    const m = String(item.repoUrl).match(/https?:\/\/[^/]+\/([^/]+)\/([^/?#]+)/i);
    if (m) {
      owner = m[1].toLowerCase();
      repo = m[2].replace(/\.git$/i, '').toLowerCase();
    }
  }
  const slug = owner && repo ? `${owner}/${repo}` : '';
  if (slug && NON_GAME_REPO_SLUGS.has(slug)) return true;
  if (repo && /^awesome-/i.test(repo)) return true;
  return false;
}

const LIBRETRO_CONSOLE_REPOS = {
  'Nintendo 64': 'Nintendo_-_Nintendo_64',
  PlayStation: 'Sony_-_PlayStation',
  'PlayStation 2': 'Sony_-_PlayStation_2',
  'PlayStation Portable': 'Sony_-_PlayStation_Portable',
  GameCube: 'Nintendo_-_GameCube',
  Wii: 'Nintendo_-_Wii',
  SNES: 'Nintendo_-_Super_Nintendo_Entertainment_System',
  NES: 'Nintendo_-_Nintendo_Entertainment_System',
  'Game Boy Advance': 'Nintendo_-_Game_Boy_Advance',
  'Game Boy': 'Nintendo_-_Game_Boy',
  'Nintendo DS': 'Nintendo_-_Nintendo_DS',
  Dreamcast: 'Sega_-_Dreamcast',
  'Sega Saturn': 'Sega_-_Saturn',
  'Sega Genesis': 'Sega_-_Mega_Drive_-_Genesis',
};

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .trim();
}

function normalizeConsoleName(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return 'PC Port';
  if (/^(switch\s*2|ns2|nx2|nintendo\s*switch\s*2)$/i.test(s)) return 'Nintendo Switch 2';
  if (/^(switch|nx|nintendo\s*switch)$/i.test(s)) return 'Nintendo Switch';
  if (/^(wii\s*u|wiiu|nintendo\s*wii\s*u)$/i.test(s)) return 'Wii U';
  if (/^(wii|nintendo\s*wii)$/i.test(s)) return 'Wii';
  if (/^(ps1|psx|playstation\s*1|sony\s*playstation|playstation)$/i.test(s)) return 'PlayStation';
  if (/^(ps2|playstation\s*2|sony\s*playstation\s*2)$/i.test(s)) return 'PlayStation 2';
  if (/^(ps3|playstation\s*3|sony\s*playstation\s*3)$/i.test(s)) return 'PlayStation 3';
  if (/^(ps4|playstation\s*4|sony\s*playstation\s*4)$/i.test(s)) return 'PlayStation 4';
  if (/^(ps5|playstation\s*5|sony\s*playstation\s*5)$/i.test(s)) return 'PlayStation 5';
  if (/^(psp|playstation\s*portable)$/i.test(s)) return 'PlayStation Portable';
  if (/^(n64|nintendo\s*64)$/i.test(s)) return 'Nintendo 64';
  if (/^(gc|ngc|gamecube|nintendo\s*gamecube)$/i.test(s)) return 'GameCube';
  if (/^(snes|super\s*nintendo.*)$/i.test(s)) return 'SNES';
  if (/^(nes|famicom|nintendo\s*entertainment\s*system)$/i.test(s)) return 'NES';
  if (/^(gba|game\s*boy\s*advance)$/i.test(s)) return 'Game Boy Advance';
  if (/^(gb|gbc|game\s*boy(\s*color)?)$/i.test(s)) return 'Game Boy';
  if (/^(ds|nds|nintendo\s*ds)$/i.test(s)) return 'Nintendo DS';
  if (/^(3ds|n3ds|nintendo\s*3ds)$/i.test(s)) return 'Nintendo 3DS';
  if (/^(x360|xbla|xbox\s*360)$/i.test(s)) return 'Xbox 360';
  if (/^(xbone|xbox\s*one)$/i.test(s)) return 'Xbox One';
  if (/^(xsx|xbox\s*series.*)$/i.test(s)) return 'Xbox Series';
  if (/^(xbox|og\s*xbox|microsoft\s*xbox)$/i.test(s)) return 'Xbox';
  if (/^(dc|dreamcast|sega\s*dreamcast)$/i.test(s)) return 'Dreamcast';
  if (/^(saturn|sega\s*saturn)$/i.test(s)) return 'Sega Saturn';
  if (/^(md|genesis|megadrive|mega\s*drive|sega\s*genesis)$/i.test(s)) return 'Sega Genesis';
  if (/^32x$/i.test(s)) return 'Sega CD/32X';
  if (/^vb$/i.test(s)) return 'Virtual Boy';
  if (/^cdi$/i.test(s)) return 'CD-i';
  if (/^ami$/i.test(s)) return 'Amiga';
  if (/^sms$/i.test(s)) return 'Master System';
  if (/^msx$/i.test(s)) return 'MSX';
  if (/^arcade$/i.test(s)) return 'Arcade';
  if (/^(mobile|ios|j2me)$/i.test(s)) return 'Mobile';
  if (/^mac$/i.test(s)) return 'Mac';
  if (/^(dos|ms-dos|pc\s*\(ms-dos\))$/i.test(s)) return 'MS-DOS';
  if (/^(pc|pc\s*\(windows\)|windows)$/i.test(s)) return 'PC Port';
  return s;
}

function normalizePlatformNames(platforms) {
  if (!Array.isArray(platforms) || platforms.length === 0) return ['Windows'];
  const map = {
    windows: 'Windows',
    win: 'Windows',
    win32: 'Windows',
    win64: 'Windows',
    linux: 'Linux',
    macos: 'macOS',
    mac: 'macOS',
    darwin: 'macOS',
    osx: 'macOS',
    android: 'Android',
    switch: 'Switch',
  };
  return Array.from(
    new Set(
      platforms
        .map((p) => String(p || '').trim())
        .filter(Boolean)
        .map((p) => map[p.toLowerCase()] || p)
    )
  );
}

function defaultRomExtsForConsole(consoleName = '') {
  switch (normalizeConsoleName(consoleName)) {
    case 'Nintendo 64':
      return ['.z64', '.n64', '.v64'];
    case 'PlayStation':
      return ['.bin', '.cue', '.iso', '.chd'];
    case 'PlayStation 2':
      return ['.iso', '.chd', '.bin'];
    case 'PlayStation Portable':
      return ['.iso', '.cso'];
    case 'GameCube':
    case 'Wii':
      return ['.iso', '.gcm', '.rvz'];
    case 'Game Boy Advance':
      return ['.gba'];
    case 'Game Boy':
      return ['.gb', '.gbc'];
    case 'Nintendo DS':
      return ['.nds'];
    case 'NES':
      return ['.nes'];
    case 'SNES':
      return ['.sfc', '.smc'];
    case 'Nintendo Switch':
      return ['.nsp', '.xci'];
    case 'Nintendo Switch 2':
      return ['.nsp', '.xci', '.nup', '.nx', '.bin'];
    case 'Nintendo 3DS':
      return ['.3ds', '.cci', '.cxi', '.cia'];
    case 'Xbox 360':
      return ['.iso', '.xex'];
    case 'Atari 2600':
      return ['.a26', '.bin'];
    default:
      return [];
  }
}

function resolveLibretroBoxartUrl(consoleName, title) {
  const repo = LIBRETRO_CONSOLE_REPOS[normalizeConsoleName(consoleName)];
  const cleanTitle = String(title || '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .trim();
  if (!repo || !cleanTitle) return '';
  return `https://raw.githubusercontent.com/libretro-thumbnails/${repo}/master/Named_Boxarts/${encodeURIComponent(
    `${cleanTitle} (USA)`
  )}.png`;
}

function parsePortsDrHtml(html = '') {
  const results = [];
  const articleRe = /<article\b([^>]*)>([\s\S]*?)<\/article>/gi;
  for (const match of String(html || '').matchAll(articleRe)) {
    const attrs = match[1] || '';
    if (!/\bdata-port-card\b/i.test(attrs) && !/\bclass=["'][^"']*port-card[^"']*["']/i.test(attrs)) {
      continue;
    }
    const body = match[2] || '';

    const readAttr = (name) => {
      const m = attrs.match(new RegExp(`\\b${name}=["']([^"']*)["']`, 'i'));
      return m ? decodeHtmlEntities(m[1]) : '';
    };

    const anchors = [...body.matchAll(/<a\b([^>]*)href=["']([^"']+)["']([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => ({
      href: decodeHtmlEntities(m[2]),
      label: decodeHtmlEntities(m[4].replace(/<[^>]+>/g, '')),
    }));

    const repoAnchor =
      anchors.find((a) => /^repository$/i.test(a.label) && parseForgeUrl(a.href)) ||
      anchors.find((a) => !/\/releases\b/i.test(a.href) && parseForgeUrl(a.href)) ||
      anchors.find((a) => parseForgeUrl(a.href));
    const ref = repoAnchor ? parseForgeUrl(repoAnchor.href) : null;
    if (!ref) continue;

    let latestTag = readAttr('data-version') || '';
    if (!latestTag) {
      for (const a of anchors) {
        const tagMatch = a.href.match(/\/releases\/tag\/([^/?#]+)/i);
        if (tagMatch) {
          latestTag = decodeURIComponent(tagMatch[1]);
          break;
        }
      }
    }

    const hMatch = body.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
    const title = hMatch ? decodeHtmlEntities(hMatch[1].replace(/<[^>]+>/g, '')) : ref.repo;

    const projMatch =
      body.match(/class=["'][^"']*project[^"']*["'][^>]*>([\s\S]*?)<\/[^>]+>/i) ||
      body.match(/<\/h[1-4]>\s*<p\b[^>]*>([\s\S]*?)<\/p>/i);
    const project = projMatch ? decodeHtmlEntities(projMatch[1].replace(/<[^>]+>/g, '')) : '';

    const imgMatch = body.match(/<img\b[^>]*src=["']([^"']+)["']/i);
    const coverUrl = imgMatch && /^https:\/\//i.test(imgMatch[1]) ? decodeHtmlEntities(imgMatch[1]) : '';

    const rawConsole =
      readAttr('data-original-platform') || readAttr('data-console') || readAttr('data-system');
    const consoleName = normalizeConsoleName(rawConsole);

    const rawPlatforms = readAttr('data-platforms');
    const platforms = rawPlatforms
      ? normalizePlatformNames(rawPlatforms.split(/[|,]/))
      : ['Windows'];

    const updatedAt = readAttr('data-updated-at') || '';
    const aiAssisted = readAttr('data-ai-assisted') === 'true';

    results.push({
      id: ref.key,
      title: title || ref.repo,
      project: project || ref.repo,
      console: consoleName,
      portType: /recomp/i.test(project || ref.repo) ? 'static-recomp' : 'decompilation',
      repoHost: ref.host,
      owner: ref.owner,
      repo: ref.repo,
      repoUrl: ref.repoUrl,
      latestTag,
      platforms,
      coverUrl,
      screenshotUrl: '',
      description: project && project !== title ? `PC Port (${consoleName}) — ${project}` : '',
      developer: '',
      year: null,
      genre: '',
      stage: latestTag ? 'released' : 'development',
      quality: '',
      toolchain: '',
      stars: 0,
      forks: 0,
      score: 0,
      ratings: null,
      topPick: 0,
      releaseCount: latestTag ? 1 : 0,
      license: '',
      archived: false,
      inactive: false,
      features: aiAssisted ? ['ai-assisted'] : [],
      requires: '',
      website: '',
      videoUrl: '',
      playUrl: '',
      browserPlayable: false,
      updatedAt,
      sourceTags: ['portsdr'],
      romHints: {
        formats: defaultRomExtsForConsole(consoleName),
        region: 'any',
        serial: null,
      },
    });
  }
  return results;
}

function jsObjectLiteralToJson(src) {
  let out = '';
  let i = 0;
  let inStr = false;
  let quoteChar = '';
  while (i < src.length) {
    const ch = src[i];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < src.length) {
        out += src[i + 1];
        i += 2;
        continue;
      }
      if (ch === quoteChar) inStr = false;
      i += 1;
      continue;
    }

    if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inStr = true;
      quoteChar = ch;
      out += '"';
      i += 1;
      continue;
    }

    if (ch === ',') {
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j])) j += 1;
      if (src[j] === ']' || src[j] === '}') {
        i += 1;
        continue;
      }
    }

    if (/[A-Za-z_$]/.test(ch)) {
      const prevNonSpace = out.trimEnd().slice(-1);
      if (prevNonSpace === '{' || prevNonSpace === ',') {
        let j = i;
        while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j += 1;
        const word = src.slice(i, j);
        let k = j;
        while (k < src.length && /\s/.test(src[k])) k += 1;
        if (src[k] === ':') {
          out += `"${word}"`;
          i = j;
          continue;
        }
      }
    }

    out += ch;
    i += 1;
  }
  return out;
}

function parseArrayLiteralFromJs(jsText, varNames = []) {
  const text = String(jsText || '');
  let startIdx = -1;
  for (const name of varNames) {
    const re = new RegExp(`${name}\\s*=\\s*\\[`);
    const m = text.match(re);
    if (m) {
      startIdx = m.index + m[0].length - 1;
      break;
    }
  }
  if (startIdx < 0) {
    const idx = text.indexOf('[');
    if (idx < 0) return [];
    startIdx = idx;
  }

  let depth = 0;
  let inStr = false;
  let quote = '';
  let endIdx = -1;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (ch === quote) inStr = false;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = true;
      quote = ch;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) {
        endIdx = i;
        break;
      }
    }
  }
  if (endIdx < 0) return [];

  const literal = text.slice(startIdx, endIdx + 1);
  try {
    const jsonStr = jsObjectLiteralToJson(literal);
    const parsed = JSON.parse(jsonStr);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const PSX_SCREENSHOT_BASE =
  'https://raw.githubusercontent.com/alexbeavs-ps1-ports/psxrecomp-ports/main/screenshots/v0.2.0/';

function parsePsxRecompCatalogJs(jsText = '') {
  const arr = parseArrayLiteralFromJs(jsText, ['CATALOG_GAMES', 'window\\.CATALOG_GAMES']);
  const out = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const ref = parseForgeUrl(item.repository || item.repoUrl || item.repo || '');
    if (!ref) continue;
    const platforms = [];
    if (item.windows) platforms.push('Windows');
    if (item.linux) platforms.push('Linux');
    if (item.macosArm64 || item.macosX64) platforms.push('macOS');
    if (platforms.length === 0) platforms.push('Windows');

    let latestTag = String(item.version || '').trim();
    if (!latestTag && typeof item.windows === 'string') {
      const m = item.windows.match(/\/releases\/download\/([^/]+)\//i);
      if (m) latestTag = decodeURIComponent(m[1]);
    }

    const screenshots = Array.isArray(item.images)
      ? item.images
          .map((img) => {
            const rel = Array.isArray(img) ? img[0] : typeof img === 'string' ? img : '';
            if (!rel) return '';
            return /^https?:\/\//i.test(rel) ? rel : `${PSX_SCREENSHOT_BASE}${rel.replace(/^\/+/, '')}`;
          })
          .filter(Boolean)
      : [];

    const title = String(item.title || ref.repo).trim();
    const descParts = [
      'Port PS1 Recomp',
      item.region ? `Region ${item.region}` : '',
      item.serial ? `Serial ${item.serial}` : '',
      item.playersLabel || '',
      item.discs ? `${item.discs} disc` : '',
      item.bios ? `BIOS ${item.bios}` : '',
    ].filter(Boolean);

    out.push({
      id: ref.key,
      gameKey: item.game_key ? String(item.game_key).trim().toLowerCase() : '',
      title,
      project: ref.repo,
      console: 'PlayStation',
      portType: 'static-recomp',
      repoHost: ref.host,
      owner: ref.owner,
      repo: ref.repo,
      repoUrl: ref.repoUrl,
      latestTag,
      platforms,
      coverUrl: screenshots[0] || resolveLibretroBoxartUrl('PlayStation', title),
      screenshotUrl: screenshots[0] || '',
      description: descParts.join(' • '),
      developer: '',
      year: null,
      genre: 'PlayStation Recomp',
      stage: 'released',
      quality: '',
      toolchain: 'PSXRecomp',
      stars: 0,
      forks: 0,
      score: 0,
      ratings: null,
      topPick: 0,
      releaseCount: latestTag ? 1 : 0,
      license: '',
      archived: false,
      inactive: false,
      features: [],
      requires: item.bios ? `Membutuhkan disc PS1 (${item.serial || 'legal'}) & BIOS ${item.bios}` : '',
      website: 'https://alexbeavs-ps1-ports.github.io/psxrecomp-ports/',
      videoUrl: '',
      playUrl: '',
      browserPlayable: false,
      updatedAt: '',
      sourceTags: ['psxrecomp'],
      romHints: {
        formats: ['.bin', '.cue', '.iso'],
        region: String(item.region || 'any'),
        serial: item.serial ? String(item.serial).trim() : null,
      },
    });
  }
  return out;
}

function resolveRecompHavenCoverUrl(rawCover) {
  const c = String(rawCover || '').trim();
  if (!c) return '';
  if (/^https:\/\//i.test(c)) return c;
  if (/^http:\/\//i.test(c)) return `https://${c.slice(7)}`;
  return `https://recomphaven.com/${c.replace(/^\/+/, '')}`;
}

function parseRecompHavenJs(jsText = '') {
  const arr = parseArrayLiteralFromJs(jsText, ['RECOMPS', 'recomps', 'window\\.RECOMPS']);
  const out = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const ref = parseForgeUrl(item.repo || item.repository || item.repoUrl || item.url || '');
    if (!ref) continue;
    const consoleName = normalizeConsoleName(item.console || item.system || item.platform || 'PC Port');
    const title = String(item.title || item.name || ref.repo).trim();
    const coverUrl = resolveRecompHavenCoverUrl(item.cover);

    out.push({
      id: ref.key,
      gameKey: item.game_key ? String(item.game_key).trim().toLowerCase() : '',
      title,
      project: String(item.project || ref.repo).trim(),
      console: consoleName,
      portType: 'static-recomp',
      repoHost: ref.host,
      owner: ref.owner,
      repo: ref.repo,
      repoUrl: ref.repoUrl,
      latestTag: String(item.version || item.tag || '').trim(),
      platforms: normalizePlatformNames(item.platforms),
      coverUrl,
      screenshotUrl: '',
      description: String(item.summary || item.description || '').trim(),
      developer: String(item.developer || '').trim(),
      year: Number.isFinite(Number(item.year)) && Number(item.year) > 1970 ? Number(item.year) : null,
      genre: String(item.genre || '').trim(),
      stage: String(item.stage || '').trim(),
      quality: String(item.quality || '').trim(),
      toolchain: String(item.toolchain || '').trim(),
      stars: Number(item.stars) || 0,
      forks: 0,
      score: 0,
      ratings: null,
      topPick: 0,
      releaseCount: item.version ? 1 : 0,
      license: '',
      archived: false,
      inactive: item.stage === 'abandoned',
      features: Array.isArray(item.features) ? item.features.map(String) : [],
      requires: String(item.requires || '').trim(),
      website: typeof item.website === 'string' && /^https?:\/\//i.test(item.website) ? item.website : '',
      videoUrl: '',
      playUrl: '',
      browserPlayable: false,
      updatedAt: String(item.updated || item.versionDate || '').trim(),
      sourceTags: ['recomphaven'],
      romHints: {
        formats: defaultRomExtsForConsole(consoleName),
        region: 'any',
        serial: null,
      },
    });
  }
  return out;
}

function parseAwesomeDecompJson(doc = {}) {
  const list = Array.isArray(doc) ? doc : Array.isArray(doc?.games) ? doc.games : [];
  const out = [];
  for (const g of list) {
    if (!g || typeof g !== 'object') continue;
    if (g.type === 'tool' || g.link_ok === false) continue;

    const candidateUrl = g.url || (g.repo ? `https://github.com/${g.repo}` : '');
    const ref = parseForgeUrl(candidateUrl);
    if (!ref) continue;

    const consoleName = normalizeConsoleName(g.platform || 'PC Port');
    const title = String(g.title || ref.repo).trim();
    const screenshotUrl = g.screenshot
      ? /^https?:\/\//i.test(g.screenshot)
        ? g.screenshot
        : `${AWESOME_DECOMP_RAW_BASE}${String(g.screenshot).replace(/^\/+/, '')}`
      : '';
    const thumb =
      (typeof g.thumb_src === 'string' && /^https:\/\//i.test(g.thumb_src) && g.thumb_src) ||
      (typeof g.og_image === 'string' && /^https:\/\//i.test(g.og_image) && g.og_image) ||
      '';
    const coverUrl = screenshotUrl || thumb;
    const latestTag = String(g.release || '').trim();
    const releaseCount = Number(g.releases) || 0;
    const inactive = Boolean(g.inactive || g.archived);
    const playUrl = typeof g.play_url === 'string' && /^https:\/\//i.test(g.play_url) ? g.play_url : '';

    out.push({
      id: ref.key,
      gameKey: g.game_key ? String(g.game_key).trim().toLowerCase() : '',
      title,
      project: ref.repo,
      console: consoleName,
      portType: String(g.type || '').trim(),
      repoHost: ref.host,
      owner: ref.owner,
      repo: ref.repo,
      repoUrl: ref.repoUrl,
      latestTag,
      platforms: ['Windows'],
      coverUrl,
      screenshotUrl,
      description: String(g.note || g.description || '').trim(),
      developer: '',
      year: null,
      genre: '',
      stage: inactive ? 'inactive' : latestTag || releaseCount > 0 ? 'released' : 'development',
      quality: '',
      toolchain: '',
      stars: Number(g.stars) || 0,
      forks: Number(g.forks) || 0,
      score: Number(g.score) || 0,
      ratings: g.ratings && typeof g.ratings === 'object' ? g.ratings : null,
      topPick: Number(g.top_pick) || 0,
      releaseCount,
      license: g.license && g.license !== 'NOASSERTION' ? String(g.license) : '',
      archived: Boolean(g.archived),
      inactive,
      features: g.multiplayer ? ['multiplayer'] : [],
      requires: '',
      website: typeof g.homepage === 'string' && /^https?:\/\//i.test(g.homepage) ? g.homepage : '',
      videoUrl: typeof g.video === 'string' && /^https:\/\//i.test(g.video) ? g.video : '',
      playUrl,
      browserPlayable: Boolean(g.browser_playable && playUrl),
      updatedAt: String(g.release_date || g.last_commit || '').trim(),
      sourceTags: ['awesome-decomp'],
      romHints: {
        formats: defaultRomExtsForConsole(consoleName),
        region: 'any',
        serial: null,
      },
    });
  }
  return out;
}

function isCuratedCoverUrl(url = '') {
  return Boolean(url) && !String(url).includes('raw.githubusercontent.com/libretro-thumbnails/');
}

function mergeCatalogEntries(lists = []) {
  const map = new Map();
  for (const list of Array.isArray(lists) ? lists : []) {
    for (const raw of Array.isArray(list) ? list : []) {
      if (!raw || !raw.id || isNonGameCatalogEntry(raw)) continue;
      const key = String(raw.id).toLowerCase();
      const normConsole = normalizeConsoleName(raw.console);
      const normPlatforms = normalizePlatformNames(raw.platforms);
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          ...raw,
          id: key,
          console: normConsole,
          platforms: normPlatforms,
          sourceTags: Array.from(new Set(Array.isArray(raw.sourceTags) ? raw.sourceTags : [])),
        });
        continue;
      }

      const mergedTags = Array.from(
        new Set([...(existing.sourceTags || []), ...(Array.isArray(raw.sourceTags) ? raw.sourceTags : [])])
      );
      const mergedPlatforms = normalizePlatformNames([...(existing.platforms || []), ...normPlatforms]);

      let coverUrl = existing.coverUrl || '';
      if (!isCuratedCoverUrl(coverUrl) && isCuratedCoverUrl(raw.coverUrl)) {
        coverUrl = raw.coverUrl;
      } else if (!coverUrl) {
        coverUrl = raw.coverUrl || '';
      }

      const description =
        (raw.description || '').length > (existing.description || '').length
          ? raw.description
          : existing.description || raw.description || '';

      const topPick =
        existing.topPick > 0 && raw.topPick > 0
          ? Math.min(existing.topPick, raw.topPick)
          : existing.topPick || raw.topPick || 0;

      map.set(key, {
        ...existing,
        gameKey: existing.gameKey || raw.gameKey || '',
        title: (raw.title && raw.title.length > (existing.title || '').length ? raw.title : existing.title) || raw.title,
        project: existing.project || raw.project || '',
        console: existing.console !== 'PC Port' ? existing.console : normConsole,
        portType: existing.portType || raw.portType || '',
        latestTag: existing.latestTag || raw.latestTag || '',
        coverUrl,
        screenshotUrl: existing.screenshotUrl || raw.screenshotUrl || '',
        description,
        developer: existing.developer || raw.developer || '',
        year: existing.year || raw.year || null,
        genre: existing.genre && existing.genre !== 'PlayStation Recomp' ? existing.genre : raw.genre || existing.genre || '',
        stage: existing.stage === 'released' || raw.stage === 'released' ? 'released' : existing.stage || raw.stage || '',
        quality: existing.quality || raw.quality || '',
        toolchain: existing.toolchain || raw.toolchain || '',
        stars: Math.max(Number(existing.stars) || 0, Number(raw.stars) || 0),
        forks: Math.max(Number(existing.forks) || 0, Number(raw.forks) || 0),
        score: Math.max(Number(existing.score) || 0, Number(raw.score) || 0),
        ratings: existing.ratings || raw.ratings || null,
        topPick,
        releaseCount: Math.max(Number(existing.releaseCount) || 0, Number(raw.releaseCount) || 0),
        license: existing.license || raw.license || '',
        archived: Boolean(existing.archived || raw.archived),
        inactive: Boolean(existing.inactive && raw.inactive),
        features: Array.from(new Set([...(existing.features || []), ...(raw.features || [])])),
        requires: existing.requires || raw.requires || '',
        website: existing.website || raw.website || '',
        videoUrl: existing.videoUrl || raw.videoUrl || '',
        playUrl: existing.playUrl || raw.playUrl || '',
        browserPlayable: Boolean(existing.browserPlayable || raw.browserPlayable),
        updatedAt: existing.updatedAt || raw.updatedAt || '',
        platforms: mergedPlatforms,
        sourceTags: mergedTags,
        modHints: existing.modHints || raw.modHints || null,
        romHints: {
          formats: Array.from(
            new Set([...(existing.romHints?.formats || []), ...(raw.romHints?.formats || [])])
          ),
          region:
            existing.romHints?.region && existing.romHints.region !== 'any'
              ? existing.romHints.region
              : raw.romHints?.region || 'any',
          serial: existing.romHints?.serial || raw.romHints?.serial || null,
        },
      });
    }
  }

  return Array.from(map.values())
    .map((entry) => ({
      ...entry,
      coverUrl: entry.coverUrl || entry.screenshotUrl || resolveLibretroBoxartUrl(entry.console, entry.title),
    }))
    .sort((a, b) => {
      const ap = a.topPick > 0 ? a.topPick : 99999;
      const bp = b.topPick > 0 ? b.topPick : 99999;
      if (ap !== bp) return ap - bp;
      const aRel = a.latestTag ? 1 : 0;
      const bRel = b.latestTag ? 1 : 0;
      if (aRel !== bRel) return bRel - aRel;
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      if ((b.stars || 0) !== (a.stars || 0)) return (b.stars || 0) - (a.stars || 0);
      return String(a.title).localeCompare(String(b.title));
    });
}

function getCatalogCachePath(userDataDir = '') {
  return path.join(resolveUserDataDir(userDataDir), 'decomp-catalog-cache.json');
}

function loadCatalogCache(userDataDir = '') {
  try {
    const file = getCatalogCachePath(userDataDir);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || parsed.schemaVersion !== CATALOG_SCHEMA_VERSION || !Array.isArray(parsed.items)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function saveCatalogCache(doc, userDataDir = '') {
  writeJsonAtomic(getCatalogCachePath(userDataDir), doc);
}

async function fetchTextSafe(url, fetchImpl = fetch, timeoutMs = 18000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonSafe(url, fetchImpl = fetch, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLiveCommunityCatalog(fetchImpl = fetch) {
  const [portsRes, psxRes, havenRes, awesomeRes] = await Promise.allSettled([
    fetchTextSafe('https://portsdr.com/', fetchImpl),
    fetchTextSafe('https://alexbeavs-ps1-ports.github.io/psxrecomp-ports/catalog-data.js', fetchImpl),
    fetchTextSafe('https://recomphaven.com/data/recomps.js', fetchImpl),
    fetchJsonSafe(AWESOME_DECOMP_URL, fetchImpl),
  ]);

  const lists = [];
  if (portsRes.status === 'fulfilled') lists.push(parsePortsDrHtml(portsRes.value));
  if (psxRes.status === 'fulfilled') lists.push(parsePsxRecompCatalogJs(psxRes.value));
  if (havenRes.status === 'fulfilled') lists.push(parseRecompHavenJs(havenRes.value));
  if (awesomeRes.status === 'fulfilled') lists.push(parseAwesomeDecompJson(awesomeRes.value));

  return mergeCatalogEntries(lists);
}

async function getDecompCatalog({
  forceRefresh = false,
  catalogUrl = '',
  userDataDir = '',
  fetchImpl = fetch,
} = {}) {
  const cached = loadCatalogCache(userDataDir);
  if (!forceRefresh && cached && cached.updatedAt) {
    const age = Date.now() - Date.parse(cached.updatedAt);
    if (Number.isFinite(age) && age < CATALOG_CACHE_TTL_MS && cached.items.length > 0) {
      return { ...cached, fromCache: true, stale: false };
    }
  }

  const targetUrl = String(catalogUrl || '').trim() || DEFAULT_CATALOG_URL;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const reqHeaders = {};
    if (cached?.etag) reqHeaders['If-None-Match'] = cached.etag;
    if (cached?.lastModified) reqHeaders['If-Modified-Since'] = cached.lastModified;
    let res;
    try {
      res = await fetchImpl(targetUrl, {
        headers: Object.keys(reqHeaders).length > 0 ? reqHeaders : undefined,
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (res && res.status === 304 && cached && cached.items.length > 0) {
      const updatedDoc = {
        ...cached,
        updatedAt: new Date().toISOString(),
      };
      saveCatalogCache(updatedDoc, userDataDir);
      return { ...updatedDoc, fromCache: true, stale: false, notModified: true };
    }
    if (res && res.ok) {
      const json = await res.json();
      if (json && Array.isArray(json.items) && json.items.length > 0) {
        const doc = {
          schemaVersion: CATALOG_SCHEMA_VERSION,
          updatedAt: json.updatedAt || new Date().toISOString(),
          etag: res.headers?.get?.('etag') || '',
          lastModified: res.headers?.get?.('last-modified') || '',
          source: 'github-feed',
          items: json.items,
          gamesMeta: json.gamesMeta && typeof json.gamesMeta === 'object' ? json.gamesMeta : {},
        };
        saveCatalogCache(doc, userDataDir);
        return { ...doc, fromCache: false, stale: false };
      }
    }
  } catch {
    // Fall through to live community sources
  }

  try {
    const items = await fetchLiveCommunityCatalog(fetchImpl);
    if (items.length > 0) {
      const doc = {
        schemaVersion: CATALOG_SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
        source: 'live-fallback',
        items,
      };
      saveCatalogCache(doc, userDataDir);
      return { ...doc, fromCache: false, stale: false };
    }
  } catch {
    // Fall through to stale cache
  }

  if (cached && cached.items.length > 0) {
    return { ...cached, fromCache: true, stale: true };
  }

  return {
    schemaVersion: CATALOG_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    source: 'empty',
    items: [],
    fromCache: false,
    stale: false,
  };
}

const PORT_PAREN_HINT_RE =
  /\b(recomp|recompiled|decomp|decompilation|disassembly|port|ship of harkinian|2 ship 2 harkinian|harkinian|sm64|render96|coop|ex|nx|nx2|ns2|usa|europe|japan|pal|ntsc|n64|ps1|ps2|ps3|ps4|ps5|psx|psp|gc|gamecube|wii|wii\s*u|xbox|x360|xbla|switch|switch\s*2|snes|nes|gba|nds|3ds|pc|dos|web|wasm|remake|remastered|source|engine|hd|dx|virtual\s*console|native|builder|reborn|retuned|navi|relink|longshot|echora|hookshot|grapnel|heylisten|recompia|pokopia\s*recomp)\b/i;

const TRAILING_CONSOLE_PAREN_RE =
  /\((?:nintendo\s*)?(?:switch\s*2|switch|3ds|nds|n64|ps1|ps2|ps3|ps4|ps5|psp|xbla|xbox(?:\s*360)?|gamecube|wii(?:\s*u)?|snes|nes|gba|pc|dos|(?:19|20)\d{2})\)\s*$/i;

function inferConsoleFromEntry(raw = {}) {
  const norm = normalizeConsoleName(raw.console);
  if (norm && norm !== 'PC Port') return norm;
  const t = String(raw.title || '');
  if (/\((?:nintendo\s*)?switch\s*2\b/i.test(t)) return 'Nintendo Switch 2';
  if (/\((?:nintendo\s*)?switch\b/i.test(t)) return 'Nintendo Switch';
  if (/\((?:nintendo\s*)?3ds\b/i.test(t)) return 'Nintendo 3DS';
  if (/\((?:nintendo\s*)?nds\b/i.test(t)) return 'Nintendo DS';
  if (/\((?:nintendo\s*)?64|n64\b/i.test(t)) return 'Nintendo 64';
  if (/\((?:gamecube|ngc)\b/i.test(t)) return 'GameCube';
  if (/\(wii\s*u\b/i.test(t)) return 'Wii U';
  if (/\(wii\b/i.test(t)) return 'Wii';
  if (/\(ps5\b/i.test(t)) return 'PlayStation 5';
  if (/\(ps4\b/i.test(t)) return 'PlayStation 4';
  if (/\(ps3\b/i.test(t)) return 'PlayStation 3';
  if (/\(ps2\b/i.test(t)) return 'PlayStation 2';
  if (/\(psp\b/i.test(t)) return 'PlayStation Portable';
  if (/\((?:ps1|psx)\b/i.test(t)) return 'PlayStation';
  if (/\((?:xbla|xbox\s*360)\b/i.test(t)) return 'Xbox 360';
  if (/\(xbox\b/i.test(t)) return 'Xbox';
  return norm || 'PC Port';
}

function splitLastBalancedParens(str = '') {
  const s = String(str || '').trim();
  if (!s.endsWith(')')) return null;
  let depth = 0;
  let openIdx = -1;
  for (let i = s.length - 1; i >= 0; i -= 1) {
    if (s[i] === ')') depth += 1;
    else if (s[i] === '(') {
      depth -= 1;
      if (depth === 0) {
        openIdx = i;
        break;
      }
    }
  }
  if (openIdx <= 0) return null;
  return {
    outer: s.slice(0, openIdx).trim(),
    inner: s.slice(openIdx + 1, -1).trim(),
  };
}

function extractBaseGameTitle(rawTitle = '', project = '', repo = '') {
  let title = String(rawTitle || '').trim();
  if (!title) return String(project || repo || 'Unknown Game').trim();

  const projNorm = String(project || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const repoNorm = String(repo || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  for (let pass = 0; pass < 4; pass += 1) {
    const split = splitLastBalancedParens(title);
    if (!split) break;
    const { outer, inner } = split;
    const outerNorm = outer.toLowerCase().replace(/[^a-z0-9]/g, '');
    const innerNorm = inner.toLowerCase().replace(/[^a-z0-9]/g, '');

    const projOverlap =
      Boolean(projNorm && innerNorm && (innerNorm === projNorm || (innerNorm.length >= 4 && projNorm.includes(innerNorm)) || (projNorm.length >= 4 && innerNorm.includes(projNorm))));
    const repoOverlap =
      Boolean(repoNorm && innerNorm && (innerNorm === repoNorm || (innerNorm.length >= 4 && repoNorm.includes(innerNorm)) || (repoNorm.length >= 4 && innerNorm.includes(repoNorm))));

    if (
      projOverlap ||
      repoOverlap ||
      PORT_PAREN_HINT_RE.test(inner) ||
      /[()]/.test(inner) ||
      TRAILING_CONSOLE_PAREN_RE.test(outer)
    ) {
      title = outer;
    } else if (
      !/[()]/.test(outer) &&
      inner.length >= 3 &&
      !/^\d{4}$/.test(inner) &&
      !PORT_PAREN_HINT_RE.test(inner) &&
      (/^(?:ship of harkinian|2 ship 2 harkinian|sm64|render96)/i.test(outer) ||
        (projNorm && outerNorm && (outerNorm === projNorm || (projNorm.length >= 4 && outerNorm.includes(projNorm)))) ||
        (repoNorm && outerNorm && (outerNorm === repoNorm || (repoNorm.length >= 4 && outerNorm.includes(repoNorm)))))
    ) {
      title = inner;
    } else {
      break;
    }
  }

  // Strip trailing " - ProjectName" or " Recompiled / Recomp / PC Port / Decompilation"
  title = title
    .replace(/\s+[-–—]\s+(?:pc\s*port|static\s*recompilation|recomp(?:iled)?|decomp(?:ilation)?|disassembly)$/i, '')
    .replace(/\s+(?:static\s*recompilation|recompiled|recomp|pc\s*port|decompilation|disassembly)$/i, '')
    .trim();

  if (/^sm64(?:[\s\-_]*(?:ex|coop|pc|dx|plus|nx|port).*)$/i.test(title)) {
    return 'Super Mario 64';
  }

  return title || String(rawTitle || project || repo).trim();
}

const EDITION_BUCKET_MAP = {
  'Nintendo Switch 2': 'switch2',
  'Nintendo Switch': 'switch',
  'Nintendo 64': 'n64',
  'Nintendo 3DS': '3ds',
  'Nintendo DS': 'nds',
  GameCube: 'gc',
  Wii: 'wii',
  'Wii U': 'wiiu',
  SNES: 'snes',
  NES: 'nes',
  'Game Boy Advance': 'gba',
  'Game Boy': 'gb',
  PlayStation: 'ps1',
  'PlayStation 2': 'ps2',
  'PlayStation 3': 'ps3',
  'PlayStation 4': 'ps4',
  'PlayStation 5': 'ps5',
  'PlayStation Portable': 'psp',
  'Xbox 360': 'x360',
  'Xbox One': 'xbone',
  'Xbox Series': 'xseries',
  Xbox: 'xbox',
  Dreamcast: 'dc',
  'Sega Saturn': 'saturn',
  'Sega Genesis': 'genesis',
  Arcade: 'arcade',
  MSX: 'msx',
  Mobile: 'mobile',
  'MS-DOS': 'pc',
  'PC Port': 'pc',
};

function editionBucketForConsole(consoleName = '') {
  const norm = normalizeConsoleName(consoleName);
  if (EDITION_BUCKET_MAP[norm]) return EDITION_BUCKET_MAP[norm];
  const slug = norm.toLowerCase().replace(/[^a-z0-9]/g, '');
  return slug || 'pc';
}

function computeCanonicalGameKey(title = '') {
  let base = extractBaseGameTitle(title);
  base = base.replace(/^the\s+legend\s+of\s+zelda\s*:\s*/i, '');
  const norm = base
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');
  return norm || String(title || '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'unknown';
}

function computeGroupedGameKey(title = '', consoleName = '') {
  const titleKey = computeCanonicalGameKey(title);
  const bucket = editionBucketForConsole(consoleName);
  return `${titleKey}::${bucket}`;
}

function getGameMetadataCachePath(userDataDir = '') {
  return path.join(resolveUserDataDir(userDataDir), 'decomp-game-metadata-cache.json');
}

let metadataMemoryCache = null;
let metadataFlushTimer = null;

function readMetadataCacheFromDisk(userDataDir = '') {
  try {
    const file = getGameMetadataCachePath(userDataDir);
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed._schemaVersion !== METADATA_CACHE_SCHEMA_VERSION ||
      !parsed.entries ||
      typeof parsed.entries !== 'object'
    ) {
      return {};
    }
    return parsed.entries;
  } catch {
    return {};
  }
}

function loadDecompGameMetadataCache(userDataDir = '') {
  if (userDataDir) {
    return readMetadataCacheFromDisk(userDataDir);
  }
  if (!metadataMemoryCache) {
    metadataMemoryCache = readMetadataCacheFromDisk('');
  }
  return metadataMemoryCache;
}

function flushDecompGameMetadataCache(userDataDir = '') {
  if (metadataFlushTimer && !userDataDir) {
    clearTimeout(metadataFlushTimer);
    metadataFlushTimer = null;
  }
  const entries = userDataDir ? readMetadataCacheFromDisk(userDataDir) : metadataMemoryCache;
  if (!entries) return;
  writeJsonAtomic(getGameMetadataCachePath(userDataDir), {
    _schemaVersion: METADATA_CACHE_SCHEMA_VERSION,
    entries,
  });
}

function saveDecompGameMetadataEntry(gameKey, entry, userDataDir = '') {
  if (!gameKey || !entry) return null;
  const record = {
    ...entry,
    fetchedAt: entry.fetchedAt || new Date().toISOString(),
  };
  if (userDataDir) {
    const entries = readMetadataCacheFromDisk(userDataDir);
    entries[gameKey] = record;
    writeJsonAtomic(getGameMetadataCachePath(userDataDir), {
      _schemaVersion: METADATA_CACHE_SCHEMA_VERSION,
      entries,
    });
    return record;
  }
  const entries = loadDecompGameMetadataCache('');
  entries[gameKey] = record;
  if (metadataFlushTimer) clearTimeout(metadataFlushTimer);
  metadataFlushTimer = setTimeout(() => {
    flushDecompGameMetadataCache('');
  }, 400);
  if (typeof metadataFlushTimer.unref === 'function') metadataFlushTimer.unref();
  return record;
}

function normalizeTitleWords(title = '') {
  return String(title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function pickPreferredGroupTitle(currentTitle = '', candidateTitle = '') {
  if (!currentTitle) return candidateTitle;
  if (!candidateTitle || candidateTitle === currentTitle) return currentTitle;
  const curNorm = normalizeTitleWords(currentTitle);
  const candNorm = normalizeTitleWords(candidateTitle);
  if (candNorm.endsWith(` ${curNorm}`) || (candNorm.includes(curNorm) && candNorm.length > curNorm.length)) {
    return candidateTitle;
  }
  if (curNorm.endsWith(` ${candNorm}`) || (curNorm.includes(candNorm) && curNorm.length > candNorm.length)) {
    return currentTitle;
  }
  return candidateTitle.length < currentTitle.length && candidateTitle.length >= 3
    ? candidateTitle
    : currentTitle;
}

function mergeGroupInto(targetGrp, sourceGrp) {
  targetGrp.title = pickPreferredGroupTitle(targetGrp.title, sourceGrp.title);
  for (const c of sourceGrp.consoles) {
    targetGrp.consoles.add(c);
  }
  if (targetGrp.console === 'PC Port' && sourceGrp.console && sourceGrp.console !== 'PC Port') {
    targetGrp.console = sourceGrp.console;
  }
  for (const repo of sourceGrp.repos) {
    targetGrp.repos.push(repo);
  }
}

function scoreCatalogRepo(repo = {}) {
  let sc = 0;
  if (repo.topPick > 0) sc += 80 - Math.min(40, Number(repo.topPick) || 0);
  if (repo.latestTag || repo.stage === 'released' || (Number(repo.releaseCount) || 0) > 0) sc += 45;
  if (Array.isArray(repo.platforms) && repo.platforms.some((p) => /windows/i.test(String(p || '')))) sc += 15;
  const q = String(repo.quality || '').trim().toUpperCase();
  if (q === 'S') sc += 30;
  else if (q === 'A') sc += 20;
  else if (q === 'B') sc += 10;
  const stars = Number(repo.stars) || 0;
  if (stars > 0) sc += Math.min(35, Math.round(Math.log10(1 + stars) * 10));
  const rawScore = Number(repo.score) || 0;
  if (rawScore > 0) sc += Math.min(20, Math.round(rawScore * 4));
  if (repo.updatedAt) {
    const ageMs = Date.now() - Date.parse(repo.updatedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 180 * 86400000) sc += 12;
  }
  if (repo.archived) sc -= 60;
  if (repo.inactive) sc -= 40;
  return sc;
}

function scoreAndPickRecommendedRepo(repos = []) {
  const list = Array.isArray(repos) ? [...repos] : [];
  if (list.length === 0) return { recommendedRepoId: '', pickReasons: [], pickSummary: '' };
  list.sort((a, b) => {
    const sd = scoreCatalogRepo(b) - scoreCatalogRepo(a);
    if (sd !== 0) return sd;
    const ap = a.topPick > 0 ? a.topPick : 99999;
    const bp = b.topPick > 0 ? b.topPick : 99999;
    if (ap !== bp) return ap - bp;
    const aRel = a.latestTag ? 1 : 0;
    const bRel = b.latestTag ? 1 : 0;
    if (aRel !== bRel) return bRel - aRel;
    if ((b.stars || 0) !== (a.stars || 0)) return (b.stars || 0) - (a.stars || 0);
    return String(a.repo || a.title).localeCompare(String(b.repo || b.title));
  });

  const bestRepo = list[0];
  const pickReasons = [];
  if (bestRepo.latestTag || bestRepo.stage === 'released') {
    pickReasons.push('Rilis Windows siap pakai');
  }
  if (bestRepo.topPick > 0) {
    pickReasons.push('Pilihan utama komunitas');
  }
  const q = String(bestRepo.quality || '').trim().toUpperCase();
  if (q === 'S' || q === 'A') {
    pickReasons.push(`Rank ${q}`);
  }
  if ((Number(bestRepo.stars) || 0) >= 100) {
    pickReasons.push(`Populer (${Number(bestRepo.stars).toLocaleString('en-US')} ★)`);
  }
  if (bestRepo.updatedAt) {
    const ageMs = Date.now() - Date.parse(bestRepo.updatedAt);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 180 * 86400000) {
      pickReasons.push('Aktif diperbarui');
    }
  }
  const capped = pickReasons.slice(0, 4);
  return {
    recommendedRepoId: bestRepo?.id || '',
    pickReasons: capped,
    pickSummary: capped.join(' · '),
  };
}

function groupCatalogByGame(entries = [], metadataCache = {}, ciGamesMeta = {}) {
  const groups = new Map();

  // Pass 1: group strictly by canonical base title + edition console bucket (ignore polluted raw gameKey)
  for (const raw of Array.isArray(entries) ? entries : []) {
    if (!raw || !raw.id || isNonGameCatalogEntry(raw)) continue;
    const normConsole = inferConsoleFromEntry(raw);
    const cleanTitle = extractBaseGameTitle(raw.title, raw.project, raw.repo);
    const titleKey = computeCanonicalGameKey(cleanTitle);
    const bucket = editionBucketForConsole(normConsole);
    const groupKey = `${titleKey}::${bucket}`;

    let grp = groups.get(groupKey);
    if (!grp) {
      grp = {
        gameKey: groupKey,
        titleKey,
        bucket,
        title: cleanTitle,
        console: normConsole,
        consoles: new Set([normConsole]),
        repos: [],
      };
      groups.set(groupKey, grp);
    }

    grp.title = pickPreferredGroupTitle(grp.title, cleanTitle);
    if (normConsole) grp.consoles.add(normConsole);
    if (grp.console === 'PC Port' && normConsole !== 'PC Port') {
      grp.console = normConsole;
    }
    grp.repos.push(raw);
  }

  // Pass 2: merge generic 'pc' port bucket into concrete console bucket if titleKey has exactly 1 concrete console
  const byTitleKey = new Map();
  for (const grp of groups.values()) {
    if (!byTitleKey.has(grp.titleKey)) byTitleKey.set(grp.titleKey, []);
    byTitleKey.get(grp.titleKey).push(grp);
  }
  for (const list of byTitleKey.values()) {
    const pcGrp = list.find((g) => g.bucket === 'pc');
    const concrete = list.filter((g) => g.bucket !== 'pc');
    if (pcGrp && concrete.length === 1) {
      mergeGroupInto(concrete[0], pcGrp);
      groups.delete(pcGrp.gameKey);
    }
  }

  // Pass 3: on the same console bucket, merge short single-word aliases into the unique full title ending with it
  // (e.g. "Pokopia" -> "Pokémon Pokopia" on Nintendo Switch 2)
  const byBucket = new Map();
  for (const grp of groups.values()) {
    if (!byBucket.has(grp.bucket)) byBucket.set(grp.bucket, []);
    byBucket.get(grp.bucket).push(grp);
  }
  for (const bucketGroups of byBucket.values()) {
    const normalized = bucketGroups.map((g) => ({ grp: g, words: normalizeTitleWords(g.title) }));
    for (const itemA of normalized) {
      if (!groups.has(itemA.grp.gameKey)) continue;
      if (!itemA.words || itemA.words.includes(' ') || itemA.words.length < 5) continue;
      const targets = normalized.filter(
        (itemB) =>
          itemB.grp.gameKey !== itemA.grp.gameKey &&
          groups.has(itemB.grp.gameKey) &&
          itemB.words.includes(' ') &&
          itemB.words.endsWith(` ${itemA.words}`)
      );
      if (targets.length === 1) {
        mergeGroupInto(targets[0].grp, itemA.grp);
        groups.delete(itemA.grp.gameKey);
      }
    }
  }

  // Pass 4: merge groups on the same console bucket if cached metadata matched the exact same igdbId
  const byBucketAndIgdb = new Map();
  for (const grp of Array.from(groups.values())) {
    const cached = metadataCache?.[grp.gameKey] || ciGamesMeta?.[grp.gameKey];
    const igdbId = cached?.igdbId ? String(cached.igdbId) : '';
    if (!igdbId) continue;
    const key = `${grp.bucket}::${igdbId}`;
    const existing = byBucketAndIgdb.get(key);
    if (!existing) {
      byBucketAndIgdb.set(key, grp);
    } else if (existing.gameKey !== grp.gameKey) {
      mergeGroupInto(existing, grp);
      groups.delete(grp.gameKey);
    }
  }

  const result = [];
  for (const grp of groups.values()) {
    grp.repos.sort((a, b) => {
      const sd = scoreCatalogRepo(b) - scoreCatalogRepo(a);
      if (sd !== 0) return sd;
      const ap = a.topPick > 0 ? a.topPick : 99999;
      const bp = b.topPick > 0 ? b.topPick : 99999;
      if (ap !== bp) return ap - bp;
      const aRel = a.latestTag ? 1 : 0;
      const bRel = b.latestTag ? 1 : 0;
      if (aRel !== bRel) return bRel - aRel;
      if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
      if ((b.stars || 0) !== (a.stars || 0)) return (b.stars || 0) - (a.stars || 0);
      return String(a.repo || a.title).localeCompare(String(b.repo || b.title));
    });

    const primary = grp.repos[0];
    const pickInfo = scoreAndPickRecommendedRepo(grp.repos);
    const cachedMeta = metadataCache?.[grp.gameKey] || null;
    const ciMeta = ciGamesMeta?.[grp.gameKey] || null;
    const effectiveMeta = cachedMeta || ciMeta;

    const topPick = grp.repos.reduce(
      (min, r) => (r.topPick > 0 && (min === 0 || r.topPick < min) ? r.topPick : min),
      0
    );
    const maxScore = grp.repos.reduce((m, r) => Math.max(m, Number(r.score) || 0), 0);
    const maxStars = grp.repos.reduce((m, r) => Math.max(m, Number(r.stars) || 0), 0);
    const hasRelease = grp.repos.some((r) => Boolean(r.latestTag || r.stage === 'released'));
    const browserPlayable = grp.repos.some((r) => Boolean(r.browserPlayable && r.playUrl));
    const portTypes = Array.from(new Set(grp.repos.map((r) => r.portType).filter(Boolean)));
    const bestUpdatedAt = grp.repos
      .map((r) => r.updatedAt || '')
      .filter(Boolean)
      .sort()
      .pop() || '';

    const curatedRepoCover =
      grp.repos.find((r) => isCuratedCoverUrl(r.coverUrl))?.coverUrl ||
      grp.repos.find((r) => r.screenshotUrl)?.screenshotUrl ||
      primary.coverUrl ||
      '';

    const fallbackMetadata = {
      genres: Array.from(
        new Set(grp.repos.map((r) => r.genre).filter(Boolean).concat(grp.console ? [grp.console] : []))
      ),
      rating: null,
      released: grp.repos.find((r) => r.year)?.year ? String(grp.repos.find((r) => r.year).year) : '',
      description: grp.repos.find((r) => r.description)?.description || '',
      screenshots: grp.repos.map((r) => r.screenshotUrl).filter(Boolean).slice(0, 6),
      trailerUrl: grp.repos.find((r) => r.videoUrl)?.videoUrl || '',
    };

    const apiMeta = effectiveMeta?.metadata || null;
    const displayName = effectiveMeta?.matchedName || effectiveMeta?.title || grp.title;

    result.push({
      gameKey: grp.gameKey,
      baseTitle: grp.title,
      title: displayName,
      igdbId: effectiveMeta?.igdbId || '',
      console: grp.console,
      consoles: Array.from(grp.consoles),
      cover: effectiveMeta?.cover || effectiveMeta?.coverUrl || '',
      hero: effectiveMeta?.hero || effectiveMeta?.heroUrl || '',
      logo: effectiveMeta?.logo || '',
      fallbackCoverUrl: curatedRepoCover,
      metadata: apiMeta
        ? {
            ...fallbackMetadata,
            ...apiMeta,
            genres: apiMeta.genres?.length ? apiMeta.genres : fallbackMetadata.genres,
            description: apiMeta.description || fallbackMetadata.description,
            screenshots: apiMeta.screenshots?.length ? apiMeta.screenshots : fallbackMetadata.screenshots,
            trailerUrl: apiMeta.trailerUrl || fallbackMetadata.trailerUrl,
          }
        : fallbackMetadata,
      apiMetaFetched: Boolean(effectiveMeta),
      bestTag: primary.latestTag || '',
      topPick,
      score: maxScore,
      stars: maxStars,
      hasRelease,
      browserPlayable,
      portTypes,
      updatedAt: bestUpdatedAt,
      repoCount: grp.repos.length,
      recommendedRepoId: pickInfo.recommendedRepoId,
      pickReasons: pickInfo.pickReasons,
      pickSummary: pickInfo.pickSummary,
      repos: grp.repos,
    });
  }

  return result.sort((a, b) => {
    const ap = a.topPick > 0 ? a.topPick : 99999;
    const bp = b.topPick > 0 ? b.topPick : 99999;
    if (ap !== bp) return ap - bp;
    if (a.hasRelease !== b.hasRelease) return (b.hasRelease ? 1 : 0) - (a.hasRelease ? 1 : 0);
    if ((b.score || 0) !== (a.score || 0)) return (b.score || 0) - (a.score || 0);
    if ((b.stars || 0) !== (a.stars || 0)) return (b.stars || 0) - (a.stars || 0);
    return String(a.title).localeCompare(String(b.title));
  });
}

module.exports = {
  CATALOG_SCHEMA_VERSION,
  METADATA_CACHE_SCHEMA_VERSION,
  DEFAULT_CATALOG_URL,
  AWESOME_DECOMP_URL,
  normalizeConsoleName,
  inferConsoleFromEntry,
  editionBucketForConsole,
  defaultRomExtsForConsole,
  resolveLibretroBoxartUrl,
  extractBaseGameTitle,
  computeCanonicalGameKey,
  computeGroupedGameKey,
  parsePortsDrHtml,
  parsePsxRecompCatalogJs,
  parseRecompHavenJs,
  parseAwesomeDecompJson,
  isNonGameCatalogEntry,
  mergeCatalogEntries,
  scoreAndPickRecommendedRepo,
  groupCatalogByGame,
  loadCatalogCache,
  saveCatalogCache,
  loadDecompGameMetadataCache,
  saveDecompGameMetadataEntry,
  flushDecompGameMetadataCache,
  fetchLiveCommunityCatalog,
  getDecompCatalog,
};
