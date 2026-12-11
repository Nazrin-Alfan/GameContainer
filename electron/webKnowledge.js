const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const GAME_WIKI_SOURCES = [
  [/\b(?:elder scrolls|skyrim|oblivion|morrowind|tamriel)\b/i, [
    { host: 'en.uesp.net', apiPath: '/w/api.php', wikiPrefix: '/wiki/' },
    { host: 'elderscrolls.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' },
  ]],
  [/\b(?:baldur'?s gate|bg3)\b/i, [
    { host: 'bg3.wiki', apiPath: '/w/api.php', wikiPrefix: '/wiki/' },
    { host: 'baldursgate.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' },
  ]],
  [/\bzelda\b/i, [
    { host: 'zeldawiki.wiki', apiPath: '/w/api.php', wikiPrefix: '/wiki/' },
    { host: 'zelda.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' },
  ]],
  [/\bstardew valley\b/i, [
    { host: 'stardewvalleywiki.com', apiPath: '/mediawiki/api.php', wikiPrefix: '/' },
  ]],
  [/\bhollow knight\b/i, [
    { host: 'hollowknight.wiki', apiPath: '/w/api.php', wikiPrefix: '/w/' },
    { host: 'hollowknight.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' },
  ]],
  [/\bpalworld\b/i, [
    { host: 'palworld.wiki.gg', apiPath: '/api.php', wikiPrefix: '/wiki/' },
    { host: 'palworld.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' },
  ]],
  [/\bterraria\b/i, [
    { host: 'terraria.wiki.gg', apiPath: '/api.php', wikiPrefix: '/wiki/' },
  ]],
  [/\b(?:elden ring|dark souls|sekiro|bloodborne)\b/i, [
    { host: 'eldenring.wiki.fextralife.com', apiPath: '', wikiPrefix: '/' },
  ]],
  [/\bred dead\b/i, [{ host: 'reddead.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bcyberpunk\b/i, [{ host: 'cyberpunk.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bresident evil\b|\bbiohazard\b/i, [{ host: 'residentevil.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bfallout\b/i, [{ host: 'fallout.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bsilent hill\b/i, [{ host: 'silenthill.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bcontrol\b/i, [{ host: 'control.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\balan wake\b/i, [{ host: 'alanwake.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bdisco elysium\b/i, [{ host: 'discoelysium.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bdragon age\b/i, [{ host: 'dragonage.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bgod of war\b/i, [{ host: 'godofwar.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bassassin'?s creed\b/i, [{ host: 'assassinscreed.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bpersona\b|\bshin megami|\bmetaphor\b/i, [{ host: 'megamitensei.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bmonster hunter\b/i, [{ host: 'monsterhunter.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bpok[eé]mon\b/i, [{ host: 'pokemon.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bwitcher\b/i, [{ host: 'witcher.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bdragon quest\b/i, [{ host: 'dragonquest.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bkingdom hearts\b/i, [{ host: 'kingdomhearts.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bfinal fantasy\b/i, [{ host: 'finalfantasy.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\brune factory\b/i, [{ host: 'therunefactory.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\boctopath\b/i, [{ host: 'octopathtraveler.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bcrash\b/i, [{ host: 'crashbandicoot.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bmario\b/i, [{ host: 'mariowiki.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bfantasy life\b/i, [{ host: 'fantasylife.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bstory of seasons\b|\bharvest moon\b/i, [{ host: 'harvestmoon.fandom.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bcities:\s*skylines\b/i, [{ host: 'skylines.paradoxwikis.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
  [/\bvictoria\s*3\b/i, [{ host: 'vic3.paradoxwikis.com', apiPath: '/api.php', wikiPrefix: '/wiki/' }]],
];

const HOST_API_CONFIG = {
  'en.uesp.net': '/w/api.php',
  'bg3.wiki': '/w/api.php',
  'zeldawiki.wiki': '/w/api.php',
  'hollowknight.wiki': '/w/api.php',
  'stardewvalleywiki.com': '/mediawiki/api.php',
  'www.pcgamingwiki.com': '/w/api.php',
  'pcgamingwiki.com': '/w/api.php',
  'en.wikipedia.org': '/w/api.php',
};

const ALLOWED_WIKI_HOST_RE =
  /^(?:[a-z0-9-]+\.)?(?:fandom\.com|wiki\.gg|uesp\.net|bg3\.wiki|zeldawiki\.wiki|fextralife\.com|stardewvalleywiki\.com|hollowknight\.wiki|wikipedia\.org|pcgamingwiki\.com|game8\.co|mariowiki\.com|paradoxwikis\.com|github\.io|raw\.githubusercontent\.com)$/i;

const TRANSCRIPT_HEADING_RE =
  /^(?:text|transcript|contents?|letter|diary|journal(?:\s+entry)?|document|book|note|in-game\s+text|message|entry|page\s*\d+|part\s*\d+|chapter\s*\d+|memorandum|log|file\s+contents?|text\s+contents?)/i;

const SPOILER_HEADING_RE =
  /^(?:trivia|behind\s+the\s+scenes|bugs?|gallery|references?|external\s+links?|see\s+also|appearances?|notes?|walkthrough|quest|quests|consequences?|outcomes?|acquisition|locations?|related\s+quests?|achievements?|trophies?|navigation)$/i;

function decodeHtmlEntities(str = '') {
  return String(str || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/&hellip;/gi, '...')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isFinite(code) && code > 0 && code < 65536 ? String.fromCharCode(code) : '';
    });
}

function stripHtmlClean(html = '') {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/blockquote)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function resolveWikiSources(gameName = '') {
  const g = String(gameName || '').trim();
  if (!g) return [];
  for (const [re, sources] of GAME_WIKI_SOURCES) {
    if (re.test(g)) return sources;
  }
  const slug = g
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/\b(?:edition|remastered|remake|definitive|complete|goty|hd)\b/gi, '')
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 32);
  if (slug.length >= 3) {
    return [
      { host: `${slug}.wiki.gg`, apiPath: '/api.php', wikiPrefix: '/wiki/' },
      { host: `${slug}.fandom.com`, apiPath: '/api.php', wikiPrefix: '/wiki/' },
    ];
  }
  return [];
}

function resolveFandomHost(gameName = '') {
  const sources = resolveWikiSources(gameName);
  return sources[0]?.host || '';
}

function resolveMediaWikiApiPath(host = '') {
  const lower = String(host || '').toLowerCase();
  if (HOST_API_CONFIG[lower]) return HOST_API_CONFIG[lower];
  if (/(?:fandom\.com|wiki\.gg|mariowiki\.com|paradoxwikis\.com)$/i.test(lower)) return '/api.php';
  return '';
}

async function fetchJsonSafe(url, timeoutMs = 6000) {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': DEFAULT_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function searchSingleMediaWikiSource(src, searchQuery, limit = 4) {
  if (!src?.host || !src?.apiPath) return { source: src?.host || '', hits: [] };
  const apiUrl = `https://${src.host}${src.apiPath}?action=query&list=search&srsearch=${encodeURIComponent(
    searchQuery
  )}&srlimit=${limit}&format=json`;
  const json = await fetchJsonSafe(apiUrl, 6000);
  const items = json?.query?.search || [];
  const prefix = src.wikiPrefix || '/wiki/';
  return {
    source: src.host,
    hits: items.map((s) => ({
      title: s.title,
      url: `https://${src.host}${prefix}${encodeURIComponent(String(s.title || '').replace(/ /g, '_'))}`,
      snippet: stripHtmlClean(s.snippet || '').slice(0, 200),
    })),
  };
}

async function searchGameWiki({ query = '', gameName = '' } = {}) {
  const cleanQ = String(query || '').trim();
  const cleanGame = String(gameName || '').trim();
  if (!cleanQ && !cleanGame) {
    return { ok: false, error: 'Query pencarian wiki kosong.' };
  }

  const fullQ =
    cleanGame && !cleanQ.toLowerCase().includes(cleanGame.toLowerCase().split(' ')[0])
      ? `${cleanGame} ${cleanQ}`.trim()
      : cleanQ || cleanGame;

  const sources = resolveWikiSources(cleanGame || cleanQ).filter((s) => Boolean(s.apiPath));
  const pcgwQuery = cleanGame || cleanQ;

  const tasks = sources.slice(0, 2).map((src) => searchSingleMediaWikiSource(src, fullQ, 4));

  tasks.push(
    fetchJsonSafe(
      `https://www.pcgamingwiki.com/w/api.php?action=opensearch&search=${encodeURIComponent(pcgwQuery)}&limit=3&format=json`
    ).then((arr) => {
      const titles = Array.isArray(arr?.[1]) ? arr[1] : [];
      const urls = Array.isArray(arr?.[3]) ? arr[3] : [];
      return {
        source: 'pcgamingwiki.com',
        hits: titles.map((t, idx) => ({
          title: t,
          url: urls[idx] || '',
          snippet: 'PCGamingWiki (pengaturan PC, fix crash, lokasi config, frame rate)',
        })),
      };
    })
  );

  tasks.push(
    fetchJsonSafe(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        `${fullQ} video game`
      )}&srlimit=3&format=json`
    ).then((json) => ({
      source: 'en.wikipedia.org',
      hits: (json?.query?.search || []).map((s) => ({
        title: s.title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(s.title || '').replace(/ /g, '_'))}`,
        snippet: stripHtmlClean(s.snippet || '').slice(0, 180),
      })),
    }))
  );

  const settled = await Promise.all(tasks);
  const allHits = [];
  for (const grp of settled) {
    for (const h of grp.hits || []) {
      if (h.url) allHits.push({ source: grp.source, ...h });
    }
  }

  if (allHits.length === 0) {
    return { ok: true, output: `Tidak ditemukan artikel wiki untuk "${fullQ}".` };
  }

  const formatted = allHits
    .slice(0, 8)
    .map((h, i) => `${i + 1}. [${h.source}] ${h.title}\n   URL: ${h.url}\n   Ringkasan: ${h.snippet}`)
    .join('\n');

  return { ok: true, output: `Hasil pencarian wiki untuk "${fullQ}":\n${formatted}` };
}

/**
 * Search for an in-game book, letter, journal, or note across game wikis.
 */
async function searchGameDocument({ title = '', excerpt = '', gameName = '' } = {}) {
  const cleanTitle = String(title || '').trim();
  const cleanExcerpt = String(excerpt || '').trim();
  const cleanGame = String(gameName || '').trim();
  if (!cleanTitle && !cleanExcerpt) {
    return { ok: false, error: 'Judul atau kutipan dokumen tidak boleh kosong.' };
  }

  const excerptWords = cleanExcerpt
    .replace(/[^\p{L}\p{N}\s'-]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3)
    .slice(0, 6)
    .join(' ');
  const primaryQ = cleanTitle || excerptWords;
  const secondaryQ = cleanTitle && excerptWords ? `${cleanTitle} ${excerptWords}` : `${cleanGame} ${primaryQ}`.trim();

  const sources = resolveWikiSources(cleanGame || primaryQ).filter((s) => Boolean(s.apiPath));
  let allHits = [];

  if (sources.length > 0) {
    const firstRound = await Promise.all(
      sources.slice(0, 3).map((src) => searchSingleMediaWikiSource(src, primaryQ, 5))
    );
    for (const grp of firstRound) {
      for (const h of grp.hits || []) {
        if (h.url) allHits.push({ source: grp.source, ...h });
      }
    }

    if (allHits.length === 0 && secondaryQ && secondaryQ !== primaryQ) {
      const secondRound = await Promise.all(
        sources.slice(0, 2).map((src) => searchSingleMediaWikiSource(src, secondaryQ, 5))
      );
      for (const grp of secondRound) {
        for (const h of grp.hits || []) {
          if (h.url) allHits.push({ source: grp.source, ...h });
        }
      }
    }
  }

  if (allHits.length === 0) {
    const fallbackRes = await fetchJsonSafe(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        `${cleanGame} ${primaryQ}`.trim()
      )}&srlimit=4&format=json`
    );
    for (const s of fallbackRes?.query?.search || []) {
      allHits.push({
        source: 'en.wikipedia.org',
        title: s.title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(s.title || '').replace(/ /g, '_'))}`,
        snippet: stripHtmlClean(s.snippet || '').slice(0, 200),
      });
    }
  }

  const seenUrls = new Set();
  const deduped = [];
  for (const h of allHits) {
    if (!h.url || seenUrls.has(h.url)) continue;
    seenUrls.add(h.url);
    deduped.push(h);
  }

  if (deduped.length === 0) {
    return {
      ok: true,
      output: `Tidak ditemukan teks dokumen "${primaryQ}" di wiki game${cleanGame ? ` (${cleanGame})` : ''}. Terjemahkan langsung teks yang terlihat di tangkapan layar secara utuh dan beri tahu pengguna bahwa arsip wiki lengkap belum ditemukan.`,
    };
  }

  const formatted = deduped
    .slice(0, 8)
    .map((h, i) => `${i + 1}. [${h.source}] ${h.title}\n   URL: ${h.url}\n   Cuplikan: ${h.snippet}`)
    .join('\n');

  return {
    ok: true,
    output: `Hasil pencarian dokumen "${primaryQ}":\n${formatted}`,
  };
}

function isAllowedWikiUrl(rawUrl = '') {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    if (!ALLOWED_WIKI_HOST_RE.test(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function sliceRelevantSections(text = '', sectionQuery = '', maxChars = 5500) {
  const clean = String(text || '').trim();
  if (!sectionQuery || clean.length <= maxChars) return clean.slice(0, maxChars);

  const tokens = String(sectionQuery)
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  if (tokens.length === 0) return clean.slice(0, maxChars);

  const paragraphs = clean.split(/\n{2,}/);
  const scored = paragraphs.map((p, idx) => {
    const low = p.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (low.includes(tok)) score += 1;
    }
    return { p, idx, score };
  });

  const hits = scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.idx - b.idx);
  if (hits.length === 0) return clean.slice(0, maxChars);

  let out = '';
  for (const h of hits) {
    if ((out + '\n\n' + h.p).length > maxChars) break;
    out = out ? `${out}\n\n${h.p}` : h.p;
  }
  return out || clean.slice(0, maxChars);
}

/**
 * Extract full document/transcript text from wiki HTML while removing infoboxes,
 * navboxes, and post-story spoiler sections (Trivia, Walkthrough, Outcomes, etc.).
 */
function extractFullDocumentFromHtml(html = '', { maxChars = 18000, offset = 0 } = {}) {
  let cleanedHtml = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<span[^>]*class="[^"]*mw-editsection[^"]*"[^>]*>[\s\S]*?<\/span>/gi, ' ')
    .replace(/<sup[^>]*class="[^"]*reference[^"]*"[^>]*>[\s\S]*?<\/sup>/gi, ' ')
    .replace(/<div[^>]*id="toc"[^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<div[^>]*class="[^"]*(?:navbox|catlinks|printfooter|toc|mbox)[^"]*"[^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<table[^>]*class="[^"]*(?:infobox|navbox|metadata|ambox|toccolours)[^"]*"[^>]*>[\s\S]*?<\/table>/gi, ' ');

  const headingRe = /<h([2-4])[^>]*>([\s\S]*?)<\/h\1>/gi;
  const matches = [];
  let m;
  while ((m = headingRe.exec(cleanedHtml)) !== null) {
    const title = stripHtmlClean(m[2]).replace(/\[(?:edit|sunting)\]/gi, '').trim();
    matches.push({
      level: Number(m[1]),
      title,
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  let fullDocText = '';
  let usedTranscriptSections = false;

  if (matches.length === 0) {
    fullDocText = stripHtmlClean(cleanedHtml);
  } else {
    const leadHtml = cleanedHtml.slice(0, matches[0].start);
    const leadText = stripHtmlClean(leadHtml);
    const sections = matches.map((hm, idx) => {
      const nextStart = idx + 1 < matches.length ? matches[idx + 1].start : cleanedHtml.length;
      const bodyText = stripHtmlClean(cleanedHtml.slice(hm.end, nextStart));
      return { title: hm.title, body: bodyText };
    });

    const transcriptSections = [];
    let inTranscriptBlock = false;
    for (const sec of sections) {
      if (SPOILER_HEADING_RE.test(sec.title)) {
        inTranscriptBlock = false;
        continue;
      }
      if (TRANSCRIPT_HEADING_RE.test(sec.title) || (inTranscriptBlock && /^(?:page|part|chapter|letter|entry|volume)\b/i.test(sec.title))) {
        inTranscriptBlock = true;
        if (sec.body) transcriptSections.push(`## ${sec.title}\n${sec.body}`);
      } else {
        inTranscriptBlock = false;
      }
    }

    if (transcriptSections.length > 0) {
      usedTranscriptSections = true;
      fullDocText = transcriptSections.join('\n\n');
    } else {
      const kept = [];
      if (leadText) kept.push(leadText);
      for (const sec of sections) {
        if (SPOILER_HEADING_RE.test(sec.title)) continue;
        if (!sec.body) continue;
        kept.push(`## ${sec.title}\n${sec.body}`);
      }
      fullDocText = kept.join('\n\n');
    }
  }

  fullDocText = fullDocText.trim();
  const totalLength = fullDocText.length;
  const safeOffset = Math.max(0, Math.min(Number(offset) || 0, totalLength));
  const limit = Math.max(1000, Math.min(Number(maxChars) || 18000, 30000));

  let sliceEnd = Math.min(totalLength, safeOffset + limit);
  if (sliceEnd < totalLength) {
    const boundary = fullDocText.lastIndexOf('\n', sliceEnd);
    if (boundary > safeOffset + Math.floor(limit * 0.6)) {
      sliceEnd = boundary;
    }
  }

  const text = fullDocText.slice(safeOffset, sliceEnd).trim();
  const hasMore = sliceEnd < totalLength;

  return {
    text,
    totalLength,
    offset: safeOffset,
    nextOffset: hasMore ? sliceEnd : null,
    hasMore,
    usedTranscriptSections,
  };
}

async function fetchWikiHtmlOrParse(parsed) {
  const host = parsed.hostname.toLowerCase();
  const apiPath = resolveMediaWikiApiPath(host);
  let pageTitle = '';

  if (apiPath) {
    let rawSlug = '';
    if (parsed.pathname.startsWith('/wiki/')) {
      rawSlug = parsed.pathname.slice('/wiki/'.length);
    } else if (parsed.pathname.startsWith('/w/') && parsed.pathname.length > 3) {
      rawSlug = parsed.pathname.slice('/w/'.length);
    } else if (host === 'stardewvalleywiki.com' && parsed.pathname.length > 1) {
      rawSlug = parsed.pathname.slice(1);
    }

    if (rawSlug) {
      const decodedTitle = decodeURIComponent(rawSlug);
      const apiUrl = `https://${host}${apiPath}?action=parse&page=${encodeURIComponent(
        decodedTitle
      )}&prop=text&redirects=1&format=json`;
      const json = await fetchJsonSafe(apiUrl, 9000);
      const htmlBody = json?.parse?.text?.['*'];
      if (htmlBody) {
        return {
          title: json.parse.title || decodedTitle,
          html: htmlBody,
        };
      }
      pageTitle = decodedTitle;
    }
  }

  const res = await fetch(parsed.href, {
    headers: { 'User-Agent': DEFAULT_UA, 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) {
    throw new Error(`Gagal membuka halaman (${res.status}).`);
  }
  const html = await res.text();
  const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  const extractedTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s*[|\-–].*$/, '').trim() : pageTitle;
  return {
    title: extractedTitle || parsed.href,
    html,
  };
}

async function readWikiPage({ url = '', sectionQuery = '' } = {}) {
  const parsed = isAllowedWikiUrl(url);
  if (!parsed) {
    return { ok: false, error: 'URL wiki tidak valid atau domain tidak masuk daftar sumber tepercaya.' };
  }

  try {
    const { title, html } = await fetchWikiHtmlOrParse(parsed);
    const plain = stripHtmlClean(html);
    const focused = sliceRelevantSections(plain, sectionQuery, 5500);
    return {
      ok: true,
      output: `Isi "${title}" (${parsed.hostname.toLowerCase()}):\n${focused}`,
    };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal membaca halaman wiki.' };
  }
}

/**
 * Read a full in-game document/book/letter page with infobox/spoiler stripping
 * and optional pagination for multi-chapter texts.
 */
async function readGameDocument({ url = '', offset = 0, maxChars = 18000 } = {}) {
  const parsed = isAllowedWikiUrl(url);
  if (!parsed) {
    return { ok: false, error: 'URL dokumen tidak valid atau tidak termasuk domain wiki tepercaya.' };
  }

  try {
    const { title, html } = await fetchWikiHtmlOrParse(parsed);
    const doc = extractFullDocumentFromHtml(html, { maxChars, offset });
    const header = `Dokumen: "${title}" | Sumber: ${parsed.href} | Bagian ${doc.offset}..${doc.offset + doc.text.length} dari ${doc.totalLength} karakter${doc.hasMore ? ` (masih ada lanjutan, panggil lagi read_game_document dengan offset=${doc.nextOffset})` : ' (TEKS LENGKAP SELESAI)'}`;
    return {
      ok: true,
      url: parsed.href,
      title,
      hasMore: doc.hasMore,
      nextOffset: doc.nextOffset,
      totalLength: doc.totalLength,
      output: `${header}\n\n${doc.text}`,
    };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal membaca dokumen game.' };
  }
}

module.exports = {
  isAllowedWikiUrl,
  resolveWikiSources,
  resolveFandomHost,
  extractFullDocumentFromHtml,
  searchGameWiki,
  readWikiPage,
  searchGameDocument,
  readGameDocument,
};
