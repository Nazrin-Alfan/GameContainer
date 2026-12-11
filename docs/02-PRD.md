# 02 — Product Requirement Document (PRD)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-02` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Produk** | GameContainer |
| **Tanggal Pembaruan** | `2026-12-08` |

---

## 1. Visi Produk

Menjadikan **GameContainer** sebagai pusat kendali permainan PC paling mulus di Windows: cukup satu tempat untuk **menemukan, mengatur, mengoptimalkan, meluncurkan, dan mendapatkan bantuan AI akurat** baik dari kursi meja kerja dengan mouse/keyboard maupun dari sofa dengan *controller*.

---

## 2. Persona Pengguna Target

### Persona A — Reza, *The Multi-Launcher PC Gamer*
- **Profil:** Memiliki 30+ game tersebar di Steam, Epic Games, Riot (Valorant), GOG, dan instalasi *standalone* di beberapa drive (`C:`, `D:`, `I:`).
- **Kebutuhan:** Ingin seluruh game tampil dalam satu rak poster 3D dengan trailer otomatis, metadata rapi, pelacakan *playtime*, serta *Hardware Profiler* yang memastikan game lancar di RTX 3060 miliknya tanpa menyedot FPS saat game berjalan.

### Persona B — Dimas, *The Couch & Controller Enthusiast*
- **Profil:** Menghubungkan PC ke TV/monitor 180Hz dan memakai controller Xbox / DualSense.
- **Kebutuhan:** Menekan tombol **Home / Guide** di controller untuk langsung membuka mode konsol **Big Picture**, menavigasi menu dengan D-Pad/Analog lengkap dengan suara UI dan getaran (*haptics*), lalu masuk ke **Control Center** (`Back/Select`) tanpa menyentuh mouse.

### Persona C — Arya, *The JRPG & Emulator Player*
- **Profil:** Bermain *Persona 3 Reload*, *Metaphor: ReFantazio*, dan ROM konsol melalui emulator/Switch Recompiled port.
- **Kebutuhan:** Membutuhkan **In-Game AI Overlay** yang siap menjawab pertanyaan kompleks (misalnya kombinasi *fusion* terbaik dari Persona yang sedang dimiliki di layar tanpa *spoiler* cerita), sekaligus tidak ingin repot mencari file `.ini` secara manual.

---

## 3. Matriks Fitur Produk (5 Pilar Utama)

### Pilar 1: Unified Library & Smart Discovery
| Fitur | Deskripsi Produk | Modul Utama |
| --- | --- | --- |
| **Multi-Launcher Auto-Import** | Sekali klik mengimpor game dari Steam (`libraryfolders.vdf` & `appmanifest_*.acf`), Epic Games (`.item`), Riot Client (`RiotClientInstalls.json` & `.yaml`), Rockstar, Ubisoft Connect, dan GOG Galaxy. | `importers.js` |
| **Smart Folder & Recomp Scanner** | Memindai folder rekursif (kedalaman maks 5 level), memfilter *redistributable/crash reporter*, memprioritaskan `*-Win64-Shipping.exe` dan `.exe` yang memiliki *sibling `.dll`*, serta mendeteksi port *Switch Recompiled*. | `scanner.js` |
| **Custom Emulator Profiles** | Profil emulator dengan template argumen `"{rom}"`, pemindaian ekstensi ROM (`.iso`, `.chd`, `.nsp`, `.xci`, `.rvz`, dll.), serta filter file *update/DLC*. | `scanner.js`, `SettingsModal.jsx` |
| **Auto-Prune & Deduplikasi** | Menyingkirkan game yang sudah dihapus dari disk (dengan perlindungan agar game di drive eksternal yang sedang terlepas tidak ikut terhapus), dan mencegah duplikasi berdasarkan `externalId`, `romPath`, `path+args`, dan `launchUri`. | `utils.js`, `main.js` |
| **Koleksi & Filter Cepat** | Tab cepat (`Semua`, `Terakhir`, `Favorit`, `Steam`, `Epic`, `Lokal`, `Emulator`) dan *Command Search* (`Ctrl+K`). | `collections.js`, `CommandSearchModal.jsx` |

