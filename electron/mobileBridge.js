const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const QRCode = require('qrcode');

const ALLOWED_MOBILE_SETTINGS_KEYS = [
  'aiSpoilerFree',
  'aiAcpPermissionMode',
  'gameBarPinnedWidgets',
  'gameBarHudOpacity',
  'gameBarHudClickThrough',
  'gameBarHudPosition',
  'replayDurationSec',
  'breakReminderMinutes',
];

const SECRET_SETTINGS_KEYS = [
  'aiApiKey',
  'aiApiKeyEnc',
  'rawgApiKey',
  'igdbClientId',
  'igdbClientSecret',
  'steamGridDbApiKey',
  'googleApiKey',
  'googleCx',
  'aiCustomHeaders',
];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

const VIRTUAL_ADAPTER_RE = /(vethernet|wsl|hyper-v|docker|vmware|virtualbox|vbox|loopback|tailscale|zerotier|hamachi|bluetooth)/i;
const SESSION_COOKIE_NAME = 'gc_mobile_session';
const MAX_JSON_BODY_BYTES = 10 * 1024 * 1024;
const PAIR_MAX_ATTEMPTS = 8;
const PAIR_WINDOW_MS = 5 * 60 * 1000;

function scoreInterface(name, address) {
  let score = 0;
  if (address.startsWith('192.168.')) score += 100;
  else if (address.startsWith('10.')) score += 80;
  else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) score += 60;
  else if (address.startsWith('169.254.')) score -= 100;

  if (/wi-?fi|wlan|wireless/i.test(name)) score += 30;
  else if (/ethernet|lan/i.test(name)) score += 20;

  if (VIRTUAL_ADAPTER_RE.test(name)) score -= 120;
  return score;
}

function getLanInterfaces() {
  const ifaces = os.networkInterfaces();
  const list = [];
  for (const [name, addrs] of Object.entries(ifaces || {})) {
    if (!Array.isArray(addrs)) continue;
    for (const info of addrs) {
      if (!info || info.internal) continue;
      if (info.family !== 'IPv4' && info.family !== 4) continue;
      const address = String(info.address || '').trim();
      if (!address) continue;
      list.push({
        name,
        address,
        netmask: info.netmask || '',
        isVirtual: VIRTUAL_ADAPTER_RE.test(name) || address.startsWith('169.254.'),
        score: scoreInterface(name, address),
      });
    }
  }
  list.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
  return list.map(({ name, address, netmask, isVirtual }) => ({
    name,
    address,
    netmask,
    isVirtual,
  }));
}

function sanitizeSettingsForMobile(settings) {
  if (!settings || typeof settings !== 'object') return settings;
  const copy = { ...settings };
  const hasAiApiKey = Boolean(copy.aiApiKey || copy.aiApiKeyEnc);
  for (const key of SECRET_SETTINGS_KEYS) {
    delete copy[key];
  }
  copy.hasAiApiKey = hasAiApiKey;
  return copy;
}

function rewriteMediaUrlsForMobile(val, seen = new WeakSet()) {
  if (typeof val === 'string') {
    if (val.startsWith('gamecover://media/')) {
      return `/media/cover/${val.slice('gamecover://media/'.length)}`;
    }
    if (val.startsWith('gamecapture://media/')) {
      return `/media/capture/${val.slice('gamecapture://media/'.length)}`;
    }
    return val;
  }
  if (!val || typeof val !== 'object') return val;
  if (seen.has(val)) return val;
  seen.add(val);

  if (Array.isArray(val)) {
    return val.map((item) => rewriteMediaUrlsForMobile(item, seen));
  }
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (k === 'settings' && v && typeof v === 'object' && !Array.isArray(v)) {
      out[k] = rewriteMediaUrlsForMobile(sanitizeSettingsForMobile(v), seen);
    } else {
      out[k] = rewriteMediaUrlsForMobile(v, seen);
    }
  }
  return out;
}

function parseCookies(header = '') {
  const out = {};
  const raw = String(header || '');
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function generateSixDigitPin() {
  return String(crypto.randomInt(100000, 1000000));
}

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function inferDeviceName(userAgent = '', explicitName = '') {
  const cleanExplicit = String(explicitName || '').trim().slice(0, 60);
  if (cleanExplicit) return cleanExplicit;
  const ua = String(userAgent || '');
  if (/iphone/i.test(ua)) return 'iPhone';
  if (/ipad/i.test(ua)) return 'iPad';
  if (/android/i.test(ua)) return 'Android';
  if (/windows/i.test(ua)) return 'Windows Browser';
  if (/macintosh|mac os/i.test(ua)) return 'Mac Browser';
  return 'Mobile Browser';
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  if (res.writableEnded) return;
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = MAX_JSON_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload terlalu besar.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Format JSON tidak valid.'), { statusCode: 400 }));
      }
    });
    req.on('error', (err) => reject(err));
  });
}

