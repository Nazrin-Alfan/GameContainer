param([int]$ParentPid = 0, [string]$CacheDir = '')

$ErrorActionPreference = 'SilentlyContinue'

$csharp = @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

public static class GameContainerHomeWatcher {
    [StructLayout(LayoutKind.Sequential)]
    public struct XInputGamepad {
        public ushort wButtons;
        public byte bLeftTrigger;
        public byte bRightTrigger;
        public short sThumbLX;
        public short sThumbLY;
        public short sThumbRX;
        public short sThumbRY;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct XInputState {
        public uint dwPacketNumber;
        public XInputGamepad Gamepad;
    }

    [DllImport("xinput1_4.dll", EntryPoint = "#100")]
    private static extern uint XInputGetStateEx(uint dwUserIndex, out XInputState pState);

    private static bool IsParentAlive(int parentPid) {
        if (parentPid <= 0) return true;
        try {
            using (var p = Process.GetProcessById(parentPid)) {
                return !p.HasExited;
            }
        } catch {
            return false;
        }
    }

    public static void Run(int parentPid) {
        // shortcut: XInput only (winmm/DirectInput joyGetDevCapsW corrupted heap on Win11); re-add via RawInput HID if PS/Switch native Home is needed
        bool wasDown = false;
        long lastEmitMs = 0;
        int loopCount = 0;

        while (true) {
            if (loopCount % 50 == 0 && !IsParentAlive(parentPid)) break;
            loopCount++;

            bool anyHomeDown = false;
            for (uint i = 0; i < 4; i++) {
                XInputState state;
                try {
                    if (XInputGetStateEx(i, out state) == 0 && (state.Gamepad.wButtons & 0x0400) != 0) {
                        anyHomeDown = true;
                        break;
                    }
                } catch {
                    break;
                }
            }

            long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            if (anyHomeDown && !wasDown && (nowMs - lastEmitMs) >= 750) {
                lastEmitMs = nowMs;
                Console.Out.WriteLine("HOME_PRESSED");
                Console.Out.Flush();
            }

            wasDown = anyHomeDown;
            Thread.Sleep(40);
        }
    }
}
"@

function Load-CachedNativeType([string]$Prefix, [string]$Source, [string]$CacheDir) {
    try {
        $dir = if ($CacheDir -and $CacheDir.Trim()) { $CacheDir.Trim() } else { Join-Path $env:LOCALAPPDATA 'game-container\ps-cache' }
        $sha = [System.Security.Cryptography.SHA256]::Create()
        try {
            $bytes = [System.Text.Encoding]::UTF8.GetBytes($Source)
            $hashBytes = $sha.ComputeHash($bytes)
            $hashHex = ([System.BitConverter]::ToString($hashBytes) -replace '-', '').ToLowerInvariant().Substring(0, 12)
        } finally {
            $sha.Dispose()
        }

        $dllPath = Join-Path $dir "$Prefix-$hashHex.dll"
        if (-not (Test-Path -LiteralPath $dllPath)) {
            if (-not (Test-Path -LiteralPath $dir)) {
                New-Item -ItemType Directory -Path $dir -Force | Out-Null
            }
            $tmpDll = Join-Path $dir "$Prefix-$hashHex.$PID.tmp.dll"
            Add-Type -TypeDefinition $Source -OutputAssembly $tmpDll -ErrorAction Stop
            if (-not (Test-Path -LiteralPath $dllPath)) {
                try {
                    Move-Item -LiteralPath $tmpDll -Destination $dllPath -Force -ErrorAction Stop
                } catch {
                    if (Test-Path -LiteralPath $tmpDll) {
                        $dllPath = $tmpDll
                    }
                }
            } else {
                Remove-Item -LiteralPath $tmpDll -Force -ErrorAction SilentlyContinue
            }
            Get-ChildItem -LiteralPath $dir -Filter "$Prefix-*.dll" -ErrorAction SilentlyContinue |
                Where-Object { $_.FullName -ne $dllPath } |
                ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
        }
        Add-Type -Path $dllPath -ErrorAction Stop
        return
    } catch {
        Add-Type -TypeDefinition $Source -ErrorAction Stop
    }
}

Load-CachedNativeType 'gamepad-home-watcher' $csharp $CacheDir
[GameContainerHomeWatcher]::Run($ParentPid)
