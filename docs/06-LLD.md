# 06 — Low-Level Design (LLD)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-06` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Produk** | GameContainer |

---

## 1. Inventaris Modul Backend (`electron/`)

Seluruh kode backend Electron berjumlah **21 file** menggunakan **CommonJS (`"type": "commonjs"`)**:

| File | Baris | Tanggung Jawab & Simbol Utama |
| --- | --: | --- |
| `electron/main.js` | 1572 | Entry point Main Process, Chromium GPU switches, registrasi `gamecover://`, `webRequest` YouTube `Referer`, lifecycle `mainWindow` & `overlayWindow`, Tray, `globalShortcut`, dan seluruh 68 handler `ipcMain.handle`. |
| `electron/preload.js` | 106 | `contextBridge.exposeInMainWorld('api', ...)` membungkus 68 `invoke` dan 11 `subscribe` listener dengan fungsi unsubscribe. |
| `electron/store.js` | 247 | `DEFAULT_SETTINGS`, `writeJsonAtomic`, `loadGames`, `saveGames`, `loadSettings`, `saveSettings` (termasuk `safeStorage` DPAPI `encryptAiKey`/`decryptAiKey`), `loadDownloads`, `saveDownloads`, `loadCustomSources`, `saveCustomSources`. |
| `electron/utils.js` | 1212 | Pure helpers lintas modul: `migrateGameEntry`, `deduplicateAndMerge`, `pruneMissingGames`, `parseLaunchArgs`, `isAllowedLaunchUri`, `isAllowedDownloadUri`, `resolveSafeCoverPath`, `parseVdfLibraryFolders`, `parseSteamAcfManifest`, `parseEpicManifest`, `parseRiotProductSettingsYaml`, parser RAWG/IGDB/YouTube, `AI_PROVIDER_PRESETS`, `extractAiToolCalls`, `extractAiActionProposals`, `patchIniContent`, `isSafeConfigFilePath`, `isOnlineOrAntiCheatGame`. |
| `electron/scanner.js` | 849 | `scanFolderForGames`, `scanEmulatorRoms`, `resolveSingleFile`, `walkExeFilesAsync`, `batchGetExeMetadata` (PowerShell `VersionInfo`), `pickBestExeCandidate`, `hasSiblingDlls`, deteksi *Switch Recompiled*. |
| `electron/importers.js` | 773 | Importer manifest lokal: `importSteamGames`, `importEpicGames`, `importRiotGames`, `importRockstarGames`, `importUbisoftGames`, `importGogGames`. |
| `electron/covers.js` | 1383 | Pipeline enrichment & artwork: `fetchBestMetadataAndCovers`, `ensureGameTrailer`, `searchMetadataCandidates`, `fetchMetadataByCandidate`, `searchCovers`, `testIgdbConnection`, `fetchYouTubeOfficialTrailer`, `cacheCoverFromUrl`, `cacheCoverFromFile`, `getCoversDir`. |
| `electron/launcher.js` | 208 | `launchGame`, `getRunningIds`, `getActiveSessions`, `isProcessRunning` (`tasklist`), manajemen *child process handoff* dan pelacakan durasi bermain. |
| `electron/catalog.js` | 142 | `fetchFreeToGameCatalog`, `searchSteamStoreCatalog`, `fetchAndValidateCustomSource` (BYOS), `previewGameMetadata`. |
| `electron/downloader.js` | 412 | `startDirectDownload`, `pauseDownload`, `cancelDownload`, `removeDownloadRecord` dengan HTTP `Range` resume & stream progress events. |
| `electron/telemetry.js` | 57 | `getSystemTelemetry()` menghitung CPU delta `%`, RAM terpakai/total GB, dan status baterai via `powerMonitor`. |
| `electron/gamepadWatcher.js` | 105 | `startGamepadHomeWatcher`, `stopGamepadHomeWatcher`, penyelesaian path ASAR-unpacked untuk skrip PowerShell & auto-restart 3 detik. |
| `electron/gamepad-home-watcher.ps1` | 179 | P/Invoke native `xinput1_4.dll` (ordinal `#100` Guide button) & fallback `user32` memantau tombol Home dan mencetak `HOME_PRESSED` ke stdout. |
| `electron/hardwareProfile.js` | 233 | `getHardwareProfile`, `getDriveMediaForPath`, `queryWindowsHardwareViaPowerShell`, `pickPrimaryGpu` (filter GPU virtual & prioritas diskret + VRAM 64-bit registry). |
| `electron/aiClient.js` | 753 | `resolveAiConfig`, `buildCompanionSystemPrompt`, `listAiModels`, `testAiConnection`, `streamAiChat`, `runAgenticAiChat`, `abortAiRequest`, parser SSE untuk 4 protokol LLM, retry 503/429 & Gemini fallback. |
| `electron/aiStore.js` | 61 | `loadAiChat`, `saveAiChat` (maks 40 pesan per game tanpa base64), `clearAiChat`. |
| `electron/gameOptimizer.js` | 406 | `scanGameOptimizationContext`, `detectEngineAndAntiCheat`, `applySafeConfigPatch`, `listOptimizerBackups`, `rollbackOptimizerBackup`. |
| `electron/screenCapture.js` | 38 | `capturePrimaryScreenJpeg()` via `desktopCapturer` skala `1280×720` JPEG kualitas `75`. |
| `electron/gameTools.js` | 367 | `getGameInspectionRoots`, `isAllowedInspectionPath`, `formatToolActivityLabel`, `executeGameTool` (dispatcher 9 tool AI: file lokal, Persona, Wiki). |
| `electron/personaData.js` | 402 | `detectPersonaGameKey`, `loadPersonaDataset`, `decodeResistString`, `computePersonaFusions`, `lookupPersonaAndRecipes`, `lookupPersonaEnemy`. |
| `electron/webKnowledge.js` | 243 | `searchGameWiki`, `readWikiPage`, `isAllowedWikiUrl` (Fandom MediaWiki API, PCGamingWiki API, Wikipedia API). |

