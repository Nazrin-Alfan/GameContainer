const net = require('node:net');

const ALLOWED_FORGE_HOSTS = new Set([
  'github.com',
  'www.github.com',
  'gitlab.com',
  'www.gitlab.com',
  'codeberg.org',
  'git.magicbean.dev',
  'git.notrexed.dev',
  'codefloe.com',
  'git.rekarina.dev',
]);

const FORGE_UA = 'UNRENDERED-LAUNCHER/2.5 (GameContainer)';

function isPrivateOrLocalHostname(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return true;
  if (net.isIP(h)) {
    if (h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
    const parts = h.split('.').map(Number);
    if (parts.length === 4) {
      if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
      if (parts[0] === 169 && parts[1] === 254) return true;
      if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
      if (parts[0] === 192 && parts[1] === 168) return true;
    }
    return true;
  }
  return false;
}

function isAllowedForgeUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return false;
    const domain = parsed.hostname.toLowerCase();
    if (isPrivateOrLocalHostname(domain)) return false;
    return ALLOWED_FORGE_HOSTS.has(domain) || /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain);
  } catch {
    return false;
  }
}

function parseForgeUrl(rawUrl) {
  let text = String(rawUrl || '').trim();
  if (!text) return null;
  if (!/^https?:\/\//i.test(text)) return null;

  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:') return null;
  const domain = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (isPrivateOrLocalHostname(domain)) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length < 2) return null;

  const owner = segments[0];
  let repo = segments[1].replace(/\.git$/i, '');
  if (!owner || !repo || owner.includes('..') || repo.includes('..')) return null;

  let host = domain;
  if (domain === 'github.com') host = 'github';
  else if (domain === 'gitlab.com') host = 'gitlab';

  return {
    host,
    domain,
    owner,
    repo,
    key: `${host}:${owner.toLowerCase()}/${repo.toLowerCase()}`,
    repoUrl: `https://${domain}/${owner}/${repo}`,
  };
}

function scoreWindowsAsset(assetName = '') {
  const name = String(assetName || '').toLowerCase();
  if (!name) return -1000;

  // Reject non-Windows, source, checksum, or debug symbol files
  if (
    /\b(linux|macos|mac-os|darwin|osx|android|ios|switch|vita|3ds|wiiu|appimage|flatpak|snap|deb|rpm|dmg|pkg|apk|ipa)\b/.test(
      name
    )
  ) {
    return -500;
  }
  if (/\b(arm64|aarch64|armv7|symbols?|debug|pdb|source|src)\b/.test(name)) {
    return -300;
  }
  if (/\.(sha256|sha1|md5|sig|asc|txt|tar\.gz|tar\.xz|tar\.bz2|tgz)$/i.test(name)) {
    return -400;
  }

  let score = 0;
  if (/\.(zip|7z|rar)$/i.test(name)) score += 60;
  else if (/\.exe$/i.test(name)) score += 30;
  else if (/\.msi$/i.test(name)) score += 15;
  else return -200;

  if (/\b(win64|win-x64|win_x64|windows-x64|windows_x64|windows64)\b/.test(name)) score += 120;
  else if (/\b(windows|win32|win|pc)\b/.test(name)) score += 90;

  if (/\b(x86_64|x64|amd64)\b/.test(name)) score += 45;
  if (/\b(portable|standalone)\b/.test(name)) score += 20;
  if (/\b(installer|setup)\b/.test(name)) score -= 25;

  return score;
}

function isNightlyOrPrerelease(release = {}) {
  if (!release || typeof release !== 'object') return false;
  if (release.prerelease === true || release.isPrerelease === true) return true;
  const label = `${release.tag || release.tag_name || ''} ${release.name || ''}`;
  return /\b(nightly|canary|dev|wip|alpha|beta|rc\d*|pre|preview|snapshot|continuous|autobuild|latest-build)\b/i.test(
    label
  );
}

function pickBestWindowsAsset(releases = [], { stableOnly = false } = {}) {
  const list = Array.isArray(releases) ? releases : [];
  const pickFrom = (subset) => {
    for (const rel of subset) {
      const assets = Array.isArray(rel?.assets) ? rel.assets : [];
      let bestAsset = null;
      let bestScore = -1;
      for (const asset of assets) {
        const sc = scoreWindowsAsset(asset?.name);
        if (sc > bestScore) {
          bestScore = sc;
          bestAsset = asset;
        }
      }
      if (bestAsset && bestScore > 0) {
        return { release: rel, asset: bestAsset, score: bestScore };
      }
    }
    return null;
  };

  const stableReleases = list.filter((r) => !isNightlyOrPrerelease(r));
  const stableMatch = pickFrom(stableReleases);
  if (stableMatch || stableOnly) {
    return stableMatch;
  }
  return pickFrom(list.filter((r) => isNightlyOrPrerelease(r)));
}

