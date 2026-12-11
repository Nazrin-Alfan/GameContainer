# 09 — UI/UX Specification

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-09` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Styling Engine** | Tailwind CSS `v4` (`@theme`) + CSS Custom Properties (`@property`) |

---

## 1. Design System & Token Visual (`src/index.css`)

### 1.1 Palet Warna & Tipografi
| Token | Nilai | Penggunaan |
| --- | --- | --- |
| `--color-bg-canvas` | `#080A0F` | Latar belakang utama kanvas |
| `--color-bg-surface` | `#10141E` | Permukaan panel & kartu |
| `--color-bg-elevated` | `#171D2B` | Modal, dropdown, *surface* bertumpuk |
| `--color-bg-overlay` | `#20283B` | Lapisan *control center* & hover aktif |
| `--color-text-primary` | `#F3F5F9` | Judul & teks utama |
| `--color-text-secondary` | `#A6B0C3` | Deskripsi & subjudul |
| `--color-text-muted` | `#8B98B0` | Label meta & petunjuk tombol |
| `--color-accent` / `hover` / `solid` | `#5B9BFF` / `#7AB0FF` / `#2563EB` | Aksen aktif & tombol primer |
| `--color-status-running` | `#34D399` | Indikator game aktif & koneksi sehat |
| `--color-status-favorite` | `#FBBF24` | Bintang favorit & rating |
| `--color-status-danger` | `#F87171` (`#DC2626` solid) | Aksi hapus & peringatan Anti-Cheat / error |
| `--font-sans` | `"Inter", "Segoe UI Variable", "Segoe UI", system-ui` | Teks antarmuka |
| `--font-display` | `"Plus Jakarta Sans", "Inter", system-ui` | Judul hero & logo tipografis |
| `--font-mono` | `"JetBrains Mono", "Cascadia Code", Consolas` | Path file, kode argumen, metrik telemetri |
| `--ease-snappy` | `cubic-bezier(0.2, 0.8, 0.2, 1)` | Kurva transisi UI standar |

### 1.2 Tiga Tema Spasial (`[data-theme]`) & Ambient GPU Interpolation
Warna dominan cover diekstrak secara dinamis ke 6 variabel CSS `@property`: `--amb-r`, `--amb-g`, `--amb-b`, `--amb2-r`, `--amb2-g`, `--amb2-b` dengan transisi GPU `520ms` (`cubic-bezier(0.2, 0.8, 0.2, 1)`).

| Tema (`themePreset`) | `--theme-bg` | `--theme-glass-bg` | Backdrop Blur | Karakteristik |
| --- | --- | --- | --- | --- |
| `obsidian-ps5` *(Default)* | `#06080D` | `rgba(11, 14, 21, 0.56)` | `20px` | Hitam sinematik ala konsol PS5 dengan tepi spekular tipis (`rgba(255,255,255,0.13)`). |
| `cyber-deck` | `#050711` | `rgba(9, 13, 28, 0.66)` | `14px` | Kontras tinggi biru neon (`rgba(56, 189, 248, 0.28)`). |
| `frosted-glass` | `#0A0E17` | `rgba(24, 30, 44, 0.44)` | `28px` | Kaca buram transparan lembut dengan pembiasan aura latar maksimal. |

---

## 2. Arsitektur Layar & Komponen Utama

### 2.1 Peta Navigasi Tampilan
```mermaid
stateDiagram-v2
    [*] --> DesktopLibrary : "Mode Awal"
    DesktopLibrary --> GameDetail : "Klik Kartu Poster"
    GameDetail --> DesktopLibrary : "Kembali / Esc / Tombol B"
    DesktopLibrary --> BigPicture : "Tombol Console / Home Wake"
    BigPicture --> DesktopLibrary : "Keluar Mode Konsol"
    BigPicture --> AttractMode : "Idle >= attractModeMinutes"
    AttractMode --> BigPicture : "Gerakan Input Apa Saja"
    DesktopLibrary --> DownloadsView : "Tab Download"
    DesktopLibrary --> AiDrawer : "Klik AI / Ctrl+Shift+A"
    GameDetail --> AiDrawer : "Klik AI Companion"
    GameDetail --> GameOptimizerModal : "Klik Smart Optimizer"
    DesktopLibrary --> SettingsModal : "Ikon Roda Gigi"
    DesktopLibrary --> CommandSearch : "Ctrl+K"
    DesktopLibrary --> InGameOverlay : "game:launch (Hanya Game Offline)"
    BigPicture --> InGameOverlay : "game:launch (Hanya Game Offline)"
```

