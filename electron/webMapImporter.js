const { isSafeMapUrl } = require('./mapCatalog');
const {
  sanitizeTileSpec,
  sanitizeMapLayers,
  sanitizeNativeMapPack,
  resolveLayerIdForElevation,
} = require('./nativeMapPack');

const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_INSPECT_BYTES = 2 * 1024 * 1024;
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const MAX_RECIPE_SOURCES = 8;
const MAX_RECIPE_LOOKUPS = 6;
const MAX_COMPILED_MARKERS = 12000;
const CATEGORY_PALETTE = [
  '#2FA8FF',
  '#D8FF3D',
  '#FFB020',
  '#C7A6FF',
  '#5CE65C',
  '#FF6B6B',
  '#38BDF8',
  '#F472B6',
];
const PROTECTED_COMMERCIAL_HOSTS = new Set([
  'mapgenie.io',
  'www.mapgenie.io',
  'act.hoyolab.com',
  'hoyolab.com',
]);

function hasUnsafeDotPath(dotPath = '') {
  if (typeof dotPath !== 'string') return false;
  const parts = dotPath.split('.').map((p) => p.trim()).filter(Boolean);
  return parts.some((p) => FORBIDDEN_PATH_KEYS.has(p));
}

function getByPath(obj, dotPath = '') {
  if (obj === null || obj === undefined) return undefined;
  const raw = String(dotPath || '').trim();
  if (!raw) return obj;
  if (hasUnsafeDotPath(raw)) return undefined;
  const parts = raw.split('.').filter(Boolean);
  let cur = obj;
  for (let i = 0; i < parts.length; i += 1) {
    if (cur === null || cur === undefined) return undefined;
    const key = parts[i];
    if (FORBIDDEN_PATH_KEYS.has(key)) return undefined;
    if (Array.isArray(cur)) {
      if (!/^\d+$/.test(key)) return undefined;
      const idx = parseInt(key, 10);
      cur = idx >= 0 && idx < cur.length ? cur[idx] : undefined;
    } else if (typeof cur === 'object') {
      if (!Object.prototype.hasOwnProperty.call(cur, key)) return undefined;
      cur = cur[key];
    } else {
      return undefined;
    }
  }
  return cur;
}

