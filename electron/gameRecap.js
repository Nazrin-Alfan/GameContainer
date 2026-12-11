const fs = require('node:fs');
const path = require('node:path');
const { streamAiChat } = require('./aiClient');
const { resetAcpSession } = require('./acpClient');
const { formatStateForAiPrompt } = require('./gameStateReader');

function getRecapCacheFile(userDataDir = '') {
  if (userDataDir) {
    return path.join(userDataDir, 'game-recaps.json');
  }
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'game-recaps.json');
}

function loadAllRecaps(userDataDir = '') {
  try {
    const file = getRecapCacheFile(userDataDir);
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function computeDaysSincePlayed(lastPlayedAt, nowMs = Date.now()) {
  if (!lastPlayedAt) return null;
  const ts = Date.parse(lastPlayedAt);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const diffMs = Math.max(0, nowMs - ts);
  return Math.floor(diffMs / 86400000);
}

function getCachedGameRecap(gameId, userDataDir = '') {
  const key = String(gameId || '').trim();
  if (!key) return null;
  const all = loadAllRecaps(userDataDir);
  return all[key] && typeof all[key] === 'object' ? all[key] : null;
}

function saveCachedGameRecap(gameId, entry, userDataDir = '') {
  const key = String(gameId || '').trim();
  if (!key || !entry) return null;
  const all = loadAllRecaps(userDataDir);
  all[key] = entry;
  const file = getRecapCacheFile(userDataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const payload = JSON.stringify(all, null, 2);
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, payload, 'utf-8');
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, payload, 'utf-8');
  }
  return entry;
}

function buildRecapSignature({ game = {}, liveState = null, notes = null, recentCaptures = [] } = {}) {
  const checklistSig = Array.isArray(notes?.checklist)
    ? notes.checklist.map((i) => `${i.done ? '1' : '0'}:${i.text}`).join('|')
    : '';
  const capSig = Array.isArray(recentCaptures)
    ? recentCaptures.slice(0, 3).map((c) => c.filename || c.name || '').join('|')
    : '';
  return [
    String(game?.id || ''),
    String(game?.lastPlayedAt || ''),
    String(game?.playtimeMinutes || 0),
    String(liveState?.ok ? liveState.summary || '' : ''),
    String(notes?.updatedAt || ''),
    checklistSig,
    String(notes?.text || '').slice(0, 120),
    capSig,
  ].join('::');
}