### 2.2 Spesifikasi Layar & Modal
1. **Desktop Library & Living Hero Stage (`App.jsx`, `PosterCard3D.jsx`, `TrailerBackdrop.jsx`):**
   - *Top Bar* kustom *frameless* memuat tab koleksi (`Semua`, `Terakhir`, `Favorit`, `Steam`, `Epic`, `Lokal`, `Emulator`), kolom cari (`Ctrl+K`), *Telemetry Pill* (CPU % & RAM GB), tombol `+ Tambah`, `AI`, `Console`, `Settings`, dan kontrol jendela (`Minimize`, `Maximize`, `Close`).
   - *Hero Stage* menampilkan artwork hero/trailer video game terpilih (`.mp4`/`.webm`/`.m3u8` via `hls.js`, atau YouTube `youtube-nocookie.com` rasio 16:9 *full-bleed* `min-w-full min-h-full`) dengan tombol Play, Favorit, Detail, serta tombol mute trailer.
   - *Poster Grid* menampilkan kartu 2:3 (`PosterCard3D`) dengan efek *tilt* 3D mengikuti kursor dan *fallback* poster tipografis bila belum memiliki gambar cover.
2. **Game Detail View (`GameDetailView.jsx`):**
   - Menampilkan deskripsi lengkap, galeri screenshot, metadata rilis/rating, tombol **Mainkan**, **Smart Optimizer**, **AI Companion**, **Edit & Cover**, dan **Buka Folder**.
   - **Kontrol AI Overlay Per-Game:** Pada game **offline**, tersedia sakelar *In-Game AI Overlay* (`Aktif` / `Nonaktif`) untuk mengatur `game.disableAiOverlay`. Apabila `isLikelyOnlineGame(game)` bernilai `true`, sakelar ini **disembunyikan** sepenuhnya dari UI demi keamanan Anti-Cheat.
3. **Big Picture 10-Foot Console Mode (`BigPictureView.jsx` & `AttractModeOverlay.jsx`):**
   - Mengaktifkan atribut DOM `[data-mode="big-picture"]` yang menaikkan `--shell-pad: 2.5rem`, `--focus-ring-width: 3px`, dan `font-size: 114%` agar mudah dibaca dari jarak sofa 3 meter.
   - *Controller HUD* (`ControllerHud.jsx`) di sudut bawah menampilkan legenda tombol dinamis (`A` Mainkan, `X` Favorit, `Y` Detail/Opsi, `Select/Back` Control Center, `LB/RB` Ganti Koleksi).
   - *Attract Mode* (`AttractModeOverlay.jsx`) berjalan otomatis setelah *idle* selama `attractModeMinutes` (default `2` menit, `0` = mati), menampilkan slideshow sinematik game di pustaka.
4. **Control Center Overlay (`ControlCenterOverlay.jsx`):**
   - Drawer cepat di sisi kanan untuk mengganti Tema Spasial, toggle Trailer/Soundscape/Haptics/AI Overlay global, melihat sesi game aktif, atau keluar ke Desktop.
