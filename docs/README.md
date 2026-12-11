# GameContainer v2.0.0 — Dokumentasi Resmi SDLC & Arsitektur Sistem

| Atribut | Nilai |
| --- | --- |
| **Produk** | **GameContainer** — Unified Windows PC Game Launcher, Console Big Picture Shell & AI Companion |
| **Versi Aplikasi** | `2.0.0` |
| **Status Dokumen** | `Active — Development` |
| **Platform Target** | Windows 10 / Windows 11 (64-bit / x64) |
| **Stack Utama** | Electron `38.1.2` (CommonJS), React `19.0.0`, Vite `6.2.0`, Tailwind CSS `v4`, Framer Motion `15.0.1`, `hls.js` `1.7.4` |
| **Lokasi Persistensi** | `%APPDATA%\game-container\` |

---

## Ringkasan Proyek

**GameContainer** adalah *local-first* Windows PC Game Launcher modern yang menyatukan game dari berbagai platform (**Steam, Epic Games, Riot Games, Rockstar, Ubisoft Connect, GOG Galaxy, Standalone `.exe`, Switch Recompiled Ports, dan Emulator ROM**) ke dalam satu antarmuka sinematik 60 FPS yang mendukung mode **Desktop** dan mode **10-Foot Console (Big Picture)** dengan navigasi *gamepad* penuh, serta dilengkapi **AI Companion Agentic**, **In-Game Floating Overlay**, dan **Smart PC Game Optimizer**.

---

## Daftar Dokumen Lengkap (14 Dokumen SDLC)

Seluruh 14 dokumen pada suite ini disusun saling terkait dan merujuk langsung pada implementasi aktual di repositori `GameContainer`:

| No | Kode | Dokumen | Fungsi & Cakupan Utama | File |
| :-: | --- | --- | --- | --- |
| 01 | **BRD** | Business Requirement Document | Visi bisnis, masalah yang diselesaikan, tujuan & KPI terukur, pemangku kepentingan, *scope in/out*, batasan legal & risiko. | [01-BRD.md](file:///i:/Codi/GameContainer/docs/01-BRD.md) |
| 02 | **PRD** | Product Requirement Document | Persona pengguna, matriks fitur 5 pilar produk, *user stories*, *acceptance criteria* (Gherkin), serta prioritas & roadmap rilis. | [02-PRD.md](file:///i:/Codi/GameContainer/docs/02-PRD.md) |
| 03 | **SRS** | Software Requirement Specification | Spesifikasi kebutuhan fungsional (`FR-*`) terpetakan ke modul, kebutuhan non-fungsional (performa, keamanan, reliabilitas), & antarmuka eksternal. | [03-SRS.md](file:///i:/Codi/GameContainer/docs/03-SRS.md) |
| 04 | **SAD** | Software Architecture Document | Arsitektur multi-proses Electron, diagram konteks C4, batas kepercayaan & keamanan (DPAPI, Sandbox, Anti-Cheat), serta 7 *Architecture Decision Records* (ADR). | [04-SAD.md](file:///i:/Codi/GameContainer/docs/04-SAD.md) |
| 05 | **HLD** | High-Level Design | Dekomposisi 8 subsistem utama dan 5 *sequence diagram* alur *end-to-end* (Scan/Import, Launch/Overlay, Agentic AI, Smart Optimizer, Home Wake). | [05-HLD.md](file:///i:/Codi/GameContainer/docs/05-HLD.md) |
| 06 | **LLD** | Low-Level Design | Inventaris 21 modul `electron/` & 30 file `src/`, ekspor fungsi, dan spesifikasi algoritma inti (`pickBestExeCandidate`, Persona Fusion, INI Patch, Guard). | [06-LLD.md](file:///i:/Codi/GameContainer/docs/06-LLD.md) |
| 07 | **DDD** | Database Design Document | Arsitektur persistensi JSON *local-first*, ER diagram entitas, skema lengkap seluruh file `userData`, *atomic write*, dan migrasi skema. | [07-DDD.md](file:///i:/Codi/GameContainer/docs/07-DDD.md) |
| 08 | **API Spec** | Kontrak Komunikasi API | Kontrak lengkap 68 IPC `window.api` & 11 event channel, protokol `gamecover://`, REST eksternal (IGDB/Steam/RAWG/Wiki/Aqiu384), & 4 protokol LLM (`gc-tool`/`gc-action`). | [08-API-Specification.md](file:///i:/Codi/GameContainer/docs/08-API-Specification.md) |
| 09 | **UI/UX Spec** | Desain dan Interaksi Pengguna | Token desain, 3 tema spasial, WebGL2 Aurora, spesifikasi 12 layar/modal & In-Game Overlay, serta navigasi keyboard/gamepad/audio/haptics. | [09-UI-UX-Specification.md](file:///i:/Codi/GameContainer/docs/09-UI-UX-Specification.md) |
| 10 | **TDD** | Technical Design Document | Bedah teknis subsistem kritis: Power Suspend 0% FPS tax, Registry VRAM 64-bit, AI Tool Sandbox, Multi-Provider SSE retry/fallback, Overlay & YouTube Referer. | [10-TDD.md](file:///i:/Codi/GameContainer/docs/10-TDD.md) |
| 11 | **Test Plan** | Strategi Pengujian | Piramida pengujian, rincian 37 *automated tests* (`core.test.mjs` & AST `static-integrity.test.mjs`), matriks QA manual E2E, dan kriteria rilis. | [11-Test-Plan.md](file:///i:/Codi/GameContainer/docs/11-Test-Plan.md) |
| 12 | **Deployment Plan** | Strategi Implementasi & Deployment | Pipeline `vite build` → `electron-builder` (NSIS & portable), konfigurasi `asarUnpack`, kontinuitas `userData`, *release checklist*, & *rollback*. | [12-Deployment-Plan.md](file:///i:/Codi/GameContainer/docs/12-Deployment-Plan.md) |
| 13 | **Operations Runbook** | Panduan Operasional Sistem | Operasi harian (Tray/Startup/Shortcut), peta file cache & log, 8 *troubleshooting playbook* kasus nyata, dan prosedur pemeliharaan rutin. | [13-Operations-Runbook.md](file:///i:/Codi/GameContainer/docs/13-Operations-Runbook.md) |
| 14 | **DRP** | Disaster Recovery Plan | Target RPO/RTO aplikasi desktop lokal, 6 skenario bencana (korupsi JSON, patch INI rusak, drive hilang, pindah PC/DPAPI), & prosedur pemulihan. | [14-DRP.md](file:///i:/Codi/GameContainer/docs/14-DRP.md) |

---

## Panduan Pembacaan Berdasarkan Peran

| Peran | Urutan Dokumen yang Disarankan |
| --- | --- |
| **Product Owner / Stakeholder** | `01-BRD` → `02-PRD` → `09-UI-UX-Specification` → `11-Test-Plan` |
| **Software Architect / Tech Lead** | `03-SRS` → `04-SAD` → `05-HLD` → `10-TDD` |
| **Backend / Electron Engineer** | `06-LLD` → `07-DDD` → `08-API-Specification` → `10-TDD` |
| **Frontend / UI Engineer** | `09-UI-UX-Specification` → `08-API-Specification` → `06-LLD` |
| **QA / Test Engineer** | `03-SRS` → `02-PRD` → `11-Test-Plan` → `13-Operations-Runbook` |
| **Release & Support Engineer** | `12-Deployment-Plan` → `13-Operations-Runbook` → `14-DRP` |
