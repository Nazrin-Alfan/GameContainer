param([int]$ParentPid = 0, [string]$CacheDir = '')

$ErrorActionPreference = 'SilentlyContinue'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$nativeSource = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class GameBarBridge {
    private static readonly Guid CLSID_MMDeviceEnumerator = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
    private static readonly Guid IID_IMMDeviceEnumerator = new Guid("A95664D2-9614-4F35-A746-DE8DB63617E6");
    private static readonly Guid IID_IAudioEndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
    private static readonly Guid IID_IAudioSessionManager2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
    private static readonly Guid IID_ISimpleAudioVolume = new Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8");
    private static readonly Guid CLSID_PolicyConfig = new Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9");
    private static readonly Guid PKEY_FriendlyName_FmtId = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0");

    [StructLayout(LayoutKind.Sequential)]
    public struct PropKey {
        public Guid fmtid;
        public int pid;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PropVal {
        public ushort vt;
        public ushort r1;
        public ushort r2;
        public ushort r3;
        public IntPtr ptr1;
        public IntPtr ptr2;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropStore {
        int GetCount(out int count);
        int GetAt(int idx, out PropKey key);
        int GetValue(ref PropKey key, out PropVal val);
        int SetValue(ref PropKey key, ref PropVal val);
        int Commit();
    }

    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDev {
        int Activate(ref Guid iid, uint clsCtx, IntPtr pAct, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        int OpenPropertyStore(int access, out IPropStore store);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetState(out int state);
    }

    [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevCollection {
        int GetCount(out uint count);
        int Item(uint idx, out IMMDev dev);
    }

    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IMMDevEnum {
        int EnumAudioEndpoints(int flow, int stateMask, out IMMDevCollection col);
        int GetDefaultAudioEndpoint(int flow, int role, out IMMDev dev);
        int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDev dev);
        int RegisterEndpointNotificationCallback(IntPtr client);
        int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IEndpointVol {
        int Slot0(IntPtr p);
        int Slot1(IntPtr p);
        int Slot2(out uint channels);
        int Slot3(float levelDb, ref Guid ctx);
        int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
        int Slot5(out float levelDb);
        int GetMasterVolumeLevelScalar(out float level);
        int Slot7(uint ch, float levelDb, ref Guid ctx);
        int Slot8(uint ch, float level, ref Guid ctx);
        int Slot9(uint ch, out float levelDb);
        int Slot10(uint ch, out float level);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISessCtrl2 {
        int GetState(out int state);
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string val, ref Guid ctx);
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string val, ref Guid ctx);
        int GetGroupingParam(out Guid grp);
        int SetGroupingParam(ref Guid grp, ref Guid ctx);
        int RegisterAudioSessionNotification(IntPtr cb);
        int UnregisterAudioSessionNotification(IntPtr cb);
        int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetProcessId(out uint pid);
        int IsSystemSoundsSession();
        int SetDuckingPreference(bool optOut);
    }

    [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISessEnum {
        int GetCount(out int count);
        int GetSession(int idx, out ISessCtrl2 ctrl);
    }

    [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISessMgr2 {
        int Slot0(IntPtr p1, uint p2, out IntPtr p3);
        int Slot1(IntPtr p1, uint p2, out IntPtr p3);
        int GetSessionEnumerator(out ISessEnum enumerator);
    }

    [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface ISimpleVol {
        int SetMasterVolume(float level, ref Guid ctx);
        int GetMasterVolume(out float level);
        int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
        int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
    }

    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPolicyCfg {
        int Slot0(string a, IntPtr b);
        int Slot1(string a, IntPtr b);
        int Slot2(string a);
        int Slot3(string a, IntPtr b, IntPtr c);
        int Slot4(string a, out long b, out long c);
        int Slot5(string a, long b);
        int Slot6(string a, IntPtr b);
        int Slot7(string a, IntPtr b);
        int Slot8(string a, int b, IntPtr c, IntPtr d);
        int Slot9(string a, int b, IntPtr c, IntPtr d);
        [PreserveSig]
        int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string devId, int role);
        [PreserveSig]
        int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string devId, int visible);
    }

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PropVal pvar);

    [StructLayout(LayoutKind.Sequential)]
    public struct SysPowerStatus {
        public byte ACLineStatus;
        public byte BatteryFlag;
        public byte BatteryLifePercent;
        public byte SystemStatusFlag;
        public int BatteryLifeTime;
        public int BatteryFullLifeTime;
    }

    [DllImport("kernel32.dll")]
    private static extern bool GetSystemPowerStatus(out SysPowerStatus sps);

    [StructLayout(LayoutKind.Sequential)]
    public struct XInputBattInfo {
        public byte BatteryType;
        public byte BatteryLevel;
    }

    [DllImport("xinput1_4.dll")]
    private static extern uint XInputGetBatteryInformation(uint dwUserIndex, byte devType, out XInputBattInfo pBatt);

    [StructLayout(LayoutKind.Sequential)]
    public struct UNSIGNED_RATIO {
        public uint uiNumerator;
        public uint uiDenominator;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    public struct DwmTiming {
        public int cbSize;
        public UNSIGNED_RATIO rateRefresh;
        public ulong qpcRefreshPeriod;
        public UNSIGNED_RATIO rateCompose;
        public ulong qpcVBlank;
        public ulong cRefresh;
        public uint cDXRefresh;
        public ulong qpcCompose;
        public ulong cFrame;
        public uint cDXPresent;
        public ulong cRefreshFrame;
        public ulong cFrameSubmitted;
        public uint cDXPresentSubmitted;
        public ulong cFrameConfirmed;
        public uint cDXPresentConfirmed;
        public ulong cRefreshConfirmed;
        public uint cDXRefreshConfirmed;
        public ulong cFramesLate;
        public uint cFramesOutstanding;
        public ulong cFrameDisplayed;
        public ulong qpcFrameDisplayed;
        public ulong cRefreshFrameDisplayed;
        public ulong cFrameComplete;
        public ulong qpcFrameComplete;
        public ulong cFramePending;
        public ulong qpcFramePending;
        public ulong cFramesDisplayed;
        public ulong cFramesComplete;
        public ulong cFramesPending;
        public ulong cFramesDropped;
        public ulong cFramesMissed;
        public ulong cRefreshNextDisplayed;
        public ulong cRefreshNextPresented;
        public ulong cRefreshesDisplayed;
        public ulong cRefreshesPresented;
        public ulong cRefreshStarted;
        public ulong cPixelsReceived;
        public ulong cPixelsDrawn;
        public ulong cBuffersEmpty;
    }

    [DllImport("dwmapi.dll")]
    private static extern int DwmGetCompositionTimingInfo(IntPtr hwnd, ref DwmTiming pTimingInfo);

    [DllImport("user32.dll")]
    private static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    private static extern bool IsWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsHungAppWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("kernel32.dll")]
    private static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("user32.dll")]
    private static extern bool AllowSetForegroundWindow(int dwProcessId);

    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    private static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern IntPtr LoadLibraryW(string lpLibFileName);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Ansi)]
    private static extern IntPtr GetProcAddress(IntPtr hModule, string lpProcName);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, int dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool ReadProcessMemory(IntPtr hProcess, IntPtr lpBaseAddress, [Out] byte[] lpBuffer, int dwSize, out IntPtr lpNumberOfBytesRead);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool CloseHandle(IntPtr hObject);

    [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
    private delegate long OodleDecompressFn(byte[] src, long srcSize, byte[] dst, long dstSize, int fuzz, int crc, int verb, IntPtr dstBase, long e, IntPtr cb, IntPtr cbCtx, IntPtr scratch, long scratchSize, int threadPhase);

    private static string _cachedOodleDllPath = null;
    private static OodleDecompressFn _cachedOodleFn = null;

    private static IMMDevEnum CreateEnum() {
        Type t = Type.GetTypeFromCLSID(CLSID_MMDeviceEnumerator);
        return (IMMDevEnum)Activator.CreateInstance(t);
    }

    private static string ReadFriendlyName(IMMDev dev) {
        try {
            IPropStore store;
            if (dev.OpenPropertyStore(0, out store) != 0 || store == null) return "Audio Device";
            PropKey pk = new PropKey { fmtid = PKEY_FriendlyName_FmtId, pid = 14 };
            PropVal pv;
            if (store.GetValue(ref pk, out pv) == 0) {
                try {
                    if (pv.vt == 31 && pv.ptr1 != IntPtr.Zero) {
                        return Marshal.PtrToStringUni(pv.ptr1) ?? "Audio Device";
                    }
                } finally {
                    PropVariantClear(ref pv);
                }
            }
        } catch {}
        return "Audio Device";
    }

    public static object GetEndpointInfo(int flow) {
        var en = CreateEnum();
        IMMDev defDev = null;
        string defId = "";
        int volPct = 100;
        bool muted = false;
        try {
            if (en.GetDefaultAudioEndpoint(flow, 0, out defDev) == 0 && defDev != null) {
                defDev.GetId(out defId);
                var iid = IID_IAudioEndpointVolume;
                object o;
                if (defDev.Activate(ref iid, 23, IntPtr.Zero, out o) == 0 && o != null) {
                    var ev = (IEndpointVol)o;
                    float lvl;
                    ev.GetMasterVolumeLevelScalar(out lvl);
                    ev.GetMute(out muted);
                    volPct = Math.Max(0, Math.Min(100, (int)Math.Round(lvl * 100.0)));
                }
            }
        } catch {}

        var devices = new List<Dictionary<string, object>>();
        try {
            IMMDevCollection col;
            if (en.EnumAudioEndpoints(flow, 1, out col) == 0 && col != null) {
                uint cnt;
                col.GetCount(out cnt);
                for (uint i = 0; i < cnt; i++) {
                    IMMDev d;
                    if (col.Item(i, out d) == 0 && d != null) {
                        string id;
                        d.GetId(out id);
                        devices.Add(new Dictionary<string, object> {
                            { "id", id ?? "" },
                            { "name", ReadFriendlyName(d) },
                            { "isDefault", string.Equals(id, defId, StringComparison.OrdinalIgnoreCase) }
                        });
                    }
                }
            }
        } catch {}

        return new Dictionary<string, object> {
            { "defaultId", defId ?? "" },
            { "volume", volPct },
            { "muted", muted },
            { "devices", devices }
        };
    }

    public static void SetEndpointVolume(int flow, int volPct, int muteFlag) {
        var en = CreateEnum();
        IMMDev defDev;
        if (en.GetDefaultAudioEndpoint(flow, 0, out defDev) != 0 || defDev == null) return;
        var iid = IID_IAudioEndpointVolume;
        object o;
        if (defDev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0 || o == null) return;
        var ev = (IEndpointVol)o;
        Guid g = Guid.Empty;
        if (volPct >= 0) {
            float scalar = Math.Max(0f, Math.Min(1f, volPct / 100f));
            ev.SetMasterVolumeLevelScalar(scalar, ref g);
        }
        if (muteFlag == 0 || muteFlag == 1) {
            ev.SetMute(muteFlag == 1, ref g);
        }
    }

    public static List<Dictionary<string, object>> GetSessions() {
        var result = new List<Dictionary<string, object>>();
        var seenPids = new HashSet<uint>();
        try {
            var en = CreateEnum();
            IMMDev defDev;
            if (en.GetDefaultAudioEndpoint(0, 0, out defDev) != 0 || defDev == null) return result;
            var iid = IID_IAudioSessionManager2;
            object o;
            if (defDev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0 || o == null) return result;
            var mgr = (ISessMgr2)o;
            ISessEnum sessEnum;
            if (mgr.GetSessionEnumerator(out sessEnum) != 0 || sessEnum == null) return result;
            int cnt;
            sessEnum.GetCount(out cnt);
            for (int i = 0; i < cnt; i++) {
                ISessCtrl2 ctrl;
                if (sessEnum.GetSession(i, out ctrl) != 0 || ctrl == null) continue;
                int state = 0;
                ctrl.GetState(out state);
                if (state == 2) continue; // expired
                if (ctrl.IsSystemSoundsSession() == 0) continue;
                uint pid = 0;
                ctrl.GetProcessId(out pid);
                if (pid == 0 || seenPids.Contains(pid)) continue;
                string procName = "";
                try {
                    using (var p = Process.GetProcessById((int)pid)) {
                        procName = p.ProcessName;
                    }
                } catch {}
                if (string.IsNullOrEmpty(procName)) continue;

                string disp = "";
                ctrl.GetDisplayName(out disp);
                if (string.IsNullOrWhiteSpace(disp) || disp.StartsWith("@")) {
                    disp = procName;
                }

                var simpleVol = (ISimpleVol)ctrl;
                float lvl = 1f;
                bool muted = false;
                simpleVol.GetMasterVolume(out lvl);
                simpleVol.GetMute(out muted);
                seenPids.Add(pid);
                result.Add(new Dictionary<string, object> {
                    { "pid", (int)pid },
                    { "processName", procName },
                    { "displayName", disp },
                    { "volume", Math.Max(0, Math.Min(100, (int)Math.Round(lvl * 100.0))) },
                    { "muted", muted },
                    { "active", state == 1 }
                });
            }
        } catch {}
        return result;
    }

    public static bool SetSessionVolume(int targetPid, int volPct, int muteFlag) {
        bool touched = false;
        try {
            var en = CreateEnum();
            IMMDev defDev;
            if (en.GetDefaultAudioEndpoint(0, 0, out defDev) != 0 || defDev == null) return false;
            var iid = IID_IAudioSessionManager2;
            object o;
            if (defDev.Activate(ref iid, 23, IntPtr.Zero, out o) != 0 || o == null) return false;
            var mgr = (ISessMgr2)o;
            ISessEnum sessEnum;
            if (mgr.GetSessionEnumerator(out sessEnum) != 0 || sessEnum == null) return false;
            int cnt;
            sessEnum.GetCount(out cnt);
            Guid g = Guid.Empty;
            for (int i = 0; i < cnt; i++) {
                ISessCtrl2 ctrl;
                if (sessEnum.GetSession(i, out ctrl) != 0 || ctrl == null) continue;
                uint pid = 0;
                ctrl.GetProcessId(out pid);
                if ((int)pid != targetPid) continue;
                var simpleVol = (ISimpleVol)ctrl;
                if (volPct >= 0) {
                    simpleVol.SetMasterVolume(Math.Max(0f, Math.Min(1f, volPct / 100f)), ref g);
                }
                if (muteFlag == 0 || muteFlag == 1) {
                    simpleVol.SetMute(muteFlag == 1, ref g);
                }
                touched = true;
            }
        } catch {}
        return touched;
    }

    public static bool SetDefaultEndpoint(string deviceId) {
        if (string.IsNullOrWhiteSpace(deviceId)) return false;
        try {
            Type t = Type.GetTypeFromCLSID(CLSID_PolicyConfig);
            var cfg = (IPolicyCfg)Activator.CreateInstance(t);
            cfg.SetDefaultEndpoint(deviceId, 0);
            cfg.SetDefaultEndpoint(deviceId, 1);
            cfg.SetDefaultEndpoint(deviceId, 2);
            return true;
        } catch {
            return false;
        }
    }

    public static Dictionary<string, object> GetPowerAndBattery() {
        var res = new Dictionary<string, object>();
        try {
            SysPowerStatus sps;
            if (GetSystemPowerStatus(out sps)) {
                bool hasBattery = (sps.BatteryFlag & 128) == 0 && sps.BatteryLifePercent <= 100;
                res["hasBattery"] = hasBattery;
                res["batteryPercent"] = hasBattery ? (int)sps.BatteryLifePercent : -1;
                res["acOnline"] = sps.ACLineStatus == 1;
                res["charging"] = (sps.BatteryFlag & 8) != 0;
            }
        } catch {}

        string padBatt = "none";
        for (uint i = 0; i < 4; i++) {
            try {
                XInputBattInfo bi;
                if (XInputGetBatteryInformation(i, 0, out bi) == 0) {
                    if (bi.BatteryType == 1) { padBatt = "wired"; break; }
                    if (bi.BatteryType == 2 || bi.BatteryType == 3) {
                        if (bi.BatteryLevel == 3) padBatt = "full";
                        else if (bi.BatteryLevel == 2) padBatt = "medium";
                        else if (bi.BatteryLevel == 1) padBatt = "low";
                        else padBatt = "empty";
                        break;
                    }
                }
            } catch { break; }
        }
        res["controllerBattery"] = padBatt;
        return res;
    }

    public static Dictionary<string, object> GetDwmTiming() {
        var res = new Dictionary<string, object>();
        try {
            var dt = new DwmTiming();
            dt.cbSize = Marshal.SizeOf(typeof(DwmTiming));
            if (DwmGetCompositionTimingInfo(IntPtr.Zero, ref dt) == 0) {
                double hz = dt.rateRefresh.uiDenominator > 0
                    ? (double)dt.rateRefresh.uiNumerator / dt.rateRefresh.uiDenominator
                    : 60.0;
                res["ok"] = true;
                res["refreshHz"] = Math.Round(hz, 2);
                res["cFramesDisplayed"] = (long)dt.cFramesDisplayed;
                res["cFramesComplete"] = (long)dt.cFramesComplete;
                res["cFramesMissed"] = (long)dt.cFramesMissed;
                res["qpcCompose"] = (long)dt.qpcCompose;
            } else {
                res["ok"] = false;
            }
        } catch {
            res["ok"] = false;
        }
        return res;
    }

    public static void SendMediaVk(byte vk) {
        keybd_event(vk, 0, 0, UIntPtr.Zero);
        keybd_event(vk, 0, 2, UIntPtr.Zero);
    }

    public static Dictionary<string, object> GetForegroundInfo() {
        var res = new Dictionary<string, object>();
        IntPtr hwnd = GetForegroundWindow();
        uint pid = 0;
        if (hwnd != IntPtr.Zero) {
            GetWindowThreadProcessId(hwnd, out pid);
        }
        res["hwnd"] = hwnd.ToInt64().ToString();
        res["pid"] = (int)pid;
        return res;
    }

    public static bool ForceFocusHwnd(long hwndVal) {
        if (hwndVal == 0) return false;
        try {
            IntPtr target = new IntPtr(hwndVal);
            if (!IsWindow(target) || IsHungAppWindow(target)) return false;

            if (GetForegroundWindow() == target) return true;

            if (IsIconic(target)) {
                ShowWindow(target, 9);
            }

            AllowSetForegroundWindow(-1);
            BringWindowToTop(target);
            SetForegroundWindow(target);

            if (GetForegroundWindow() != target) {
                IntPtr fgHwnd = GetForegroundWindow();
                if (fgHwnd != IntPtr.Zero && !IsHungAppWindow(fgHwnd)) {
                    uint fgPidTmp;
                    uint targetPidTmp;
                    uint fgTid = GetWindowThreadProcessId(fgHwnd, out fgPidTmp);
                    uint targetTid = GetWindowThreadProcessId(target, out targetPidTmp);
                    uint curTid = GetCurrentThreadId();
                    bool attachedFg = false;
                    bool attachedTarget = false;
                    try {
                        if (fgTid != 0 && fgTid != curTid) {
                            attachedFg = AttachThreadInput(curTid, fgTid, true);
                        }
                        if (targetTid != 0 && targetTid != curTid && targetTid != fgTid) {
                            attachedTarget = AttachThreadInput(curTid, targetTid, true);
                        }
                        BringWindowToTop(target);
                        SetForegroundWindow(target);
                    } finally {
                        if (attachedTarget) AttachThreadInput(curTid, targetTid, false);
                        if (attachedFg) AttachThreadInput(curTid, fgTid, false);
                    }
                }
            }

            return GetForegroundWindow() == target;
        } catch {
            return false;
        }
    }

    private static readonly HashSet<string> AntiCheatProcNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
        "vgc", "vgtray", "beservice", "beservice_x64", "easyanticheat", "easyanticheat_eos",
        "eaanticheat.gameservice", "eaanticheat.gameservicelauncher", "eaanticheatservice",
        "sguard64", "sguardsvc64", "ace-tray", "gamemon", "gamemon64",
        "neacclient", "hoyokprotect", "faceitservice", "pbsvc", "equ8_anticheat",
        "valorant-win64-shipping", "valorant", "league of legends"
    };

    public static List<string> GetRunningAntiCheatProcesses() {
        var found = new List<string>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        try {
            foreach (var p in Process.GetProcesses()) {
                try {
                    string pname = p.ProcessName ?? "";
                    if (AntiCheatProcNames.Contains(pname) && seen.Add(pname)) {
                        found.Add(pname);
                    }
                } catch {} finally {
                    try { p.Dispose(); } catch {}
                }
            }
        } catch {}
        return found;
    }

    public static string DecompressOodleFile(string dllPath, string savPath) {
        if (string.IsNullOrEmpty(dllPath) || string.IsNullOrEmpty(savPath)) return "";
        byte[] raw = System.IO.File.ReadAllBytes(savPath);
        if (raw.Length < 13) return "";
        if (raw[8] != (byte)'P' || raw[9] != (byte)'l' || raw[10] != (byte)'M') return "";
        int uncompLen = BitConverter.ToInt32(raw, 0);
        if (uncompLen <= 0 || uncompLen > 64 * 1024 * 1024) return "";
        if (_cachedOodleFn == null || !string.Equals(_cachedOodleDllPath, dllPath, StringComparison.OrdinalIgnoreCase)) {
            IntPtr mod = LoadLibraryW(dllPath);
            if (mod == IntPtr.Zero) throw new Exception("Failed to load Oodle DLL");
            IntPtr fnPtr = GetProcAddress(mod, "OodleLZ_Decompress");
            if (fnPtr == IntPtr.Zero) throw new Exception("OodleLZ_Decompress export not found");
            _cachedOodleFn = (OodleDecompressFn)Marshal.GetDelegateForFunctionPointer(fnPtr, typeof(OodleDecompressFn));
            _cachedOodleDllPath = dllPath;
        }
        byte[] comp = new byte[raw.Length - 12];
        Buffer.BlockCopy(raw, 12, comp, 0, comp.Length);
        byte[] dst = new byte[uncompLen];
        long got = _cachedOodleFn(comp, comp.Length, dst, uncompLen, 1, 0, 0, IntPtr.Zero, 0, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, 0, 0);
        if (got <= 0) return "";
        return Convert.ToBase64String(dst, 0, (int)Math.Min(got, (long)uncompLen));
    }

    private static bool TryGetModuleRaw(int pid, string moduleName, out string foundName, out long baseAddr, out int modSize) {
        foundName = "";
        baseAddr = 0;
        modSize = 0;
        if (pid <= 4) return false;
        Process proc = null;
        try {
            proc = Process.GetProcessById(pid);
            ProcessModule target = null;
            if (string.IsNullOrEmpty(moduleName)) {
                target = proc.MainModule;
            } else {
                foreach (ProcessModule m in proc.Modules) {
                    if (string.Equals(m.ModuleName, moduleName, StringComparison.OrdinalIgnoreCase)) {
                        target = m;
                        break;
                    }
                }
            }
            if (target == null) return false;
            foundName = target.ModuleName ?? "";
            baseAddr = target.BaseAddress.ToInt64();
            modSize = target.ModuleMemorySize;
            return baseAddr > 0 && modSize > 0;
        } catch {
            return false;
        } finally {
            if (proc != null) {
                try { proc.Dispose(); } catch {}
            }
        }
    }

    public static Dictionary<string, object> GetModuleInfo(int pid, string moduleName) {
        var res = new Dictionary<string, object>();
        string name;
        long baseAddr;
        int modSize;
        if (!TryGetModuleRaw(pid, moduleName, out name, out baseAddr, out modSize)) {
            res["ok"] = false;
            return res;
        }
        res["ok"] = true;
        res["moduleName"] = name;
        res["baseAddress"] = baseAddr.ToString();
        res["moduleSize"] = modSize;
        return res;
    }

    public static Dictionary<string, object> ScanModuleAob(int pid, string moduleName, string patternHex, int maxScanBytes, int ripOffset, int ripInstrLen) {
        var res = new Dictionary<string, object>();
        res["found"] = false;
        if (pid <= 4 || string.IsNullOrEmpty(patternHex)) return res;

        string[] rawTokens = patternHex.Trim().Split(new char[] { ' ', ',', '\t' }, StringSplitOptions.RemoveEmptyEntries);
        if (rawTokens.Length == 0 || rawTokens.Length > 128) return res;
        int[] pat = new int[rawTokens.Length];
        for (int i = 0; i < rawTokens.Length; i++) {
            string tok = rawTokens[i].Trim();
            if (tok == "?" || tok == "??") {
                pat[i] = -1;
            } else {
                pat[i] = Convert.ToInt32(tok, 16) & 0xFF;
            }
        }

        string foundName;
        long modBase;
        int modSize;
        if (!TryGetModuleRaw(pid, moduleName, out foundName, out modBase, out modSize)) return res;

        long scanLimit = Math.Min((long)modSize, maxScanBytes > 0 ? (long)maxScanBytes : 32L * 1024L * 1024L);
        IntPtr hProc = OpenProcess(0x0010 | 0x1000, false, pid);
        if (hProc == IntPtr.Zero) return res;

        try {
            const int chunkSize = 1048576;
            int patLen = pat.Length;
            byte[] readBuf = new byte[chunkSize];
            byte[] workBuf = new byte[chunkSize + patLen];
            byte[] tailBuf = new byte[patLen];
            int carry = 0;
            long offset = 0;

            while (offset < scanLimit) {
                int toRead = (int)Math.Min((long)chunkSize, scanLimit - offset);
                IntPtr gotPtr = IntPtr.Zero;
                bool ok = ReadProcessMemory(hProc, new IntPtr(modBase + offset), readBuf, toRead, out gotPtr);
                int got = ok ? gotPtr.ToInt32() : 0;
                if (got <= 0) {
                    carry = 0;
                    offset += toRead;
                    continue;
                }

                if (carry > 0) {
                    Buffer.BlockCopy(tailBuf, 0, workBuf, 0, carry);
                }
                Buffer.BlockCopy(readBuf, 0, workBuf, carry, got);
                int total = carry + got;
                long workStartAddr = modBase + offset - carry;

                int maxIdx = total - patLen;
                for (int i = 0; i <= maxIdx; i++) {
                    bool matched = true;
                    for (int j = 0; j < patLen; j++) {
                        int expected = pat[j];
                        if (expected >= 0 && workBuf[i + j] != (byte)expected) {
                            matched = false;
                            break;
                        }
                    }
                    if (matched) {
                        long matchAddr = workStartAddr + i;
                        long resolvedAddr = matchAddr;
                        if (ripOffset >= 0 && ripInstrLen > 0) {
                            byte[] dispBuf = new byte[4];
                            IntPtr dRead = IntPtr.Zero;
                            if (ReadProcessMemory(hProc, new IntPtr(matchAddr + ripOffset), dispBuf, 4, out dRead) && dRead.ToInt32() == 4) {
                                int disp = BitConverter.ToInt32(dispBuf, 0);
                                resolvedAddr = matchAddr + ripInstrLen + (long)disp;
                            }
                        }
                        res["found"] = true;
                        res["moduleName"] = foundName;
                        res["address"] = matchAddr.ToString();
                        res["resolvedAddress"] = resolvedAddr.ToString();
                        res["rva"] = (matchAddr - modBase).ToString();
                        return res;
                    }
                }

                if (patLen > 1 && total >= patLen - 1) {
                    carry = patLen - 1;
                    Buffer.BlockCopy(workBuf, total - carry, tailBuf, 0, carry);
                } else {
                    carry = 0;
                }
                offset += got;
            }
        } catch {
            // ignore partial page read failures
        } finally {
            CloseHandle(hProc);
        }
        return res;
    }

    private static long ParseOffsetToken(string tok) {
        string s = (tok ?? "").Trim();
        if (string.IsNullOrEmpty(s)) return 0;
        bool neg = s.StartsWith("-");
        if (neg) s = s.Substring(1).Trim();
        else if (s.StartsWith("+")) s = s.Substring(1).Trim();
        long val = s.StartsWith("0x", StringComparison.OrdinalIgnoreCase)
            ? Convert.ToInt64(s.Substring(2), 16)
            : long.Parse(s);
        return neg ? -val : val;
    }

    private static object ReadTypedValue(IntPtr hProc, long addr, string valType, int maxLen) {
        if (addr <= 0x10000) return null;
        string vt = (valType ?? "i32").Trim().ToLowerInvariant();
        if (vt == "utf8" || vt == "utf16") {
            int cap = Math.Max(4, Math.Min(maxLen > 0 ? maxLen : 64, 512));
            int byteCap = vt == "utf16" ? cap * 2 : cap;
            byte[] sbuf = new byte[byteCap];
            IntPtr sRead = IntPtr.Zero;
            if (!ReadProcessMemory(hProc, new IntPtr(addr), sbuf, byteCap, out sRead)) return null;
            int got = sRead.ToInt32();
            if (got <= 0) return null;
            if (vt == "utf16") {
                int end = 0;
                while (end + 1 < got && !(sbuf[end] == 0 && sbuf[end + 1] == 0)) end += 2;
                return System.Text.Encoding.Unicode.GetString(sbuf, 0, end);
            }
            int end8 = 0;
            while (end8 < got && sbuf[end8] != 0) end8++;
            return System.Text.Encoding.UTF8.GetString(sbuf, 0, end8);
        }

        int size = 4;
        if (vt == "u8" || vt == "i8") size = 1;
        else if (vt == "u16" || vt == "i16") size = 2;
        else if (vt == "u64" || vt == "i64" || vt == "f64") size = 8;

        byte[] buf = new byte[8];
        IntPtr readPtr = IntPtr.Zero;
        if (!ReadProcessMemory(hProc, new IntPtr(addr), buf, size, out readPtr) || readPtr.ToInt32() < size) return null;

        switch (vt) {
            case "u8": return (int)buf[0];
            case "i8": return (int)(sbyte)buf[0];
            case "u16": return (int)BitConverter.ToUInt16(buf, 0);
            case "i16": return (int)BitConverter.ToInt16(buf, 0);
            case "u32": return BitConverter.ToUInt32(buf, 0);
            case "i32": return BitConverter.ToInt32(buf, 0);
            case "u64": return BitConverter.ToUInt64(buf, 0).ToString();
            case "i64": return BitConverter.ToInt64(buf, 0).ToString();
            case "f32": return Math.Round((double)BitConverter.ToSingle(buf, 0), 4);
            case "f64": return Math.Round(BitConverter.ToDouble(buf, 0), 4);
            default: return BitConverter.ToInt32(buf, 0);
        }
    }

    public static Dictionary<string, object> ReadPointerChains(int pid, string[] names, long[] bases, string[] offsetCsvs, string[] types, int[] lengths) {
        var res = new Dictionary<string, object>();
        var values = new Dictionary<string, object>();
        res["ok"] = false;
        res["values"] = values;
        if (pid <= 4 || names == null || names.Length == 0) return res;

        IntPtr hProc = OpenProcess(0x0010, false, pid);
        if (hProc == IntPtr.Zero) return res;

        try {
            byte[] ptrBuf = new byte[8];
            int count = Math.Min(names.Length, 40);
            for (int i = 0; i < count; i++) {
                string key = names[i];
                if (string.IsNullOrEmpty(key)) continue;
                long cur = (bases != null && i < bases.Length) ? bases[i] : 0;
                if (cur <= 0x10000) {
                    values[key] = null;
                    continue;
                }
                string csv = (offsetCsvs != null && i < offsetCsvs.Length) ? (offsetCsvs[i] ?? "") : "";
                string[] parts = csv.Split(new char[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                bool valid = true;
                for (int k = 0; k < parts.Length; k++) {
                    long off = ParseOffsetToken(parts[k]);
                    long nextAddr = cur + off;
                    if (k < parts.Length - 1) {
                        IntPtr pRead = IntPtr.Zero;
                        if (!ReadProcessMemory(hProc, new IntPtr(nextAddr), ptrBuf, 8, out pRead) || pRead.ToInt32() < 8) {
                            valid = false;
                            break;
                        }
                        cur = BitConverter.ToInt64(ptrBuf, 0);
                        if (cur <= 0x10000) {
                            valid = false;
                            break;
                        }
                    } else {
                        cur = nextAddr;
                    }
                }
                if (!valid) {
                    values[key] = null;
                    continue;
                }
                string vt = (types != null && i < types.Length) ? types[i] : "i32";
                int maxLen = (lengths != null && i < lengths.Length) ? lengths[i] : 64;
                values[key] = ReadTypedValue(hProc, cur, vt, maxLen);
            }
            res["ok"] = true;
        } finally {
            CloseHandle(hProc);
        }
        return res;
    }

    private static bool TryParseMatrix34f(byte[] buf, int off, out double x, out double y, out double z, out double headingDeg) {
        x = 0; y = 0; z = 0; headingDeg = 0;
        if (buf == null || off < 0 || off + 48 > buf.Length) return false;

        float rx = BitConverter.ToSingle(buf, off + 0);
        float ux = BitConverter.ToSingle(buf, off + 4);
        float fx = BitConverter.ToSingle(buf, off + 8);
        float px = BitConverter.ToSingle(buf, off + 12);

        float ry = BitConverter.ToSingle(buf, off + 16);
        float uy = BitConverter.ToSingle(buf, off + 20);
        float fy = BitConverter.ToSingle(buf, off + 24);
        float py = BitConverter.ToSingle(buf, off + 28);

        float rz = BitConverter.ToSingle(buf, off + 32);
        float uz = BitConverter.ToSingle(buf, off + 36);
        float fz = BitConverter.ToSingle(buf, off + 40);
        float pz = BitConverter.ToSingle(buf, off + 44);

        if (float.IsNaN(px) || float.IsInfinity(px) || float.IsNaN(py) || float.IsInfinity(py) || float.IsNaN(pz) || float.IsInfinity(pz)) return false;
        if (px < -6000f || px > 6000f || py < -500f || py > 3000f || pz < -5000f || pz > 5000f) return false;
        if (Math.Abs(px) < 0.05f && Math.Abs(pz) < 0.05f) return false;

        double lenR = (double)rx * rx + (double)ry * ry + (double)rz * rz;
        double lenU = (double)ux * ux + (double)uy * uy + (double)uz * uz;
        double lenF = (double)fx * fx + (double)fy * fy + (double)fz * fz;
        if (lenR < 0.85 || lenR > 1.15 || lenU < 0.85 || lenU > 1.15 || lenF < 0.85 || lenF > 1.15) return false;
        if (uy < 0.35f) return false;

        double dotRU = (double)rx * ux + (double)ry * uy + (double)rz * uz;
        double dotUF = (double)ux * fx + (double)uy * fy + (double)uz * fz;
        double dotRF = (double)rx * fx + (double)ry * fy + (double)rz * fz;
        if (Math.Abs(dotRU) > 0.12 || Math.Abs(dotUF) > 0.12 || Math.Abs(dotRF) > 0.12) return false;

        x = Math.Round((double)px, 2);
        y = Math.Round((double)py, 2);
        z = Math.Round((double)pz, 2);
        double rad = Math.Atan2((double)fx, (double)(-fz));
        headingDeg = Math.Round((rad * 180.0 / Math.PI + 360.0) % 360.0, 1);
        return true;
    }

    public static Dictionary<string, object> ReadBotwSavageWindPose(
        int pid,
        long playerInfoAddr,
        bool hasHint,
        double hintX,
        double hintY,
        double hintZ,
        int cachedActorOff,
        int cachedMtxOff
    ) {
        var res = new Dictionary<string, object>();
        res["ok"] = false;
        if (pid <= 4 || playerInfoAddr <= 0x10000) return res;

        IntPtr hProc = OpenProcess(0x0010, false, pid);
        if (hProc == IntPtr.Zero) return res;

        try {
            byte[] ptrBuf = new byte[8];
            IntPtr got = IntPtr.Zero;
            if (!ReadProcessMemory(hProc, new IntPtr(playerInfoAddr), ptrBuf, 8, out got) || got.ToInt32() < 8) {
                return res;
            }
            long playerInfoPtr = BitConverter.ToInt64(ptrBuf, 0);
            if (playerInfoPtr <= 0x100000 || playerInfoPtr >= 0x0000800000000000L) {
                return res;
            }

            if (cachedActorOff >= -2 && cachedMtxOff >= 0) {
                long targetObj = playerInfoPtr;
                bool ptrOk = true;
                if (cachedActorOff >= 0) {
                    if (ReadProcessMemory(hProc, new IntPtr(playerInfoPtr + cachedActorOff), ptrBuf, 8, out got) && got.ToInt32() == 8) {
                        targetObj = BitConverter.ToInt64(ptrBuf, 0);
                        ptrOk = (targetObj > 0x100000 && targetObj < 0x0000800000000000L);
                    } else {
                        ptrOk = false;
                    }
                }
                if (ptrOk) {
                    byte[] mtxBuf = new byte[48];
                    if (ReadProcessMemory(hProc, new IntPtr(targetObj + cachedMtxOff), mtxBuf, 48, out got) && got.ToInt32() == 48) {
                        double cx, cy, cz, ch;
                        if (TryParseMatrix34f(mtxBuf, 0, out cx, out cy, out cz, out ch)) {
                            res["ok"] = true;
                            res["x"] = cx;
                            res["y"] = cy;
                            res["z"] = cz;
                            res["headingDeg"] = ch;
                            res["actorOff"] = cachedActorOff;
                            res["mtxOff"] = cachedMtxOff;
                            return res;
                        }
                    }
                }
            }

            // Discovery path: inspect playerInfoPtr itself + pointer slots 0x00..0x220
            byte[] infoStruct = new byte[0x230];
            got = IntPtr.Zero;
            if (!ReadProcessMemory(hProc, new IntPtr(playerInfoPtr), infoStruct, infoStruct.Length, out got)) {
                return res;
            }
            int infoLen = got.ToInt32();
            if (infoLen < 8) {
                return res;
            }

            var targets = new List<KeyValuePair<int, long>>();
            targets.Add(new KeyValuePair<int, long>(-2, playerInfoPtr));
            var seenPtrs = new HashSet<long>();
            seenPtrs.Add(playerInfoPtr);

            // Check 0x80 (mPlayerActor) first if present
            if (infoLen >= 0x88) {
                long p80 = BitConverter.ToInt64(infoStruct, 0x80);
                if (p80 > 0x100000 && p80 < 0x0000800000000000L && seenPtrs.Add(p80)) {
                    targets.Add(new KeyValuePair<int, long>(0x80, p80));
                }
            }
            for (int off = 0; off + 8 <= infoLen; off += 8) {
                if (targets.Count >= 32) break;
                long cand = BitConverter.ToInt64(infoStruct, off);
                if (cand > 0x100000 && cand < 0x0000800000000000L && seenPtrs.Add(cand)) {
                    targets.Add(new KeyValuePair<int, long>(off, cand));
                }
            }

            byte[] actorBuf = new byte[0x600];
            double bestScore = double.MaxValue;
            int bestActorOff = -1;
            int bestMtxOff = -1;
            double bestX = 0, bestY = 0, bestZ = 0, bestHeading = 0;
            bool found = false;

            foreach (var kv in targets) {
                IntPtr aGot = IntPtr.Zero;
                if (!ReadProcessMemory(hProc, new IntPtr(kv.Value), actorBuf, actorBuf.Length, out aGot)) continue;
                int len = aGot.ToInt32();
                for (int mOff = 0; mOff + 48 <= len; mOff += 4) {
                    double px, py, pz, hd;
                    if (!TryParseMatrix34f(actorBuf, mOff, out px, out py, out pz, out hd)) continue;
                    double score = 1000.0;
                    if (hasHint) {
                        double dx = px - hintX;
                        double dy = py - hintY;
                        double dz = pz - hintZ;
                        score = Math.Sqrt(dx * dx + dy * dy + dz * dz);
                    } else {
                        score = (kv.Key == 0x80 ? 0.0 : 200.0) + (mOff >= 0x40 && mOff <= 0x480 ? 0.0 : 100.0);
                    }
                    if (!found || score < bestScore) {
                        found = true;
                        bestScore = score;
                        bestActorOff = kv.Key;
                        bestMtxOff = mOff;
                        bestX = px;
                        bestY = py;
                        bestZ = pz;
                        bestHeading = hd;
                    }
                }
            }

            if (found) {
                res["ok"] = true;
                res["x"] = bestX;
                res["y"] = bestY;
                res["z"] = bestZ;
                res["headingDeg"] = bestHeading;
                res["actorOff"] = bestActorOff;
                res["mtxOff"] = bestMtxOff;
            }
        } finally {
            CloseHandle(hProc);
        }
        return res;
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

Load-CachedNativeType 'gamebar-helper' $nativeSource $CacheDir

$script:SmtcLoaded = $false
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime -ErrorAction SilentlyContinue
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $script:SmtcLoaded = $true
} catch {
    $script:SmtcLoaded = $false
}

function Await-WinRt($op) {
    if ($null -eq $op) { return $null }
    $deadline = [DateTime]::UtcNow.AddMilliseconds(1500)
    while ($op.Status.ToString() -eq 'Started' -and [DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 15
    }
    if ($op.Status.ToString() -eq 'Completed') {
        return $op.GetResults()
    }
    return $null
}

function Get-MediaState {
    if (-not $script:SmtcLoaded) {
        return @{ hasSession = $false; supported = $false }
    }
    try {
        $mgr = Await-WinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync())
        if ($null -eq $mgr) { return @{ hasSession = $false; supported = $true } }
        $sess = $mgr.GetCurrentSession()
        if ($null -eq $sess) { return @{ hasSession = $false; supported = $true } }
        $pb = $sess.GetPlaybackInfo()
        $status = if ($pb) { $pb.PlaybackStatus.ToString() } else { 'Unknown' }
        $props = Await-WinRt ($sess.TryGetMediaPropertiesAsync())
        $thumbDataUrl = ''
        try {
            if ($props -and $props.Thumbnail) {
                $stream = Await-WinRt ($props.Thumbnail.OpenReadAsync())
                if ($stream -and $stream.Size -gt 0 -and $stream.Size -lt 524288) {
                    $size = [uint32]$stream.Size
                    $reader = [Windows.Storage.Streams.DataReader]::new($stream.GetInputStreamAt(0))
                    $null = Await-WinRt ($reader.LoadAsync($size))
                    $bytes = New-Object byte[] $size
                    $reader.ReadBytes($bytes)
                    $thumbDataUrl = "data:image/png;base64," + [Convert]::ToBase64String($bytes)
                    $reader.Dispose()
                    $stream.Dispose()
                }
            }
        } catch {}

        return @{
            hasSession = $true
            supported = $true
            appId = [string]$sess.SourceAppUserModelId
            status = $status
            isPlaying = ($status -eq 'Playing')
            title = if ($props) { [string]$props.Title } else { '' }
            artist = if ($props) { [string]$props.Artist } else { '' }
            album = if ($props) { [string]$props.AlbumTitle } else { '' }
            thumbnail = $thumbDataUrl
        }
    } catch {
        return @{ hasSession = $false; supported = $false }
    }
}

function Invoke-MediaAction([string]$action) {
    $handled = $false
    if ($script:SmtcLoaded) {
        try {
            $mgr = Await-WinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync())
            $sess = if ($mgr) { $mgr.GetCurrentSession() } else { $null }
            if ($sess) {
                if ($action -eq 'play_pause') {
                    $handled = [bool](Await-WinRt ($sess.TryTogglePlayPauseAsync()))
                } elseif ($action -eq 'next') {
                    $handled = [bool](Await-WinRt ($sess.TrySkipNextAsync()))
                } elseif ($action -eq 'prev') {
                    $handled = [bool](Await-WinRt ($sess.TrySkipPreviousAsync()))
                }
            }
        } catch {}
    }
    if (-not $handled) {
        if ($action -eq 'play_pause') { [GameBarBridge]::SendMediaVk(0xB3) }
        elseif ($action -eq 'next') { [GameBarBridge]::SendMediaVk(0xB0) }
        elseif ($action -eq 'prev') { [GameBarBridge]::SendMediaVk(0xB1) }
    }
    return (Get-MediaState)
}

function Get-Brightness {
    try {
        $b = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1
        if ($b) {
            return @{ supported = $true; level = [int]$b.CurrentBrightness }
        }
    } catch {}
    return @{ supported = $false; level = -1 }
}

function Set-Brightness([int]$level) {
    $clamped = [Math]::Max(0, [Math]::Min(100, $level))
    try {
        $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1
        if ($m) {
            $null = Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]$clamped }
            return @{ supported = $true; level = $clamped }
        }
    } catch {}
    return @{ supported = $false; level = -1 }
}

