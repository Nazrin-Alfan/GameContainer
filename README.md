<div align="center">
  <img src="assets/icon.png" alt="UNRENDERED LAUNCHER" width="88" height="88" />
  <h1>UNRENDERED LAUNCHER (GameContainer v2.5)</h1>
  <p>
    <strong>Unified Windows PC Game Launcher, 10-Foot Console Shell, Interactive Map &amp; Agentic AI Companion</strong>
  </p>
  <p>
    <code>Electron 38</code> &bull; <code>React 19</code> &bull; <code>Vite 6</code> &bull; <code>Tailwind CSS v4</code> &bull; <code>WebGL2</code> &bull; <code>LAN Mobile PWA</code>
  </p>
</div>

---

**UNRENDERED LAUNCHER** (*GameContainer*) adalah *local-first* Windows PC Game Launcher yang menyatukan pustaka game dari **Steam, Epic Games, Riot Games, Rockstar, Ubisoft Connect, GOG Galaxy, Standalone `.exe`, Switch Recompiled Ports, dan Emulator ROM** ke dalam satu antarmuka *Tactile Console OS × Editorial Cyber-Deck* dengan akselerasi WebGL2, peta interaktif GPS, serta **AI Companion Agentic** yang aman dari *spoiler* dan *anti-cheat*.

---

## Tampilan Antarmuka (UNRENDERED v2.5)

### 1. Desktop Library, Living Stage (`420ms` Hover-Dwell) & Anchored Bottom HUD
> *Living Hero Stage* dengan *ordered Bayer dither*, dek non-duplikatif `// 01 LANJUTKAN SESI`, *1-line Command Bar* `// 02 KOLEKSI PUSTAKA` (+ popover `Filter, Sort & Grid`), dan bilah status permanen `34px` di bagian bawah.

![Desktop Library UNRENDERED v2.5](docs/screenshots/01-desktop-library.png)

### 2. Game Detail Editorial Hub & Resizable Docked Split-Pane AI Workbench (`Ctrl+\`)
> Dock 3-CTA utama (`Mainkan Sekarang`, `AI Companion`, `Smart Optimizer`) + `Peta` & `⋯`, terpasang berdampingan dengan **AI Workbench** (`360–580px`) yang mendukung streaming ACP, kontrol spoiler bertahap, preview diff `.ini`, dan konfirmasi *rollback* otomatis.

![Game Detail & Docked Workbench](docs/screenshots/02-game-detail-workbench.png)

### 3. Jurnal, Lore Codex & QR Mobile Handoff (`02 // Jurnal & Lore Codex`)
> Ringkasan AI anti-spoiler `// PREVIOUSLY ON...`, arsip bacaan **Lore Codex** (`Ctrl+Shift+B`), catatan & checklist yang tersinkronisasi dengan Game Bar, serta kartu **QR Phone Handoff** untuk langsung membaca buku/surat in-game lewat HP via Wi-Fi lokal.

![Jurnal, Lore Codex & QR Handoff](docs/screenshots/03-detail-lore-qr-handoff.png)

### 4. Mode Konsol 10-Foot (Big Picture), Couch `LONCAT A–Z` & Navigasi Spasial 2D
> Skala tipografi jarak sofa (`114%`), *3D perspective coverflow*, bar `LONCAT A–Z` untuk lompat judul instan, dan navigasi *gamepad/keyboard* 2D penuh antara Top Bar, Hero CTAs, A–Z Scrubber, dan Carousel.

![Big Picture 10-Foot Console](docs/screenshots/04-big-picture-10foot.png)

### 5. Diegetic Cartridge Lock-In Launch Overlay
> Animasi peluncuran `~850ms` bergaya *cartridge lock-in* dengan tiket terminal *pre-flight check* (dapat dilewati seketika lewat `Klik` / `Space` / `Enter` / `Esc`) serta *Zero-Tax GPU Suspend* saat game berjalan.

![Cartridge Lock-In Launch Overlay](docs/screenshots/05-cartridge-launch.png)

