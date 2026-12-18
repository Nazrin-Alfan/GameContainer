const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app } = require('electron');
const {
  normalizeGameName,
  inferGameNameFromPath,
  isGoodTitleMatch,
  scoreMetadataCandidate,
  pickBestRawgTrailer,
  extractRawgScreenshots,
  stripEditionSuffixes,
  pickBestYouTubeTrailerFromHtml,
  buildIgdbImageUrl,
  parseIgdbGamePayload,
  resolveSafeCoverPath,
} = require('./utils');

function getCoversDir() {
  const dir = path.join(app.getPath('userData'), 'covers');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getPreviewCoversDir(userDataDir = '') {
  const base = userDataDir || app.getPath('userData');
  const dir = path.join(base, 'covers-cache');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function prunePreviewCoversLru(maxBytes = 100 * 1024 * 1024, dirOverride = '') {
  const dir = dirOverride || getPreviewCoversDir();
  let ents;
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  const files = [];
  let totalBytes = 0;
  for (const ent of ents) {
    if (!ent.isFile()) continue;
    const full = path.join(dir, ent.name);
    try {
      const st = fs.statSync(full);
      files.push({ full, size: st.size, mtimeMs: st.mtimeMs });
      totalBytes += st.size;
    } catch {}
  }
  if (totalBytes <= maxBytes) return 0;
  files.sort((a, b) => a.mtimeMs - b.mtimeMs);
  let removed = 0;
  for (const f of files) {
    if (totalBytes <= maxBytes) break;
    try {
      fs.unlinkSync(f.full);
      totalBytes -= f.size;
      removed += 1;
    } catch {}
  }
  return removed;
}

function inferImageExtension(contentType = '', urlOrPath = '') {
  const ct = String(contentType).toLowerCase();
  if (ct.includes('png')) return '.png';
  if (ct.includes('webp')) return '.webp';
  if (ct.includes('jpeg') || ct.includes('jpg')) return '.jpg';
  const ext = path.extname(urlOrPath.split('?')[0]).toLowerCase();
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
    return ext === '.jpeg' ? '.jpg' : ext;
  }
  return '.jpg';
}

function sanitizePrefix(prefix) {
  return String(prefix || 'cover').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'cover';
}

function stripHtml(str = '') {
  return String(str)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const DEFAULT_FETCH_HEADERS = {
  'User-Agent': 'GameContainer/2.0 (desktop game launcher)',
};

async function fetchImageBufferToDir(url, destDir, prefix = 'cover', uriBase = 'gamecover://media') {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('gamecover://')) return url;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(url, { headers: DEFAULT_FETCH_HEADERS, signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (contentType && !contentType.toLowerCase().startsWith('image/')) {
      return null;
    }

    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length < 256) return null;

    const ext = inferImageExtension(contentType, url);
    const filename = `${sanitizePrefix(prefix)}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    fs.writeFileSync(path.join(destDir, filename), buffer);
    return `${uriBase}/${filename}`;
  } catch {
    return null;
  }
}

async function cacheCoverFromUrl(url, prefix = 'cover') {
  return fetchImageBufferToDir(url, getCoversDir(), prefix, 'gamecover://media');
}

async function cachePreviewCoverFromUrl(url, prefix = 'cover') {
  const previewDir = getPreviewCoversDir();
  const uri = await fetchImageBufferToDir(url, previewDir, prefix, 'gamecover://preview');
  if (uri) prunePreviewCoversLru(100 * 1024 * 1024, previewDir);
  return uri;
}

function promotePreviewCoverToPermanent(coverUri = '') {
  const raw = String(coverUri || '').trim();
  if (!raw.startsWith('gamecover://preview/')) return raw;
  try {
    const url = new URL(raw);
    const relName = url.pathname.replace(/^\/+/, '');
    const srcPath = resolveSafeCoverPath(getPreviewCoversDir(), relName);
    if (!srcPath || !fs.existsSync(srcPath)) return '';
    const dstPath = path.join(getCoversDir(), path.basename(srcPath));
    if (!fs.existsSync(dstPath)) {
      fs.copyFileSync(srcPath, dstPath);
    }
    return `gamecover://media/${path.basename(dstPath)}`;
  } catch {
    return '';
  }
}

function cacheCoverFromFile(srcPath, prefix = 'cover') {
  if (!srcPath || !fs.existsSync(srcPath)) return null;
  try {
    const ext = inferImageExtension('', srcPath);
    const filename = `${sanitizePrefix(prefix)}-${crypto.randomUUID().slice(0, 8)}${ext}`;
    fs.copyFileSync(srcPath, path.join(getCoversDir(), filename));
    return `gamecover://media/${filename}`;
  } catch {
    return null;
  }
}

const STEAM_ASSET_BASE = 'https://shared.fastly.steamstatic.com/store_item_assets/';

function buildSteamAssetUrl(assets, field) {
  if (!assets || !assets.asset_url_format || !assets[field]) return '';
  const rel = assets.asset_url_format.replace('${FILENAME}', assets[field]);
  return `${STEAM_ASSET_BASE}${rel}`;
}

async function fetchSteamAssetsBatch(appIds = []) {
  const cleanIds = Array.from(new Set(appIds.map((id) => Number(id)).filter((n) => Number.isFinite(n) && n > 0)));
  const map = new Map();
  if (cleanIds.length === 0) return map;

  const input = JSON.stringify({
    ids: cleanIds.map((appid) => ({ appid })),
    context: { language: 'english', country_code: 'US' },
    data_request: { include_assets: true, include_screenshots: true },
  });

  const json = await fetchJsonWithTimeout(
    `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(input)}`
  );

  for (const item of json?.response?.store_items || []) {
    if (!item?.appid || !item.assets) continue;
    const a = item.assets;
    const poster = buildSteamAssetUrl(a, 'library_capsule_2x') || buildSteamAssetUrl(a, 'library_capsule');
    const posterThumb = buildSteamAssetUrl(a, 'library_capsule') || poster;
    const header =
      buildSteamAssetUrl(a, 'header_2x') ||
      buildSteamAssetUrl(a, 'header') ||
      buildSteamAssetUrl(a, 'main_capsule_2x') ||
      buildSteamAssetUrl(a, 'main_capsule');
    const hero =
      buildSteamAssetUrl(a, 'library_hero_2x') ||
      buildSteamAssetUrl(a, 'library_hero') ||
      buildSteamAssetUrl(a, 'raw_page_background') ||
      header;
    const heroThumb =
      buildSteamAssetUrl(a, 'library_hero') ||
      header ||
      hero;
    const logo =
      buildSteamAssetUrl(a, 'library_logo_2x') ||
      buildSteamAssetUrl(a, 'library_logo') ||
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${item.appid}/logo.png`;
    const screenshots = (item.screenshots?.all_ages_screenshots || [])
      .slice(0, 6)
      .map((s) => (s?.filename ? `${STEAM_ASSET_BASE}${s.filename}` : ''))
      .filter(Boolean);

    map.set(String(item.appid), {
      poster,
      posterThumb,
      header,
      hero,
      heroThumb,
      logo,
      screenshots,
    });
  }

  return map;
}

async function fetchSteamAppDetails(appId) {
  if (!appId) return null;
  const [data, assetsMap] = await Promise.all([
    fetchJsonWithTimeout(
      `https://store.steampowered.com/api/appdetails?appids=${encodeURIComponent(appId)}&l=english`
    ),
    fetchSteamAssetsBatch([appId]),
  ]);

  const entry = data && data[String(appId)];
  const assets = assetsMap.get(String(appId));
  if ((!entry || !entry.success || !entry.data) && !assets) return null;

  const info = entry?.data || {};
  const genres = Array.isArray(info.genres)
    ? info.genres.map((g) => g.description).filter(Boolean)
    : [];
  const rating =
    info.metacritic && typeof info.metacritic.score === 'number'
      ? Number((info.metacritic.score / 20).toFixed(1))
      : null;
  const released = info.release_date?.date || '';
  const description = stripHtml(info.short_description || '').slice(0, 600);
  const screenshots = Array.isArray(info.screenshots) && info.screenshots.length > 0
    ? info.screenshots.slice(0, 6).map((s) => s.path_full).filter(Boolean)
    : assets?.screenshots || [];
  const trailerUrl = pickBestOfficialTrailer(info.movies);
  const steamCategoryIds = Array.isArray(info.categories)
    ? info.categories.map((c) => Number(c?.id)).filter((n) => Number.isFinite(n))
    : [];
  const steamDrmNotice = stripHtml(info.drm_notice || '').slice(0, 300);
  const steamAccountNotice = stripHtml(info.ext_user_account_notice || '').slice(0, 300);

  return {
    appId: String(appId),
    officialName: info.name || '',
    coverUrl:
      assets?.poster ||
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900_2x.jpg`,
    fallbackCoverUrl:
      assets?.header ||
      info.header_image ||
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`,
    heroUrl:
      assets?.hero ||
      assets?.header ||
      info.header_image ||
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_hero.jpg`,
    logoUrl:
      assets?.logo ||
      `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/logo.png`,
    metadata: {
      genres,
      rating,
      released,
      description,
      screenshots,
      trailerUrl,
      storeSignals: {
        steamCategoryIds,
        steamDrmNotice,
        steamAccountNotice,
      },
    },
  };
}

async function fetchSteamMetadataByName(gameName) {
  const query = normalizeGameName(gameName);
  if (!query || query.length < 2) return null;

  const searchSteam = async (term) => {
    const data = await fetchJsonWithTimeout(
      `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=US`
    );
    return Array.isArray(data?.items) ? data.items : [];
  };

  const items = await searchSteam(query);
  let match =
    items.find((it) => it.type === 'app' && isGoodTitleMatch(query, it.name)) ||
    items.find((it) => isGoodTitleMatch(query, it.name));

  if (!match) {
    const stripped = stripEditionSuffixes(query);
    if (stripped && stripped.length >= 3 && stripped.toLowerCase() !== query.toLowerCase()) {
      const relaxedItems = await searchSteam(stripped);
      const longTokens = stripped
        .toLowerCase()
        .split(/\s+/)
        .filter((t) => t.length >= 5);
      match =
        relaxedItems.find((it) => it.type === 'app' && isGoodTitleMatch(stripped, it.name)) ||
        relaxedItems.find((it) => isGoodTitleMatch(stripped, it.name)) ||
        (longTokens.length > 0
          ? relaxedItems.find((it) => {
              if (it.type !== 'app' || !it.name) return false;
              const low = it.name.toLowerCase();
              if (/\b(soundtrack|upgrade|dlc|bundle|vr|demo)\b/i.test(low)) return false;
              const words = new Set(normalizeGameName(low).toLowerCase().split(/\s+/));
              return longTokens.every((t) => words.has(t));
            })
          : null);
    }
  }

  if (!match || !match.id) return null;

  const details = await fetchSteamAppDetails(match.id);
  if (details) return details;

  return {
    appId: String(match.id),
    officialName: match.name || '',
    coverUrl: `https://cdn.cloudflare.steamstatic.com/steam/apps/${match.id}/library_600x900_2x.jpg`,
    fallbackCoverUrl: match.tiny_image || `https://cdn.cloudflare.steamstatic.com/steam/apps/${match.id}/header.jpg`,
    heroUrl: `https://cdn.cloudflare.steamstatic.com/steam/apps/${match.id}/library_hero.jpg`,
    metadata: { genres: [], rating: null, released: '', description: '' },
  };
}

