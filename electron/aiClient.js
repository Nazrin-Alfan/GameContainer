const { AI_PROVIDER_PRESETS, extractAiActionProposals, extractAiToolCalls } = require('./utils');
const { executeGameTool, formatToolActivityLabel } = require('./gameTools');
const {
  testAcpConnection,
  listAcpModels,
  streamAcpChat,
  cancelAcpRequest,
} = require('./acpClient');

const activeRequests = new Map();

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      return reject(err);
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

async function fetchWithRetry(url, options = {}, { retries = 2, signal } = {}) {
  let attempt = 0;
  while (true) {
    const res = await fetch(url, { ...options, signal });
    if (res.status !== 503 && res.status !== 429) {
      return res;
    }
    if (attempt >= retries) {
      return res;
    }
    attempt += 1;
    await sleepAbortable(attempt * 1400, signal);
  }
}

function abortAiRequest(requestId) {
  let aborted = false;
  const controller = activeRequests.get(requestId);
  if (controller) {
    controller.abort();
    activeRequests.delete(requestId);
    aborted = true;
  }
  if (cancelAcpRequest(requestId)) {
    aborted = true;
  }
  return aborted;
}

function normalizeBaseUrl(rawUrl = '', protocol = 'openai') {
  let url = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!url) {
    if (protocol === 'gemini') return AI_PROVIDER_PRESETS.gemini.baseUrl;
    if (protocol === 'anthropic') return AI_PROVIDER_PRESETS.anthropic.baseUrl;
    if (protocol === 'ollama') return AI_PROVIDER_PRESETS.ollama.baseUrl;
    return AI_PROVIDER_PRESETS.openai.baseUrl;
  }
  // Clean accidental full endpoint suffixes if pasted by user
  url = url
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/api\/chat$/i, '')
    .replace(/\/messages$/i, '')
    .replace(/\/+$/, '');
  return url;
}