---

## 2. Inventaris Modul Frontend (`src/`)

| File / Direktori | Peran Utama |
| --- | --- |
| `src/main.jsx` | Bootstrap React 19; merender `<InGameAiOverlay />` jika query `?mode=overlay`, atau `<ErrorBoundary><App /></ErrorBoundary>` untuk launcher utama. |
| `src/App.jsx` (2394 baris) | State container utama library, tab koleksi, pemanggilan import/scan, modal orchestration, handler kontroler & keyboard global, serta sinkronisasi tema & ambient color. |
| `src/index.css` (311 baris) | Tailwind v4 `@theme` tokens, CSS `@property --amb-r..--amb2-b`, definisi 3 tema (`obsidian-ps5`, `cyber-deck`, `frosted-glass`), skala `[data-mode="big-picture"]`. |
| `src/hooks/usePowerSuspend.js` | Mengembalikan `{ isVisible, isFocused, isSuspended }` untuk membekukan render berat saat minimized/game aktif. |
| `src/hooks/useGamepad.js` | Polling `navigator.getGamepads()` berbasis rAF, deadzone stick, repeat timer D-Pad, pemetaan tombol (`confirm`, `back`, `options`, `info`, `tabPrev`, `tabNext`, `home`). |
| `src/utils/ambientColor.js` | Ekstraksi warna dominan & sekunder dari gambar cover lewat `<canvas>` untuk mengisi variabel CSS `--amb-*`. |
| `src/utils/collections.js` | Pengelompokan cerdas koleksi & filter (`Semua`, `Terakhir`, `Favorit`, sumber platform, tag). |
| `src/utils/format.js` | Format durasi playtime, label sumber, deteksi `isLikelyOnlineGame(game)` di sisi frontend agar konsisten dengan guard backend. |
| `src/utils/uiSound.js` | Synthesizer Web Audio API procedural (navigasi, pilih, kembali, buka overlay, klik halus) tanpa file audio eksternal. |
| `src/components/AiCompanionDrawer.jsx` | Panel chat streaming, tampilan status *tool call*, mode Anti-Spoiler bertingkat, tombol Vision Kamera, dan render kartu konfirmasi 1-klik `gc-action`. |
| `src/components/InGameAiOverlay.jsx` | UI jendela overlay transparan: pill `188×44` (`AI Companion` + tombol kamera cepat) dan kontainer `AiCompanionDrawer` tersemat (`embedded`). |
| `src/components/GameOptimizerModal.jsx` | Tampilan profil hardware PC, deteksi engine/anti-cheat, daftar file `.ini`/`.json`, serta histori backup dengan tombol 1-klik **Rollback**. |
| `src/components/GameDetailView.jsx` | Halaman detail game dengan hero parallax/trailer, tombol Play, Optimizer, Edit, dan toggle *AI Overlay* per game (otomatis disembunyikan pada game online). |
| `src/components/BigPictureView.jsx` | Antarmuka konsol 10-foot layar penuh dengan carousel kartu, fokus controller, dan tombol aksi cepat. |
| `src/components/TrailerBackdrop.jsx` | Pemutar latar video MP4/WebM, HLS (`hls.js`), maupun YouTube full-bleed `youtube-nocookie.com/embed` lengkap dengan mute toggle. |
| `src/components/WebGLAuroraCanvas.jsx` & `AtmosphericCanvas.jsx` | Latar belakang shader WebGL2 aurora dinamis mengikuti `--ambient-rgb` yang patuh pada `paused={isSuspended}`. |
| `src/components/SettingsModal.jsx` | 5 tab pengaturan: Umum & Launch, Launcher & Emulator, AI Companion (9 preset + Custom URL/Headers + Model Detector), API Keys (IGDB/RAWG/SGDB/Google), Backup & Data. |
| `src/components/EditGameModal.jsx` | Penyuntingan field game, pencarian kandidat metadata lintas sumber, dan unggah/search cover/hero/logo. |
| `src/components/DownloadsView.jsx` | Halaman katalog FreeToGame, pencarian Steam Store, manajemen Custom BYOS JSON feeds, serta kontrol antrean unduhan. |
| `src/components/PosterCard3D.jsx`, `CommandSearchModal.jsx`, `ControlCenterOverlay.jsx`, `AttractModeOverlay.jsx`, `ControllerHud.jsx`, `LaunchOverlay.jsx`, `ScanLoadingOverlay.jsx`, `TelemetryPill.jsx`, `GameCover.jsx`, `Icons.jsx`, `ErrorBoundary.jsx` | Komponen UI pelengkap: kartu poster miring 3D, pencarian `Ctrl+K`, pusat kendali *overlay*, *screensaver attract mode*, HUD petunjuk tombol controller, animasi peluncuran & pemindaian, dan telemetri CPU/RAM. |

