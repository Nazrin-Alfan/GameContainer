const fs = require('node:fs');
const path = require('node:path');

const MAX_ENTRIES_PER_GAME = 60;

function getLoreArchivePath(userDataDir = '') {
  if (userDataDir) {
    return path.join(userDataDir, 'lore-archive.json');
  }
  const { app } = require('electron');
  return path.join(app.getPath('userData'), 'lore-archive.json');
}

function sanitizeLoreEntry(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const title = typeof src.title === 'string' && src.title.trim() ? src.title.trim().slice(0, 140) : 'Dokumen In-Game';
  const content = typeof src.content === 'string' ? src.content.trim().slice(0, 40000) : '';
  const summary = typeof src.summary === 'string' ? src.summary.trim().slice(0, 1200) : '';
  const sourceUrl = typeof src.sourceUrl === 'string' ? src.sourceUrl.trim().slice(0, 400) : '';
  const gameName = typeof src.gameName === 'string' ? src.gameName.trim().slice(0, 120) : '';
  const savedAt = typeof src.savedAt === 'string' && src.savedAt ? src.savedAt : new Date().toISOString();
  const id =
    typeof src.id === 'string' && src.id.trim()
      ? src.id.trim().slice(0, 64)
      : `lore-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  return { id, title, content, summary, sourceUrl, gameName, savedAt };
}

function loadAllLoreArchives(userDataDir = '') {
  try {
    const file = getLoreArchivePath(userDataDir);
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllLoreArchives(all = {}, userDataDir = '') {
  const file = getLoreArchivePath(userDataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const payload = JSON.stringify(all, null, 2);
  const tmp = `${file}.tmp`;
  try {
    fs.writeFileSync(tmp, payload, 'utf-8');
    fs.renameSync(tmp, file);
  } catch {
    fs.writeFileSync(file, payload, 'utf-8');
  }
}

/**
 * Extract document title and optional Inti & Petunjuk Penting summary from translated markdown.
 */
function extractLoreDocumentMeta(markdownText = '', { fallbackTitle = '', sourceUrl = '' } = {}) {
  const raw = String(markdownText || '').trim();
  const lines = raw.split(/\r?\n/);

  let title = '';
  for (const line of lines.slice(0, 12)) {
    const trimmed = line.trim();
    const hMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (hMatch && hMatch[1] && !/^inti\b/i.test(hMatch[1])) {
      title = hMatch[1].replace(/\*\*/g, '').trim();
      break;
    }
    const labelMatch = trimmed.match(/^\*{0,2}(?:judul|surat|buku|dokumen)\s*:\*{0,2}\s*(.+)$/i);
    if (labelMatch && labelMatch[1]) {
      title = labelMatch[1].replace(/\*\*/g, '').trim();
      break;
    }
  }

  if (!title) {
    title = String(fallbackTitle || '').trim() || 'Dokumen In-Game';
  }

  let summary = '';
  const summaryIdx = raw.search(/^##\s*Inti\s*&?\s*Petunjuk\s*Penting/im);
  if (summaryIdx >= 0) {
    summary = raw
      .slice(summaryIdx)
      .replace(/^##[^\n]*\n?/, '')
      .trim()
      .slice(0, 1200);
  }

  return {
    title: title.slice(0, 140),
    content: raw,
    summary,
    sourceUrl: String(sourceUrl || '').trim(),
  };
}

function loadLoreArchive(gameId = 'global', userDataDir = '') {
  const key = String(gameId || 'global').trim() || 'global';
  const all = loadAllLoreArchives(userDataDir);
  const list = Array.isArray(all[key]) ? all[key] : [];
  return list.map(sanitizeLoreEntry).filter((item) => Boolean(item.content));
}

function saveLoreEntry(gameId = 'global', entry = {}, userDataDir = '') {
  const key = String(gameId || 'global').trim() || 'global';
  const all = loadAllLoreArchives(userDataDir);
  const current = loadLoreArchive(key, userDataDir);
  const clean = sanitizeLoreEntry(entry);
  if (!clean.content) {
    return { ok: false, entry: null, entries: current };
  }

  const normTitle = clean.title.toLowerCase();
  const existingIdx = current.findIndex((item) => item.title.toLowerCase() === normTitle);
  let nextList;
  let savedEntry = clean;

  if (existingIdx >= 0) {
    savedEntry = { ...clean, id: current[existingIdx].id };
    nextList = [savedEntry, ...current.filter((_, idx) => idx !== existingIdx)];
  } else {
    nextList = [savedEntry, ...current];
  }

  all[key] = nextList.slice(0, MAX_ENTRIES_PER_GAME);
  writeAllLoreArchives(all, userDataDir);
  return { ok: true, entry: savedEntry, entries: all[key] };
}

function deleteLoreEntry(gameId = 'global', entryId = '', userDataDir = '') {
  const key = String(gameId || 'global').trim() || 'global';
  const targetId = String(entryId || '').trim();
  const all = loadAllLoreArchives(userDataDir);
  const current = loadLoreArchive(key, userDataDir);
  const nextList = current.filter((item) => item.id !== targetId);
  all[key] = nextList;
  writeAllLoreArchives(all, userDataDir);
  return { ok: true, entries: nextList };
}

module.exports = {
  sanitizeLoreEntry,
  extractLoreDocumentMeta,
  loadLoreArchive,
  saveLoreEntry,
  deleteLoreEntry,
};
