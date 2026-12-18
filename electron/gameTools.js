const fs = require('node:fs');
const path = require('node:path');
const { normalizeGameName } = require('./utils');
const {
  detectPersonaGameKey,
  loadPersonaDataset,
  computePersonaFusions,
  lookupPersonaAndRecipes,
  lookupPersonaEnemy,
} = require('./personaData');
const {
  searchGameWiki,
  readWikiPage,
  searchGameDocument,
  readGameDocument,
} = require('./webKnowledge');
const { inspectWebMapUrl } = require('./webMapImporter');

const BLOCKED_SYSTEM_PARTS = ['\\windows\\', '\\system32\\', '\\syswow64\\', '\\.ssh\\', '\\google\\chrome\\user data\\', '\\microsoft\\edge\\user data\\'];
const TEXT_READ_EXTS = new Set(['.ini', '.cfg', '.conf', '.json', '.yml', '.yaml', '.txt', '.log', '.toml', '.xml']);
const EXEC_CANDIDATE_EXTS = new Set(['.exe', '.bat', '.cmd', '.lnk', '.url']);
const ROM_CANDIDATE_EXTS = new Set(['.iso', '.chd', '.nsp', '.xci', '.rvz', '.cso', '.gcz', '.wbfs', '.cue', '.pbp', '.wux', '.wud', '.rpx', '.sfc', '.nes', '.gba', '.md', '.n64', '.z64']);
const SKIP_EXE_HINT_RE = /(unins|uninstall|setup|crash|redist|vcredist|dxsetup|prereq|updater|helper|diagnostic|cleanup|easyanticheat|battleye)/i;
const GENERIC_PARENT_NAMES = new Set(['program files', 'program files (x86)', 'windows', 'users', 'desktop', 'downloads', 'games', 'game directory', 'steamapps', 'common', 'my games', 'pc games']);
const HEAVY_SKIP_DIRS = new Set(['paks', 'movies', 'videos', 'audio', 'sounds', 'textures', 'shaderpackages', '$recycle.bin', 'node_modules']);