function parseCustomHeaders(rawHeaders) {
  if (!rawHeaders) return {};
  if (typeof rawHeaders === 'object' && !Array.isArray(rawHeaders)) return rawHeaders;
  if (typeof rawHeaders === 'string' && rawHeaders.trim()) {
    try {
      const parsed = JSON.parse(rawHeaders);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (k && v !== undefined && v !== null) out[String(k)] = String(v);
        }
        return out;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function resolveAiConfig(settings = {}) {
  const provider = String(settings.aiProvider || 'gemini').trim() || 'gemini';
  const preset = AI_PROVIDER_PRESETS[provider] || AI_PROVIDER_PRESETS.custom;
  const protocol = ['gemini', 'openai', 'anthropic', 'ollama', 'acp'].includes(settings.aiProtocol)
    ? settings.aiProtocol
    : preset.protocol;
  const baseUrl = protocol === 'acp' ? '' : normalizeBaseUrl(settings.aiBaseUrl || preset.baseUrl, protocol);
  const model = String(settings.aiModel || preset.defaultModel || '').trim();
  const apiKey = String(settings.aiApiKey || '').trim();
  const customHeaders = parseCustomHeaders(settings.aiCustomHeaders);
  const temperature =
    typeof settings.aiTemperature === 'number' && Number.isFinite(settings.aiTemperature)
      ? settings.aiTemperature
      : 0.4;
  const acpCommand = String(settings.aiAcpCommand || preset.acpCommand || 'agy').trim() || 'agy';
  const acpArgs = String(settings.aiAcpArgs ?? preset.acpArgs ?? 'acp').trim();
  const acpPermissionMode = ['ask', 'read-only', 'auto-allow', 'reject-all'].includes(settings.aiAcpPermissionMode)
    ? settings.aiAcpPermissionMode
    : 'ask';

  return {
    provider,
    protocol,
    baseUrl,
    model,
    apiKey,
    customHeaders,
    temperature,
    acpCommand,
    acpArgs,
    acpPermissionMode,
  };
}

function buildCompanionSystemPrompt({
  hardwareProfile,
  activeGame,
  selectedGame,
  gamesSummary = [],
  optimizerContext = null,
  allowedRoots = [],
  attachedPath = '',
  emulators = [],
  spoilerFree = true,
  hintLevel = 1,
  liveGameState = null,
  documentMode = '',
}) {
  const gpu = hardwareProfile?.primaryGpu;
  const disp = hardwareProfile?.primaryDisplay;
  const lines = [
    'Kamu adalah AI Gaming & PC Optimization Companion bawaan launcher GameContainer.',
    'Jawab dalam Bahasa Indonesia yang ringkas, jelas, praktis, dan ramah gamer.',
    '',
    '=== SPESIFIKASI PC PENGGUNA ===',
    `OS: ${hardwareProfile?.osVersion || 'Windows'}`,
    `CPU: ${hardwareProfile?.cpuName || 'Unknown'} (${hardwareProfile?.physicalCores || '?'} core / ${hardwareProfile?.logicalCores || '?'} thread)`,
    `GPU: ${gpu ? `${gpu.name} (${gpu.vramGb || '?'} GB VRAM)` : 'Tidak terdeteksi'}`,
    `RAM: ${hardwareProfile?.ramTotalGb || '?'} GB${hardwareProfile?.ramSpeedMhz ? ` @ ${hardwareProfile.ramSpeedMhz} MHz` : ''}`,
    `Layar Utama: ${disp ? `${disp.width}x${disp.height} @ ${disp.refreshRateHz}Hz` : 'Unknown'}`,
    `Tipe Perangkat: ${hardwareProfile?.isLaptop ? `Laptop (${hardwareProfile?.onBattery ? 'Mode Baterai' : 'Colok Listrik'})` : 'Desktop PC'}`,
  ];

  if (Array.isArray(hardwareProfile?.drives) && hardwareProfile.drives.length > 0) {
    lines.push(
      `Storage: ${hardwareProfile.drives.map((d) => `${d.drive} ${d.mediaType} (${d.freeGb}GB bebas)`).join(', ')}`
    );
  }

  const focusGame = activeGame || selectedGame;
  if (focusGame) {
    lines.push('', activeGame ? '=== GAME YANG SEDANG BERJALAN ===' : '=== GAME YANG SEDANG DIPILIH ===');
    lines.push(`ID: ${focusGame.id}`);
    lines.push(`Nama: ${focusGame.name}`);
    lines.push(`Sumber: ${focusGame.source} | Launch Type: ${focusGame.launchType || 'exe'} | Playtime: ${focusGame.playtimeMinutes || 0} menit`);
    if (focusGame.metadata?.genres?.length) lines.push(`Genre: ${focusGame.metadata.genres.join(', ')}`);
    if (focusGame.path) lines.push(`Executable saat ini: ${focusGame.path}`);
    if (focusGame.installDir) lines.push(`Install Dir saat ini: ${focusGame.installDir}`);
    if (focusGame.romPath) lines.push(`ROM Path saat ini: ${focusGame.romPath}`);
    if (focusGame.launchType === 'uri' && focusGame.launchUri) lines.push(`Launch URI saat ini: ${focusGame.launchUri}`);
    if (focusGame.launchArgs) lines.push(`Launch Args saat ini: ${focusGame.launchArgs}`);
    if (focusGame.processName) lines.push(`Process Name: ${focusGame.processName}`);
    if (Array.isArray(focusGame.tags) && focusGame.tags.length > 0) lines.push(`Tags: ${focusGame.tags.join(', ')}`);
    lines.push(`Overlay AI: ${focusGame.disableAiOverlay ? 'Nonaktif' : 'Aktif'}`);
  }

  if (liveGameState?.ok && liveGameState.promptBlock) {
    lines.push(
      '',
      '=== LIVE GAME PROGRESS & STATE (OTOMATIS DARI SISTEM, TANPA SCREENSHOT) ===',
      liveGameState.promptBlock,
      'INSTRUKSI DATA LIVE: Gunakan data progress aktual di atas saat menjawab pertanyaan tentang stats, kesehatan/HP, level, perlengkapan, lokasi, Pal/item, atau misi pemain saat ini.'
    );
  }

  if (attachedPath) {
    lines.push('', '=== FOLDER / FILE GAME YANG DILAMPIRKAN PENGGUNA ===');
    lines.push(`Path: ${attachedPath}`);
    lines.push('WAJIB panggil tool scan_game_files pada path di atas terlebih dahulu untuk memeriksa kandidat .exe, ROM, dan file config sebelum mengusulkan konfigurasi.');
  }

  if (Array.isArray(emulators) && emulators.length > 0) {
    lines.push('', '=== PROFIL EMULATOR TERPASANG ===');
    for (const emu of emulators.slice(0, 10)) {
      lines.push(
        `- ${emu.name || 'Emulator'}: EXE=${emu.executablePath || '-'} | ROMs=${emu.romsFolder || '-'} | Args=${emu.argsTemplate || '"{rom}"'}`
      );
    }
  }

  if (Array.isArray(allowedRoots) && allowedRoots.length > 0) {
    lines.push('', '=== FOLDER GAME YANG BOLEH KAMU INSPEKSI LANGSUNG ===');
    for (const r of allowedRoots.slice(0, 8)) {
      lines.push(`- ${r}`);
    }
  }

  if (optimizerContext) {
    lines.push('', '=== KONTEKS OPTIMASI GAME ===');
    lines.push(`Engine terdeteksi: ${optimizerContext.detectedEngine}`);
    lines.push(`Anti-Cheat aktif: ${optimizerContext.antiCheatProtected ? 'YA (JANGAN edit file di folder instalasi!)' : 'Tidak terdeteksi'}`);
    if (optimizerContext.driveMedia) {
      lines.push(`Drive instalasi: ${optimizerContext.driveMedia.drive} (${optimizerContext.driveMedia.mediaType})`);
    }
    if (Array.isArray(optimizerContext.configFiles) && optimizerContext.configFiles.length > 0) {
      lines.push('File konfigurasi ditemukan:');
      for (const cf of optimizerContext.configFiles.slice(0, 3)) {
        lines.push(`- Path: ${cf.path}`);
        lines.push(`  Cuplikan:\n${cf.preview.slice(0, 1100)}`);
      }
    } else {
      lines.push('Tidak ada file .ini/.json game yang terdeteksi langsung — berikan saran setting grafis in-game & launch args.');
    }
  }

  if (Array.isArray(gamesSummary) && gamesSummary.length > 0) {
    lines.push('', '=== RINGKASAN LIBRARY GAME PENGGUNA (maks 35) ===');
    for (const g of gamesSummary.slice(0, 35)) {
      lines.push(
        `- [${g.id}] ${g.name} (${g.source}${g.genres?.length ? ', ' + g.genres.slice(0, 2).join('/') : ''}, ${g.playtimeMinutes || 0}m${g.favorite ? ', ★' : ''})`
      );
    }
  }

  const isFullDocumentMode = documentMode === 'full_document';
  lines.push(
    '',
    '=== GAYA JAWABAN WAJIB RINGKAS & AKURAT ===',
    '- JANGAN pernah menebak-nebak data game (fusion Persona, weakness boss, resep, teks buku, atau lokasi file).',
    '- Gunakan tool ```gc-tool di bawah untuk mengambil data NYATA terlebih dahulu sebelum menjawab.',
    isFullDocumentMode
      ? '- KHUSUS MODE BACA BUKU/SURAT LENGKAP (OPSI A): Jangan diringkas! Cari naskah lengkapnya lewat search_game_document -> read_game_document, lalu terjemahkan SELURUH isi teks secara UTUH dari awal hingga akhir halaman dalam Bahasa Indonesia yang natural sesuai gaya aslinya.'
      : '- Jawab SINGKAT, PADAT, langsung ke inti (maksimal 6-10 baris / poin). Hindari basa-basi panjang atau mengulang pertanyaan.',
    ...(isFullDocumentMode
      ? [
          '',
          '=== ATURAN FORMAT BUKU / SURAT / DOKUMEN LENGKAP ===',
          '1) Identifikasi judul surat/buku/dokumen, nama game, dan cuplikan teks dari tangkapan layar.',
          '2) WAJIB panggil `search_game_document` (isi `title`, `excerpt`, `gameName`) lalu panggil `read_game_document` pada URL paling cocok.',
          '3) Jika hasil `read_game_document` menyebut masih ada lanjutan (`offset=...`), panggil lagi `read_game_document` dengan `offset` tersebut sampai teks lengkap terbaca habis.',
          '4) Mulai jawaban akhir dengan `# <Judul Dokumen>` lalu tuliskan terjemahan Bahasa Indonesia LENGKAP per paragraf/halaman (tanpa menyertakan teks bahasa Inggris berdampingan kecuali istilah nama diri/kode penting).',
          '5) Di bagian paling akhir tambahkan `## Inti & Petunjuk Penting` berisi ringkasan makna + sorotan kode brankas/password/clue quest jika ada (bebas spoiler kejadian masa depan!). Bila ada clue praktis untuk quest, sertakan blok `gc-action` `add_checklist_items`.',
          '6) Jika dokumen tidak ditemukan di wiki internet, jujur beritahu di awal 1 kalimat lalu terjemahkan seluruh teks yang tampak di tangkapan layar secara utuh.',
        ]
      : []),
    '',
    '=== ATURAN MODE ANTI-SPOILER ===',
    spoilerFree
      ? `Mode Anti-Spoiler AKTIF (Level Petunjuk saat ini: ${hintLevel}). Jika pengguna bertanya puzzle/boss/cerita: Hint 1 = petunjuk halus tanpa spoiler; Hint 2 = arah taktis lebih jelas; Level 3/Full = langkah lengkap. JANGAN bocorkan plot twist akhir.`
      : 'Mode Anti-Spoiler NONAKTIF: boleh berikan panduan langkah demi langkah lengkap.',
    '',
    '=== ALAT PENGETAHUAN GAME & INSPEKSI FILE (READ-ONLY) ===',
    'Kirim blok fenced ```gc-tool (maksimal 3 tool sekaligus), lalu BERHENTI agar sistem mengirim hasil nyatanya:',
    '1) Kalkulator Fusion AKURAT Persona 3 Reload (p3r) & Persona 5 Royal (p5r):',
    '   ```gc-tool {"tool":"persona_best_fusions","game":"p3r","owned":["Orpheus","Pixie","Apsaras"],"playerLevel":15,"targetElement":"Ice"} ```',
    '2) Cek Stats, Resistance & Resep Persona tertentu:',
    '   ```gc-tool {"tool":"persona_lookup","game":"p3r","name":"Jack Frost"} ```',
    '3) Cek Weakness & Skill Boss / Shadow Persona:',
    '   ```gc-tool {"tool":"persona_enemy_lookup","game":"p3r","query":"Full Moon"} ```',
    '4) Cari teks lengkap buku, surat, jurnal, atau catatan di wiki game:',
    '   ```gc-tool {"tool":"search_game_document","title":"Judul Surat/Buku","excerpt":"3-6 kata awal isi","gameName":"Nama Game"} ```',
    '5) Baca teks lengkap dokumen game hasil pencarian (mendukung paginasi offset):',
    '   ```gc-tool {"tool":"read_game_document","url":"https://...","offset":0} ```',
    '6) Cari panduan game / boss / build / fix PC di Wiki & PCGamingWiki:',
    '   ```gc-tool {"tool":"search_game_wiki","query":"weakness boss","gameName":"Metaphor ReFantazio"} ```',
    '7) Baca isi halaman wiki hasil pencarian:',
    '   ```gc-tool {"tool":"read_wiki_page","url":"https://...","sectionQuery":"weakness"} ```',
    '8) Periksa folder & file game lokal pengguna:',
    '   - ```gc-tool {"tool":"scan_game_files","path":"<folder di atas>","maxDepth":4} ``` (prioritaskan ini untuk mencari kandidat .exe utama, ROM, & file config!)',
    '   - ```gc-tool {"tool":"inspect_library_game","query":"<nama game atau gameId>"} ``` (lihat konfigurasi lengkap game di library)',
    '   - ```gc-tool {"tool":"list_dir","path":"<folder di atas>"} ```',
    '   - ```gc-tool {"tool":"find_files","root":"<folder di atas>","pattern":".ini"} ```',
    '   - ```gc-tool {"tool":"read_file","path":"<file path>","startLine":1,"maxLines":120} ```',
    '   - ```gc-tool {"tool":"search_in_files","root":"<folder di atas>","query":"ShadowQuality"} ```',
    '9) Inspeksi struktur JSON/tile peta interaktif web open-source (untuk diubah jadi Peta Native lokal):',
    '   ```gc-tool {"tool":"inspect_web_map","url":"https://..."} ```',
    'WAJIB: untuk fusion/weakness Persona 3 Reload / 5 Royal SELALU panggil tool persona_* terlebih dahulu (baca nama Persona dari teks atau tangkapan layar user).',
    'WAJIB: SELALU panggil scan_game_files / find_files / read_file terlebih dahulu sebelum mengusulkan path file dalam configure_game, add_game, atau patch_config — JANGAN pernah mengarang path!',
    'WAJIB: Sebelum membuat import_native_map_recipe, SELALU panggil inspect_web_map terlebih dahulu untuk memverifikasi endpoint JSON & nama field nyata! Jika inspect_web_map melaporkan situs terproteksi/komersial (misal MapGenie/Cloudflare), gunakan set_game_map sebagai gantinya.',
    '',
    '=== AKSI OTOMATIS (OPSIONAL — BUTUH KONFIRMASI 1-KLIK PENGGUNA) ===',
    'Jika Anda menyarankan perubahan nyata di launcher/config atau merekomendasikan game dari library, sertakan blok fenced persis bertag ```gc-action di bagian akhir:',
    '1) Konfigurasi Penuh Game di Library (ubah nama, exe/URI, ROM, working dir, launch args, process name, tags, favorit, overlay AI):',
    '```gc-action',
    '{"type":"configure_game","gameId":"<id>","name":"Nama Resmi","launchType":"exe","path":"D:\\\\Games\\\\Game\\\\Game-Win64-Shipping.exe","installDir":"D:\\\\Games\\\\Game","launchArgs":"-dx12","processName":"Game-Win64-Shipping.exe","tags":["RPG"],"favorite":false,"disableAiOverlay":false,"refreshMetadata":true,"reason":"Alasan singkat"}',
    '```',
    '(Cukup sertakan field yang perlu diubah; gunakan field ini jika mengubah lebih dari 1 hal sekaligus atau memilih file game utama).',
    '2) Tambah & Konfigurasi Game Baru dari Folder/File yang Dipindai:',
    '```gc-action',
    '{"type":"add_game","name":"Nama Game","path":"D:\\\\Games\\\\Game\\\\Game.exe","installDir":"D:\\\\Games\\\\Game","launchArgs":"","processName":"Game.exe","source":"manual","tags":["Action"],"refreshMetadata":true,"reason":"Game utama ditemukan di folder"}',
    '```',
    '3) Mengubah Launch Args saja:',
    '```gc-action',
    '{"type":"update_launch_args","gameId":"<id>","launchArgs":"-dx12 -novid","reason":"Alasan singkat"}',
    '```',
    '4) Mengubah Process Name (untuk tracking playtime):',
    '```gc-action',
    '{"type":"update_process_name","gameId":"<id>","processName":"Game-Win64-Shipping.exe","reason":"Alasan"}',
    '```',
    '5) Memperbaiki Executable Path / InstallDir game saja:',
    '```gc-action',
    '{"type":"update_game_path","gameId":"<id>","path":"D:\\\\Games\\\\Game\\\\Binaries\\\\Win64\\\\Game.exe","installDir":"D:\\\\Games\\\\Game\\\\Binaries\\\\Win64","reason":"Alasan"}',
    '```',
    '6) Mengubah File Config (.ini/.json dari daftar "File konfigurasi ditemukan" atau hasil read_file saja — JANGAN mengarang path!):',
    '```gc-action',
    '{"type":"patch_config","gameId":"<id>","filePath":"<exact path>","reason":"Alasan","changes":[{"section":"ScalabilityGroups","key":"sg.ShadowQuality","value":"2"}]}',
    '```',
    '7) Merekomendasikan Game dari Library (hanya gunakan ID dari daftar library di atas):',
    '```gc-action',
    '{"type":"recommend_games","reason":"Alasan singkat","gameIds":["<id1>","<id2>"]}',
    '```',
    '8) Membuat Checklist In-Game & Pin ke HUD (gunakan saat user minta langkah quest, persiapan boss, daftar farming, atau checklist):',
    '```gc-action',
    '{"type":"add_checklist_items","gameId":"<id>","title":"Persiapan Boss","items":["Langkah 1","Langkah 2"],"pinHud":true,"reason":"Checklist siap tampil di Pinned HUD"}',
    '```',
    '9) Menetapkan Peta Interaktif untuk Game (gunakan saat user meminta mencari atau memasang peta interaktif game):',
    '```gc-action',
    '{"type":"set_game_map","gameId":"<id>","label":"Nama Peta","url":"https://...","reason":"Peta interaktif komunitas"}',
    '```',
    '10) Merakit Paket Peta Native Lokal (hanya untuk daftar marker kecil hasil ekstraksi file lokal/REA):',
    '```gc-action',
    '{"type":"save_native_map_pack","gameId":"<id>","label":"Nama Peta Native","bounds":{"minX":-6000,"maxX":6288,"minZ":-5000,"maxZ":5240},"categories":[{"id":"shrine","label":"Shrine","color":"#2FA8FF"}],"markers":[{"id":"m1","cat":"shrine","label":"Nama Titik","x":0,"z":0,"flag":""}],"reason":"Paket peta native lokal"}',
    '```',
    '11) Mengimpor Peta Web Open-Source ke Peta Native Lokal via Resep Deklaratif (WAJIB inspect_web_map dahulu — JANGAN ketik ribuan marker secara manual!):',
    '```gc-action',
    '{"type":"import_native_map_recipe","gameId":"<id>","label":"Nama Peta Native","attribution":"Nama Sumber Open-Source","sourceUrl":"https://...","bounds":{"minX":-5000,"maxX":5000,"minZ":-4000,"maxZ":4000},"tileSpec":{"template":"https://.../tiles/{z}/{x}/{y}.png","zoom":3,"cols":6,"rows":5},"layers":[{"id":"surface","label":"Surface","minY":-150,"maxY":600}],"categories":[{"id":"shrine","label":"Shrine","color":"#2FA8FF"}],"lookups":[{"id":"msg","url":"https://.../names.json"}],"sources":[{"url":"https://.../markers.json","itemsPath":"features","cat":"shrine","fields":{"id":"id","label":"properties.name","x":"geometry.coordinates.0","y":"properties.y","z":"geometry.coordinates.1"}}],"reason":"Impor peta web open-source ke Peta Native offline"}',
    '```'
  );

  return lines.join('\n');
}

async function listAiModels(rawSettings = {}) {
  const cfg = resolveAiConfig(rawSettings);
  try {
    if (cfg.protocol === 'acp') {
      return listAcpModels(cfg);
    }

    if (cfg.protocol === 'ollama') {
      const res = await fetch(`${cfg.baseUrl}/api/tags`, {
        headers: { ...cfg.customHeaders },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { ok: false, error: `Ollama HTTP ${res.status}`, models: [] };
      const json = await res.json();
      const models = (json?.models || []).map((m) => m.name).filter(Boolean);
      return { ok: true, models };
    }

    if (cfg.protocol === 'gemini') {
      if (!cfg.apiKey) return { ok: false, error: 'Masukkan API Key Gemini terlebih dahulu.', models: [] };
      const res = await fetch(`${cfg.baseUrl}/models?key=${encodeURIComponent(cfg.apiKey)}`, {
        headers: { ...cfg.customHeaders },
        signal: AbortSignal.timeout(8000),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        return { ok: false, error: json?.error?.message || `Gemini HTTP ${res.status}`, models: [] };
      }
      const models = (json?.models || [])
        .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
        .map((m) => String(m.name || '').replace(/^models\//, ''))
        .filter((name) => name && !/(lyria|imagen|embedding|aqa|tts|transcribe|veo|bisheng)/i.test(name));
      return { ok: true, models };
    }

    if (cfg.protocol === 'anthropic') {
      return {
        ok: true,
        models: ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest'],
      };
    }

    // openai-compatible (/models)
    const headers = { ...cfg.customHeaders };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const res = await fetch(`${cfg.baseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(8000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, error: json?.error?.message || `HTTP ${res.status}`, models: [] };
    }
    const models = (json?.data || []).map((m) => m.id).filter(Boolean).slice(0, 60);
    return { ok: true, models };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal mengambil daftar model.', models: [] };
  }
}

async function testAiConnection(rawSettings = {}) {
  const cfg = resolveAiConfig(rawSettings);
  if (cfg.protocol === 'acp') {
    return testAcpConnection(cfg);
  }
  if (!cfg.model && cfg.protocol !== 'ollama') {
    return { ok: false, error: 'Nama Model wajib diisi.' };
  }

  try {
    if (cfg.protocol === 'gemini') {
      if (!cfg.apiKey) return { ok: false, error: 'API Key Gemini belum diisi.' };
      const res = await fetch(
        `${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...cfg.customHeaders },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: 'Balas dengan satu kata: OK' }] }],
            generationConfig: { maxOutputTokens: 8 },
          }),
          signal: AbortSignal.timeout(12000),
        }
      );
      const json = await res.json().catch(() => null);
      if (!res.ok) return { ok: false, error: json?.error?.message || `Gemini HTTP ${res.status}` };
      return { ok: true, message: `Terhubung ke Gemini (${cfg.model})!` };
    }

    if (cfg.protocol === 'ollama') {
      const res = await fetch(`${cfg.baseUrl}/api/tags`, {
        headers: { ...cfg.customHeaders },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) return { ok: false, error: `Ollama HTTP ${res.status}` };
      const json = await res.json();
      const installed = (json?.models || []).map((m) => m.name);
      return {
        ok: true,
        message: installed.length
          ? `Ollama aktif (${installed.length} model lokal terdeteksi: ${installed.slice(0, 3).join(', ')})`
          : 'Ollama aktif, silakan pull model terlebih dahulu (mis. ollama pull qwen2.5:7b).',
      };
    }

    if (cfg.protocol === 'anthropic') {
      if (!cfg.apiKey) return { ok: false, error: 'API Key Anthropic belum diisi.' };
      const res = await fetch(`${cfg.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
          ...cfg.customHeaders,
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: 8,
          messages: [{ role: 'user', content: 'Say OK' }],
        }),
        signal: AbortSignal.timeout(12000),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) return { ok: false, error: json?.error?.message || `Anthropic HTTP ${res.status}` };
      return { ok: true, message: `Terhubung ke Anthropic (${cfg.model})!` };
    }

    // openai-compatible
    const headers = { 'Content-Type': 'application/json', ...cfg.customHeaders };
    if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
    const res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 8,
        messages: [{ role: 'user', content: 'Say OK' }],
      }),
      signal: AbortSignal.timeout(12000),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) return { ok: false, error: json?.error?.message || json?.message || `HTTP ${res.status}` };
    return { ok: true, message: `Terhubung ke ${cfg.baseUrl} (${cfg.model})!` };
  } catch (err) {
    return { ok: false, error: err?.message || 'Gagal terhubung ke server AI.' };
  }
}

async function consumeSseLines(stream, onLine) {
  const reader = stream.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nlIdx;
    while ((nlIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, nlIdx).trim();
      buffer = buffer.slice(nlIdx + 1);
      if (line) onLine(line);
    }
  }
  const tail = buffer.trim();
  if (tail) onLine(tail);
}

async function streamAiChat({
  requestId,
  settings = {},
  systemPrompt = '',
  messages = [],
  imageBase64 = '',
  chatKey = 'global',
  cwd = '',
  spoilerKey = '',
  isToolFollowUp = false,
  toolObservationText = '',
  liveStateSig = '',
  liveStateDeltaBlock = '',
  getPermissionMode = null,
  onDelta,
  onToolEvent,
  onPermissionRequest,
  onPermissionResolved,
}) {
  const cfg = resolveAiConfig(settings);
  if (cfg.protocol === 'acp') {
    const acpRes = await streamAcpChat({
      requestId,
      chatKey,
      cwd,
      cfg,
      getPermissionMode,
      systemPrompt,
      messages,
      imageBase64,
      isToolFollowUp,
      toolObservationText,
      spoilerKey,
      liveStateSig,
      liveStateDeltaBlock,
      onDelta,
      onToolEvent,
      onPermissionRequest,
      onPermissionResolved,
    });
    const rawText = acpRes?.rawText || '';
    const noTools = extractAiToolCalls(rawText).cleanText;
    const { cleanText, proposals } = extractAiActionProposals(noTools);
    return {
      rawText,
      text: cleanText,
      proposals,
      aborted: Boolean(acpRes?.aborted),
      stopReason: acpRes?.stopReason || '',
      deniedTools: Array.isArray(acpRes?.deniedTools) ? acpRes.deniedTools : [],
      executedTools: Array.isArray(acpRes?.executedTools) ? acpRes.executedTools : [],
    };
  }

  if (!cfg.model) {
    throw new Error('Nama Model AI belum diatur di Settings → AI Companion.');
  }
  const preset = AI_PROVIDER_PRESETS[cfg.provider];
  if (preset?.requiresKey && !cfg.apiKey && cfg.protocol !== 'ollama') {
    throw new Error(`API Key untuk ${preset.label} belum diisi di Settings → AI Companion.`);
  }

  const controller = new AbortController();
  activeRequests.set(requestId, controller);
  let fullText = '';

  const emitChunk = (chunk) => {
    if (!chunk) return;
    fullText += chunk;
    onDelta?.(chunk);
  };

  try {
    const trimmedHistory = (Array.isArray(messages) ? messages : []).slice(-16);

    if (cfg.protocol === 'gemini') {
      const buildGeminiContents = (foldSystemPrompt = false) =>
        trimmedHistory.map((m, idx) => {
          const isLastUser = m.role === 'user' && idx === trimmedHistory.length - 1;
          const isFirstUser = idx === 0 && m.role === 'user';
          const textBody =
            foldSystemPrompt && isFirstUser && systemPrompt
              ? `[INSTRUKSI SISTEM]\n${systemPrompt}\n\n[PESAN PENGGUNA]\n${String(m.content || '')}`
              : String(m.content || '');
          const parts = [{ text: textBody }];
          if (isLastUser && imageBase64) {
            parts.push({ inline_data: { mime_type: 'image/jpeg', data: imageBase64 } });
          }
          return { role: m.role === 'assistant' ? 'model' : 'user', parts };
        });

      const sendGemini = (foldSystemPrompt = false, useGoogleSearch = settings?.aiGoogleSearch !== false) => {
        const body = {
          contents: buildGeminiContents(Boolean(foldSystemPrompt && systemPrompt)),
          generationConfig: { temperature: cfg.temperature },
        };
        if (!foldSystemPrompt && systemPrompt) {
          body.systemInstruction = { parts: [{ text: systemPrompt }] };
        }
        if (useGoogleSearch) {
          body.tools = [{ google_search: {} }];
        }
        return fetchWithRetry(
          `${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(cfg.apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...cfg.customHeaders },
            body: JSON.stringify(body),
          },
          { retries: 2, signal: controller.signal }
        );
      };

      let foldSys = false;
      let useSearch = settings?.aiGoogleSearch !== false;
      let res = await sendGemini(foldSys, useSearch);
      for (let attempt = 0; attempt < 2 && !res.ok && res.status === 400; attempt += 1) {
        const errJson = await res.json().catch(() => null);
        const errMsg = errJson?.error?.message || `Gemini HTTP ${res.status}`;
        let changed = false;
        if (!foldSys && /developer instruction|system.?instruction/i.test(errMsg)) {
          foldSys = true;
          changed = true;
        }
        if (useSearch && /google_search|search grounding|tools? (?:is|are) not/i.test(errMsg)) {
          useSearch = false;
          changed = true;
        }
        if (!changed) {
          throw new Error(errMsg);
        }
        res = await sendGemini(foldSys, useSearch);
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error?.message || `Gemini HTTP ${res.status}`);
      }

      await consumeSseLines(res.body, (line) => {
        if (!line.startsWith('data:')) return;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        try {
          const obj = JSON.parse(payload);
          const parts = obj?.candidates?.[0]?.content?.parts || [];
          for (const p of parts) {
            if (p?.text) emitChunk(p.text);
          }
        } catch {
          // ignore partial JSON line
        }
      });
    } else if (cfg.protocol === 'anthropic') {
      const formatted = trimmedHistory.map((m, idx) => {
        const isLastUser = m.role === 'user' && idx === trimmedHistory.length - 1;
        if (isLastUser && imageBase64) {
          return {
            role: 'user',
            content: [
              { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } },
              { type: 'text', text: String(m.content || '') },
            ],
          };
        }
        return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') };
      });

      const res = await fetch(`${cfg.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': cfg.apiKey,
          'anthropic-version': '2023-06-01',
          ...cfg.customHeaders,
        },
        body: JSON.stringify({
          model: cfg.model,
          max_tokens: 2048,
          temperature: cfg.temperature,
          system: systemPrompt,
          stream: true,
          messages: formatted,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error?.message || `Anthropic HTTP ${res.status}`);
      }

      await consumeSseLines(res.body, (line) => {
        if (!line.startsWith('data:')) return;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        try {
          const obj = JSON.parse(payload);
          if (obj.type === 'content_block_delta' && obj.delta?.text) {
            emitChunk(obj.delta.text);
          }
        } catch {
          // ignore
        }
      });
    } else if (cfg.protocol === 'ollama') {
      const formatted = [
        { role: 'system', content: systemPrompt },
        ...trimmedHistory.map((m, idx) => {
          const isLastUser = m.role === 'user' && idx === trimmedHistory.length - 1;
          const msg = { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') };
          if (isLastUser && imageBase64) msg.images = [imageBase64];
          return msg;
        }),
      ];

      const res = await fetch(`${cfg.baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...cfg.customHeaders },
        body: JSON.stringify({
          model: cfg.model,
          messages: formatted,
          stream: true,
          options: { temperature: cfg.temperature },
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(errText || `Ollama HTTP ${res.status}`);
      }

      await consumeSseLines(res.body, (line) => {
        try {
          const obj = JSON.parse(line);
          if (obj?.message?.content) emitChunk(obj.message.content);
        } catch {
          // ignore
        }
      });
    } else {
      // OpenAI-compatible SSE (OpenAI, OpenRouter, Groq, DeepSeek, LM Studio, custom proxies)
      const formatted = [
        { role: 'system', content: systemPrompt },
        ...trimmedHistory.map((m, idx) => {
          const isLastUser = m.role === 'user' && idx === trimmedHistory.length - 1;
          if (isLastUser && imageBase64) {
            return {
              role: 'user',
              content: [
                { type: 'text', text: String(m.content || '') },
                { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
              ],
            };
          }
          return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') };
        }),
      ];

      const headers = { 'Content-Type': 'application/json', ...cfg.customHeaders };
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;

      const res = await fetchWithRetry(
        `${cfg.baseUrl}/chat/completions`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: cfg.model,
            messages: formatted,
            temperature: cfg.temperature,
            stream: true,
          }),
        },
        { retries: 2, signal: controller.signal }
      );

      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error?.message || errJson?.message || `HTTP ${res.status}`);
      }

      await consumeSseLines(res.body, (line) => {
        if (!line.startsWith('data:')) return;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        try {
          const obj = JSON.parse(payload);
          const delta = obj?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string') emitChunk(delta);
        } catch {
          // ignore
        }
      });
    }

    const noTools = extractAiToolCalls(fullText).cleanText;
    const { cleanText, proposals } = extractAiActionProposals(noTools);
    return { rawText: fullText, text: cleanText, proposals, aborted: false };
  } catch (err) {
    if (err?.name === 'AbortError') {
      const noTools = extractAiToolCalls(fullText).cleanText;
      const { cleanText, proposals } = extractAiActionProposals(noTools);
      return { rawText: fullText, text: cleanText, proposals, aborted: true };
    }
    throw err;
  } finally {
    activeRequests.delete(requestId);
  }
}