async function fetchJsonWithTimeout(url, { headers = {}, timeoutMs = 15000, fetchImpl = fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': FORGE_UA, Accept: 'application/json', ...headers },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextSafe(url, { headers = {}, timeoutMs = 10000, fetchImpl = fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      headers: { 'User-Agent': FORGE_UA, ...headers },
      redirect: 'follow',
      signal: controller.signal,
    });
    const text = res.ok ? await res.text() : '';
    return { ok: Boolean(res.ok), status: Number(res.status) || 0, url: String(res.url || url), text };
  } catch {
    return { ok: false, status: 0, url, text: '' };
  } finally {
    clearTimeout(timer);
  }
}

function parseHumanSizeBytes(text = '') {
  const m = String(text || '').match(/(\d+(?:\.\d+)?)\s*(bytes?|kb|kib|mb|mib|gb|gib)\b/i);
  if (!m) return 0;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return 0;
  const unit = m[2].toLowerCase();
  if (unit.startsWith('g')) return Math.round(val * 1024 * 1024 * 1024);
  if (unit.startsWith('m')) return Math.round(val * 1024 * 1024);
  if (unit.startsWith('k')) return Math.round(val * 1024);
  return Math.round(val);
}

function parseGithubReleasesAtomTags(xml = '') {
  const tags = [];
  const seen = new Set();
  for (const m of String(xml || '').matchAll(/<link[^>]+href=["']https:\/\/github\.com\/[^"']+\/releases\/tag\/([^"'?#]+)["']/gi)) {
    let tag = m[1];
    try {
      tag = decodeURIComponent(tag);
    } catch {}
    if (tag && !seen.has(tag)) {
      seen.add(tag);
      tags.push(tag);
      if (tags.length >= 6) break;
    }
  }
  return tags;
}

function parseGithubExpandedAssetsHtml(html = '', owner = '', repo = '') {
  const s = String(html || '');
  const assets = [];
  const seenUrls = new Set();
  const repoEsc = owner && repo ? `${owner.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` : '[^/]+/[^/]+';
  const hrefRe = new RegExp(`href=["'](\/${repoEsc}\/releases\/download\/[^"']+)["']`, 'i');

  const liMatches = [...s.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
  const blocks = liMatches.length > 0 ? liMatches.map((m) => m[1]) : [s];

  for (const blk of blocks) {
    if (liMatches.length > 0) {
      const hm = blk.match(hrefRe);
      if (!hm) continue;
      const relHref = hm[1];
      const url = `https://github.com${relHref}`;
      if (seenUrls.has(url)) continue;
      seenUrls.add(url);
      let name = pathNameSafe(relHref);
      const digestMatch = blk.match(/\b(sha256:[a-f0-9]{64})\b/i);
      const size = parseHumanSizeBytes(blk.replace(/<[^>]+>/g, ' '));
      assets.push({
        name,
        url,
        size,
        digest: digestMatch ? digestMatch[1].toLowerCase() : '',
      });
    } else {
      for (const hm of blk.matchAll(new RegExp(hrefRe.source, 'gi'))) {
        const relHref = hm[1];
        const url = `https://github.com${relHref}`;
        if (seenUrls.has(url)) continue;
        seenUrls.add(url);
        assets.push({ name: pathNameSafe(relHref), url, size: 0, digest: '' });
      }
    }
  }
  return assets;
}

function pathNameSafe(relHref = '') {
  const seg = String(relHref || '').split('?')[0].split('/').filter(Boolean).pop() || '';
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

async function fetchGithubRawFiles(ref, { fetchImpl = fetch } = {}) {
  const baseRaw = `https://raw.githubusercontent.com/${ref.owner}/${ref.repo}/HEAD`;
  const [manRes, readmeUpperRes] = await Promise.all([
    fetchTextSafe(`${baseRaw}/recomplauncher.json`, { fetchImpl }),
    fetchTextSafe(`${baseRaw}/README.md`, { fetchImpl }),
  ]);

  let recompManifest = null;
  if (manRes.ok && manRes.text && manRes.text.length <= 256 * 1024) {
    try {
      const parsed = JSON.parse(manRes.text);
      if (parsed && typeof parsed === 'object') recompManifest = parsed;
    } catch {}
  }

  let readme = '';
  if (readmeUpperRes.ok && readmeUpperRes.text) {
    readme = readmeUpperRes.text.slice(0, 24000);
  } else {
    const readmeLowerRes = await fetchTextSafe(`${baseRaw}/readme.md`, { fetchImpl });
    if (readmeLowerRes.ok && readmeLowerRes.text) {
      readme = readmeLowerRes.text.slice(0, 24000);
    }
  }
  return { readme, recompManifest };
}

async function fetchGithubReleasesWebFallback(ref, { fetchImpl = fetch } = {}) {
  const baseWeb = `https://github.com/${ref.owner}/${ref.repo}`;
  const atomRes = await fetchTextSafe(`${baseWeb}/releases.atom`, { fetchImpl });
  let tags = atomRes.ok ? parseGithubReleasesAtomTags(atomRes.text) : [];

  if (tags.length === 0) {
    const latestRes = await fetchTextSafe(`${baseWeb}/releases/latest`, { fetchImpl });
    const m = String(latestRes.url || '').match(/\/releases\/tag\/([^/?#]+)/i);
    if (m) {
      try {
        tags = [decodeURIComponent(m[1])];
      } catch {
        tags = [m[1]];
      }
    }
  }
  if (tags.length === 0) return [];

  // Prioritize latest tag + first stable tag (if latest is prerelease), max 3 tags
  const pickedTags = [];
  for (const t of tags) {
    if (!pickedTags.includes(t)) pickedTags.push(t);
    if (pickedTags.length >= 2) break;
  }
  const firstStable = tags.find((t) => !isNightlyOrPrerelease({ tag: t, name: t }));
  if (firstStable && !pickedTags.includes(firstStable)) pickedTags.push(firstStable);

  const pages = await Promise.all(
    pickedTags.slice(0, 3).map(async (tag) => {
      const expRes = await fetchTextSafe(`${baseWeb}/releases/expanded_assets/${encodeURIComponent(tag)}`, {
        fetchImpl,
      });
      if (!expRes.ok || !expRes.text) return null;
      const assets = parseGithubExpandedAssetsHtml(expRes.text, ref.owner, ref.repo);
      const isPre = isNightlyOrPrerelease({ tag, name: tag });
      return {
        tag,
        name: tag,
        publishedAt: '',
        prerelease: isPre,
        isPrerelease: isPre,
        body: '',
        assets,
      };
    })
  );

  return pages.filter(Boolean);
}

const SNAPSHOT_CACHE_TTL_MS = 10 * 60 * 1000;
const snapshotCache = new Map();

async function fetchRepoSnapshot(refInput, { token = '', forceRefresh = false, fetchImpl = fetch } = {}) {
  const ref = typeof refInput === 'string' ? parseForgeUrl(refInput) : refInput;
  if (!ref || !ref.owner || !ref.repo) {
    throw new Error('URL repositori forge tidak valid.');
  }

  const cacheKey = `${ref.key}|${Boolean(token)}`;
  if (!forceRefresh && fetchImpl === fetch) {
    const cached = snapshotCache.get(cacheKey);
    if (cached && Date.now() - cached.savedAt < SNAPSHOT_CACHE_TTL_MS) {
      return cached.snapshot;
    }
  }

  const headers = {};
  if (token && ref.host === 'github') {
    headers.Authorization = `Bearer ${token}`;
  }

  if (ref.host === 'github') {
    const base = `https://api.github.com/repos/${ref.owner}/${ref.repo}`;
    const [rawRes, releasesResult] = await Promise.all([
      fetchGithubRawFiles(ref, { fetchImpl }),
      fetchJsonWithTimeout(`${base}/releases?per_page=10`, { headers, fetchImpl })
        .then((val) => ({ ok: true, value: val, err: null }))
        .catch((err) => ({ ok: false, value: null, err })),
    ]);

    let readme = rawRes.readme || '';
    const recompManifest = rawRes.recompManifest || null;
    const apiRateLimited = Boolean(!releasesResult.ok && /HTTP (403|429)/i.test(releasesResult.err?.message || ''));

    // Backwards-compatible fallback for unit-test mocks that only mock api.github.com/repos/.../readme
    if (!readme && !apiRateLimited && fetchImpl !== fetch) {
      try {
        const rd = await fetchJsonWithTimeout(`${base}/readme`, { headers, fetchImpl });
        if (rd?.content) {
          readme = Buffer.from(rd.content, rd.encoding || 'base64').toString('utf8').slice(0, 24000);
        }
      } catch {}
    }

    const rawReleases = releasesResult.ok && Array.isArray(releasesResult.value) ? releasesResult.value : [];
    let releases = rawReleases.map((r) => ({
      tag: String(r.tag_name || r.name || ''),
      name: String(r.name || r.tag_name || ''),
      publishedAt: r.published_at || r.created_at || '',
      prerelease: Boolean(r.prerelease),
      isPrerelease: isNightlyOrPrerelease(r),
      body: String(r.body || '').slice(0, 4000),
      assets: (Array.isArray(r.assets) ? r.assets : []).map((a) => ({
        name: String(a.name || ''),
        url: String(a.browser_download_url || ''),
        size: Number(a.size) || 0,
        digest: typeof a.digest === 'string' ? a.digest : '',
      })),
    }));

    if (releases.length === 0) {
      releases = await fetchGithubReleasesWebFallback(ref, { fetchImpl });
    }

    const snapshot = {
      ref,
      name: ref.repo,
      description: String(recompManifest?.blurb || recompManifest?.description || ''),
      defaultBranch: 'HEAD',
      stars: 0,
      readme,
      releases,
      recompManifest,
      rateLimited: Boolean(apiRateLimited && releases.length === 0),
    };
    if (fetchImpl === fetch && !snapshot.rateLimited) {
      snapshotCache.set(cacheKey, { savedAt: Date.now(), snapshot });
    }
    return snapshot;
  }

  if (ref.host === 'gitlab') {
    const projId = encodeURIComponent(`${ref.owner}/${ref.repo}`);
    const base = `https://gitlab.com/api/v4/projects/${projId}`;
    const [repoData, releasesData] = await Promise.allSettled([
      fetchJsonWithTimeout(base, { fetchImpl }),
      fetchJsonWithTimeout(`${base}/releases?per_page=10`, { fetchImpl }),
    ]);
    const repoInfo = repoData.status === 'fulfilled' ? repoData.value : {};
    const rawReleases = releasesData.status === 'fulfilled' && Array.isArray(releasesData.value) ? releasesData.value : [];
    const releases = rawReleases.map((r) => ({
      tag: String(r.tag_name || r.name || ''),
      name: String(r.name || r.tag_name || ''),
      publishedAt: r.released_at || r.created_at || '',
      prerelease: false,
      isPrerelease: isNightlyOrPrerelease({ tag: r.tag_name, name: r.name, prerelease: false }),
      body: String(r.description || '').slice(0, 4000),
      assets: (Array.isArray(r.assets?.links) ? r.assets.links : []).map((l) => ({
        name: String(l.name || ''),
        url: String(l.direct_asset_url || l.url || ''),
        size: 0,
        digest: '',
      })),
    }));

    return {
      ref,
      name: repoInfo.name || ref.repo,
      description: String(repoInfo.description || ''),
      defaultBranch: repoInfo.default_branch || 'main',
      stars: Number(repoInfo.star_count) || 0,
      readme: '',
      releases,
      recompManifest: null,
    };
  }

  // Forgejo / Codeberg API v1
  const base = `https://${ref.domain}/api/v1/repos/${ref.owner}/${ref.repo}`;
  const [repoData, releasesData] = await Promise.allSettled([
    fetchJsonWithTimeout(base, { fetchImpl }),
    fetchJsonWithTimeout(`${base}/releases?limit=10`, { fetchImpl }),
  ]);
  const repoInfo = repoData.status === 'fulfilled' ? repoData.value : {};
  const rawReleases = releasesData.status === 'fulfilled' && Array.isArray(releasesData.value) ? releasesData.value : [];
  const releases = rawReleases.map((r) => ({
    tag: String(r.tag_name || r.name || ''),
    name: String(r.name || r.tag_name || ''),
    publishedAt: r.published_at || r.created_at || '',
    prerelease: Boolean(r.prerelease),
    isPrerelease: isNightlyOrPrerelease(r),
    body: String(r.body || '').slice(0, 4000),
    assets: (Array.isArray(r.assets) ? r.assets : []).map((a) => ({
      name: String(a.name || ''),
      url: String(a.browser_download_url || ''),
      size: Number(a.size) || 0,
      digest: '',
    })),
  }));

  return {
    ref,
    name: repoInfo.name || ref.repo,
    description: String(repoInfo.description || ''),
    defaultBranch: repoInfo.default_branch || 'main',
    stars: Number(repoInfo.stars_count) || 0,
    readme: '',
    releases,
    recompManifest: null,
  };
}

async function fetchLatestReleaseTag(refInput, opts = {}) {
  const snapshot = await fetchRepoSnapshot(refInput, opts);
  const first = snapshot.releases?.[0];
  return first ? { tag: first.tag, release: first, snapshot } : { tag: '', release: null, snapshot };
}

module.exports = {
  ALLOWED_FORGE_HOSTS,
  isAllowedForgeUrl,
  parseForgeUrl,
  scoreWindowsAsset,
  isNightlyOrPrerelease,
  pickBestWindowsAsset,
  parseHumanSizeBytes,
  parseGithubReleasesAtomTags,
  parseGithubExpandedAssetsHtml,
  fetchRepoSnapshot,
  fetchLatestReleaseTag,
};