### Pilar 2: Multi-Source Metadata, Artwork & Trailer Engine
| Fitur | Deskripsi Produk | Modul Utama |
| --- | --- | --- |
| **Waterfall Metadata Engine** | Pengambilan metadata & artwork otomatis berlapis: **IGDB API v4** (via Twitch OAuth2), **Steam Store API**, **RAWG API**, dan **Wikipedia REST API**, plus **SteamGridDB** & **Google Custom Search**. | `covers.js`, `utils.js` |
| **Keyless Verified YouTube Fallback** | Jika trailer MP4/HLS dari Steam/IGDB/RAWG kosong, sistem mencari video YouTube resmi dan memverifikasi ketersediaan *embed* melalui `youtube.com/oembed`. | `covers.js`, `TrailerBackdrop.jsx` |
| **Manual Metadata & Cover Picker** | Modal edit game dengan pencarian kandidat lintas sumber dan unggah gambar lokal yang langsung di-cache ke `%APPDATA%\game-container\covers\`. | `EditGameModal.jsx` |

### Pilar 3: Spatial UI, 10-Foot Console Mode & Power Suspend
| Fitur | Deskripsi Produk | Modul Utama |
| --- | --- | --- |
| **3 Tema Spasial & Ambient Glow** | Pilihan tema `obsidian-ps5`, `cyber-deck`, dan `frosted-glass` dengan WebGL2 Aurora Canvas + ekstraksi warna dominan cover untuk interpolasi ambient GPU (`--amb-r/g/b`). | `WebGLAuroraCanvas.jsx`, `ambientColor.js`, `index.css` |
| **Living Hero Stage & Poster 3D** | Kartu poster 3D responsif kemiringan kursor dan Hero Stage dengan latar video trailer `.m3u8`/MP4 (`hls.js`) atau YouTube 16:9 penuh. | `PosterCard3D.jsx`, `TrailerBackdrop.jsx` |
| **Big Picture 10-Foot Mode** | Tata letak *carousel* skala 114% (`[data-mode="big-picture"]`), *Controller HUD* petunjuk tombol, dan *Attract Mode* layar penuh setelah jeda idle yang dapat diatur. | `BigPictureView.jsx`, `AttractModeOverlay.jsx` |
| **Controller Home Wake & Haptics** | Proses latar `gamepad-home-watcher.ps1` mendeteksi tombol Home (termasuk XInput ordinal `#100`) untuk membangunkan window dari tray ke Big Picture; efek audio Web Audio & getaran gamepad. | `gamepadWatcher.js`, `useGamepad.js`, `uiSound.js` |
| **Zero-FPS-Tax Power Suspend** | Otomatis menghentikan loop WebGL, trailer, dan polling UI ketika window diminimalkan atau ada game yang sedang berjalan. | `usePowerSuspend.js` |

### Pilar 4: Download Manager & BYOS Catalog
| Fitur | Deskripsi Produk | Modul Utama |
| --- | --- | --- |
| **Built-in Safe Catalogs** | Jelajahi katalog gratis dari **FreeToGame** dan cari game resmi **Steam Store** beserta pratinjau metadata. | `catalog.js`, `DownloadsView.jsx` |
| **Bring Your Own Source (BYOS)** | Pengguna dapat menempel URL *feed JSON* komunitas/pribadi yang divalidasi skemanya untuk menampilkan daftar unduhan. | `catalog.js`, `utils.js` |
| **Queue & Auto-Scan to Library** | Unduhan mendukung *Pause, Resume, Cancel*, pelacakan progres real-time, serta opsi otomatis memindai folder unduhan ke Library setelah selesai. | `downloader.js`, `main.js` |