async function fetchYouTubeOfficialTrailer(gameName) {
  const name = normalizeGameName(gameName);
  if (!name || name.length < 2) return '';

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(`${name} official game trailer`)}&hl=en`,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) return '';

    const html = await res.text();
    const candidates = pickBestYouTubeTrailerFromHtml(html, name, 4);
    for (const c of candidates) {
      const oembed = await fetchJsonWithTimeout(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(c.url)}&format=json`,
        { headers: DEFAULT_FETCH_HEADERS },
        4000
      );
      if (oembed && oembed.title) {
        return c.url;
      }
    }
    return '';
  } catch {
    return '';
  }
}

async function resolveRawgMediaWithFallback(moviesData, shotsData, detailData, officialName) {
  let trailerUrl = pickBestRawgTrailer(moviesData, detailData);
  let screenshots = extractRawgScreenshots(shotsData, 6);
  let logoUrl = '';

  if ((!trailerUrl || screenshots.length === 0) && officialName) {
    const steamFallback = await fetchSteamMetadataByName(officialName);
    if (steamFallback) {
      if (!trailerUrl && steamFallback.metadata?.trailerUrl) {
        trailerUrl = steamFallback.metadata.trailerUrl;
      }
      if (
        screenshots.length === 0 &&
        Array.isArray(steamFallback.metadata?.screenshots) &&
        steamFallback.metadata.screenshots.length > 0
      ) {
        screenshots = steamFallback.metadata.screenshots;
      }
      if (steamFallback.logoUrl) {
        logoUrl = steamFallback.logoUrl;
      }
    }
  }

  if (!trailerUrl && officialName) {
    trailerUrl = await fetchYouTubeOfficialTrailer(officialName);
  }

  return { trailerUrl, screenshots, logoUrl };
}

