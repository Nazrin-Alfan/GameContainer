# 09 — UI/UX Specification

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-09` |
| **Versi** | `2.5.0` |
| **Status** | `Active — UNRENDERED v2.5` |
| **Styling Engine** | Tailwind CSS `v4` (`@theme`) + CSS Custom Properties (`@property`) + Adaptive 5-Font Scale |

---

## 1. Design System & Token Visual (`src/index.css`)

### 1.1 Palet Warna UNRENDERED & Tipografi 5-Font Adaptif
| Token | Nilai | Penggunaan |
| --- | --- | --- |
| `--color-bg-deep` | `#041000` | Latar kanvas terdalam, dot-matrix CRT & HUD rail bawah |
| `--color-bg-workbench` | `#061402` | Split-pane AI & Peta Workbench dan modal panel |
| `--color-bg-canvas` / `--theme-bg` | `#071801` | Kanvas utama phosphor dark green (`UNRENDERED Core`) |
| `--color-bg-surface` | `#0D2405` | Permukaan panel & kartu koleksi |
| `--color-bg-elevated` | `#12340A` | Pill aktif, overlay hover, & tombol taktis |
| `--color-text-primary` | `#FFFFFF` / `#DCEBD2` | Judul editorial & teks antarmuka |
| `--color-accent-lime` | `#D8FF3D` | Aksen primer volt-lime & fokus konsol |
| `--color-accent-purple` | `#884CFA` | Aksen AI Companion & Lore Codex |
| `--color-accent-cyan` | `#2FA8FF` | Peta Interaktif, GPS waypoint, & indikator download |
| `--color-status-amber` | `#FFB020` | Rating & status favorit / peringatan non-kritis |
| `--font-kicker` | `SilkscreenBold` | Label seksi taktis (`--fs-kicker` / `--fs-kicker-sm`) |
| `--font-tech` | `Bitmgothic` | Header fitur & HUD badge (`--fs-tech`) |
| `--font-terminal` | `VT323` | Angka playtime, clock, pre-flight boot ticker (`--fs-terminal`) |
| `--font-hero` | `PixelOperatorBold` | Judul hero besar (`--fs-hero`) |
| `--font-sans` | `"Inter", "Segoe UI Variable", system-ui` | Teks bacaan & editorial (`--fs-body`) |

> Mode `[data-mode="big-picture"]` otomatis menskalakan `--fs-*` + root font ke `114%` untuk keterbacaan jarak sofa 3 meter.

### 1.2 Empat Tema Spasial (`[data-theme]`) & Graded Cover Aura
Warna dominan cover diproses melalui `harmonizeUnrenderedRgb(r, g, b, role)` di `src/utils/ambientColor.js` untuk menjaga harmoni dengan palet phosphor-green (`#071801`) sekaligus menghitung `luminance` untuk memodulasi filter *ambient soundscape* di `uiSound.js`. Shader `WebGLAuroraCanvas.jsx` mendukung Bayer 4x4 *ordered dither* (`.unr-bayer-dither`) serta riak `uPulse` saat stage berpindah.

| Tema (`themePreset`) | `--theme-bg` | Karakteristik |
| --- | --- | --- |
| `unrendered` *(Default v2.5)* | `#071801` | Phosphor-green × Volt-lime (`#D8FF3D`) × Electric Purple (`#884CFA`) dengan Bayer dither & dot-matrix. |
| `obsidian-ps5` | `#091307` | Variasi gelap sinematik kontras halus. |
| `cyber-deck` | `#051303` | Scanline & *cyber grid overlay*. |
| `frosted-glass` | `#0B2005` | Permukaan kaca transparan lembut dengan pembiasan aura maksimal. |

---

## 2. Arsitektur Layar & Interaksi v2.5

```mermaid
stateDiagram-v2
    [*] --> DesktopLibrary : "Mode Awal + 34px AnchoredBottomHud"
    DesktopLibrary --> DesktopSplitWorkbench : "Ctrl+\\ / AI / Peta (>=1280px Docked)"
    DesktopLibrary --> GameDetail : "Klik Kartu / Enter"
    GameDetail --> EditorialTab01 : "Ikhtisar & Media"
    GameDetail --> EditorialTab02 : "Jurnal, Checklist & Lore QR Handoff"
    GameDetail --> EditorialTab03 : "Bedah Sistem & Deep REA"
    DesktopLibrary --> BigPicture : "Tombol Console / Home Wake"
    BigPicture --> AttractMode : "Idle >= attractModeMinutes"
    AttractMode --> BigPicture : "Gerakan Input Apa Saja"
    DesktopLibrary --> CartridgeLaunch : "850ms Diegetic Lock-In (Skippable)"
    CartridgeLaunch --> InGameStealthCapsule : "Auto-Fade 6s (Hidden saat GameBar Buka)"
    InGameStealthCapsule --> GameBar2D : "Ctrl+Shift+O / Guide"
```

