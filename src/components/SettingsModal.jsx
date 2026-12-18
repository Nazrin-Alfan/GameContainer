import { useEffect, useRef, useState } from 'react';
import {
  CloseIcon,
  CpuIcon,
  FolderIcon,
  RefreshIcon,
  SmartphoneIcon,
  SparklesIcon,
  TrashIcon,
  WifiIcon,
} from './Icons.jsx';

const AI_PRESETS = [
  {
    id: 'antigravity',
    label: 'Antigravity (ACP)',
    protocol: 'acp',
    baseUrl: '',
    model: '',
    acpCommand: 'agy',
    acpArgs: 'acp',
    keyPlaceholder: 'Tidak butuh API key (Login via agy)',
    note: 'Murni protokol agy acp (seperti T3 Code), pakai login Antigravity lokal.',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    model: 'gemini-2.5-flash',
    keyPlaceholder: 'AIza...',
    note: 'Cepat, multimodal Vision (Lihat Layar), ada free tier.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    keyPlaceholder: 'sk-...',
    note: 'OpenAI API resmi.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'google/gemini-2.5-flash',
    keyPlaceholder: 'sk-or-...',
    note: 'Akses banyak model (Claude, Gemini, Llama, DeepSeek) via 1 key.',
  },
  {
    id: 'groq',
    label: 'Groq',
    protocol: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    keyPlaceholder: 'gsk_...',
    note: 'Inferensi super cepat + free tier.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    protocol: 'openai',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    keyPlaceholder: 'sk-...',
    note: 'DeepSeek API resmi.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-3-7-sonnet-latest',
    keyPlaceholder: 'sk-ant-...',
    note: 'Claude API resmi (Vision & analisis mendalam).',
  },
  {
    id: 'ollama',
    label: 'Ollama (Lokal)',
    protocol: 'ollama',
    baseUrl: 'http://127.0.0.1:11434',
    model: 'qwen2.5:7b',
    keyPlaceholder: 'Kosongkan untuk lokal',
    note: '100% gratis & offline di PC Anda.',
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (Lokal)',
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:1234/v1',
    model: 'local-model',
    keyPlaceholder: 'Kosongkan atau isi dummy',
    note: 'Server lokal OpenAI-compatible port 1234.',
  },
  {
    id: 'custom',
    label: 'Custom URL',
    protocol: 'openai',
    baseUrl: 'https://api.example.com/v1',
    model: '',
    keyPlaceholder: 'API Key / Bearer Token (opsional)',
    note: 'Proxy, vLLM, LiteLLM, Azure OpenAI proxy, atau endpoint sendiri.',
  },
];

const EMULATOR_PRESETS = [
  { name: 'PCSX2 (PS2)', argsTemplate: '-batch -fullscreen "{rom}"', extensions: '.iso,.chd,.cso,.gz' },
  { name: 'Dolphin (GC/Wii)', argsTemplate: '-b -e "{rom}"', extensions: '.iso,.rvz,.gcz,.wbfs' },
  { name: 'RPCS3 (PS3)', argsTemplate: '--no-gui "{rom}"', extensions: '.bin' },
  { name: 'Switch (Ryujinx/Eden)', argsTemplate: '"{rom}"', extensions: '.nsp,.xci' },
  { name: 'PPSSPP (PSP)', argsTemplate: '"{rom}"', extensions: '.iso,.cso' },
  { name: 'DuckStation (PS1)', argsTemplate: '-batch -fullscreen "{rom}"', extensions: '.chd,.cue,.bin,.pbp' },
  { name: 'Cemu (Wii U)', argsTemplate: '-f -g "{rom}"', extensions: '.wux,.wud,.rpx' },
  { name: 'RetroArch', argsTemplate: '-f -L "cores\\core.dll" "{rom}"', extensions: '.sfc,.nes,.gba,.md,.n64,.z64' },
  { name: 'Custom', argsTemplate: '"{rom}"', extensions: '.iso,.chd,.nsp,.xci,.rvz' },
];