async function fetchRawgMetadata(gameName, apiKey, context = {}) {
  if (!apiKey || !gameName) return null;
  try {
    const normalized = normalizeGameName(gameName);
    if (!normalized) return null;

    const searchData = await fetchJsonWithTimeout(
      `https://api.rawg.io/api/games?search=${encodeURIComponent(normalized)}&page_size=8&key=${encodeURIComponent(apiKey)}`
    );
    const results = Array.isArray(searchData?.results) ? searchData.results : [];
    if (results.length === 0) return null;

    let first = null;
    let bestScore = -Infinity;
    for (const candidate of results) {
      if (!candidate?.name) continue;
      const scored = scoreMetadataCandidate(
        normalized,
        {
          name: candidate.name,
          platforms: Array.isArray(candidate.platforms)
            ? candidate.platforms.map((p) => p?.platform?.name).filter(Boolean)
            : [],
          ratingCount: (Number(candidate.ratings_count) || 0) + (Number(candidate.added) || 0),
          released: candidate.released || '',
          hasCover: Boolean(candidate.background_image),
        },
        context
      );
      if (scored.ok && scored.score >= 55 && scored.score > bestScore) {
        bestScore = scored.score;
        first = candidate;
      }
    }
    if (!first) return null;

    let description = '';
    let genres = Array.isArray(first.genres) ? first.genres.map((g) => g.name).filter(Boolean) : [];
    let rating = typeof first.rating === 'number' ? Number(first.rating.toFixed(1)) : null;
    let released = first.released || '';
    let coverUrl = first.background_image || '';
    let heroUrl = first.background_image_additional || first.background_image || '';

    const targetId = first.slug || first.id;
    let detail = null;
    let moviesData = null;
    let shotsData = null;

    if (targetId) {
      const encodedId = encodeURIComponent(targetId);
      const encodedKey = encodeURIComponent(apiKey);
      [detail, moviesData, shotsData] = await Promise.all([
        fetchJsonWithTimeout(`https://api.rawg.io/api/games/${encodedId}?key=${encodedKey}`),
        fetchJsonWithTimeout(`https://api.rawg.io/api/games/${encodedId}/movies?key=${encodedKey}`),
        fetchJsonWithTimeout(`https://api.rawg.io/api/games/${encodedId}/screenshots?key=${encodedKey}&page_size=6`),
      ]);
      if (detail) {
        description = (detail.description_raw || '').trim().slice(0, 600);
        if (Array.isArray(detail.genres) && detail.genres.length > 0) {
          genres = detail.genres.map((g) => g.name).filter(Boolean);
        }
        if (typeof detail.rating === 'number') rating = Number(detail.rating.toFixed(1));
        if (detail.released) released = detail.released;
        if (detail.background_image) coverUrl = detail.background_image;
        if (detail.background_image_additional) heroUrl = detail.background_image_additional;
      }
    }

    const officialName = detail?.name || first.name || '';
    const media = await resolveRawgMediaWithFallback(moviesData, shotsData, detail || first, officialName);

    return {
      officialName,
      coverUrl,
      fallbackCoverUrl: coverUrl,
      heroUrl: heroUrl || coverUrl,
      logoUrl: media.logoUrl || '',
      metadata: {
        genres,
        rating,
        released,
        description,
        screenshots: media.screenshots,
        trailerUrl: media.trailerUrl,
      },
    };
  } catch (err) {
    console.error('RAWG fetch error:', err.message);
    return null;
  }
}

let igdbTokenCache = {
  clientId: '',
  clientSecret: '',
  token: '',
  expiresAt: 0,
};

