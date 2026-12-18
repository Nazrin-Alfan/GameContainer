const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { resolve7zaPath } = require('./decompSetup');

const execFileAsync = promisify(execFile);

const SAVES_BACKUP_DIR = 'Saves Backup';

function expandSaveHint(hintPath, { installDir = '', env = process.env, home = os.homedir() } = {}) {
  let s = String(hintPath || '').trim();
  if (!s) return '';

  const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const documents = path.join(home, 'Documents');

  s = s
    .replace(/%APPDATA%/gi, appData)
    .replace(/%LOCALAPPDATA%/gi, localAppData)
    .replace(/%USERPROFILE%/gi, home)
    .replace(/%DOCUMENTS%/gi, documents)
    .replace(/^~(?=[\\/]|$)/, home);

  if (!path.isAbsolute(s) && installDir) {
    return path.resolve(installDir, s);
  }
  return path.resolve(s);
}

function listSaveBackups(installDir) {
  if (!installDir) return [];
  const dir = path.join(installDir, SAVES_BACKUP_DIR);
  if (!fs.existsSync(dir)) return [];

  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isFile() || !ent.name.toLowerCase().endsWith('.zip')) continue;
    const fullPath = path.join(dir, ent.name);
    try {
      const st = fs.statSync(fullPath);
      out.push({
        fileName: ent.name,
        path: fullPath,
        size: st.size,
        createdAt: st.mtime.toISOString(),
      });
    } catch {}
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

async function createSaveBackup(installDir, savePaths = [], { reason = 'manual', sevenZipPath = '' } = {}) {
  if (!installDir || !fs.existsSync(installDir)) {
    throw new Error('Folder game tidak ditemukan.');
  }
  const existingPaths = (Array.isArray(savePaths) ? savePaths : [])
    .map((p) => path.resolve(String(p || '')))
    .filter((p) => p && fs.existsSync(p));

  if (existingPaths.length === 0) {
    throw new Error('Tidak ada file/folder save yang ditemukan untuk di-backup.');
  }

  const backupDir = path.join(installDir, SAVES_BACKUP_DIR);
  fs.mkdirSync(backupDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeReason = String(reason || 'manual').replace(/[^a-z0-9_-]/gi, '-');
  const fileName = `save-${stamp}-${safeReason}.zip`;
  const zipPath = path.join(backupDir, fileName);

  const bin7z = resolve7zaPath(sevenZipPath);
  await execFileAsync(bin7z, ['a', '-tzip', zipPath, ...existingPaths], {
    timeout: 60000,
    windowsHide: true,
  });

  return { ok: true, fileName, zipPath };
}

async function restoreSaveBackup(installDir, backupFileName, { targetDir = '', sevenZipPath = '' } = {}) {
  const safeName = String(backupFileName || '').trim();
  if (!safeName || safeName.includes('/') || safeName.includes('\\') || safeName.includes('..')) {
    throw new Error('Nama file backup tidak valid.');
  }

  const backupDir = path.join(installDir, SAVES_BACKUP_DIR);
  const zipPath = path.join(backupDir, safeName);
  if (!fs.existsSync(zipPath)) {
    throw new Error('File backup tidak ditemukan.');
  }

  const dest = path.resolve(targetDir || installDir);
  fs.mkdirSync(dest, { recursive: true });

  const bin7z = resolve7zaPath(sevenZipPath);
  await execFileAsync(bin7z, ['x', '-y', `-o${dest}`, zipPath], {
    timeout: 60000,
    windowsHide: true,
  });

  return { ok: true, restoredTo: dest };
}

module.exports = {
  SAVES_BACKUP_DIR,
  expandSaveHint,
  listSaveBackups,
  createSaveBackup,
  restoreSaveBackup,
};
