# 12 — Deployment Plan

| Atribut | Nilai |
| --- | --- |
| **ID Dokumen** | `GC-DOC-12` |
| **Versi** | `2.0.0` |
| **Status** | `Active — Development` *(Catatan: Jangan rebuild paket `.exe` hingga diinstruksikan user)* |
| **Target Artifact** | `release/GameContainer Setup 2.0.0.exe` (NSIS Installer) & `release/win-unpacked/GameContainer.exe` |

---

## 1. Lingkungan & Prasyarat Build

- **Sistem Operasi:** Windows 10 / Windows 11 (64-bit / x64).
- **Runtime:** Node.js LTS (dengan modul `node:test` bawaan & `npm`).
- **Build Dependencies:** `electron` (`^38.1.2`), `electron-builder` (`^26.0.12`), `vite` (`^6.2.0`), `@tailwindcss/vite` (`^4.1.13`). Tidak memerlukan Visual Studio C++ Build Tools karena aplikasi tidak memakai modul native C++ (`node-gyp`).

---

## 2. Konfigurasi Packaging (`package.json`)

```json
"build": {
  "appId": "com.gamecontainer.app",
  "productName": "GameContainer",
  "directories": { "output": "release" },
  "files": ["dist/**/*", "electron/**/*", "assets/**/*", "package.json"],
  "asarUnpack": ["electron/gamepad-home-watcher.ps1"],
  "win": { "target": ["nsis"], "signAndEditExecutable": false },
  "nsis": {
    "oneClick": false,
    "allowToChangeInstallationDirectory": true,
    "createDesktopShortcut": true,
    "createStartMenuShortcut": true,
    "shortcutName": "GameContainer"
  }
}
```

### Pertimbangan Teknis Packaging
1. **`asarUnpack` Wajib:** `electron/gamepad-home-watcher.ps1` dieksekusi oleh `powershell.exe -File ...`, yang tidak dapat membaca file dari dalam arsip `app.asar`. Mengecualikannya ke `resources\app.asar.unpacked\electron\gamepad-home-watcher.ps1` memastikan fitur *Controller Home Wake* berfungsi di instalasi produksi.
2. **`signAndEditExecutable: false`:** Menghindari kebutuhan unduhan `winCodeSign` (sering terkendala *symbolic link privilege* di Windows non-Administrator) saat *local packaging*. Untuk distribusi publik komersial di masa depan, disarankan *code signing* sertifikat EV/OV.
3. **Pinned `userData` Path:** `electron/main.js` secara eksplisit menetapkan `userData` ke `%APPDATA%\game-container`, memastikan pengguna yang berpindah dari `npm start` ke installer NSIS tidak kehilangan library, pengaturan, maupun cache cover.

---

## 3. Pipeline Build & Distribusi

```mermaid
flowchart LR
    S1["1. Pre-Flight Check (Hentikan proses GameContainer.exe yang mengunci lockfile)"]
    S2["2. Validasi Kode (node --check & npm test 37/37 pass)"]
    S3["3. Frontend Bundle (npm run build -> dist/ via Vite)"]
    S4["4. Electron Packaging (electron-builder -> win-unpacked + NSIS .exe)"]
    S5["5. Packaged Smoke Test (Launch win-unpacked/GameContainer.exe & cek stderr/handle)"]

    S1 --> S2 --> S3 --> S4 --> S5
```

### Langkah Eksekusi Release (Saat User Menginstruksikan Build Ulang)
1. **Hentikan Instance Berjalan:** Tutup *tray* / proses `GameContainer.exe` atau `electron.exe` agar `release\win-unpacked\` tidak terkunci (*Error code 32 / Access denied*):
   ```powershell
   Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'GameContainer|electron' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
   ```
2. **Jalankan Verifikasi Penuh:**
   ```powershell
   npm test
   ```
3. **Bangun Paket Installer & Unpacked (`npm run dist`):**
   Menjalankan `vite build && electron-builder`.
   - Output installer: `release/GameContainer Setup 2.0.0.exe`
   - Output portabel: `release/win-unpacked/GameContainer.exe`
4. **Verifikasi Pasca-Build (*Smoke Test*):**
   - Pastikan `resources\app.asar.unpacked\electron\gamepad-home-watcher.ps1` ada.
   - Jalankan `release\win-unpacked\GameContainer.exe`, pastikan proses bertahan (`HasExited: False`), `MainWindowHandle != 0`, dan `stderr` bersih.

---

## 4. Kontinuitas Data saat Upgrade & Kebijakan Rollback

| Aspek | Mekanisme Kontinuitas / Rollback |
| --- | --- |
| **Upgrade Versi** | NSIS installer menimpa biner di direktori program pilihan pengguna tanpa menyentuh `%APPDATA%\game-container\`. `migrateGameEntry()` dan merge `DEFAULT_SETTINGS` otomatis mengisi field baru sambil mempertahankan seluruh entri lama. |
| **Rollback Rilis Aplikasi** | Bila ditemukan regresi P0 pada rilis baru (mis. `2.1.0`), pengguna dapat mengekspor backup `game-list.json` (opsional, karena file di `userData` aman) dan memasang ulang installer `GameContainer Setup 2.0.0.exe` versi stabil sebelumnya. |