function escapeIgdbQuery(str = '') {
  return String(str || '').replace(/["\\\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

async function getIgdbAccessToken(clientId, clientSecret, { forceRefresh = false } = {}) {
  const id = String(clientId || '').trim();
  const secret = String(clientSecret || '').trim();
  if (!id || !secret) {
    return { error: 'IGDB Client ID & Client Secret belum diisi.' };
  }

  if (
    !forceRefresh &&
    igdbTokenCache.token &&
    igdbTokenCache.clientId === id &&
    igdbTokenCache.clientSecret === secret &&
    Date.now() < igdbTokenCache.expiresAt
  ) {
    return { token: igdbTokenCache.token };
  }

  try {
    const body = new URLSearchParams({
      client_id: id,
      client_secret: secret,
      grant_type: 'client_credentials',
    }).toString();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch('https://id.twitch.tv/oauth2/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.access_token) {
      const msg = data?.message || `Twitch OAuth HTTP ${res.status}`;
      return { error: `Gagal autentikasi Twitch/IGDB: ${msg}` };
    }

    const expiresInSec = Number(data.expires_in) || 3600;
    igdbTokenCache = {
      clientId: id,
      clientSecret: secret,
      token: data.access_token,
      expiresAt: Date.now() + Math.max(60, expiresInSec - 300) * 1000,
    };
    return { token: data.access_token };
  } catch (err) {
    return { error: err?.message || 'Gagal menghubungi server OAuth Twitch.' };
  }
}

const MIN_IGDB_INTERVAL_MS = 340;
let igdbQueueTail = Promise.resolve();
let igdbLastRequestAt = 0;

function runWithIgdbPace(fn) {
  const next = igdbQueueTail.then(async () => {
    const wait = Math.max(0, igdbLastRequestAt + MIN_IGDB_INTERVAL_MS - Date.now());
    if (wait > 0) {
      await new Promise((r) => setTimeout(r, wait));
    }
    igdbLastRequestAt = Date.now();
    return fn();
  });
  igdbQueueTail = next.catch(() => {});
  return next;
}

async function queryIgdb(endpoint, bodyText, settings = {}, _retried = false) {
  const clientId = String(settings?.igdbClientId || '').trim();
  const clientSecret = String(settings?.igdbClientSecret || '').trim();
  const auth = await getIgdbAccessToken(clientId, clientSecret, { forceRefresh: _retried });
  if (auth.error) return { error: auth.error };

  try {
    const res = await runWithIgdbPace(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        return await fetch(`https://api.igdb.com/v4/${endpoint}`, {
          method: 'POST',
          headers: {
            'Client-ID': clientId,
            Authorization: `Bearer ${auth.token}`,
            Accept: 'application/json',
            'Content-Type': 'text/plain',
          },
          body: bodyText,
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timer);
      }
    });

    if (res.status === 401 && !_retried) {
      return queryIgdb(endpoint, bodyText, settings, true);
    }

    if (res.status === 429 && !_retried) {
      await new Promise((r) => setTimeout(r, 1100));
      return queryIgdb(endpoint, bodyText, settings, true);
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return { error: `IGDB HTTP ${res.status}${errBody ? `: ${errBody.slice(0, 120)}` : ''}` };
    }

    const json = await res.json();
    return { data: Array.isArray(json) ? json : [] };
  } catch (err) {
    return { error: err?.message || 'Gagal menghubungi IGDB API.' };
  }
}

async function testIgdbConnection({ clientId, clientSecret } = {}) {
  const res = await queryIgdb(
    'games',
    'fields id,name; limit 1;',
    { igdbClientId: clientId, igdbClientSecret: clientSecret },
    true
  );
  if (res.error) {
    return { ok: false, error: res.error };
  }
  return {
    ok: true,
    message: 'Koneksi IGDB berhasil! Siap mengambil cover 2:3, screenshot & trailer resmi.',
  };
}

const IGDB_GAME_FIELDS =
  'id,name,summary,first_release_date,total_rating,aggregated_rating,total_rating_count,follows,hypes,game_type,category,version_parent,alternative_names.name,genres.name,game_modes.name,platforms.id,platforms.abbreviation,platforms.name,cover.image_id,artworks.image_id,screenshots.image_id,videos.video_id,videos.name';

async function fetchIgdbMetadata(gameName, settings = {}, context = {}) {
  if (!settings?.igdbClientId || !settings?.igdbClientSecret || !gameName) return null;
  const cleanName = escapeIgdbQuery(normalizeGameName(gameName));
  if (!cleanName || cleanName.length < 2) return null;

  const res = await queryIgdb(
    'games',
    `search "${cleanName}"; fields ${IGDB_GAME_FIELDS}; limit 15;`,
    settings
  );
  const rows = Array.isArray(res.data) ? res.data : [];
  if (rows.length === 0) return null;

  const stripped = stripEditionSuffixes(cleanName);
  let match = null;
  let bestScore = -Infinity;

  for (const g of rows) {
    if (!g?.name) continue;
    const candPayload = {
      name: g.name,
      platforms: (g.platforms || []).flatMap((p) => [p?.abbreviation, p?.name].filter(Boolean)),
      platformIds: (g.platforms || []).map((p) => Number(p?.id)).filter(Boolean),
      gameType: typeof g.game_type === 'number' ? g.game_type : null,
      category: typeof g.category === 'number' ? g.category : null,
      ratingCount: Number(g.total_rating_count) || 0,
      follows: Number(g.follows) || 0,
      hypes: Number(g.hypes) || 0,
      released:
        typeof g.first_release_date === 'number'
          ? new Date(g.first_release_date * 1000).toISOString().slice(0, 10)
          : '',
      hasCover: Boolean(g.cover?.image_id),
      alternativeNames: (g.alternative_names || []).map((a) => a?.name).filter(Boolean),
    };

    const s1 = scoreMetadataCandidate(cleanName, candPayload, context);
    const s2 =
      stripped && stripped !== cleanName
        ? scoreMetadataCandidate(stripped, candPayload, context)
        : { ok: false, score: -999 };

    const bestOfRow = s1.score >= s2.score ? s1 : s2;
    if (bestOfRow.ok && bestOfRow.score > bestScore) {
      bestScore = bestOfRow.score;
      match = g;
    }
  }
  if (!match) return null;

  const parsed = parseIgdbGamePayload(match);
  if (!parsed) return null;

  if (!parsed.metadata.trailerUrl && parsed.officialName) {
    const yt = await fetchYouTubeOfficialTrailer(parsed.officialName);
    if (yt) parsed.metadata.trailerUrl = yt;
  }

  return parsed;
}

const CONSOLE_EXCLUSIVE_SYSTEMS = new Set([
  'Nintendo Switch 2',
  'Nintendo Switch',
  'Nintendo 64',
  'Nintendo 3DS',
  'Nintendo DS',
  'GameCube',
  'Wii',
  'Wii U',
  'SNES',
  'NES',
  'Game Boy',
  'Game Boy Advance',
  'PlayStation',
  'PlayStation 2',
  'PlayStation Portable',
]);

async function fetchBestMetadataAndCovers(game, settings = {}, { forceCover = false, previewCache = false } = {}) {
  const saveCoverUrl = previewCache ? cachePreviewCoverFromUrl : cacheCoverFromUrl;
  let result = null;
  const inferredName = game.path ? inferGameNameFromPath(game.path) : '';
  const hasIgdb = Boolean(settings.igdbClientId && settings.igdbClientSecret);
  const isConsoleLike = game.source === 'recomp' || game.source === 'emulator';
  const metaContext = {
    consoleName: game.consoleName || game.console || '',
    year: game.year || null,
  };
  const skipSteam = isConsoleLike && CONSOLE_EXCLUSIVE_SYSTEMS.has(metaContext.consoleName);

  // 0. For console/recomp/emulator games, prioritize IGDB (native 2:3 box art + console-aware remake matching)
  if (isConsoleLike && hasIgdb && (game.name || inferredName)) {
    result = await fetchIgdbMetadata(game.name || inferredName, settings, metaContext);
  }

  // 1. Direct Steam AppID lookup (0 API key)
  if (!result && game.source === 'steam' && game.externalId) {
    result = await fetchSteamAppDetails(game.externalId);
  }

  // 2. Steam Store search by game.name (skip for console exclusives to avoid wrong PC indie matches)
  if (!result && !skipSteam && game.name) {
    result = await fetchSteamMetadataByName(game.name);
  }

  // 3. Second try using folder-inferred name (helps for raw exe names like DD2, *-Win64-Shipping, etc.)
  if (!result && !skipSteam && inferredName && inferredName.toLowerCase() !== (game.name || '').toLowerCase()) {
    result = await fetchSteamMetadataByName(inferredName);
  }

  // 4. IGDB fallback for PC games not listed on Steam (or if Steam had no match)
  if (!result && !isConsoleLike && hasIgdb && (inferredName || game.name)) {
    result = await fetchIgdbMetadata(inferredName || game.name, settings, metaContext);
  }

  // 5. Optional RAWG fallback if user configured a key (strictly scored against title + console)
  if (!result && settings.rawgApiKey) {
    result = await fetchRawgMetadata(inferredName || game.name, settings.rawgApiKey, metaContext);
  }

  // 6. Keyless Wikipedia fallback for console/Switch/PS4 exclusives & recomp ports
  if (!result && (game.name || inferredName)) {
    result = await fetchWikipediaGameMetadata(game.name || inferredName);
  }

  if (!result) return null;

  if (!result.metadata?.trailerUrl && (result.officialName || game.name)) {
    const ytTrailer = await fetchYouTubeOfficialTrailer(result.officialName || game.name);
    if (ytTrailer) {
      result = {
        ...result,
        metadata: {
          ...(result.metadata || {}),
          trailerUrl: ytTrailer,
        },
      };
    }
  }

  const prefix = result.appId
    ? `steam-${result.appId}`
    : result.id && !result.wikiTitle
      ? `igdb-${result.id}`
      : game.source || 'game';
  let cover = game.cover || '';
  let hero = game.hero || '';
  let logo = game.logo || '';

  if (forceCover || !cover) {
    if (result.coverUrl) {
      cover = (await saveCoverUrl(result.coverUrl, prefix)) || '';
    }
    if (!cover && result.fallbackCoverUrl && result.fallbackCoverUrl !== result.coverUrl) {
      cover = (await saveCoverUrl(result.fallbackCoverUrl, `${prefix}-hdr`)) || '';
    }
  }

  if (forceCover || !hero) {
    if (result.heroUrl && result.heroUrl !== result.coverUrl) {
      hero = (await saveCoverUrl(result.heroUrl, `${prefix}-hero`)) || '';
    }
    if (!hero) {
      hero = cover || '';
    }
  }

  if ((forceCover || !logo) && result.logoUrl) {
    logo = (await saveCoverUrl(result.logoUrl, `${prefix}-logo`)) || '';
  }

  return {
    igdbId: !result.appId && !result.wikiTitle && result.id ? String(result.id) : '',
    matchedName: result.officialName || '',
    cover,
    hero,
    logo,
    metadata: result.metadata,
  };
}

async function searchCovers({ query, source = 'steam', orientation = 'any', target = 'cover', settings = {} }) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return { items: [] };

  try {
    if (source === 'steam') {
      const data = await fetchJsonWithTimeout(
        `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(trimmed)}&l=english&cc=US`
      );
      const games = (data?.items || []).filter((g) => g && g.id).slice(0, 8);
      const assetsMap = await fetchSteamAssetsBatch(games.map((g) => g.id));
      const items = [];

      for (const game of games) {
        const assets = assetsMap.get(String(game.id));
        if (target === 'hero') {
          if (assets?.hero) {
            items.push({
              url: assets.hero,
              thumb: assets.heroThumb || assets.hero,
              label: `${game.name} (Hero)`,
              width: 1920,
              height: 620,
            });
          }
          if (assets?.header && assets.header !== assets.hero) {
            items.push({
              url: assets.header,
              thumb: assets.header,
              label: `${game.name} (Header)`,
              width: 460,
              height: 215,
            });
          }
        } else {
          if (assets?.poster) {
            items.push({
              url: assets.poster,
              thumb: assets.posterThumb || assets.poster,
              label: `${game.name} (Poster)`,
              width: 600,
              height: 900,
            });
          }
          if (assets?.header) {
            items.push({
              url: assets.header,
              thumb: assets.header,
              label: `${game.name} (Header)`,
              width: 460,
              height: 215,
            });
          } else if (!assets && game.tiny_image) {
            items.push({
              url: game.tiny_image,
              thumb: game.tiny_image,
              label: `${game.name} (Capsule)`,
              width: 231,
              height: 87,
            });
          }
        }
      }
      return { items };
    }

    if (source === 'wikipedia') {
      const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        `${trimmed} video game`
      )}&gsrlimit=10&prop=pageimages|description&pithumbsize=400&pilicense=any&format=json`;
      const data = await fetchJsonWithTimeout(url, { headers: DEFAULT_FETCH_HEADERS });
      const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
      const items = pages.map((p) => ({
        source: 'wikipedia',
        id: p.title,
        name: stripWikiParens(p.title),
        thumb: p.thumbnail?.source || '',
        heroThumb: p.thumbnail?.source || '',
        subtitle: p.description || 'Wikipedia (Konsol / PC)',
      }));
      return { items };
    }

    if (source === 'igdb') {
      if (!settings.igdbClientId || !settings.igdbClientSecret) {
        return { items: [], missingKey: 'IGDB Client ID & Secret' };
      }
      if (target === 'logo') {
        return {
          items: [],
          error: 'IGDB tidak menyediakan Logo PNG transparan. Gunakan Steam atau SteamGridDB untuk target Logo.',
        };
      }
      const q = escapeIgdbQuery(trimmed);
      if (!q) return { items: [] };
      const res = await queryIgdb(
        'games',
        `search "${q}"; fields name,cover.image_id,artworks.image_id,screenshots.image_id; limit 8;`,
        settings
      );
      if (res.error) return { items: [], error: res.error };

      const items = [];
      for (const game of res.data || []) {
        if (target === 'hero') {
          for (const art of (game.artworks || []).slice(0, 2)) {
            const url = buildIgdbImageUrl(art?.image_id, 't_1080p');
            const thumb = buildIgdbImageUrl(art?.image_id, 't_screenshot_med');
            if (url) {
              items.push({ url, thumb: thumb || url, label: `${game.name} (Artwork)`, width: 1920, height: 1080 });
            }
          }
          for (const shot of (game.screenshots || []).slice(0, 2)) {
            const url = buildIgdbImageUrl(shot?.image_id, 't_1080p');
            const thumb = buildIgdbImageUrl(shot?.image_id, 't_screenshot_med');
            if (url) {
              items.push({ url, thumb: thumb || url, label: `${game.name} (Screenshot)`, width: 1920, height: 1080 });
            }
          }
        } else if (game.cover?.image_id) {
          const url = buildIgdbImageUrl(game.cover.image_id, 't_cover_big_2x');
          const thumb = buildIgdbImageUrl(game.cover.image_id, 't_cover_big');
          if (url) {
            items.push({ url, thumb: thumb || url, label: `${game.name} (Cover)`, width: 528, height: 748 });
          }
        }
      }
      return { items };
    }

    if (source === 'rawg') {
      if (!settings.rawgApiKey) {
        return { items: [], missingKey: 'RAWG API Key' };
      }
      const url = `https://api.rawg.io/api/games?search=${encodeURIComponent(trimmed)}&page_size=8&key=${encodeURIComponent(settings.rawgApiKey)}`;
      const res = await fetch(url);
      if (!res.ok) return { items: [], error: `RAWG HTTP ${res.status}` };
      const data = await res.json();
      const items = [];
      for (const game of data.results || []) {
        if (game.background_image) {
          items.push({
            url: game.background_image,
            thumb: game.background_image,
            label: game.name,
            width: null,
            height: null,
          });
        }
        for (const shot of (game.short_screenshots || []).slice(0, 2)) {
          if (shot.image && shot.image !== game.background_image) {
            items.push({
              url: shot.image,
              thumb: shot.image,
              label: `${game.name} (Screenshot)`,
              width: null,
              height: null,
            });
          }
        }
      }
      return { items };
    }

    if (source === 'steamgriddb') {
      if (!settings.steamGridDbApiKey) {
        return { items: [], missingKey: 'SteamGridDB API Key' };
      }
      const headers = { Authorization: `Bearer ${settings.steamGridDbApiKey}` };
      const searchRes = await fetch(
        `https://www.steamgriddb.com/api/v2/search/autocomplete/${encodeURIComponent(trimmed)}`,
        { headers }
      );
      if (!searchRes.ok) return { items: [], error: `SteamGridDB HTTP ${searchRes.status}` };
      const searchJson = await searchRes.json();
      const firstGame = searchJson.data && searchJson.data[0];
      if (!firstGame) return { items: [] };

      const endpoint = target === 'hero' ? 'heroes' : 'grids';
      const dims = target === 'hero' ? '' : '?dimensions=600x900,342x482,660x930';
      const artRes = await fetch(
        `https://www.steamgriddb.com/api/v2/${endpoint}/game/${firstGame.id}${dims}`,
        { headers }
      );
      if (!artRes.ok) return { items: [], error: `SteamGridDB HTTP ${artRes.status}` };
      const artJson = await artRes.json();
      const items = (artJson.data || []).slice(0, 20).map((item) => ({
        url: item.url,
        thumb: item.thumb || item.url,
        label: firstGame.name,
        width: item.width || null,
        height: item.height || null,
      }));
      return { items };
    }

    if (source === 'google') {
      if (!settings.googleApiKey || !settings.googleCx) {
        return { items: [], missingKey: 'Google API Key & CX' };
      }
      const q = `${trimmed} game ${target === 'hero' ? 'wallpaper' : 'cover'}`;
      const url = `https://www.googleapis.com/customsearch/v1?q=${encodeURIComponent(q)}&searchType=image&key=${encodeURIComponent(settings.googleApiKey)}&cx=${encodeURIComponent(settings.googleCx)}&num=10`;
      const res = await fetch(url);
      if (!res.ok) return { items: [], error: `Google HTTP ${res.status}` };
      const data = await res.json();
      const items = (data.items || [])
        .filter((img) => {
          const w = img.image?.width || 0;
          const h = img.image?.height || 0;
          if (orientation === 'landscape') return w > h;
          if (orientation === 'portrait') return h > w;
          return true;
        })
        .map((img) => ({
          url: img.link,
          thumb: img.image?.thumbnailLink || img.link,
          label: img.title || trimmed,
          width: img.image?.width || null,
          height: img.image?.height || null,
        }));
      return { items };
    }

    return { items: [] };
  } catch (err) {
    return { items: [], error: err.message };
  }
}

