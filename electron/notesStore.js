const fs = require('node:fs');
const path = require('node:path');

function getNotesFilePath(userDataDir = '') {
  if (userDataDir) {
    return path.join(userDataDir, 'game-notes.json');
  }
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'game-notes.json');
}

function sanitizeGameNotes(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const text = typeof src.text === 'string' ? src.text.slice(0, 8000) : '';
  const checklist = Array.isArray(src.checklist)
    ? src.checklist
        .filter((item) => item && typeof item === 'object' && typeof item.text === 'string' && item.text.trim())
        .slice(0, 50)
        .map((item, idx) => ({
          id: String(item.id || `note-${idx}-${Date.now()}`).slice(0, 48),
          text: item.text.trim().slice(0, 240),
          done: Boolean(item.done),
        }))
    : [];
  const updatedAt = typeof src.updatedAt === 'string' && src.updatedAt ? src.updatedAt : new Date().toISOString();
  return { text, checklist, updatedAt };
}

function loadAllNotes(userDataDir = '') {
  try {
    const file = getNotesFilePath(userDataDir);
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function loadGameNotes(gameId = 'global', userDataDir = '') {
  const key = String(gameId || 'global').trim() || 'global';
  const all = loadAllNotes(userDataDir);
  return sanitizeGameNotes(all[key] || {});
}

function saveGameNotes(gameId = 'global', notes = {}, userDataDir = '') {
  const key = String(gameId || 'global').trim() || 'global';
  const all = loadAllNotes(userDataDir);
  const clean = sanitizeGameNotes({
    ...(notes && typeof notes === 'object' ? notes : {}),
    updatedAt: new Date().toISOString(),
  });
  all[key] = clean;

  const file = getNotesFilePath(userDataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const payload = JSON.stringify(all, null, 2);
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, payload, 'utf-8');
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, payload, 'utf-8');
  }
  return clean;
}

/**
 * Append AI-generated checklist items into a game's persistent notes,
 * deduplicating case-insensitively and capping at 50 items.
 */
function appendChecklistItems(gameId = 'global', items = [], { title = '', userDataDir = '' } = {}) {
  const current = loadGameNotes(gameId, userDataDir);
  const existingKeys = new Set(current.checklist.map((item) => item.text.toLowerCase()));
  const incoming = Array.isArray(items)
    ? items
        .map((item) => (typeof item === 'string' ? item.trim().slice(0, 220) : ''))
        .filter(Boolean)
        .slice(0, 12)
    : [];

  const cleanTitle = typeof title === 'string' ? title.trim().slice(0, 80) : '';
  const added = [];
  let skippedCount = 0;

  for (let i = 0; i < incoming.length; i += 1) {
    const rawText = incoming[i];
    const norm = rawText.toLowerCase();
    if (existingKeys.has(norm)) {
      skippedCount += 1;
      continue;
    }
    if (current.checklist.length + added.length >= 50) {
      skippedCount += incoming.length - i;
      break;
    }
    existingKeys.add(norm);
    added.push({
      id: `ai-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      text: rawText,
      done: false,
    });
  }

  let nextText = current.text;
  if (cleanTitle && added.length > 0 && !nextText.toLowerCase().includes(cleanTitle.toLowerCase())) {
    const headingLine = `[${cleanTitle}]`;
    nextText = nextText ? `${nextText.trimEnd()}\n${headingLine}` : headingLine;
  }

  const saved = saveGameNotes(
    gameId,
    {
      ...current,
      text: nextText,
      checklist: [...current.checklist, ...added],
    },
    userDataDir
  );

  return {
    notes: saved,
    addedCount: added.length,
    skippedCount,
  };
}

module.exports = {
  sanitizeGameNotes,
  loadGameNotes,
  saveGameNotes,
  appendChecklistItems,
};