export function SettingsModal({
  settings,
  initialTab = 'general',
  onClose,
  onSaveSettings,
  onImportSteam,
  onImportEpic,
  onImportRiot,
  onImportRockstar,
  onImportUbisoft,
  onImportGog,
  onImportDecompBuddy,
  onImportAllLaunchers,
  onScanEmulator,
  onExportJson,
  onImportJson,
}) {
  const [tab, setTab] = useState(initialTab); // 'general' | 'library' | 'keys' | 'backup'
  const modalRef = useRef(null);

  useEffect(() => {
    const focusFirst = () => {
      const el = modalRef.current?.querySelector('[data-nav-item]:not([disabled]), button:not([disabled])');
      if (el && typeof el.focus === 'function') el.focus({ preventScroll: true });
    };
    const raf = window.requestAnimationFrame(focusFirst);
    const tabs = ['general', 'library', 'ai', 'mobile', 'keys', 'backup'];
    const onTabSwitch = (e) => {
      if (e.detail?.modal !== 'settings') return;
      setTab((cur) => {
        const idx = Math.max(0, tabs.indexOf(cur));
        const next = e.detail.dir === 'nextTab' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
        return tabs[next];
      });
    };
    window.addEventListener('gc-modal-tab', onTabSwitch);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('gc-modal-tab', onTabSwitch);
    };
  }, []);
  const normalizeSnapshot = (val) =>
    JSON.stringify({
      ...(val || {}),
      emulators: Array.isArray(val?.emulators) ? val.emulators : [],
    });
  const [form, setForm] = useState({
    ...settings,
    emulators: Array.isArray(settings?.emulators) ? settings.emulators.map((e) => ({ ...e })) : [],
  });
  const [savedJson, setSavedJson] = useState(() =>
    normalizeSnapshot({
      ...settings,
      emulators: Array.isArray(settings?.emulators) ? settings.emulators.map((e) => ({ ...e })) : [],
    })
  );
  const hasUnsavedChanges = normalizeSnapshot(form) !== savedJson;
  const [showKeys, setShowKeys] = useState(false);
  const [busyAction, setBusyAction] = useState('');
  const [igdbTestState, setIgdbTestState] = useState({ testing: false, ok: null, message: '' });
  const [aiTestState, setAiTestState] = useState({ testing: false, ok: null, message: '' });
  const [aiModels, setAiModels] = useState([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [hwProfile, setHwProfile] = useState(null);
  const [loadingHw, setLoadingHw] = useState(false);
  const [gameBarStatus, setGameBarStatus] = useState(null);
  const [gameBarBusy, setGameBarBusy] = useState(false);
  const [gameBarFeedback, setGameBarFeedback] = useState({ ok: null, message: '' });
  const [mobileStatus, setMobileStatus] = useState(null);
  const [mobileBusy, setMobileBusy] = useState(false);
  const [mobilePortInput, setMobilePortInput] = useState(String(settings?.mobileCompanionPort || 47821));
  const [mobileInterfaceIp, setMobileInterfaceIp] = useState(String(settings?.mobileCompanionInterfaceIp || ''));
  const [mobileCopyMsg, setMobileCopyMsg] = useState('');
  const [mobileError, setMobileError] = useState('');
  const [updaterState, setUpdaterState] = useState(null);
  const [romIndexInfo, setRomIndexInfo] = useState(null);
  const [romScanning, setRomScanning] = useState(false);
  const [romScanProgress, setRomScanProgress] = useState(null);

  useEffect(() => {
    if (tab !== 'library') return undefined;
    let alive = true;
    window.api.getRomIndexStatus?.().then((info) => {
      if (alive && info) setRomIndexInfo(info);
    });
    const unsub = window.api.onRomScanProgress?.((p) => {
      if (alive) setRomScanProgress(p);
    });
    return () => {
      alive = false;
      unsub?.();
    };
  }, [tab]);

  useEffect(() => {
    if (tab !== 'mobile') return undefined;
    let alive = true;
    window.api
      .mobileGetStatus()
      .then((st) => {
        if (!alive || !st) return;
        setMobileStatus(st);
        if (st.port) setMobilePortInput(String(st.port));
        if (st.selectedIp && !mobileInterfaceIp) setMobileInterfaceIp(st.selectedIp);
      })
      .catch(() => {});
    const unsub = window.api.onMobileStatusChanged?.((st) => {
      if (alive && st) setMobileStatus(st);
    });
    return () => {
      alive = false;
      unsub?.();
    };
  }, [tab]);

  const applyMobileConfig = async ({ enabled, port, preferredIp }) => {
    setMobileBusy(true);
    setMobileError('');
    try {
      const res = await window.api.mobileSetConfig({ enabled, port, preferredIp });
      if (res) {
        setMobileStatus(res);
        if (res.settings) {
          setForm((p) => ({
            ...p,
            mobileCompanionEnabled: res.settings.mobileCompanionEnabled,
            mobileCompanionPort: res.settings.mobileCompanionPort,
            mobileCompanionInterfaceIp: res.settings.mobileCompanionInterfaceIp,
          }));
        }
        if (res.ok === false && res.error) {
          setMobileError(res.error);
        }
      }
    } catch (err) {
      setMobileError(err?.message || 'Gagal memperbarui konfigurasi Mobile Companion.');
    } finally {
      setMobileBusy(false);
    }
  };

  useEffect(() => {
    if (tab !== 'general') return undefined;
    let alive = true;
    window.api
      .getGameBarHomeStatus()
      .then((st) => {
        if (alive && st) setGameBarStatus(st);
      })
      .catch(() => {});
    window.api
      .updaterGetState?.()
      .then((st) => {
        if (alive && st) setUpdaterState(st);
      })
      .catch(() => {});
    const unsubUpdater = window.api.onUpdaterStateChanged?.((st) => {
      if (alive && st) setUpdaterState(st);
    });
    return () => {
      alive = false;
      unsubUpdater?.();
    };
  }, [tab]);

  const handleToggleGameBarPriority = async (suppress) => {
    setGameBarBusy(true);
    setGameBarFeedback({ ok: null, message: '' });
    try {
      const res = await window.api.setGameBarHomeSuppressed(suppress);
      if (res?.ok) {
        setForm((p) => ({ ...p, suppressXboxGameBarHome: Boolean(suppress) }));
        setGameBarStatus(res);
        setGameBarFeedback({ ok: true, message: res.message || '' });
      } else {
        setGameBarFeedback({
          ok: false,
          message: res?.error || 'Gagal memperbarui pengaturan Xbox Game Bar.',
        });
      }
    } catch (err) {
      setGameBarFeedback({
        ok: false,
        message: err?.message || 'Gagal memperbarui pengaturan Xbox Game Bar.',
      });
    } finally {
      setGameBarBusy(false);
    }
  };

  useEffect(() => {
    if (tab !== 'ai' || hwProfile) return undefined;
    let alive = true;
    setLoadingHw(true);
    window.api
      .getHardwareProfile(false)
      .then((prof) => {
        if (alive && prof) setHwProfile(prof);
      })
      .finally(() => {
        if (alive) setLoadingHw(false);
      });
    return () => {
      alive = false;
    };
  }, [tab, hwProfile]);

  const handleSelectAiPreset = (preset) => {
    setAiTestState({ testing: false, ok: null, message: '' });
    setAiModels([]);
    setForm((p) => ({
      ...p,
      aiProvider: preset.id,
      aiProtocol: preset.protocol,
      aiBaseUrl: preset.baseUrl,
      aiModel: preset.protocol === 'acp' ? (preset.model || '') : (preset.model || p.aiModel || ''),
      ...(preset.protocol === 'acp'
        ? {
            aiAcpCommand: preset.acpCommand || p.aiAcpCommand || 'agy',
            aiAcpArgs: preset.acpArgs ?? p.aiAcpArgs ?? 'acp',
          }
        : {}),
    }));
  };

  const handleListAiModels = async () => {
    setLoadingModels(true);
    setAiTestState({ testing: false, ok: null, message: '' });
    try {
      const res = await window.api.aiListModels({
        aiProvider: form.aiProvider,
        aiProtocol: form.aiProtocol,
        aiBaseUrl: form.aiBaseUrl,
        aiApiKey: form.aiApiKey,
        aiCustomHeaders: form.aiCustomHeaders,
        aiAcpCommand: form.aiAcpCommand,
        aiAcpArgs: form.aiAcpArgs,
        aiAcpPermissionMode: form.aiAcpPermissionMode,
      });
      if (res?.ok && Array.isArray(res.models)) {
        setAiModels(res.models);
        if (res.models.length > 0 && !form.aiModel) {
          setForm((p) => ({ ...p, aiModel: res.models[0] }));
        }
      } else {
        setAiTestState({ testing: false, ok: false, message: res?.error || 'Gagal memuat daftar model.' });
      }
    } finally {
      setLoadingModels(false);
    }
  };

  const handleTestAi = async () => {
    setAiTestState({ testing: true, ok: null, message: '' });
    try {
      const res = await window.api.aiTestConnection({
        aiProvider: form.aiProvider,
        aiProtocol: form.aiProtocol,
        aiBaseUrl: form.aiBaseUrl,
        aiModel: form.aiModel,
        aiApiKey: form.aiApiKey,
        aiCustomHeaders: form.aiCustomHeaders,
        aiAcpCommand: form.aiAcpCommand,
        aiAcpArgs: form.aiAcpArgs,
        aiAcpPermissionMode: form.aiAcpPermissionMode,
      });
      setAiTestState({
        testing: false,
        ok: Boolean(res?.ok),
        message: res?.ok ? res.message : res?.error || 'Gagal terhubung ke provider AI.',
      });
    } catch (err) {
      setAiTestState({ testing: false, ok: false, message: err?.message || 'Gagal menguji AI.' });
    }
  };

  const handleAcpLogin = async () => {
    setAiTestState({ testing: false, ok: null, message: '' });
    try {
      const res = await window.api.aiAcpLogin({
        aiAcpCommand: form.aiAcpCommand,
        aiAcpArgs: form.aiAcpArgs,
      });
      setAiTestState({
        testing: false,
        ok: Boolean(res?.ok),
        message: res?.ok ? res.message : res?.error || 'Gagal membuka login Antigravity.',
      });
    } catch (err) {
      setAiTestState({ testing: false, ok: false, message: err?.message || 'Gagal membuka login Antigravity.' });
    }
  };

  const handlePickAcpCommand = async () => {
    const exe = await window.api.pickExecutable();
    if (exe) {
      setAiTestState({ testing: false, ok: null, message: '' });
      setForm((p) => ({ ...p, aiAcpCommand: exe }));
    }
  };

  const handleRefreshHw = async () => {
    setLoadingHw(true);
    try {
      const prof = await window.api.getHardwareProfile(true);
      if (prof) setHwProfile(prof);
    } finally {
      setLoadingHw(false);
    }
  };

  const handleTestIgdb = async () => {
    setIgdbTestState({ testing: true, ok: null, message: '' });
    try {
      const res = await window.api.testIgdbConnection({
        clientId: form.igdbClientId || '',
        clientSecret: form.igdbClientSecret || '',
      });
      setIgdbTestState({
        testing: false,
        ok: Boolean(res?.ok),
        message: res?.ok ? res.message : res?.error || 'Gagal menguji koneksi IGDB.',
      });
    } catch (err) {
      setIgdbTestState({
        testing: false,
        ok: false,
        message: err?.message || 'Gagal menguji koneksi IGDB.',
      });
    }
  };

  const addEmulatorPreset = (preset) => {
    const id = `emu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setForm((prev) => ({
      ...prev,
      emulators: [
        ...(prev.emulators || []),
        {
          id,
          name: preset.name,
          executablePath: '',
          romsFolder: '',
          argsTemplate: preset.argsTemplate,
          extensions: preset.extensions,
        },
      ],
    }));
  };

  const updateEmulator = (id, patch) => {
    setForm((prev) => ({
      ...prev,
      emulators: (prev.emulators || []).map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  };

  const removeEmulator = (id) => {
    setForm((prev) => ({
      ...prev,
      emulators: (prev.emulators || []).filter((e) => e.id !== id),
    }));
  };

  const handlePickEmulatorExe = async (id) => {
    const exe = await window.api.pickExecutable();
    if (exe) updateEmulator(id, { executablePath: exe });
  };

  const handlePickEmulatorRoms = async (id) => {
    const folder = await window.api.pickFolder();
    if (folder) updateEmulator(id, { romsFolder: folder });
  };

  const handleScanEmulatorProfile = async (profile) => {
    if (!onScanEmulator) return;
    setBusyAction(`emu-${profile.id}`);
    try {
      await onSaveSettings(form);
      await onScanEmulator(profile);
    } finally {
      setBusyAction('');
    }
  };

  const handlePickFolder = async (field) => {
    const folder = await window.api.pickFolder();
    if (folder) {
      setForm((prev) => ({ ...prev, [field]: folder }));
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSavedJson(normalizeSnapshot(form));
    await onSaveSettings(form);
    onClose();
  };

  const runImporter = async (key, fn) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4">
      <div
        ref={modalRef}
        data-modal-root="settings"
        role="dialog"
        aria-modal="true"
        className="unr-modal-panel w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 unr-modal-header flex items-center justify-between px-6 py-3.5">
          <h2 className="unr-tech text-xs text-white tracking-wider">PENGATURAN</h2>
          <button
            type="button"
            data-nav-item="true"
            onClick={onClose}
            className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-[var(--theme-accent)] hover:bg-white/10 transition"
            aria-label="Tutup Pengaturan"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Category Pill Tabs */}
        <div className="shrink-0 flex items-center gap-1.5 px-6 py-2.5 border-b border-white/8 bg-[rgba(var(--theme-deep-rgb),0.4)] overflow-x-auto no-scrollbar">
          {[
            { id: 'general', label: 'Umum & Launch' },
            { id: 'library', label: 'Launcher & Emulator' },
            { id: 'ai', label: 'AI Companion' },
            { id: 'mobile', label: 'Mobile Companion' },
            { id: 'keys', label: 'API Keys' },
            { id: 'backup', label: 'Backup & Data' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              data-nav-item="true"
              onClick={() => setTab(t.id)}
              className={`gb-focus shrink-0 whitespace-nowrap px-3 py-1.5 rounded-lg text-xs transition ${
                tab === t.id
                  ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)] font-bold shadow-sm'
                  : 'text-[#DCEBD2]/70 hover:text-white hover:bg-white/8 font-semibold'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSave} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
          {tab === 'general' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-[#DCEBD2]/80 mb-2">
                  Perilaku Window Saat Game Berjalan
                </label>
                <div className="space-y-2">
                  {[
                    {
                      id: 'minimize-restore',
                      title: 'Minimize & muncul lagi otomatis (Direkomendasikan)',
                      desc: 'Minimize saat game berjalan, lalu tampil kembali setelah game ditutup.',
                    },
                    {
                      id: 'minimize-only',
                      title: 'Minimize saja',
                      desc: 'Minimize ke taskbar saat game dibuka tanpa muncul otomatis.',
                    },
                    {
                      id: 'stay-open',
                      title: 'Biarkan terbuka',
                      desc: 'Window UNRENDERED LAUNCHER tetap terbuka di background.',
                    },
                  ].map((opt) => (
                    <label
                      key={opt.id}
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition ${
                        form.launchBehavior === opt.id
                          ? 'bg-[#12340A] border-[#D8FF3D]'
                          : 'bg-[#041000]/60 border-white/10 hover:border-white/20'
                      }`}
                    >
                      <input
                        type="radio"
                        name="launchBehavior"
                        checked={form.launchBehavior === opt.id}
                        onChange={() => setForm((p) => ({ ...p, launchBehavior: opt.id }))}
                        className="mt-1 accent-[#D8FF3D]"
                      />
                      <div>
                        <div className="text-sm font-medium text-white">{opt.title}</div>
                        <div className="text-xs text-[#DCEBD2]/65">{opt.desc}</div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-white">Masuk Big Picture otomatis saat Controller terhubung</div>
                  <div className="text-xs text-[#DCEBD2]/65">Anda tetap bisa toggle kapan saja lewat tombol View atau ikon Gamepad.</div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.autoBigPictureOnGamepad)}
                  onChange={(e) => setForm((p) => ({ ...p, autoBigPictureOnGamepad: e.target.checked }))}
                  className="w-4 h-4 accent-[#D8FF3D]"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-white">Efek Suara Navigasi UI (Konsol)</div>
                  <div className="text-xs text-[#DCEBD2]/65">Suara hover, konfirmasi, dan launch halus bergaya konsol.</div>
                </div>
                <input
                  type="checkbox"
                  checked={form.uiSounds !== false}
                  onChange={(e) => setForm((p) => ({ ...p, uiSounds: e.target.checked }))}
                  className="w-4 h-4 accent-[#D8FF3D]"
                />
              </label>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-white">Putar Otomatis Trailer Video HD (Steam)</div>
                  <div className="text-xs text-[#DCEBD2]/65">Memutar cuplikan trailer 1080p langsung di latar belakang saat game disorot.</div>
                </div>
                <input
                  type="checkbox"
                  checked={form.autoPlayTrailers !== false}
                  onChange={(e) => setForm((p) => ({ ...p, autoPlayTrailers: e.target.checked }))}
                  className="w-4 h-4 accent-[#D8FF3D]"
                />
              </label>

                <div className="pt-2 border-t border-white/10 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#DCEBD2]/80">
                    Tema Spasial &amp; Atmosfer Konsol
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {[
                      { id: 'unrendered', name: 'UNRENDERED (Default)', desc: 'Phosphor emerald, lime #D8FF3D & ordered-dither' },
                      { id: 'cinema-vault', name: 'Cinema Vault', desc: 'Obsidian gelap #080A0C sinematik & aksen volt #D8FF3D' },
                      { id: 'obsidian-ps5', name: 'Obsidian Cinema', desc: 'Biru obsidian gelap & sutra perak konsol' },
                      { id: 'cyber-deck', name: 'Neon Cyber Deck', desc: 'Grid perspektif cyan & magenta' },
                      { id: 'frosted-glass', name: 'Frosted Emerald', desc: 'Kaca buram mint & violet bercahaya' },
                    ].map((preset) => {
                      const active = (form.themePreset || 'unrendered') === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            setForm((p) => ({ ...p, themePreset: preset.id }));
                            setSavedJson((prev) => {
                              try {
                                return JSON.stringify({ ...JSON.parse(prev), themePreset: preset.id });
                              } catch {
                                return prev;
                              }
                            });
                            onSaveSettings?.({ themePreset: preset.id });
                          }}
                          className={`p-3 rounded-xl border text-left transition ${
                            active
                              ? 'bg-[#12340A] border-[#D8FF3D]'
                              : 'bg-[#041000]/65 border-white/10 hover:border-[#D8FF3D]/45'
                          }`}
                        >
                          <div className="text-xs font-bold text-white">{preset.name}</div>
                          <div className="text-[11px] text-[#DCEBD2]/70 mt-0.5">{preset.desc}</div>
                        </button>
                      );
                    })}
                  </div>

                  {form.aiEnabled && (
                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/65 border border-white/10">
                    <div>
                      <div className="text-sm font-medium text-white">Mode Kapsul AI In-Game (188×44)</div>
                      <div className="text-xs text-[#DCEBD2]/65">Atur kapan kapsul AI melayang di pojok kanan atas saat game offline berjalan.</div>
                    </div>
                    <select
                      value={form.inGameCapsuleMode || 'stealth'}
                      onChange={(e) => setForm((p) => ({ ...p, inGameCapsuleMode: e.target.value }))}
                      className="px-3 py-1.5 rounded-lg bg-[#0D2405] border border-[#D8FF3D]/35 text-xs font-semibold text-white"
                    >
                      <option value="stealth">Auto-Fade Stealth (6 dtk)</option>
                      <option value="always">Selalu Tampil</option>
                      <option value="hidden">Sembunyikan (Buka via Hotkey)</option>
                    </select>
                  </div>
                  )}

                  <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                    <div>
                      <div className="text-sm font-medium text-white">Ambient Soundscape Konsol</div>
                      <div className="text-xs text-[#DCEBD2]/65">Musik latar lembut yang otomatis mengecil saat trailer berbunyi atau game berjalan.</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={form.ambientSoundscape !== false}
                      onChange={(e) => setForm((p) => ({ ...p, ambientSoundscape: e.target.checked }))}
                      className="w-4 h-4 accent-[#D8FF3D]"
                    />
                  </label>

                  <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                    <div>
                      <div className="text-sm font-medium text-white">Getaran Haptics Controller (Dual-Rumble)</div>
                      <div className="text-xs text-[#DCEBD2]/65">Memberi feedback getaran lembut saat navigasi dan launch game.</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={form.gamepadHaptics !== false}
                      onChange={(e) => setForm((p) => ({ ...p, gamepadHaptics: e.target.checked }))}
                      className="w-4 h-4 accent-[#D8FF3D]"
                    />
                  </label>

                  <div className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10">
                    <div>
                      <div className="text-sm font-medium text-white">Attract Mode / Screensaver Idle</div>
                      <div className="text-xs text-[#DCEBD2]/65">Menampilkan showcase trailer otomatis saat launcher diam.</div>
                    </div>
                    <select
                      value={String(form.attractModeMinutes ?? 2)}
                      onChange={(e) => setForm((p) => ({ ...p, attractModeMinutes: Number(e.target.value) }))}
                      className="px-3 py-1.5 rounded-lg bg-[#0D2405] border border-white/15 text-xs font-semibold text-white"
                    >
                      <option value="0">Nonaktif</option>
                      <option value="1">1 menit</option>
                      <option value="2">2 menit</option>
                      <option value="5">5 menit</option>
                    </select>
                  </div>
                </div>

                <div className="pt-2 border-t border-white/10 space-y-2.5">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#DCEBD2]/80">
                    Startup &amp; Background (System Tray + Controller)
                  </div>

                <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium text-white">Jalankan otomatis saat Windows menyala</div>
                    <div className="text-xs text-[#DCEBD2]/65">Mulai langsung di belakang layar (System Tray) tanpa mengganggu desktop saat booting.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.launchOnStartup !== false}
                    onChange={(e) => setForm((p) => ({ ...p, launchOnStartup: e.target.checked }))}
                    className="w-4 h-4 accent-[#D8FF3D]"
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium text-white">Tetap aktif di System Tray saat window ditutup</div>
                    <div className="text-xs text-[#DCEBD2]/65">Menekan tombol silang (X) menyembunyikan launcher ke System Tray alih-alih menutupnya.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.runInBackground !== false}
                    onChange={(e) => setForm((p) => ({ ...p, runInBackground: e.target.checked }))}
                    className="w-4 h-4 accent-[#D8FF3D]"
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                  <div className="pr-3">
                    <div className="text-sm font-medium text-white">Bangunkan launcher dengan tombol Home / Guide Controller</div>
                    <div className="text-xs text-[#DCEBD2]/65">
                      Mendukung tombol Xbox Guide, PS (DualSense/DS4), &amp; Switch Home kapan saja. Alternatif keyboard: <code className="text-[#D8FF3D]">Ctrl+Shift+G</code> (buka Launcher/Konsol) dan <code className="text-[#D8FF3D]">Ctrl+Shift+O</code> (Game Bar saat main). Prioritas terhadap Xbox Game Bar dapat diatur di bawah.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.controllerHomeWake !== false}
                    onChange={(e) => setForm((p) => ({ ...p, controllerHomeWake: e.target.checked }))}
                    className="w-4 h-4 accent-[#D8FF3D] shrink-0"
                  />
                </label>

                <div className="p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-white">
                          Prioritas Tombol Home atas Xbox Game Bar
                        </span>
                        {gameBarStatus?.supported && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              gameBarStatus.suppressed
                                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                                : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                            }`}
                          >
                            {gameBarStatus.suppressed
                              ? 'Prioritas UNRENDERED LAUNCHER Aktif'
                              : 'Xbox Game Bar Masih Aktif'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#DCEBD2]/65">
                        Menggunakan pengaturan resmi Windows (<code className="text-[#D8FF3D]">UseNexusForGameBarEnabled</code>, tanpa hak admin) agar tombol Home controller tidak membuka Xbox Game Bar. Pintasan keyboard <code className="text-[#D8FF3D]">Win+G</code> tetap berfungsi normal.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0 pt-0.5">
                      <input
                        type="checkbox"
                        checked={form.suppressXboxGameBarHome !== false}
                        onChange={(e) => setForm((p) => ({ ...p, suppressXboxGameBarHome: e.target.checked }))}
                        className="w-4 h-4 accent-[#D8FF3D]"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={gameBarBusy}
                      onClick={() => handleToggleGameBarPriority(true)}
                      className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] disabled:opacity-50 text-[11px] font-extrabold text-[#071801] transition"
                    >
                      {gameBarBusy ? 'Menerapkan...' : 'Nonaktifkan Game Bar di Tombol Home'}
                    </button>
                    <button
                      type="button"
                      disabled={gameBarBusy}
                      onClick={() => handleToggleGameBarPriority(false)}
                      className="px-3 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/12 disabled:opacity-50 text-[11px] font-semibold text-[#CBD5E1] transition"
                    >
                      Kembalikan ke Xbox Game Bar
                    </button>
                    <button
                      type="button"
                      onClick={() => window.api.openWindowsGameBarSettings()}
                      className="px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-[11px] font-medium text-[#D8FF3D] transition"
                    >
                      Buka Windows Game Bar Settings
                    </button>
                  </div>

                  {gameBarFeedback.message && (
                    <div
                      className={`px-3 py-2 rounded-lg border text-[11px] ${
                        gameBarFeedback.ok
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                      }`}
                    >
                      {gameBarFeedback.message}
                    </div>
                  )}
                </div>

                <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium text-white">Langsung buka Mode Konsol saat tombol Home ditekan</div>
                    <div className="text-xs text-[#DCEBD2]/65">Otomatis masuk ke tampilan Big Picture fullscreen saat dibangunkan controller.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.openBigPictureOnHome !== false}
                    onChange={(e) => setForm((p) => ({ ...p, openBigPictureOnHome: e.target.checked }))}
                    className="w-4 h-4 accent-[#D8FF3D]"
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 cursor-pointer">
                  <div>
                    <div className="text-sm font-medium text-white">Buka Game Bar Overlay saat Game Berjalan</div>
                    <div className="text-xs text-[#DCEBD2]/65">Saat ada game aktif, menekan tombol Home controller membuka overlay Game Bar di atas game alih-alih menarik window utama.</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.homeOpensGameBarInGame !== false}
                    onChange={(e) => setForm((p) => ({ ...p, homeOpensGameBarInGame: e.target.checked }))}
                    className="w-4 h-4 accent-[#D8FF3D]"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#041000]/60 border border-white/10">
                    <div className="text-xs font-semibold text-white mb-1">Durasi Instant Replay</div>
                    <select
                      value={String(form.replayDurationSec || 30)}
                      onChange={(e) => setForm((p) => ({ ...p, replayDurationSec: Number(e.target.value) }))}
                      className="w-full px-3 py-1.5 rounded-lg bg-[#0D2405] border border-white/15 text-xs font-semibold text-white"
                    >
                      <option value="30">30 detik terakhir</option>
                      <option value="60">60 detik terakhir</option>
                      <option value="120">2 menit terakhir</option>
                    </select>
                  </div>

                  <div className="p-3.5 rounded-xl bg-[#041000]/60 border border-white/10">
                    <div className="text-xs font-semibold text-white mb-1">Pengingat Istirahat Sesi</div>
                    <select
                      value={String(form.breakReminderMinutes || 0)}
                      onChange={(e) => setForm((p) => ({ ...p, breakReminderMinutes: Number(e.target.value) }))}
                      className="w-full px-3 py-1.5 rounded-lg bg-[#0D2405] border border-white/15 text-xs font-semibold text-white"
                    >
                      <option value="0">Nonaktif</option>
                      <option value="30">Setiap 30 menit</option>
                      <option value="45">Setiap 45 menit</option>
                      <option value="60">Setiap 60 menit</option>
                      <option value="90">Setiap 90 menit</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#DCEBD2]/80 mb-1.5">Folder Captures Screenshot &amp; Rekaman (Opsional)</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.capturesFolder || ''}
                      onChange={(e) => setForm((p) => ({ ...p, capturesFolder: e.target.value }))}
                      placeholder="Default: Videos\\GameContainer Captures"
                      className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-sm text-white font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => handlePickFolder('capturesFolder')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-medium text-white"
                    >
                      <FolderIcon className="w-4 h-4" />
                      Pilih
                    </button>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-[#041000]/60 border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">Pembaruan Aplikasi (GitHub Releases)</span>
                        {updaterState?.currentVersion && (
                          <span className="px-2 py-0.5 rounded-full bg-[#12340A] border border-[#D8FF3D]/35 text-[11px] font-bold text-[#D8FF3D]">
                            v{updaterState.currentVersion}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#DCEBD2]/65 mt-0.5">
                        {updaterState?.status === 'checking' && 'Memeriksa rilis terbaru di GitHub...'}
                        {updaterState?.status === 'available' &&
                          `Versi v${updaterState.latestVersion} tersedia. Konfirmasi di bawah untuk mulai mengunduh.`}
                        {updaterState?.status === 'downloading' &&
                          `Mengunduh v${updaterState.latestVersion} (${updaterState.progressPercent || 0}%)...`}
                        {updaterState?.status === 'downloaded' &&
                          `v${updaterState.latestVersion} selesai diunduh dan siap dipasang.`}
                        {updaterState?.status === 'not-available' && 'Launcher sudah menggunakan versi terbaru.'}
                        {(updaterState?.status === 'error' || updaterState?.status === 'unsupported') &&
                          (updaterState.error || 'Gagal memeriksa pembaruan.')}
                        {(!updaterState || updaterState.status === 'idle') &&
                          'Cek update dari repository GitHub. Launcher selalu meminta konfirmasi sebelum mengunduh.'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={updaterState?.status === 'checking' || updaterState?.status === 'downloading'}
                        onClick={() => window.api.updaterCheck?.()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] disabled:opacity-50 border border-white/12 text-xs font-semibold text-white transition"
                      >
                        <RefreshIcon
                          className={`w-3.5 h-3.5 ${updaterState?.status === 'checking' ? 'animate-spin' : ''}`}
                        />
                        {updaterState?.status === 'checking' ? 'Mengecek...' : 'Cek Update'}
                      </button>

                      {(updaterState?.status === 'available' ||
                        (updaterState?.status === 'error' && updaterState?.latestVersion)) && (
                        <button
                          type="button"
                          onClick={() => window.api.updaterDownload?.()}
                          className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] transition"
                        >
                          Unduh v{updaterState.latestVersion}
                        </button>
                      )}

                      {updaterState?.status === 'downloaded' && (
                        <button
                          type="button"
                          onClick={() => window.api.updaterInstall?.()}
                          className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] transition"
                        >
                          Restart &amp; Pasang
                        </button>
                      )}
                    </div>
                  </div>

                  {updaterState?.status === 'downloading' && (
                    <div className="h-2 w-full rounded-full bg-[#12340A] overflow-hidden">
                      <div
                        className="h-full bg-[#D8FF3D] transition-all duration-200"
                        style={{ width: `${updaterState.progressPercent || 0}%` }}
                      />
                    </div>
                  )}

                  <label className="flex items-center justify-between pt-2 border-t border-white/8 cursor-pointer">
                    <div>
                      <div className="text-xs font-medium text-white">Cek pembaruan otomatis saat launcher dibuka</div>
                      <div className="text-[11px] text-[#DCEBD2]/60">
                        Hanya mengecek di latar belakang; unduhan tetap menunggu konfirmasi Anda.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={form.autoCheckUpdates !== false}
                      onChange={(e) => setForm((p) => ({ ...p, autoCheckUpdates: e.target.checked }))}
                      className="w-4 h-4 accent-[#D8FF3D]"
                    />
                  </label>
                </div>

                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    onClick={() => window.api.quitApp()}
                    className="px-3.5 py-2 rounded-xl bg-[#2A1519] hover:bg-[#3B1B20] border border-[#F87171]/35 text-xs font-semibold text-[#FCA5A5] transition"
                  >
                    Keluar Sepenuhnya dari UNRENDERED LAUNCHER
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#DCEBD2]/80 mb-1.5">Folder Scan Default (Opsional)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.defaultScanFolder || ''}
                    onChange={(e) => setForm((p) => ({ ...p, defaultScanFolder: e.target.value }))}
                    placeholder="Contoh: D:\Games"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-sm text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handlePickFolder('defaultScanFolder')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-medium text-white"
                  >
                    <FolderIcon className="w-4 h-4" />
                    Pilih
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#DCEBD2]/80 mb-1.5">Folder Download Default (Opsional)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.defaultDownloadFolder || ''}
                    onChange={(e) => setForm((p) => ({ ...p, defaultDownloadFolder: e.target.value }))}
                    placeholder="Contoh: D:\Game Downloads"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-sm text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handlePickFolder('defaultDownloadFolder')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-medium text-white"
                  >
                    <FolderIcon className="w-4 h-4" />
                    Pilih
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'library' && (
            <div className="space-y-6">
              <div>
                <label className="block text-xs font-semibold text-[#DCEBD2]/80 mb-1.5">
                  Path Instalasi Steam Custom (Kosongkan untuk deteksi otomatis)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={form.steamPath || ''}
                    onChange={(e) => setForm((p) => ({ ...p, steamPath: e.target.value }))}
                    placeholder="C:\Program Files (x86)\Steam"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-sm text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handlePickFolder('steamPath')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-medium text-white"
                  >
                    <FolderIcon className="w-4 h-4" />
                    Pilih
                  </button>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#DCEBD2]/80">
                    Auto-Import Launcher PC
                  </h3>
                  {onImportAllLaunchers && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => runImporter('all', onImportAllLaunchers)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-[11px] font-extrabold text-[#071801] transition disabled:opacity-60"
                    >
                      <RefreshIcon className={`w-3.5 h-3.5 shrink-0 ${busyAction === 'all' ? 'animate-spin' : ''}`} />
                      {busyAction === 'all' ? 'Memindai Semua Launcher...' : 'Auto-Scan Semua Launcher PC (1 Klik)'}
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {[
                    { key: 'steam', label: 'Steam', busyLabel: 'Mengimpor Steam...', fn: onImportSteam, cls: 'border-[#66C0F4]/35 text-[#66C0F4]' },
                    { key: 'epic', label: 'Epic Games', busyLabel: 'Mengimpor Epic...', fn: onImportEpic, cls: 'border-white/20 text-white' },
                    { key: 'riot', label: 'Riot Games', busyLabel: 'Mengimpor Riot...', fn: onImportRiot, cls: 'border-[#F87171]/35 text-[#FCA5A5]' },
                    { key: 'rockstar', label: 'Rockstar Games', busyLabel: 'Mengimpor Rockstar...', fn: onImportRockstar, cls: 'border-[#FBBF24]/35 text-[#FDE68A]' },
                    { key: 'ubisoft', label: 'Ubisoft Connect', busyLabel: 'Mengimpor Ubisoft...', fn: onImportUbisoft, cls: 'border-[#38BDF8]/35 text-[#7DD3FC]' },
                    { key: 'gog', label: 'GOG Galaxy', busyLabel: 'Mengimpor GOG...', fn: onImportGog, cls: 'border-[#C084FC]/35 text-[#E9D5FF]' },
                    { key: 'decomp-buddy', label: 'Decomp Buddy', busyLabel: 'Mengimpor Decomp Buddy...', fn: onImportDecompBuddy, cls: 'border-[#D8FF3D]/45 text-[#D8FF3D]' },
                  ].map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      disabled={Boolean(busyAction) || !item.fn}
                      onClick={() => item.fn && runImporter(item.key, item.fn)}
                      className={`flex items-center justify-center gap-2 px-3 py-3 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border text-xs font-semibold transition disabled:opacity-60 ${item.cls}`}
                    >
                      <RefreshIcon className={`w-3.5 h-3.5 shrink-0 ${busyAction === item.key ? 'animate-spin' : ''}`} />
                      <span className="truncate">{busyAction === item.key ? item.busyLabel : item.label}</span>
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-[#DCEBD2]/65 mt-2">
                  Steam, Epic, Riot (VALORANT/LoL), Rockstar, Ubisoft Connect, &amp; GOG otomatis mendeteksi game terinstal lengkap dengan cover &amp; pelacakan proses game asli.
                </p>
              </div>

              {/* Emulator & ROM Manager */}
              <div className="pt-4 border-t border-white/10 space-y-3">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#DCEBD2]/80">
                    Emulator &amp; ROM Manager
                  </h3>
                  <p className="text-[11px] text-[#DCEBD2]/65 mt-0.5">
                    Pilih preset emulator di bawah, atur lokasi `.exe` emulator &amp; folder ROM, lalu klik Scan ROMs.
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {EMULATOR_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => addEmulatorPreset(preset)}
                      className="px-2.5 py-1 rounded-lg bg-[#041000] hover:bg-[#12340A] border border-white/12 text-[11px] font-semibold text-[#D8FF3D] transition"
                    >
                      + {preset.name}
                    </button>
                  ))}
                </div>

                {(form.emulators || []).length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#041000]/60 border border-dashed border-white/12 text-center text-xs text-[#DCEBD2]/65">
                    Belum ada profil emulator. Klik salah satu preset di atas untuk menambahkan.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {(form.emulators || []).map((emu) => (
                      <div
                        key={emu.id}
                        className="p-3.5 rounded-xl bg-[#041000]/80 border border-white/12 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={emu.name}
                            onChange={(e) => updateEmulator(emu.id, { name: e.target.value })}
                            placeholder="Nama Emulator (mis. PCSX2)"
                            className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#0D2405] border border-white/10 text-xs font-semibold text-white"
                          />
                          <button
                            type="button"
                            disabled={Boolean(busyAction) || !emu.executablePath || !emu.romsFolder}
                            onClick={() => handleScanEmulatorProfile(emu)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] disabled:opacity-50 text-[11px] font-extrabold text-[#071801] transition"
                          >
                            <RefreshIcon className={`w-3 h-3 ${busyAction === `emu-${emu.id}` ? 'animate-spin' : ''}`} />
                            Scan ROMs
                          </button>
                          <button
                            type="button"
                            onClick={() => removeEmulator(emu.id)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#2A1519] hover:bg-[#3B1B20] border border-[#F87171]/30 text-[11px] font-semibold text-[#FCA5A5]"
                          >
                            Hapus
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={emu.executablePath}
                              onChange={(e) => updateEmulator(emu.id, { executablePath: e.target.value })}
                              placeholder="Path .exe emulator..."
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0D2405] border border-white/10 text-[11px] font-mono text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handlePickEmulatorExe(emu.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/10 text-[11px] font-semibold text-white shrink-0"
                            >
                              .exe
                            </button>
                          </div>

                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              value={emu.romsFolder}
                              onChange={(e) => updateEmulator(emu.id, { romsFolder: e.target.value })}
                              placeholder="Folder ROM game..."
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#0D2405] border border-white/10 text-[11px] font-mono text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handlePickEmulatorRoms(emu.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/10 text-[11px] font-semibold text-white shrink-0"
                            >
                              Folder
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-[#DCEBD2]/65 mb-0.5">
                              Args Template (<code className="text-[#D8FF3D]">{'{rom}'}</code> = path ROM)
                            </label>
                            <input
                              type="text"
                              value={emu.argsTemplate}
                              onChange={(e) => updateEmulator(emu.id, { argsTemplate: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D2405] border border-white/10 text-[11px] font-mono text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-[#DCEBD2]/65 mb-0.5">
                              Ekstensi File ROM (pisah koma)
                            </label>
                            <input
                              type="text"
                              value={emu.extensions}
                              onChange={(e) => updateEmulator(emu.id, { extensions: e.target.value })}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D2405] border border-white/10 text-[11px] font-mono text-white"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Decomp & ROM Library Indexer */}
              <div className="pt-4 border-t border-white/10 space-y-3">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#DCEBD2]/80">
                    Decomp &amp; Recomp + Koleksi ROM Legal
                  </h3>
                  <p className="text-[11px] text-[#DCEBD2]/65 mt-0.5">
                    Atur folder instalasi PC Port dan folder koleksi ROM untuk pencocokan otomatis di tab Decomp &amp; Recomp.
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] text-[#DCEBD2]/75 mb-1">
                    Folder Instalasi Decomp/Recomp Ports
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={form.decompInstallFolder || ''}
                      onChange={(e) => setForm((prev) => ({ ...prev, decompInstallFolder: e.target.value }))}
                      placeholder="Default: Documents\UNRENDERED Ports"
                      className="flex-1 px-3 py-2 rounded-xl bg-[#0D2405] border border-white/12 text-xs font-mono text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handlePickFolder('decompInstallFolder')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-medium text-white"
                    >
                      <FolderIcon className="w-4 h-4" />
                      Pilih
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#DCEBD2]/75">
                      Folder Koleksi ROM ({(form.romLibraryFolders || []).length}) — Terindeks: {romIndexInfo?.entries?.length || 0} file
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const picked = await window.api.pickFolder();
                          if (!picked) return;
                          const next = Array.from(new Set([...(form.romLibraryFolders || []), picked]));
                          setForm((prev) => ({ ...prev, romLibraryFolders: next }));
                          await window.api.setRomFolders?.(next);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-[11px] font-semibold text-white"
                      >
                        + Tambah Folder ROM
                      </button>
                      <button
                        type="button"
                        disabled={romScanning}
                        onClick={async () => {
                          setRomScanning(true);
                          await window.api.setRomFolders?.(form.romLibraryFolders || []);
                          const res = await window.api.scanRomLibrary?.();
                          setRomScanning(false);
                          setRomScanProgress(null);
                          if (res?.entries) setRomIndexInfo(res);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-[11px] font-extrabold text-[#071801] disabled:opacity-50"
                      >
                        {romScanning
                          ? romScanProgress?.total
                            ? `Memindai (${romScanProgress.current}/${romScanProgress.total})...`
                            : 'Memindai...'
                          : 'Scan Koleksi ROM'}
                      </button>
                    </div>
                  </div>
                  {(form.romLibraryFolders || []).length > 0 && (
                    <div className="space-y-1">
                      {(form.romLibraryFolders || []).map((dir) => (
                        <div
                          key={dir}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#041000] border border-white/8 text-[11px] font-mono text-[#DCEBD2]/80"
                        >
                          <span className="truncate">{dir}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              const next = (form.romLibraryFolders || []).filter((d) => d !== dir);
                              setForm((prev) => ({ ...prev, romLibraryFolders: next }));
                              await window.api.setRomFolders?.(next);
                            }}
                            className="text-rose-300 hover:text-rose-200 text-[10px] font-sans font-semibold shrink-0"
                          >
                            Hapus
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'ai' && (
            <div className="space-y-5">
              <label className="flex items-center justify-between gap-4 p-4 rounded-xl bg-[#0D2405]/90 border border-[#D8FF3D]/35 cursor-pointer">
                <div>
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <SparklesIcon className="w-4 h-4 text-[#D8FF3D]" />
                    Aktifkan Fitur AI Companion (Opsional)
                  </div>
                  <p className="text-xs text-[#DCEBD2]/70 mt-0.5 leading-relaxed">
                    Saat nonaktif, seluruh tombol/tab AI, kapsul melayang, dan shortcut global <code className="text-[#D8FF3D] font-mono">Ctrl+Shift+A/T/B</code> disembunyikan agar tidak mengganggu. Launcher, Peta, Game Bar, Catatan, dan Crash Log tetap berjalan penuh.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(form.aiEnabled)}
                  onChange={(e) => setForm((p) => ({ ...p, aiEnabled: e.target.checked }))}
                  className="w-5 h-5 accent-[#D8FF3D] shrink-0"
                />
              </label>

              <div className={!form.aiEnabled ? 'opacity-45 pointer-events-none select-none space-y-5' : 'space-y-5'}>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white flex items-center gap-1.5">
                    <SparklesIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                    Provider &amp; Endpoint AI Companion
                  </div>
                  <p className="text-[11px] text-[#DCEBD2]/65 mt-0.5">
                    Pilih preset provider atau isi URL API custom apa pun. Key disimpan lokal &amp; terenkripsi Windows DPAPI.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowKeys((s) => !s)}
                  className="text-xs font-semibold text-[#D8FF3D] hover:text-[#E4FF75] shrink-0"
                >
                  {showKeys ? 'Sembunyikan Key' : 'Tampilkan Key'}
                </button>
              </div>

              {/* Provider Presets */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {AI_PRESETS.map((preset) => {
                  const active = (form.aiProvider || 'gemini') === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectAiPreset(preset)}
                      className={`p-2.5 rounded-xl border text-left transition ${
                        active
                          ? 'bg-[#12340A] border-[#D8FF3D]'
                          : 'bg-[#041000]/70 border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold text-white truncate">{preset.label}</div>
                      <div className="text-[10px] text-[#DCEBD2]/65 truncate mt-0.5">{preset.note}</div>
                    </button>
                  );
                })}
              </div>

              {/* Protocol + Base URL / ACP Config */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Protokol API</label>
                  <select
                    value={form.aiProtocol || 'gemini'}
                    onChange={(e) => {
                      setAiTestState({ testing: false, ok: null, message: '' });
                      setAiModels([]);
                      setForm((p) => ({ ...p, aiProtocol: e.target.value }));
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D8FF3D]"
                  >
                    <option value="acp">Agent Client Protocol (ACP — agy acp / stdio)</option>
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI-Compatible (/chat/completions)</option>
                    <option value="anthropic">Anthropic (/messages)</option>
                    <option value="ollama">Ollama Native (/api/chat)</option>
                  </select>
                </div>

                {form.aiProtocol === 'acp' ? (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                      Kebijakan Izin Tool ACP
                    </label>
                    <select
                      value={form.aiAcpPermissionMode || 'ask'}
                      onChange={(e) => setForm((p) => ({ ...p, aiAcpPermissionMode: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D8FF3D]"
                    >
                      <option value="auto-allow">Auto-Izinkan Semua Tool (Direkomendasikan saat Bermain — Tanpa Popup Allow)</option>
                      <option value="read-only">Izinkan Read-Only Otomatis, Tanya untuk Edit/Eksekusi</option>
                      <option value="ask">Tanya di Chat (Setiap Permintaan Tool)</option>
                      <option value="reject-all">Tolak Semua Tool Eksternal ACP</option>
                    </select>
                  </div>
                ) : (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">API Base URL (Bisa Custom)</label>
                    <input
                      type="text"
                      value={form.aiBaseUrl || ''}
                      onChange={(e) => {
                        setAiTestState({ testing: false, ok: null, message: '' });
                        setForm((p) => ({ ...p, aiBaseUrl: e.target.value }));
                      }}
                      placeholder="https://api.openai.com/v1 atau http://127.0.0.1:11434"
                      className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                )}
              </div>

              {form.aiProtocol === 'acp' ? (
                <>
                  <div className="p-3.5 rounded-xl bg-[#D8FF3D]/10 border border-[#D8FF3D]/25 text-[11px] text-[#CBD5E1] space-y-1">
                    <div className="font-semibold text-[#D8FF3D]">
                      Integrasi Resmi Antigravity ACP (<code className="text-white">agy acp</code>)
                    </div>
                    <p className="text-[#94A3B8] leading-relaxed">
                      UNRENDERED LAUNCHER menjalankan <code className="text-[#D8FF3D]">agy acp</code> langsung melalui JSON-RPC over stdio sesuai standar Agent Client Protocol — tanpa API key dan tanpa menyentuh file token lokal.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                        Perintah CLI ACP
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={form.aiAcpCommand || 'agy'}
                          onChange={(e) => {
                            setAiTestState({ testing: false, ok: null, message: '' });
                            setForm((p) => ({ ...p, aiAcpCommand: e.target.value }));
                          }}
                          placeholder="agy atau C:\Users\...\agy.exe"
                          className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                        />
                        <button
                          type="button"
                          onClick={handlePickAcpCommand}
                          className="px-3 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white shrink-0"
                        >
                          Pilih .exe
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Argumen ACP</label>
                      <input
                        type="text"
                        value={form.aiAcpArgs ?? 'acp'}
                        onChange={(e) => {
                          setAiTestState({ testing: false, ok: null, message: '' });
                          setForm((p) => ({ ...p, aiAcpArgs: e.target.value }));
                        }}
                        placeholder="acp"
                        className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-xs font-medium text-[#DCEBD2]/80">
                        Nama Model (Opsional — kosongkan untuk default Antigravity)
                      </label>
                      <button
                        type="button"
                        onClick={handleListAiModels}
                        disabled={loadingModels}
                        className="text-[11px] font-semibold text-[#D8FF3D] hover:text-[#E4FF75] disabled:opacity-50"
                      >
                        {loadingModels ? 'Memuat...' : 'Deteksi Model'}
                      </button>
                    </div>
                    <input
                      type="text"
                      value={form.aiModel || ''}
                      onChange={(e) => setForm((p) => ({ ...p, aiModel: e.target.value.trim() }))}
                      placeholder="Kosongkan untuk default, atau klik Deteksi Model"
                      className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>

                  {aiModels.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-[#041000] border border-white/10 max-h-28 overflow-y-auto">
                      {aiModels.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, aiModel: m }))}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-mono transition ${
                            form.aiModel === m
                              ? 'bg-[#D8FF3D] text-[#071801] text-white'
                              : 'bg-white/6 text-[#DCEBD2]/80 hover:text-white'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <>
                  {/* API Key & Model */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                        API Key {(form.aiProtocol === 'ollama' || form.aiProvider === 'lmstudio') && '(Opsional untuk Lokal)'}
                      </label>
                      <input
                        type={showKeys ? 'text' : 'password'}
                        value={form.aiApiKey || ''}
                        onChange={(e) => {
                          setAiTestState({ testing: false, ok: null, message: '' });
                          setForm((p) => ({ ...p, aiApiKey: e.target.value.trim() }));
                        }}
                        placeholder={
                          AI_PRESETS.find((x) => x.id === form.aiProvider)?.keyPlaceholder || 'Masukkan API key...'
                        }
                        className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-xs font-medium text-[#DCEBD2]/80">Nama Model</label>
                        <button
                          type="button"
                          onClick={handleListAiModels}
                          disabled={loadingModels}
                          className="text-[11px] font-semibold text-[#D8FF3D] hover:text-[#E4FF75] disabled:opacity-50"
                        >
                          {loadingModels ? 'Memuat...' : 'Deteksi Model'}
                        </button>
                      </div>
                      <input
                        type="text"
                        value={form.aiModel || ''}
                        onChange={(e) => setForm((p) => ({ ...p, aiModel: e.target.value.trim() }))}
                        placeholder="gemini-2.5-flash / gpt-4o-mini / qwen2.5:7b"
                        className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                      />
                    </div>
                  </div>

                  {aiModels.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-[#041000] border border-white/10 max-h-28 overflow-y-auto">
                      {aiModels.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setForm((p) => ({ ...p, aiModel: m }))}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-mono transition ${
                            form.aiModel === m
                              ? 'bg-[#D8FF3D] text-[#071801] text-white'
                              : 'bg-white/6 text-[#DCEBD2]/80 hover:text-white'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                      Custom HTTP Headers (Opsional JSON — untuk endpoint proxy/custom)
                    </label>
                    <input
                      type="text"
                      value={form.aiCustomHeaders || ''}
                      onChange={(e) => setForm((p) => ({ ...p, aiCustomHeaders: e.target.value }))}
                      placeholder='{"HTTP-Referer": "https://gamecontainer.local", "X-Title": "GameContainer"}'
                      className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                </>
              )}

              <div className="space-y-2.5">
                <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.inGameAiOverlay !== false}
                    onChange={(e) => setForm((p) => ({ ...p, inGameAiOverlay: e.target.checked }))}
                    className="w-4 h-4 accent-[#D8FF3D]"
                  />
                  Tampilkan AI Companion Overlay di pojok layar saat bermain (Default aktif &bull; otomatis nonaktif di game online)
                </label>

                {form.aiProtocol === 'gemini' && (
                  <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.aiGoogleSearch !== false}
                      onChange={(e) => setForm((p) => ({ ...p, aiGoogleSearch: e.target.checked }))}
                      className="w-4 h-4 accent-[#D8FF3D]"
                    />
                    Aktifkan Google Search Grounding (Khusus Gemini — pencarian web real-time)
                  </label>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.aiSpoilerFree !== false}
                      onChange={(e) => setForm((p) => ({ ...p, aiSpoilerFree: e.target.checked }))}
                      className="w-4 h-4 accent-[#D8FF3D]"
                    />
                    Aktifkan Mode Anti-Spoiler Bertingkat (Hint 1 → Hint 2 → Full)
                  </label>

                  <div className="flex items-center gap-2">
                    {form.aiProtocol === 'acp' && (
                      <button
                        type="button"
                        onClick={handleAcpLogin}
                        className="px-3 py-1.5 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/15 text-xs font-semibold text-[#D8FF3D] transition"
                      >
                        Login Antigravity (agy acp --login)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleTestAi}
                      disabled={aiTestState.testing}
                      className="px-3.5 py-1.5 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] disabled:opacity-50 text-xs font-semibold text-white transition"
                    >
                      {aiTestState.testing ? 'Menguji...' : 'Tes Koneksi AI'}
                    </button>
                  </div>
                </div>
              </div>

              {aiTestState.message && (
                <div
                  className={`px-3.5 py-2.5 rounded-xl border text-xs ${
                    aiTestState.ok
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                  }`}
                >
                  {aiTestState.message}
                </div>
              )}

              </div>

              {/* Detected PC Hardware Profile */}
              <div className="p-4 rounded-xl bg-[#041000]/80 border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <CpuIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                    Profil Hardware PC (Otomatis untuk Optimasi Game)
                  </span>
                  <button
                    type="button"
                    onClick={handleRefreshHw}
                    disabled={loadingHw}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D8FF3D] hover:text-[#E4FF75] disabled:opacity-50"
                  >
                    <RefreshIcon className={`w-3 h-3 ${loadingHw ? 'animate-spin' : ''}`} />
                    Refresh Profil PC
                  </button>
                </div>
                {hwProfile ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-[#DCEBD2]/80">
                    <div>
                      <span className="text-[#DCEBD2]/65">CPU:</span>{' '}
                      <span className="text-white font-medium">{hwProfile.cpuName}</span>
                    </div>
                    <div>
                      <span className="text-[#DCEBD2]/65">GPU:</span>{' '}
                      <span className="text-white font-medium">
                        {hwProfile.primaryGpu?.name || 'N/A'}{' '}
                        {hwProfile.primaryGpu?.vramGb ? `(${hwProfile.primaryGpu.vramGb} GB)` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#DCEBD2]/65">RAM:</span>{' '}
                      <span className="text-white font-medium">
                        {hwProfile.ramTotalGb} GB{hwProfile.ramSpeedMhz ? ` @ ${hwProfile.ramSpeedMhz} MHz` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#DCEBD2]/65">Layar:</span>{' '}
                      <span className="text-white font-medium">
                        {hwProfile.primaryDisplay
                          ? `${hwProfile.primaryDisplay.width}×${hwProfile.primaryDisplay.height} @ ${hwProfile.primaryDisplay.refreshRateHz}Hz`
                          : 'N/A'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="text-[11px] text-[#DCEBD2]/65">
                    {loadingHw ? 'Mendeteksi spesifikasi PC...' : 'Klik Refresh Profil PC untuk memindai.'}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'mobile' && (
            <div className="space-y-5">
              <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="p-2.5 rounded-xl bg-[#D8FF3D]/15 text-[#D8FF3D] shrink-0">
                    <SmartphoneIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white">
                      Aktifkan Mobile Companion (Wi-Fi Lokal)
                    </div>
                    <p className="text-xs text-[#DCEBD2]/65 mt-0.5">
                      {form.aiEnabled ? 'Kontrol AI Companion & seluruh Game Bar' : 'Kontrol Game Bar, Peta, Audio & Catatan'} dari browser HP tanpa install aplikasi (PWA) dalam satu jaringan Wi-Fi.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={mobileBusy}
                  onClick={() =>
                    applyMobileConfig({
                      enabled: !mobileStatus?.running,
                      port: Number(mobilePortInput) || 47821,
                      preferredIp: mobileInterfaceIp,
                    })
                  }
                  className={`px-4 py-2 rounded-xl text-xs font-extrabold transition shrink-0 ${
                    mobileStatus?.running
                      ? 'bg-[#D8FF3D] text-[#071801] hover:bg-[#E4FF75]'
                      : 'bg-white/10 text-white hover:bg-white/18 border border-white/15'
                  }`}
                >
                  {mobileBusy ? 'Memproses...' : mobileStatus?.running ? 'AKTIF' : 'NONAKTIF'}
                </button>
              </div>

              {(mobileError || mobileStatus?.error) && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
                  {mobileError || mobileStatus?.error}
                </div>
              )}

              {mobileStatus?.running && (
                <div className="grid grid-cols-1 md:grid-cols-[220px_1fr] gap-5 items-start">
                  {/* QR Code Card */}
                  <div className="p-4 rounded-2xl bg-white text-[#071801] flex flex-col items-center gap-2.5 shadow-lg">
                    {mobileStatus.qrDataUrl ? (
                      <img
                        src={mobileStatus.qrDataUrl}
                        alt="QR Mobile Companion"
                        className="w-44 h-44 object-contain"
                      />
                    ) : (
                      <div className="w-44 h-44 flex items-center justify-center text-xs text-slate-500">
                        Membuat QR...
                      </div>
                    )}
                    <div className="text-[11px] font-bold text-center">
                      Scan QR dengan kamera HP
                    </div>
                  </div>

                  {/* Pairing & Network Controls */}
                  <div className="space-y-3.5 min-w-0">
                    <div className="p-3.5 rounded-xl bg-[#041000] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#DCEBD2]/65">PIN Pairing 6 Digit</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const st = await window.api.mobileRotatePin();
                            if (st) setMobileStatus(st);
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D8FF3D] hover:underline"
                        >
                          <RefreshIcon className="w-3 h-3" />
                          Acak Ulang PIN
                        </button>
                      </div>
                      <div className="text-2xl font-mono font-extrabold tracking-[0.35em] text-[#D8FF3D]">
                        {mobileStatus.pin}
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#041000] border border-white/10 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#DCEBD2]/65 inline-flex items-center gap-1.5">
                          <WifiIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                          URL Lokal
                        </span>
                        {mobileCopyMsg && (
                          <span className="text-[11px] font-semibold text-emerald-300">{mobileCopyMsg}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs font-mono text-white truncate">
                          {mobileStatus.primaryUrl}
                        </code>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard?.writeText(mobileStatus.primaryUrl);
                              setMobileCopyMsg('Tersalin ✓');
                              setTimeout(() => setMobileCopyMsg(''), 2000);
                            } catch {}
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-semibold text-white shrink-0"
                        >
                          Salin
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#DCEBD2]/65 mb-1">
                          Adapter Jaringan
                        </label>
                        <select
                          value={mobileStatus.selectedIp || mobileInterfaceIp}
                          onChange={(e) => {
                            const nextIp = e.target.value;
                            setMobileInterfaceIp(nextIp);
                            applyMobileConfig({
                              enabled: true,
                              port: Number(mobilePortInput) || mobileStatus.port || 47821,
                              preferredIp: nextIp,
                            });
                          }}
                          className="w-full px-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white"
                        >
                          {(mobileStatus.interfaces || []).map((iface) => (
                            <option key={`${iface.name}-${iface.address}`} value={iface.address}>
                              {iface.name} ({iface.address}){iface.isVirtual ? ' [Virtual]' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#DCEBD2]/65 mb-1">
                          Port Server (1024-65535)
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="number"
                            min="1024"
                            max="65535"
                            value={mobilePortInput}
                            onChange={(e) => setMobilePortInput(e.target.value)}
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white"
                          />
                          <button
                            type="button"
                            disabled={mobileBusy}
                            onClick={() =>
                              applyMobileConfig({
                                enabled: true,
                                port: Number(mobilePortInput) || 47821,
                                preferredIp: mobileInterfaceIp || mobileStatus.selectedIp,
                              })
                            }
                            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold text-white shrink-0"
                          >
                            Terapkan
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {mobileStatus?.running && (
                <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      Perangkat Terhubung ({(mobileStatus.sessions || []).length})
                    </span>
                    {(mobileStatus.sessions || []).length > 0 && (
                      <button
                        type="button"
                        onClick={async () => {
                          const st = await window.api.mobileRevokeSessions();
                          if (st) setMobileStatus(st);
                        }}
                        className="text-[11px] font-semibold text-rose-300 hover:underline"
                      >
                        Putuskan Semua Perangkat
                      </button>
                    )}
                  </div>
                  {(mobileStatus.sessions || []).length === 0 ? (
                    <div className="text-xs text-[#DCEBD2]/65">
                      Belum ada HP yang terhubung. Scan QR atau buka URL lokal di browser HP.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {mobileStatus.sessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#041000] border border-white/8"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">{s.deviceName}</div>
                            <div className="text-[10px] font-mono text-[#DCEBD2]/65">
                              IP {s.ip} &bull; Aktif {new Date(s.lastSeenAt).toLocaleTimeString('id-ID')}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              const st = await window.api.mobileRevokeSessions(s.id);
                              if (st) setMobileStatus(st);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/35 text-[11px] font-semibold text-rose-200 shrink-0"
                          >
                            <TrashIcon className="w-3 h-3" />
                            Putuskan
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="p-3.5 rounded-xl bg-[#041000]/80 border border-white/10 space-y-1.5 text-[11px] text-[#DCEBD2]/80 leading-relaxed">
                <div className="font-bold text-white">Panduan Koneksi Wi-Fi &amp; PWA</div>
                <p>
                  • Pastikan PC dan HP tersambung ke <strong>jaringan Wi-Fi yang sama</strong> (API key AI Anda tetap aman tersimpan di PC dan tidak pernah dikirim ke HP).
                </p>
                <p>
                  • Jika Windows Defender Firewall memunculkan prompt izin saat pertama aktif, pilih <strong>Allow on Private networks</strong>.
                </p>
                <p>
                  • Di browser HP (Chrome/Safari), pilih <strong>Add to Home Screen</strong> agar Mobile Companion tampil layar penuh seperti aplikasi native.
                </p>
              </div>
            </div>
          )}

          {tab === 'keys' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#DCEBD2]/65">
                  Semua API key disimpan lokal di <code className="text-[#DCEBD2]/80">userData/settings.json</code> dan tidak pernah dikirim ke repo Git.
                </p>
                <button
                  type="button"
                  onClick={() => setShowKeys((s) => !s)}
                  className="text-xs font-semibold text-[#D8FF3D] hover:text-[#E4FF75]"
                >
                  {showKeys ? 'Sembunyikan' : 'Tampilkan Key'}
                </button>
              </div>

              <div className="p-4 rounded-xl bg-[#041000]/80 border border-[#D8FF3D]/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">
                      IGDB via Twitch Developer (Rekomendasi Game Konsol &amp; PC)
                    </div>
                    <p className="text-[11px] text-[#DCEBD2]/65 mt-0.5">
                      Gratis: cover 2:3 resmi, artwork 1080p, screenshot, dan trailer YouTube resmi.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.api.openExternalUrl('https://dev.twitch.tv/console/apps')}
                    className="px-3 py-1.5 rounded-lg bg-[#9146FF]/20 hover:bg-[#9146FF]/35 border border-[#9146FF]/45 text-[11px] font-semibold text-[#D8B4FE] transition shrink-0"
                  >
                    Buka Twitch Console
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#DCEBD2]/80 mb-1">IGDB Client ID</label>
                    <input
                      type={showKeys ? 'text' : 'password'}
                      value={form.igdbClientId || ''}
                      onChange={(e) => {
                        setIgdbTestState({ testing: false, ok: null, message: '' });
                        setForm((p) => ({ ...p, igdbClientId: e.target.value.trim() }));
                      }}
                      placeholder="Masukkan Client ID dari Twitch App..."
                      className="w-full px-3 py-2 rounded-lg bg-[#0D2405] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#DCEBD2]/80 mb-1">IGDB Client Secret</label>
                    <input
                      type={showKeys ? 'text' : 'password'}
                      value={form.igdbClientSecret || ''}
                      onChange={(e) => {
                        setIgdbTestState({ testing: false, ok: null, message: '' });
                        setForm((p) => ({ ...p, igdbClientSecret: e.target.value.trim() }));
                      }}
                      placeholder="Masukkan Client Secret dari Twitch App..."
                      className="w-full px-3 py-2 rounded-lg bg-[#0D2405] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-[#DCEBD2]/65">
                    Saat membuat App di Twitch: OAuth Redirect URL isi <code className="text-[#D8FF3D]">http://localhost</code> &bull; Category pilih <code className="text-[#D8FF3D]">Application Integration</code>.
                  </span>
                  <button
                    type="button"
                    onClick={handleTestIgdb}
                    disabled={igdbTestState.testing || !form.igdbClientId || !form.igdbClientSecret}
                    className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] disabled:opacity-50 text-[11px] font-extrabold text-[#071801] transition shrink-0"
                  >
                    {igdbTestState.testing ? 'Menguji...' : 'Tes Koneksi IGDB'}
                  </button>
                </div>

                {igdbTestState.message && (
                  <div
                    className={`px-3 py-2 rounded-lg border text-xs ${
                      igdbTestState.ok
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                    }`}
                  >
                    {igdbTestState.message}
                  </div>
                )}
              </div>

              {[
                { key: 'rawgApiKey', label: 'RAWG API Key (Cover, Rating, Genre, Deskripsi)', placeholder: 'Masukkan RAWG API key...' },
                { key: 'steamGridDbApiKey', label: 'SteamGridDB API Key (Poster Vertikal & Hero HD)', placeholder: 'Masukkan SteamGridDB Bearer token...' },
                { key: 'googleApiKey', label: 'Google Custom Search API Key (Opsional)', placeholder: 'AIza...' },
                { key: 'googleCx', label: 'Google Custom Search Engine ID (CX)', placeholder: '026048...' },
              ].map((field) => (
                <div key={field.key}>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">{field.label}</label>
                  <input
                    type={showKeys ? 'text' : 'password'}
                    value={form[field.key] || ''}
                    onChange={(e) => setForm((p) => ({ ...p, [field.key]: e.target.value.trim() }))}
                    placeholder={field.placeholder}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-sm font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                  />
                </div>
              ))}
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-4">
              <p className="text-xs text-[#DCEBD2]/80">
                Ekspor koleksi game, playtime, favorit, dan tag ke file JSON, atau gabungkan kembali dari file backup tanpa menimpa data yang sudah ada.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={onExportJson}
                  className="p-4 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-sm font-semibold text-white"
                >
                  Export Library (JSON)
                </button>
                <button
                  type="button"
                  onClick={onImportJson}
                  className="p-4 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-sm font-semibold text-white"
                >
                  Import / Merge Library (JSON)
                </button>
              </div>
            </div>
          )}

          </div>

          {/* Sticky Footer */}
          <div className="shrink-0 unr-modal-footer flex items-center justify-between gap-3 px-6 py-3.5">
            <div className="flex items-center gap-2 text-xs min-w-0">
              {hasUnsavedChanges ? (
                <>
                  <span className="w-2 h-2 rounded-full bg-[#FFB020] animate-pulse shrink-0" />
                  <span className="text-[#FFD27D] font-medium truncate">Ada perubahan belum disimpan</span>
                </>
              ) : (
                <span className="text-[#DCEBD2]/55 truncate">Semua pengaturan tersimpan</span>
              )}
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                data-nav-item="true"
                onClick={onClose}
                className="gb-focus px-4 py-2 rounded-[10px] unr-modal-surface hover:border-white/25 text-xs font-semibold text-[#DCEBD2]/85 hover:text-white transition"
              >
                {hasUnsavedChanges ? 'Batal' : 'Tutup'}
              </button>
              <button
                type="submit"
                data-nav-item="true"
                className={`gb-focus px-5 py-2 rounded-[10px] text-xs font-extrabold transition ${
                  hasUnsavedChanges
                    ? 'bg-[var(--theme-accent)] hover:brightness-110 text-[var(--theme-on-accent)]'
                    : 'unr-modal-surface border-[rgba(var(--theme-accent-rgb),0.4)] text-[var(--theme-accent)]'
                }`}
              >
                Simpan Pengaturan
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