---

## 3. Spesifikasi Algoritma Kritis

### 3.1 Pemilihan Kandidat Executable Terbaik (`pickBestExeCandidate` — `electron/scanner.js`)
Menghindari terpilihnya *executable stub* tanpa dependensi DLL (kasus error `steam_api64.dll` pada folder game berlapis).
1. Saring kandidat menggunakan `isBlacklistedExe(path, meta.productName, meta.fileDescription)` (membuang `uninstall`, `crashpad`, `vcredist`, `ue4prereq`, `hactool`, dll.).
2. Urutkan kandidat tersisa dengan 3 tingkat tie-breaker deterministik:
   - **Prioritas 1:** Executable Unreal Engine dengan sufiks `*-Win64-Shipping.exe` (`+1`).
   - **Prioritas 2:** Executable yang di direktori induknya terdapat minimal satu file `.dll` (`hasSiblingDlls(path.dirname(path))`).
   - **Prioritas 3:** Ukuran file `.exe` terbesar (`b.size - a.size`).

### 3.2 Kalkulator Fusion Persona Deterministik (`computePersonaFusions` — `electron/personaData.js`)
Menghitung kombinasi fusion legal pada `p3r` dan `p5r` tanpa halusinasi:
1. Cocokkan nama Persona milik pemain dengan `findMatchingPersonaName` (normalisasi apostrof/tanda baca; exact → prefix → substring).
2. Evaluasi seluruh pasangan unik `(nA, nB)` dari Persona yang dimiliki:
   - **Beda Arcana:** cari Arcana hasil pada matriks `chart.table[max(i,j)][min(i,j)]`; pilih Persona non-special berlevel **pertama ≥** $\lfloor(\text{Lv}_A + \text{Lv}_B)/2\rfloor + 1$.
   - **Arcana Sama (*Down-Fusion*):** pilih Persona berlevel **tertinggi <** $\lfloor(\text{Lv}_A + \text{Lv}_B)/2\rfloor$ yang bukan bahan.
