# 10 — Technical Design Document (TDD)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-10` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Tujuan** | Bedah implementasi teknis subsistem kompleks dan keputusan rekayasa tingkat kode |

---

## 1. Zero-FPS-Tax Power Suspend (`usePowerSuspend`)

Agar launcher sinematik (WebGL2 shader `WebGLAuroraCanvas.jsx`, partikel `AtmosphericCanvas.jsx`, dan video background `TrailerBackdrop.jsx`) tidak mengonsumsi GPU/CPU saat pemain masuk ke dalam game:
1. Main Process mengirimkan IPC `window-visibility-changed` (`{ visible, focused }`) pada event `minimize`, `hide`, `blur`, `restore`, `show`, `focus` serta `game-status-changed` saat sesi game mulai/berakhir.
2. Hook `src/hooks/usePowerSuspend.js` menghitung `isSuspended = !vis.visible || Boolean(anyGameRunning)`.
3. Seluruh komponen animasi berat berlangganan `isSuspended`:
   - `WebGLAuroraCanvas` & `AtmosphericCanvas` membatalkan `requestAnimationFrame` selama `paused={true}`.
   - `TrailerBackdrop` menjeda elemen `<video>` atau membongkar frame video saat suspended.
   - Polling `system:getTelemetry` di UI dijeda otomatis agar CPU tidak terganggu saat game berat berjalan.

---

## 2. Windows Hardware Profiling Akurat (`electron/hardwareProfile.js`)

Pengambilan profil hardware Windows menghadapi 3 kendala OS klasik: batas WMI `Win32_VideoController.AdapterRAM` mentok di `4 GB` (32-bit unsigned int), kemunculan adapter virtual (seperti *MuMuPlayer* atau *Microsoft Basic Display Driver*), dan lambatnya inisialisasi CIM PowerShell (> 7.5 detik pada cold start).

**Solusi Rekayasa:**
1. **Pembacaan VRAM 64-bit dari Registry:** Skrip PowerShell membaca `HKLM:\SYSTEM\ControlSet001\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}\00xx`:
   - Mengutamakan nilai 64-bit `HardwareInformation.qwMemorySize` (mis. `12884901888` byte → `12.0 GB` untuk RTX 3060).
   - Menangani fallback 32-bit `HardwareInformation.MemorySize` yang kadang bertipe `byte[]` via `[BitConverter]::ToUInt32($ms, 0)`.
2. **Filter & Scoring GPU (`pickPrimaryGpu`):**
   - Menyingkirkan adapter berpola `/microsoft basic|mumuplayer|virtual display|parsec|iddsample|spacedesk|oray|citrix|vmware/i`.
   - Memberikan skor `+100` bagi GPU diskret (`NVIDIA / GeForce RTX / GTX / Radeon RX / Intel Arc`) ditambah kapasitas VRAM GB.
3. **Timeout & Cache Guard:**
   - Timeout dinaikkan menjadi `22.000 ms` (`maxBuffer: 1 MB`) untuk mencegah kegagalan pada *cold boot*.
   - **Never Cache Null GPU:** File `hardware-profile.json` (TTL 24 jam) **hanya ditulis bila `primaryGpu` valid** (`if (primaryGpu)`), mencegah hasil gagal/kosong menempel di cache selama 24 jam.

---

## 3. Multi-Provider Streaming LLM & Penanganan Error Real-World (`electron/aiClient.js`)

### 3.1 Ketahanan Request & Fallback Otomatis
1. **Retry HTTP 503 & 429 (`fetchWithRetry`):**
   - Model berkebutuhan tinggi (seperti `gemini-3.8-flash`) sering membalas `503 high demand` sementara atau `429`. `fetchWithRetry` mengulang maksimal `2` kali dengan jeda `1400ms * attempt` yang mendukung pembatalan instan via `AbortSignal`.
2. **Gemini `Developer instruction is not enabled` Fallback:**
   - Sejumlah model Gemini preview/lite menolak field `systemInstruction` di API payload dengan error HTTP 400. Jika error mengandung `developer instruction is not enabled`, `streamAiChat` otomatis melakukan *retry* dengan menggabungkan `systemPrompt` ke awal pesan user pertama dalam blok `[INSTRUKSI SISTEM]` dan menyetel `systemInstruction` menjadi `null`.
3. **Google Search Grounding Graceful Fallback:**
   - Bila `aiGoogleSearch === true` pada protokol Gemini, request pertama menyertakan `tools: [{ google_search: {} }]`. Jika model menolak tool tersebut (`HTTP 400`), sistem otomatis mengulang permintaan tanpa `google_search`.
