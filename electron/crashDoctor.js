const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  getGameRootDirs,
  normalizeMatchTokens,
  isGoodDirNameMatch,
  detectUnrealProjectNames,
} = require('./stateAnalyzer');
const { detectRequiredRuntimes, checkGameRuntimesLive } = require('./winRuntimes');

const PRIMARY_CRASH_SIGNATURE_RE =
  /(?:Fatal error|LowLevelFatalError|Unhandled Exception|EXCEPTION_ACCESS_VIOLATION|0xc0000005|0xc0000409|DXGI_ERROR_DEVICE_REMOVED|DXGI_ERROR_DEVICE_HUNG|Out of video memory|GPU Crash|Assertion failed|NullReferenceException|Segmentation fault|SIGSEGV|D3D12.*failed|D3D11.*failed)/i;

const CRASH_SIGNATURE_RE =
  /(?:Fatal error|LowLevelFatalError|Unhandled Exception|EXCEPTION_ACCESS_VIOLATION|0xc0000005|0xc0000409|DXGI_ERROR_DEVICE_REMOVED|DXGI_ERROR_DEVICE_HUNG|Out of video memory|GPU Crash|Assertion failed|NullReferenceException|Segmentation fault|SIGSEGV|Stack trace|CrashContext|ErrorMessage|vcruntime|D3D12|D3D11.*failed)/i;

const LOG_FILE_RE =
  /(?:\.log$|\.crash$|\.rpt$|^crash.*\.txt$|^error.*\.txt$|^CrashContext\.runtime-xml$)/i;

const MAX_LOG_SIZE_BYTES = 25 * 1024 * 1024;
const MAX_CANDIDATE_FILES = 30;

function isLikelyCrashExit({ durationSec = 0, exitCode = null, forceClosed = false } = {}) {
  if (forceClosed) return false;
  const dur = Number(durationSec) || 0;
  if (typeof exitCode === 'number' && exitCode !== 0 && dur < 600) {
    return true;
  }
  return dur >= 1 && dur < 90;
}

function pushFilesInDir(dirPath, depthLeft, outList, seenPaths) {
  if (!dirPath || depthLeft < 0 || outList.length >= MAX_CANDIDATE_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }

  for (const ent of entries) {
    if (outList.length >= MAX_CANDIDATE_FILES) break;
    const full = path.join(dirPath, ent.name);
    if (ent.isDirectory()) {
      if (depthLeft > 0) {
        pushFilesInDir(full, depthLeft - 1, outList, seenPaths);
      }
      continue;
    }
    if (!ent.isFile() || !LOG_FILE_RE.test(ent.name)) continue;
    const key = full.toLowerCase();
    if (seenPaths.has(key)) continue;
    try {
      const st = fs.statSync(full);
      if (st.size <= 0 || st.size > MAX_LOG_SIZE_BYTES) continue;
      seenPaths.add(key);
      outList.push({
        filePath: full,
        fileName: ent.name,
        size: st.size,
        mtimeMs: st.mtimeMs,
      });
    } catch {
      // ignore stat failures
    }
  }
}

