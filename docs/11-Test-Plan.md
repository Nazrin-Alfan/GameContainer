# 11 — Test Plan

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-11` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Test Runner** | Node.js Built-in Test Runner (`node --test test/*.test.mjs`) + AST Parser (`esbuild` + `rollup/parseAst`) |

---

## 1. Strategi & Piramida Pengujian

```mermaid
flowchart TD
    E2E["4. Manual E2E & Hardware/Gamepad QA (Overlay, Big Picture, Controller Wake, Packaged Smoke)"]
    LIVE["3. Live Integration Verification (Hardware CIM, IGDB OAuth2, YouTube Embed, AI Streaming)"]
    STAT["2. Static AST & Contract Tests (static-integrity.test.mjs: no-undef + 100% IPC sync)"]
    UNIT["1. Automated Unit Tests (core.test.mjs: 34 deterministic unit tests)"]

    UNIT --> STAT --> LIVE --> E2E
```

---

## 2. Pengujian Otomatis (`npm test`)

Perintah: `npm test` (menjalankan `node --test test/*.test.mjs`), total **121 test cases** (`core.test.mjs`, `decomp.test.mjs`, `mobile-bridge.test.mjs`, dan `static-integrity.test.mjs`).

### 2.1 Unit Tests (`test/core.test.mjs` — 34 Tests)
Menguji seluruh logika bisnis murni di `electron/utils.js` dan `electron/personaData.js` tanpa efek samping jaringan/disk:

| Kelompok Pengujian | Cakupan Verifikasi |
| --- | --- |
| **Normalisasi & Deduplikasi** | `normalizeGameName`, `cleanGameFolderName`, `inferGameNameFromPath`, `migrateGameEntry` (penghapusan legacy `default-cover.jpg`), `deduplicateAndMerge` (case-insensitive path & `source+externalId`), `pruneMissingGames` (perlindungan drive terlepas). |
| **Keamanan & URI** | `parseLaunchArgs` (flag berpetik & biasa), `isAllowedLaunchUri` (tolak `file://`, `javascript:`, `cmd://`), `isAllowedDownloadUri`, `resolveSafeCoverPath` (blokir `../`, `%2F`, backslash), `sanitizeDownloadFilename`. |
| **Parser Importer & BYOS** | `parseUrlShortcut`, `parseVdfLibraryFolders`, `parseSteamAcfManifest` (filter Steamworks Redistributables), `parseEpicManifest`, `parseRiotProductSettingsYaml`, `cleanRomTitle`, `isRomUpdateOrDlc`, `parseCustomCatalogFeed`. |
| **Metadata, RAWG, IGDB & YouTube** | `isGoodTitleMatch`, `stripEditionSuffixes`, `pickBestRawgTrailer`, `extractRawgScreenshots`, `extractYouTubeVideoId`, `pickBestYouTubeTrailerFromHtml`, `buildIgdbImageUrl`, `pickBestIgdbTrailer`, `parseIgdbGamePayload`. |
| **AI Companion & Smart Optimizer** | `AI_PROVIDER_PRESETS` (9 preset), `extractAiActionProposals`, `extractAiToolCalls`, `isOnlineOrAntiCheatGame`, `patchIniContent` (section-aware insert/update), `isSafeConfigFilePath` (blokir `Windows\System32`). |
| **Persona Data Engine** | `decodeResistString`, `computePersonaFusions` (2-way & special), `lookupPersonaAndRecipes` (termasuk *same-arcana down-fusion*), `lookupPersonaEnemy` (weakness/immunity boss). |

### 2.2 Static Integrity & IPC Contract Tests (`test/static-integrity.test.mjs` — 3 Tests)
| Test Case | Mekanisme Pengujian |
| --- | --- |
| **Renderer `no-undef`** | Mengompilasi setiap file `src/**/*.{js,jsx}` menggunakan `esbuild` JSX automatic, mem-parsing AST via `rollup/parseAst`, dan memverifikasi **0 referensi identifier tak terdefinisi** terhadap daftar global browser standar. |
| **Main Process `no-undef`** | Mem-parsing AST seluruh `electron/*.js` dan memastikan **0 variabel tak terdefinisi** terhadap global Node.js. |
| **Sinkronisasi Kontrak IPC 3-Lapis** | Memastikan setiap `ipcRenderer.invoke(ch)` di `preload.js` memiliki pasangan `ipcMain.handle(ch)` di `main.js`, setiap `subscribe(ev)` dipanggil `.send(ev)` di `electron/*.js`, dan seluruh pemanggilan `window.api.<fn>` di `src/` benar-benar diekspos di `preload.js`. |

### 2.3 Decomp & Recomp Hub, ROM Verifier, Mod Manager & Runtimes (`test/decomp.test.mjs` — 33 Tests)
Menguji seluruh subsistem Decomp/Recomp secara deterministik menggunakan direktori temporer, arsip `7za` riil, buffer header ROM biner, dan mock `fetch`:
- **`forgeClient` & `decompCatalog`:** Parsing GitHub/GitLab/Codeberg, penolakan IP privat/HTTP, scoring aset Windows, parsing HTML PortsDR & JS literal PSXRecomp tanpa `eval`, deduplikasi, dan *hybrid cache fallback*.
- **`decompPlanner`, `decompSetup` & Importer:** Rencana heuristik + sanitasi traversal AI, verifikasi SHA-256, ekstraksi aman, salin ROM + `.cue`/`.bin` companions, manifest `unrendered-port.json`, *rollback* 2 versi, serta `importDecompBuddyGames`.
- **`romVerifier` & `romIndex`:** Identifikasi header N64 (`.z64`/`.v64`), GBA checksum, GameCube ISO, streaming hash SHA1/CRC32, pemindaian inkremental, dan pencocokan katalog.
- **`modManager`, `winRuntimes` & `portSaves`:** Toggle/reorder mod, deteksi konflik arsip, guard dependensi siklik Thunderstore, filter konten dewasa GameBanana, deteksi VC++/DirectX/.NET 8 dengan pengecualian DLL lokal, dan backup/restore save `.zip`.

### 2.4 Pemeriksaan Sintaks & Build Frontend
- `node --check electron/<file>.js` untuk verifikasi sintaks CommonJS seluruh 20 file `.js` backend.
- `npm run build` (`vite build`) memastikan transformasi bundler Vite atas seluruh modul React/Tailwind berjalan bebas error.

---

## 3. Matriks Pengujian Manual E2E & Regresi

| ID Skenario | Area Fitur | Skenario Pengujian & Hasil yang Diharapkan | Prioritas |
| --- | --- | --- | --- |
| **QA-01** | **Folder Scan Anti-Stub** | Scan folder game ber-DLL bertingkat (seperti *Persona 3 Reload*). Pastikan `.exe` di folder bersama `.dll` yang dipilih, bukan stub kosong, dan game berjalan tanpa error `steam_api64.dll`. | **P0** |
| **QA-02** | **Metadata & YouTube Embed** | Uji fetch metadata IGDB (via `settings:testIgdb`), Steam, & YouTube official trailer di `TrailerBackdrop`. Video YouTube 16:9 harus memutar mulus tanpa Error 153 di build Vite/Electron. | **P1** |
| **QA-03** | **Hardware Profile Windows** | Klik *Refresh Profil PC* di Settings. Pastikan GPU fisik (mis. RTX 3060 12 GB VRAM) terdeteksi, adapter virtual seperti MuMuPlayer diabaikan, dan nilai tersimpan di `hardware-profile.json`. | **P0** |
| **QA-04** | **AI Multi-Provider & Tools** | Tes koneksi ke Gemini / OpenAI / Ollama; tanyakan kombinasi *fusion* Persona dengan menyebutkan daftar Persona & level. Pastikan tool `persona_best_fusions` berjalan, jawaban ringkas ≤ 10 baris, dan akurat. | **P0** |
| **QA-05** | **AI Companion Inspeksi File** | Minta AI memeriksa folder game lokal ketika ada masalah executable/config. Pastikan `list_dir` & `read_file` hanya mengakses `allowedRoots` dan usulan `update_game_path` dapat diterapkan dalam 1 klik. | **P1** |
| **QA-06** | **Smart Optimizer & Rollback** | Terapkan `patch_config` pada `.ini` uji; verifikasi file `.bak` terbuat di `userData/optimizer-backups/` dan klik **Rollback** mengembalikan isi file persis seperti semula. | **P0** |
| **QA-07** | **In-Game Overlay (Offline)** | Jalankan game offline dengan `inGameAiOverlay = true`. Pastikan pill `188×44` muncul tanpa merebut fokus game; tekan `Ctrl+Shift+A` untuk menangkap layar dan membuka panel chat; tutup game dan pastikan overlay hancur. | **P0** |
| **QA-08** | **Online / Anti-Cheat Guard** | Buka detail *Valorant* / game ber-EAC/BattlEye lalu jalankan. Pastikan toggle AI Overlay tersembunyi di Detail View, `overlayWindow` tidak muncul, dan `Ctrl+Shift+A` diabaikan. | **P0** |
| **QA-09** | **Power Suspend 0% Tax** | Saat game aktif atau window di-minimize, pantau Task Manager / GPU usage Electron Renderer harus turun mendekati 0% karena WebGL2 & video dijeda. | **P1** |
| **QA-10** | **Controller Home Wake & Big Picture** | Minimize launcher ke tray, tekan tombol Home controller Xbox/PlayStation. Window harus bangkit ke mode Big Picture dan dapat dinavigasi penuh via D-Pad/A/B/X/Y. | **P1** |

---

## 4. Klasifikasi Defect & Kriteria Keluar (*Exit Criteria*)

- **P0 (Blocker):** Crash aplikasi, hilangnya data `game-list.json`, overlay aktif pada game anti-cheat, korupsi config tanpa backup, atau gagalnya `npm test`. **Syarat rilis: 0 P0 terbuka.**
- **P1 (Critical):** Gagal deteksi GPU/executable utama, trailer YouTube Error 153, tool AI gagal parsial, atau Home Wake gagal pada build terpaket. **Syarat rilis: 0 P1 terbuka.**
- **P2 (Major) & P3 (Minor):** Glitches visual minor, tata letak responsif, atau pesan teks belum terlokalisasi.
- **Exit Criteria Sebelum Rilis (`npm run dist`):**
  1. `npm test` lulus **100% (121/121 pass)** tanpa skip.
  2. `npm run build` (`vite build`) selesai tanpa error.
  3. Uji *smoke test* terhadap `release/win-unpacked/GameContainer.exe` memastikan `HasExited=False`, `MainWindowHandle != 0`, `stderr` kosong, dan fungsi `gamepad-home-watcher.ps1` berjalan dari `app.asar.unpacked`.