### Pilar 5: AI Companion, In-Game Overlay & Smart PC Optimizer
| Fitur | Deskripsi Produk | Modul Utama |
| --- | --- | --- |
| **Multi-Provider BYOK AI** | 9 preset instan (**Google Gemini, OpenAI, OpenRouter, Groq, DeepSeek, Anthropic Claude, Ollama Lokal, LM Studio Lokal, Custom URL/Proxy**), tombol *Deteksi Model*, dan *Custom HTTP Headers* JSON. | `aiClient.js`, `SettingsModal.jsx` |
| **Agentic Read-Only Local Tools** | AI dapat memanggil `list_dir`, `find_files`, `read_file`, `search_in_files` secara aman di dalam folder game/config untuk mendiagnosis error atau file `.ini`. | `gameTools.js` |
| **Exact Game Knowledge & Live Wiki** | Kalkulator fusion deterministik *Persona 3 Reload* & *Persona 5 Royal* (`persona_best_fusions`, `persona_lookup`, `persona_enemy_lookup`) dari dataset Aqiu384 + pencarian & pembacaan Wiki langsung (`search_game_wiki`, `read_wiki_page` untuk Fandom/PCGamingWiki/Wikipedia). | `personaData.js`, `webKnowledge.js` |
| **Vision Screen Capture & Anti-Spoiler** | Tombol kamera atau hotkey global `Ctrl+Shift+A` menangkap layar game (JPEG 720p) untuk dianalisis AI, dengan mode **Anti-Spoiler Bertingkat (Hint 1 → Hint 2 → Full)** yang bisa diubah per sesi. | `screenCapture.js`, `AiCompanionDrawer.jsx` |
| **1-Click Action Cards (`gc-action`)** | AI mengusulkan aksi terstruktur yang dieksekusi hanya setelah dikonfirmasi pengguna: ubah `launchArgs`, perbaiki `processName`, perbaiki `path`/`installDir`, `patch_config`, atau rekomendasi game. | `main.js`, `AiCompanionDrawer.jsx` |
| **Always-On-Top In-Game Overlay** | Muncul otomatis sebagai *floating pill* (`188×44`) di sudut kanan atas pada game **offline** tanpa mencuri fokus; diperluas menjadi chat panel dengan klik atau `Ctrl+Shift+A`. **Otomatis nonaktif & tersembunyi** pada game online/anti-cheat (`isOnlineOrAntiCheatGame`), dan memiliki sakelar per-game serta global. | `InGameAiOverlay.jsx`, `GameDetailView.jsx`, `main.js` |
| **Smart PC Optimizer & Rollback** | Memprofilkan PC Windows (CPU, GPU + VRAM 64-bit registry, RAM, Display Hz, tipe NVMe/SSD/HDD), mendeteksi engine game (UE4/5, Unity, Creation, Recomp, Emulator), meninjau file `.ini`/`.json`, menampilkan *Diff Preview*, membuat cadangan `.bak`, dan mendukung **1-Click Rollback**. | `hardwareProfile.js`, `gameOptimizer.js`, `GameOptimizerModal.jsx` |

---

## 4. User Stories & Acceptance Criteria

### US-01: Pemindaian Folder Game dengan Banyak Sub-Executable
- **Sebagai** pemain dengan folder game hasil ekstrak manual,
- **Saya ingin** launcher memilih `.exe` utama yang benar secara otomatis,
- **Sehingga** saya tidak terkena error `steam_api64.dll` saat menekan Play.
- **Acceptance Criteria (Given-When-Then):**
  - *Given* sebuah folder game berisi dua file `.exe`: `P3R\Binaries\Win64\P3R.exe` (tanpa DLL) dan `P3R\P3R\Binaries\Win64\P3R.exe` (bersama file `.dll`),
  - *When* pengguna menjalankan `Scan Folder`,
  - *Then* `pickBestExeCandidate` harus memilih `.exe` yang memiliki *sibling `.dll`* atau sufiks `-Win64-Shipping.exe`, dan mengabaikan file *blacklist* (`crashpad`, `vc_redist`, dll.).

