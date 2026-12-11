# 01 — Business Requirement Document (BRD)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-01` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Produk** | GameContainer — Unified Windows PC Game Launcher & AI Companion |
| **Tanggal Pembaruan** | `2026-12-08` |

---

## 1. Ringkasan Eksekutif

Ekosistem gaming PC Windows saat ini mengalami fragmentasi ekstrem. Seorang pemain rata-rata memiliki game yang tersebar di Steam, Epic Games Store, Riot Client, Rockstar Games Launcher, Ubisoft Connect, GOG Galaxy, instalasi lokal `.exe` (*standalone*), game *Switch Recompiled PC Ports*, serta berbagai emulator konsol. Di sisi lain, pemain yang menginginkan pengalaman duduk di sofa dengan *controller* (*10-foot living room experience*) atau bantuan AI di tengah permainan sering terkendala oleh antarmuka desktop yang kaku, overhead RAM/GPU dari launcher yang berjalan bersamaan, serta AI chatbot generik yang hanya menebak-nebak isi game tanpa mengetahui spesifikasi PC maupun file game asli pengguna.

**GameContainer v2.0.0** hadir sebagai solusi *unified, local-first PC game container* di Windows yang:
1. Menyatukan seluruh pustaka game dan emulator ke satu katalog sinematik berkecepatan 60 FPS yang otomatis membekukan render latar saat game berjalan (*Zero FPS Tax*).
2. Menyediakan mode ganda **Desktop** dan **Console Big Picture** lengkap dengan *Controller Home Wake* (tombol Xbox/Guide membangunkan launcher dari *system tray*).
3. Menghadirkan **AI Companion Agentic & Smart PC Optimizer** berbasis *Bring Your Own Key* (BYOK) / lokal (Ollama/LM Studio) yang mampu menginspeksi folder game secara *read-only*, membaca data game akurat (kalkulator fusion Persona & live Wiki), melihat tangkapan layar in-game, serta menerapkan optimasi file `.ini/.json` dengan *backup* & *rollback* 1-klik.
4. Menjaga kepatuhan mutlak terhadap sistem Anti-Cheat game online melalui **Online/Anti-Cheat Overlay Guard** tanpa injeksi DLL ke proses game.

---

## 2. Latar Belakang & Pernyataan Masalah

| Kode | Permasalahan Bisnis / Pengguna | Dampak terhadap Pengalaman Pemain |
| --- | --- | --- |
| **PB-01** | **Fragmentasi Multi-Launcher & Standalone Game** | Pemain harus mengingat game berada di launcher mana, menelusuri folder `.exe` manual, atau membuka emulator terpisah hanya untuk meluncurkan satu game. |
| **PB-02** | **Metadata, Cover & Trailer Kosong / Tidak Konsisten** | Game non-Steam, game *recompiled*, dan ROM emulator sering tampil tanpa sampul 2:3, *hero artwork*, maupun pratinjau video trailer. |
| **PB-03** | **Pengalaman Couch / Controller Lemah di Windows** | Mayoritas launcher desktop tidak mendukung navigasi penuh via D-Pad/Analog dan sulit dipanggil ulang dari mode latar belakang dengan tombol *Home* controller. |
| **PB-04** | **AI Chatbot Generik Sering Berhalusinasi** | Saat ditanya mekanik spesifik (misal kombinasi *fusion* terbaik di *Persona 3 Reload* dari Persona yang dimiliki pemain, atau penyebab error `.dll` saat peluncuran), AI biasa mengarang jawaban panjang yang tidak akurat. |
| **PB-05** | **Tuning Konfigurasi PC Manual Berisiko Merusak Game** | Pemain awam kesulitan membaca spesifikasi VRAM/storage sendiri dan takut menyunting file `.ini` (seperti Unreal Engine `Engine.ini` / `GameUserSettings.ini`) karena tidak ada mekanisme *diff* dan *rollback*. |
| **PB-06** | **Risiko False-Positive Anti-Cheat** | Overlay *hooking* DirectX/DLL berisiko memicu *ban* pada game kompetitif online (Valorant Vanguard, EAC, BattlEye). |

