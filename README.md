<div align="center">
  <img src="assets/icon.png" alt="UNRENDERED LAUNCHER" width="88" height="88" />
  <h1>UNRENDERED LAUNCHER (GameContainer v2.5)</h1>
  <p>
    <strong>Unified Windows PC Game Launcher, 10-Foot Console Shell, Decomp/Recomp Manager, Interactive Map &amp; Optional AI Companion</strong>
  </p>
  <p>
    <code>Electron 38</code> &bull; <code>React 19</code> &bull; <code>Vite 6</code> &bull; <code>Tailwind CSS v4</code> &bull; <code>WebGL2</code> &bull; <code>LAN Mobile PWA</code>
  </p>
</div>

---

**UNRENDERED LAUNCHER** (*GameContainer*) adalah *local-first* Windows PC Game Launcher yang dirancang untuk pengguna **non-AI maupun AI**. Aplikasi ini menyatukan pustaka game dari **Steam, Epic Games, Riot Games, Rockstar, Ubisoft Connect, GOG Galaxy, Standalone `.exe`, Decomp/Recomp Ports, dan Emulator ROM** ke dalam satu antarmuka *Tactile Console OS × Editorial Cyber-Deck* dengan akselerasi WebGL2, peta interaktif, Game Bar *overlay*, *Mobile Companion* via Wi-Fi lokal, serta **AI Companion opsional** yang dapat diaktifkan kapan saja.

> **Mode Non-AI secara *default*:** Seluruh fitur AI Companion, kapsul melayang in-game, dan *shortcut* global AI (`Ctrl+Shift+A/T/B`) **nonaktif secara *default*** agar pengalaman awal tetap bersih dan bebas bentrok *shortcut*. Aktifkan kapan saja melalui **Pengaturan → AI Companion** (pengguna lama yang sudah menyimpan API key / Ollama / ACP otomatis tetap aktif).

---

## Tampilan Antarmuka (UNRENDERED v2.5)

### 1. Desktop Library, Living Stage (`420ms` Hover-Dwell) & Anchored Bottom HUD
> *Living Hero Stage* dengan *ordered Bayer dither*, dek non-duplikatif `// 01 LANJUTKAN SESI`, *1-line Command Bar* `// 02 KOLEKSI PUSTAKA` (+ popover `Filter, Sort & Grid`), dan bilah status permanen `34px` di bagian bawah.

![Desktop Library UNRENDERED v2.5](docs/screenshots/01-desktop-library.png)

### 2. Game Detail Editorial Hub & Resizable Docked Split-Pane Workbench (`Ctrl+\`)
> Dock aksi utama (`Mainkan Sekarang`, `Config & Backup` / `Smart Optimizer`, `Peta`, &amp; `⋯`, ditambah `AI Companion` saat AI aktif), terpasang berdampingan dengan panel **Workbench** (`360–580px`) yang mendukung **Peta Interaktif** serta (saat AI aktif) **AI Workbench** dengan streaming ACP, kontrol spoiler bertahap, preview diff `.ini`, dan konfirmasi *rollback* otomatis.

![Game Detail & Docked Workbench](docs/screenshots/02-game-detail-workbench.png)

### 3. Jurnal, Lore Codex & QR Mobile Handoff (`02 // Jurnal & Lore Codex`)
> Catatan &amp; checklist yang tersinkronisasi dengan Game Bar, kartu **QR Phone Handoff** untuk membuka catatan/peta langsung di HP via Wi-Fi lokal, serta (saat AI aktif) ringkasan anti-spoiler `// PREVIOUSLY ON...` dan arsip bacaan **Lore Codex** (`Ctrl+Shift+B`).

![Jurnal, Lore Codex & QR Handoff](docs/screenshots/03-detail-lore-qr-handoff.png)

### 4. Mode Konsol 10-Foot (Big Picture), Couch `LONCAT A–Z` & Navigasi Spasial 2D
> Skala tipografi jarak sofa (`114%`), *3D perspective coverflow*, bar `LONCAT A–Z` untuk lompat judul instan, dan navigasi *gamepad/keyboard* 2D penuh antara Top Bar, Hero CTAs, A–Z Scrubber, dan Carousel.

![Big Picture 10-Foot Console](docs/screenshots/04-big-picture-10foot.png)

### 5. Diegetic Cartridge Lock-In Launch Overlay
> Animasi peluncuran `~850ms` bergaya *cartridge lock-in* dengan tiket terminal *pre-flight check* (dapat dilewati seketika lewat `Klik` / `Space` / `Enter` / `Esc`) serta *Zero-Tax GPU Suspend* saat game berjalan.

![Cartridge Lock-In Launch Overlay](docs/screenshots/05-cartridge-launch.png)

### 6. Game Bar Overlay (`Ctrl+Shift+O`)
> Bilah atas ringkas dengan **4 tab utama** (`Aksi`, `Catatan` / `AI`, `Peta`, `Sistem` beserta sub-tab `Performa`, `Mixer`, `Galeri`, `Jendela`), navigasi spasial *gamepad* (`LB`/`RB` &amp; D-Pad), tangkap layar cepat, *Pinned HUD Widgets*, serta **Interactive Map** langsung di dalam game.

![Game Bar 2D Overlay](docs/screenshots/06-gamebar-overlay-2d.png)

---

## Fitur Utama