function pickBestOfficialTrailer(movies = []) {
  if (!Array.isArray(movies) || movies.length === 0) return '';
  const scored = movies
    .map((m, idx) => {
      const url = m?.hls_h264 || m?.mp4?.max || m?.mp4?.['480'] || m?.webm?.max || '';
      if (!url) return null;
      const name = String(m.name || '');
      let score = 0;
      if (m.highlight) score += 10;
      if (m.hls_h264) score += 8;
      if (/\b(official|main|launch|announcement|reveal|gameplay|trailer|1080p|2k|4k)\b/i.test(name)) score += 4;
      if (/\b(teaser|accolades|patch|soundtrack)\b/i.test(name)) score -= 3;
      return { url, score, idx };
    })
    .filter(Boolean)
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

  return scored[0]?.url || '';
}

async function ensureGameTrailer(game, settings = {}) {
  if (!game) return null;
  let details = null;
  if (game.source === 'steam' && game.externalId) {
    details = await fetchSteamAppDetails(game.externalId);
  }
  if (!details && game.name) {
    details = await fetchSteamMetadataByName(game.name);
  }
  const inferred = game.path ? inferGameNameFromPath(game.path) : '';
  if (!details && inferred && inferred.toLowerCase() !== (game.name || '').toLowerCase()) {
    details = await fetchSteamMetadataByName(inferred);
  }

  if ((!details || !details.metadata?.trailerUrl) && settings?.igdbClientId && settings?.igdbClientSecret) {
    const igdbDetails = await fetchIgdbMetadata(game.name || inferred, settings);
    if (igdbDetails) {
      if (!details) {
        details = igdbDetails;
      } else {
        details = {
          ...details,
          metadata: {
            ...(details.metadata || {}),
            trailerUrl: details.metadata?.trailerUrl || igdbDetails.metadata?.trailerUrl || '',
            screenshots:
              details.metadata?.screenshots && details.metadata.screenshots.length > 0
                ? details.metadata.screenshots
                : igdbDetails.metadata?.screenshots || [],
          },
        };
      }
    }
  }

  if ((!details || !details.metadata?.trailerUrl) && settings?.rawgApiKey) {
    const rawgDetails = await fetchRawgMetadata(game.name || inferred, settings.rawgApiKey);
    if (rawgDetails) {
      if (!details) {
        details = rawgDetails;
      } else {
        details = {
          ...details,
          logoUrl: details.logoUrl || rawgDetails.logoUrl || '',
          metadata: {
            ...(details.metadata || {}),
            trailerUrl: details.metadata?.trailerUrl || rawgDetails.metadata?.trailerUrl || '',
            screenshots:
              details.metadata?.screenshots && details.metadata.screenshots.length > 0
                ? details.metadata.screenshots
                : rawgDetails.metadata?.screenshots || [],
          },
        };
      }
    }
  }

  if (!details?.metadata?.trailerUrl) {
    const ytTrailer = await fetchYouTubeOfficialTrailer(details?.officialName || game.name || inferred);
    if (ytTrailer) {
      if (!details) {
        return {
          trailerUrl: ytTrailer,
          logoUrl: '',
          screenshots: [],
          metadata: { trailerUrl: ytTrailer },
        };
      }
      details = {
        ...details,
        metadata: {
          ...(details.metadata || {}),
          trailerUrl: ytTrailer,
        },
      };
    }
  }

  if (!details) return null;
  return {
    trailerUrl: details.metadata?.trailerUrl || '',
    logoUrl: details.logoUrl || '',
    screenshots: details.metadata?.screenshots || [],
    metadata: details.metadata || null,
  };
}