5. **Settings Modal (`SettingsModal.jsx`) — 5 Tab:**
   - **Umum & Launch:** `launchBehavior`, startup Windows, *run in background*, *Controller Home Wake*, `themePreset`, audio & haptics, *Attract Mode* timeout, dan folder default.
   - **Launcher & Emulator:** Kustom path Steam & manajemen profil Emulator (`name`, `executablePath`, `romsFolder`, `argsTemplate`, `extensions`, scan ROM).
   - **AI Companion:** 9 kartu preset provider + Custom URL/Proxy, dropdown *Protokol API*, input *API Base URL*, *API Key* (masked), *Nama Model* + tombol **Deteksi Model** (pil chips interaktif), JSON *Custom HTTP Headers*, toggle *Anti-Spoiler*, *Google Search Grounding*, *In-Game AI Overlay Default*, tombol **Tes Koneksi AI**, serta ringkasan **Profil Hardware PC** & tombol refresh.
   - **API Keys:** Konfigurasi IGDB (`igdbClientId`, `igdbClientSecret` + tombol Tes IGDB & link Twitch Console), RAWG, SteamGridDB, dan Google Custom Search.
   - **Backup & Data:** Ekspor Library JSON, Impor/Merge JSON, dan Prune Missing Games.
6. **AI Companion Drawer (`AiCompanionDrawer.jsx`):**
   - Header menampilkan fokus game saat ini, model AI aktif, toggle **Anti-Spoiler** (`Hint 1 → Hint 2 → Full`), tombol hapus riwayat, dan tombol pengaturan.
   - Chip prompt cepat kontekstual (`Optimasi PC-ku`, `Lihat Layar & Bantu`, `Bisa Jalan di PC?`, `Atasi Stutter / Crash`).
   - Indikator *tool activity* real-time saat `gc-tool` berjalan (mis. *"Menghitung tabel fusion Persona akurat..."*), render Markdown rapi, serta kartu konfirmasi 1-klik (`gc-action`) dengan tombol **Terapkan** / **Tolak**.
7. **In-Game AI Floating Overlay (`InGameAiOverlay.jsx`):**
   - **Collapsed State (`188×44 px`):** Kapsul melayang transparan kaca buram di kanan atas (`alwaysOnTop: 'screen-saver'`, `focusable: false`), menampilkan indikator pulsa hijau `#34D399`, label `AI Companion`, dan tombol cepat ikon Kamera (`Lihat Layar & Tanya AI`).
   - **Expanded State (`min(440, workArea.width-32) × min(680, workArea.height-48) px`):** Mengaktifkan `focusable: true` & memuat `AiCompanionDrawer` (`embedded: true`) lengkap dengan pratinjau tangkapan layar terbaru. Menekan `Esc` atau tombol `×` mengembalikan overlay ke kapsul `188×44` yang non-intrusif.
8. **Smart Game Optimizer Modal (`GameOptimizerModal.jsx`):**
   - Ringkasan kartu spesifikasi PC, deteksi Engine game & status Anti-Cheat, daftar file konfigurasi `.ini`/`.json` yang ditemukan, dan daftar riwayat *backup* dengan tombol **Rollback** 1-klik.

---

## 3. Model Interaksi Keyboard, Gamepad & Audio

| Mekanisme | Pemetaan / Perilaku |
| --- | --- |
| **Global Shortcuts OS** | `Ctrl+Shift+G`: Buka/Fokus GameContainer (ke Big Picture bila diset).<br>`Ctrl+Shift+A`: Tangkap layar & buka In-Game AI Overlay (pada game offline) atau AI Drawer launcher. |
| **In-App Shortcuts** | `Ctrl+K`: Command Search Modal.<br>`Esc`: Tutup modal / drawer / kembali dari Detail atau collapse In-Game Overlay. |
| **Gamepad API (`useGamepad.js`)** | `D-Pad` / `Left Stick` (deadzone `0.45`, repeat `160ms`): Navigasi grid/carousel.<br>`A (0)`: Buka/Mainkan.<br>`B (1)`: Kembali/Tutup.<br>`X (2)`: Favorit.<br>`Y (3)`: Detail/Edit.<br>`LB/RB (4/5)`: Pindah tab koleksi.<br>`Back/Select (8)`: Toggle Control Center.<br>`Home (Guide)`: Di-handle sistem oleh `gamepad-home-watcher.ps1`. |
| **Audio & Haptics** | `uiSound.js` menghasilkan suara sentuhan UI konsol secara prosedural via `AudioContext` (Web Audio API); `useGamepad.js` memicu `vibrationActuator.playEffect('dual-rumble', ...)` untuk *tactile feedback* ringan. |
