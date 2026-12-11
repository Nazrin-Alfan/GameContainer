const crypto = require('node:crypto');
const { isAllowedDownloadUri, parseCustomCatalogFeed } = require('./utils');
const {
  fetchSteamAssetsBatch,
  fetchSteamMetadataByName,
} = require('./covers');

const FREETOGAME_URL = 'https://www.freetogame.com/api/games?platform=pc';
let freeToGameCache = { items: null, fetchedAt: 0 };

async function fetchJson(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFreeToGameCatalog(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && freeToGameCache.items && now - freeToGameCache.fetchedAt < 15 * 60 * 1000) {
    return { items: freeToGameCache.items };
  }

  try {
    const data = await fetchJson(FREETOGAME_URL, 15000);
    if (!Array.isArray(data)) {
      return { items: [], error: 'Respons katalog FreeToGame tidak valid.' };
    }

    const items = data.map((g) => ({
      id: `ftg-${g.id}`,
      title: String(g.title || '').trim(),
      thumbnail: g.thumbnail || '',
      genre: g.genre || 'Free to Play',
      publisher: g.publisher || '',
      developer: g.developer || '',
      releaseDate: g.release_date || '',
      description: g.short_description || '',
      officialUrl: g.game_url || '',
      source: 'freetogame',
      sourceName: 'FreeToGame',
      uris: [],
    }));

    freeToGameCache = { items, fetchedAt: now };
    return { items };
  } catch (err) {
    return { items: freeToGameCache.items || [], error: `Gagal memuat FreeToGame: ${err.message}` };
  }
}

async function searchSteamStoreCatalog(query) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return { items: [] };

  try {
    const data = await fetchJson(
      `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(trimmed)}&l=english&cc=US`
    );
    const raw = (data?.items || []).filter((g) => g && g.id).slice(0, 18);
    const assetsMap = await fetchSteamAssetsBatch(raw.map((g) => g.id));

    const items = raw.map((g) => {
      const assets = assetsMap.get(String(g.id));
      const isFree = !g.price || g.price.final === 0;
      const priceLabel = isFree
        ? 'Gratis'
        : `${g.price.currency || 'USD'} ${(g.price.final / 100).toFixed(2)}`;

      return {
        id: `steam-${g.id}`,
        appId: String(g.id),
        title: g.name,
        thumbnail: assets?.poster || assets?.header || g.tiny_image || '',
        hero: assets?.hero || assets?.header || '',
        genre: priceLabel,
        isFree,
        officialUrl: `https://store.steampowered.com/app/${g.id}`,
        steamInstallUri: isFree ? `steam://install/${g.id}` : '',
        source: 'steam-store',
        sourceName: 'Steam Store',
        uris: [],
      };
    });

    return { items };
  } catch (err) {
    return { items: [], error: `Gagal mencari di Steam Store: ${err.message}` };
  }
}

async function fetchAndValidateCustomSource(feedUrl, existingId = '') {
  const trimmed = String(feedUrl || '').trim();
  if (!isAllowedDownloadUri(trimmed) || trimmed.startsWith('magnet:')) {
    return { error: 'URL sumber custom harus berupa link HTTP/HTTPS JSON yang valid.' };
  }

  try {
    const json = await fetchJson(trimmed, 15000);
    const parsed = parseCustomCatalogFeed(json, trimmed);
    if (parsed.items.length === 0) {
      return { error: 'Feed JSON valid, tetapi tidak ditemukan item dengan link download yang didukung.' };
    }

    const sourceRecord = {
      id: existingId || crypto.randomUUID(),
      name: parsed.name,
      url: trimmed,
      itemCount: parsed.items.length,
      updatedAt: new Date().toISOString(),
    };

    return { source: sourceRecord, items: parsed.items };
  } catch (err) {
    return { error: `Gagal memuat feed JSON: ${err.message}` };
  }
}

async function previewGameMetadata(title) {
  const trimmed = String(title || '').trim();
  if (!trimmed) return null;
  const steam = await fetchSteamMetadataByName(trimmed);
  if (!steam) return null;
  return {
    matchedName: steam.officialName || trimmed,
    coverUrl: steam.coverUrl || steam.fallbackCoverUrl || '',
    heroUrl: steam.heroUrl || steam.fallbackCoverUrl || '',
    metadata: steam.metadata,
  };
}

module.exports = {
  fetchFreeToGameCatalog,
  searchSteamStoreCatalog,
  fetchAndValidateCustomSource,
  previewGameMetadata,
};