const GENRE_KEYWORDS = [
  ['Kart Racing', /\bkart racing\b/i],
  ['Racing', /\bracing\b/i],
  ['Action-Adventure', /\baction-adventure\b/i],
  ['Action RPG', /\baction role-playing\b/i],
  ['RPG', /\brole-playing\b/i],
  ['Platformer', /\bplatform(?:er|ing)?\b/i],
  ['Fighting', /\bfighting game\b/i],
  ['Shooter', /\b(?:first-person|third-person)?\s*shooter\b/i],
  ['Strategy', /\bstrategy\b/i],
  ['Puzzle', /\bpuzzle\b/i],
  ['Sports', /\bsports\b/i],
  ['Survival Horror', /\bsurvival horror\b/i],
];

function inferGenresFromSummary(extract = '') {
  const genres = [];
  for (const [label, regex] of GENRE_KEYWORDS) {
    if (regex.test(extract) && !genres.includes(label)) {
      genres.push(label);
    }
    if (genres.length >= 3) break;
  }
  return genres;
}

function cleanWikipediaGameQuery(name = '') {
  return String(name || '')
    .replace(/\bRecompiled\b/gi, '')
    .replace(/\s*-\s*PlayStation\s*\d+\b/gi, '')
    .replace(/\b(PlayStation\s*\d+|PS4|PS5|Switch|PC Port)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripWikiParens(title = '') {
  return String(title || '').replace(/\s*\([^)]*video game[^)]*\)$/i, '').trim();
}