function Get-TopProcesses {
    $list = @()
    try {
        $procs = Get-Process | Where-Object { $_.Id -gt 4 -and $_.WorkingSet64 -gt 30MB } | Sort-Object WorkingSet64 -Descending | Select-Object -First 22
        foreach ($p in $procs) {
            $cpuSec = 0
            try { $cpuSec = [Math]::Round($p.CPU, 1) } catch {}
            $list += @{
                pid = [int]$p.Id
                name = [string]$p.ProcessName
                ramMb = [int][Math]::Round($p.WorkingSet64 / 1MB)
                cpuSec = $cpuSec
                title = [string]$p.MainWindowTitle
            }
        }
    } catch {}
    return $list
}

function Get-PerfNative([bool]$skipGpuCounter = $false) {
    $power = [GameBarBridge]::GetPowerAndBattery()
    $dwm = [GameBarBridge]::GetDwmTiming()
    $gpuPct = $null
    if (-not $skipGpuCounter) {
        try {
            $samples = Get-Counter '\GPU Engine(*engtype_3D)\Utilization Percentage' -ErrorAction Stop
            if ($samples -and $samples.CounterSamples) {
                $sum = ($samples.CounterSamples | Measure-Object -Property CookedValue -Sum).Sum
                $gpuPct = [Math]::Max(0, [Math]::Min(100, [int][Math]::Round($sum)))
            }
        } catch {}
    }

    return @{
        power = $power
        dwm = $dwm
        gpuPercentFallback = $gpuPct
        timestampMs = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    }
}

