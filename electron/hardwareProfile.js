const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { app, screen, powerMonitor } = require('electron');

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function getCachePath() {
  return path.join(app.getPath('userData'), 'hardware-profile.json');
}

function queryWindowsHardwareViaPowerShell() {
  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1 Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed
$memModules = @(Get-CimInstance Win32_PhysicalMemory | Select-Object Speed, SMBIOSMemoryType)
$enc = Get-CimInstance Win32_SystemEnclosure | Select-Object -First 1 ChassisTypes
$laptopTypes = @(8,9,10,11,14,30,31,32)
$isLaptop = $false
if ($enc -and $enc.ChassisTypes) {
  foreach ($ct in $enc.ChassisTypes) {
    if ($laptopTypes -contains [int]$ct) { $isLaptop = $true }
  }
}

$gpus = @()
$regKeys = Get-ChildItem 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' | Where-Object { $_.PSChildName -match '^\\d{4}$' }
foreach ($k in $regKeys) {
  $p = Get-ItemProperty $k.PSPath
  $desc = $p.DriverDesc
  if (-not $desc) { continue }
  $vramBytes = 0
  if ($p.'HardwareInformation.qwMemorySize') {
    try { $vramBytes = [uint64]$p.'HardwareInformation.qwMemorySize' } catch {}
  } elseif ($p.'HardwareInformation.MemorySize') {
    try {
      $ms = $p.'HardwareInformation.MemorySize'
      if ($ms -is [byte[]]) { $vramBytes = [uint64][BitConverter]::ToUInt32($ms, 0) }
      else { $vramBytes = [uint64]$ms }
    } catch {}
  }
  $gpus += [pscustomobject]@{
    name = [string]$desc
    vramGb = [math]::Round(($vramBytes / 1GB), 1)
    driverVersion = [string]$p.DriverVersion
  }
}
if ($gpus.Count -eq 0) {
  foreach ($vc in (Get-CimInstance Win32_VideoController)) {
    $gpus += [pscustomobject]@{
      name = [string]$vc.Name
      vramGb = [math]::Round(([uint64]$vc.AdapterRAM / 1GB), 1)
      driverVersion = [string]$vc.DriverVersion
    }
  }
}

$diskMedia = @{}
try {
  foreach ($pd in (Get-PhysicalDisk)) {
    $mt = [string]$pd.MediaType
    $bt = [string]$pd.BusType
    $label = if ($bt -eq 'NVMe') { 'NVMe' } elseif ($mt -eq 'SSD') { 'SSD' } elseif ($mt -eq 'HDD') { 'HDD' } else { 'Unknown' }
    $diskMedia[[string]$pd.DeviceId] = $label
  }
} catch {}

$drives = @()
foreach ($vol in (Get-Volume | Where-Object { $_.DriveLetter })) {
  $dl = ([string]$vol.DriveLetter).ToUpper() + ':'
  $media = 'Unknown'
  try {
    $part = Get-Partition -DriveLetter $vol.DriveLetter | Select-Object -First 1
    if ($part -and $diskMedia.ContainsKey([string]$part.DiskNumber)) {
      $media = $diskMedia[[string]$part.DiskNumber]
    }
  } catch {}
  $drives += [pscustomobject]@{
    drive = $dl
    mediaType = $media
    freeGb = [math]::Round(([uint64]$vol.SizeRemaining / 1GB), 1)
    totalGb = [math]::Round(([uint64]$vol.Size / 1GB), 1)
  }
}

$speed = ($memModules | Where-Object { $_.Speed -gt 0 } | Select-Object -First 1).Speed
$out = [pscustomobject]@{
  cpuName = [string]$cpu.Name
  physicalCores = [int]$cpu.NumberOfCores
  logicalCores = [int]$cpu.NumberOfLogicalProcessors
  maxClockMhz = [int]$cpu.MaxClockSpeed
  ramSpeedMhz = if ($speed) { [int]$speed } else { $null }
  isLaptop = $isLaptop
  gpus = $gpus
  drives = $drives
}
$out | ConvertTo-Json -Depth 4 -Compress
`;

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
      { timeout: 22000, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) return resolve(null);
        try {
          const trimmed = String(stdout).trim();
          const start = trimmed.indexOf('{');
          if (start === -1) return resolve(null);
          return resolve(JSON.parse(trimmed.slice(start)));
        } catch {
          return resolve(null);
        }
      }
    );
  });
}

function getDisplaySummary() {
  try {
    const primary = screen.getPrimaryDisplay();
    const all = screen.getAllDisplays();
    const mapDisp = (d) => ({
      id: d.id,
      width: Math.round((d.size?.width || 1920) * (d.scaleFactor || 1)),
      height: Math.round((d.size?.height || 1080) * (d.scaleFactor || 1)),
      logicalWidth: d.size?.width || 1920,
      logicalHeight: d.size?.height || 1080,
      scaleFactor: d.scaleFactor || 1,
      refreshRateHz: Math.round(d.displayFrequency || 60),
      isPrimary: primary ? d.id === primary.id : false,
    });
    const displays = all.map(mapDisp);
    const primMapped = displays.find((d) => d.isPrimary) || displays[0] || null;
    return { primaryDisplay: primMapped, displays };
  } catch {
    return { primaryDisplay: null, displays: [] };
  }
}

function pickPrimaryGpu(gpus = []) {
  if (!Array.isArray(gpus) || gpus.length === 0) return null;
  const virtualPattern = /microsoft basic|mumuplayer|virtual display|parsec|iddsample|spacedesk|oray|citrix|vmware/i;
  const filtered = gpus.filter((g) => g?.name && !virtualPattern.test(g.name));
  const pool = filtered.length > 0 ? filtered : gpus;
  const sorted = [...pool].sort((a, b) => {
    const aVram = Number(a.vramGb) || 0;
    const bVram = Number(b.vramGb) || 0;
    const aDiscrete = /nvidia|geforce|rtx|gtx|radeon rx|arc a\d/i.test(a.name || '') ? 100 : 0;
    const bDiscrete = /nvidia|geforce|rtx|gtx|radeon rx|arc a\d/i.test(b.name || '') ? 100 : 0;
    return bDiscrete + bVram - (aDiscrete + aVram);
  });
  return sorted[0] || null;
}

async function getHardwareProfile({ forceRefresh = false } = {}) {
  const cachePath = getCachePath();
  if (!forceRefresh && fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
      const hasValidGpu = Boolean(cached?.primaryGpu?.name);
      if (hasValidGpu && cached?.collectedAt && Date.now() - cached.collectedAt < CACHE_TTL_MS) {
        const { primaryDisplay, displays } = getDisplaySummary();
        let onBattery = false;
        try {
          onBattery = Boolean(powerMonitor.isOnBatteryPower());
        } catch {
          onBattery = false;
        }
        return { ...cached, primaryDisplay, displays, onBattery };
      }
    } catch {
      // ignore stale cache read errors
    }
  }

  const cpus = os.cpus() || [];
  const totalRamGb = Number((os.totalmem() / (1024 ** 3)).toFixed(1));
  const { primaryDisplay, displays } = getDisplaySummary();
  let onBattery = false;
  try {
    onBattery = Boolean(powerMonitor.isOnBatteryPower());
  } catch {
    onBattery = false;
  }

  const psData = await queryWindowsHardwareViaPowerShell();
  const gpus = Array.isArray(psData?.gpus) ? psData.gpus : [];
  const primaryGpu = pickPrimaryGpu(gpus);

  const profile = {
    collectedAt: Date.now(),
    osVersion: `${os.type()} ${os.release()} (${os.arch()})`,
    cpuName: (psData?.cpuName || cpus[0]?.model || 'Unknown CPU').trim(),
    physicalCores: psData?.physicalCores || Math.max(1, Math.floor(cpus.length / 2)),
    logicalCores: psData?.logicalCores || cpus.length || 1,
    ramTotalGb: totalRamGb,
    ramSpeedMhz: psData?.ramSpeedMhz || null,
    isLaptop: Boolean(psData?.isLaptop),
    onBattery,
    primaryGpu,
    gpus,
    primaryDisplay,
    displays,
    drives: Array.isArray(psData?.drives) ? psData.drives : [],
  };

  if (primaryGpu) {
    try {
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(profile, null, 2), 'utf-8');
    } catch {
      // ignore write error
    }
  }

  return profile;
}

function getDriveMediaForPath(profile, targetPath) {
  if (!profile || !Array.isArray(profile.drives) || !targetPath) return null;
  const parsedRoot = path.win32.parse(String(targetPath).trim()).root;
  const driveLetter = parsedRoot ? parsedRoot.slice(0, 2).toUpperCase() : '';
  if (!driveLetter) return null;
  return profile.drives.find((d) => String(d.drive || '').toUpperCase() === driveLetter) || null;
}

module.exports = {
  getHardwareProfile,
  getDriveMediaForPath,
};
