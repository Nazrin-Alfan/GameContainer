# 03 — Software Requirement Specification (SRS)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-03` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Standar Acuan** | IEEE 830 / ISO/IEC/IEEE 29148 |
| **Platform** | Windows 10 / 11 (x64) |

---

## 1. Tujuan & Ruang Lingkup Spesifikasi

Dokumen ini mendefinisikan kebutuhan fungsional (`FR`), non-fungsional (`NFR`), dan antarmuka eksternal perangkat lunak **GameContainer v2.0.0** sebagai dasar perancangan arsitektur (`04-SAD.md`), desain terperinci (`05-HLD.md` & `06-LLD.md`), dan validasi pengujian (`11-Test-Plan.md`).

---

## 2. Kebutuhan Fungsional (*Functional Requirements*)

### 2.1 Manajemen Library & Penyimpanan (`FR-LIB`)
| ID | Spesifikasi Kebutuhan | Modul Implementasi |
| --- | --- | --- |
| **FR-LIB-01** | Sistem wajib memuat daftar game dari `%APPDATA%\game-container\game-list.json` dan menormalkan setiap entri melalui `migrateGameEntry`. | `electron/store.js`, `electron/utils.js` |
| **FR-LIB-02** | Sistem wajib menulis perubahan JSON secara atomik (`.tmp` + `renameSync`) untuk mencegah korupsi file. | `electron/store.js` |
| **FR-LIB-03** | Sistem wajib mencegah duplikasi entri saat import/scan dengan kunci deduplikasi prioritas (`source+externalId`, `romPath`, `path+launchArgs`, `path`, `launchUri`). | `electron/utils.js` |
| **FR-LIB-04** | Sistem wajib memangkas entri game lokal yang executable-nya sudah hilang dari disk (`pruneMissingGames`), kecuali jika root drive/mount tidak sedang terhubung. | `electron/utils.js`, `electron/main.js` |
| **FR-LIB-05** | Sistem wajib mendukung Ekspor & Impor *merge* seluruh library dalam format file `.json`. | `electron/main.js` |
| **FR-LIB-06** | Pengguna wajib dapat menyunting metadata, cover, hero, logo, *launch arguments*, `processName`, `path`, tag, status favorit, serta status `disableAiOverlay` per game. | `src/components/EditGameModal.jsx`, `GameDetailView.jsx` |

### 2.2 Pemindai & Importer Multi-Platform (`FR-IMP`)
| ID | Spesifikasi Kebutuhan | Modul Implementasi |
| --- | --- | --- |
| **FR-IMP-01** | Sistem wajib memindai folder secara asinkron (maks kedalaman 5 direktori, batas ukuran minimal 5 MB kecuali *wrapper/recomp*), membaca `VersionInfo` PE Windows, dan mengabaikan executable ter-blacklist. | `electron/scanner.js` |
| **FR-IMP-02** | Sistem wajib memilih kandidat `.exe` terbaik dengan urutan prioritas: `*-Win64-Shipping.exe` → `.exe` yang memiliki *sibling `.dll`* → ukuran file terbesar. | `electron/scanner.js` |
| **FR-IMP-03** | Sistem wajib mengenali proyek *Switch Recompiled PC Port* (mis. lewat struktur folder/eksekusi wrapper) dan memberi penandaan `source: 'recomp'`. | `electron/scanner.js` |
| **FR-IMP-04** | Sistem wajib mendukung import manifest resmi **Steam** (VDF/ACF), **Epic Games** (`.item` JSON), **Riot Client** (`RiotClientInstalls.json` & `.yaml`), **Rockstar**, **Ubisoft Connect**, dan **GOG Galaxy**. | `electron/importers.js` |
| **FR-IMP-05** | Sistem wajib mendukung pemindaian ROM emulator berdasarkan profil (`executablePath`, `romsFolder`, `argsTemplate`, `extensions`) dan menyaring ROM Update/DLC. | `electron/scanner.js`, `electron/utils.js` |

