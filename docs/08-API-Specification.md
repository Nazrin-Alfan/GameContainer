# 08 — API Specification

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-08` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Cakupan** | 68 IPC Invoke Channels, 11 IPC Event Channels, Custom Protocol `gamecover://`, External APIs, & 4 Protokol AI + Wire Format `gc-tool`/`gc-action` |

---

## Bagian A — Internal Electron IPC API (`window.api` ↔ `ipcMain.handle`)

Seluruh metode di bawah diekspos melalui `contextBridge` pada `electron/preload.js` dan diuji kesesuaian 100% dengan `electron/main.js` oleh `test/static-integrity.test.mjs`.

### A.1 Window & System Telemetry (7 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `minimize()` | `window:minimize` | — | `void` |
| `toggleMaximize()` | `window:toggleMaximize` | — | `boolean` (status maximize baru) |
| `close()` | `window:close` | — | `void` (hide ke tray bila `runInBackground`) |
| `setFullscreen(flag)` | `window:setFullscreen` | `flag: boolean` | `boolean` |
| `getWindowState()` | `window:getState` | — | `{ isMaximized: boolean, isFullScreen: boolean }` |
| `quitApp()` | `app:quit` | — | `void` |
| `getSystemTelemetry()` | `system:getTelemetry` | — | `{ cpuPercent, ramUsedGb, ramTotalGb, ramPercent, onBattery }` |

### A.2 Library & Multi-Launcher Importers (15 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `loadGames()` | `library:load` | — | `Game[]` |
| `pruneMissingGames()` | `library:pruneMissing` | — | `{ games, removedCount, removedNames }` |
| `saveGame(game)` | `library:saveGame` | `Partial<Game>` | `{ games, game }` |
| `deleteGame(gameId)` | `library:deleteGame` | `gameId: string` | `Game[]` |
| `scanFolder(folderPath)` | `library:scanFolder` | `folderPath?: string` | `{ games, addedCount, skippedCount, removedCount, error? }` |
| `addSingleFile()` | `library:addSingleFile` | — (File Dialog) | `{ canceled?, games, game?, error? }` |
| `importSteam()` | `library:importSteam` | — | `{ games, addedCount, skippedCount, removedCount, error? }` |
| `importEpic()` | `library:importEpic` | — | `{ games, addedCount, skippedCount, removedCount, error? }` |
| `importRiot()` | `library:importRiot` | — | `{ games, addedCount, skippedCount, removedCount, error? }` |
| `importRockstar()` | `library:importRockstar` | — | `{ games, addedCount, skippedCount, removedCount, error? }` |
| `importUbisoft()` | `library:importUbisoft` | — | `{ games, addedCount, skippedCount, removedCount, error? }` |
| `importGog()` | `library:importGog` | — | `{ games, addedCount, skippedCount, removedCount, error? }` |
| `scanEmulator(profile)` | `library:scanEmulator` | `EmulatorProfile` | `{ games, addedCount, skippedCount, removedCount, error? }` |
| `exportJson()` | `library:exportJson` | — | `{ canceled, count?, filePath? }` |
| `importJson()` | `library:importJson` | — | `{ canceled, games, addedCount?, skippedCount?, error? }` |

### A.3 Game Actions (5 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `launchGame(gameId)` | `game:launch` | `gameId: string` | `{ success: boolean, error?: string }` |
| `openGameFolder(gameId)` | `game:openFolder` | `gameId: string` | `{ success: boolean, error?: string }` |
| `refreshMetadata(gameId)` | `game:refreshMetadata` | `gameId: string` | `{ success, game?, games?, error? }` |
| `ensureTrailer(gameId)` | `game:ensureTrailer` | `gameId: string` | `{ trailerUrl, game?, games? }` |
| `refreshAllMetadata()` | `library:refreshAllMetadata` | — | `{ games, updatedCount, totalChecked }` |