### 2.1 Desktop Library, Dwell & Docked Workbench (`App.jsx`, `PosterCard3D.jsx`, `ControllerHud.jsx`)
- **Living Hero Stage + Intentional Hover-Dwell (`420ms`):** Sapuan mouse cepat hanya memberi efek tilt 3D pada `PosterCard3D`; menahan kursor `420ms` mengisi bar *dwell* lalu mengunci hero stage dengan bunyi `playStageLock` dan riak shader `uPulse`. Navigasi keyboard/gamepad menyinkronkan hero dalam `140ms`.
- **Non-Duplicating `// 01 LANJUTKAN SESI`:** Rel lanskap khusus riwayat aktif/berjalan lengkap dengan tombol cepat `▶`.
- **1-Line Command Bar + Tactical Popover (`// 02 KOLEKSI PUSTAKA`):** Pill platform utama (`Semua`, `Steam`, `Epic`, `Lokal`, `+Lainnya ▾`) dengan tag filter aktif yang dapat dihapus 1 klik, serta popover `Filter, Sort & Grid ▾` untuk pengurutan, rasio kartu (`2:3`/`16:9`), kepadatan grid (`S`/`M`/`L`), koleksi pintar, dan tag genre.
- **Resizable Docked Split-Pane Workbench (`Ctrl+\`):** Pada layar `>=1280px`, `AiCompanionDrawer` dan `InteractiveMapPanel` menyandar berdampingan (`360–580px`) tanpa *backdrop scrim*, lengkap dengan tab `AI Companion` | `Peta Interaktif`, tombol `Float`, konfirmasi `✕ Tolak` & diff `.ini` pada proposal AI.
- **34px Anchored Bottom HUD (`AnchoredBottomHud`):** Bilah bawah permanen yang menyatukan status koleksi, game aktif, progres download/scan, dan petunjuk tombol adaptif (*keyboard keycaps* vs glyph Xbox/PS).

### 2.2 Game Detail Editorial Hub & Mobile QR Handoff (`GameDetailView.jsx`, `LoreReaderModal.jsx`, `MobileCompanionView.jsx`)
- **Clean 3-CTA Dock:** `Mainkan Sekarang`, `AI Companion`, dan `Smart Optimizer`, disertai ikon cepat `Peta`, `★ Favorit`, dan menu `⋯` (`Buka Folder`, `Edit & Cover`, `Refresh Metadata`, `Cek Crash Log`, `Hapus`).
- **3 Sub-Tab Editorial (switch via klik atau `LB/RB`):**
  1. `01 // Ikhtisar & Media`: Kartu statistik telemetri, AI Crash Doctor banner, sinopsis, dan galeri screenshot/lightbox.
  2. `02 // Jurnal & Lore Codex`: Auto-recap `// PREVIOUSLY ON...`, catatan & checklist per-game sinkron GameBar, arsip Lore Codex (`LoreReaderModal` mendukung `A-/A+`, `SANS/TERM`, mode *dual-pane* tangkapan layar, serta QR handoff), dan kartu **Baca di HP (QR Handoff)** (`?tab=lore&gameId=...`).
  3. `03 // Bedah Sistem & REA`: Toggle keamanan AI Overlay/Live State, Info Instalasi, dan inspektor Live State / Deep REA.

### 2.3 10-Foot Console (`BigPictureView.jsx`), Smart Morphing Capsule & GameBar (`InGameAiOverlay.jsx`, `GameBarOverlay.jsx`)
- **Big Picture 10-Foot + Couch A–Z Scrubber:** Bilah aksi fokus (`Cari`, `AI`, `Control Center`, `Desktop`), pita loncat abjad `# · A–Z`, dan navigasi spasial 2D (`useSpatialNav.js`) antara `Top Bar <-> Hero CTAs <-> A–Z Scrubber <-> Coverflow Carousel`.
- **Smart Morphing In-Game Capsule (`InGameAiOverlay.jsx` & `electron/main.js`):** Kapsul memudar otomatis (`opacity-30`, *stealth auto-fade* `6 detik`) bila mode `stealth`, dapat di-pin penuh (`always`) atau disembunyikan (`hidden` tanpa mematikan shortcut `Ctrl+Shift+A`), dan otomatis bersembunyi ketika `GameBarOverlay` dibuka agar tidak menumpuk di pojok kanan atas.
- **GameBar Unified 2D Navigation (`GameBarOverlay.jsx`):** Rel kiri diperlebar menjadi `68px` dengan ikon + label taktis 8 tab, navigasi `↑/↓` langsung di rel, navigasi spasial 2D di area konten (`findNextSpatialTarget`), lencana header `AI DOCKED`, dan footer cheat-sheet hotkey global.
- **Diegetic Cartridge Lock-In (`LaunchOverlay.jsx`):** Animasi peluncuran `~850ms` dengan tiket pre-flight terminal yang dapat dilewati seketika dengan `Klik / Space / Enter / Esc`.

---

## 3. Model Interaksi Keyboard, Gamepad & Audio

| Mekanisme | Pemetaan / Perilaku |
| --- | --- |
| **Global Shortcuts OS** | `Ctrl+Shift+G`: Buka/Fokus GameContainer.<br>`Ctrl+Shift+O`: Toggle Game Bar Overlay.<br>`Ctrl+Shift+A`: Tangkap layar & buka AI Overlay/Workbench.<br>`Ctrl+Shift+T` / `B` / `M`: Terjemah layar / Arsipkan Lore / Buka Peta. |
| **In-App Shortcuts** | `Ctrl+\`: Toggle Docked Split-Pane Workbench.<br>`Ctrl+K`: Command Search Modal.<br>`P`: Quick-launch game terfokus di grid.<br>`Esc`: Tutup modal/popover, kembali dari Detail, atau skip Cartridge Launch. |
| **Gamepad API (`useGamepad.js` + `useSpatialNav.js`)** | `D-Pad` / `Left Stick`: Navigasi spasial 2D (`Detail`, `GameBar`, `Big Picture`).<br>`A / B / X / Y`: Eksekusi / Kembali / Detail atau Favorit / Cari.<br>`LB / RB`: Pindah kategori koleksi / sub-tab Editorial Detail / tab GameBar.<br>`Back / Home`: Control Center / Home Wake. |
| **Audio & Haptics** | Procedural Web Audio v2 (`playHoverTick`, `playStageLock`, `playConfirmChime`, `playAiStepTick`, `playSpoilerShieldToggle`, `playPatchApplied`, ambient drone termodulasi luminance) + `vibrationActuator`. |