### 2.3 Metadata, Cover & Video Trailer (`FR-META`)
| ID | Spesifikasi Kebutuhan | Modul Implementasi |
| --- | --- | --- |
| **FR-META-01** | Sistem wajib mengambil metadata dan artwork secara bertingkat dari IGDB v4 (bila kredensial terisi), Steam Store API, RAWG API, Wikipedia API, dan SteamGridDB. | `electron/covers.js` |
| **FR-META-02** | Sistem wajib men-*cache* gambar cover, hero, dan logo secara lokal di `userData/covers/` dan menyajikannya melalui protokol aman `gamecover://media/<filename>`. | `electron/covers.js`, `electron/main.js` |
| **FR-META-03** | Jika trailer video langsung (MP4/WebM/HLS) tidak tersedia, sistem wajib melakukan fallback pencarian YouTube resmi dengan verifikasi ketersediaan embed (`youtube.com/oembed`). | `electron/covers.js` |
| **FR-META-04** | Sistem wajib menyuntikkan header `Referer: https://www.youtube-nocookie.com/` pada permintaan embed YouTube di Electron agar pemutaran video pada asal `file://` tidak gagal (Error 153). | `electron/main.js`, `src/components/TrailerBackdrop.jsx` |

### 2.4 Peluncuran Game & Pelacakan Sesi (`FR-LAUNCH`)
| ID | Spesifikasi Kebutuhan | Modul Implementasi |
| --- | --- | --- |
| **FR-LAUNCH-01** | Sistem wajib meluncurkan game tipe `exe` dengan `spawn` (`cwd` pada `installDir` + `parseLaunchArgs`) serta tipe `uri` melalui `shell.openExternal` setelah validasi protokol allowlist (`ALLOWED_URI_PROTOCOLS`). | `electron/launcher.js`, `electron/utils.js` |
| **FR-LAUNCH-02** | Jika executable awal adalah *launcher wrapper* dan `processName` berbeda, sistem wajib beralih memantau `processName` via `tasklist` setiap 5 detik (*child handoff*, *grace period* 90 detik). | `electron/launcher.js` |
| **FR-LAUNCH-03** | Sistem wajib menghitung `playtimeMinutes` (jika durasi ≥ 5 detik) serta `lastPlayedAt`, lalu memulihkan jendela utama sesuai `launchBehavior` (`minimize-restore`, `minimize-only`, `stay-open`). | `electron/launcher.js`, `electron/main.js` |

### 2.5 Antarmuka Spasial, Big Picture & Gamepad (`FR-UI`)
| ID | Spesifikasi Kebutuhan | Modul Implementasi |
| --- | --- | --- |
| **FR-UI-01** | Sistem wajib menyediakan tampilan Desktop Library, Living Hero Stage, Game Detail View, Big Picture Console Mode, Control Center, Command Search (`Ctrl+K`), dan Attract Mode. | `src/App.jsx`, `src/components/*` |
| **FR-UI-02** | Sistem wajib mendukung 3 tema visual (`obsidian-ps5`, `cyber-deck`, `frosted-glass`) dengan ekstraksi warna dominan cover untuk interpolasi CSS `@property`. | `src/index.css`, `src/utils/ambientColor.js` |
| **FR-UI-03** | Sistem wajib membekukan animasi WebGL2, trailer video, dan polling UI ketika window tidak terlihat atau ketika ada game sedang berjalan (`usePowerSuspend`). | `src/hooks/usePowerSuspend.js` |
| **FR-UI-04** | Sistem wajib memetakan input Gamepad API browser (D-Pad, Left Stick, A/B/X/Y, LB/RB, Select/Start) secara penuh di Big Picture dan Control Center, lengkap dengan Web Audio soundscape dan haptics getar. | `src/hooks/useGamepad.js`, `src/utils/uiSound.js` |
| **FR-UI-05** | Sistem wajib menjalankan `gamepad-home-watcher.ps1` di latar belakang (bila `controllerHomeWake` aktif) untuk membangunkan jendela utama saat tombol Home/Guide controller ditekan. | `electron/gamepadWatcher.js`, `electron/gamepad-home-watcher.ps1` |

### 2.6 Katalog, BYOS & Download Manager (`FR-DL`)
| ID | Spesifikasi Kebutuhan | Modul Implementasi |
| --- | --- | --- |
| **FR-DL-01** | Sistem wajib menyediakan katalog FreeToGame, pencarian Steam Store, serta pendaftaran/refresh/hapus Custom JSON Feed (BYOS). | `electron/catalog.js` |
| **FR-DL-02** | Sistem wajib mengelola antrean unduhan HTTP/HTTPS (`start`, `pause`, `resume` via HTTP `Range`, `cancel`, `remove`) serta menyiarkan progres real-time ke UI. | `electron/downloader.js` |
| **FR-DL-03** | Unduhan yang selesai wajib dapat dipindai ke Library secara otomatis (`autoAddToLibrary`) atau manual (`downloads:scanToLibrary`). | `electron/main.js` |