function parseRecapBullets(markdownText = '') {
  const lines = String(markdownText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const bullets = [];
  for (const line of lines) {
    const m = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
    if (m && m[1]) {
      bullets.push(m[1].replace(/\*\*/g, '').trim());
    }
  }
  if (bullets.length > 0) return bullets.slice(0, 5);

  return lines
    .filter((l) => !l.startsWith('#'))
    .slice(0, 4);
}

function buildRecapPrompt({
  game = {},
  liveState = null,
  notes = null,
  recentCaptures = [],
  daysSincePlayed = null,
} = {}) {
  const sources = [];
  const contextLines = [
    `Game: ${game.name || 'Tidak diketahui'}`,
    `Total Playtime: ${Math.round(((game.playtimeMinutes || 0) / 60) * 10) / 10} jam (${game.playtimeMinutes || 0} menit)`,
  ];

  if (game.lastPlayedAt) {
    contextLines.push(
      `Terakhir dimainkan: ${game.lastPlayedAt}${daysSincePlayed !== null ? ` (${daysSincePlayed} hari yang lalu)` : ''}`
    );
  }
  if (Array.isArray(game.metadata?.genres) && game.metadata.genres.length > 0) {
    contextLines.push(`Genre: ${game.metadata.genres.slice(0, 4).join(', ')}`);
  }

  if (liveState?.ok) {
    sources.push('Save State');
    contextLines.push('');
    contextLines.push(formatStateForAiPrompt(liveState) || `Ringkasan Save: ${liveState.summary || '-'}`);
  }

  const noteText = typeof notes?.text === 'string' ? notes.text.trim() : '';
  const checklist = Array.isArray(notes?.checklist) ? notes.checklist : [];
  if (noteText || checklist.length > 0) {
    sources.push('Notes');
    contextLines.push('');
    contextLines.push('Catatan & Checklist Pemain:');
    if (noteText) contextLines.push(noteText.slice(0, 600));
    const pending = checklist.filter((i) => !i.done).slice(0, 8);
    const done = checklist.filter((i) => i.done).slice(0, 4);
    if (pending.length > 0) {
      contextLines.push(`Belum selesai (${pending.length}): ${pending.map((i) => i.text).join('; ')}`);
    }
    if (done.length > 0) {
      contextLines.push(`Sudah selesai (${done.length}): ${done.map((i) => i.text).join('; ')}`);
    }
  }

  if (Array.isArray(recentCaptures) && recentCaptures.length > 0) {
    sources.push('Captures');
    contextLines.push('');
    contextLines.push(
      `Screenshot/Klip terbaru: ${recentCaptures
        .slice(0, 4)
        .map((c) => c.filename || c.name || 'capture')
        .join(', ')}`
    );
  }

  const prompt = [
    'Buat ringkasan "Previously On..." yang singkat dan bebas spoiler cerita untuk membantu pemain langsung ingat kondisi terakhir sebelum menekan Play.',
    '',
    'DATA SESI PEMAIN:',
    ...contextLines,
    '',
    'ATURAN OUTPUT:',
    '- Tulis dalam Bahasa Indonesia yang santai tapi jelas.',
    '- Jawab HANYA 3 sampai 4 poin bullet (`- ...`), total maksimal 120 kata.',
    '- Fokus pada fakta dari data di atas: (1) progres/lokasi terakhir jika tersedia, (2) checklist/catatan yang masih tertunda, (3) saran praktis langkah pertama saat masuk game nanti.',
    '- JANGAN pernah membocorkan plot twist atau spoiler cerita yang belum dicapai pemain.',
    '- Jangan pakai blok ```gc-action atau ```gc-tool.',
  ].join('\n');

  return { prompt, sources };
}

/**
 * Generate (or return cached) an anti-spoiler "Previously On..." recap for a game.
 * Runs on an isolated ACP chatKey with all external tools disabled.
 */
async function generateGameRecap({
  game,
  settings = {},
  liveState = null,
  notes = null,
  recentCaptures = [],
  force = false,
  userDataDir = '',
} = {}) {
  if (!game || !game.id) {
    return { ok: false, error: 'Data game tidak valid.' };
  }

  const daysSincePlayed = computeDaysSincePlayed(game.lastPlayedAt);
  const signature = buildRecapSignature({ game, liveState, notes, recentCaptures });

  if (!force) {
    const cached = getCachedGameRecap(game.id, userDataDir);
    if (cached && cached.signature === signature && cached.text) {
      return {
        ok: true,
        cached: true,
        recap: {
          ...cached,
          daysSincePlayed,
        },
      };
    }
  }

  const { prompt, sources } = buildRecapPrompt({
    game,
    liveState,
    notes,
    recentCaptures,
    daysSincePlayed,
  });

  const chatKey = `recap:${game.id}`;
  const reqId = `recap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const systemPrompt =
    'Kamu adalah asisten GameContainer yang membuat rekap "Previously On..." singkat, akurat, dan ketat bebas spoiler cerita.';

  try {
    const res = await streamAiChat({
      requestId: reqId,
      settings,
      systemPrompt,
      messages: [{ id: reqId, role: 'user', content: prompt }],
      chatKey,
      getPermissionMode: () => 'reject-all',
    });

    const cleanText = String(res?.text || res?.rawText || '').trim();
    if (!cleanText) {
      return { ok: false, error: 'AI tidak mengembalikan teks rekap.' };
    }

    const bullets = parseRecapBullets(cleanText);
    const entry = saveCachedGameRecap(
      game.id,
      {
        gameId: game.id,
        signature,
        generatedAt: new Date().toISOString(),
        daysSincePlayed,
        text: cleanText,
        bullets,
        sources,
      },
      userDataDir
    );

    return { ok: true, cached: false, recap: entry };
  } catch (err) {
    return {
      ok: false,
      error: err?.message || 'Gagal membuat rekap AI.',
    };
  } finally {
    try {
      resetAcpSession(chatKey);
    } catch {
      // ignore ACP reset errors
    }
  }
}

module.exports = {
  computeDaysSincePlayed,
  getCachedGameRecap,
  saveCachedGameRecap,
  buildRecapSignature,
  buildRecapPrompt,
  parseRecapBullets,
  generateGameRecap,
};