function parseWikipediaSummaryPayload(summary, fallbackTitle = '') {
  if (!summary || !summary.title || summary.type === 'disambiguation') return null;
  const extract = String(summary.extract || '').trim();
  if (!extract) return null;
  const yearMatch = extract.match(/\b(19[89]\d|20[0-3]\d)\b/);
  const image = summary.originalimage?.source || summary.thumbnail?.source || '';
  const officialName = stripWikiParens(summary.title) || fallbackTitle;
  return {
    wikiTitle: summary.title,
    officialName,
    coverUrl: image,
    fallbackCoverUrl: summary.thumbnail?.source || image,
    heroUrl: image,
    logoUrl: '',
    metadata: {
      genres: inferGenresFromSummary(extract),
      rating: null,
      released: yearMatch ? yearMatch[1] : '',
      description: extract.slice(0, 600),
      screenshots: [],
      trailerUrl: '',
    },
  };
}

async function fetchWikipediaGameMetadata(name) {
  const cleanQuery = cleanWikipediaGameQuery(name);
  if (!cleanQuery) return null;

  const sUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    `${cleanQuery} video game`
  )}&srlimit=5&format=json`;
  const sData = await fetchJsonWithTimeout(sUrl, { headers: DEFAULT_FETCH_HEADERS });
  const hits = sData?.query?.search || [];
  if (hits.length === 0) return null;

  const matchedHit = hits.find((h) => isGoodTitleMatch(cleanQuery, stripWikiParens(h.title)));
  if (!matchedHit) return null;

  const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
    matchedHit.title.replace(/ /g, '_')
  )}`;
  const sum = await fetchJsonWithTimeout(sumUrl, { headers: DEFAULT_FETCH_HEADERS });
  return parseWikipediaSummaryPayload(sum, stripWikiParens(matchedHit.title));
}

/**
 * Search Steam Store, Wikipedia, or RAWG for candidate games so users can manually pick
 * the exact title when auto-matching fails (e.g. abbreviated folder/exe names or console games).
 */
async function searchMetadataCandidates({ query, source = 'steam', settings = {} }) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return { items: [] };

  try {
    if (source === 'steam') {
      const data = await fetchJsonWithTimeout(
        `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(trimmed)}&l=english&cc=US`
      );
      const games = (data?.items || []).filter((g) => g && g.id).slice(0, 12);
      const assetsMap = await fetchSteamAssetsBatch(games.map((g) => g.id));
      const items = games.map((g) => {
        const assets = assetsMap.get(String(g.id));
        return {
          source: 'steam',
          id: String(g.id),
          name: g.name || `Steam App ${g.id}`,
          thumb: assets?.posterThumb || assets?.poster || assets?.header || g.tiny_image || '',
          heroThumb: assets?.heroThumb || assets?.hero || assets?.header || '',
          subtitle: `Steam App #${g.id}`,
        };
      });
      return { items };
    }

    if (source === 'igdb') {
      if (!settings.igdbClientId || !settings.igdbClientSecret) {
        return { items: [], missingKey: 'IGDB Client ID & Secret' };
      }
      const q = escapeIgdbQuery(trimmed);
      if (!q) return { items: [] };
      const res = await queryIgdb(
        'games',
        `search "${q}"; fields id,name,first_release_date,platforms.abbreviation,platforms.name,cover.image_id,artworks.image_id,screenshots.image_id; limit 12;`,
        settings
      );
      if (res.error) return { items: [], error: res.error };

      const items = (res.data || [])
        .map((g) => parseIgdbGamePayload(g))
        .filter(Boolean)
        .map((p) => ({
          source: 'igdb',
          id: p.id,
          name: p.officialName || `IGDB #${p.id}`,
          thumb: p.coverThumb || p.coverUrl || '',
          heroThumb: p.heroThumb || p.coverThumb || '',
          subtitle: [
            p.metadata?.released ? p.metadata.released.slice(0, 4) : '',
            p.platforms?.join('/'),
            'IGDB',
          ]
            .filter(Boolean)
            .join(' • '),
        }));
      return { items };
    }

    if (source === 'wikipedia') {
      const url = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
        `${trimmed} video game`
      )}&gsrlimit=10&prop=pageimages|description&pithumbsize=400&pilicense=any&format=json`;
      const data = await fetchJsonWithTimeout(url, { headers: DEFAULT_FETCH_HEADERS });
      const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
      const items = pages.map((p) => ({
        source: 'wikipedia',
        id: p.title,
        name: stripWikiParens(p.title),
        thumb: p.thumbnail?.source || '',
        heroThumb: p.thumbnail?.source || '',
        subtitle: p.description || 'Wikipedia (Konsol / PC)',
      }));
      return { items };
    }

    if (source === 'rawg') {
      if (!settings.rawgApiKey) {
        return { items: [], missingKey: 'RAWG API Key' };
      }
      const res = await fetch(
        `https://api.rawg.io/api/games?search=${encodeURIComponent(trimmed)}&page_size=12&key=${encodeURIComponent(settings.rawgApiKey)}`,
        { signal: AbortSignal.timeout(10000) }
      );
      if (!res.ok) return { items: [], error: `RAWG HTTP ${res.status}` };
      const data = await res.json();
      const items = (data?.results || []).map((g) => ({
        source: 'rawg',
        id: String(g.id),
        name: g.name || `RAWG #${g.id}`,
        thumb: g.background_image || '',
        heroThumb: g.background_image || '',
        subtitle: [g.released ? g.released.slice(0, 4) : '', g.rating ? `Rating ${g.rating}` : '', 'RAWG']
          .filter(Boolean)
          .join(' • '),
      }));
      return { items };
    }

    return { items: [] };
  } catch (err) {
    return { items: [], error: err?.message || 'Gagal mencari kandidat metadata.' };
  }
}

