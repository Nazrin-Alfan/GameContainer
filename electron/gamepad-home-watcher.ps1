param([int]$ParentPid = 0)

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

Add-Type -TypeDefinition $csharp -ErrorAction Stop
[GameContainerHomeWatcher]::Run($ParentPid)