### A.4 Covers & Metadata Picker (5 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `searchCovers(params)` | `cover:search` | `{ query, type }` | `Array<{ url, thumb, source, label }>` |
| `searchMetadataCandidates(params)` | `metadata:searchCandidates` | `{ query }` | `Array<Candidate>` (IGDB/Steam/RAWG/Wikipedia) |
| `fetchMetadataByCandidate(params)` | `metadata:fetchByCandidate` | `{ candidate }` | `{ matchedName, cover, hero, logo, metadata }` |
| `pickLocalCover(target)` | `cover:pickLocal` | `'cover' \| 'hero' \| 'logo'` | `string \| null` (`gamecover://media/...`) |
| `cacheCoverUrl(params)` | `cover:cacheUrl` | `{ url, target }` | `string \| null` |

### A.5 Settings & Native Dialogs (5 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `loadSettings()` | `settings:load` | — | `Settings` (dengan `aiApiKey` hasil dekripsi DPAPI di memory) |
| `saveSettings(partial)` | `settings:save` | `Partial<Settings>` | `Settings` tersimpan & tersinkron ke tray/watcher/overlay |
| `testIgdbConnection(creds)` | `settings:testIgdb` | `{ clientId, clientSecret }` | `{ ok: boolean, message?, error? }` |
| `pickFolder()` | `dialog:pickFolder` | — | `string \| null` |
| `pickExecutable()` | `dialog:pickExecutable` | — | `string \| null` |

### A.6 Catalog & Custom BYOS Sources (7 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `getFreeToGameCatalog(forceRefresh)` | `catalog:freeToGame` | `forceRefresh?: boolean` | `{ items, error? }` |
| `searchSteamStoreCatalog(query)` | `catalog:searchSteam` | `query: string` | `{ items, error? }` |
| `previewGameMetadata(title)` | `catalog:previewMetadata` | `title: string` | `{ description, genres, trailerUrl, screenshots }` |
| `listCustomSources()` | `sources:list` | — | `CustomSource[]` |
| `addCustomSource(feedUrl)` | `sources:add` | `feedUrl: string` | `{ sources, source?, items?, error? }` |
| `refreshCustomSource(sourceId)` | `sources:refresh` | `sourceId: string` | `{ sources, source?, items?, error? }` |
| `removeCustomSource(sourceId)` | `sources:remove` | `sourceId: string` | `{ sources }` |

### A.7 Download Manager (9 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `listDownloads()` | `downloads:list` | — | `DownloadItem[]` |
| `startDownload(params)` | `downloads:start` | `{ title, url, destFolder, autoAddToLibrary, ... }` | `{ success, item?, error? }` |
| `pauseDownload(id)` | `downloads:pause` | `id: string` | `{ success }` |
| `resumeDownload(id)` | `downloads:resume` | `id: string` | `{ success, item?, error? }` |
| `cancelDownload(id)` | `downloads:cancel` | `id: string` | `{ success }` |
| `removeDownload(id)` | `downloads:remove` | `id: string` | `{ downloads }` |
| `openDownloadFolder(id)` | `downloads:openFolder` | `id: string` | `{ success, error? }` |
| `scanDownloadToLibrary(id)` | `downloads:scanToLibrary` | `id: string` | `{ addedCount, skippedCount?, games, error? }` |
| `openExternalUrl(url)` | `downloads:openExternal` | `url: string` | `{ success, error? }` |

### A.8 Hardware Profiler, AI Companion & Smart Optimizer (12 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `getHardwareProfile(forceRefresh)` | `system:getHardwareProfile` | `forceRefresh?: boolean` | `HardwareProfile` |
| `aiTestConnection(cfg)` | `ai:testConnection` | `Partial<AiSettings>` | `{ ok: boolean, message?, error? }` |
| `aiListModels(cfg)` | `ai:listModels` | `Partial<AiSettings>` | `{ ok: boolean, models: string[], error? }` |
| `aiLoadChat(gameId)` | `ai:loadChat` | `gameId: string` | `AiMessage[]` |
| `aiClearChat(gameId)` | `ai:clearChat` | `gameId: string` | `[]` |
| `aiAbort(requestId)` | `ai:abort` | `requestId: string` | `boolean` |
| `aiCaptureScreen()` | `ai:captureScreen` | — | `{ ok, mimeType, width, height, base64, dataUrl, capturedAt }` |
| `aiSendMessage(payload)` | `ai:sendMessage` | `{ requestId?, gameId, prompt, imageBase64?, spoilerFree?, hintLevel?, includeOptimizer? }` | `{ ok, requestId, messages?, assistantMessage?, error? }` |
| `aiApplyAction(action)` | `ai:applyAction` | `GcActionPayload` | `{ ok, games?, game?, backup?, diffs?, message?, error? }` |
| `optimizerScanGame(gameId)` | `optimizer:scanGame` | `gameId: string` | `OptimizerScanContext \| null` |
| `optimizerListBackups(gameId)` | `optimizer:listBackups` | `gameId?: string` | `OptimizerBackup[]` |
| `optimizerRollback(backupId)` | `optimizer:rollback` | `backupId: string` | `{ ok, message?, backups?, error? }` |