function collectMatchedAppDataLogDirs(game) {
  const dirs = [];
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const localLow = path.join(home, 'AppData', 'LocalLow');

  const exeBase = game?.path ? path.basename(game.path, path.extname(game.path)) : '';
  const unrealNames = detectUnrealProjectNames(game);
  const tokens = Array.from(
    new Set([
      ...normalizeMatchTokens(game?.name || ''),
      ...normalizeMatchTokens(exeBase),
      ...unrealNames.map((n) => n.toLowerCase()),
    ])
  ).filter((t) => t.length >= 3);
  const collapsedGame = String(game?.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  // Unreal Engine & Windows AppData/<Game>/Saved/{Logs,Crashes}
  try {
    const entries = fs.readdirSync(localAppData, { withFileTypes: true });
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const isMatch =
        unrealNames.some((u) => u.toLowerCase() === ent.name.toLowerCase()) ||
        isGoodDirNameMatch(ent.name, tokens, collapsedGame);
      if (!isMatch) continue;
      const base = path.join(localAppData, ent.name);
      dirs.push(path.join(base, 'Saved', 'Logs'));
      dirs.push(path.join(base, 'Saved', 'Crashes'));
      dirs.push(path.join(base, 'Logs'));
      dirs.push(base);
    }
  } catch {
    // ignore LOCALAPPDATA errors
  }

  // Unity Player.log in AppData/LocalLow/<Company>/<Product>
  try {
    const companies = fs.readdirSync(localLow, { withFileTypes: true });
    for (const comp of companies) {
      if (!comp.isDirectory()) continue;
      const compPath = path.join(localLow, comp.name);
      let products;
      try {
        products = fs.readdirSync(compPath, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const prod of products) {
        if (!prod.isDirectory()) continue;
        if (isGoodDirNameMatch(prod.name, tokens, collapsedGame)) {
          dirs.push(path.join(compPath, prod.name));
        }
      }
    }
  } catch {
    // ignore LocalLow errors
  }

  return dirs.filter((d) => fs.existsSync(d));
}

function collectCandidateLogFiles(game, { extraDirs = [] } = {}) {
  const candidates = [];
  const seen = new Set();

  const rootDirs = getGameRootDirs(game);
  for (const root of rootDirs) {
    pushFilesInDir(root, 2, candidates, seen);
    pushFilesInDir(path.join(root, 'Saved', 'Logs'), 1, candidates, seen);
    pushFilesInDir(path.join(root, 'Saved', 'Crashes'), 2, candidates, seen);
  }

  for (const appDir of collectMatchedAppDataLogDirs(game)) {
    pushFilesInDir(appDir, 2, candidates, seen);
  }

  for (const extra of extraDirs) {
    if (extra && fs.existsSync(extra)) {
      pushFilesInDir(extra, 2, candidates, seen);
    }
  }

  return candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
}

function extractCrashSnippet(filePath, maxChars = 2400) {
  let fd;
  try {
    const st = fs.statSync(filePath);
    const readSize = Math.min(st.size, 65536);
    const startOffset = Math.max(0, st.size - readSize);
    const buf = Buffer.alloc(readSize);
    fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, buf, 0, readSize, startOffset);

    const cleaned = buf
      .toString('utf8')
      .replace(/\0/g, '')
      .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F]/g, '');
    const lines = cleaned
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter((l) => l.trim().length > 0);

    if (lines.length === 0) {
      return { snippet: '', matchedSignature: '' };
    }

    let hitIdx = -1;
    let matchedSignature = '';
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const m = lines[i].match(PRIMARY_CRASH_SIGNATURE_RE);
      if (m) {
        hitIdx = i;
        matchedSignature = m[0];
        break;
      }
    }
    if (hitIdx < 0) {
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const m = lines[i].match(CRASH_SIGNATURE_RE);
        if (m) {
          hitIdx = i;
          matchedSignature = m[0];
          break;
        }
      }
    }

    const selected =
      hitIdx >= 0
        ? lines.slice(Math.max(0, hitIdx - 8), Math.min(lines.length, hitIdx + 26))
        : lines.slice(-32);

    let snippet = selected.join('\n').trim();
    if (snippet.length > maxChars) {
      snippet = `...\n${snippet.slice(snippet.length - maxChars)}`;
    }
    return { snippet, matchedSignature };
  } catch {
    return { snippet: '', matchedSignature: '' };
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close failure
      }
    }
  }
}

function buildCrashDiagnosePrompt(game, report) {
  const lines = [
    `Game "${game.name || 'Game'}" berhenti tidak terduga — tolong diagnosa penyebab crash ini dan berikan solusi konkret.`,
    '',
    'DATA SESI & CRASH:',
    `- Durasi sebelum tutup: ${report.durationSec || 0} detik`,
    `- Exit code proses: ${report.exitCode !== null && report.exitCode !== undefined ? report.exitCode : 'tidak tercatat'}`,
    `- Executable: ${game.path || game.launchUri || '-'}`,
    `- Launch args saat ini: ${game.launchArgs || '(kosong)'}`,
  ];

  if (report.logPath) {
    lines.push(`- File log terdeteksi: ${report.logPath}`);
  }
  if (report.matchedSignature) {
    lines.push(`- Signature error terdeteksi: ${report.matchedSignature}`);
  }
  if (report.logSnippet) {
    lines.push('', 'CUPLIKAN CRASH LOG NYATA:', '```log', report.logSnippet, '```');
  } else {
    lines.push(
      '',
      'Catatan: Tidak ditemukan file crash log standar di folder game/AppData. Gunakan inspect tool jika perlu mengecek file `.ini` atau folder instalasi game.'
    );
  }

  lines.push(
    '',
    'Jelaskan akar masalah dengan bahasa yang mudah dipahami, lalu jika perlu perbaikan config (.ini/.json) atau launch arguments (-dx11/-dx12/dll/overlay), sertakan blok ```gc-action agar bisa langsung diterapkan 1-klik.'
  );
  return lines.join('\n');
}