/**
 * Fetch full official metadata & locally cached artwork (cover, hero, logo)
 * for a user-selected candidate from Steam Store or RAWG.
 */
async function fetchMetadataByCandidate({ source = 'steam', id, settings = {} }) {
  const candidateId = String(id || '').trim();
  if (!candidateId) return null;

  try {
    if (source === 'steam') {
      const details = await fetchSteamAppDetails(candidateId);
      if (!details) return null;

      const prefix = `steam-${candidateId}`;
      let cover = '';
      if (details.coverUrl) {
        cover = (await cacheCoverFromUrl(details.coverUrl, `${prefix}-cover`)) || '';
      }
      if (!cover && details.fallbackCoverUrl) {
        cover = (await cacheCoverFromUrl(details.fallbackCoverUrl, `${prefix}-cover`)) || '';
      }

      let hero = '';
      if (details.heroUrl) {
        hero = (await cacheCoverFromUrl(details.heroUrl, `${prefix}-hero`)) || '';
      }
      if (!hero) {
        hero = cover || '';
      }

      let logo = '';
      if (details.logoUrl) {
        logo = (await cacheCoverFromUrl(details.logoUrl, `${prefix}-logo`)) || '';
      }

      return {
        source: 'steam',
        id: candidateId,
        officialName: details.officialName || '',
        cover,
        hero,
        logo,
        metadata: details.metadata || null,
      };
    }

    if (source === 'wikipedia') {
      const sumUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
        candidateId.replace(/ /g, '_')
      )}`;
      const sum = await fetchJsonWithTimeout(sumUrl, { headers: DEFAULT_FETCH_HEADERS });
      const parsed = parseWikipediaSummaryPayload(sum, stripWikiParens(candidateId));
      if (!parsed) return null;

      const prefix = 'wiki';
      const cover = parsed.coverUrl
        ? (await cacheCoverFromUrl(parsed.coverUrl, `${prefix}-cover`)) || parsed.coverUrl
        : '';
      const hero = parsed.heroUrl
        ? (await cacheCoverFromUrl(parsed.heroUrl, `${prefix}-hero`)) || cover
        : cover;
      const ytTrailer = parsed.officialName ? await fetchYouTubeOfficialTrailer(parsed.officialName) : '';

      return {
        source: 'wikipedia',
        id: candidateId,
        officialName: parsed.officialName,
        cover,
        hero,
        logo: '',
        metadata: {
          ...parsed.metadata,
          trailerUrl: ytTrailer || parsed.metadata?.trailerUrl || '',
        },
      };
    }

    if (source === 'igdb') {
      if (!settings.igdbClientId || !settings.igdbClientSecret) {
        return { missingKey: 'IGDB Client ID & Secret' };
      }
      const numericId = Number(candidateId);
      if (!Number.isFinite(numericId)) return null;

      const res = await queryIgdb(
        'games',
        `where id = ${numericId}; fields ${IGDB_GAME_FIELDS}; limit 1;`,
        settings
      );
      if (res.error) return { error: res.error };
      const gameRow = res.data?.[0];
      const parsed = parseIgdbGamePayload(gameRow);
      if (!parsed) return null;

      if (!parsed.metadata.trailerUrl && parsed.officialName) {
        const yt = await fetchYouTubeOfficialTrailer(parsed.officialName);
        if (yt) parsed.metadata.trailerUrl = yt;
      }

      const prefix = `igdb-${candidateId}`;
      const cover = parsed.coverUrl
        ? (await cacheCoverFromUrl(parsed.coverUrl, `${prefix}-cover`)) || parsed.coverUrl
        : '';
      const hero = parsed.heroUrl
        ? (await cacheCoverFromUrl(parsed.heroUrl, `${prefix}-hero`)) || parsed.heroUrl
        : cover;

      return {
        source: 'igdb',
        id: candidateId,
        officialName: parsed.officialName,
        cover,
        hero,
        logo: '',
        metadata: parsed.metadata,
      };
    }

    if (source === 'rawg') {
      if (!settings.rawgApiKey) {
        return { missingKey: 'RAWG API Key' };
      }
      const encodedId = encodeURIComponent(candidateId);
      const encodedKey = encodeURIComponent(settings.rawgApiKey);
      const [data, moviesData, shotsData] = await Promise.all([
        fetchJsonWithTimeout(`https://api.rawg.io/api/games/${encodedId}?key=${encodedKey}`),
        fetchJsonWithTimeout(`https://api.rawg.io/api/games/${encodedId}/movies?key=${encodedKey}`),
        fetchJsonWithTimeout(`https://api.rawg.io/api/games/${encodedId}/screenshots?key=${encodedKey}&page_size=6`),
      ]);
      if (!data || data.detail === 'Not found.') return null;

      const media = await resolveRawgMediaWithFallback(moviesData, shotsData, data, data.name || '');

      const prefix = `rawg-${candidateId}`;
      const bg = data.background_image || '';
      const bgAlt = data.background_image_additional || bg;
      const cover = bg ? (await cacheCoverFromUrl(bg, `${prefix}-cover`)) || bg : '';
      const hero = bgAlt ? (await cacheCoverFromUrl(bgAlt, `${prefix}-hero`)) || bgAlt : cover;
      const logo = media.logoUrl ? (await cacheCoverFromUrl(media.logoUrl, `${prefix}-logo`)) || '' : '';

      return {
        source: 'rawg',
        id: candidateId,
        officialName: data.name || '',
        cover,
        hero,
        logo,
        metadata: {
          genres: (data.genres || []).map((g) => g.name).filter(Boolean).slice(0, 4),
          rating: data.metacritic || (data.rating ? Math.round(data.rating * 20) : null),
          released: data.released || '',
          description: (data.description_raw || stripHtml(data.description || '')).slice(0, 600),
          screenshots: media.screenshots,
          trailerUrl: media.trailerUrl,
        },
      };
    }

    return null;
  } catch (err) {
    return { error: err?.message || 'Gagal mengambil metadata game.' };
  }
}

module.exports = {
  getCoversDir,
  getPreviewCoversDir,
  prunePreviewCoversLru,
  cacheCoverFromUrl,
  cachePreviewCoverFromUrl,
  promotePreviewCoverToPermanent,
  cacheCoverFromFile,
  fetchSteamAssetsBatch,
  fetchSteamAppDetails,
  fetchSteamMetadataByName,
  fetchIgdbMetadata,
  testIgdbConnection,
  fetchRawgMetadata,
  fetchBestMetadataAndCovers,
  fetchWikipediaGameMetadata,
  fetchYouTubeOfficialTrailer,
  pickBestOfficialTrailer,
  ensureGameTrailer,
  searchMetadataCandidates,
  fetchMetadataByCandidate,
  searchCovers,
};