### A.9 In-Game AI Overlay (3 Metode)
| Method (`window.api.*`) | IPC Channel | Input | Output |
| --- | --- | --- | --- |
| `overlayGetState()` | `overlay:getState` | — | `{ expanded: boolean, game: Game \| null, capture: ScreenCapture \| null }` |
| `overlaySetExpanded(opts)` | `overlay:setExpanded` | `{ expanded: boolean, captureScreen?: boolean }` | `{ expanded, game, capture }` |
| `overlayOpenSettings()` | `overlay:openSettings` | — | `true` (menutup/collapse overlay, fokus ke `mainWindow` tab AI) |

### A.10 IPC Event Push Channels (11 Channels)
| Subscriber (`window.api.on*`) | Event Channel | Payload |
| --- | --- | --- |
| `onWindowStateChanged(cb)` | `window-state-changed` | `{ isMaximized, isFullScreen }` |
| `onGameStatusChanged(cb)` | `game-status-changed` | `{ id, running, addedMinutes?, lastPlayedAt }` |
| `onImportProgress(cb)` | `import-progress` | `{ stage, phase, current, total, label, detail, foundCount } \| null` |
| `onWindowVisibilityChanged(cb)` | `window-visibility-changed` | `{ visible, focused }` |
| `onControllerHomePressed(cb)` | `controller-home-pressed` | `{ openBigPicture: boolean }` |
| `onDownloadProgress(cb)` | `download-progress` | `DownloadItem` |
| `onLibraryUpdated(cb)` | `library-updated` | `{ games, addedCount?, removedCount?, removedNames? }` |
| `onAiStreamEvent(cb)` | `ai-stream-event` | `{ requestId, chatKey, type: 'tool'\|'reset_stream'\|'delta'\|'done'\|'error', ... }` |
| `onAiQuickCapture(cb)` | `ai-quick-capture` | `{ ok, base64, dataUrl, width, height }` |
| `onOverlayStateChanged(cb)` | `overlay-state-changed` | `{ expanded, game, capture }` |
| `onOpenSettingsTab(cb)` | `open-settings-tab` | `'ai'` (string tab id) |

---

## Bagian B — Custom Protocol `gamecover://`

