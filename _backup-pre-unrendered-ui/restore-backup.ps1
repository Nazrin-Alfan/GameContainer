$ErrorActionPreference = 'Stop'
$backupDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Split-Path -Parent $backupDir

Write-Host "Mengembalikan UI & konfigurasi GameContainer dari backup: $backupDir" -ForegroundColor Cyan

$targetSrc = Join-Path $projectRoot 'src'
if (Test-Path $targetSrc) {
  Remove-Item -Recurse -Force $targetSrc
}
Copy-Item -Path (Join-Path $backupDir 'src') -Destination $targetSrc -Recurse -Force
Copy-Item -Path (Join-Path $backupDir 'index.html') -Destination (Join-Path $projectRoot 'index.html') -Force
Copy-Item -Path (Join-Path $backupDir 'vite.config.mjs') -Destination (Join-Path $projectRoot 'vite.config.mjs') -Force
Copy-Item -Path (Join-Path $backupDir 'package.json') -Destination (Join-Path $projectRoot 'package.json') -Force

$bakMain = Join-Path $backupDir 'electron\main.js'
if (Test-Path $bakMain) {
  Copy-Item -Path $bakMain -Destination (Join-Path $projectRoot 'electron\main.js') -Force
}

Write-Host "File UI berhasil dikembalikan. Menjalankan npm run build untuk verifikasi..." -ForegroundColor Yellow
Push-Location $projectRoot
try {
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "npm run build gagal dengan exit code $LASTEXITCODE" }
  Write-Host "Rollback selesai dan build berhasil!" -ForegroundColor Green
} finally {
  Pop-Location
}
