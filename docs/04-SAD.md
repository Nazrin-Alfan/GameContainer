# 04 — Software Architecture Document (SAD)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-04` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Produk** | GameContainer |
| **Gaya Arsitektur** | Multi-Process Desktop Electron + Local-First File Store + Agentic Tool Runtime |

---

## 1. Penggerak Arsitektur (*Architectural Drivers*)

1. **Zero-FPS-Tax Gaming Experience:** Launcher harus dapat membekukan animasi GPU/WebGL2 & video saat game aktif, dan overlay AI tidak boleh melakukan hooking DirectX/DLL agar aman dari Anti-Cheat.
2. **Privasi & Ketahanan Offline:** Data pustaka, konfigurasi, cache cover, histori chat AI, dan cadangan optimasi disimpan di lokal PC (`%APPDATA%\game-container\`) tanpa server cloud pengembang.
3. **Resiliensi Integrasi Eksternal:** Layanan eksternal (Steam, IGDB, RAWG, Wiki, LLM API) rentan *rate limit* atau blokir regional ISP; arsitektur memakai *waterfall fallback*, *retry*, dan *cache* lokal.
4. **Pemisahan Hak Akses (*Privilege Isolation*):** UI React berjalan di renderer ter-sandbox (`contextIsolation: true`, `nodeIntegration: false`) dan hanya mengakses OS, filesystem, atau DPAPI lewat kontrak `preload.js`.

---

## 2. Diagram Konteks Sistem (C4 Level 1)

```mermaid
flowchart LR
    USER["Pemain PC / Controller User"]
    GAME["Game & Emulator Lokal (Windows Process / URI)"]

    GC["GameContainer v2.0.0 (Electron Desktop + Overlay)"]

    WIN["Windows OS (Registry, PowerShell CIM, DPAPI, XInput)"]
    META["Layanan Metadata & Media (IGDB/Twitch, Steam, RAWG, Wikipedia, SGDB, YouTube)"]
    WIKI["Sumber Pengetahuan Game (Aqiu384 GitHub, Fandom API, PCGamingWiki, Wikipedia)"]
    LLM["Penyedia Model AI (Gemini, OpenAI, OpenRouter, Groq, DeepSeek, Claude, Ollama, LM Studio)"]
    CAT["Katalog & Unduhan (FreeToGame, Steam Store, BYOS JSON Feeds)"]

    USER -->|"Mouse / Keyboard / Gamepad / Ctrl+Shift+A"| GC
    GC -->|"Spawn .exe / Open URI / Read Config & Logs"| GAME
    GC -->|"Hardware Query, Gamepad Home Wake, DPAPI Encrypt"| WIN
    GC -->|"HTTPS REST Metadata, Cover, Trailer"| META
    GC -->|"HTTPS JSON/MediaWiki API"| WIKI
    GC -->|"SSE Streaming / Vision Multimodal"| LLM
    GC -->|"HTTPS Catalog & Resumable Download"| CAT
```

---

## 3. Arsitektur Multi-Proses & Kontainer (C4 Level 2)

GameContainer terdiri dari **5 batas proses runtime**:

```mermaid
flowchart TD
    subgraph MAIN["Electron Main Process (Node.js CommonJS - electron/main.js)"]
        IPC["IPC Router (68 invoke handlers & 11 event push)"]
        STORE["Store & DPAPI (store.js, aiStore.js)"]
        DISC["Scanner & Importers (scanner.js, importers.js, covers.js)"]
        RUN["Process Launcher & Monitor (launcher.js)"]
        AI["AI Orchestrator & Tools (aiClient.js, gameTools.js, personaData.js, webKnowledge.js)"]
        OPT["Hardware Profiler & Optimizer (hardwareProfile.js, gameOptimizer.js)"]
        PROT["Custom Protocol gamecover:// & YouTube Referer webRequest"]
    end

    subgraph PRE["Preload Sandbox Bridge (electron/preload.js)"]
        BRIDGE["contextBridge.exposeInMainWorld('api')"]
    end

    subgraph RENDER["Main Renderer Window (React 19 + Vite - 1320x840)"]
        APP["App.jsx (Desktop, Detail, Big Picture, Downloads, Settings)"]
        SFX["WebGLAuroraCanvas, TrailerBackdrop, Gamepad & PowerSuspend"]
    end

    subgraph OVL["In-Game Overlay Window (?mode=overlay, Transparent Screen-Saver)"]
        OVLUI["InGameAiOverlay.jsx (188x44 Pill <-> 440x680 Drawer)"]
    end

    subgraph OSPROC["Windows Child Helper Processes"]
        PSHW["gamepad-home-watcher.ps1 (XInput Ordinal #100 & DirectInput Polling)"]
        PSHW2["PowerShell CIM & Registry Query (hardwareProfile & VersionInfo)"]
        TASK["tasklist.exe Process Poller & desktopCapturer"]
    end

    RENDER <-->|"IPC Invoke / Subscribe"| BRIDGE
    OVL <-->|"IPC Invoke / Subscribe"| BRIDGE
    BRIDGE <-->|"ipcRenderer <-> ipcMain"| IPC
    MAIN --> STORE & DISC & RUN & AI & OPT & PROT
    RUN --> TASK
    MAIN --> PSHW
    OPT & DISC --> PSHW2
```

### Tanggung Jawab per Kontainer Proses
| Proses | Mode Sandbox | Tanggung Jawab Kunci |
| --- | --- | --- |
| **Main Process** | Full Node.js & Electron API | Manajemen jendela (`mainWindow`, `overlayWindow`), Tray, Global Shortcuts, Protokol `gamecover://`, DPAPI enkripsi, spawning child process, I/O file lokal, fetch API eksternal & streaming LLM. |
| **Preload Script** | `contextIsolation: true` | Menjembatani API aman `window.api` ke renderer tanpa membocorkan `ipcRenderer`, `fs`, atau `child_process` langsung. |
| **Main Renderer** | `sandbox: true`, `nodeIntegration: false` | Seluruh antarmuka launcher (Desktop, Detail, Big Picture, Modals, AI Drawer, Optimizer Modal), WebGL2 Aurora, Audio Synth, dan Gamepad API polling. |
| **Overlay Renderer** | `sandbox: true`, frameless transparent | Jendela independen `?mode=overlay` yang selalu di atas (`screen-saver`), tidak mencuri fokus saat *collapsed*, menampilkan chat AI + *capture* layar selama game offline berjalan. |
| **Child Helpers** | Windows Native Subprocess | `gamepad-home-watcher.ps1` (memantau tombol Home dari tray), PowerShell CIM/Registry (spesifikasi hardware & PE VersionInfo), dan `tasklist` (pelacakan handoff `.exe`). |

---

## 4. Arsitektur Keamanan (*Security Architecture*)

| Lapisan Keamanan | Mekanisme Implementasi | Ancaman yang Dimitigasi |
| --- | --- | --- |
| **Renderer Isolation** | `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` pada `mainWindow` dan `overlayWindow`. | Eksekusi kode Node.js sembarang bila terjadi XSS pada konten teks game/wiki. |
| **DPAPI Secret Storage** | `aiApiKey` dienkripsi ke `aiApiKeyEnc` memakai `electron.safeStorage.encryptString` (Windows DPAPI). | Pembacaan *plaintext* kunci API AI dari file `settings.json`. |
| **Launch URI & Download Guard** | `ALLOWED_URI_PROTOCOLS` (whitelist `steam:`, `com.epicgames.launcher:`, `riotclient:`, `uplay:`, `https:`, dll.) dan `ALLOWED_DOWNLOAD_PROTOCOLS` (`http:`, `https:`). | Peluncuran skema berbahaya (`file:///calc.exe`, `javascript:`, `cmd://`). |
| **Cover Path Traversal Guard** | `resolveSafeCoverPath()` menolak `/`, `\`, `..`, `%2F`, byte null, dan memastikan path berakhir di dalam `userData/covers/`. | Pembacaan file OS sembarang melalui URL `gamecover://media/...`. |
| **AI File Tool Sandbox** | `gameTools.js` hanya membaca (*read-only*), memblokir `\Windows\`, `\System32\`, `.ssh\`, data browser, dan membatasi pencarian ke `allowedRoots` folder game/save. | Kebocoran kredensial OS atau perusakan file oleh AI. |
| **Optimizer Write Guard & Anti-Cheat** | `isSafeConfigFilePath()` + blokir penulisan dalam `installDir` bila `antiCheatProtected === true` + batas ukuran 2 MB + wajib `.bak` sebelum tulis. | Rusaknya sistem Windows, corrupt file biner, atau ban akun oleh Anti-Cheat. |
| **SSRF Wiki Allowlist** | `webKnowledge.js` hanya mengizinkan HTTPS ke host terpercaya (`fandom.com`, `wikipedia.org`, `pcgamingwiki.com`, `game8.co`, `mariowiki.com`, `paradoxwikis.com`) & menolak IP privat (`127.*`, `10.*`, `192.168.*`). | Serangan SSRF ke layanan jaringan lokal. |
| **Non-Invasive Overlay** | Jendela OS `BrowserWindow` terpisah tanpa DLL hook/memory injection, otomatis mati pada game terdeteksi online/anti-cheat (`isOnlineOrAntiCheatGame`). | Deteksi keliru (*false-positive*) oleh Vanguard, EAC, BattlEye, Ricochet. |

---

## 5. Architecture Decision Records (ADR)

| ADR | Keputusan Arsitektur | Pertimbangan & Alasan |
| --- | --- | --- |
| **ADR-01** | **Electron `38` (CommonJS) + React `19` + Tailwind v4 tanpa backend terpisah** | Meminimalkan kompleksitas instalasi Windows (`npm run dist` menghasilkan satu `.exe`), memanfaatkan akses penuh ke Windows DPAPI, PowerShell, dan `desktopCapturer`. |
| **ADR-02** | **Persistensi JSON Atomik (`writeJsonAtomic`) dibanding SQLite native** | Menghindari kompilasi native C++ (`node-gyp`/`better-sqlite3`) saat membangun installer Windows; library game (<1000 item) mudah diekspor/diedit/dibaca manusia sebagai JSON. |
| **ADR-03** | **Pinning `app.setPath('userData', ...)` ke `%APPDATA%\game-container`** | Menjamin keseragaman lokasi database lokal antara mode `npm start` (dev) dan paket terinstal NSIS (`GameContainer.exe`) sehingga pustaka tidak hilang saat pindah ke versi rilis. |
| **ADR-04** | **Hybrid Agentic AI (`gc-tool` + Data Deterministik Aqiu384/Wiki) dibanding Prompt Murni** | Mengatasi halusinasi LLM pada kalkulasi resep Persona & isi folder lokal; AI membaca bukti nyata terlebih dahulu lalu merangkum dengan singkat dan dapat dikonfirmasi via `gc-action`. |
| **ADR-05** | **Overlay Terpisah Berstatus `screen-saver` Non-Focusable saat Collapsed** | Menghindari injeksi DirectX ke game. Saat berbentuk pill `188×44`, `setFocusable(false)` & `showInactive()` mencegah game keluar dari mode *borderless fullscreen* atau kehilangan fokus kontrol. |
| **ADR-06** | **Asar-Unpack untuk `gamepad-home-watcher.ps1` + XInput Ordinal `#100`** | Skrip PowerShell eksternal tidak bisa dieksekusi langsung dari dalam arsip `app.asar` oleh `powershell.exe -File`; membuka kemasannya di `app.asar.unpacked` menyelesaikan kegagalan di build rilis. |
| **ADR-07** | **Injeksi Header `Referer` untuk YouTube Embed di Origin `file://`** | Pembatasan pemutar YouTube memicu Error 153 ketika iframe dimuat dari `file://dist/index.html` atau `localhost`; rewriting `Referer: https://www.youtube-nocookie.com/` di level `webRequest` menyelesaikannya secara transparan. |