---

## 3. Tujuan Bisnis & Indikator Keberhasilan (KPI)

| ID Tujuan | Tujuan Bisnis | KPI / Target Terukur |
| --- | --- | --- |
| **BO-01** | **Pusat Peluncuran Tunggal (Single Pane of Glass)** | Mendukung import otomatis dari **6 launcher PC** (Steam, Epic, Riot, Rockstar, Ubisoft, GOG), folder `.exe` lokal, port *Recompiled*, dan profil *Emulator* dalam satu perpustakaan terdeduplikasi. |
| **BO-02** | **Kecepatan & Efisiensi Resource In-Game** | **0% overhead GPU/WebGL/video** dari UI launcher saat game aktif berjalan melalui mekanisme *Power Suspend*; waktu *launch-to-game* ≤ 2 klik dari layar utama atau 1 tombol di Big Picture. |
| **BO-03** | **Kelengkapan Visual & Trailer Otomatis** | Tingkat kelengkapan cover & metadata > **95%** untuk judul komersial melalui waterfall multi-sumber (**IGDB v4 → Steam Store → RAWG → Wikipedia → YouTube Verified Embed**). |
| **BO-04** | **AI Companion Berbasis Data Nyata & Tanpa Halusinasi** | 100% kueri *fusion*/musuh Persona 3 Reload & 5 Royal dan pemeriksaan file game dijalankan melalui *tool* deterministik (`persona_*`, `list_dir`, `find_files`, `search_game_wiki`), bukan tebakan LLM murni. |
| **BO-05** | **Privasi Local-First & Kredensial Terproteksi** | 0% telemetri cloud wajib ke server pengembang; 100% data perpustakaan disimpan lokal di `%APPDATA%\game-container\` dan kunci AI dienkripsi menggunakan **Windows DPAPI (`safeStorage`)**. |
| **BO-06** | **Keamanan Anti-Cheat Mutlak** | 0 injeksi DLL ke memori proses game; overlay in-game **otomatis dinonaktifkan dan disembunyikan** untuk seluruh game terdeteksi online/multiplayer/anti-cheat. |

---

## 4. Pemangku Kepentingan (*Stakeholders*)

| Pemangku Kepentingan | Peran & Kepentingan Utama |
| --- | --- |
| **End-User: PC Desktop Gamer** | Menginginkan launcher ringan, rapi, cepat mengimpor koleksi multi-store, lengkap dengan trailer dan informasi rilis. |
| **End-User: Couch / Console-Style Gamer** | Menginginkan antarmuka Big Picture 10-foot, audio/haptics konsol, dan akses instan via tombol *Home* pada controller Xbox/PlayStation. |
| **End-User: RPG / Enthusiast / Modder** | Menginginkan *in-game AI overlay* bebas spoiler dengan data pasti (wiki & tabel fusion), serta *Smart Optimizer* `.ini` yang aman di-rollback. |
| **Product Owner & Core Engineering** | Mengelola arsitektur Electron CommonJS bebas dependensi backend berat, reliabilitas *packager* NSIS, serta integritas kontrak IPC. |
| **Penyedia Ekosistem Pihak Ketiga** | Operator layanan API (Steam, Twitch/IGDB, RAWG, Aqiu384, MediaWiki, dan penyedia LLM) yang menentukan batas *rate limit* dan syarat penggunaan API. |

---

## 5. Ruang Lingkup (*Scope*)

### 5.1 Dalam Ruang Lingkup (*In-Scope*)
- Aplikasi desktop Windows 10/11 (x64) terkemas lewat **NSIS Installer** & **Portable Unpacked** (`GameContainer.exe`).
- Auto-discovery & import library dari manifest lokal (Steam `.acf`/`.vdf`, Epic `.item`, Riot `.yaml`, Rockstar, Ubisoft, GOG), folder scan cerdas `.exe` (termasuk deteksi *Switch Recompiled*), dan profil *custom emulator*.
- *Enrichment* metadata, cover, hero banner, logo, screenshot, dan video trailer (*native* MP4/WebM/HLS & YouTube `youtube-nocookie.com`).
- Mode Desktop, Game Detail View, Big Picture Console Mode, Control Center Overlay, Command Search (`Ctrl+K`), dan Attract Mode.
- *Download Manager* dengan dukungan *Bring Your Own Source* (BYOS JSON feed), katalog FreeToGame, dan pencarian Steam Store.
- **AI Companion** multi-provider (9 preset + custom URL/headers), inspeksi file game *read-only*, mesin data Persona P3R/P5R, pencarian Wiki live, tangkapan layar Vision (`Ctrl+Shift+A`), *In-Game Floating Overlay* dengan *Online Guard*, serta **Smart PC Optimizer** dengan `.bak` backup & *rollback*.

### 5.2 Di Luar Ruang Lingkup (*Out-of-Scope* & Batasan Legal)
- **Tidak menyediakan konten bajakan / ROM / DRM crack:** Fitur *Download Manager* & BYOS hanya memproses katalog sah (FreeToGame, Steam Store link) atau *feed JSON* yang disediakan pengguna sendiri.
- **Tidak melakukan modifikasi memori game atau injeksi DLL:** Tidak ada fitur *cheat engine*, *trainer*, atau *DirectX hook* yang melanggar EULA anti-cheat.
- **Tidak mengelola akun cloud terpusat:** Tidak ada sistem registrasi akun GameContainer, sinkronisasi cloud lintas perangkat berbayar, atau server AI perantara milik pengembang.
- **Tidak mendukung macOS/Linux secara aktif pada rilis v2.0.0:** Subsistem hardware profiler (`PowerShell CIM`), registry VRAM, DPAPI, dan XInput watcher dibangun khusus untuk Windows.

---

## 6. Asumsi, Batasan Bisnis & Manajemen Risiko

| ID | Risiko / Batasan | Dampak | Strategi Mitigasi di GameContainer v2.0.0 |
| --- | --- | --- | --- |
| **RSK-01** | **Pembatasan API Gratis & Rate Limit (RAWG/IGDB/Gemini)** | Trailer RAWG free tier sering kosong; Gemini flash mengalami *spike* HTTP 503 atau menolak `systemInstruction` pada model preview. | Waterfall fallback ke Steam + YouTube Verified Embed (`oembed`) + IGDB OAuth2; implementasi retry HTTP 503/429 & fallback otomatis penggabungan *system prompt* ke pesan pertama. |
| **RSK-02** | **Pemblokiran Mesin Pencari oleh ISP Regional (Indonesia)** | Domain seperti DuckDuckGo `lite/html` mengalami *timeout* di jaringan lokal Indonesia. | `webKnowledge.js` langsung mengarahkan kueri ke API resmi yang dapat diakses stabil (Fandom MediaWiki API, PCGamingWiki API, Wikipedia API) dengan *allowlist* anti-SSRF. |
| **RSK-03** | **Salah Deteksi Executable di Folder Berisi Multi-EXE** | Menjalankan `.exe` *stub* tanpa DLL menimbulkan error `steam_api64.dll` tidak ditemukan. | Heuristik `pickBestExeCandidate` memberi prioritas pada `.exe` yang memiliki *sibling `.dll`* di direktorinya, dilengkapi aksi 1-klik AI `update_game_path` untuk koreksi cepat. |
| **RSK-04** | **Perubahan Format Manifest Launcher Eksternal** | Importer gagal membaca game baru dari Steam/Epic/Ubisoft/Riot. | Parser terisolasi di `importers.js` & `utils.js` dengan fallback pemindaian folder manual dan penambahan satu file `.exe`. |
| **RSK-05** | **Penguncian Enkripsi DPAPI Terikat User & Mesin Windows** | Salinan `settings.json` yang dipindah ke PC baru tidak dapat mendekripsi `aiApiKeyEnc`. | Didokumentasikan dalam DRP (`14-DRP.md`); game library (`game-list.json`) tetap portabel via Export/Import JSON, sedangkan API Key cukup dimasukkan ulang. |
