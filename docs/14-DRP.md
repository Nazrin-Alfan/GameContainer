# 14 — Disaster Recovery Plan (DRP)

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-14` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` |
| **Model Aplikasi** | Local-First Desktop Application (Windows 10/11) |

---

## 1. Tujuan, Klasifikasi Data & Target RPO/RTO

Dokumen ini mendefinisikan prosedur pemulihan cepat apabila terjadi kegagalan sistem, korupsi file JSON, kerusakan file konfigurasi game akibat *tweaking*, maupun kehilangan perangkat pada ekosistem **GameContainer v2.0.0**.

| Kelas Aset Data | File / Lokasi (`%APPDATA%\game-container\`) | Tingkat Kekritisan | RPO Target | RTO Target |
| --- | --- | --- | --- | --- |
| **Tier 1 — Konfigurasi Game Asli Pengguna** | File `.ini`/`.json` game + cadangan `optimizer-backups/*.bak` | **Kritis** *(berdampak pada stabilitas game)* | `0 menit` *(snapshot `.bak` dibuat sesaat sebelum setiap patch)* | `< 1 menit` (1-klik Rollback) |
| **Tier 2 — Pustaka & Playtime** | `game-list.json` & backup ekspor `gamecontainer-backup.json` | **Tinggi** | Sesuai backup ekspor terakhir / auto atomic write | `< 5 menit` (Import JSON / Re-Scan) |
| **Tier 3 — Pengaturan & Kunci API Terenkripsi** | `settings.json` (`aiApiKeyEnc` via DPAPI) | **Sedang** | Konfigurasi terakhir | `< 5 menit` (Re-input key & preset) |
| **Tier 4 — Cache & Histori Rekonstruktif** | `covers/`, `hardware-profile.json`, `game-data/`, `ai-chats/` | **Rendah** *(dapat direkonstruksi otomatis)* | Tidak kritikal | `2 – 10 menit` (Auto re-fetch) |

---

## 2. Skenario Bencana & Matriks Pemulihan

### Skenario 1 — Korupsi `game-list.json` atau `settings.json` (Listrik Padam / Crash I/O)
- **Mekanisme Pencegahan Bawaan:** `store.js` memakai `writeJsonAtomic` (menulis ke `*.tmp` lalu `fs.renameSync`), sehingga kegagalan saat penulisan umumnya meninggalkan file lama tetap utuh bersama file `.tmp`.
- **Prosedur Pemulihan:**
  1. Tutup GameContainer sepenuhnya dari *System Tray*.
  2. Periksa folder `%APPDATA%\game-container\`. Jika `game-list.json` rusak namun `game-list.json.tmp` valid (berukuran penuh dan diawali `[` hingga `]`), ganti nama `game-list.json.tmp` menjadi `game-list.json`.
  3. Bila kedua file tidak terbaca (`loadGames()` kembali kosong): buka aplikasi → **Settings → Backup & Data → Import JSON** menggunakan file `gamecontainer-backup.json` terakhir, atau jalankan ulang **Import Steam/Epic/Riot/Scan Folder** untuk membangun ulang pustaka.

### Skenario 2 — Patch `.ini` / `.json` Smart Optimizer Membuat Game Crash / Black Screen
- **Pencegahan Bawaan:** Sebelum menyunting file apa pun, `applySafeConfigPatch()` menyimpan salinan asli penuh ke `optimizer-backups/<backupId>-<filename>.bak` dan mencatatnya di `optimizer-backups.json`.
- **Prosedur Pemulihan Cepat (UI):**
  1. Buka Game Detail → klik **Smart Optimizer**.
  2. Pada panel **Riwayat Backup & Rollback**, temukan patch terbaru untuk file yang bermasalah.
  3. Klik **Rollback** (`optimizer:rollback`). Isi file asli dikembalikan seketika.
- **Prosedur Pemulihan Darurat (Manual bila Launcher Tidak Bisa Dibuka):**
  1. Buka `%APPDATA%\game-container\optimizer-backups.json` untuk melihat pasangan `"filePath"` dan `"backupPath"`.
  2. Salin file `.bak` dari `"backupPath"` dan timpa ke lokasi `"filePath"` tujuan.

### Skenario 3 — Drive Game Eksternal Terlepas atau Lokasi Instalasi Berubah
- **Pencegahan Bawaan:** `pruneMissingGames()` mengecek keberadaan *root drive* (`D:\`, `I:\`). Apabila seluruh drive sedang tidak terpasang (*unmounted*), entri game pada drive tersebut **tidak akan dihapus**.
- **Prosedur Pemulihan:**
  1. Sambungkan kembali HDD/SSD eksternal dan pastikan *drive letter* Windows cocok (dapat diatur lewat *Disk Management*), maka seluruh game siap dijalankan kembali tanpa scan ulang.
  2. Bila pengguna memindahkan folder game ke drive lain secara permanen: jalankan **Scan Folder** pada lokasi baru atau gunakan **AI Companion** / **Edit & Cover** untuk memperbarui `path` dan `installDir` tanpa mereset `playtimeMinutes`.

### Skenario 4 — Pindah PC Baru atau Instalasi Ulang Windows (Kehilangan Kunci DPAPI)
- **Akar Masalah Teknis:** Field `aiApiKeyEnc` dienkripsi menggunakan Windows DPAPI (`safeStorage`) yang terikat secara kriptografis ke kredensial user & SID mesin Windows asal. Menyalin `settings.json` ke PC/instalasi Windows baru akan menyebabkan `decryptAiKey()` gagal mendekripsi secara aman (mengembalikan string kosong).
- **Prosedur Pemulihan:**
  1. Di PC lama: ekspor pustaka melalui **Settings → Backup & Data → Export JSON** (`gamecontainer-backup.json`), dan catat kunci API (IGDB, RAWG, LLM AI) di *password manager* pribadi.
  2. Di PC baru: pasang GameContainer, lakukan **Import JSON** untuk memulihkan seluruh daftar game, playtime, dan metadata; salin folder `covers/` bila ingin hemat bandwidth.
  3. Buka **Settings → AI Companion** & **API Keys**, lalu masukkan ulang API Key sehingga dienkripsi ulang dengan DPAPI mesin baru.

### Skenario 5 — Uninstall Tidak Disengaja atau Kegagalan Upgrade Versi Installer
- **Karakteristik:** Uninstaller NSIS menghapus biner program di `Program Files` / folder instalasi, namun **tidak menghapus** folder `%APPDATA%\game-container\`.
- **Prosedur Pemulihan:** Instal ulang `GameContainer Setup 2.0.0.exe` (atau versi stabil terakhir). Saat dijalankan pertama kali, seluruh pustaka, pengaturan, dan histori chat langsung aktif kembali secara otomatis.

### Skenario 6 — Hilangnya Cache Lokal (`covers/`, `game-data/`, `ai-chats/`)
- **Prosedur Pemulihan:**
  - **Cover/Hero/Logo/Trailer:** Buka menu utama atau Settings dan jalankan **Perbarui Semua Metadata** (`library:refreshAllMetadata`) untuk mengunduh ulang seluruh artwork ke `covers/`.
  - **Dataset Persona (`game-data/`):** Akan terunduh ulang secara otomatis dalam ~1–2 detik begitu AI Companion memanggil tool `persona_*`.
  - **Profil Hardware (`hardware-profile.json`):** Klik **Refresh Profil PC** di Settings.

---

## 3. Checklist Verifikasi Pemulihan (*Post-Recovery Verification*)

Setelah menjalankan pemulihan bencana apa pun, pastikan seluruh poin berikut terverifikasi:
- [ ] Aplikasi terbuka tanpa error JSON parse dan jumlah game di tab **Semua** sesuai harapan.
- [ ] Minimal 1 game lokal dapat diluncurkan normal tanpa error DLL.
- [ ] Gambar cover lokal tampil normal (protokol `gamecover://` aktif).
- [ ] **Tes Koneksi AI** di Settings mengembalikan status sukses (kunci DPAPI terdekripsi/tersimpan valid pada mesin aktif).
- [ ] **Refresh Profil PC** mendeteksi CPU, RAM, dan GPU utama dengan benar.
- [ ] Apabila pemulihan berasal dari Skenario 2, file konfigurasi game terbaca kembali oleh game dan status backup tercatat `restored: true`.