4. **Filter Model Non-Chat di `listAiModels`:**
   - Menapis daftar model Gemini agar hanya menampilkan model dengan `supportedGenerationMethods` mencakup `generateContent` dan bukan model audio/gambar/video (`lyria|imagen|embedding|aqa|tts|transcribe|veo|bisheng`).

### 3.2 Parser SSE Multi-Protokol
`consumeSseLines(readableStream, onLine)` membaca stream `Uint8Array` via `TextDecoder` dengan buffer baris `\n` agar pemotongan paket TCP di tengah JSON tidak menyebabkan kegagalan parsing token.

---

## 4. Agentic AI Tool Sandbox & Engine Pengetahuan Deterministik

### 4.1 Isolasi Sistem File (`electron/gameTools.js`)
- Akar direktori yang diizinkan (`getGameInspectionRoots`) mencakup: `game.installDir`, root folder game di atas `Binaries\Win64` (maks 2–3 level induk), folder bernama serasi dengan token judul game di `LOCALAPPDATA`, `APPDATA`, `Documents\My Games`, `Saved Games`, serta folder emulator.
- Seluruh tool (`list_dir`, `find_files`, `read_file`, `search_in_files`) **wajib** lolos `isAllowedInspectionPath()`:
  - Memblokir jalur sensitif: `\windows\`, `\system32\`, `\syswow64\`, `\.ssh\`, data profil Chrome/Edge.
  - Melewati folder aset raksasa (`paks`, `movies`, `textures`, `shaderpackages`, `node_modules`) pada traversal rekursif.
  - Membatasi `read_file` hanya pada ekstensi teks/config (`TEXT_READ_EXTS`) dengan maksimal `160` baris per baca untuk menjaga konteks LLM tetap hemat token.

### 4.2 Mesin Persona & Live Wiki (`personaData.js`, `webKnowledge.js`)
- **Dataset Terverifikasi:** Mengunduh 4 file JSON Aqiu384 ke `userData/game-data/{p3r,p5r}/` dengan `DATASET_TTL_MS = 30 hari`. Menghitung seluruh kombinasi *normal 2-way fusion* (lintas Arcana & *same-Arcana down-fusion*) dan *special recipes* serta mendekode string resistensi 10-elemen (`z/w` Weak, `s/t` Resist, `n/_` Null, `r` Repel, `d` Drain).
- **Keterjangkauan Jaringan Regional:** Karena mesin pencari tertentu (*DuckDuckGo*) mengalami timeout di ISP Indonesia, `webKnowledge.js` langsung mengkueri API MediaWiki resmi (`*.fandom.com/api.php`, `pcgamingwiki.com/w/api.php`, `en.wikipedia.org/w/api.php`) yang tervalidasi terhadap `ALLOWED_WIKI_HOST_RE` dan bebas SSRF IP lokal.

---

## 5. In-Game Floating Overlay & Non-Invasive Design (`electron/main.js`)

1. **Level & Fokus Window:** `overlayWindow` dibuat dengan `{ frame: false, transparent: true, skipTaskbar: true, alwaysOnTop: true }` serta `setAlwaysOnTop(true, 'screen-saver')` dan `setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })`.
2. **Non-Focus-Stealing Pill:** Saat `overlayExpanded === false`, jendela diset `setFocusable(false)` dan dipanggil lewat `showInactive()` berukuran `188×44` px di pojok kanan atas `workArea`. Ini menjaga fokus kontroler/mouse tetap di dalam game.
3. **Clean Screen Capture before Expand:** Ketika pengguna menekan `Ctrl+Shift+A` atau tombol Kamera pada overlay, `overlayWindow.hide()` dipanggil sementara (`~90 ms`) sebelum `capturePrimaryScreenJpeg()` dijalankan agar panel overlay sendiri tidak ikut terpotret, lalu `setFocusable(true)` & `focus()` diaktifkan ketika panel chat mengembang.
4. **Online / Anti-Cheat Guard:** `isGameEligibleForOverlay(game, settings)` memeriksa: (1) `settings.inGameAiOverlay !== false`, (2) `!game.disableAiOverlay`, (3) `!isOnlineOrAntiCheatGame(game)`, dan (4) `!scanGameOptimizationContext(game).antiCheatProtected`.

---

## 6. Peluncuran Multi-Tahap, Scanner & YouTube Embed

1. **Wrapper Executable Handoff (`electron/launcher.js`):** Banyak game meluncurkan *bootstrapper* (mis. `Launcher.exe`) yang langsung mati setelah menjalankan biner game utama (`Game-Win64-Shipping.exe`). Jika `trackedExe !== launchedExe`, event `child.on('exit')` memicu `startProcessMonitor(trackedExe, 90000)` berbasis `tasklist` setiap 5 detik sehingga status *Running*, *Power Suspend*, *Playtime*, dan *Overlay* tetap sinkron hingga game sesungguhnya ditutup.
2. **Heuristik Anti-Stub Scanner (`electron/scanner.js`):** Pada repositori atau instalasi game yang memiliki duplikat `.exe` stub di luar folder DLL (menyebabkan error `Unable to load library steam_api64.dll`), fungsi `pickBestExeCandidate` menyertakan sinyal `hasSiblingDlls(path.dirname(exePath))` sebagai penentu prioritas setelah `*-Win64-Shipping.exe`.
3. **YouTube `Referer` Header Injection (`electron/main.js`):** Menyetel header `Referer: https://www.youtube-nocookie.com/` via `session.defaultSession.webRequest.onBeforeSendHeaders` untuk semua host `youtube.com` / `youtube-nocookie.com` ketika asal permintaan berupa `file://` atau `localhost`, mencegah Error 153 di build rilis Electron.
4. **ASAR-Safe PowerShell Script:** `package.json` mencantumkan `"asarUnpack": ["electron/gamepad-home-watcher.ps1"]` dan `gamepadWatcher.js` mengganti `app.asar` menjadi `app.asar.unpacked` saat membangun argumen `-File` untuk `powershell.exe`.