3. Evaluasi seluruh *Special Recipe* multi-way apabila seluruh bahan terdapat di `seenOwned`.
4. Saring hasil agar `result.lvl <= playerLevel`.
5. Beri skor kualitas tiap kandidat:
   $$\text{score} = (\text{lvl} \times 3) + (\text{immunities} \times 4) + \text{resist} - (\text{weak} \times 3) + (12\text{ jika Special}) + (15\text{ jika cocok elemen target})$$
6. Kembalikan `topFusions` terurut menurun berdasarkan skor dan level.

### 3.3 Patch INI Section-Aware (`patchIniContent` — `electron/utils.js`)
1. Pertahankan format baris akhir asli file (`\r\n` atau `\n`).
2. Iterasi setiap perubahan `{ section, key, value }`:
   - Lacak header `[Section]` aktif (case-insensitive) sambil mengabaikan baris komentar `;` / `#`.
   - Jika `key` ditemukan di dalam `section` yang cocok, perbarui nilai di tempat dan catat `{ section, key, before, after }` ke `diffs`.
   - Jika `section` ada namun `key` belum ada, sisipkan tepat sebelum section berikutnya (`sectionEndIdx`).
   - Jika `section` belum ada sama sekali, tambahkan blok `[section]\nkey=value` di akhir file.

### 3.4 Deteksi Game Online & Anti-Cheat (`isOnlineOrAntiCheatGame` + `detectEngineAndAntiCheat`)
Sebuah game diklasifikasikan **Online / Anti-Cheat** apabila memenuhi salah satu sinyal berikut:
1. Folder instalasi memiliki direktori/file `easyanticheat`, `battleye`, `vanguard`, atau `start_protected_game.exe`.
2. `game.source === 'riot'`.
3. Judul cocok dengan regex `KNOWN_ONLINE_TITLE_RE` (mis. Valorant, League of Legends, CS2, Apex Legends, Fortnite, Dota 2, Genshin Impact, Honkai, Wuthering Waves, Warzone, dll.).
4. `metadata.genres` cocok dengan `ONLINE_GENRE_RE` (`mmo`, `massively multiplayer`, `moba`, `battle royale`, `mmorpg`).
5. `game.tags` mengandung `online`, `mmo`, `multiplayer`, `pvp`, atau `competitive`.

### 3.5 Agentic AI Tool Execution Loop (`runAgenticAiChat` — `electron/aiClient.js`)
```
for round = 0 .. 3 (MAX_ROUNDS = 4):
  1. Panggil streamAiChat(...) -> kirim imageBase64 hanya pada round === 0
  2. Jika aborted -> hentikan loop
  3. Ekstrak blok ```gc-tool via extractAiToolCalls()
  4. Jika tidak ada toolCalls -> hentikan loop & kembalikan jawaban + gc-action proposals
  5. Ambil maks 3 toolCalls; filter hanya KNOWLEDGE_TOOLS atau yang punya allowedRoots
  6. Eksekusi berurutan via executeGameTool(), kirim event status running/done/error ke UI
  7. Sisipkan rawText & hasil observasi ke workingMessages, kirim 'reset_stream', ulangi putaran
```
