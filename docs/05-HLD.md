# 05 — High-Level Design (HLD)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-05` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Produk** | GameContainer |

---

## 1. Dekomposisi Subsistem

Sistem dibagi menjadi **8 subsistem kohesif** yang berkomunikasi melalui event dan IPC terstruktur:

```mermaid
flowchart LR
    S1["1. Library & Discovery (store, scanner, importers)"]
    S2["2. Metadata & Media (covers, utils, gamecover://)"]
    S3["3. Launch & Session Tracker (launcher, telemetry)"]
    S4["4. Spatial UI & Input (App, BigPicture, Gamepad, PowerSuspend)"]
    S5["5. Catalog & Download Engine (catalog, downloader)"]
    S6["6. Agentic AI & Knowledge (aiClient, gameTools, personaData, webKnowledge)"]
    S7["7. Hardware & Safe Optimizer (hardwareProfile, gameOptimizer)"]
    S8["8. In-Game Overlay & Online Guard (main overlay, InGameAiOverlay)"]

    S1 -->|"Entri Game"| S2
    S2 -->|"Artwork & Trailer URL"| S4
    S5 -->|"Auto-Scan Folder"| S1
    S4 -->|"game:launch"| S3
    S3 -->|"Session Start / End"| S8
    S3 -->|"anyGameRunning"| S4
    S4 <-->|"ai:sendMessage / SSE"| S6
    S8 <-->|"ai:sendMessage / captureScreen"| S6
    S7 -->|"Hardware & Config Context"| S6
    S6 -->|"gc-action: patch_config / update_game_path"| S7
    S6 -->|"gc-action: update_launch_args / game_path"| S1
```

---

## 2. Alur End-to-End (*Sequence Diagrams*)

### 2.1 Alur 1 — Scan Folder / Import Multi-Launcher & Metadata Waterfall

```mermaid
sequenceDiagram
    actor U as "Pengguna"
    participant UI as "Renderer (App.jsx)"
    participant MAIN as "Main Process (main.js)"
    participant SCAN as "Scanner / Importers"
    participant META as "Covers Waterfall (covers.js)"
    participant STORE as "Store (game-list.json)"

    U->>UI: "Klik Scan Folder / Import Steam"
    UI->>MAIN: "invoke('library:scanFolder' / 'library:importSteam')"
    MAIN->>SCAN: "Ekstrak manifest VDF/ACF atau walkExeFilesAsync()"
    SCAN-->>MAIN: "Daftar kandidat + VersionInfo + pickBestExeCandidate()"
    loop "Concurrency 3 Worker + Emit import-progress"
        MAIN->>META: "fetchBestMetadataAndCovers(entry, settings)"
        META->>META: "Coba IGDB v4 (OAuth2) -> Steam -> RAWG -> Wikipedia"
        META->>META: "Bila trailer kosong -> fetchYouTubeOfficialTrailer() + oEmbed"
        META-->>MAIN: "Cache cover/hero/logo ke userData/covers/ (gamecover://)"
    end
    MAIN->>STORE: "pruneMissingGamesOnDisk() + deduplicateAndMerge() + writeJsonAtomic()"
    STORE-->>UI: "Return { games, addedCount, skippedCount, removedCount }"
```

### 2.2 Alur 2 — Game Launch, Power Suspend, In-Game Overlay & Online Guard

```mermaid
sequenceDiagram
    actor U as "Pengguna"
    participant UI as "Renderer (App.jsx)"
    participant MAIN as "Main (main.js)"
    participant LNC as "Launcher (launcher.js)"
    participant OVL as "Overlay Window"
    participant GAME as "Game Process (Windows)"

    U->>UI: "Klik Mainkan (Play)"
    UI->>MAIN: "invoke('game:launch', gameId)"
    MAIN->>LNC: "launchGame(game, settings)"
    LNC->>GAME: "spawn(game.path, args) atau shell.openExternal(uri)"
    LNC-->>UI: "emit 'game-status-changed' { running: true }"
    UI->>UI: "usePowerSuspend.isSuspended = true (Pause WebGL & Video)"
    MAIN->>MAIN: "Cek isGameEligibleForOverlay(game, settings)"
    alt "Offline Game & Overlay Aktif"
        MAIN->>OVL: "createOrShowInGameOverlay(expanded=false, 188x44 Pill)"
    else "Online / Anti-Cheat Game atau Dinonaktifkan"
        MAIN->>OVL: "destroyInGameOverlay() — Tidak tampil & hotkey diblokir"
    end
    opt "Launcher Wrapper Handoff (trackedExe berbeda)"
        LNC->>LNC: "Polling tasklist setiap 5 detik hingga game keluar"
    end
    GAME-->>LNC: "Proses Game Berhenti"
    LNC-->>MAIN: "onSessionEnd(addedMinutes, lastPlayedAt)"
    MAIN->>OVL: "destroyInGameOverlay() bila tidak ada game lain berjalan"
    MAIN-->>UI: "emit 'game-status-changed' { running: false } & Restore Window"
```