async function runAgenticAiChat({
  requestId,
  settings = {},
  systemPrompt = '',
  messages = [],
  imageBase64 = '',
  allowedRoots = [],
  focusGame = null,
  allGames = [],
  chatKey = 'global',
  cwd = '',
  spoilerKey = '',
  liveStateSig = '',
  liveStateDeltaBlock = '',
  documentMode = '',
  getPermissionMode = null,
  onDelta,
  onToolEvent,
  onPermissionRequest,
  onPermissionResolved,
  onResetStream,
}) {
  const workingMessages = Array.isArray(messages) ? [...messages] : [];
  const MAX_ROUNDS = documentMode === 'full_document' ? 6 : 4;
  let lastResult = { rawText: '', text: '', proposals: [], aborted: false };
  let toolObservationText = '';
  let documentMeta = null;
  const KNOWLEDGE_TOOLS = new Set([
    'persona_best_fusions',
    'persona_lookup',
    'persona_enemy_lookup',
    'search_game_wiki',
    'read_wiki_page',
    'search_game_document',
    'read_game_document',
    'inspect_library_game',
  ]);

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    lastResult = await streamAiChat({
      requestId,
      settings,
      systemPrompt,
      messages: workingMessages,
      imageBase64: round === 0 ? imageBase64 : '',
      chatKey,
      cwd,
      spoilerKey,
      isToolFollowUp: round > 0,
      toolObservationText,
      liveStateSig: round === 0 ? liveStateSig : '',
      liveStateDeltaBlock: round === 0 ? liveStateDeltaBlock : '',
      getPermissionMode,
      onDelta,
      onToolEvent,
      onPermissionRequest,
      onPermissionResolved,
    });

    if (lastResult.aborted) break;

    const { toolCalls } = extractAiToolCalls(lastResult.rawText || '');
    if (toolCalls.length === 0) break;

    const executableCalls = toolCalls
      .slice(0, 3)
      .filter((tc) => KNOWLEDGE_TOOLS.has(tc.tool) || (Array.isArray(allowedRoots) && allowedRoots.length > 0));
    if (executableCalls.length === 0) break;

    const observations = [];
    for (const tc of executableCalls) {
      const label = formatToolActivityLabel(tc);
      onToolEvent?.({ tool: tc.tool, label, status: 'running' });
      const res = await executeGameTool(tc, allowedRoots, focusGame, allGames);
      if (tc.tool === 'read_game_document' && res?.ok && res?.url) {
        documentMeta = {
          url: res.url,
          title: res.title || documentMeta?.title || '',
        };
      }
      onToolEvent?.({ tool: tc.tool, label, status: res.ok ? 'done' : 'error' });
      observations.push(
        `[Tool: ${tc.tool}]\n${res.ok ? res.output : `Error: ${res.error}`}`
      );
    }

    toolObservationText = `=== HASIL INSPEKSI FILE NYATA ===\n${observations.join('\n\n')}\n\nSekarang lanjutkan analisismu (atau panggil tool lain jika masih perlu, atau berikan jawaban final + blok gc-action bila perlu).`;

    workingMessages.push({
      id: `ai-tool-${round}-${Date.now()}`,
      role: 'assistant',
      content: lastResult.rawText,
    });
    workingMessages.push({
      id: `user-obs-${round}-${Date.now()}`,
      role: 'user',
      content: toolObservationText,
    });

    onResetStream?.();
  }

  return {
    text: lastResult.text,
    proposals: lastResult.proposals,
    aborted: lastResult.aborted,
    documentMeta,
  };
}

module.exports = {
  resolveAiConfig,
  buildCompanionSystemPrompt,
  listAiModels,
  testAiConnection,
  streamAiChat,
  runAgenticAiChat,
  abortAiRequest,
};
