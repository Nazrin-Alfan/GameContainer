import { useCallback, useEffect, useMemo, useState } from 'react';
import { AiCompanionDrawer } from './AiCompanionDrawer.jsx';
import { InteractiveMapPanel } from './InteractiveMapPanel.jsx';
import {
  CameraIcon,
  CloseIcon,
  CpuIcon,
  EditIcon,
  GamepadIcon,
  HomeIcon,
  MapIcon,
  MicIcon,
  NoteIcon,
  PauseIcon,
  PlayIcon,
  PowerIcon,
  RefreshIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersIcon,
  SmartphoneIcon,
  SparklesIcon,
  TrashIcon,
  VolumeOffIcon,
  VolumeOnIcon,
  WifiIcon,
} from './Icons.jsx';
import {
  checkMobileSession,
  connectMobileEventStream,
  disconnectMobileEventStream,
  logoutMobileSession,
  pairMobileDevice,
  registerMobileServiceWorker,
} from '../utils/mobileApiClient.js';
import logoUnrendered from '../assets/unrendered/logo/logo-unrendered.png';

const MOBILE_TABS = [
  { id: 'ai', label: 'AI Copilot', Icon: SparklesIcon },
  { id: 'map', label: 'Peta', Icon: MapIcon },
  { id: 'home', label: 'Beranda', Icon: HomeIcon },
  { id: 'audio', label: 'Audio', Icon: SlidersIcon },
  { id: 'perf', label: 'Performa', Icon: CpuIcon },
  { id: 'more', label: 'Lainnya', Icon: SettingsIcon },
];

function formatBytesShort(bytes = 0) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}