function serveMediaFileWithRange(req, res, filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
  } catch {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const total = stat.size;
  const rangeHeader = req.headers.range;

  if (rangeHeader && typeof rangeHeader === 'string') {
    const m = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(total - 1, Number(m[2])) : total - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(end - start + 1),
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=60',
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    'Accept-Ranges': 'bytes',
    'Content-Length': String(total),
    'Content-Type': contentType,
    'Cache-Control': 'private, max-age=60',
  });
  fs.createReadStream(filePath).pipe(res);
}

const ZELDAMODS_UPSTREAM_ORIGIN = 'https://objmap.zeldamods.org';
const ZELDAMODS_PROXY_PREFIX = '/api/mobile/map-proxy/zeldamods';

async function proxyZeldaModsRequest(req, res, pathname, search = '') {
  const relRaw = pathname.slice(ZELDAMODS_PROXY_PREFIX.length) || '/';
  const relPath = relRaw.startsWith('/') ? relRaw : `/${relRaw}`;
  let upstreamUrl;
  try {
    upstreamUrl = new URL(`${relPath}${search || ''}`, ZELDAMODS_UPSTREAM_ORIGIN);
  } catch {
    return sendJson(res, 400, { ok: false, error: 'Path proxy peta tidak valid.' });
  }
  if (upstreamUrl.origin !== ZELDAMODS_UPSTREAM_ORIGIN) {
    return sendJson(res, 403, { ok: false, error: 'Origin peta tidak diizinkan.' });
  }

  let upstreamRes;
  try {
    upstreamRes = await fetch(upstreamUrl.href, {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    return sendJson(res, 502, {
      ok: false,
      error: `Gagal memuat peta dari ZeldaMods: ${err?.message || 'network error'}`,
    });
  }

  const contentType = upstreamRes.headers.get('content-type') || 'application/octet-stream';
  const isHtml = contentType.includes('text/html');
  const cacheControl = isHtml ? 'no-cache' : 'public, max-age=86400';

  if (req.method === 'HEAD') {
    res.writeHead(upstreamRes.status, {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
    });
    res.end();
    return;
  }

  let bodyBuf = Buffer.from(await upstreamRes.arrayBuffer());
  if (isHtml) {
    const html = bodyBuf
      .toString('utf8')
      .replaceAll('src="/assets/', `src="${ZELDAMODS_PROXY_PREFIX}/assets/`)
      .replaceAll('href="/assets/', `href="${ZELDAMODS_PROXY_PREFIX}/assets/`)
      .replace(/<script[^>]*cloudflareinsights\.com[^>]*><\/script>/gi, '');
    bodyBuf = Buffer.from(html, 'utf8');
  } else if (contentType.includes('javascript') && relPath.startsWith('/assets/')) {
    const js = bodyBuf
      .toString('utf8')
      .replaceAll(`${ZELDAMODS_UPSTREAM_ORIGIN}/game_files`, `${ZELDAMODS_PROXY_PREFIX}/game_files`)
      .replaceAll('"/icons/', `"${ZELDAMODS_PROXY_PREFIX}/icons/`)
      .replaceAll("'/icons/", `'${ZELDAMODS_PROXY_PREFIX}/icons/`)
      .replaceAll('`/icons/', `\`${ZELDAMODS_PROXY_PREFIX}/icons/`)
      .replaceAll('"/rupee.svg"', `"${ZELDAMODS_PROXY_PREFIX}/rupee.svg"`)
      .replaceAll("'/rupee.svg'", `'${ZELDAMODS_PROXY_PREFIX}/rupee.svg'`)
      .replaceAll('`/rupee.svg`', `\`${ZELDAMODS_PROXY_PREFIX}/rupee.svg\``);
    bodyBuf = Buffer.from(js, 'utf8');
  } else if (contentType.includes('text/css') && relPath.startsWith('/assets/')) {
    const css = bodyBuf
      .toString('utf8')
      .replaceAll('url(/assets/', `url(${ZELDAMODS_PROXY_PREFIX}/assets/`)
      .replaceAll('url("/assets/', `url("${ZELDAMODS_PROXY_PREFIX}/assets/`);
    bodyBuf = Buffer.from(css, 'utf8');
  }

  res.writeHead(upstreamRes.status, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
  });
  res.end(bodyBuf);
}

function createMobileBridge(deps = {}) {
  const {
    distDir = '',
    assetsDir = '',
    devServerUrl = '',
    loadSettings = () => ({}),
    getCoversDir = () => '',
    getCapturesDir = () => '',
    resolveSafeCoverPath = () => null,
    resolveSafeCapturePath = () => null,
    rpcHandlers = {},
    onGpsTelemetry = null,
    onStatusChanged = () => {},
  } = deps;

  let server = null;
  let running = false;
  let currentPort = 47821;
  let preferredIp = '';
  let currentPin = generateSixDigitPin();
  let qrDataUrl = '';
  let qrSvg = '';
  let lastError = '';
  let keepaliveTimer = null;

  const sessions = new Map(); // token -> { id, deviceName, userAgent, ip, pairedAt, lastSeenAt }
  const sseClients = new Map(); // res -> { token, sessionId }
  const pairAttempts = new Map(); // ip -> { count, resetAt }

  function pickSelectedIp(interfaces) {
    if (preferredIp && interfaces.some((i) => i.address === preferredIp)) {
      return preferredIp;
    }
    return interfaces[0]?.address || '127.0.0.1';
  }

  async function refreshQrArtifacts() {
    const interfaces = getLanInterfaces();
    const selectedIp = pickSelectedIp(interfaces);
    const primaryUrl = `http://${selectedIp}:${currentPort}/?mode=mobile`;
    const pairUrl = `${primaryUrl}&pair=${currentPin}`;
    try {
      qrDataUrl = await QRCode.toDataURL(pairUrl, {
        width: 220,
        margin: 2,
        color: { dark: '#071801', light: '#FFFFFF' },
      });
      qrSvg = await QRCode.toString(pairUrl, {
        type: 'svg',
        margin: 1,
        width: 220,
        color: { dark: '#071801', light: '#FFFFFF' },
      });
    } catch {
      qrDataUrl = '';
      qrSvg = '';
    }
  }

  function getStatus() {
    const interfaces = getLanInterfaces();
    const selectedIp = pickSelectedIp(interfaces);
    const primaryUrl = `http://${selectedIp}:${currentPort}/?mode=mobile`;
    const pairUrl = `${primaryUrl}&pair=${currentPin}`;
    const activeSessions = Array.from(sessions.values()).map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      ip: s.ip,
      pairedAt: s.pairedAt,
      lastSeenAt: s.lastSeenAt,
    }));
    return {
      running,
      port: currentPort,
      pin: currentPin,
      primaryUrl,
      pairUrl,
      qrDataUrl,
      qrSvg,
      interfaces,
      selectedIp,
      sessions: activeSessions,
      error: lastError,
    };
  }

  function notifyStatus() {
    try {
      onStatusChanged(getStatus());
    } catch {
      // ignore listener errors
    }
  }

  function extractAuthToken(req) {
    const auth = String(req.headers.authorization || '');
    if (auth.toLowerCase().startsWith('bearer ')) {
      const t = auth.slice(7).trim();
      if (t) return t;
    }
    const cookies = parseCookies(req.headers.cookie);
    return cookies[SESSION_COOKIE_NAME] || '';
  }

  function authenticateRequest(req) {
    const token = extractAuthToken(req);
    if (!token) return null;
    const session = sessions.get(token);
    if (!session) return null;
    session.lastSeenAt = new Date().toISOString();
    return { token, session };
  }

  function checkRateLimit(clientIp) {
    const now = Date.now();
    const entry = pairAttempts.get(clientIp);
    if (!entry || now > entry.resetAt) {
      return { blocked: false, remaining: PAIR_MAX_ATTEMPTS };
    }
    if (entry.count >= PAIR_MAX_ATTEMPTS) {
      return { blocked: true, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
    }
    return { blocked: false, remaining: PAIR_MAX_ATTEMPTS - entry.count };
  }

  function recordFailedAttempt(clientIp) {
    const now = Date.now();
    const entry = pairAttempts.get(clientIp);
    if (!entry || now > entry.resetAt) {
      pairAttempts.set(clientIp, { count: 1, resetAt: now + PAIR_WINDOW_MS });
    } else {
      entry.count += 1;
    }
  }

  function clearFailedAttempts(clientIp) {
    pairAttempts.delete(clientIp);
  }

  function proxyToDevServer(req, res, pathnameAndSearch) {
    try {
      const target = new URL(pathnameAndSearch, devServerUrl);
      const headers = { ...req.headers, host: target.host };
      const proxyReq = http.request(
        {
          hostname: target.hostname,
          port: target.port || 80,
          path: target.pathname + target.search,
          method: req.method,
          headers,
        },
        (proxyRes) => {
          res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
          proxyRes.pipe(res);
        }
      );
      proxyReq.on('error', () => {
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
        }
        res.end('Dev server Vite tidak merespons.');
      });
      req.pipe(proxyReq);
    } catch {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Gagal meneruskan ke dev server.');
    }
  }

  function serveStaticFromDist(res, pathname) {
    if (!distDir || !fs.existsSync(distDir)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Build frontend belum tersedia (jalankan npm run build).');
      return;
    }
    let cleanRel;
    try {
      cleanRel = decodeURIComponent(pathname || '/').replace(/^\/+/, '');
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }
    const rootResolved = path.resolve(distDir);
    let candidate = cleanRel ? path.resolve(rootResolved, cleanRel) : path.join(rootResolved, 'index.html');

    if (!candidate.startsWith(rootResolved + path.sep) && candidate !== path.join(rootResolved, 'index.html')) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
      candidate = path.join(rootResolved, 'index.html');
    }
    if (!fs.existsSync(candidate)) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(candidate).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    fs.createReadStream(candidate).pipe(res);
  }

  async function handleRequest(req, res) {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = reqUrl.pathname;
    const method = (req.method || 'GET').toUpperCase();
    const clientIp = String(req.socket?.remoteAddress || 'unknown').replace(/^::ffff:/, '');

    if (method === 'GET' && pathname === '/api/mobile/session') {
      const auth = authenticateRequest(req);
      return sendJson(res, 200, {
        authenticated: Boolean(auth),
        session: auth
          ? {
              id: auth.session.id,
              deviceName: auth.session.deviceName,
              pairedAt: auth.session.pairedAt,
            }
          : null,
        hostName: os.hostname(),
      });
    }

    if (method === 'POST' && pathname === '/api/mobile/pair') {
      const rate = checkRateLimit(clientIp);
      if (rate.blocked) {
        return sendJson(
          res,
          429,
          {
            ok: false,
            error: `Terlalu banyak percobaan PIN salah. Coba lagi dalam ${rate.retryAfterSec} detik.`,
          },
          { 'Retry-After': String(rate.retryAfterSec) }
        );
      }
      let body;
      try {
        body = await readJsonBody(req, 16 * 1024);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
      const submittedPin = String(body?.pin || '').trim();
      if (!submittedPin || !timingSafeEqualStr(submittedPin, currentPin)) {
        recordFailedAttempt(clientIp);
        return sendJson(res, 401, { ok: false, error: 'PIN pairing tidak valid.' });
      }

      clearFailedAttempts(clientIp);
      const token = crypto.randomBytes(32).toString('hex');
      const nowIso = new Date().toISOString();
      const sessionObj = {
        id: `dev-${crypto.randomUUID().slice(0, 8)}`,
        deviceName: inferDeviceName(req.headers['user-agent'], body?.deviceName),
        userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
        ip: clientIp,
        pairedAt: nowIso,
        lastSeenAt: nowIso,
      };
      sessions.set(token, sessionObj);
      notifyStatus();
      return sendJson(
        res,
        200,
        {
          ok: true,
          session: {
            id: sessionObj.id,
            deviceName: sessionObj.deviceName,
            pairedAt: sessionObj.pairedAt,
          },
        },
        {
          'Set-Cookie': `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`,
        }
      );
    }

    if (method === 'POST' && pathname === '/api/mobile/logout') {
      const auth = authenticateRequest(req);
      if (auth) {
        sessions.delete(auth.token);
        for (const [sseRes, info] of sseClients.entries()) {
          if (info.token === auth.token) {
            sseClients.delete(sseRes);
            try {
              sseRes.end();
            } catch {}
          }
        }
        notifyStatus();
      }
      return sendJson(
        res,
        200,
        { ok: true },
        { 'Set-Cookie': `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0` }
      );
    }

    if (method === 'POST' && pathname === '/api/gps/telemetry') {
      const isLoopback =
        clientIp === '127.0.0.1' || clientIp === '::1' || clientIp === '::ffff:127.0.0.1';
      if (!isLoopback) {
        return sendJson(res, 403, { ok: false, error: 'Telemetry GPS hanya diizinkan dari loopback PC lokal.' });
      }
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
      if (typeof onGpsTelemetry !== 'function') {
        return sendJson(res, 501, { ok: false, error: 'GPS telemetry handler tidak aktif.' });
      }
      const resPayload = onGpsTelemetry(body || {});
      return sendJson(res, resPayload?.ok ? 200 : 400, resPayload || { ok: false });
    }

    if (method === 'POST' && pathname === '/api/mobile/rpc') {
      const auth = authenticateRequest(req);
      if (!auth) {
        return sendJson(res, 401, { ok: false, error: 'Sesi belum terautentikasi. Silakan pairing ulang.' });
      }
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return sendJson(res, err.statusCode || 400, { ok: false, error: err.message });
      }
      const rpcMethod = String(body?.method || '').trim();
      if (!rpcMethod || !Object.prototype.hasOwnProperty.call(rpcHandlers, rpcMethod)) {
        return sendJson(res, 403, { ok: false, error: 'Metode tidak diizinkan untuk akses mobile.' });
      }
      const args = Array.isArray(body?.args) ? body.args : [];
      try {
        const rawResult = await rpcHandlers[rpcMethod](...args);
        const safeResult = rewriteMediaUrlsForMobile(rawResult);
        return sendJson(res, 200, { ok: true, result: safeResult });
      } catch (err) {
        return sendJson(res, 500, {
          ok: false,
          error: err?.message || 'Gagal menjalankan perintah di PC.',
        });
      }
    }

    if (method === 'GET' && pathname === '/api/mobile/events') {
      const auth = authenticateRequest(req);
      if (!auth) {
        return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write('event: ready\ndata: {}\n\n');
      sseClients.set(res, { token: auth.token, sessionId: auth.session.id });
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    if (method === 'GET' && pathname.startsWith('/media/cover/')) {
      const auth = authenticateRequest(req);
      if (!auth) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const rawName = pathname.slice('/media/cover/'.length);
      const safePath = resolveSafeCoverPath(getCoversDir(), rawName);
      if (!safePath) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      return serveMediaFileWithRange(req, res, safePath);
    }

    if (method === 'GET' && pathname.startsWith('/media/capture/')) {
      const auth = authenticateRequest(req);
      if (!auth) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const rawName = pathname.slice('/media/capture/'.length);
      const safePath = resolveSafeCapturePath(getCapturesDir(loadSettings()), rawName);
      if (!safePath) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      return serveMediaFileWithRange(req, res, safePath);
    }

    if (
      (method === 'GET' || method === 'HEAD') &&
      (pathname === ZELDAMODS_PROXY_PREFIX || pathname.startsWith(`${ZELDAMODS_PROXY_PREFIX}/`))
    ) {
      const auth = authenticateRequest(req);
      if (!auth) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      return proxyZeldaModsRequest(req, res, pathname, reqUrl.search || '');
    }

    if (method === 'GET' && pathname === '/manifest.webmanifest') {
      const manifest = {
        name: 'UNRENDERED Companion',
        short_name: 'UNRENDERED',
        description: 'Mobile AI Companion & Game Bar controller untuk PC Anda di Wi-Fi lokal.',
        start_url: '/?mode=mobile',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#071801',
        theme_color: '#071801',
        icons: [
          { src: '/pwa-icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: '/pwa-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      };
      res.writeHead(200, {
        'Content-Type': 'application/manifest+json; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(JSON.stringify(manifest));
      return;
    }

    if (method === 'GET' && pathname === '/sw.js') {
      const swSource = [
        "self.addEventListener('install', () => self.skipWaiting());",
        "self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));",
        "self.addEventListener('fetch', () => {});",
      ].join('\n');
      res.writeHead(200, {
        'Content-Type': 'application/javascript; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(swSource);
      return;
    }

    if (method === 'GET' && (pathname === '/pwa-icon-192.png' || pathname === '/pwa-icon-512.png')) {
      const iconPath = path.join(assetsDir, 'icon.png');
      if (!assetsDir || !fs.existsSync(iconPath)) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400',
      });
      fs.createReadStream(iconPath).pipe(res);
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    }

    if (devServerUrl) {
      return proxyToDevServer(req, res, reqUrl.pathname + reqUrl.search);
    }
    return serveStaticFromDist(res, reqUrl.pathname);
  }

  async function start(opts = {}) {
    const requestedPort = opts.port !== undefined ? Number(opts.port) : currentPort;
    const nextPort = Number.isInteger(requestedPort) && (requestedPort === 0 || (requestedPort >= 1024 && requestedPort <= 65535))
      ? requestedPort
      : 47821;
    preferredIp = String(opts.preferredIp ?? preferredIp ?? '').trim();

    if (server) {
      await stop({ silent: true });
    }

    lastError = '';
    const srv = http.createServer((req, res) => {
      handleRequest(req, res).catch((err) => {
        if (!res.headersSent) {
          sendJson(res, 500, { ok: false, error: err?.message || 'Internal Server Error' });
        }
      });
    });

    const listenResult = await new Promise((resolve) => {
      const onError = (err) => {
        srv.removeListener('listening', onListening);
        const msg =
          err?.code === 'EADDRINUSE'
            ? `Port ${nextPort} sedang digunakan oleh aplikasi lain. Pilih port berbeda.`
            : err?.message || 'Gagal memulai server Mobile Companion.';
        lastError = msg;
        running = false;
        server = null;
        try {
          srv.close();
        } catch {}
        resolve({ ok: false, error: msg });
      };
      const onListening = () => {
        srv.removeListener('error', onError);
        const addr = srv.address();
        currentPort = typeof addr === 'object' && addr?.port ? addr.port : nextPort;
        running = true;
        server = srv;
        srv.on('error', (runtimeErr) => {
          lastError = runtimeErr?.message || 'Kesalahan server Mobile Companion.';
          notifyStatus();
        });
        resolve({ ok: true });
      };
      srv.once('error', onError);
      srv.once('listening', onListening);
      srv.listen(nextPort, '0.0.0.0');
    });

    if (!listenResult.ok) {
      notifyStatus();
      return { ...getStatus(), ok: false, error: listenResult.error };
    }

    keepaliveTimer = setInterval(() => {
      for (const sseRes of sseClients.keys()) {
        try {
          sseRes.write(': keepalive\n\n');
        } catch {
          sseClients.delete(sseRes);
        }
      }
    }, 20000);
    if (keepaliveTimer.unref) keepaliveTimer.unref();

    await refreshQrArtifacts();
    notifyStatus();
    return { ...getStatus(), ok: true };
  }

  async function stop({ silent = false } = {}) {
    if (keepaliveTimer) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
    for (const sseRes of sseClients.keys()) {
      try {
        sseRes.end();
      } catch {}
    }
    sseClients.clear();

    const activeServer = server;
    server = null;
    running = false;
    if (activeServer) {
      await new Promise((resolve) => {
        try {
          activeServer.close(() => resolve());
        } catch {
          resolve();
        }
      });
    }
    if (!silent) notifyStatus();
    return getStatus();
  }

  async function rotatePin() {
    currentPin = generateSixDigitPin();
    await refreshQrArtifacts();
    notifyStatus();
    return getStatus();
  }

  function revokeSessions(sessionId = '') {
    const targetId = String(sessionId || '').trim();
    if (!targetId) {
      sessions.clear();
      for (const sseRes of sseClients.keys()) {
        try {
          sseRes.end();
        } catch {}
      }
      sseClients.clear();
    } else {
      for (const [token, sess] of sessions.entries()) {
        if (sess.id === targetId) {
          sessions.delete(token);
          for (const [sseRes, info] of sseClients.entries()) {
            if (info.token === token) {
              sseClients.delete(sseRes);
              try {
                sseRes.end();
              } catch {}
            }
          }
        }
      }
    }
    notifyStatus();
    return getStatus();
  }

  function broadcastEvent(channel, payload) {
    if (!running || sseClients.size === 0) return;
    const safePayload = rewriteMediaUrlsForMobile(payload);
    const frame = `event: message\ndata: ${JSON.stringify({ channel, payload: safePayload })}\n\n`;
    for (const sseRes of sseClients.keys()) {
      try {
        sseRes.write(frame);
      } catch {
        sseClients.delete(sseRes);
      }
    }
  }

  return {
    start,
    stop,
    rotatePin,
    revokeSessions,
    broadcastEvent,
    getStatus,
  };
}

module.exports = {
  ALLOWED_MOBILE_SETTINGS_KEYS,
  getLanInterfaces,
  sanitizeSettingsForMobile,
  rewriteMediaUrlsForMobile,
  createMobileBridge,
};