### 2.7 AI Companion, Knowledge Engine, Optimizer & In-Game Overlay (`FR-AI`, `FR-OPT`, `FR-OVL`)
| ID | Spesifikasi Kebutuhan | Modul Implementasi |
| --- | --- | --- |
| **FR-AI-01** | Sistem wajib mendukung 9 preset provider LLM + Custom Base URL, pemilihan 4 protokol (`gemini`, `openai`, `anthropic`, `ollama`), *Custom HTTP Headers* JSON, tombol *Tes Koneksi* & *Deteksi Model* (menyaring model non-chat). | `electron/aiClient.js`, `electron/utils.js`, `src/components/SettingsModal.jsx` |
| **FR-AI-02** | Sistem wajib menjalankan loop agentic hingga 4 putaran (`MAX_ROUNDS = 4`) untuk mengeksekusi hingga 3 blok `gc-tool` per putaran sebelum menghasilkan jawaban akhir yang ringkas. | `electron/aiClient.js`, `electron/gameTools.js` |
| **FR-AI-03** | Sistem wajib menyediakan tool inspeksi file lokal **read-only** (`list_dir`, `find_files`, `read_file`, `search_in_files`) yang dibatasi pada `allowedRoots` folder game/config. | `electron/gameTools.js` |
| **FR-AI-04** | Sistem wajib menyediakan mesin kalkulator fusion & database enemy deterministik untuk *Persona 3 Reload* (`p3r`) dan *Persona 5 Royal* (`p5r`) menggunakan dataset Aqiu384 yang di-cache 30 hari di `userData/game-data/`. | `electron/personaData.js` |
| **FR-AI-05** | Sistem wajib menyediakan tool `search_game_wiki` dan `read_wiki_page` yang menargetkan domain wiki game tepercaya (Fandom MediaWiki API, PCGamingWiki API, Wikipedia API, Game8). | `electron/webKnowledge.js` |
| **FR-AI-06** | Sistem wajib mendukung penangkapan layar JPEG 1280×720 (`ai:captureScreen` / `Ctrl+Shift+A`), riwayat chat per game (`userData/ai-chats/`, maks 40 pesan), serta mode Anti-Spoiler bertingkat. | `electron/screenCapture.js`, `electron/aiStore.js` |
| **FR-AI-07** | Usulan perubahan konfigurasi/metadata dari AI (`gc-action`) wajib tidak dieksekusi otomatis melainkan tampil sebagai kartu konfirmasi 1-klik (`update_launch_args`, `update_process_name`, `update_game_path`, `patch_config`, `recommend_games`). | `electron/main.js`, `src/components/AiCompanionDrawer.jsx` |
| **FR-OPT-01** | Sistem wajib memprofilkan hardware PC (OS, CPU, Core/Thread, RAM GB & MHz, GPU & VRAM dari registry 64-bit, Display resolusi & Hz, status baterai/laptop, media drive NVMe/SSD/HDD) dan mendeteksi engine serta file `.ini`/`.json` game. | `electron/hardwareProfile.js`, `electron/gameOptimizer.js` |
| **FR-OPT-02** | Sistem wajib membuat salinan cadangan `.bak` sebelum menimpa file konfigurasi, mencatat *diff* perubahan, dan menyediakan *1-click rollback* ke kondisi semula. | `electron/gameOptimizer.js`, `src/components/GameOptimizerModal.jsx` |
| **FR-OVL-01** | Pada game offline yang tidak menonaktifkan overlay, sistem wajib menampilkan `overlayWindow` transparan `alwaysOnTop` (`screen-saver`) berbentuk pill `188×44` yang tidak mencuri fokus, dan mengembang ke `440×680` maks saat diklik atau via `Ctrl+Shift+A`. | `electron/main.js`, `src/components/InGameAiOverlay.jsx` |
| **FR-OVL-02** | Sistem wajib **menonaktifkan dan menyembunyikan** seluruh kontrol AI Overlay serta memblokir pembukaan `overlayWindow` apabila game terdeteksi sebagai game online atau dilindungi Anti-Cheat (`isOnlineOrAntiCheatGame` atau `antiCheatProtected`). | `electron/utils.js`, `electron/main.js`, `src/components/GameDetailView.jsx` |