### US-02: Peluncuran Game & Aktivasi In-Game AI Overlay dengan Online Guard
- **Sebagai** pemain game single-player maupun game kompetitif online,
- **Saya ingin** *floating pill* AI Companion muncul otomatis di game offline namun sama sekali tidak aktif di game online/anti-cheat,
- **Sehingga** saya terbantu di RPG tanpa khawatir melanggar anti-cheat di Valorant atau game kompetitif lain.
- **Acceptance Criteria:**
  - *Given* pengaturan global `inGameAiOverlay = true`,
  - *When* pengguna menjalankan *Persona 3 Reload* (`disableAiOverlay = false`, bukan game online/anti-cheat),
  - *Then* `overlayWindow` muncul di kanan atas sebagai pill `188×44` yang tidak mengambil fokus keyboard/mouse game, dan saat menekan `Ctrl+Shift+A` layar ditangkap lalu overlay mengembang menampilkan panel AI.
  - *When* pengguna membuka atau meluncurkan *Valorant* (`source: 'riot'` / terdeteksi anti-cheat atau judul online),
  - *Then* opsi toggle AI Overlay di `GameDetailView` disembunyikan dan `overlayWindow` tidak dibuat serta tidak merespons hotkey `Ctrl+Shift+A`.

### US-03: Kalkulasi Fusion Akurat oleh AI Companion
- **Sebagai** pemain *Persona 3 Reload*,
- **Saya ingin** AI menghitung kombinasi *fusion* terbaik dari Persona yang benar-benar saya miliki pada level karakter saat ini,
- **Sehingga** jawaban AI singkat, akurat, dan bebas tebakan palsu.
- **Acceptance Criteria:**
  - *Given* pengguna bertanya rekomendasi fusion terbaik dengan menyebutkan daftar Persona yang dimiliki dan levelnya (atau melampirkan tangkapan layar status Persona),
  - *When* AI memproses permintaan,
  - *Then* `aiClient.js` mendeteksi blok `gc-tool` (`persona_best_fusions`), mengunduh/membaca dataset Aqiu384 dari cache lokal, menghitung resep 2-way & special fusion yang sah di bawah `playerLevel`, lalu menyajikan jawaban ringkas (maks 6–10 poin) berdasarkan keluaran tool nyata.

### US-04: Optimasi File Konfigurasi Aman dengan Rollback
- **Sebagai** pemain yang mengalami *stutter* atau resolusi salah,
- **Saya ingin** melihat *diff* perubahan sebelum diterapkan dan dapat membatalkannya dalam satu klik jika bermasalah,
- **Sehingga** file konfigurasi game saya tidak rusak permanen.
- **Acceptance Criteria:**
  - *Given* AI mengusulkan aksi `patch_config` pada `GameUserSettings.ini`,
  - *When* pengguna menekan tombol konfirmasi *Terapkan*,
  - *Then* sistem memvalidasi jalur file terhadap `allowedRoots` & anti-cheat, menyimpan salinan asli ke `userData/optimizer-backups/*.bak`, menulis patch secara atomik, dan menampilkan entri tersebut di riwayat Backup untuk 1-klik **Rollback**.

---

## 5. Prioritas & Roadmap Rilis

| Fase | Versi | Status | Cakupan Utama |
| --- | --- | --- | --- |
| **Fase 1 (Core Launcher)** | `v1.0.0 – v1.5.0` | **Selesai** | Library JSON, Multi-Launcher Importer (6 platform), Folder/Emulator/Recomp Scanner, Metadata Waterfall (Steam/RAWG/Wikipedia/SGDB), Big Picture Mode, Download Manager + BYOS, Controller Home Wake. |
| **Fase 2 (Media & AI)** | `v2.0.0` | **Aktif (Development)** | Integrasi penuh IGDB v4 + Twitch OAuth2, Keyless Verified YouTube Embed, Multi-Provider AI Companion (9 preset + custom), Hardware Profiler (Registry VRAM 64-bit), Smart Optimizer + `.bak` Rollback, Agentic Local Tools + Aqiu384 Persona Engine + Live Wiki, Always-On-Top In-Game Overlay dengan Online Guard, Packaging NSIS Windows. |
| **Fase 3 (Next Backlog)** | `v2.1.0+` | **Direncanakan** | Dukungan kalkulator/dataset game tambahan di luar P3R/P5R, profil kontroler per-game, ekspor log diagnostik satu klik, dan penyempurnaan *overlay* berbasis umpan balik uji lapangan. |
