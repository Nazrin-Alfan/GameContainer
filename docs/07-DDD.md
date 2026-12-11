# 07 — Database Design Document (DDD)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-07` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Model Persistensi** | Local-First File-Based JSON Store + Asset Binary Cache (`%APPDATA%\game-container\`) |

---

## 1. Strategi & Lokasi Penyimpanan

Aplikasi mematok direktori `userData` pada `app.setPath('userData', path.join(app.getPath('appData'), 'game-container'))` (`electron/main.js`) sehingga lokasi penyimpanan di Windows selalu konsisten di **`%APPDATA%\game-container\`** baik pada mode pengembangan maupun paket NSIS.

| Path Relatif di `userData` | Pengelola | Fungsi & TTL |
| --- | --- | --- |
| `game-list.json` | `store.js` | Pustaka seluruh entri game pengguna, playtime, metadata, dan preferensi per game. |
| `settings.json` | `store.js` | Pengaturan global launcher, emulator profiles, pengaturan AI, serta kunci API (`aiApiKeyEnc` terenkripsi DPAPI). |
| `downloads.json` | `store.js` | Status antrean unduhan aktif, jeda (*paused*), dan riwayat selesai. |
| `custom-sources.json` | `store.js` | Daftar feed JSON kustom (*Bring Your Own Source* / BYOS). |
| `hardware-profile.json` | `hardwareProfile.js` | Cache profil hardware PC (TTL 24 jam; hanya ditulis bila GPU valid terdeteksi). |
| `optimizer-backups.json` | `gameOptimizer.js` | Indeks riwayat 100 patch konfigurasi terbaru beserta metadata diff & status rollback. |
| `optimizer-backups/*.bak` | `gameOptimizer.js` | Salinan mentah file `.ini`/`.json` sebelum di-patch untuk pemulihan 1-klik. |
| `ai-chats/<gameId>.json` | `aiStore.js` | Histori percakapan AI per game (maks 40 pesan terakhir, tanpa menyimpan string base64 gambar). |
| `covers/*` | `covers.js` | Cache artwork lokal (cover, hero, logo) yang dilayani via protokol `gamecover://media/<filename>`. |
| `game-data/{p3r,p5r}/*.json` | `personaData.js` | Cache lokal 4 dataset Aqiu384 (`demons`, `chart`, `specials`, `enemies`) dengan TTL 30 hari. |

---

## 2. Diagram Entitas & Relasi Logis (*ER Diagram*)

```mermaid
erDiagram
    SETTINGS ||--o{ EMULATOR_PROFILE : "contains"
    GAME ||--|| GAME_METADATA : "embeds"
    GAME ||--o| AI_CHAT_THREAD : "has_history"
    GAME ||--o{ OPTIMIZER_BACKUP : "tracks_patches"
    AI_CHAT_THREAD ||--|{ AI_MESSAGE : "stores_up_to_40"
    CUSTOM_SOURCE ||--o{ DOWNLOAD_ITEM : "spawns_byos"
    GAME }o--o| HARDWARE_PROFILE : "evaluated_against"
    GAME }o--o| PERSONA_DATASET : "queries_p3r_p5r"

    GAME {
        string id PK
        string name
        string path
        string launchType
        string launchUri
        string launchArgs
        string installDir
        string processName
        string romPath
        string source
        string externalId
        string cover
        string hero
        string logo
        boolean favorite
        boolean disableAiOverlay
        int playtimeMinutes
        string lastPlayedAt
        string addedAt
    }

    GAME_METADATA {
        string[] genres
        number rating
        string released
        string description
        string[] screenshots
        string trailerUrl
    }

    SETTINGS {
        string aiProvider
        string aiProtocol
        string aiBaseUrl
        string aiModel
        string aiApiKeyEnc
        boolean aiSpoilerFree
        boolean aiGoogleSearch
        boolean inGameAiOverlay
        number aiTemperature
        string launchBehavior
        string themePreset
        boolean launchOnStartup
        boolean runInBackground
        boolean controllerHomeWake
        boolean openBigPictureOnHome
        int attractModeMinutes
    }

    EMULATOR_PROFILE {
        string id PK
        string name
        string executablePath
        string romsFolder
        string argsTemplate
        string extensions
    }

    DOWNLOAD_ITEM {
        string id PK
        string title
        string url
        string destFolder
        string filePath
        string status
        number receivedBytes
        number totalBytes
        boolean autoAddToLibrary
    }

    CUSTOM_SOURCE {
        string id PK
        string title
        string url
        string fetchedAt
        int itemCount
    }

    HARDWARE_PROFILE {
        number collectedAt
        string osVersion
        string cpuName
        int physicalCores
        int logicalCores
        number ramTotalGb
        int ramSpeedMhz
        boolean isLaptop
        object primaryGpu
        object primaryDisplay
    }

    OPTIMIZER_BACKUP {
        string id PK
        string gameId FK
        string gameName
        string filePath
        string backupPath
        string reason
        json diffs
        string createdAt
        boolean restored
    }

    AI_CHAT_THREAD {
        string gameId PK
    }

    AI_MESSAGE {
        string id PK
        string role
        string content
        json proposals
        boolean hasScreenCapture
        string createdAt
    }

    PERSONA_DATASET {
        string gameKey PK
        json demons
        json chart
        json specials
        json enemies
    }
```

---

## 3. Kamus Data & Skema JSON Lengkap

### 3.1 `game-list.json` (Array of `Game`)
Setiap elemen dinormalisasi oleh `migrateGameEntry()` (`electron/utils.js`):

| Field | Tipe | Default | Keterangan |
| --- | --- | --- | --- |
| `id` | `string` (UUID) | `crypto.randomUUID()` | Identitas unik entri game. |
| `name` | `string` | Nama basename / `'Untitled Game'` | Judul tampilan game. |
| `path` | `string` | `""` | Path file `.exe` atau executable emulator. |
| `launchType` | `'exe' \| 'uri'` | `'exe'` (atau `'uri'` jika `launchUri` ada & `path` kosong) | Mekanisme peluncuran. |
| `launchUri` | `string` | `""` | URI launcher (`steam://rungameid/...`, `com.epicgames.launcher://...`, dll.). |
| `launchArgs` | `string` | `""` | Argumen baris perintah saat `spawn`. |
| `installDir` | `string` | `dirname(path)` | Direktori kerja (`cwd`) dan akar inspeksi Optimizer/AI. |
| `processName` | `string` | `basename(path)` jika `.exe` | Nama proses target untuk *child handoff* & pelacakan playtime. |
| `romPath` | `string` | `""` | Path file ROM apabila `source === 'emulator'`. |
| `source` | `enum` | `'manual'` | Nilai valid: `manual`, `scan`, `steam`, `epic`, `riot`, `rockstar`, `ubisoft`, `gog`, `emulator`, `recomp`. |
| `externalId` | `string` | `""` | AppID / kode unik dari platform asal (mis. Steam AppID `"1245620"`). |
| `icon` | `string` | `""` | Data URL ikon `.exe` atau ikon fallback. |
| `cover` | `string` | `""` | URL `gamecover://media/...` (nilai lama `assets/default-cover.jpg` dibersihkan otomatis). |
| `hero` | `string` | `""` | Artwork banner lebar. |
| `logo` | `string` | `""` | Artwork logo transparan. |
| `favorite` | `boolean` | `false` | Penanda favorit pengguna. |
| `disableAiOverlay` | `boolean` | `false` | Mematikan In-Game AI Overlay khusus game ini. |
| `tags` | `string[]` | `[]` | Array tag unik tanpa duplikat. |
| `playtimeMinutes` | `number` | `0` | Akumulasi menit bermain (dibulatkan integer ≥ 0). |
| `lastPlayedAt` | `string \| null` | `null` | Timestamp ISO 8601 sesi terakhir. |
| `metadata` | `object` | Lihat di bawah | `{ genres: string[], rating: number|null, released: string, description: string, screenshots: string[] (maks 6), trailerUrl: string }`. |
| `addedAt` | `string` | ISO `now()` | Timestamp saat pertama ditambahkan. |

### 3.2 `settings.json` (`DEFAULT_SETTINGS` — 33 Field)
| Kategori | Field & Tipe | Nilai Default | Validasi di `saveSettings()` |
| --- | --- | --- | --- |
| **API Metadata** | `rawgApiKey`, `igdbClientId`, `igdbClientSecret`, `steamGridDbApiKey`, `googleApiKey`, `googleCx` (`string`) | `""` | Disimpan sebagai string. |
| **AI Companion** | `aiProvider` (`string`) | `'gemini'` | Non-empty, default `'gemini'`. |
| | `aiProtocol` (`'gemini' \| 'openai' \| 'anthropic' \| 'ollama'`) | `'gemini'` | Di-fallback ke `'openai'` bila tidak valid. |
| | `aiBaseUrl`, `aiModel`, `aiCustomHeaders` (`string`) | Gemini v1beta, `'gemini-2.5-flash'`, `""` | `.trim()`. |
| | `aiApiKey` (`string`), `aiApiKeyEnc` (`string`) | `""` | Jika DPAPI tersedia: plaintext ditulis ke `aiApiKeyEnc` (Base64) dan `aiApiKey` dikosongkan di disk. |
| | `aiSpoilerFree`, `aiGoogleSearch`, `inGameAiOverlay` (`boolean`) | `true` | Coerced boolean (`!== false`). |
| | `aiTemperature` (`number`) | `0.4` | Clamped `[0, 2]` (2 desimal). |
| **Perilaku Launch** | `launchBehavior` (`'minimize-restore' \| 'minimize-only' \| 'stay-open'`) | `'minimize-restore'` | Fallback ke `'minimize-restore'`. |
| | `launchOnStartup`, `runInBackground`, `controllerHomeWake`, `openBigPictureOnHome` (`boolean`) | `true` | Disinkronkan langsung ke Windows Login & Tray & PowerShell watcher. |
| | `autoBigPictureOnGamepad` (`boolean`) | `false` | Boolean. |
| **UI & Audio** | `themePreset` (`'obsidian-ps5' \| 'cyber-deck' \| 'frosted-glass'`) | `'obsidian-ps5'` | Validasi ke 3 nilai preset. |
| | `uiSounds`, `autoPlayTrailers`, `ambientSoundscape`, `gamepadHaptics` (`boolean`) | `true` | Boolean (`!== false`). |
| | `attractModeMinutes` (`number`) | `2` | Clamped integer `[0, 30]`. |
| **Direktori & Emu** | `defaultScanFolder`, `defaultDownloadFolder`, `steamPath` (`string`) | `""` | String path. |
| | `emulators` (`EmulatorProfile[]`) | `[]` | Normalisasi tiap profil `{ id, name, executablePath, romsFolder, argsTemplate, extensions }`. |

### 3.3 `ai-chats/<gameId>.json`
- Penamaan file aman: `raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'global'`.
- Hanya menyimpan maksimal **40 pesan terbaru** (`slice(-40)`).
- Gambar hasil `desktopCapturer` **tidak** disimpan ke JSON; hanya bendera boolean `hasScreenCapture: true/false` yang disimpan agar ukuran file tetap kecil.

### 3.4 `optimizer-backups.json`
- Menyimpan maksimal **100 riwayat** (`slice(0, 100)`) dalam urutan terbaru di indeks 0.
- Tiap record memiliki `id` (`bak-<timestamp>-<6char>`), `filePath`, `backupPath` menunjuk file `.bak`, array `diffs` (`{ section, key, before, after }`), `createdAt`, `restored`, dan `restoredAt`.

---

## 4. Integritas Data, Atomic Write & Deduplikasi

1. **Atomic Write (`writeJsonAtomic`):**
   - Menulis payload JSON (`indent: 2`) ke `<file>.tmp`, lalu memindahkan secara atomik via `fs.renameSync(tmpPath, filePath)` (dengan fallback penulisan langsung bila terjadi lock sementara).
2. **Kunci Deduplikasi Berjenjang (`getGameDedupeKeys`):**
   - `ext:<source>:<externalId>`
   - `rom:<normalizedRomPath>`
   - `path:<normalizedExePath>|args:<args>` (atau tanpa `|args:` jika argumen kosong)
   - `uri:<launchUri>`
   - Jika suatu kandidat memiliki minimal satu kunci yang sudah ada di `seen`, entri dilewati (`skippedCount++`).
3. **Pemasangan Drive Aman saat Pruning (`pruneMissingGames`):**
   - Sebelum menghapus entri karena file `.exe` tidak ditemukan, sistem memverifikasi apakah root drive (`D:\`, `E:\`) sedang ada/terpasang. Jika root drive tidak tersedia, game di drive tersebut **dipertahankan** agar koleksi pada HDD/SSD eksternal tidak terhapus saat kabel dilepas.