/**
 * Detect relevant crash/error logs for a game and build an AI Doctor payload.
 */
function detectGameCrashLogs(
  game,
  { startedAt = 0, durationSec = 0, exitCode = null, forceClosed = false, manual = false, extraDirs = [] } = {}
) {
  if (!game || !game.id) {
    return { ok: false, detected: false, hasLog: false, error: 'Data game tidak valid.' };
  }

  const nowMs = Date.now();
  const candidates = collectCandidateLogFiles(game, { extraDirs });
  const maxAgeMs = manual ? 14 * 86400000 : 1800000;
  const sessionFloor = startedAt > 0 ? startedAt - 15000 : nowMs - maxAgeMs;

  let best = null;
  let bestScore = -1;

  for (const item of candidates) {
    const isFreshForSession = item.mtimeMs >= sessionFloor;
    const withinWindow = nowMs - item.mtimeMs <= maxAgeMs;
    if (!manual && !isFreshForSession && !withinWindow) continue;
    if (manual && !withinWindow) continue;

    const extracted = extractCrashSnippet(item.filePath);
    let score = 0;
    if (extracted.matchedSignature) score += 100;
    if (isFreshForSession) score += 60;
    if (/crash|error|fatal|player\.log/i.test(item.fileName)) score += 25;
    if (item.fileName.toLowerCase() === 'crashcontext.runtime-xml') score += 30;
    score += Math.max(0, 20 - Math.floor((nowMs - item.mtimeMs) / 600000));

    if (!manual && !isFreshForSession && !extracted.matchedSignature) {
      continue;
    }

    if (score > bestScore) {
      bestScore = score;
      best = {
        ...item,
        snippet: extracted.snippet,
        matchedSignature: extracted.matchedSignature,
      };
    }
  }

  const likelyCrash = !forceClosed && isLikelyCrashExit({ durationSec, exitCode, forceClosed });
  const detected = Boolean(best || (!manual && likelyCrash));

  const report = {
    ok: true,
    detected,
    hasLog: Boolean(best),
    gameId: game.id,
    gameName: game.name,
    durationSec: Number(durationSec) || 0,
    exitCode: typeof exitCode === 'number' ? exitCode : null,
    logPath: best?.filePath || '',
    logFileName: best?.fileName || '',
    logModifiedAt: best?.mtimeMs ? new Date(best.mtimeMs).toISOString() : '',
    matchedSignature: best?.matchedSignature || '',
    logSnippet: best?.snippet || '',
    detectedAt: new Date(nowMs).toISOString(),
  };

  if (best) {
    report.summary = best.matchedSignature
      ? `Terdeteksi "${best.matchedSignature}" di ${best.fileName}`
      : `Log terbaru ditemukan di ${best.fileName}`;
  } else if (likelyCrash) {
    report.summary =
      typeof exitCode === 'number' && exitCode !== 0
        ? `Proses keluar dengan kode error ${exitCode} (${report.durationSec} detik)`
        : `Game berhenti mendadak setelah ${report.durationSec} detik`;
  } else {
    report.summary = 'Tidak ditemukan crash log terbaru.';
  }

  report.requiredRuntimes = game?.installDir ? detectRequiredRuntimes(game.installDir) : [];
  report.missingRuntimes = [];
  report.diagnosePrompt = buildCrashDiagnosePrompt(game, report);
  return report;
}

async function enrichCrashReportWithRuntimes(report, game) {
  if (!report || !game?.installDir) return report;
  try {
    const rt = await checkGameRuntimesLive(game.installDir);
    return {
      ...report,
      requiredRuntimes: rt.required.map((r) => r.id),
      missingRuntimes: rt.missing,
    };
  } catch {
    return report;
  }
}

module.exports = {
  CRASH_SIGNATURE_RE,
  isLikelyCrashExit,
  collectCandidateLogFiles,
  extractCrashSnippet,
  buildCrashDiagnosePrompt,
  detectGameCrashLogs,
  enrichCrashReportWithRuntimes,
};