function MiniSparkline({ values = [], color = '#D8FF3D', max = 100 }) {
  const clean = values.slice(-24);
  if (clean.length < 2) {
    return <div className="h-6 flex items-center text-[10px] text-[#DCEBD2]/45">Mengumpulkan...</div>;
  }
  const w = 140;
  const h = 24;
  const pts = clean
    .map((v, i) => {
      const x = (i / Math.max(1, clean.length - 1)) * w;
      const ratio = Math.max(0, Math.min(1, Number(v || 0) / Math.max(1, max)));
      const y = h - ratio * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-6 overflow-visible" aria-hidden="true">
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" points={pts} />
    </svg>
  );
}

export function MobileCompanionView() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [hostName, setHostName] = useState('');
  const [sessionInfo, setSessionInfo] = useState(null);

  const [pinInput, setPinInput] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [pairBusy, setPairBusy] = useState(false);
  const [pairError, setPairError] = useState('');

  const [connState, setConnState] = useState('disconnected');
  const [activeTab, setActiveTab] = useState(() => {
    const qTab = new URLSearchParams(window.location.search).get('tab');
    if (qTab === 'map' || qTab === 'ai' || qTab === 'home' || qTab === 'audio' || qTab === 'perf') {
      return qTab;
    }
    if (qTab === 'lore' || qTab === 'notes' || qTab === 'capture' || qTab === 'system') {
      return 'more';
    }
    return 'home';
  });
  const [moreSection, setMoreSection] = useState(() => {
    const qTab = new URLSearchParams(window.location.search).get('tab');
    if (qTab === 'lore' || qTab === 'notes' || qTab === 'capture' || qTab === 'system') {
      return qTab;
    }
    return 'system';
  }); // 'system' | 'capture' | 'notes' | 'lore'
  const [toast, setToast] = useState(null);

  const [state, setState] = useState({
    activeGame: null,
    runningGames: [],
    games: [],
    settings: {},
  });
  const [aiContextGameId, setAiContextGameId] = useState(
    () => new URLSearchParams(window.location.search).get('gameId') || 'auto'
  );
  const [loreEntries, setLoreEntries] = useState([]);
  const [selectedLoreEntry, setSelectedLoreEntry] = useState(null);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [confirmKillGameId, setConfirmKillGameId] = useState('');
  const [confirmKillPid, setConfirmKillPid] = useState(null);
  const [confirmDeleteCapture, setConfirmDeleteCapture] = useState('');

  const [liveGameState, setLiveGameState] = useState(null);
  const [stateAnalysisMsg, setStateAnalysisMsg] = useState('');

  const [audioState, setAudioState] = useState({
    output: { volume: 100, muted: false, devices: [], defaultId: '' },
    input: { volume: 100, muted: false, devices: [], defaultId: '' },
    sessions: [],
  });
  const [mediaState, setMediaState] = useState({
    hasSession: false,
    title: '',
    artist: '',
    status: 'Stopped',
    thumbnail: '',
  });
  const [perf, setPerf] = useState(null);
  const [perfHistory, setPerfHistory] = useState({ cpu: [], gpu: [], ram: [], fps: [] });
  const [processes, setProcesses] = useState([]);
  const [procLoading, setProcLoading] = useState(false);
  const [sysSettings, setSysSettings] = useState({
    brightness: { supported: false, level: 100 },
    powerPlans: [],
    dndEnabled: false,
    gameModeEnabled: false,
    display: null,
  });
  const [captures, setCaptures] = useState([]);
  const [previewCapture, setPreviewCapture] = useState(null);
  const [renamingFile, setRenamingFile] = useState('');
  const [renameText, setRenameText] = useState('');
  const [notes, setNotes] = useState({ text: '', checklist: [] });
  const [newCheckText, setNewCheckText] = useState('');

  const showToast = useCallback((title, message = '', ok = true) => {
    setToast({ id: Date.now(), title, message, ok });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Initial session check + ?pair= auto-pairing
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const pairCode = (params.get('pair') || '').trim();
        if (pairCode) {
          params.delete('pair');
          const nextSearch = params.toString();
          const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
          window.history.replaceState(null, '', cleanUrl);
        }

        const current = await checkMobileSession();
        if (!alive) return;
        setHostName(current?.hostName || '');
        if (current?.authenticated) {
          setAuthenticated(true);
          setSessionInfo(current.session || null);
          return;
        }

        if (/^\d{6}$/.test(pairCode)) {
          setPinInput(pairCode);
          const paired = await pairMobileDevice(pairCode);
          if (!alive) return;
          if (paired?.ok) {
            setAuthenticated(true);
            setSessionInfo(paired.session || null);
            setPinInput('');
          } else {
            setPairError(paired?.error || 'PIN QR kedaluwarsa. Masukkan PIN terbaru dari PC.');
          }
        }
      } catch {
        if (alive) setPairError('Gagal terhubung ke PC.');
      } finally {
        if (alive) setAuthChecking(false);
      }
    })();

    const onUnauthorized = () => {
      disconnectMobileEventStream();
      setAuthenticated(false);
      setSessionInfo(null);
      setConnState('disconnected');
      setPairError('Sesi diputus atau kedaluwarsa. Masukkan PIN terbaru di PC.');
    };
    window.addEventListener('gc-mobile-unauthorized', onUnauthorized);
    return () => {
      alive = false;
      window.removeEventListener('gc-mobile-unauthorized', onUnauthorized);
    };
  }, []);

  const refreshState = useCallback(async () => {
    const st = await window.api.gameBarGetState();
    if (st) {
      setState({
        activeGame: st.activeGame || null,
        runningGames: st.runningGames || [],
        games: st.games || [],
        settings: st.settings || {},
      });
    }
  }, []);

  const refreshAudio = useCallback(async () => {
    const res = await window.api.gameBarGetAudioState();
    if (res?.ok) setAudioState(res);
  }, []);

  const refreshMedia = useCallback(async () => {
    const res = await window.api.gameBarGetMediaState();
    if (res) setMediaState(res);
  }, []);

  const refreshCaptures = useCallback(async () => {
    const res = await window.api.captureList();
    if (res?.ok && Array.isArray(res.items)) setCaptures(res.items);
  }, []);

  const refreshProcesses = useCallback(async () => {
    setProcLoading(true);
    try {
      const res = await window.api.gameBarListProcesses();
      if (res?.ok && Array.isArray(res.processes)) setProcesses(res.processes);
    } finally {
      setProcLoading(false);
    }
  }, []);

  const refreshSystem = useCallback(async () => {
    const res = await window.api.gameBarGetQuickSettings();
    if (res?.ok) setSysSettings(res);
  }, []);

  // Connect SSE + initial hydration once authenticated
  useEffect(() => {
    if (!authenticated) return undefined;
    registerMobileServiceWorker();
    const stopStream = connectMobileEventStream(setConnState);

    refreshState().catch(() => {});
    refreshAudio().catch(() => {});
    refreshMedia().catch(() => {});

    const unsubState = window.api.onGameBarStateChanged((st) => {
      if (!st) return;
      setState({
        activeGame: st.activeGame || null,
        runningGames: st.runningGames || [],
        games: st.games || [],
        settings: st.settings || {},
      });
    });
    const unsubToast = window.api.onGameBarToast((t) => {
      if (t) showToast(t.title || 'Info', t.message || '', t.ok !== false);
    });
    const unsubLib = window.api.onLibraryUpdated((payload) => {
      if (Array.isArray(payload?.games)) {
        setState((p) => ({ ...p, games: payload.games }));
      }
    });
    const unsubGameStatus = window.api.onGameStatusChanged(() => {
      refreshState().catch(() => {});
    });
    const unsubStateProg = window.api.onStateAnalysisProgress((ev) => {
      if (!ev || ev.gameId !== state.activeGame?.id) return;
      if (ev.stage === 'done') {
        setStateAnalysisMsg('');
        if (ev.ok && ev.state) setLiveGameState(ev.state);
      } else if (ev.stage === 'error') {
        setStateAnalysisMsg('');
      } else {
        setStateAnalysisMsg(ev.message || 'AI menganalisa state game...');
      }
    });

    return () => {
      stopStream();
      unsubState();
      unsubToast();
      unsubLib();
      unsubGameStatus();
      unsubStateProg();
    };
  }, [authenticated, refreshState, refreshAudio, refreshMedia, showToast, state.activeGame?.id]);

  // Tab-driven refreshes & polling
  useEffect(() => {
    if (!authenticated) return undefined;
    if (activeTab === 'home') {
      refreshState().catch(() => {});
      refreshAudio().catch(() => {});
      refreshMedia().catch(() => {});
      const t = setInterval(() => refreshMedia().catch(() => {}), 4000);
      return () => clearInterval(t);
    }
    if (activeTab === 'audio') {
      refreshAudio().catch(() => {});
    }
    if (activeTab === 'map') {
      refreshState().catch(() => {});
    }
    if (activeTab === 'perf') {
      let alive = true;
      const samplePerf = async () => {
        try {
          const sample = await window.api.gameBarGetPerformance();
          if (!alive || !sample) return;
          setPerf(sample);
          setPerfHistory((prev) => ({
            cpu: [...prev.cpu.slice(-23), sample.cpuPercent || 0],
            gpu: [...prev.gpu.slice(-23), sample.gpuPercent ?? 0],
            ram: [...prev.ram.slice(-23), sample.ramPercent || 0],
            fps: [...prev.fps.slice(-23), sample.fps ?? 0],
          }));
        } catch {}
      };
      samplePerf();
      refreshProcesses().catch(() => {});
      const t = setInterval(samplePerf, 2000);
      return () => {
        alive = false;
        clearInterval(t);
      };
    }
    if (activeTab === 'more') {
      if (moreSection === 'system') refreshSystem().catch(() => {});
      else if (moreSection === 'capture') refreshCaptures().catch(() => {});
    }
    return undefined;
  }, [authenticated, activeTab, moreSection, refreshState, refreshAudio, refreshMedia, refreshProcesses, refreshSystem, refreshCaptures]);

  // Read live state when active game changes
  useEffect(() => {
    const g = state.activeGame;
    const allowed = g?.safetyVerdict ? g.safetyVerdict.allowed : true;
    if (!authenticated || !g?.id || !g?.liveStateReaderEnabled || !allowed) {
      setLiveGameState(null);
      return undefined;
    }
    let alive = true;
    window.api
      .readGameLiveState(g.id)
      .then((res) => {
        if (alive && res?.ok && res.state) setLiveGameState(res.state);
        else if (alive) setLiveGameState(null);
      })
      .catch(() => {
        if (alive) setLiveGameState(null);
      });
    return () => {
      alive = false;
    };
  }, [authenticated, state.activeGame?.id, state.activeGame?.liveStateReaderEnabled, state.activeGame?.safetyVerdict]);

  // Notes & Lore Codex per active or deep-linked game
  const loreGameId =
    aiContextGameId && aiContextGameId !== 'auto'
      ? aiContextGameId
      : state.activeGame?.id || 'global';
  const notesKey = state.activeGame?.id || (aiContextGameId !== 'auto' ? aiContextGameId : 'global');

  useEffect(() => {
    if (!authenticated) return undefined;
    let alive = true;
    window.api
      .loreList?.(loreGameId)
      .then((list) => {
        if (!alive || !Array.isArray(list)) return;
        setLoreEntries(list);
        const requestedLoreId = new URLSearchParams(window.location.search).get('loreId');
        if (requestedLoreId) {
          const match = list.find((e) => e.id === requestedLoreId);
          if (match) setSelectedLoreEntry(match);
        }
      })
      .catch(() => {});
    const unsubLore = window.api.onLoreArchiveUpdated?.((payload) => {
      if (!alive || !Array.isArray(payload?.entries)) return;
      if (payload.gameId === loreGameId) {
        setLoreEntries(payload.entries);
      }
    });
    return () => {
      alive = false;
      unsubLore?.();
    };
  }, [authenticated, loreGameId]);

  useEffect(() => {
    if (!authenticated) return undefined;
    let alive = true;
    window.api
      .notesLoad(notesKey)
      .then((n) => {
        if (alive && n) setNotes(n);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [authenticated, notesKey]);

  const persistNotes = useCallback(
    async (nextNotes) => {
      setNotes(nextNotes);
      try {
        const saved = await window.api.notesSave({ gameId: notesKey, notes: nextNotes });
        if (saved) setNotes(saved);
      } catch (err) {
        showToast('Gagal', err?.message || 'Tidak bisa menyimpan catatan.', false);
      }
    },
    [notesKey, showToast]
  );

  const handlePairSubmit = async (e) => {
    e.preventDefault();
    const cleanPin = pinInput.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6) {
      setPairError('Masukkan 6 digit PIN pairing dari PC.');
      return;
    }
    setPairBusy(true);
    setPairError('');
    try {
      const res = await pairMobileDevice(cleanPin, deviceName);
      if (res?.ok) {
        setAuthenticated(true);
        setSessionInfo(res.session || null);
        setPinInput('');
      } else {
        setPairError(res?.error || 'PIN tidak cocok.');
      }
    } catch {
      setPairError('Gagal menghubungi PC.');
    } finally {
      setPairBusy(false);
    }
  };

  const handleLogout = async () => {
    await logoutMobileSession();
    setAuthenticated(false);
    setSessionInfo(null);
    setConnState('disconnected');
  };

  const selectedAiGame = useMemo(() => {
    if (aiContextGameId === 'auto') return null;
    return state.games.find((g) => g.id === aiContextGameId) || null;
  }, [aiContextGameId, state.games]);

  const aiActiveGameProp = useMemo(() => {
    if (aiContextGameId === 'auto') return state.activeGame;
    return state.activeGame?.id === aiContextGameId ? state.activeGame : null;
  }, [aiContextGameId, state.activeGame]);

  const filteredGames = useMemo(() => {
    const q = libraryQuery.trim().toLowerCase();
    const sorted = [...(state.games || [])].sort((a, b) => {
      if (Boolean(a.favorite) !== Boolean(b.favorite)) return a.favorite ? -1 : 1;
      const ta = a.lastPlayedAt ? Date.parse(a.lastPlayedAt) : 0;
      const tb = b.lastPlayedAt ? Date.parse(b.lastPlayedAt) : 0;
      if (ta !== tb) return tb - ta;
      return String(a.name || '').localeCompare(String(b.name || ''));
    });
    if (!q) return sorted.slice(0, 60);
    return sorted.filter((g) => String(g.name || '').toLowerCase().includes(q)).slice(0, 60);
  }, [state.games, libraryQuery]);

  const aiEnabled = Boolean(state.settings?.aiEnabled);
  const visibleMobileTabs = useMemo(
    () => (aiEnabled ? MOBILE_TABS : MOBILE_TABS.filter((t) => t.id !== 'ai')),
    [aiEnabled]
  );
  useEffect(() => {
    if (!aiEnabled && activeTab === 'ai') {
      setActiveTab('home');
    }
  }, [aiEnabled, activeTab]);

  const pinned = state.settings?.gameBarPinnedWidgets || {};
  const togglePin = async (widgetKey) => {
    const nextPins = { ...pinned, [widgetKey]: !pinned[widgetKey] };
    try {
      const updated = await window.api.gameBarUpdateHudConfig({ gameBarPinnedWidgets: nextPins });
      if (updated) setState((p) => ({ ...p, settings: updated }));
    } catch {}
  };

  if (authChecking) {
    return (
      <div className="min-h-[100dvh] bg-[#071801] text-[#DCEBD2] flex flex-col items-center justify-center p-6 gap-3">
        <img src={logoUnrendered} alt="UNRENDERED" className="w-12 h-12 object-contain animate-pulse" />
        <div className="text-xs font-semibold text-[#D8FF3D]">Menghubungkan ke PC...</div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="min-h-[100dvh] bg-[#071801] text-[#DCEBD2] flex flex-col items-center justify-center p-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="w-full max-w-sm rounded-2xl bg-[#0D2405] border border-[#D8FF3D]/30 p-6 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <img src={logoUnrendered} alt="UNRENDERED" className="w-10 h-10 object-contain shrink-0" />
            <div className="min-w-0">
              <div className="unr-tech text-sm text-white truncate">MOBILE COMPANION</div>
              <div className="text-[11px] text-[#DCEBD2]/65 truncate">
                {hostName ? `PC Host: ${hostName}` : 'Wi-Fi Lokal (LAN)'}
              </div>
            </div>
          </div>

          <p className="text-xs text-[#DCEBD2]/80 leading-relaxed">
            Masukkan <strong>6 digit PIN pairing</strong> yang tampil di Pengaturan &rarr; Mobile Companion pada PC Anda.
          </p>

          <form onSubmit={handlePairSubmit} className="space-y-3.5">
            <div>
              <label className="block text-[11px] font-semibold text-[#DCEBD2]/75 mb-1">PIN Pairing (6 Digit)</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full px-4 py-3 rounded-xl bg-[#041000] border border-[#D8FF3D]/40 text-center text-2xl font-mono font-bold tracking-[0.35em] text-[#D8FF3D] placeholder-[#DCEBD2]/25 focus:outline-none focus:border-[#D8FF3D]"
                autoFocus
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#DCEBD2]/75 mb-1">
                Nama Perangkat (Opsional)
              </label>
              <input
                type="text"
                maxLength={40}
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Contoh: HP Utama"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#041000] border border-white/15 text-xs text-white placeholder-[#DCEBD2]/40 focus:outline-none focus:border-[#D8FF3D]"
              />
            </div>

            {pairError && (
              <div className="px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
                {pairError}
              </div>
            )}

            <button
              type="submit"
              disabled={pairBusy || pinInput.length < 6}
              className="w-full py-3 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] disabled:opacity-45 text-xs font-extrabold text-[#071801] transition"
            >
              {pairBusy ? 'Memverifikasi...' : 'Hubungkan ke PC'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-[#071801] text-[#DCEBD2] flex flex-col overflow-hidden select-none">
      {/* Top Bar */}
      <header className="shrink-0 px-3.5 pt-[max(0.65rem,env(safe-area-inset-top))] pb-2.5 bg-[#0D2405]/95 border-b border-white/10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <img src={logoUnrendered} alt="UNRENDERED" className="w-6 h-6 object-contain shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="unr-tech text-[11px] text-white truncate">UNRENDERED</span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${
                  connState === 'connected'
                    ? 'bg-[#D8FF3D]/15 text-[#D8FF3D]'
                    : connState === 'reconnecting' || connState === 'connecting'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                <WifiIcon className="w-2.5 h-2.5" />
                {connState === 'connected' ? 'Live' : connState === 'reconnecting' ? 'Sync...' : 'Off'}
              </span>
            </div>
            <div className="text-[10px] text-[#DCEBD2]/65 truncate">
              {state.activeGame ? `Aktif: ${state.activeGame.name}` : sessionInfo?.deviceName || 'PC Standby'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={async () => {
              try {
                await window.api.captureTakeScreenshot({ gameName: state.activeGame?.name || 'Desktop' });
              } catch (err) {
                showToast('Gagal', err?.message || 'Gagal mengambil screenshot.', false);
              }
            }}
            className="p-2 rounded-xl bg-[#12340A] border border-white/12 text-[#D8FF3D] active:scale-95 transition"
            title="Screenshot Layar PC"
            aria-label="Screenshot Layar PC"
          >
            <CameraIcon className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="p-2 rounded-xl bg-white/6 border border-white/10 text-[#DCEBD2]/75 hover:text-rose-300 active:scale-95 transition"
            title="Putuskan Koneksi"
            aria-label="Putuskan Koneksi"
          >
            <PowerIcon className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div
          className={`mx-3 mt-2 shrink-0 px-3 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            toast.ok
              ? 'bg-[#12340A] border-[#D8FF3D]/45 text-white'
              : 'bg-rose-950/85 border-rose-500/50 text-rose-100'
          }`}
        >
          <div className="min-w-0">
            <div className="font-bold truncate">{toast.title}</div>
            {toast.message && <div className="text-[11px] opacity-85 truncate">{toast.message}</div>}
          </div>
          <button type="button" onClick={() => setToast(null)} className="p-1 text-white/70">
            <CloseIcon className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {aiEnabled && activeTab === 'ai' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="shrink-0 px-3 py-2 bg-[#0D2405]/70 border-b border-white/10 flex items-center gap-2">
              <SmartphoneIcon className="w-3.5 h-3.5 text-[#D8FF3D] shrink-0" />
              <span className="text-[11px] font-semibold text-[#DCEBD2]/80 shrink-0">Konteks:</span>
              <select
                value={aiContextGameId}
                onChange={(e) => setAiContextGameId(e.target.value)}
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#041000] border border-white/15 text-xs text-white focus:outline-none focus:border-[#D8FF3D]"
              >
                <option value="auto">
                  {state.activeGame ? `Otomatis (Aktif: ${state.activeGame.name})` : 'Global / Library & PC'}
                </option>
                {state.games.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 min-h-0 flex">
              <AiCompanionDrawer
                open
                embedded
                isMobileRemote
                activeGame={aiActiveGameProp}
                selectedGame={selectedAiGame}
                games={state.games}
                settings={state.settings}
                onGamesUpdated={(updated) => setState((p) => ({ ...p, games: updated }))}
                onSettingsUpdated={(updated) => setState((p) => ({ ...p, settings: updated }))}
                onLaunchGame={async (id) => {
                  await window.api.launchGame(id);
                  refreshState();
                }}
                onToast={(msg, type) => showToast('AI Companion', msg, type !== 'error')}
              />
            </div>
          </div>
        )}

        {activeTab === 'map' && (
          <div className="flex-1 min-h-0 flex">
            <InteractiveMapPanel
              compact
              isMobileRemote
              gameId={state.activeGame?.id || 'global'}
              gameName={state.activeGame?.name || 'Umum'}
            />
          </div>
        )}

        {activeTab === 'home' && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
            {/* Active Game Card */}
            <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-3">
              {state.activeGame ? (
                <>
                  <div className="flex items-center gap-3">
                    {state.activeGame.cover ? (
                      <img
                        src={state.activeGame.cover}
                        alt={state.activeGame.name}
                        className="w-12 h-16 rounded-lg object-cover border border-white/15 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-16 rounded-lg bg-[#12340A] border border-white/15 flex items-center justify-center shrink-0">
                        <GamepadIcon className="w-5 h-5 text-[#D8FF3D]" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="inline-block px-2 py-0.5 rounded bg-[#D8FF3D]/15 text-[#D8FF3D] text-[10px] font-bold">
                        SEDANG BERJALAN &bull; {state.activeGame.elapsedMinutes || 0}m
                      </span>
                      <div className="text-sm font-bold text-white truncate mt-1">{state.activeGame.name}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => window.api.captureTakeScreenshot({ gameName: state.activeGame.name })}
                      className="py-2.5 px-3 rounded-xl bg-[#12340A] border border-[#D8FF3D]/35 text-xs font-bold text-[#D8FF3D] flex items-center justify-center gap-1.5"
                    >
                      <CameraIcon className="w-4 h-4" />
                      Screenshot PC
                    </button>
                    {confirmKillGameId === state.activeGame.id ? (
                      <button
                        type="button"
                        onClick={async () => {
                          setConfirmKillGameId('');
                          const res = await window.api.gameBarForceCloseGame(state.activeGame.id);
                          showToast(res?.ok ? 'Game Ditutup' : 'Gagal', res?.message || res?.error || '', Boolean(res?.ok));
                          refreshState();
                        }}
                        className="py-2.5 px-3 rounded-xl bg-[#FF3B3B] text-xs font-extrabold text-white"
                      >
                        Konfirmasi Tutup?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmKillGameId(state.activeGame.id)}
                        className="py-2.5 px-3 rounded-xl bg-rose-500/18 border border-rose-500/40 text-xs font-bold text-rose-200"
                      >
                        Tutup Game
                      </button>
                    )}
                  </div>

                  {/* Live State Reader */}
                  <div className="space-y-2 pt-1 border-t border-white/10">
                    <button
                      type="button"
                      onClick={async () => {
                        const nextEnabled = !state.activeGame.liveStateReaderEnabled;
                        const res = await window.api.setLiveStateReader({
                          gameId: state.activeGame.id,
                          enabled: nextEnabled,
                        });
                        if (!res?.ok) {
                          showToast('Terkunci', res?.error || 'Tidak diizinkan untuk game ini.', false);
                        } else if (nextEnabled && res?.needsAiAnalysis) {
                          showToast('Analisa State', 'AI sedang memindai save game...', true);
                          window.api.analyzeGameState(state.activeGame.id).catch(() => {});
                        } else {
                          showToast('Baca State', nextEnabled ? 'Mode baca state aktif.' : 'Mode dimatikan.', true);
                        }
                      }}
                      className={`w-full px-3 py-2.5 rounded-xl border flex items-center justify-between text-xs font-semibold ${
                        state.activeGame.liveStateReaderEnabled
                          ? 'bg-[#D8FF3D]/14 border-[#D8FF3D]/50 text-white'
                          : 'bg-[#041000] border-white/12 text-[#DCEBD2]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <ShieldIcon className="w-4 h-4 text-[#D8FF3D]" />
                        Baca State Game (AI)
                      </span>
                      <span className="text-[11px] font-bold text-[#D8FF3D]">
                        {state.activeGame.liveStateReaderEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>
                    {state.activeGame.liveStateReaderEnabled && stateAnalysisMsg && (
                      <div className="px-3 py-2 rounded-xl bg-[#041000] border border-[#D8FF3D]/30 text-[11px] text-[#D8FF3D]">
                        {stateAnalysisMsg}
                      </div>
                    )}
                    {state.activeGame.liveStateReaderEnabled && !stateAnalysisMsg && liveGameState?.ok && (
                      <div className="px-3 py-2 rounded-xl bg-[#041000] border border-[#D8FF3D]/30 text-xs font-mono text-[#D8FF3D]">
                        {liveGameState.summaryLine}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-white">PC Standby</div>
                    <div className="text-[11px] text-[#DCEBD2]/65">Belum ada game berjalan. Luncurkan dari daftar di bawah.</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.api.captureTakeScreenshot({ gameName: 'Desktop' })}
                    className="shrink-0 px-3 py-2 rounded-xl bg-[#12340A] border border-[#D8FF3D]/40 text-xs font-bold text-[#D8FF3D]"
                  >
                    Screenshot
                  </button>
                </div>
              )}
            </section>

            {/* Quick Volume & Media */}
            <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#DCEBD2]/70">Volume &amp; Media PC</span>
                <span className="text-xs font-mono font-bold text-[#D8FF3D]">{audioState.output?.volume ?? 100}%</span>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await window.api.gameBarSetMasterAudio({ muted: !audioState.output?.muted });
                    if (res?.ok) setAudioState(res);
                  }}
                  className="p-2.5 rounded-xl bg-[#041000] border border-white/12"
                >
                  {audioState.output?.muted ? (
                    <VolumeOffIcon className="w-4 h-4 text-[#FF3B3B]" />
                  ) : (
                    <VolumeOnIcon className="w-4 h-4 text-[#D8FF3D]" />
                  )}
                </button>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={audioState.output?.volume ?? 100}
                  onChange={async (e) => {
                    const vol = Number(e.target.value);
                    setAudioState((p) => ({ ...p, output: { ...p.output, volume: vol } }));
                    await window.api.gameBarSetMasterAudio({ volume: vol });
                  }}
                  className="flex-1 accent-[#D8FF3D]"
                />
              </div>

              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="flex items-center gap-2.5">
                  {mediaState.thumbnail ? (
                    <img src={mediaState.thumbnail} alt="Media" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                  ) : (
                    <div className="w-9 h-9 rounded-lg bg-[#041000] border border-white/10 flex items-center justify-center text-[#D8FF3D] shrink-0">
                      ♫
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">
                      {mediaState.hasSession && mediaState.title ? mediaState.title : 'Media PC Siap'}
                    </div>
                    <div className="text-[11px] text-[#DCEBD2]/65 truncate">
                      {mediaState.hasSession && mediaState.artist ? mediaState.artist : 'Spotify / Browser / Pemutar aktif'}
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.api.gameBarControlMedia('prev');
                      if (res) setMediaState(res);
                    }}
                    className="py-2.5 rounded-xl bg-[#12340A] border border-white/10 flex items-center justify-center"
                    aria-label="Sebelumnya"
                  >
                    <SkipBackIcon className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.api.gameBarControlMedia('play_pause');
                      if (res) setMediaState(res);
                    }}
                    className="py-2.5 rounded-xl bg-[#D8FF3D] text-[#071801] flex items-center justify-center font-bold"
                    aria-label="Putar atau Jeda"
                  >
                    {mediaState.status === 'Playing' ? <PauseIcon className="w-4 h-4" /> : <PlayIcon className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.api.gameBarControlMedia('next');
                      if (res) setMediaState(res);
                    }}
                    className="py-2.5 rounded-xl bg-[#12340A] border border-white/10 flex items-center justify-center"
                    aria-label="Berikutnya"
                  >
                    <SkipForwardIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </section>

            {/* Quick Launcher Actions */}
            <section className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => window.api.gameBarOpenMainLauncher({ enterBigPicture: false })}
                className="py-2.5 px-3 rounded-xl bg-[#0D2405] border border-white/12 text-xs font-semibold text-white"
              >
                Buka Launcher PC
              </button>
              <button
                type="button"
                onClick={() => window.api.gameBarOpenMainLauncher({ enterBigPicture: true })}
                className="py-2.5 px-3 rounded-xl bg-[#0D2405] border border-[#884CFA]/45 text-xs font-semibold text-[#D7C2FF]"
              >
                Big Picture PC
              </button>
            </section>

            {/* Game Library Launcher */}
            <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#DCEBD2]/70">
                  Luncurkan Game ({state.games.length})
                </span>
              </div>
              <div className="relative">
                <SearchIcon className="w-4 h-4 text-[#DCEBD2]/50 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={libraryQuery}
                  onChange={(e) => setLibraryQuery(e.target.value)}
                  placeholder="Cari game di PC..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white placeholder-[#DCEBD2]/45 focus:outline-none focus:border-[#D8FF3D]"
                />
              </div>
              <div className="space-y-1.5 max-h-72 overflow-y-auto">
                {filteredGames.map((g) => (
                  <div
                    key={g.id}
                    className="flex items-center justify-between gap-2.5 p-2 rounded-xl bg-[#041000]/80 border border-white/8"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {g.cover ? (
                        <img src={g.cover} alt={g.name} className="w-9 h-12 rounded-md object-cover shrink-0" />
                      ) : (
                        <div className="w-9 h-12 rounded-md bg-[#12340A] flex items-center justify-center shrink-0">
                          <GamepadIcon className="w-4 h-4 text-[#D8FF3D]" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{g.name}</div>
                        <div className="text-[10px] text-[#DCEBD2]/60 truncate">
                          {g.source || 'local'} {g.playtimeMinutes ? `• ${Math.round(g.playtimeMinutes / 60)}j` : ''}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.launchGame(g.id);
                        showToast(
                          res?.success ? 'Meluncurkan Game' : 'Gagal Meluncurkan',
                          res?.success ? g.name : res?.error || '',
                          Boolean(res?.success)
                        );
                        refreshState();
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#D8FF3D] text-[#071801] text-xs font-extrabold shrink-0"
                    >
                      <PlayIcon className="w-3 h-3" />
                      Main
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'audio' && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
            <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#D8FF3D]">Output Audio Utama</span>
                <button type="button" onClick={refreshAudio} className="p-1.5 rounded-lg bg-white/8 text-[#DCEBD2]">
                  <RefreshIcon className="w-3.5 h-3.5" />
                </button>
              </div>
              <select
                value={audioState.output?.defaultId || ''}
                onChange={async (e) => {
                  const res = await window.api.gameBarSetDefaultAudioDevice(e.target.value);
                  if (res?.ok) refreshAudio();
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-[#041000] border border-white/12 text-xs text-white"
              >
                {(audioState.output?.devices || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await window.api.gameBarSetMasterAudio({ muted: !audioState.output?.muted });
                    if (res?.ok) setAudioState(res);
                  }}
                  className="px-3 py-2 rounded-xl bg-[#12340A] border border-white/12 text-xs font-bold"
                >
                  {audioState.output?.muted ? 'Unmute' : 'Mute'}
                </button>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={audioState.output?.volume ?? 100}
                  onChange={async (e) => {
                    const vol = Number(e.target.value);
                    setAudioState((p) => ({ ...p, output: { ...p.output, volume: vol } }));
                    await window.api.gameBarSetMasterAudio({ volume: vol });
                  }}
                  className="flex-1 accent-[#D8FF3D]"
                />
                <span className="w-10 text-right text-xs font-mono">{audioState.output?.volume ?? 100}%</span>
              </div>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 block">Input Mikrofon</span>
              <select
                value={audioState.input?.defaultId || ''}
                onChange={async (e) => {
                  const res = await window.api.gameBarSetDefaultAudioDevice(e.target.value);
                  if (res?.ok) refreshAudio();
                }}
                className="w-full px-3 py-2.5 rounded-xl bg-[#041000] border border-white/12 text-xs text-white"
              >
                {(audioState.input?.devices || []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await window.api.gameBarSetMicAudio({ muted: !audioState.input?.muted });
                    if (res?.ok) setAudioState(res);
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1 ${
                    audioState.input?.muted
                      ? 'bg-rose-500/25 border border-rose-500/45 text-rose-200'
                      : 'bg-[#12340A] border border-white/12'
                  }`}
                >
                  <MicIcon className="w-3.5 h-3.5" />
                  {audioState.input?.muted ? 'Unmute' : 'Mute'}
                </button>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={audioState.input?.volume ?? 100}
                  onChange={async (e) => {
                    const vol = Number(e.target.value);
                    setAudioState((p) => ({ ...p, input: { ...p.input, volume: vol } }));
                    await window.api.gameBarSetMicAudio({ volume: vol });
                  }}
                  className="flex-1 accent-[#D8FF3D]"
                />
                <span className="w-10 text-right text-xs font-mono">{audioState.input?.volume ?? 100}%</span>
              </div>
            </section>

            <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#DCEBD2]/70">
                  Mixer Aplikasi (WASAPI)
                </span>
                <button type="button" onClick={refreshAudio} className="text-xs font-semibold text-[#D8FF3D]">
                  Segarkan
                </button>
              </div>
              {(audioState.sessions || []).length === 0 ? (
                <div className="text-xs text-[#DCEBD2]/55 py-4 text-center">Belum ada aplikasi yang memutar audio.</div>
              ) : (
                <div className="space-y-2">
                  {audioState.sessions.map((sess) => (
                    <div key={sess.pid} className="p-3 rounded-xl bg-[#041000]/80 border border-white/8 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">
                            {sess.displayName || sess.processName}
                          </div>
                          <div className="text-[10px] font-mono text-[#DCEBD2]/55">
                            {sess.processName}.exe &bull; PID {sess.pid}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const nextMute = !sess.muted;
                            setAudioState((p) => ({
                              ...p,
                              sessions: p.sessions.map((s) => (s.pid === sess.pid ? { ...s, muted: nextMute } : s)),
                            }));
                            await window.api.gameBarSetAppAudio({ pid: sess.pid, muted: nextMute });
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${
                            sess.muted
                              ? 'bg-rose-500/25 border border-rose-500/40 text-rose-200'
                              : 'bg-white/10 text-white'
                          }`}
                        >
                          {sess.muted ? 'Muted' : 'Mute'}
                        </button>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min="0"
                          max="100"
                          value={sess.volume ?? 100}
                          onChange={async (e) => {
                            const vol = Number(e.target.value);
                            setAudioState((p) => ({
                              ...p,
                              sessions: p.sessions.map((s) => (s.pid === sess.pid ? { ...s, volume: vol } : s)),
                            }));
                            await window.api.gameBarSetAppAudio({ pid: sess.pid, volume: vol });
                          }}
                          className="flex-1 accent-[#D8FF3D]"
                        />
                        <span className="w-10 text-right text-xs font-mono">{sess.volume ?? 100}%</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {activeTab === 'perf' && (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-3 rounded-2xl bg-[#0D2405] border border-white/10 border-l-[3px] border-l-[#D8FF3D]">
                <div className="text-[10px] font-bold text-[#DCEBD2]/65">CPU</div>
                <div className="text-xl font-mono font-bold text-[#D8FF3D] tabular-nums">
                  {perf?.cpuPercent ?? '--'}%
                </div>
                <MiniSparkline values={perfHistory.cpu} color="#D8FF3D" />
              </div>
              <div className="p-3 rounded-2xl bg-[#0D2405] border border-white/10 border-l-[3px] border-l-[#2FA8FF]">
                <div className="text-[10px] font-bold text-[#DCEBD2]/65">GPU &amp; SUHU</div>
                <div className="text-lg font-mono font-bold text-[#2FA8FF] tabular-nums truncate">
                  {perf?.gpuPercent != null ? `${perf.gpuPercent}%` : 'N/A'}
                  {perf?.gpuTempC != null ? ` · ${perf.gpuTempC}°C` : ''}
                </div>
                <MiniSparkline values={perfHistory.gpu} color="#2FA8FF" />
              </div>
              <div className="p-3 rounded-2xl bg-[#0D2405] border border-white/10 border-l-[3px] border-l-[#884CFA]">
                <div className="text-[10px] font-bold text-[#DCEBD2]/65">RAM &amp; VRAM</div>
                <div className="text-base font-mono font-bold text-[#D7C2FF] tabular-nums">
                  {perf ? `${perf.ramUsedGb}/${perf.ramTotalGb} GB` : '--'}
                </div>
                <div className="text-[10px] text-[#DCEBD2]/60">
                  VRAM: {perf?.vramUsedGb != null ? `${perf.vramUsedGb}/${perf.vramTotalGb}G` : 'N/A'}
                </div>
                <MiniSparkline values={perfHistory.ram} color="#884CFA" />
              </div>
              <div className="p-3 rounded-2xl bg-[#0D2405] border border-white/10 border-l-[3px] border-l-[#FFB020]">
                <div className="text-[10px] font-bold text-[#DCEBD2]/65">FPS (DWM)</div>
                <div className="text-xl font-mono font-bold text-[#FFB020] tabular-nums">
                  {perf?.fps != null ? `${perf.fps} FPS` : perf?.refreshHz ? `${perf.refreshHz}Hz` : '--'}
                </div>
                <MiniSparkline values={perfHistory.fps} color="#FFB020" max={Math.max(120, perf?.refreshHz || 144)} />
              </div>
            </div>

            <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#DCEBD2]/70">
                  Proses Pemakan RAM
                </span>
                <button
                  type="button"
                  disabled={procLoading}
                  onClick={refreshProcesses}
                  className="text-xs font-semibold text-[#D8FF3D]"
                >
                  {procLoading ? 'Memuat...' : 'Segarkan'}
                </button>
              </div>
              <div className="space-y-1.5">
                {processes.map((proc) => (
                  <div
                    key={proc.pid}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#041000]/80 border border-white/8 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-white truncate">{proc.name}.exe</div>
                      <div className="text-[10px] font-mono text-[#DCEBD2]/60">
                        {proc.ramMb} MB &bull; CPU {proc.cpuSec}s
                      </div>
                    </div>
                    {proc.protected ? (
                      <span className="px-2 py-0.5 rounded bg-white/8 text-[10px] text-[#DCEBD2]/55 shrink-0">Sistem</span>
                    ) : confirmKillPid === proc.pid ? (
                      <button
                        type="button"
                        onClick={async () => {
                          setConfirmKillPid(null);
                          const res = await window.api.gameBarKillProcess({ pid: proc.pid, name: proc.name });
                          showToast(res?.ok ? 'Proses Ditutup' : 'Gagal', res?.message || res?.error || '', Boolean(res?.ok));
                          if (res?.ok) refreshProcesses();
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#FF3B3B] text-[11px] font-bold text-white shrink-0"
                      >
                        Yakin?
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmKillPid(proc.pid)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/35 text-[11px] font-semibold text-rose-200 shrink-0"
                      >
                        Tutup
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {activeTab === 'more' && (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="shrink-0 px-3.5 pt-3 pb-2 flex gap-1.5 overflow-x-auto">
              {[
                { id: 'lore', label: `Lore (${loreEntries.length})` },
                { id: 'notes', label: 'Catatan' },
                { id: 'capture', label: 'Capture' },
                { id: 'system', label: 'Sistem' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setMoreSection(s.id)}
                  className={`flex-1 min-w-[78px] py-2 px-2 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                    moreSection === s.id
                      ? 'bg-[#D8FF3D] border-[#D8FF3D] text-[#071801]'
                      : 'bg-[#0D2405] border-white/12 text-[#DCEBD2]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
              {moreSection === 'system' && (
                <>
                  <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-3">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#D8FF3D]">
                      Kecerahan &amp; Power Plan
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span>Kecerahan Layar</span>
                        <span className="font-mono text-[#D8FF3D]">
                          {sysSettings.brightness?.supported ? `${sysSettings.brightness.level}%` : 'Eksternal'}
                        </span>
                      </div>
                      {sysSettings.brightness?.supported && (
                        <input
                          type="range"
                          min="0"
                          max="100"
                          value={sysSettings.brightness.level}
                          onChange={async (e) => {
                            const level = Number(e.target.value);
                            setSysSettings((p) => ({ ...p, brightness: { ...p.brightness, level } }));
                            await window.api.gameBarSetBrightness(level);
                          }}
                          className="w-full accent-[#D8FF3D]"
                        />
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold">Windows Power Plan</div>
                      {(sysSettings.powerPlans || []).map((plan) => (
                        <button
                          key={plan.guid}
                          type="button"
                          onClick={async () => {
                            const res = await window.api.gameBarSetPowerPlan(plan.guid);
                            if (res?.ok) setSysSettings((p) => ({ ...p, powerPlans: res.powerPlans }));
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl border text-xs font-semibold ${
                            plan.active
                              ? 'bg-[#D8FF3D]/15 border-[#D8FF3D] text-white'
                              : 'bg-[#041000] border-white/10 text-[#DCEBD2]'
                          }`}
                        >
                          <span className="truncate">{plan.name}</span>
                          {plan.active && <span className="text-[10px] font-bold text-[#D8FF3D]">AKTIF</span>}
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                      Mode Fokus &amp; Pinned HUD PC
                    </div>
                    <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#041000] border border-white/10">
                      <div>
                        <div className="text-xs font-bold text-white">Do Not Disturb</div>
                        <div className="text-[10px] text-[#DCEBD2]/60">Matikan notifikasi Windows</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(sysSettings.dndEnabled)}
                        onChange={async (e) => {
                          const res = await window.api.gameBarSetDoNotDisturb(e.target.checked);
                          if (res?.ok) setSysSettings((p) => ({ ...p, dndEnabled: res.dndEnabled }));
                        }}
                        className="w-4 h-4 accent-[#D8FF3D]"
                      />
                    </label>
                    <label className="flex items-center justify-between p-2.5 rounded-xl bg-[#041000] border border-white/10">
                      <div>
                        <div className="text-xs font-bold text-white">Windows Game Mode</div>
                        <div className="text-[10px] text-[#DCEBD2]/60">Prioritaskan proses game</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(sysSettings.gameModeEnabled)}
                        onChange={async (e) => {
                          const res = await window.api.gameBarSetWindowsGameMode(e.target.checked);
                          if (res?.ok) setSysSettings((p) => ({ ...p, gameModeEnabled: res.gameModeEnabled }));
                        }}
                        className="w-4 h-4 accent-[#D8FF3D]"
                      />
                    </label>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {[
                        { key: 'performance', label: 'HUD Performa' },
                        { key: 'clock', label: 'HUD Jam' },
                        { key: 'media', label: 'HUD Media' },
                        { key: 'notes', label: 'HUD Catatan' },
                      ].map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => togglePin(item.key)}
                          className={`py-2 px-2.5 rounded-xl border text-xs font-semibold ${
                            pinned[item.key]
                              ? 'bg-[#D8FF3D]/15 border-[#D8FF3D]/60 text-[#D8FF3D]'
                              : 'bg-[#041000] border-white/10 text-[#DCEBD2]'
                          }`}
                        >
                          {item.label}: {pinned[item.key] ? 'ON' : 'OFF'}
                        </button>
                      ))}
                    </div>

                    <div className="pt-2 space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span>Transparansi HUD PC</span>
                        <span className="font-mono text-[#D8FF3D]">{state.settings?.gameBarHudOpacity ?? 85}%</span>
                      </div>
                      <input
                        type="range"
                        min="30"
                        max="100"
                        value={state.settings?.gameBarHudOpacity ?? 85}
                        onChange={async (e) => {
                          const updated = await window.api.gameBarUpdateHudConfig({
                            gameBarHudOpacity: Number(e.target.value),
                          });
                          if (updated) setState((p) => ({ ...p, settings: updated }));
                        }}
                        className="w-full accent-[#D8FF3D]"
                      />
                    </div>
                  </section>
                </>
              )}

              {moreSection === 'capture' && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await window.api.captureTakeScreenshot({ gameName: state.activeGame?.name || 'Desktop' });
                        refreshCaptures();
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-[#D8FF3D] text-[#071801] text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                    >
                      <CameraIcon className="w-4 h-4" />
                      Ambil Screenshot PC
                    </button>
                    <button
                      type="button"
                      onClick={refreshCaptures}
                      className="px-3.5 py-2.5 rounded-xl bg-[#0D2405] border border-white/12 text-xs font-semibold"
                    >
                      <RefreshIcon className="w-4 h-4" />
                    </button>
                  </div>

                  {captures.length === 0 ? (
                    <div className="p-6 rounded-2xl bg-[#0D2405] border border-white/10 text-center text-xs text-[#DCEBD2]/60">
                      Belum ada screenshot atau rekaman tersimpan.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      {captures.map((item) => (
                        <div
                          key={item.filename}
                          className="rounded-xl bg-[#0D2405] border border-white/10 overflow-hidden flex flex-col"
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewCapture(item)}
                            className="aspect-video bg-black relative overflow-hidden"
                          >
                            {item.type === 'video' ? (
                              <video src={item.url} className="w-full h-full object-cover" muted />
                            ) : (
                              <img src={item.url} alt={item.filename} className="w-full h-full object-cover" />
                            )}
                          </button>
                          <div className="p-2 space-y-1.5">
                            {renamingFile === item.filename ? (
                              <div className="flex gap-1">
                                <input
                                  type="text"
                                  value={renameText}
                                  onChange={(e) => setRenameText(e.target.value)}
                                  className="flex-1 min-w-0 px-1.5 py-1 rounded bg-[#041000] border border-[#D8FF3D] text-[11px] text-white"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await window.api.captureRename({
                                      filename: item.filename,
                                      newName: renameText,
                                    });
                                    setRenamingFile('');
                                    if (res?.ok) refreshCaptures();
                                  }}
                                  className="px-2 py-1 rounded bg-[#D8FF3D] text-[#071801] text-[10px] font-bold"
                                >
                                  OK
                                </button>
                              </div>
                            ) : (
                              <div className="text-[11px] font-semibold text-white truncate">{item.filename}</div>
                            )}
                            <div className="flex items-center justify-between text-[10px] text-[#DCEBD2]/60">
                              <span>{formatBytesShort(item.sizeBytes)}</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingFile(item.filename);
                                    setRenameText(item.filename);
                                  }}
                                  className="p-1 rounded hover:bg-white/10"
                                  aria-label="Ubah nama"
                                >
                                  <EditIcon className="w-3 h-3" />
                                </button>
                                {confirmDeleteCapture === item.filename ? (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      setConfirmDeleteCapture('');
                                      await window.api.captureDelete(item.filename);
                                      refreshCaptures();
                                    }}
                                    className="px-1.5 py-0.5 rounded bg-[#FF3B3B] text-white text-[10px] font-bold"
                                  >
                                    Hapus
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCapture(item.filename)}
                                    className="p-1 rounded hover:bg-white/10 text-rose-300"
                                    aria-label="Hapus capture"
                                  >
                                    <TrashIcon className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {moreSection === 'lore' && (
                <section className="space-y-3">
                  {selectedLoreEntry ? (
                    <div className="p-4 rounded-2xl bg-[#0D2405] border border-[#D8FF3D]/40 space-y-3">
                      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                        <button
                          type="button"
                          onClick={() => setSelectedLoreEntry(null)}
                          className="px-2.5 py-1 rounded-lg bg-[#041000] border border-white/15 text-xs font-bold text-[#D8FF3D]"
                        >
                          ← Daftar
                        </button>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#C7A6FF] truncate">
                          {selectedLoreEntry.gameName || 'Lore Codex'}
                        </span>
                      </div>
                      <h3 className="text-base font-extrabold text-white">{selectedLoreEntry.title}</h3>
                      <div className="text-[13.5px] leading-[1.7] text-[#DCEBD2] whitespace-pre-wrap">
                        {selectedLoreEntry.content}
                      </div>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#D8FF3D]">
                          Lore Codex ({loreEntries.length})
                        </span>
                        {state.games.length > 0 && (
                          <select
                            value={loreGameId}
                            onChange={(e) => setAiContextGameId(e.target.value)}
                            className="max-w-[165px] px-2 py-1 rounded-lg bg-[#041000] border border-white/15 text-[11px] text-white"
                          >
                            <option value="auto">Otomatis / Global</option>
                            {state.games.map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                      {loreEntries.length === 0 ? (
                        <p className="text-xs text-[#DCEBD2]/65 leading-relaxed">
                          Belum ada buku, surat, atau jurnal tersimpan untuk game ini. Tekan <code className="text-[#D8FF3D]">Ctrl+Shift+B</code> di PC untuk mengarsipkan bacaan in-game.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {loreEntries.map((entry) => (
                            <button
                              key={entry.id}
                              type="button"
                              onClick={() => setSelectedLoreEntry(entry)}
                              className="w-full text-left p-3 rounded-xl bg-[#041000]/80 border border-white/10 hover:border-[#D8FF3D]/60 transition"
                            >
                              <div className="text-xs font-bold text-white truncate">{entry.title}</div>
                              <div className="text-[11px] text-[#DCEBD2]/65 line-clamp-2 mt-0.5">
                                {entry.summary || entry.content?.replace(/^#+\s*/gm, '').slice(0, 120)}
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}

              {moreSection === 'notes' && (
                <section className="p-3.5 rounded-2xl bg-[#0D2405] border border-white/12 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#D8FF3D] inline-flex items-center gap-1.5">
                      <NoteIcon className="w-4 h-4" />
                      Catatan: {state.activeGame?.name || 'Umum'}
                    </span>
                    <button
                      type="button"
                      onClick={() => togglePin('notes')}
                      className={`px-2 py-1 rounded-lg text-[10px] font-bold border ${
                        pinned.notes
                          ? 'bg-[#D8FF3D]/15 border-[#D8FF3D]/60 text-[#D8FF3D]'
                          : 'bg-[#041000] border-white/12 text-[#DCEBD2]'
                      }`}
                    >
                      {pinned.notes ? 'Pin HUD ✓' : 'Pin HUD'}
                    </button>
                  </div>

                  <textarea
                    rows={5}
                    value={notes.text || ''}
                    onChange={(e) => persistNotes({ ...notes, text: e.target.value })}
                    placeholder="Kode brankas, build, puzzle, atau progress quest..."
                    className="w-full px-3 py-2.5 rounded-xl bg-[#041000] border border-white/12 text-xs text-white placeholder-[#DCEBD2]/40 focus:outline-none focus:border-[#D8FF3D] resize-none"
                  />

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newCheckText}
                      onChange={(e) => setNewCheckText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && newCheckText.trim()) {
                          e.preventDefault();
                          const nextList = [
                            ...(notes.checklist || []),
                            { id: `chk-${Date.now()}`, text: newCheckText.trim(), done: false },
                          ];
                          setNewCheckText('');
                          persistNotes({ ...notes, checklist: nextList });
                        }
                      }}
                      placeholder="Tambah item checklist..."
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newCheckText.trim()) return;
                        const nextList = [
                          ...(notes.checklist || []),
                          { id: `chk-${Date.now()}`, text: newCheckText.trim(), done: false },
                        ];
                        setNewCheckText('');
                        persistNotes({ ...notes, checklist: nextList });
                      }}
                      className="px-3.5 py-2 rounded-xl bg-[#D8FF3D] text-[#071801] text-xs font-extrabold"
                    >
                      +
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {(notes.checklist || []).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#041000]/80 border border-white/8 text-xs"
                      >
                        <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(item.done)}
                            onChange={() => {
                              const nextList = notes.checklist.map((c) =>
                                c.id === item.id ? { ...c, done: !c.done } : c
                              );
                              persistNotes({ ...notes, checklist: nextList });
                            }}
                            className="accent-[#D8FF3D]"
                          />
                          <span className={item.done ? 'line-through text-[#DCEBD2]/45 truncate' : 'text-white truncate'}>
                            {item.text}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const nextList = notes.checklist.filter((c) => c.id !== item.id);
                            persistNotes({ ...notes, checklist: nextList });
                          }}
                          className="text-[#DCEBD2]/60 hover:text-rose-300 px-1.5"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Capture Preview Modal */}
      {previewCapture && (
        <div className="fixed inset-0 z-50 bg-black/90 flex flex-col p-4">
          <div className="flex items-center justify-between pb-3">
            <span className="text-xs font-bold text-white truncate">{previewCapture.filename}</span>
            <button
              type="button"
              onClick={() => setPreviewCapture(null)}
              className="p-2 rounded-xl bg-white/10 text-white"
              aria-label="Tutup pratinjau"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center">
            {previewCapture.type === 'video' ? (
              <video src={previewCapture.url} controls autoPlay className="max-w-full max-h-full rounded-xl" />
            ) : (
              <img src={previewCapture.url} alt={previewCapture.filename} className="max-w-full max-h-full object-contain rounded-xl" />
            )}
          </div>
        </div>
      )}

      {/* Bottom Tab Bar */}
      <nav className={`shrink-0 bg-[#0D2405] border-t border-white/12 px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid gap-1 ${visibleMobileTabs.length === 5 ? 'grid-cols-5' : 'grid-cols-6'}`}>
        {visibleMobileTabs.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl transition ${
                isActive ? 'bg-[#D8FF3D]/15 text-[#D8FF3D]' : 'text-[#DCEBD2]/65 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="text-[10px] font-semibold truncate">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