---

## 7. Decomp & Recomp Hub, ROM Verifier, Mod Manager & Runtime Auto-Fixer

1. **Hybrid Catalog & GitHub Actions (`electron/decompCatalog.js`, `scripts/build-decomp-catalog.mjs`, `.github/workflows/update-decomp-catalog.yml`):**
   - Pipeline harian di GitHub Actions menarik direktori komunitas terbuka (*PortsDR*, *PSXRecomp*, *RecompHaven*) dengan parser aman tanpa `eval`/`vm` (`jsObjectLiteralToJson`) lalu menerbitkan JSON terdeduplikasi ke branch `catalog`.
   - Launcher memakai cache TTL 24 jam (`decomp-catalog-cache.json`), menarik feed GitHub secara instan, dan otomatis melakukan *fallback* ke sumber komunitas langsung maupun cache *stale* saat offline.
2. **Dual-Mode Setup Planner (`electron/forgeClient.js`, `electron/decompPlanner.js`):**
   - `parseForgeUrl` membatasi domain forge ke HTTPS publik (anti-SSRF/IP privat) dan `pickBestWindowsAsset` menilai aset Windows secara deterministik.
   - `buildHeuristicPlan` selalu tersedia tanpa API key AI, sementara `analyzeDecompRepo` dapat memanggil `aiClient.js` lalu memvalidasi hasilnya lewat `validateSetupPlan` (menghapus `..` traversal dan membatasi URL unduhan hanya ke aset rilis resmi repo).
3. **Zip-Slip Safe Setup & 2-Version Rollback (`electron/decompSetup.js`):**
   - Menggunakan `7zip-bin` (di-unpack via `asarUnpack`) untuk mengekstrak `.zip`/`.7z`/`.rar` ke folder staging, memvalidasi seluruh path hasil ekstrak (`isPathInsideDir`), memverifikasi SHA-256 opsional, menyalin ROM beserta file `.bin` pendamping `.cue` (tanpa memindahkan koleksi asli user), serta mengarsipkan hingga 2 versi port lama di `Versions/` agar *rollback* aman tanpa menyentuh save/ROM/mod.
4. **ROM Header Verifier & Incremental Indexer (`electron/romVerifier.js`, `electron/romIndex.js`):**
   - Membaca byte header biner secara langsung untuk N64 (deteksi & byte-swap `.z64`/`.v64`/`.n64`), GBA (termasuk checksum komplemen), NDS, NES, GameCube/Wii, dan serial disc PS1; melewati file yang tidak berubah (`size` + `mtimeMs`) pada pemindaian ulang.
5. **Mod Conflict Detector & Windows Runtime Scanner (`electron/modManager.js`, `electron/winRuntimes.js`, `electron/portSaves.js`):**
   - Mendeteksi bentrok internal antar arsip mod via `7za l -slt`, menyelesaikan dependensi Thunderstore dengan *visited-set cycle guard*, memindai import DLL (`vcruntime140`, `d3dx9_*`, `.runtimeconfig.json` .NET 8) sambil mengabaikan DLL yang dibundel lokal di folder game, dan terintegrasi langsung ke `crashDoctor.js`.
