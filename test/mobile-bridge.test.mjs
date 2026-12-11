import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  ALLOWED_MOBILE_SETTINGS_KEYS,
  getLanInterfaces,
  sanitizeSettingsForMobile,
  rewriteMediaUrlsForMobile,
  createMobileBridge,
} = require('../electron/mobileBridge.js');
const { resolveSafeCoverPath } = require('../electron/utils.js');
const { resolveSafeCapturePath } = require('../electron/capturesStore.js');

function createTestWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-mobile-test-'));
  const distDir = path.join(root, 'dist');
  const assetsDir = path.join(root, 'assets');
  const coversDir = path.join(root, 'covers');
  const capturesDir = path.join(root, 'captures');
  fs.mkdirSync(distDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.mkdirSync(coversDir, { recursive: true });
  fs.mkdirSync(capturesDir, { recursive: true });

  fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><html><body>OK</body></html>');
  fs.writeFileSync(path.join(assetsDir, 'icon.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  fs.writeFileSync(path.join(coversDir, 'sample.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  fs.writeFileSync(path.join(capturesDir, 'shot.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  fs.writeFileSync(path.join(root, 'secret.txt'), 'TOP_SECRET');

  return { root, distDir, assetsDir, coversDir, capturesDir };
}

test('sanitizeSettingsForMobile strips secret keys and marks hasAiApiKey', () => {
  const sanitized = sanitizeSettingsForMobile({
    aiProvider: 'gemini',
    aiModel: 'gemini-2.5-flash',
    aiApiKey: 'secret-key-123',
    aiApiKeyEnc: 'encrypted-blob',
    rawgApiKey: 'rawg-secret',
    igdbClientId: 'igdb-id',
    igdbClientSecret: 'igdb-secret',
    steamGridDbApiKey: 'sgdb-secret',
    googleApiKey: 'g-secret',
    googleCx: 'cx-secret',
    aiCustomHeaders: '{"Authorization":"Bearer xyz"}',
    aiSpoilerFree: true,
  });

  assert.equal(sanitized.aiApiKey, undefined);
  assert.equal(sanitized.aiApiKeyEnc, undefined);
  assert.equal(sanitized.rawgApiKey, undefined);
  assert.equal(sanitized.igdbClientId, undefined);
  assert.equal(sanitized.igdbClientSecret, undefined);
  assert.equal(sanitized.steamGridDbApiKey, undefined);
  assert.equal(sanitized.googleApiKey, undefined);
  assert.equal(sanitized.googleCx, undefined);
  assert.equal(sanitized.aiCustomHeaders, undefined);
  assert.equal(sanitized.hasAiApiKey, true);
  assert.equal(sanitized.aiProvider, 'gemini');
  assert.equal(sanitized.aiSpoilerFree, true);
});

test('rewriteMediaUrlsForMobile rewrites gamecover/gamecapture URLs and sanitizes nested settings', () => {
  const out = rewriteMediaUrlsForMobile({
    activeGame: { id: 'g1', cover: 'gamecover://media/abc.jpg' },
    captures: [{ url: 'gamecapture://media/shot%201.png' }],
    settings: { aiApiKey: 'secret', aiSpoilerFree: false },
  });

  assert.equal(out.activeGame.cover, '/media/cover/abc.jpg');
  assert.equal(out.captures[0].url, '/media/capture/shot%201.png');
  assert.equal(out.settings.aiApiKey, undefined);
  assert.equal(out.settings.hasAiApiKey, true);
  assert.equal(out.settings.aiSpoilerFree, false);
});

test('getLanInterfaces returns normalized IPv4 adapter descriptors', () => {
  const list = getLanInterfaces();
  assert.ok(Array.isArray(list));
  for (const item of list) {
    assert.equal(typeof item.name, 'string');
    assert.equal(typeof item.address, 'string');
    assert.equal(typeof item.isVirtual, 'boolean');
  }
});

test('createMobileBridge enforces pairing rate limits and unauthenticated blocks', async (t) => {
  const ws = createTestWorkspace();
  const bridge = createMobileBridge({
    distDir: ws.distDir,
    assetsDir: ws.assetsDir,
    getCoversDir: () => ws.coversDir,
    getCapturesDir: () => ws.capturesDir,
    resolveSafeCoverPath,
    resolveSafeCapturePath,
    rpcHandlers: {
      loadGames: () => [],
    },
  });
  t.after(async () => {
    await bridge.stop();
    fs.rmSync(ws.root, { recursive: true, force: true });
  });

  const started = await bridge.start({ port: 0 });
  assert.equal(started.ok, true);
  assert.ok(started.port > 0);
  assert.ok(started.qrDataUrl.startsWith('data:image/png;base64,'));

  const baseUrl = `http://127.0.0.1:${started.port}`;

  const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);
  const manifestJson = await manifestRes.json();
  assert.equal(manifestJson.start_url, '/?mode=mobile');

  const swRes = await fetch(`${baseUrl}/sw.js`);
  assert.equal(swRes.status, 200);

  const unauthRpc = await fetch(`${baseUrl}/api/mobile/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ method: 'loadGames', args: [] }),
  });
  assert.equal(unauthRpc.status, 401);

  const unauthEvents = await fetch(`${baseUrl}/api/mobile/events`);
  assert.equal(unauthEvents.status, 401);

  const unauthMedia = await fetch(`${baseUrl}/media/cover/sample.png`);
  assert.equal(unauthMedia.status, 401);

  for (let i = 0; i < 8; i += 1) {
    const badRes = await fetch(`${baseUrl}/api/mobile/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin: '000000' }),
    });
    assert.equal(badRes.status, 401);
  }

  const rateLimited = await fetch(`${baseUrl}/api/mobile/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: started.pin }),
  });
  assert.equal(rateLimited.status, 429);
});

test('createMobileBridge supports pairing, RPC allowlist, media serving, SSE sync, and session revocation', async (t) => {
  const ws = createTestWorkspace();
  let savedSettingsPatch = null;
  const bridge = createMobileBridge({
    distDir: ws.distDir,
    assetsDir: ws.assetsDir,
    getCoversDir: () => ws.coversDir,
    getCapturesDir: () => ws.capturesDir,
    resolveSafeCoverPath,
    resolveSafeCapturePath,
    rpcHandlers: {
      gameBarGetState: () => ({
        open: false,
        activeGame: { id: 'g1', name: 'Test Game', cover: 'gamecover://media/sample.png' },
        games: [{ id: 'g1', name: 'Test Game', cover: 'gamecover://media/sample.png' }],
        settings: { aiApiKey: 'super-secret', aiSpoilerFree: true },
      }),
      saveSettings: (partial) => {
        const filtered = {};
        for (const k of ALLOWED_MOBILE_SETTINGS_KEYS) {
          if (Object.prototype.hasOwnProperty.call(partial || {}, k)) {
            filtered[k] = partial[k];
          }
        }
        savedSettingsPatch = filtered;
        return filtered;
      },
    },
  });
  t.after(async () => {
    await bridge.stop();
    fs.rmSync(ws.root, { recursive: true, force: true });
  });

  const started = await bridge.start({ port: 0 });
  assert.equal(started.ok, true);
  const baseUrl = `http://127.0.0.1:${started.port}`;

  const pairRes = await fetch(`${baseUrl}/api/mobile/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: started.pin, deviceName: 'Pixel Test' }),
  });
  assert.equal(pairRes.status, 200);
  const setCookie = pairRes.headers.get('set-cookie') || '';
  assert.match(setCookie, /gc_mobile_session=/);
  assert.match(setCookie, /HttpOnly/i);
  const cookiePair = setCookie.split(';')[0];

  const sessRes = await fetch(`${baseUrl}/api/mobile/session`, {
    headers: { Cookie: cookiePair },
  });
  const sessJson = await sessRes.json();
  assert.equal(sessJson.authenticated, true);
  assert.equal(sessJson.session.deviceName, 'Pixel Test');

  // Allowed RPC with rewritten media URL & sanitized settings
  const rpcOk = await fetch(`${baseUrl}/api/mobile/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
    body: JSON.stringify({ method: 'gameBarGetState', args: [] }),
  });
  assert.equal(rpcOk.status, 200);
  const rpcOkJson = await rpcOk.json();
  assert.equal(rpcOkJson.ok, true);
  assert.equal(rpcOkJson.result.activeGame.cover, '/media/cover/sample.png');
  assert.equal(rpcOkJson.result.settings.aiApiKey, undefined);
  assert.equal(rpcOkJson.result.settings.hasAiApiKey, true);

  // Settings key allowlist check
  await fetch(`${baseUrl}/api/mobile/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
    body: JSON.stringify({
      method: 'saveSettings',
      args: [{ aiSpoilerFree: false, aiApiKey: 'hacked', aiAcpCommand: 'evil.exe' }],
    }),
  });
  assert.deepEqual(savedSettingsPatch, { aiSpoilerFree: false });

  // Disallowed RPC method returns 403
  const rpcForbidden = await fetch(`${baseUrl}/api/mobile/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
    body: JSON.stringify({ method: 'quitApp', args: [] }),
  });
  assert.equal(rpcForbidden.status, 403);

  // Authenticated media serving & traversal defense
  const coverOk = await fetch(`${baseUrl}/media/cover/sample.png`, {
    headers: { Cookie: cookiePair },
  });
  assert.equal(coverOk.status, 200);

  const traversalRes = await fetch(`${baseUrl}/media/cover/..%2Fsecret.txt`, {
    headers: { Cookie: cookiePair },
  });
  assert.equal(traversalRes.status, 404);

  // Live SSE streaming check
  const sseChunks = await new Promise((resolve, reject) => {
    const req = http.get(
      `${baseUrl}/api/mobile/events`,
      { headers: { Cookie: cookiePair } },
      (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buf += chunk;
          if (buf.includes('event: ready') && !buf.includes('delta')) {
            bridge.broadcastEvent('ai-stream-event', { chatKey: 'global', type: 'delta', chunk: 'Halo' });
            bridge.broadcastEvent('gamebar-state-changed', {
              settings: { aiApiKey: 'leak-check', gameBarHudOpacity: 85 },
            });
          }
          if (buf.includes('ai-stream-event') && buf.includes('gamebar-state-changed')) {
            req.destroy();
            resolve(buf);
          }
        });
        res.on('error', reject);
      }
    );
    req.on('error', (err) => {
      if (err?.code !== 'ECONNRESET') reject(err);
    });
    setTimeout(() => {
      req.destroy();
      reject(new Error('Timed out waiting for SSE events'));
    }, 4000);
  });

  assert.match(sseChunks, /ai-stream-event/);
  assert.match(sseChunks, /gamebar-state-changed/);
  assert.doesNotMatch(sseChunks, /leak-check/);

  // Revoke sessions and confirm cookie becomes invalid
  bridge.revokeSessions();
  const postRevoke = await fetch(`${baseUrl}/api/mobile/rpc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookiePair },
    body: JSON.stringify({ method: 'gameBarGetState', args: [] }),
  });
  assert.equal(postRevoke.status, 401);
});