- **Format URI:** `gamecover://media/<filename>`
- **Hak Istimewa Skema:** `{ standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }` (didaftarkan sebelum `app.whenReady()`).
- **Resolusi Keamanan:** `resolveSafeCoverPath(getCoversDir(), rawName)` memastikan tidak ada traversal (`..`, `/`, `\`) dan menyajikan file via `net.fetch(pathToFileURL(safePath).href)` atau mengembalikan HTTP `404` / `400`.

---

## Bagian C — External REST & MediaWiki APIs

| Layanan Eksternal | Endpoint Utama | Auth | Peran di GameContainer |
| --- | --- | --- | --- |
| **Twitch OAuth2 & IGDB v4** | `https://id.twitch.tv/oauth2/token`<br>`https://api.igdb.com/v4/games` | Client ID + Client Secret (Bearer OAuth2 cache memory) | Box art (`t_cover_big_2x`), 1080p artwork (`t_1080p`), official YouTube `videos.video_id`, genre, rating, tanggal rilis. |
| **Steam Store API** | `store.steampowered.com/api/storesearch/`<br>`store.steampowered.com/api/appdetails` | Tanpa Key | Search judul (termasuk relaxed edition fallback), metadata, header, capsule, & `.mp4`/`.webm`/`.m3u8` movies. |
| **RAWG API** | `api.rawg.io/api/games` (+ `/movies`, `/screenshots`) | Optional `rawgApiKey` | Metadata pelengkap, screenshot & trailer apabila endpoint berbayar/movies tersedia. |
| **Wikipedia REST/API** | `en.wikipedia.org/w/api.php`<br>`en.wikipedia.org/api/rest_v1/page/summary/...` | Tanpa Key | Ringkasan deskripsi game & pencarian artikel wiki AI Companion. |
| **SteamGridDB & Google CSE** | API REST SteamGridDB & Google Custom Search | Key Opsional | Pencarian cover/hero/logo kustom di Edit Modal. |
| **YouTube Keyless Fallback** | `youtube.com/results`, `youtube.com/oembed`, `youtube-nocookie.com/embed/<id>` | Tanpa Key | Pencarian trailer resmi + verifikasi *embeddable* via `oembed` + pemutaran 16:9 dengan injeksi header `Referer`. |
| **FreeToGame** | `freetogame.com/api/games` | Tanpa Key | Katalog game gratis di `DownloadsView`. |
| **Aqiu384 GitHub Raw** | `raw.githubusercontent.com/aqiu384/megaten-fusion-tool/master/src/app/{p3r,p5}/data/*.json` | Tanpa Key | Dataset *demons*, *fusion-chart*, *special-recipes*, *enemies* untuk P3R & P5R (cache 30 hari). |
| **Fandom & PCGamingWiki** | `https://<wiki>.fandom.com/api.php`<br>`https://www.pcgamingwiki.com/w/api.php` | Tanpa Key | Pencarian & ekstrak artikel MediaWiki bersih oleh AI Companion (`search_game_wiki`, `read_wiki_page`). |

---

## Bagian D — Protokol LLM & Wire Format Agentic (`gc-tool` / `gc-action`)

### D.1 Empat Protokol LLM & 9 Preset Provider
| Protokol | Endpoint Request | Streaming Format | Preset yang Menggunakan |
| --- | --- | --- | --- |
| `gemini` | `POST {baseUrl}/models/{model}:streamGenerateContent?alt=sse&key={apiKey}` | SSE JSON (`candidates[0].content.parts[].text`) | Google Gemini (`gemini`) |
| `openai` | `POST {baseUrl}/chat/completions` (`stream: true`) | SSE JSON (`choices[0].delta.content`) | OpenAI, OpenRouter, Groq, DeepSeek, LM Studio, Custom URL |
| `anthropic` | `POST {baseUrl}/messages` (`stream: true`) | SSE (`type: content_block_delta`) | Anthropic Claude (`anthropic`) |
| `ollama` | `POST {baseUrl}/api/chat` (`stream: true`) | NDJSON per baris (`message.content`) | Ollama Lokal (`ollama`) |

### D.2 Skema Blok Tool (` ```gc-tool `)
AI dapat memanggil maksimal **3 blok per putaran** (maks 4 putaran per pesan user):
```json
{"tool": "persona_best_fusions", "game": "p3r", "owned": ["Orpheus", "Pixie", "Apsaras"], "playerLevel": 15, "targetElement": "Ice"}
{"tool": "persona_lookup", "game": "p3r", "name": "Jack Frost"}
{"tool": "persona_enemy_lookup", "game": "p3r", "query": "Full Moon"}
{"tool": "search_game_wiki", "query": "weakness boss", "gameName": "Metaphor ReFantazio"}
{"tool": "read_wiki_page", "url": "https://megamitensei.fandom.com/wiki/...", "sectionQuery": "weakness"}
{"tool": "list_dir", "path": "D:\\Games\\Persona 3 Reload"}
{"tool": "find_files", "root": "D:\\Games\\Persona 3 Reload", "pattern": ".ini"}
{"tool": "read_file", "path": "D:\\Games\\...\\GameUserSettings.ini", "startLine": 1, "maxLines": 120}
{"tool": "search_in_files", "root": "D:\\Games\\...", "query": "ShadowQuality"}
```

### D.3 Skema Blok Aksi Konfirmasi 1-Klik (` ```gc-action `)
Diekstrak oleh `extractAiActionProposals()` dan dirender sebagai tombol konfirmasi oleh UI:
```json
{"type": "update_launch_args", "gameId": "<uuid>", "launchArgs": "-dx12 -novid", "reason": "..."}
{"type": "update_process_name", "gameId": "<uuid>", "processName": "Game-Win64-Shipping.exe", "reason": "..."}
{"type": "update_game_path", "gameId": "<uuid>", "path": "D:\\...\\Game.exe", "installDir": "D:\\...", "reason": "..."}
{"type": "patch_config", "gameId": "<uuid>", "filePath": "<exact path>", "reason": "...", "changes": [{"section": "ScalabilityGroups", "key": "sg.ShadowQuality", "value": "2"}]}
{"type": "recommend_games", "reason": "...", "gameIds": ["<uuid1>", "<uuid2>"]}
```


---

## 6. Decomp & Recomp Hub, ROM Indexer, Mod Manager & Runtime APIs

| Domain | IPC Channel (`ipcMain.handle`) | Method `window.api` | Ringkasan Payload & Output |
| :--- | :--- | :--- | :--- |
| **Katalog Port** | `decomp:getCatalog`, `decomp:refreshCatalog`, `decomp:inspectRepo` | `getDecompCatalog`, `refreshDecompCatalog`, `inspectDecompRepo` | Mengambil katalog hybrid (`github-feed` / fallback live komunitas / cache lokal) + hasil pencocokan `romMatches`. |
| **AI & Heuristic Planner** | `decomp:analyzeRepo` | `analyzeDecompRepo` | Mengambil snapshot forge (GitHub/GitLab/Codeberg), menyusun setup plan heuristik/AI tervalidasi, dan *auto-match* ROM lokal. |
| **Setup & Rollback** | `decomp:installPort`, `decomp:cancelInstall`, `decomp:checkUpdates`, `decomp:listVersions`, `decomp:rollbackVersion`, `decomp:getManifest` | `installDecompPort`, `cancelDecompInstall`, `checkDecompUpdates`, `listDecompVersions`, `rollbackDecompVersion`, `getDecompPortManifest` | Pipeline download -> SHA-256 -> ekstrak arsip (`7zip-bin`) -> salin ROM legal -> tulis `unrendered-port.json` -> daftarkan ke Library (`source: 'recomp'`). |
| **Importer Decomp Buddy** | `library:importDecompBuddy` | `importDecompBuddy` | Membaca instalasi Decomp Buddy lokal (`decomp-buddy.json`) secara *read-only* dan mendaftarkan ke Library tanpa duplikasi. |
| **ROM Verifier & Indexer** | `rom:getStatus`, `rom:setFolders`, `rom:scan`, `rom:cancelScan`, `rom:verifyFile`, `rom:pickFile` | `getRomIndexStatus`, `setRomFolders`, `scanRomLibrary`, `cancelRomScan`, `verifyRomFile`, `pickRomFile` | Pemindaian inkremental folder ROM (`size` + `mtimeMs`), identifikasi header N64/GBA/NDS/NES/GC/Wii/PS1, dan hashing streaming SHA1/CRC32. |
| **Mod & Texture Manager** | `mods:list`, `mods:toggle`, `mods:reorder`, `mods:checkConflicts`, `mods:browseRemote`, `mods:installRemote`, `mods:addLocal` | `listGameMods`, `toggleGameMod`, `reorderGameMods`, `checkModConflicts`, `browseRemoteMods`, `installRemoteMod`, `addLocalGameMod` | Manajemen mod lokal (aktif/nonaktif, prefix prioritas `001_`, deteksi konflik internal arsip) & jelajah/pasang dari GameBanana dan Thunderstore. |
| **Windows Runtimes & Saves** | `runtimes:checkGame`, `runtimes:install`, `saves:listBackups`, `saves:createBackup`, `saves:restoreBackup` | `checkGameRuntimes`, `installWindowsRuntimes`, `listSaveBackups`, `createSaveBackup`, `restoreSaveBackup` | Deteksi DLL import (VC++, DirectX, .NET 8), installer resmi Microsoft, serta backup & restore save `.zip` di `Saves Backup/`. |

### Event Channels (`webContents.send`)
- `decomp-setup-progress` (`window.api.onDecompSetupProgress`) — progress download, verifikasi SHA-256, ekstraksi, dan registrasi port.
- `rom-scan-progress` (`window.api.onRomScanProgress`) — progress indeks koleksi ROM.
- `mods-install-progress` (`window.api.onModsInstallProgress`) — progress unduhan mod remote.