async function fetchTextWithLimit(fetchImpl, rawUrl, { maxBytes = MAX_INSPECT_BYTES, timeoutMs = 15000 } = {}) {
  const safeUrl = isSafeMapUrl(rawUrl);
  if (!safeUrl) {
    throw new Error(`URL tidak valid atau tidak diizinkan (wajib HTTPS publik): ${rawUrl}`);
  }
  const res = await fetchImpl(safeUrl, {
    headers: {
      Accept: 'application/json, text/html;q=0.9, */*;q=0.5',
      'User-Agent': 'GameContainer-MapInspector/1.0',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const contentLen = Number(res?.headers?.get?.('content-length') || 0);
  if (Number.isFinite(contentLen) && contentLen > maxBytes) {
    throw new Error(`Ukuran respons terlalu besar (${Math.round(contentLen / 1024)} KB > batas ${Math.round(maxBytes / 1024)} KB).`);
  }
  const text = await res.text();
  const actualBytes = Buffer.byteLength(text || '', 'utf8');
  if (actualBytes > maxBytes) {
    throw new Error(`Isi respons melebihi batas ${Math.round(maxBytes / 1024)} KB.`);
  }
  return {
    ok: Boolean(res?.ok),
    status: Number(res?.status || 0),
    url: safeUrl,
    contentType: String(res?.headers?.get?.('content-type') || '').toLowerCase(),
    cfMitigated: String(res?.headers?.get?.('cf-mitigated') || '').toLowerCase(),
    text,
  };
}

function isProtectedResponse(resp, safeUrl) {
  let hostname = '';
  try {
    hostname = new URL(safeUrl).hostname.toLowerCase();
  } catch {
    hostname = '';
  }
  if (PROTECTED_COMMERCIAL_HOSTS.has(hostname)) {
    return `Domain komersial/terproteksi (${hostname}) sebaiknya dibuka via mode Peta Web (set_game_map).`;
  }
  if (resp.cfMitigated.includes('challenge')) {
    return 'Halaman dilindungi Cloudflare Challenge; gunakan mode Peta Web (set_game_map).';
  }
  if ((resp.status === 403 || resp.status === 503) && /cf-browser-verification|challenge-platform|just a moment/i.test(resp.text)) {
    return `Server memblokir akses langsung (HTTP ${resp.status} anti-bot/Cloudflare); gunakan mode Peta Web (set_game_map).`;
  }
  return '';
}

function summarizeSample(val) {
  try {
    const raw = JSON.stringify(val);
    return raw.length > 360 ? `${raw.slice(0, 360)}...` : raw;
  } catch {
    return String(val);
  }
}

function summarizeJsonStructure(parsed, safeUrl) {
  const lines = [`[JSON/GeoJSON Map Endpoint: ${safeUrl}]`];
  if (Array.isArray(parsed)) {
    lines.push(`Tipe: Array (${parsed.length} item), itemsPath: ""`);
    for (let i = 0; i < Math.min(2, parsed.length); i += 1) {
      lines.push(`Sampel [${i}]: ${summarizeSample(parsed[i])}`);
    }
    return lines.join('\n').slice(0, 3500);
  }

  if (parsed && typeof parsed === 'object') {
    if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
      lines.push(`Tipe: GeoJSON FeatureCollection (${parsed.features.length} features), itemsPath: "features"`);
      for (let i = 0; i < Math.min(2, parsed.features.length); i += 1) {
        lines.push(`Sampel feature [${i}]: ${summarizeSample(parsed.features[i])}`);
      }
      return lines.join('\n').slice(0, 3500);
    }

    const keys = Object.keys(parsed);
    lines.push(`Tipe: Object (${keys.length} top-level keys: ${keys.slice(0, 20).join(', ')})`);
    let samplesShown = 0;
    for (const k of keys.slice(0, 20)) {
      const v = parsed[k];
      if (Array.isArray(v)) {
        lines.push(`- ${k}: Array[${v.length}]`);
        if (samplesShown < 2 && v.length > 0) {
          lines.push(`  Sampel ${k}[0]: ${summarizeSample(v[0])}`);
          samplesShown += 1;
        }
      } else if (v && typeof v === 'object') {
        const subKeys = Object.keys(v);
        const subArraySummary = subKeys
          .slice(0, 10)
          .map((sk) => (Array.isArray(v[sk]) ? `${sk}[${v[sk].length}]` : sk))
          .join(', ');
        lines.push(`- ${k}: Object(${subKeys.length} keys: ${subArraySummary})`);
        if (samplesShown < 2) {
          const firstArrKey = subKeys.find((sk) => Array.isArray(v[sk]) && v[sk].length > 0);
          if (firstArrKey) {
            lines.push(`  Sampel ${k}.${firstArrKey}[0]: ${summarizeSample(v[firstArrKey][0])}`);
            samplesShown += 1;
          } else if (subKeys.length > 0) {
            lines.push(`  Sampel ${k}.${subKeys[0]}: ${summarizeSample(v[subKeys[0]])}`);
            samplesShown += 1;
          }
        }
      }
    }
    return lines.join('\n').slice(0, 3500);
  }

  lines.push(`Tipe primitif: ${typeof parsed}`);
  return lines.join('\n');
}

function resolveCandidateUrl(rawRef, baseUrl) {
  try {
    const u = new URL(rawRef, baseUrl);
    return isSafeMapUrl(u.href);
  } catch {
    return '';
  }
}

function extractHintsFromText(text, baseUrl) {
  const jsonSet = new Set();
  const tileSet = new Set();
  const scriptSet = new Set();

  const jsonMatches = text.match(/(?:https?:\/\/[^\s"'`<>]+|\/[^\s"'`<>]+|[a-zA-Z0-9._/-]+)\.(?:geojson|json)(?:\?[^\s"'`<>]*)?/gi) || [];
  for (const m of jsonMatches) {
    if (jsonSet.size >= 20) break;
    const clean = m.replace(/[),;]+$/, '');
    const resolved = resolveCandidateUrl(clean, baseUrl);
    if (resolved && !/manifest\.json|package\.json/i.test(resolved)) {
      jsonSet.add(resolved);
    }
  }

  const tileMatches = text.match(/(?:https?:\/\/[^\s"'`<>]+|\/[^\s"'`<>]+)\{z\}[^\s"'`<>]*/gi) || [];
  for (const m of tileMatches) {
    if (tileSet.size >= 10) break;
    const clean = m.replace(/[),;]+$/, '');
    try {
      const u = new URL(clean, baseUrl);
      const rawHref = u.href.replace(/%7B(z|x|y|s)%7D/gi, '{$1}');
      const probed = rawHref.replace(/\{(?:z|x|y|s)\}/gi, '0');
      if (isSafeMapUrl(probed)) tileSet.add(rawHref);
    } catch {
      // ignore invalid template
    }
  }

  const maptexMatches = text.match(/(?:https?:\/\/[^\s"'`<>]+|\/[^\s"'`<>]+)\/(?:maptex|tiles|map_tiles)\/[^\s"'`<>]*/gi) || [];
  for (const m of maptexMatches) {
    if (tileSet.size >= 10) break;
    const clean = m.replace(/[),;]+$/, '');
    const resolved = resolveCandidateUrl(clean.replace(/\{(?:z|x|y|s)\}/gi, '0'), baseUrl);
    if (resolved) tileSet.add(clean.startsWith('http') ? clean : new URL(clean, baseUrl).href);
  }

  const scriptMatches = [...text.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)];
  let baseOrigin = '';
  try {
    baseOrigin = new URL(baseUrl).origin;
  } catch {
    baseOrigin = '';
  }
  for (const sm of scriptMatches) {
    if (scriptSet.size >= 3) break;
    const resolved = resolveCandidateUrl(sm[1], baseUrl);
    if (resolved && baseOrigin && resolved.startsWith(baseOrigin)) {
      scriptSet.add(resolved);
    }
  }

  return {
    jsonCandidates: Array.from(jsonSet),
    tileCandidates: Array.from(tileSet),
    scriptCandidates: Array.from(scriptSet),
  };
}

async function inspectWebMapUrl(rawUrl = '', { fetchImpl = fetch } = {}) {
  const safeUrl = isSafeMapUrl(rawUrl);
  if (!safeUrl) {
    return {
      ok: false,
      error: 'URL peta harus HTTPS publik yang valid (bukan localhost/IP lokal).',
    };
  }

  try {
    const resp = await fetchTextWithLimit(fetchImpl, safeUrl, { maxBytes: MAX_INSPECT_BYTES });
    const protectionReason = isProtectedResponse(resp, safeUrl);
    if (protectionReason) {
      return {
        ok: true,
        protected: true,
        recommendedMode: 'web',
        url: safeUrl,
        output: `[Peta Web Terproteksi/Komersial: ${safeUrl}]\n${protectionReason}\nGunakan gc-action set_game_map alih-alih import_native_map_recipe.`,
      };
    }

    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status} saat memeriksa ${safeUrl}.` };
    }

    const trimmed = resp.text.trim();
    const looksJson =
      resp.contentType.includes('application/json') ||
      resp.contentType.includes('geo+json') ||
      trimmed.startsWith('{') ||
      trimmed.startsWith('[');

    if (looksJson) {
      try {
        const parsed = JSON.parse(trimmed);
        return {
          ok: true,
          kind: 'json',
          url: safeUrl,
          output: summarizeJsonStructure(parsed, safeUrl),
        };
      } catch {
        // Fall through to HTML/text inspection
      }
    }

    const engineHints = [];
    if (/leaflet/i.test(resp.text)) engineHints.push('Leaflet');
    if (/mapbox|maplibre/i.test(resp.text)) engineHints.push('Mapbox/MapLibre');
    if (/openlayers|\bol\./i.test(resp.text)) engineHints.push('OpenLayers');
    if (/data-v-|__vue__|createApp/i.test(resp.text)) engineHints.push('Vue');
    if (/__NEXT_DATA__|react-root/i.test(resp.text)) engineHints.push('React');

    const { jsonCandidates, tileCandidates, scriptCandidates } = extractHintsFromText(resp.text, safeUrl);
    const jsonSet = new Set(jsonCandidates);
    const tileSet = new Set(tileCandidates);

    for (const scriptUrl of scriptCandidates.slice(0, 2)) {
      try {
        const jsResp = await fetchTextWithLimit(fetchImpl, scriptUrl, { maxBytes: 1024 * 1024, timeoutMs: 10000 });
        if (jsResp.ok && jsResp.text) {
          const jsHints = extractHintsFromText(jsResp.text, safeUrl);
          for (const jc of jsHints.jsonCandidates) if (jsonSet.size < 20) jsonSet.add(jc);
          for (const tc of jsHints.tileCandidates) if (tileSet.size < 10) tileSet.add(tc);
        }
      } catch {
        // Ignore individual bundle fetch failures
      }
    }

    const finalJson = Array.from(jsonSet);
    const finalTiles = Array.from(tileSet);
    const lines = [
      `[Inspeksi Halaman Web Map: ${safeUrl}]`,
      `Engine terdeteksi: ${engineHints.join(', ') || 'Custom/Unknown'}`,
      `Kandidat Endpoint JSON/GeoJSON (${finalJson.length}):`,
      ...(finalJson.length > 0 ? finalJson.slice(0, 12).map((u) => `- ${u}`) : ['- (tidak ditemukan langsung di HTML/bundle ringan)']),
      `Kandidat Template Tile (${finalTiles.length}):`,
      ...(finalTiles.length > 0 ? finalTiles.slice(0, 8).map((u) => `- ${u}`) : ['- (tidak ditemukan langsung)']),
    ];
    if (finalJson.length > 0) {
      lines.push('Langkah lanjut: Panggil inspect_web_map pada URL JSON di atas untuk melihat nama field koordinat sebelum menyusun import_native_map_recipe.');
    } else {
      lines.push('Jika situs ini memakai bundle dinamis/kompleks atau proteksi bot, gunakan set_game_map agar terbuka di WebView launcher.');
    }

    return {
      ok: true,
      kind: 'html',
      url: safeUrl,
      engine: engineHints,
      jsonCandidates: finalJson,
      tileCandidates: finalTiles,
      output: lines.join('\n').slice(0, 3500),
    };
  } catch (err) {
    return { ok: false, error: err?.message || `Gagal menginspeksi ${safeUrl}` };
  }
}

function sanitizeBoundsInput(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const minX = Number(raw.minX);
  const maxX = Number(raw.maxX);
  const minZ = Number(raw.minZ);
  const maxZ = Number(raw.maxZ);
  if (!Number.isFinite(minX) || !Number.isFinite(maxX) || !Number.isFinite(minZ) || !Number.isFinite(maxZ)) {
    return null;
  }
  if (Math.abs(maxX - minX) < 1 || Math.abs(maxZ - minZ) < 1) return null;
  return { minX, maxX, minZ, maxZ };
}

function validateImportRecipe(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Resep impor harus berupa objek JSON.' };
  }

  const label =
    typeof raw.label === 'string' && raw.label.trim()
      ? raw.label.trim().slice(0, 100)
      : 'Peta Native Impor Web';
  const attribution = typeof raw.attribution === 'string' ? raw.attribution.trim().slice(0, 140) : '';
  const sourceUrl = raw.sourceUrl ? isSafeMapUrl(raw.sourceUrl) : '';
  if (raw.sourceUrl && !sourceUrl) {
    return { ok: false, error: 'sourceUrl pada resep tidak valid (wajib HTTPS publik).' };
  }

  let tileSpec = null;
  if (raw.tileSpec !== undefined && raw.tileSpec !== null) {
    tileSpec = sanitizeTileSpec(raw.tileSpec);
    if (!tileSpec) {
      return { ok: false, error: 'tileSpec pada resep tidak valid atau template tile bukan HTTPS publik.' };
    }
  }

  let layers = [];
  if (raw.layers !== undefined && raw.layers !== null) {
    if (!Array.isArray(raw.layers)) {
      return { ok: false, error: 'layers pada resep harus berupa array.' };
    }
    for (const l of raw.layers) {
      if (l?.tileSpec && !sanitizeTileSpec(l.tileSpec)) {
        return { ok: false, error: `Layer "${l?.id || l?.label || '?'}" memiliki tileSpec tidak valid.` };
      }
      if (l?.imageUrl && !isSafeMapUrl(l.imageUrl)) {
        return { ok: false, error: `Layer "${l?.id || l?.label || '?'}" memiliki imageUrl tidak valid.` };
      }
    }
    layers = sanitizeMapLayers(raw.layers);
  }

  const bounds = sanitizeBoundsInput(raw.bounds);
  const categories = Array.isArray(raw.categories)
    ? raw.categories
        .map((c) => {
          if (!c || typeof c !== 'object') return null;
          const id = String(c.id || '').trim().toLowerCase().slice(0, 32);
          const cLabel = String(c.label || id).trim().slice(0, 48);
          if (!id || !cLabel) return null;
          const color = /^#[0-9a-fA-F]{3,8}$/.test(String(c.color || '').trim())
            ? String(c.color).trim()
            : '#D8FF3D';
          return { id, label: cLabel, color };
        })
        .filter(Boolean)
        .slice(0, 16)
    : [];

  const lookups = [];
  if (raw.lookups !== undefined && raw.lookups !== null) {
    if (!Array.isArray(raw.lookups) || raw.lookups.length > MAX_RECIPE_LOOKUPS) {
      return { ok: false, error: `lookups harus berupa array maksimal ${MAX_RECIPE_LOOKUPS} item.` };
    }
    for (let i = 0; i < raw.lookups.length; i += 1) {
      const lk = raw.lookups[i];
      if (!lk || typeof lk !== 'object') continue;
      const lkId = String(lk.id || '').trim().slice(0, 48);
      const lkUrl = isSafeMapUrl(lk.url || '');
      const keyPath = typeof lk.keyPath === 'string' ? lk.keyPath.trim().slice(0, 120) : '';
      const valuePath = typeof lk.valuePath === 'string' ? lk.valuePath.trim().slice(0, 120) : '';
      if (!lkId || !lkUrl) {
        return { ok: false, error: `Lookup #${i + 1} wajib memiliki id dan url HTTPS publik.` };
      }
      if (hasUnsafeDotPath(keyPath) || hasUnsafeDotPath(valuePath)) {
        return { ok: false, error: `Lookup "${lkId}" mengandung path terlarang.` };
      }
      lookups.push({ id: lkId, url: lkUrl, keyPath, valuePath });
    }
  }

  if (!Array.isArray(raw.sources) || raw.sources.length === 0 || raw.sources.length > MAX_RECIPE_SOURCES) {
    return {
      ok: false,
      error: `Resep wajib memiliki 1 sampai ${MAX_RECIPE_SOURCES} entri pada sources.`,
    };
  }

  const sources = [];
  for (let i = 0; i < raw.sources.length; i += 1) {
    const s = raw.sources[i];
    if (!s || typeof s !== 'object') {
      return { ok: false, error: `Source #${i + 1} tidak valid.` };
    }
    const url = isSafeMapUrl(s.url || '');
    if (!url) {
      return { ok: false, error: `Source #${i + 1} wajib memiliki url HTTPS publik.` };
    }
    const itemsPath = typeof s.itemsPath === 'string' ? s.itemsPath.trim().slice(0, 160) : '';
    if (hasUnsafeDotPath(itemsPath)) {
      return { ok: false, error: `Source #${i + 1} memiliki itemsPath tidak aman.` };
    }

    const rawFields = s.fields && typeof s.fields === 'object' ? s.fields : {};
    const fields = {};
    for (const fk of ['id', 'label', 'sub', 'x', 'y', 'z', 'mapX', 'mapY', 'flag', 'hashId']) {
      if (typeof rawFields[fk] === 'string' && rawFields[fk].trim()) {
        const fPath = rawFields[fk].trim().slice(0, 120);
        if (hasUnsafeDotPath(fPath)) {
          return { ok: false, error: `Source #${i + 1} field "${fk}" mengandung path terlarang.` };
        }
        fields[fk] = fPath;
      }
    }

    for (const optPath of [s.catField, s.layerField]) {
      if (typeof optPath === 'string' && hasUnsafeDotPath(optPath)) {
        return { ok: false, error: `Source #${i + 1} mengandung path terlarang.` };
      }
    }

    const xScale = Number.isFinite(Number(s.xScale)) ? Number(s.xScale) : 1;
    const xOffset = Number.isFinite(Number(s.xOffset)) ? Number(s.xOffset) : 0;
    const zScale = Number.isFinite(Number(s.zScale)) ? Number(s.zScale) : 1;
    const zOffset = Number.isFinite(Number(s.zOffset)) ? Number(s.zOffset) : 0;
    const limit = Number.isFinite(Number(s.limit))
      ? Math.max(1, Math.min(MAX_COMPILED_MARKERS, Math.trunc(Number(s.limit))))
      : MAX_COMPILED_MARKERS;

    sources.push({
      url,
      itemsPath,
      cat: typeof s.cat === 'string' ? s.cat.trim().toLowerCase().slice(0, 32) : 'point',
      catField: typeof s.catField === 'string' ? s.catField.trim().slice(0, 120) : '',
      layer: typeof s.layer === 'string' ? s.layer.trim().toLowerCase().slice(0, 32) : '',
      layerField: typeof s.layerField === 'string' ? s.layerField.trim().slice(0, 120) : '',
      fields,
      labelLookup: typeof s.labelLookup === 'string' ? s.labelLookup.trim().slice(0, 48) : '',
      subLookup: typeof s.subLookup === 'string' ? s.subLookup.trim().slice(0, 48) : '',
      xScale,
      xOffset,
      zScale,
      zOffset,
      limit,
    });
  }

  return {
    ok: true,
    recipe: {
      label,
      attribution,
      sourceUrl,
      bounds,
      tileSpec,
      layers,
      categories,
      lookups,
      sources,
    },
  };
}

function buildLookupMap(json, lookupSpec) {
  const map = new Map();
  if (Array.isArray(json)) {
    for (let i = 0; i < json.length; i += 1) {
      const entry = json[i];
      const k = lookupSpec.keyPath ? getByPath(entry, lookupSpec.keyPath) : entry?.id ?? entry?.key;
      const v = lookupSpec.valuePath ? getByPath(entry, lookupSpec.valuePath) : entry?.label ?? entry?.name ?? entry?.value;
      if (k !== undefined && k !== null && v !== undefined && v !== null) {
        map.set(String(k), String(v));
      }
    }
    return map;
  }
  if (json && typeof json === 'object') {
    for (const [k, v] of Object.entries(json)) {
      if (v === null || v === undefined) continue;
      if (typeof v === 'object') {
        const resolvedV = lookupSpec.valuePath ? getByPath(v, lookupSpec.valuePath) : v.label ?? v.name ?? v.title;
        if (resolvedV !== undefined && resolvedV !== null) {
          map.set(String(k), String(resolvedV));
        }
      } else {
        map.set(String(k), String(v));
      }
    }
  }
  return map;
}

function extractFieldVal(item, fieldPath, groupKey = '') {
  if (!fieldPath) return undefined;
  if (fieldPath === '$key') return groupKey;
  return getByPath(item, fieldPath);
}

async function compileWebMapRecipe(rawRecipe, { fetchImpl = fetch } = {}) {
  const validated = validateImportRecipe(rawRecipe);
  if (!validated.ok) return validated;
  const recipe = validated.recipe;

  const uniqueUrls = Array.from(
    new Set([
      ...recipe.lookups.map((l) => l.url),
      ...recipe.sources.map((s) => s.url),
    ])
  );

  const jsonCache = new Map();
  try {
    await Promise.all(
      uniqueUrls.map(async (url) => {
        const resp = await fetchTextWithLimit(fetchImpl, url, { maxBytes: MAX_SOURCE_BYTES, timeoutMs: 20000 });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} saat mengunduh ${url}`);
        }
        const parsed = JSON.parse(resp.text);
        jsonCache.set(url, parsed);
      })
    );
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengunduh data JSON dari sumber resep.' };
  }

  const lookupMaps = new Map();
  for (const lk of recipe.lookups) {
    lookupMaps.set(lk.id, buildLookupMap(jsonCache.get(lk.url), lk));
  }

  const markers = [];
  const discoveredCats = new Map();
  for (const c of recipe.categories) {
    discoveredCats.set(c.id, c);
  }

  const layerHolder = { layers: recipe.layers };

  for (let sIdx = 0; sIdx < recipe.sources.length && markers.length < MAX_COMPILED_MARKERS; sIdx += 1) {
    const src = recipe.sources[sIdx];
    const rootJson = jsonCache.get(src.url);
    const container = src.itemsPath ? getByPath(rootJson, src.itemsPath) : rootJson;
    if (!container) continue;

    const entries = [];
    if (Array.isArray(container)) {
      for (let i = 0; i < container.length; i += 1) {
        entries.push({ item: container[i], groupKey: String(i) });
      }
    } else if (typeof container === 'object') {
      for (const [k, v] of Object.entries(container)) {
        if (Array.isArray(v)) {
          for (let i = 0; i < v.length; i += 1) {
            entries.push({ item: v[i], groupKey: k });
          }
        } else if (v && typeof v === 'object') {
          entries.push({ item: v, groupKey: k });
        }
      }
    }

    const labelMap = src.labelLookup ? lookupMaps.get(src.labelLookup) : null;
    const subMap = src.subLookup ? lookupMaps.get(src.subLookup) : null;

    let addedForSource = 0;
    for (let i = 0; i < entries.length && addedForSource < src.limit && markers.length < MAX_COMPILED_MARKERS; i += 1) {
      const { item, groupKey } = entries[i];
      if (!item || typeof item !== 'object') continue;

      const rawX = src.fields.x ? extractFieldVal(item, src.fields.x, groupKey) : item.x ?? item.X;
      const rawY = src.fields.y ? extractFieldVal(item, src.fields.y, groupKey) : item.y ?? item.Y;
      const rawZ = src.fields.z ? extractFieldVal(item, src.fields.z, groupKey) : item.z ?? item.Z;
      const rawMapX = src.fields.mapX ? extractFieldVal(item, src.fields.mapX, groupKey) : item.mapX;
      const rawMapY = src.fields.mapY ? extractFieldVal(item, src.fields.mapY, groupKey) : item.mapY;

      const numX = rawX !== undefined && rawX !== null && rawX !== '' ? Number(rawX) : NaN;
      const numY = rawY !== undefined && rawY !== null && rawY !== '' ? Number(rawY) : NaN;
      const numZ = rawZ !== undefined && rawZ !== null && rawZ !== '' ? Number(rawZ) : NaN;
      const numMapX = rawMapX !== undefined && rawMapX !== null && rawMapX !== '' ? Number(rawMapX) : NaN;
      const numMapY = rawMapY !== undefined && rawMapY !== null && rawMapY !== '' ? Number(rawMapY) : NaN;

      const hasWorld = Number.isFinite(numX) && Number.isFinite(numZ);
      const hasPct = Number.isFinite(numMapX) && Number.isFinite(numMapY);
      if (!hasWorld && !hasPct) continue;

      const x = hasWorld ? numX * src.xScale + src.xOffset : null;
      const z = hasWorld ? numZ * src.zScale + src.zOffset : null;
      const y = Number.isFinite(numY) ? numY : null;

      let catRaw = src.catField ? extractFieldVal(item, src.fields?.catField || src.catField, groupKey) : src.cat;
      if (catRaw === undefined || catRaw === null || catRaw === '') catRaw = src.cat || groupKey || 'point';
      const cat = String(catRaw).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').slice(0, 32) || 'point';

      let rawLabel = src.fields.label ? extractFieldVal(item, src.fields.label, groupKey) : item.label ?? item.name ?? item.title;
      const labelKey = rawLabel !== undefined && rawLabel !== null ? String(rawLabel).trim() : '';
      let label = labelMap && labelKey && labelMap.has(labelKey) ? labelMap.get(labelKey) : labelKey;
      if (!label) label = `${cat} #${i + 1}`;

      let rawSub = src.fields.sub ? extractFieldVal(item, src.fields.sub, groupKey) : item.sub ?? item.description ?? '';
      const subKey = rawSub !== undefined && rawSub !== null ? String(rawSub).trim() : '';
      const sub = subMap && subKey && subMap.has(subKey) ? subMap.get(subKey) : subKey;

      let layerRaw = src.layerField ? extractFieldVal(item, src.layerField, groupKey) : src.layer;
      let layer = layerRaw ? String(layerRaw).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '') : '';
      if (!layer && recipe.layers.length > 0) {
        layer = resolveLayerIdForElevation(layerHolder, y);
      }

      const rawId = src.fields.id ? extractFieldVal(item, src.fields.id, groupKey) : item.id;
      const id = rawId !== undefined && rawId !== null && String(rawId).trim()
        ? String(rawId).trim().slice(0, 80)
        : `${cat}-${sIdx}-${i}`;
      const flag = src.fields.flag ? String(extractFieldVal(item, src.fields.flag, groupKey) || '').trim() : '';
      const hashId = src.fields.hashId ? Number(extractFieldVal(item, src.fields.hashId, groupKey)) || 0 : 0;

      if (!discoveredCats.has(cat)) {
        const color = CATEGORY_PALETTE[discoveredCats.size % CATEGORY_PALETTE.length];
        discoveredCats.set(cat, {
          id: cat,
          label: cat.charAt(0).toUpperCase() + cat.slice(1).replace(/[-_]/g, ' '),
          color,
        });
      }

      markers.push({
        id,
        cat,
        label,
        sub,
        x,
        y,
        z,
        mapX: hasPct ? numMapX : null,
        mapY: hasPct ? numMapY : null,
        layer,
        flag,
        hashId,
      });
      addedForSource += 1;
    }
  }

  let finalBounds = recipe.bounds;
  if (!finalBounds) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let worldCount = 0;
    for (const m of markers) {
      if (Number.isFinite(m.x) && Number.isFinite(m.z)) {
        if (m.x < minX) minX = m.x;
        if (m.x > maxX) maxX = m.x;
        if (m.z < minZ) minZ = m.z;
        if (m.z > maxZ) maxZ = m.z;
        worldCount += 1;
      }
    }
    if (worldCount > 0) {
      const spanX = Math.max(10, maxX - minX);
      const spanZ = Math.max(10, maxZ - minZ);
      const padX = Math.max(5, spanX * 0.03);
      const padZ = Math.max(5, spanZ * 0.03);
      finalBounds = {
        minX: Math.round((minX - padX) * 10) / 10,
        maxX: Math.round((maxX + padX) * 10) / 10,
        minZ: Math.round((minZ - padZ) * 10) / 10,
        maxZ: Math.round((maxZ + padZ) * 10) / 10,
      };
    }
  }

  const nowIso = new Date().toISOString();
  const pack = sanitizeNativeMapPack({
    id: `web-import-${Date.now()}`,
    label: recipe.label,
    attribution: recipe.attribution,
    source: 'web-imported',
    bounds: finalBounds,
    tileSpec: recipe.tileSpec,
    layers: recipe.layers,
    recipe: {
      sourceUrl: recipe.sourceUrl || recipe.sources[0]?.url || '',
      importedAt: nowIso,
    },
    categories: Array.from(discoveredCats.values()).slice(0, 16),
    markers,
    updatedAt: nowIso,
  });

  if (pack.markers.length === 0) {
    return { ok: false, error: 'Resep tidak menghasilkan marker valid dari sumber JSON.' };
  }

  return {
    ok: true,
    pack,
    stats: {
      fetchedSources: recipe.sources.length,
      markerCount: pack.markers.length,
      categoryCount: pack.categories.length,
      layerCount: pack.layers.length,
    },
  };
}

module.exports = {
  getByPath,
  inspectWebMapUrl,
  validateImportRecipe,
  compileWebMapRecipe,
};