- **Unified Library & Multi-Platform Importers:** Deteksi otomatis library **Steam, Epic, Riot, Rockstar, Ubisoft, GOG**, pemindaian folder `.exe` cerdas, emulator ROM profile, **BYOS Custom JSON Feeds**, dan **Download Manager** terintegrasi.
- **Decomp / Recomp Port Manager & Modding:** Katalog port dekompilasi &amp; rekompilasi statis, verifikasi serta indeks ROM, installer 2-mode (mode **manual/deterministik** sebagai *default* dengan dukungan manifest resmi `recomplauncher.json`, serta mode **AI Guided Setup** opsional), cek &amp; pasang runtime Windows, *mod manager* (toggle, urutan prioritas, cek konflik), serta *save backup &amp; rollback*.
- **Interactive Map & Offline Pins (`Ctrl+Shift+M`):** Dilengkapi **46 preset peta web populer bawaan** (langsung jalan tanpa AI), dukungan **Custom URL** manual, serta **peta gambar lokal offline** (`.png`/`.jpg`/`.webp`) dengan zoom, geser, dan pin manual tanpa batas. Untuk *The Legend of Zelda: Breath of the Wild*, tersedia dukungan bawaan penuh **Native Map Pack**, **Live GPS**, dan **Auto-Hide Collectibles** dari save file (untuk judul lain bersifat opsional/eksperimental).
- **Diagnostics, Config & Crash Doctor (Lokal):** Pemindaian spesifikasi PC, deteksi file konfigurasi `.ini`/`.json` lengkap dengan *backup &amp; rollback*, serta deteksi *crash log* otomatis + tombol pasang runtime Windows yang kurang — semuanya berjalan lokal tanpa AI.
- **Optional AI Companion (`Ctrl+\` / `Ctrl+Shift+A`):** Nonaktif secara *default* (*opt-in*). Saat diaktifkan di **Pengaturan → AI Companion**, mendukung **Antigravity ACP (`agy acp`)**, **Gemini**, **OpenAI-compatible**, **Anthropic**, dan **Ollama**. Dilengkapi alat inspeksi file game terkurasi (`gc-tool`), **Smart Game Optimizer** (patch `.ini`/`.json` dengan *automatic backup &amp; rollback*), **AI Crash Doctor**, **Quick Screen Translate** (`Ctrl+Shift+T`), dan **Lore Archiver** (`Ctrl+Shift+B`).
- **5-Layer Anti-Cheat Safety Guard:** Secara otomatis memblokir injeksi *Live State Reader* dan *In-Game Overlay* pada judul online/kompetitif atau berproteksi kernel *anti-cheat*.
- **LAN Wi-Fi Mobile Companion PWA:** Akses **Peta Interaktif**, **Beranda &amp; Kontrol Game Bar**, **Audio Mixer**, **Live Performance**, **Catatan &amp; Lore Codex**, serta **AI Copilot** (saat AI aktif) langsung dari browser ponsel di jaringan Wi-Fi lokal (dilindungi pairing PIN 6 digit &amp; sesi `HttpOnly`).
- **Tactile Audio Foley & Graded Cover Aura:** Efek suara mekanik prosedural Web Audio API (`uiSound.js`), drone ambien yang termodulasi oleh luminansi cover, serta *perceptual color grading* (`harmonizeUnrenderedRgb`) yang menjaga harmoni palet **UNRENDERED**.

---

## Pintasan Cepat (Shortcuts)

| Shortcut | Fungsi |
| :--- | :--- |
| `?` | Buka **Panduan Pintas** (Desktop) |
| `Ctrl + \` | Buka / tutup **Panel Peta** (atau **Workbench AI &amp; Peta** saat AI aktif) |
| `Ctrl + K` | **Command Search Modal** &amp; Quick-Jump A–Z |
| `P` | **Quick-Launch** game yang sedang disorot di Library |
| `Ctrl + Shift + G` | Buka / fokuskan jendela utama **UNRENDERED LAUNCHER** &amp; Mode Konsol |
| `Ctrl + Shift + O` | Toggle **Game Bar Overlay** saat bermain |
| `Ctrl + Shift + M` | Buka **Interactive Map** |
| `Ctrl + Shift + S` | **Screenshot Cepat** |
| `Ctrl + Shift + A` | *(AI aktif)* Tangkap layar &amp; tanya **AI Companion** |
| `Ctrl + Shift + T` | *(AI aktif)* **Quick Screen Translate** langsung di layar game |
| `Ctrl + Shift + B` | *(AI aktif)* Baca &amp; arsipkan buku/surat in-game ke **Lore Codex** |

---

## Instalasi & Pengembangan

### Prasyarat
- **Windows 10 / 11 (64-bit)**
- **Node.js `20+`** (direkomendasikan LTS / `22+`) &amp; `npm`

### Menjalankan Secara Lokal
```bash
git clone https://github.com/Nazrin-Alfan/GameContainer.git
cd GameContainer
npm install

# Jalankan mode pengembangan (Vite + Electron hot reload)
npm run dev
```

### Pengujian & Build Installer
```bash
# Jalankan seluruh automated test suite (Core Logic, Decomp/Recomp, Mobile Bridge, & Static AST Integrity)
npm test

# Build bundle produksi Vite
npm run build

# Kemas installer Windows NSIS (.exe di folder release/)
npm run dist
```

---

## Dokumentasi SDLC

Dokumentasi arsitektur, spesifikasi API IPC, desain UI/UX, serta rencana pengujian lengkap tersedia di folder [`docs/`](docs/README.md):
- [Daftar Lengkap 14 Dokumen SDLC](docs/README.md)
- [09 — UI/UX Specification (UNRENDERED v2.5)](docs/09-UI-UX-Specification.md)
- [08 — API & IPC Specification](docs/08-API-Specification.md)
- [11 — Test Plan](docs/11-Test-Plan.md)