---

## 3. Kebutuhan Non-Fungsional (*Non-Functional Requirements*)

| Kategori | ID | Kriteria Terukur |
| --- | --- | --- |
| **Performa** | **NFR-PERF-01** | UI animasi berkecepatan target 60 FPS pada mode fokus; konsumsi GPU/CPU animasi harus turun mendekati 0% saat `usePowerSuspend.isSuspended === true`. |
| **Performa** | **NFR-PERF-02** | *Hardware profiling* PowerShell memiliki batas timeout `22.000 ms`, hasil valid di-cache 24 jam; respon AI dialirkan *real-time* via SSE dengan latensi *first token* bergantung provider. |
| **Keamanan** | **NFR-SEC-01** | Seluruh `BrowserWindow` wajib mengaktifkan `contextIsolation: true`, `nodeIntegration: false`, dan `sandbox: true` dengan akses terbatas via `preload.js`. |
| **Keamanan** | **NFR-SEC-02** | `aiApiKey` wajib dienkripsi di disk sebagai `aiApiKeyEnc` menggunakan Windows DPAPI (`electron.safeStorage`) apabila tersedia. |
| **Keamanan** | **NFR-SEC-03** | Protokol `gamecover://` wajib memvalidasi jalur melalui `resolveSafeCoverPath` agar bebas dari serangan *path traversal* (`..`, `/`, `\`, `%2F`). |
| **Keamanan** | **NFR-SEC-04** | Tool AI lokal (`gameTools.js`) bersikap *strictly read-only*; `gameOptimizer.js` memblokir penulisan ke `C:\Windows\`, `\System32\`, folder instalasi game ber-Anti-Cheat, dan file > 2 MB; `webKnowledge.js` menerapkan SSRF allowlist & blokir IP lokal. |
| **Reliabilitas** | **NFR-REL-01** | Panggilan LLM memiliki *retry* otomatis (2× jeda bertahap) untuk HTTP 503/429 dan *fallback* otomatis untuk error Gemini `Developer instruction is not enabled` atau penolakan `google_search`. |
| **Reliabilitas** | **NFR-REL-02** | Penulisan file JSON kritis menggunakan pola penulisan sementara + `renameSync` atomik; proses `gamepad-home-watcher.ps1` restart otomatis dalam 3 detik jika berhenti tak terduga. |
| **Kompatibilitas** | **NFR-COMP-01** | Berjalan di Windows 10/11 64-bit, mendukung *single-instance lock*, tray background (`--background`), dan gamepad standar XInput / DirectInput / DualSense. |
| **Keterujian** | **NFR-TEST-01** | Zero undefined identifier pada seluruh file `src/**/*.{js,jsx}` dan `electron/*.js` serta konsistensi 100% IPC terverifikasi otomatis lewat `npm test`. |

---

## 4. Kebutuhan Antarmuka Eksternal (*External Interface Requirements*)

| Jenis Antarmuka | Deskripsi |
| --- | --- |
| **User Interface** | Dua `BrowserWindow` Electron: jendela utama frameless (`1320×840`, min `960×620`) dan jendela overlay transparan (`188×44` ↔ maks `440×680`), mendukung DPI scaling Windows dan tema CSS gelap. |
| **Hardware Interface** | Monitor utama & sekunder (resolusi, refresh rate, DPI scale factor), gamepad via Browser Gamepad API + `user32`/`xinput` via PowerShell watcher, dan status baterai/AC via `electron.powerMonitor`. |
| **Software / OS Interface** | Windows Registry (`HKLM\...\Control\Class\{4d36e968...}`, launcher keys), PowerShell CIM (`Win32_Processor`, `Win32_VideoController`, `Win32_PhysicalMemory`, `Get-PhysicalDisk`, `Get-Volume`), `tasklist`, dan `desktopCapturer`. |
| **Communications / Network** | HTTPS outbound ke API pihak ketiga: Twitch OAuth2, IGDB v4, Steam Store, RAWG, Wikipedia, SteamGridDB, Google CSE, YouTube, FreeToGame, Aqiu384 GitHub Raw, Fandom/PCGamingWiki MediaWiki API, serta endpoint LLM (Cloud maupun `127.0.0.1` Ollama/LM Studio). |