function Get-RuntimeSafetySnapshot([int]$targetPid = 0) {
    $found = New-Object System.Collections.Generic.List[string]
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)

    foreach ($pName in [GameBarBridge]::GetRunningAntiCheatProcesses()) {
        if ($pName -and $seen.Add($pName)) {
            $found.Add([string]$pName)
        }
    }

    $serviceNames = @(
        'vgc', 'vgk', 'BEService', 'EasyAntiCheat', 'EasyAntiCheat_EOS',
        'EAAntiCheatService', 'AntiCheatExpert Service', 'HoYoKProtect',
        'NeacSafe64', 'randgrid', 'FACEITService'
    )
    try {
        $svcs = Get-Service -Name $serviceNames -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Running' }
        foreach ($svc in $svcs) {
            if ($svc.Name -and $seen.Add($svc.Name)) {
                $found.Add([string]$svc.Name)
            }
        }
    } catch {}

    $extCount = 0
    if ($targetPid -gt 4) {
        try {
            $conns = Get-NetTCPConnection -OwningProcess $targetPid -State Established -ErrorAction SilentlyContinue
            foreach ($c in $conns) {
                $remote = [string]$c.RemoteAddress
                if ($remote -and $remote -ne '127.0.0.1' -and $remote -ne '::1' -and $remote -ne '0.0.0.0' -and $remote -ne '::') {
                    $extCount++
                }
            }
        } catch {}
    }

    return @{
        runningAntiCheat = @($found)
        activeExternalConnections = $extCount
    }
}

