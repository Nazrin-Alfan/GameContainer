# 13 — Operations Runbook

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-13` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Lingkup** | Operasional Harian, Lokasi Aset Operasional, *Troubleshooting Playbook*, & Pemeliharaan Berkala |

---

## 1. Operasional Harian & Kontrol Sistem

| Operasi | Cara Akses | Keterangan |
| --- | --- | --- |
| **Auto-Start Background** | Aktif default via *Windows Login Item* (`--background`) | Launcher mulai tersembunyi di *System Tray* tanpa mengganggu desktop saat Windows menyala. |
| **Menu System Tray** | Klik kanan ikon lingkaran biru-slate di Tray | Pilihan cepat: *Buka GameContainer*, *Buka Mode Konsol (Big Picture)*, toggle *Aktif saat Windows Menyala*, toggle *Tombol Home Controller*, dan *Keluar Sepenuhnya*. |
| **Hotkey Bangunkan Launcher** | `Ctrl + Shift + G` atau tombol **Home / Guide** controller | Membuka jendela utama dari tray (otomatis ke Big Picture bila `openBigPictureOnHome` aktif). |
| **Hotkey Vision & AI Cepat** | `Ctrl + Shift + A` | Saat game offline berjalan: menangkap layar bersih (720p) lalu membuka/menutup In-Game AI Overlay. Di desktop: menangkap layar & membuka AI Companion Drawer. |
| **Command Palette** | `Ctrl + K` | Pencarian instan seluruh game, filter, dan aksi launcher. |

---

## 2. Peta Lokasi Data & Cache Operasional

Seluruh data persisten terletak di **`%APPDATA%\game-container\`**:
- `game-list.json` — Database pustaka game.
- `settings.json` — Pengaturan aplikasi & `aiApiKeyEnc` (DPAPI).
- `hardware-profile.json` — Cache spesifikasi PC (24 jam).
- `optimizer-backups.json` & `optimizer-backups/*.bak` — Indeks & file cadangan Smart Optimizer.
- `ai-chats/*.json` — Histori percakapan AI per game.
- `covers/` — Cache artwork lokal (`gamecover://media/...`).
- `game-data/{p3r,p5r}/` — Cache dataset Aqiu384 Persona (30 hari).

---

## 3. Troubleshooting Playbook (Masalah Nyata & Solusi Terverifikasi)

### Playbook 1 — GPU Tidak Terdeteksi atau Tampil "Tidak terdeteksi" / Adapter Virtual
- **Gejala:** Ringkasan PC di Settings atau konteks AI menampilkan GPU tidak terdeteksi atau memakai adapter emulator (*MuMuPlayer*).
- **Akar Masalah:** Kueri PowerShell CIM/Registry mengalami *cold-start timeout* (>7.5 detik sebelumnya) atau cache `hardware-profile.json` lama menyimpan `primaryGpu: null`.
- **Langkah Resolusi:**
  1. Buka **Settings → AI Companion → Profil Hardware PC**.
  2. Klik **Refresh Profil PC** (`forceRefresh: true` — memakai timeout 22s & registry 64-bit `qwMemorySize`).
  3. Jika masih belum terbaca, hapus file `%APPDATA%\game-container\hardware-profile.json` lalu klik **Refresh Profil PC** lagi. Pastikan driver GPU Windows terpasang normal.

### Playbook 2 — AI Companion Error HTTP 503 (`high demand`) atau HTTP 400 (`Developer instruction is not enabled`)
- **Gejala:** Saat menggunakan Gemini model preview/lite (`gemini-3.8-flash` / `gemini-3.8-flash-lite`), muncul pesan beban tinggi sementara atau penolakan *developer instruction*.
- **Akar Masalah:** *Load spike* di server Gemini pada model eksperimental, atau endpoint model tertentu belum mendukung field `systemInstruction`.
- **Langkah Resolusi:**
  1. `aiClient.js` v2.0.0 sudah otomatis melakukan 2× *retry* pada HTTP 503/429 dan menggabungkan `systemPrompt` ke pesan user pertama saat terjadi error `developer instruction`.
  2. Jika 503 terus berulang karena antrean server penyedia, klik **Deteksi Model** di Settings → AI Companion dan ganti ke model stabil (mis. `gemini-2.5-flash`) atau alihkan preset ke provider lain (OpenRouter / Groq / Ollama lokal).

### Playbook 3 — Error `Unable to load library steam_api64.dll` saat Meluncurkan Game
- **Gejala:** Game (seperti *Persona 3 Reload*) memunculkan dialog error `Unable to load library steam_api64.dll` saat diklik Play.
- **Akar Masalah:** Entri menunjuk pada `.exe` *stub* di subdirektori yang tidak memiliki file `.dll` pendamping (mis. `P3R\Binaries\Win64\P3R.exe` alih-alih `P3R\P3R\Binaries\Win64\P3R.exe` yang memiliki `steam_api64.dll`).
- **Langkah Resolusi:**
  1. Buka **AI Companion** pada halaman detail game tersebut dan minta AI memeriksa folder instalasi (*"periksa folder game ini, ada error steam_api64.dll"*). AI akan memanggil `find_files` / `list_dir` dan memberi kartu 1-klik **Update Game Path**.
  2. Atau klik **Edit & Cover** → pilih executable `.exe` yang berada satu folder dengan `.dll`, lalu atur `installDir` ke folder yang sama.

### Playbook 4 — Trailer YouTube Menampilkan Error 153 / Gagal Putar
- **Gejala:** Latar trailer YouTube menampilkan kode Error 153 pada jendela Electron.
- **Akar Masalah:** Pemutar YouTube menolak embed tanpa header `Referer` HTTPS yang valid ketika halaman utama dimuat melalui protokol `file://`.
- **Langkah Resolusi:**
  1. Pastikan berjalan pada versi v2.0.0 yang menyertakan interceptor `session.defaultSession.webRequest.onBeforeSendHeaders` di `electron/main.js` untuk menyuntikkan `Referer: https://www.youtube-nocookie.com/`.
  2. Bila masih gagal pada video tertentu akibat kebijakan pemilik video, gunakan tombol **Cari Metadata** di **Edit & Cover** untuk memilih sumber IGDB/Steam atau menempel URL trailer lain.

### Playbook 5 — In-Game AI Overlay Tidak Muncul Saat Bermain
- **Gejala:** Pill *AI Companion* tidak tampak di sudut kanan atas saat game diluncurkan.
- **Akar Masalah & Langkah Pemeriksaan:**
  1. **Cek Online / Anti-Cheat Guard:** Jika game terdeteksi online/multiplayer/anti-cheat (`Valorant`, `CS2`, `Apex`, `EAC`, `BattlEye`, `Vanguard`), overlay **sengaja dimatikan permanen** oleh sistem demi keamanan akun.
  2. **Cek Sakelar Global & Per-Game:** Pastikan *Settings → AI Companion → Aktifkan In-Game AI Overlay secara default* bernilai aktif, dan pada *Game Detail* game tersebut sakelar *AI Overlay* tidak diset nonaktif.
  3. **Mode Display Game:** Pada mode *Exclusive Fullscreen*, Windows DWM dapat menahan jendela `screen-saver` di belakang frame game; ubah setting video game ke **Borderless Windowed**.

### Playbook 6 — Error Lockfile (`Error code: 32`) Saat Rebuild atau Menjalankan Instance Baru
- **Gejala:** Proses copy/build ke `release/win-unpacked` atau pembaruan biner gagal karena file terkunci.
- **Akar Masalah:** Mode `runInBackground` membuat proses `GameContainer.exe` / `electron.exe` tetap hidup di *System Tray* setelah jendela ditutup dengan tombol `×`.
- **Langkah Resolusi:** Klik kanan ikon Tray → **Keluar Sepenuhnya**, atau jalankan di PowerShell:
  ```powershell
  Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'GameContainer|electron' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  ```

### Playbook 7 — Tombol Home Controller Membuka Xbox Game Bar Bersamaan
- **Gejala:** Menekan tombol Xbox/Home membuka *Xbox Game Bar* Windows alih-alih fokus bersih ke GameContainer.
- **Langkah Resolusi:** Buka **Windows Settings → Gaming → Xbox Game Bar** lalu nonaktifkan opsi *Open Xbox Game Bar using Guide button on a controller*.

### Playbook 8 — Pencarian Informasi Game oleh AI Timeout di Jaringan Indonesia
- **Gejala:** Sebelumnya pencarian web umum timeout saat ISP memblokir DNS/endpoint tertentu (mis. DuckDuckGo).
- **Langkah Resolusi:** Sudah diatasi di level arsitektur pada `electron/webKnowledge.js` dengan kueri langsung ke MediaWiki API resmi (`*.fandom.com`, `pcgamingwiki.com`, `en.wikipedia.org`). Pastikan tidak ada firewall/proxy lokal yang memblokir koneksi HTTPS Node.js.

---

## 4. Prosedur Pemeliharaan Berkala

| Tugas Pemeliharaan | Frekuensi Disarankan | Cara Eksekusi |
| --- | --- | --- |
| **Ekspor Backup Library** | Bulanan / sebelum tambah >10 game | **Settings → Backup & Data → Export JSON**. |
| **Refresh Dataset Persona P3R/P5R** | Otomatis setiap 30 hari | Hapus folder `%APPDATA%\game-container\game-data\` bila perlu pembaruan instan. |
| **Pembersihan Cache Cover Usang** | Opsional (jika disk penuh) | Hapus file di `%APPDATA%\game-container\covers\`, lalu jalankan *Refresh Semua Metadata* di Launcher. |
| **Prune Game Terhapus** | Otomatis saat window fokus (cooldown 5 detik) | Atau picu manual dari **Settings → Backup & Data → Bersihkan Game Hilang**. |