function formatFileSizeStr(bytes = 0) {
  const b = Number(bytes) || 0;
  if (b >= 1048576) return `${(b / 1048576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}

function getGameInspectionRoots(game = null, settings = {}, extraPaths = []) {
  const roots = [];
  const addRoot = (dir) => {
    if (!dir || typeof dir !== 'string') return;
    const clean = path.win32.resolve(dir.trim());
    const low = clean.toLowerCase();
    if (BLOCKED_SYSTEM_PARTS.some((part) => low.includes(part))) return;
    if (clean && fs.existsSync(clean) && !roots.some((r) => r.toLowerCase() === low)) {
      roots.push(clean);
    }
  };

  if (game?.installDir) {
    addRoot(game.installDir);
    // If exe is nested inside Binaries\Win64 or <Game>\Binaries\Win64, expose the top-level game root too
    const low = game.installDir.toLowerCase();
    if (low.endsWith('\\binaries\\win64') || low.endsWith('\\binaries\\win32')) {
      addRoot(path.resolve(game.installDir, '..', '..'));
      addRoot(path.resolve(game.installDir, '..', '..', '..'));
    }
    const parentDir = path.win32.dirname(path.win32.resolve(game.installDir));
    const parsedParent = path.win32.parse(parentDir);
    const parentBase = path.win32.basename(parentDir).toLowerCase();
    if (parentDir && parentDir !== parsedParent.root && parentBase && !GENERIC_PARENT_NAMES.has(parentBase)) {
      addRoot(parentDir);
    }
  }
  if (game?.path) {
    const exeDir = path.dirname(game.path);
    addRoot(exeDir);
    const low = exeDir.toLowerCase();
    if (low.endsWith('\\binaries\\win64') || low.endsWith('\\binaries\\win32')) {
      addRoot(path.resolve(exeDir, '..', '..'));
      addRoot(path.resolve(exeDir, '..', '..', '..'));
    }
  }
  if (game?.romPath) {
    addRoot(path.dirname(game.romPath));
  }

  const localAppData = process.env.LOCALAPPDATA || '';
  const appData = process.env.APPDATA || '';
  const userProfile = process.env.USERPROFILE || '';
  const tokens = normalizeGameName(game?.name || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 4);

  const probeBases = [
    localAppData,
    appData,
    userProfile ? path.join(userProfile, 'Documents', 'My Games') : '',
    userProfile ? path.join(userProfile, 'Documents') : '',
    userProfile ? path.join(userProfile, 'Saved Games') : '',
  ].filter(Boolean);

  for (const base of probeBases) {
    if (!fs.existsSync(base)) continue;
    try {
      for (const ent of fs.readdirSync(base, { withFileTypes: true })) {
        if (!ent.isDirectory()) continue;
        const lowName = ent.name.toLowerCase();
        if (tokens.some((tok) => lowName.includes(tok))) {
          addRoot(path.join(base, ent.name));
        }
      }
    } catch {
      // ignore
    }
  }

  if (settings?.defaultScanFolder) addRoot(settings.defaultScanFolder);
  if (settings?.defaultDownloadFolder) addRoot(settings.defaultDownloadFolder);

  for (const emu of settings?.emulators || []) {
    if (emu?.executablePath) addRoot(path.dirname(emu.executablePath));
    if (emu?.romsFolder) addRoot(emu.romsFolder);
  }

  for (const extra of Array.isArray(extraPaths) ? extraPaths : []) {
    if (!extra || typeof extra !== 'string') continue;
    const clean = path.win32.resolve(extra.trim());
    try {
      if (fs.existsSync(clean)) {
        const st = fs.statSync(clean);
        addRoot(st.isDirectory() ? clean : path.dirname(clean));
      }
    } catch {
      // ignore invalid extra path
    }
  }

  return roots;
}

function isAllowedInspectionPath(targetPath, allowedRoots = []) {
  if (!targetPath || typeof targetPath !== 'string') return false;
  const resolved = path.win32.resolve(targetPath.trim());
  const low = resolved.toLowerCase();
  if (BLOCKED_SYSTEM_PARTS.some((part) => low.includes(part))) return false;
  return allowedRoots.some((root) => {
    const cleanRoot = path.win32.resolve(root).toLowerCase().replace(/\\+$/, '');
    return low === cleanRoot || low.startsWith(`${cleanRoot}\\`);
  });
}

function formatToolActivityLabel(toolCall = {}) {
  const tool = toolCall.tool || '';
  if (tool === 'list_dir') return `Membuka folder ${path.basename(toolCall.path || '') || toolCall.path || ''}`;
  if (tool === 'find_files') return `Mencari file "${toolCall.pattern || '*'}"`;
  if (tool === 'scan_game_files') return 'Memindai kandidat file game...';
  if (tool === 'inspect_library_game') return 'Memeriksa konfigurasi game di library...';
  if (tool === 'read_file') return `Membaca ${path.basename(toolCall.path || '') || 'file'}`;
  if (tool === 'search_in_files') return `Mencari teks "${toolCall.query || ''}"`;
  if (tool === 'persona_best_fusions') return 'Menghitung tabel fusion Persona akurat...';
  if (tool === 'persona_lookup') return `Mencari data Persona "${toolCall.name || ''}"...`;
  if (tool === 'persona_enemy_lookup') return `Mencari weakness "${toolCall.query || ''}"...`;
  if (tool === 'search_game_wiki') return `Mencari wiki: "${toolCall.query || ''}"`;
  if (tool === 'read_wiki_page') return 'Membaca panduan wiki game...';
  if (tool === 'search_game_document') return `Mencari buku/surat "${toolCall.title || toolCall.excerpt || ''}"...`;
  if (tool === 'read_game_document') return 'Mengambil isi lengkap dokumen game...';
  if (tool === 'inspect_web_map') return 'Memeriksa struktur data peta web...';
  return 'Memeriksa data game';
}

async function executeGameTool(toolCall = {}, allowedRoots = [], contextGame = null, allGames = []) {
  const tool = String(toolCall.tool || '').trim();
  const roots = Array.isArray(allowedRoots) ? allowedRoots : [];

  try {
    if (tool === 'scan_game_files') {
      const base = String(toolCall.path || toolCall.root || roots[0] || '').trim();
      if (!isAllowedInspectionPath(base, roots) || !fs.existsSync(base)) {
        return { ok: false, error: `Root pemindaian tidak diizinkan atau tidak ditemukan: ${base}` };
      }
      const maxDepth = Math.min(6, Math.max(1, Number(toolCall.maxDepth) || 4));
      const exes = [];
      const roms = [];
      const configs = [];

      const walk = (dir, depth) => {
        if (depth > maxDepth) return;
        let ents;
        try {
          ents = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of ents) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (!HEAVY_SKIP_DIRS.has(e.name.toLowerCase())) walk(full, depth + 1);
            continue;
          }
          if (!e.isFile()) continue;
          const ext = path.extname(e.name).toLowerCase();
          let size = 0;
          try {
            size = fs.statSync(full).size || 0;
          } catch {}

          if (EXEC_CANDIDATE_EXTS.has(ext) && exes.length < 120) {
            const isSkipHint = SKIP_EXE_HINT_RE.test(e.name);
            const isMainCandidate = !isSkipHint && (/-win64-shipping\.exe$/i.test(e.name) || size >= 2 * 1024 * 1024);
            exes.push({ full, size, isSkipHint, isMainCandidate });
          } else if (ROM_CANDIDATE_EXTS.has(ext) && roms.length < 25) {
            roms.push({ full, size });
          } else if (TEXT_READ_EXTS.has(ext) && ext !== '.txt' && ext !== '.log' && configs.length < 25) {
            configs.push({ full, size });
          }
        }
      };

      walk(base, 0);

      exes.sort((a, b) => {
        if (a.isSkipHint !== b.isSkipHint) return a.isSkipHint ? 1 : -1;
        if (a.isMainCandidate !== b.isMainCandidate) return a.isMainCandidate ? -1 : 1;
        return b.size - a.size;
      });

      const sections = [`[Hasil Scan File Game di ${base}]`];
      if (exes.length > 0) {
        sections.push(
          `Executable (${Math.min(40, exes.length)} dari ${exes.length}):\n` +
            exes
              .slice(0, 40)
              .map((x) => {
                const tag = x.isSkipHint ? ' [SKIP-HINT]' : x.isMainCandidate ? ' [MAIN-CANDIDATE]' : '';
                return `- ${x.full} (${formatFileSizeStr(x.size)})${tag}`;
              })
              .join('\n')
        );
      } else {
        sections.push('Executable: tidak ditemukan.');
      }

      if (roms.length > 0) {
        sections.push(
          `ROM / Disc Image (${roms.length}):\n` +
            roms.map((r) => `- ${r.full} (${formatFileSizeStr(r.size)})`).join('\n')
        );
      }

      if (configs.length > 0) {
        sections.push(
          `File Konfigurasi (${configs.length}):\n` +
            configs.map((c) => `- ${c.full} (${formatFileSizeStr(c.size)})`).join('\n')
        );
      }

      return { ok: true, output: sections.join('\n\n') };
    }

    if (tool === 'inspect_library_game') {
      const list = Array.isArray(allGames) ? allGames : [];
      const targetId = String(toolCall.gameId || '').trim();
      const query = String(toolCall.query || '').trim().toLowerCase();
      let game = null;
      if (targetId) {
        game = list.find((g) => g.id === targetId) || null;
      }
      if (!game && query) {
        game =
          list.find((g) => String(g.name || '').toLowerCase() === query) ||
          list.find((g) => String(g.name || '').toLowerCase().includes(query)) ||
          null;
      }
      if (!game && !targetId && !query) {
        game = contextGame || null;
      }
      if (!game) {
        return { ok: false, error: `Game tidak ditemukan di library (${targetId || query || 'kosong'}).` };
      }
      const pathStatus = game.path ? (fs.existsSync(game.path) ? '[ADA]' : '[HILANG]') : '(kosong)';
      const dirStatus = game.installDir ? (fs.existsSync(game.installDir) ? '[ADA]' : '[HILANG]') : '(kosong)';
      const romStatus = game.romPath ? (fs.existsSync(game.romPath) ? '[ADA]' : '[HILANG]') : '(kosong)';
      return {
        ok: true,
        output: [
          `ID: ${game.id}`,
          `Nama: ${game.name}`,
          `Sumber: ${game.source} | Launch Type: ${game.launchType}`,
          `Path EXE: ${game.path || '-'} ${game.path ? pathStatus : ''}`,
          `Install Dir: ${game.installDir || '-'} ${game.installDir ? dirStatus : ''}`,
          `ROM Path: ${game.romPath || '-'} ${game.romPath ? romStatus : ''}`,
          `Launch URI: ${game.launchUri || '-'}`,
          `Launch Args: ${game.launchArgs || '(kosong)'}`,
          `Process Name: ${game.processName || '(kosong)'}`,
          `Tags: ${(game.tags || []).join(', ') || '(tidak ada)'}`,
          `Favorit: ${game.favorite ? 'Ya' : 'Tidak'} | Overlay AI: ${game.disableAiOverlay ? 'Nonaktif' : 'Aktif'}`,
        ].join('\n'),
      };
    }

    if (tool === 'persona_best_fusions') {
      const gameKey = detectPersonaGameKey(contextGame?.name || '', toolCall.game || '') || 'p3r';
      const ds = await loadPersonaDataset(gameKey);
      const res = computePersonaFusions({
        ...ds,
        ownedNames: Array.isArray(toolCall.owned) ? toolCall.owned : [],
        playerLevel: Number(toolCall.playerLevel) || 99,
        targetElement: toolCall.targetElement || '',
        limit: Number(toolCall.limit) || 8,
      });
      if (res.matchedOwned.length < 2) {
        return {
          ok: true,
          output: `Butuh minimal 2 nama Persona valid di parameter "owned". Cocok: [${res.matchedOwned.join(', ')}], Tidak dikenali: [${res.unmatchedOwned.join(', ')}].`,
        };
      }
      const lines = [
        `[${ds.label} Exact Fusion Calculator | Dimiliki: ${res.matchedOwned.join(', ')}${res.unmatchedOwned.length ? ` | Tidak dikenal: ${res.unmatchedOwned.join(', ')}` : ''}]`,
        `Total hasil valid (<= Lv${Number(toolCall.playerLevel) || 99}): ${res.totalPossible}. Top ${res.topFusions.length}:`,
      ];
      for (const f of res.topFusions) {
        const imm = f.immunities.length > 0 ? ` | Imun: ${f.immunities.join(', ')}` : '';
        const wk = f.weak.length > 0 ? ` | Weak: ${f.weak.join(', ')}` : ' | No Weakness';
        lines.push(
          `- ${f.ingredients.join(' + ')} => **${f.resultName}** (${f.resultArcana} Lv${f.resultLvl}${f.isSpecial ? ', Special' : ''})${wk}${imm} | Skill: ${f.skills.slice(0, 4).join(', ')}`
        );
      }
      return { ok: true, output: lines.join('\n') };
    }

    if (tool === 'persona_lookup') {
      const gameKey = detectPersonaGameKey(contextGame?.name || '', toolCall.game || '') || 'p3r';
      const ds = await loadPersonaDataset(gameKey);
      const info = lookupPersonaAndRecipes({
        ...ds,
        name: String(toolCall.name || '').trim(),
        limit: Number(toolCall.limit) || 5,
      });
      if (!info) {
        return { ok: false, error: `Persona "${toolCall.name || ''}" tidak ditemukan di database ${ds.label}.` };
      }
      const imms = [
        ...info.nulls.map((e) => `Null ${e}`),
        ...info.repels.map((e) => `Repel ${e}`),
        ...info.drains.map((e) => `Drain ${e}`),
      ];
      const recLines =
        info.recipes.length > 0
          ? info.recipes.map((r) => `  • ${r.ingredients.join(' + ')}${r.isSpecial ? ' (Special Fusion)' : ''}`).join('\n')
          : '  • Tidak ada resep 2-way (bisa diperoleh lewat shuffle/evolution/special).';
      return {
        ok: true,
        output: [
          `${info.name} (${info.arcana} Lv${info.lvl}) — ${ds.label}`,
          `Weak: ${info.weak.join(', ') || 'Tidak ada'} | Resist: ${info.resist.join(', ') || '-'} | Imun: ${imms.join(', ') || '-'}`,
          `Skills: ${info.skills.join(', ')}`,
          `Resep Fusion:\n${recLines}`,
        ].join('\n'),
      };
    }

    if (tool === 'persona_enemy_lookup') {
      const gameKey = detectPersonaGameKey(contextGame?.name || '', toolCall.game || '') || 'p3r';
      const ds = await loadPersonaDataset(gameKey);
      const hits = lookupPersonaEnemy({
        enemies: ds.enemies,
        gameKey,
        query: String(toolCall.query || '').trim(),
      });
      if (hits.length === 0) {
        return { ok: true, output: `Enemy/Boss "${toolCall.query || ''}" tidak ditemukan di database ${ds.label}.` };
      }
      return {
        ok: true,
        output: hits
          .map((e) => {
            const imms = [
              ...e.nulls.map((x) => `Null ${x}`),
              ...e.repels.map((x) => `Repel ${x}`),
              ...e.drains.map((x) => `Drain ${x}`),
            ];
            return `- ${e.name} (Lv${e.lvl}, HP ${e.hp}) | Weak: ${e.weak.join(', ') || 'Tidak ada'} | Resist: ${e.resist.join(', ') || '-'} | Imun: ${imms.join(', ') || '-'}${e.skills.length ? ` | Skill: ${e.skills.slice(0, 5).join(', ')}` : ''}`;
          })
          .join('\n'),
      };
    }

    if (tool === 'search_game_wiki') {
      return searchGameWiki({
        query: String(toolCall.query || '').trim(),
        gameName: String(toolCall.gameName || contextGame?.name || '').trim(),
      });
    }

    if (tool === 'read_wiki_page') {
      return readWikiPage({
        url: String(toolCall.url || '').trim(),
        sectionQuery: String(toolCall.sectionQuery || '').trim(),
      });
    }

    if (tool === 'search_game_document') {
      return searchGameDocument({
        title: String(toolCall.title || '').trim(),
        excerpt: String(toolCall.excerpt || '').trim(),
        gameName: String(toolCall.gameName || contextGame?.name || '').trim(),
      });
    }

    if (tool === 'read_game_document') {
      return readGameDocument({
        url: String(toolCall.url || '').trim(),
        offset: Number(toolCall.offset) || 0,
        maxChars: Number(toolCall.maxChars) || 18000,
      });
    }
    if (tool === 'inspect_web_map') {
      return inspectWebMapUrl(String(toolCall.url || '').trim());
    }
    if (tool === 'list_dir') {
      const target = String(toolCall.path || roots[0] || '').trim();
      if (!isAllowedInspectionPath(target, roots)) {
        return { ok: false, error: `Akses ditolak di luar folder game yang diizinkan: ${target}` };
      }
      if (!fs.existsSync(target)) {
        return { ok: false, error: `Folder tidak ditemukan: ${target}` };
      }
      const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 80);
      const lines = entries.map((e) => {
        const full = path.join(target, e.name);
        if (e.isDirectory()) return `[DIR]  ${e.name}`;
        let sizeStr = '';
        try {
          const kb = Math.round((fs.statSync(full).size || 0) / 1024);
          sizeStr = ` (${kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`})`;
        } catch {}
        return `[FILE] ${e.name}${sizeStr}`;
      });
      return {
        ok: true,
        output: `Isi ${target} (${lines.length} item):\n${lines.join('\n')}`,
      };
    }

    if (tool === 'find_files') {
      const base = String(toolCall.root || roots[0] || '').trim();
      if (!isAllowedInspectionPath(base, roots) || !fs.existsSync(base)) {
        return { ok: false, error: `Root pencarian tidak diizinkan atau tidak ada: ${base}` };
      }
      const pattern = String(toolCall.pattern || '').trim().toLowerCase();
      const maxDepth = Math.min(6, Math.max(1, Number(toolCall.maxDepth) || 4));
      const hits = [];

      const walk = (dir, depth) => {
        if (hits.length >= 60 || depth > maxDepth) return;
        let ents;
        try {
          ents = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of ents) {
          if (hits.length >= 60) break;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (!HEAVY_SKIP_DIRS.has(e.name.toLowerCase())) walk(full, depth + 1);
          } else if (e.isFile()) {
            if (!pattern || e.name.toLowerCase().includes(pattern) || full.toLowerCase().includes(pattern)) {
              let mb = '';
              try {
                const sz = fs.statSync(full).size || 0;
                mb = sz >= 1048576 ? ` (${(sz / 1048576).toFixed(1)} MB)` : ` (${Math.max(1, Math.round(sz / 1024))} KB)`;
              } catch {}
              hits.push(`${full}${mb}`);
            }
          }
        }
      };

      walk(base, 0);
      return {
        ok: true,
        output: hits.length > 0 ? `Ditemukan ${hits.length} file:\n${hits.join('\n')}` : `Tidak ada file cocok dengan "${pattern}" di ${base}.`,
      };
    }

    if (tool === 'read_file') {
      const target = String(toolCall.path || '').trim();
      if (!isAllowedInspectionPath(target, roots)) {
        return { ok: false, error: `Akses file ditolak: ${target}` };
      }
      if (!fs.existsSync(target)) {
        return { ok: false, error: `File tidak ditemukan: ${target}` };
      }
      const ext = path.extname(target).toLowerCase();
      if (!TEXT_READ_EXTS.has(ext)) {
        return { ok: false, error: `Hanya file konfigurasi/log teks yang boleh dibaca (${Array.from(TEXT_READ_EXTS).join(', ')}).` };
      }
      const st = fs.statSync(target);
      if (st.size > 2 * 1024 * 1024) {
        return { ok: false, error: 'File terlalu besar (>2MB) untuk dibaca langsung.' };
      }
      const raw = fs.readFileSync(target);
      if (raw.includes(0)) {
        return { ok: false, error: 'File terdeteksi biner (bukan teks).' };
      }
      const lines = raw.toString('utf8').split(/\r?\n/);
      const start = Math.max(1, Number(toolCall.startLine) || 1);
      const maxLines = Math.min(200, Math.max(10, Number(toolCall.maxLines) || 120));
      const slice = lines.slice(start - 1, start - 1 + maxLines);
      const numbered = slice.map((l, idx) => `${start + idx}: ${l}`).join('\n').slice(0, 8000);
      return {
        ok: true,
        output: `Isi ${target} (baris ${start}-${start + slice.length - 1} dari ${lines.length}):\n${numbered}`,
      };
    }

    if (tool === 'search_in_files') {
      const base = String(toolCall.root || roots[0] || '').trim();
      const query = String(toolCall.query || '').trim().toLowerCase();
      if (!query) return { ok: false, error: 'Parameter query kosong.' };
      if (!isAllowedInspectionPath(base, roots) || !fs.existsSync(base)) {
        return { ok: false, error: `Root pencarian tidak diizinkan: ${base}` };
      }
      const matches = [];
      const walk = (dir, depth) => {
        if (matches.length >= 30 || depth > 3) return;
        let ents;
        try {
          ents = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of ents) {
          if (matches.length >= 30) break;
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            if (!HEAVY_SKIP_DIRS.has(e.name.toLowerCase())) walk(full, depth + 1);
          } else if (e.isFile() && TEXT_READ_EXTS.has(path.extname(e.name).toLowerCase())) {
            try {
              const st = fs.statSync(full);
              if (st.size > 512 * 1024) continue;
              const txtLines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
              for (let i = 0; i < txtLines.length; i += 1) {
                if (txtLines[i].toLowerCase().includes(query)) {
                  matches.push(`${full}:${i + 1}: ${txtLines[i].trim().slice(0, 140)}`);
                  if (matches.length >= 30) break;
                }
              }
            } catch {
              // ignore
            }
          }
        }
      };
      walk(base, 0);
      return {
        ok: true,
        output: matches.length > 0 ? matches.join('\n') : `Tidak ditemukan "${query}" pada file teks di ${base}.`,
      };
    }

    return { ok: false, error: `Tool tidak dikenal: ${tool}` };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal menjalankan inspeksi file.' };
  }
}

module.exports = {
  getGameInspectionRoots,
  executeGameTool,
  formatToolActivityLabel,
};