### 2.3 Alur 3 — AI Companion Agentic Tool Loop & Vision Screen Capture

```mermaid
sequenceDiagram
    actor U as "Pengguna"
    participant UI as "AI Drawer / In-Game Overlay"
    participant MAIN as "Main Process (main.js)"
    participant CAP as "screenCapture.js"
    participant AIC as "aiClient.js (LLM Stream)"
    participant TOOLS as "gameTools / personaData / webKnowledge"

    U->>UI: "Tekan Ctrl+Shift+A atau klik Lihat Layar / Kirim Pesan"
    opt "Mode Quick Capture"
        MAIN->>CAP: "capturePrimaryScreenJpeg() (1280x720 base64)"
        CAP-->>UI: "Tampilkan preview JPEG & buka input chat"
    end
    UI->>MAIN: "invoke('ai:sendMessage', { gameId, prompt, imageBase64, spoilerFree })"
    MAIN->>MAIN: "Rakit buildCompanionSystemPrompt(hardwareProfile, focusGame, allowedRoots)"
    MAIN->>AIC: "runAgenticAiChat(MAX_ROUNDS = 4)"
    loop "Putaran Tool Agentic (Maks 4 Putaran)"
        AIC->>AIC: "streamAiChat() (Gemini / OpenAI / Anthropic / Ollama)"
        alt "Output LLM mengandung blok gc-tool"
            AIC-->>UI: "emit 'ai-stream-event' { type: 'tool', status: 'running' }"
            AIC->>TOOLS: "executeGameTool() (persona_best_fusions / list_dir / search_game_wiki)"
            TOOLS-->>AIC: "Kembalikan hasil observasi nyata"
            AIC-->>UI: "emit 'ai-stream-event' { type: 'reset_stream' }"
        else "Jawaban Final Siap"
            AIC-->>UI: "Stream delta teks + parse blok gc-action"
        end
    end
    MAIN->>MAIN: "Simpan histori tanpa base64 ke userData/ai-chats/<gameId>.json"
    MAIN-->>UI: "emit 'ai-stream-event' { type: 'done', message }"
```

### 2.4 Alur 4 — Smart PC Hardware Profiling, Safe INI Patch & Rollback

```mermaid
sequenceDiagram
    actor U as "Pengguna"
    participant OPTM as "GameOptimizerModal"
    participant MAIN as "Main Process"
    participant HW as "hardwareProfile.js"
    participant OPT as "gameOptimizer.js"

    U->>OPTM: "Buka Smart Optimizer / Konfirmasi Kartu gc-action"
    OPTM->>MAIN: "invoke('optimizer:scanGame', gameId)"
    MAIN->>HW: "getHardwareProfile() (CIM + Registry 64-bit VRAM, cache 24j)"
    HW-->>MAIN: "Profil PC (CPU, RTX 3060 12GB, RAM, Display Hz, NVMe/SSD/HDD)"
    MAIN->>OPT: "scanGameOptimizationContext() (Deteksi Engine, Anti-Cheat, File .ini/.json)"
    OPT-->>OPTM: "Tampilkan Ringkasan PC, Engine & Daftar Config + Backup"
    U->>OPTM: "Konfirmasi Patch Config (patch_config)"
    OPT->>OPT: "Validasi isSafeConfigFilePath() + Anti-Cheat Guard"
    OPT->>OPT: "Salin file asli ke userData/optimizer-backups/*.bak & tulis patch atomik"
    OPT-->>OPTM: "Kembalikan { ok: true, diffs, backup }"
    opt "Game Bermasalah Setelah Patch"
        U->>OPTM: "Klik Rollback Backup"
        OPTM->>MAIN: "invoke('optimizer:rollback', backupId)"
        MAIN->>OPT: "Tulis ulang file asli dari .bak & tandai restored: true"
    end
```

### 2.5 Alur 5 — Controller Home Wake ke Big Picture Mode

```mermaid
sequenceDiagram
    actor U as "Pemain di Sofa"
    participant PSHW as "gamepad-home-watcher.ps1"
    participant GPW as "gamepadWatcher.js"
    participant MAIN as "main.js"
    participant UI as "App.jsx (BigPictureView)"

    Note over MAIN,PSHW: "GameContainer minimalkan/sembunyi di System Tray"
    U->>PSHW: "Tekan Tombol Home/Guide (XInput Ordinal #100 / DirectInput)"
    PSHW->>GPW: "stdout: 'HOME_PRESSED'"
    GPW->>MAIN: "Callback onHomePressed()"
    MAIN->>MAIN: "bringWindowToFront({ enterBigPicture: settings.openBigPictureOnHome })"
    MAIN-->>UI: "emit 'controller-home-pressed' { openBigPicture: true }"
    UI->>UI: "Aktifkan BigPictureView & fokus pada kartu terakhir dimainkan"
```