$loopTick = 0
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $loopTick++
    if ($ParentPid -gt 0 -and ($loopTick % 10 -eq 0)) {
        try {
            $proc = Get-Process -Id $ParentPid -ErrorAction Stop
            if ($proc.HasExited) { break }
        } catch {
            break
        }
    }

    $trimmed = $line.Trim()
    if (-not $trimmed) { continue }

    $req = $null
    try {
        $req = $trimmed | ConvertFrom-Json
    } catch {
        continue
    }

    $id = $req.id
    $cmd = [string]$req.cmd
    $a = $req.args

    try {
        $data = $null
        switch ($cmd) {
            'ping' { $data = @{ pong = $true } }
            'audio_state' {
                $data = @{
                    output = [GameBarBridge]::GetEndpointInfo(0)
                    input = [GameBarBridge]::GetEndpointInfo(1)
                    sessions = @([GameBarBridge]::GetSessions())
                }
            }
            'audio_set_master' {
                $vol = if ($null -ne $a.volume) { [int]$a.volume } else { -1 }
                $mute = if ($null -ne $a.muted) { if ([bool]$a.muted) { 1 } else { 0 } } else { -1 }
                [GameBarBridge]::SetEndpointVolume(0, $vol, $mute)
                $data = @{
                    output = [GameBarBridge]::GetEndpointInfo(0)
                    input = [GameBarBridge]::GetEndpointInfo(1)
                    sessions = @([GameBarBridge]::GetSessions())
                }
            }
            'audio_set_mic' {
                $vol = if ($null -ne $a.volume) { [int]$a.volume } else { -1 }
                $mute = if ($null -ne $a.muted) { if ([bool]$a.muted) { 1 } else { 0 } } else { -1 }
                [GameBarBridge]::SetEndpointVolume(1, $vol, $mute)
                $data = @{
                    output = [GameBarBridge]::GetEndpointInfo(0)
                    input = [GameBarBridge]::GetEndpointInfo(1)
                    sessions = @([GameBarBridge]::GetSessions())
                }
            }
            'audio_set_session' {
                $pidVal = [int]$a.pid
                $vol = if ($null -ne $a.volume) { [int]$a.volume } else { -1 }
                $mute = if ($null -ne $a.muted) { if ([bool]$a.muted) { 1 } else { 0 } } else { -1 }
                $ok = [GameBarBridge]::SetSessionVolume($pidVal, $vol, $mute)
                $data = @{ updated = $ok; sessions = @([GameBarBridge]::GetSessions()) }
            }
            'audio_set_default_device' {
                $ok = [GameBarBridge]::SetDefaultEndpoint([string]$a.deviceId)
                $data = @{
                    updated = $ok
                    output = [GameBarBridge]::GetEndpointInfo(0)
                    input = [GameBarBridge]::GetEndpointInfo(1)
                }
            }
            'media_state' { $data = Get-MediaState }
            'media_action' { $data = Invoke-MediaAction ([string]$a.action) }
            'perf_native' { $data = Get-PerfNative ([bool]$a.skipGpuCounter) }
            'brightness_get' { $data = Get-Brightness }
            'brightness_set' { $data = Set-Brightness ([int]$a.level) }
            'processes_top' { $data = @(Get-TopProcesses) }
            'window_get_foreground' { $data = [GameBarBridge]::GetForegroundInfo() }
            'window_focus' {
                $hwndParsed = [Int64]::Parse([string]$a.hwnd)
                $data = @{ focused = [GameBarBridge]::ForceFocusHwnd($hwndParsed) }
            }
            'safety_runtime_check' {
                $targetPid = if ($null -ne $a.pid) { [int]$a.pid } else { 0 }
                $data = Get-RuntimeSafetySnapshot $targetPid
            }
            'oodle_decompress_file' {
                $data = @{ base64 = [GameBarBridge]::DecompressOodleFile([string]$a.dllPath, [string]$a.filePath) }
            }
            'memory_module_info' {
                $data = [GameBarBridge]::GetModuleInfo([int]$a.pid, [string]$a.moduleName)
            }
            'memory_aob_scan' {
                $maxBytes = if ($null -ne $a.maxScanBytes) { [int]$a.maxScanBytes } else { 0 }
                $ripOff = if ($null -ne $a.ripOffset) { [int]$a.ripOffset } else { -1 }
                $ripLen = if ($null -ne $a.ripInstrLen) { [int]$a.ripInstrLen } else { 0 }
                $data = [GameBarBridge]::ScanModuleAob([int]$a.pid, [string]$a.moduleName, [string]$a.pattern, $maxBytes, $ripOff, $ripLen)
            }
            'memory_read_batch' {
                $fields = @($a.fields)
                if ($fields.Count -eq 0) {
                    $data = @{ ok = $true; values = @{} }
                } else {
                    $names = [string[]]@($fields | ForEach-Object { [string]$_.name })
                    $bases = [long[]]@($fields | ForEach-Object { [Int64]::Parse([string]$_.baseAddress) })
                    $csvs = [string[]]@($fields | ForEach-Object { [string]$_.offsetsCsv })
                    $types = [string[]]@($fields | ForEach-Object { [string]$_.type })
                    $lens = [int[]]@($fields | ForEach-Object { if ($null -ne $_.length) { [int]$_.length } else { 64 } })
                    $data = [GameBarBridge]::ReadPointerChains([int]$a.pid, $names, $bases, $csvs, $types, $lens)
                }
            }
            'gps_read_botw_sw' {
                $pAddr = [Int64]::Parse([string]$a.playerInfoAddr)
                $hasHint = ($null -ne $a.hintX -and $null -ne $a.hintZ)
                $hx = if ($hasHint) { [double]$a.hintX } else { 0.0 }
                $hy = if ($null -ne $a.hintY) { [double]$a.hintY } else { 0.0 }
                $hz = if ($hasHint) { [double]$a.hintZ } else { 0.0 }
                $cActor = if ($null -ne $a.cachedActorOff) { [int]$a.cachedActorOff } else { -1 }
                $cMtx = if ($null -ne $a.cachedMtxOff) { [int]$a.cachedMtxOff } else { -1 }
                $data = [GameBarBridge]::ReadBotwSavageWindPose([int]$a.pid, $pAddr, $hasHint, $hx, $hy, $hz, $cActor, $cMtx)
            }
            default { throw "Unknown helper command: $cmd" }
        }
        $resp = @{ id = $id; ok = $true; data = $data } | ConvertTo-Json -Depth 7 -Compress
        [Console]::Out.WriteLine($resp)
        [Console]::Out.Flush()
    } catch {
        $errResp = @{ id = $id; ok = $false; error = [string]$_.Exception.Message } | ConvertTo-Json -Compress
        [Console]::Out.WriteLine($errResp)
        [Console]::Out.Flush()
    }
}
