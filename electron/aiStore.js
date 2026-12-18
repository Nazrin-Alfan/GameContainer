const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

function getChatDir() {
  const dir = path.join(app.getPath('userData'), 'ai-chats');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function safeChatFilePath(gameId) {
  const raw = String(gameId || 'global').trim() || 'global';
  const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'global';
  return path.join(getChatDir(), `${clean}.json`);
}

function loadAiChat(gameId) {
  try {
    const file = safeChatFilePath(gameId);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAiChat(gameId, messages = []) {
  const sanitized = (Array.isArray(messages) ? messages : [])
    .slice(-40)
    .map((m) => ({
      id: String(m.id || `msg-${Date.now()}`),
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content || ''),
      proposals: Array.isArray(m.proposals) ? m.proposals : [],
      ...(m.loreEntry && typeof m.loreEntry === 'object' ? { loreEntry: m.loreEntry } : {}),
      hasScreenCapture: Boolean(m.hasScreenCapture),
      createdAt: m.createdAt || new Date().toISOString(),
    }));
  try {
    fs.writeFileSync(safeChatFilePath(gameId), JSON.stringify(sanitized, null, 2), 'utf-8');
  } catch {
    // ignore persistence errors
  }
  return sanitized;
}

function clearAiChat(gameId) {
  try {
    const file = safeChatFilePath(gameId);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  } catch {
    // ignore unlink errors
  }
  return [];
}

module.exports = {
  loadAiChat,
  saveAiChat,
  clearAiChat,
};