### 6. Game Bar Overlay 2D (`Ctrl+Shift+O`) & Smart Morphing In-Game Capsule
> Rail kiri `68px` berlabel 8 tab (`BERANDA`, `AUDIO`, `CAPTURE`, `PERF`, `SISTEM`, `AI`, `PETA`, `CATATAN`), navigasi spasial *D-Pad* 2D, pembacaan **Live Game State** & **Interactive Map** langsung di dalam game, serta menyembunyikan kapsul mengambang secara otomatis saat Game Bar dibuka.

![Game Bar 2D Overlay](docs/screenshots/06-gamebar-overlay-2d.png)

---

## Fitur Utama

- **Unified Library & Multi-Platform Importers:** Deteksi otomatis library **Steam, Epic, Riot, Rockstar, Ubisoft, GOG**, pemindaian folder `.exe` cerdas, emulator ROM profile, **BYOS Custom JSON Feeds**, dan **Download Manager** terintegrasi.
- **Interactive Map, Native Map Pack & Live GPS (`Ctrl+Shift+M`):** Dukungan peta interaktif *high-FPS* (open-source community tiles, offline local image, maupun *AI-generated Native Map Pack*), pelacakan koordinat GPS/telemetry langsung dari game, **Auto-Hide Collectibles** dari save file (mis. *BotW Shrine/Korok/Tower*), serta **Pinned Waypoint HUD** di layar game.
- **Agentic AI Companion (`Ctrl+\` / `Ctrl+Shift+A`):** Mendukung **Antigravity ACP (`agy acp`)**, **Gemini**, **OpenAI-compatible**, **Anthropic**, dan **Ollama**. Dilengkapi alat inspeksi file game terkurasi (`gc-tool`), **Smart Game Optimizer** (patch `.ini`/`.json` dengan *automatic backup & rollback*), **AI Crash Doctor**, **Quick Screen Translate** (`Ctrl+Shift+T`), dan **Lore Archiver** (`Ctrl+Shift+B`).
- **5-Layer Anti-Cheat Safety Guard:** Secara otomatis memblokir injeksi *Live State Reader* dan *In-Game Overlay* pada judul online/kompetitif atau berproteksi kernel *anti-cheat*.
- **LAN Wi-Fi Mobile Companion PWA:** Akses **AI Copilot**, **Peta Interaktif**, **Lore Codex**, **Audio Mixer**, **Live Performance Sparkline**, dan **Catatan Checklist** langsung dari browser ponsel di jaringan Wi-Fi lokal (dilindungi pairing PIN 6 digit & sesi `HttpOnly`).
- **Tactile Audio Foley & Graded Cover Aura:** Efek suara mekanik prosedural Web Audio API (`uiSound.js`), drone ambien yang termodulasi oleh luminansi cover, serta *perceptual color grading* (`harmonizeUnrenderedRgb`) yang menjaga harmoni palet **UNRENDERED**.

---

## Pintasan Cepat (Shortcuts)

| Shortcut | Fungsi |
| :--- | :--- |
| `Ctrl + \` | Buka / tutup **Docked Split-Pane Workbench** (Desktop) |
| `Ctrl + K` | **Command Search Modal** & Quick-Jump A–Z |
| `P` | **Quick-Launch** game yang sedang disorot di Library |
| `Ctrl + Shift + G` | Buka / fokuskan jendela utama **UNRENDERED LAUNCHER** |
| `Ctrl + Shift + O` | Toggle **Game Bar Overlay** saat bermain |
| `Ctrl + Shift + A` | Tangkap layar & tanya **AI Companion** (In-Game / Desktop) |
| `Ctrl + Shift + T` | **Quick Screen Translate** langsung di layar game |
| `Ctrl + Shift + B` | Baca & arsipkan buku/surat in-game ke **Lore Codex** |
| `Ctrl + Shift + M` | Buka **Interactive Map & GPS Panel** |

---

## Instalasi & Pengembangan

### Prasyarat
- **Windows 10 / 11 (64-bit)**
- **Node.js `20+`** (direkomendasikan LTS / `22+`) & `npm`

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
# Jalankan seluruh automated test suite (Core Logic, Map/GPS, Mobile Bridge, & Static AST Integrity)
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
