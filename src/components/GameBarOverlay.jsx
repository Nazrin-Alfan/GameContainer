import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiCompanionDrawer } from './AiCompanionDrawer.jsx';
import { InteractiveMapPanel } from './InteractiveMapPanel.jsx';
import { LoreReaderModal } from './LoreReaderModal.jsx';
import {
  CameraIcon,
  CloseIcon,
  CpuIcon,
  FolderIcon,
  GamepadIcon,
  HomeIcon,
  MapIcon,
  MicIcon,
  NoteIcon,
  PauseIcon,
  PlayIcon,
  PowerIcon,
  RefreshIcon,
  SettingsIcon,
  ShieldIcon,
  SkipBackIcon,
  SkipForwardIcon,
  SlidersIcon,
  SparklesIcon,
  TrashIcon,
  VideoIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons.jsx';
import { useGamepad } from '../hooks/useGamepad.js';
import { findNextSpatialTarget } from '../hooks/useSpatialNav.js';
import logoUnrendered from '../assets/unrendered/logo/logo-unrendered.png';

const TOP_TABS = [
  { id: 'actions', label: 'Aksi', Icon: GamepadIcon },
  { id: 'ai', label: 'AI', Icon: SparklesIcon },
  { id: 'map', label: 'Peta', Icon: MapIcon },
  { id: 'system', label: 'Sistem', Icon: SlidersIcon },
];

const SYSTEM_SUBTABS = [
  { id: 'perf', label: 'Performa' },
  { id: 'audio', label: 'Mixer' },
  { id: 'gallery', label: 'Galeri' },
  { id: 'windows', label: 'Windows' },
];

const HUD_DEFAULT_COORDS = {
  performance: { x: 16, y: 16 },
  clock: { x: 16, y: 128 },
  media: { x: 16, y: 196 },
  notes: { x: 16, y: 276 },
  status: { x: 960, y: 16 },
  waypoint: { x: 920, y: 64 },
  minimap: { x: 900, y: 360 },
};

const BREAK_OPTIONS = [
  { value: 0, label: 'Nonaktif' },
  { value: 30, label: 'Tiap 30 mnt' },
  { value: 45, label: 'Tiap 45 mnt' },
  { value: 60, label: 'Tiap 60 mnt' },
  { value: 90, label: 'Tiap 90 mnt' },
];

const REPLAY_DURATIONS = [
  { value: 30, label: '30 dtk' },
  { value: 60, label: '60 dtk' },
  { value: 120, label: '120 dtk' },
];

function resolveInitialRoute(rawTab = 'home') {
  const key = String(rawTab || '').toLowerCase();
  if (key === 'ai') return { tab: 'ai', aiSub: 'chat', sysSub: 'perf' };
  if (key === 'notes') return { tab: 'ai', aiSub: 'notes', sysSub: 'perf' };
  if (key === 'map') return { tab: 'map', aiSub: 'chat', sysSub: 'perf' };
  if (key === 'perf') return { tab: 'system', aiSub: 'chat', sysSub: 'perf' };
  if (key === 'audio') return { tab: 'system', aiSub: 'chat', sysSub: 'audio' };
  if (key === 'capture') return { tab: 'system', aiSub: 'chat', sysSub: 'gallery' };
  if (key === 'system') return { tab: 'system', aiSub: 'chat', sysSub: 'windows' };
  return { tab: 'actions', aiSub: 'chat', sysSub: 'perf' };
}

function formatDurationClock(totalSec = 0) {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function formatBytesShort(bytes = 0) {
  const b = Number(bytes) || 0;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(b / 1024))} KB`;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca blob media.'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedRecorderMime() {
  if (!window.MediaRecorder || typeof window.MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return candidates.find((m) => window.MediaRecorder.isTypeSupported(m)) || '';
}

function Sparkline({ values = [], color = 'var(--theme-accent, #D8FF3D)', max = 100 }) {
  const clean = values.slice(-24);
  if (clean.length < 2) {
    return <div className="h-6 flex items-center text-[10px] text-[#DCEBD2]/55">Mengumpulkan...</div>;
  }
  const w = 150;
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

function nudgeRangeInput(el, delta) {
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const cur = Number(el.value || 0);
  const next = Math.max(min, Math.min(max, cur + delta));
  if (next === cur) return;
  const descriptor = window.HTMLInputElement?.prototype
    ? Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')
    : null;
  if (descriptor?.set) {
    descriptor.set.call(el, String(next));
  } else {
    el.value = String(next);
  }
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

function CycleButton({ label, valueLabel, onCycle, disabled = false, className = '' }) {
  const btnRef = useRef(null);
  const cycleRef = useRef(onCycle);
  cycleRef.current = onCycle;

  useEffect(() => {
    const el = btnRef.current;
    if (!el) return undefined;
    const onCycleEvt = (e) => {
      if (disabled) return;
      const dir = Number(e?.detail?.dir) || 1;
      cycleRef.current?.(dir);
    };
    el.addEventListener('gb-cycle', onCycleEvt);
    return () => el.removeEventListener('gb-cycle', onCycleEvt);
  }, [disabled]);

  return (
    <button
      ref={btnRef}
      type="button"
      data-cycle-control="true"
      disabled={disabled}
      onClick={() => !disabled && onCycle?.(1)}
      className={`gb-focus w-full h-11 px-3 rounded-[10px] bg-[#041000]/75 hover:border-[#D8FF3D]/60 border border-white/12 flex items-center justify-between gap-2 text-xs transition disabled:opacity-45 ${className}`}
    >
      {label ? <span className="text-[#DCEBD2]/75 font-semibold shrink-0">{label}</span> : null}
      <span className={`inline-flex items-center gap-1.5 min-w-0 font-bold text-white ${label ? 'ml-auto' : 'mx-auto'}`}>
        <span className="text-[#D8FF3D] text-[10px]">◀</span>
        <span className="truncate">{valueLabel}</span>
        <span className="text-[#D8FF3D] text-[10px]">▶</span>
      </span>
    </button>
  );
}

export function GameBarOverlay() {
  const [state, setState] = useState({
    open: true,
    activeGame: null,
    runningGames: [],
    games: [],
    initialTab: 'home',
    capture: null,
    settings: {},
  });
  const [activeTab, setActiveTab] = useState('actions'); // 'actions' | 'ai' | 'map' | 'system'
  const [expanded, setExpanded] = useState(false);
  const [aiSub, setAiSub] = useState('chat'); // 'chat' | 'notes'
  const aiEnabled = Boolean(state.settings?.aiEnabled);
  useEffect(() => {
    if (!aiEnabled) {
      setAiSub('notes');
    }
  }, [aiEnabled]);
  const [sysSub, setSysSub] = useState('perf'); // 'perf' | 'audio' | 'gallery' | 'windows'
  const [hudAccordionOpen, setHudAccordionOpen] = useState(false);
  const [quickLaunchOpen, setQuickLaunchOpen] = useState(false);
  const [confirmCloseArmed, setConfirmCloseArmed] = useState(false);

  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );
  const [toast, setToast] = useState(null);

  // Audio state
  const [audioState, setAudioState] = useState({
    output: { defaultId: '', volume: 100, muted: false, devices: [] },
    input: { defaultId: '', volume: 100, muted: false, devices: [] },
    sessions: [],
  });

  // Media state
  const [mediaState, setMediaState] = useState({ hasSession: false, supported: false });

  // Performance & Processes
  const [perf, setPerf] = useState(null);
  const [perfHistory, setPerfHistory] = useState({ cpu: [], gpu: [], ram: [], fps: [] });
  const [processes, setProcesses] = useState([]);
  const [procLoading, setProcLoading] = useState(false);

  // Quick system settings
  const [sysSettings, setSysSettings] = useState({
    brightness: { supported: false, level: -1 },
    powerPlans: [],
    dndEnabled: false,
    gameModeEnabled: true,
    display: null,
  });

  // Captures & Recording / Instant Replay
  const [captures, setCaptures] = useState([]);
  const [previewItem, setPreviewItem] = useState(null);
  const [renamingFile, setRenamingFile] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [recSystemAudio, setRecSystemAudio] = useState(true);
  const [recMicAudio, setRecMicAudio] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [replayArmed, setReplayArmed] = useState(false);
  const [replayBusy, setReplayBusy] = useState(false);

  // Notes & AI State
  const [notes, setNotes] = useState({ text: '', checklist: [] });
  const [newCheckText, setNewCheckText] = useState('');
  const [sessionSec, setSessionSec] = useState(0);
  const [aiCapture, setAiCapture] = useState(null);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiDocumentMode, setAiDocumentMode] = useState('');
  const [loreEntries, setLoreEntries] = useState([]);
  const [readerLoreEntry, setReaderLoreEntry] = useState(null);
  const [liveGameState, setLiveGameState] = useState(null);
  const [stateAnalysisMsg, setStateAnalysisMsg] = useState('');

  const bladeRef = useRef(null);
  const contentRef = useRef(null);
  const tabBtnRefs = useRef({});
  const recorderRef = useRef(null);
  const replaySlotsRef = useRef([]);
  const replayCycleTimerRef = useRef(null);
  const replayStreamRef = useRef(null);
  const lastBreakNotifiedRef = useRef(0);
  const confirmCloseTimerRef = useRef(null);

  const showBarToast = useCallback((title, message, ok = true) => {
    setToast({ title, message, ok, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => () => {
    if (confirmCloseTimerRef.current) clearTimeout(confirmCloseTimerRef.current);
  }, []);

  // Initial state & subscriptions
  useEffect(() => {
    let alive = true;
    const applyRoute = (initialTab, isAiEnabled = false) => {
      const route = resolveInitialRoute(initialTab);
      setActiveTab(route.tab);
      setAiSub(isAiEnabled ? route.aiSub : 'notes');
      setSysSub(route.sysSub);
    };

    window.api.gameBarGetState().then((st) => {
      if (!alive || !st) return;
      setState(st);
      if (st.initialTab) applyRoute(st.initialTab, Boolean(st.settings?.aiEnabled));
      const autoExpand = Boolean(
        st.capture?.base64 || st.initialPrompt || st.initialTab === 'map' || st.initialTab === 'ai'
      );
      setExpanded(autoExpand);
      if (st.capture?.base64) setAiCapture(st.capture);
      if (st.initialPrompt) setAiPrompt(st.initialPrompt);
      if (st.documentMode) setAiDocumentMode(st.documentMode);
    });

    const unsubState = window.api.onGameBarStateChanged((st) => {
      if (!st) return;
      setState(st);
      if (st.open && st.initialTab) applyRoute(st.initialTab, Boolean(st.settings?.aiEnabled));
      if (st.open) {
        const autoExpand = Boolean(
          st.capture?.base64 || st.initialPrompt || st.initialTab === 'map' || st.initialTab === 'ai'
        );
        setExpanded(autoExpand);
      }
      if (st.capture?.base64) setAiCapture(st.capture);
      if (st.initialPrompt) setAiPrompt(st.initialPrompt);
      if (st.documentMode) setAiDocumentMode(st.documentMode);
    });

    const unsubToast = window.api.onGameBarToast((t) => {
      if (t) showBarToast(t.title || 'Game Bar', t.message || '', t.ok !== false);
    });

    const unsubLib = window.api.onLibraryUpdated((payload) => {
      if (Array.isArray(payload?.games)) {
        setState((prev) => ({ ...prev, games: payload.games }));
      }
    });

    return () => {
      alive = false;
      unsubState?.();
      unsubToast?.();
      unsubLib?.();
    };
  }, [showBarToast]);

  useEffect(() => {
    if (!state.open) return undefined;
    setClockText(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    const clockTimer = setInterval(() => {
      setClockText(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    }, 10000);
    return () => clearInterval(clockTimer);
  }, [state.open]);

  // Dynamic responsive width + 2-stage compact/expanded height
  useEffect(() => {
    if (!state.open) return;
    const width = !expanded
      ? 464
      : previewItem || activeTab === 'map'
        ? 764
        : activeTab === 'ai'
          ? 540
          : 464;
    const height = !expanded
      ? 118
      : previewItem || activeTab === 'map'
        ? 760
        : activeTab === 'ai'
          ? 740
          : 660;
    if (window.api.gameBarSetBounds) {
      window.api.gameBarSetBounds({ width, height });
    } else {
      window.api.gameBarSetWidth?.(width);
    }
  }, [state.open, expanded, activeTab, previewItem]);

  const focusFirstContentControl = useCallback(() => {
    requestAnimationFrame(() => {
      const root = contentRef.current;
      if (!root) return;
      const first =
        root.querySelector('[data-gb-primary="true"]:not(:disabled)') ||
        Array.from(
          root.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')
        ).find((el) => el.offsetParent !== null);
      first?.focus({ preventScroll: true });
      first?.scrollIntoView?.({ block: 'nearest' });
    });
  }, []);

  // Direct Controller Focus: in compact mode focus active tab; once expanded focus primary control
  useEffect(() => {
    if (!state.open) return;
    setConfirmCloseArmed(false);
    if (!expanded) {
      requestAnimationFrame(() => {
        tabBtnRefs.current[activeTab]?.focus({ preventScroll: true });
      });
    } else {
      focusFirstContentControl();
    }
  }, [state.open, expanded, activeTab, aiSub, sysSub, focusFirstContentControl]);

  // Session stopwatch & break reminder
  useEffect(() => {
    const startedAt = state.activeGame?.startedAt || null;
    if (startedAt) {
      setSessionSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }
    const timer = setInterval(() => {
      if (startedAt) {
        const secs = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
        setSessionSec(secs);
        const breakMin = Number(state.settings?.breakReminderMinutes) || 0;
        if (breakMin > 0) {
          const bucket = Math.floor(secs / (breakMin * 60));
          if (bucket > 0 && bucket !== lastBreakNotifiedRef.current) {
            lastBreakNotifiedRef.current = bucket;
            showBarToast(
              'Pengingat Istirahat',
              `Sudah ${bucket * breakMin} menit bermain. Istirahatkan mata sejenak.`,
              true
            );
          }
        }
      } else {
        setSessionSec((s) => (state.open ? s + 1 : s));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [state.activeGame?.startedAt, state.open, state.settings?.breakReminderMinutes, showBarToast]);

  // Sync recording/replay/mic status to main + pinned HUD
  useEffect(() => {
    window.api.gameBarSetRecordingStatus({
      recording: isRecording,
      recSeconds,
      replayArmed,
      replayDurationSec: Number(state.settings?.replayDurationSec) || 30,
      micMuted: Boolean(audioState.input?.muted),
    });
  }, [isRecording, recSeconds, replayArmed, state.settings?.replayDurationSec, audioState.input?.muted]);

  useEffect(() => {
    if (!isRecording) return undefined;
    const t = setInterval(() => setRecSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [isRecording]);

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

  // Poll performance & media while overlay is open
  useEffect(() => {
    if (!state.open) return undefined;
    let alive = true;
    const samplePerf = async () => {
      const sample = await window.api.gameBarGetPerformance();
      if (!alive || !sample) return;
      setPerf(sample);
      setPerfHistory((prev) => ({
        cpu: [...prev.cpu.slice(-23), sample.cpuPercent || 0],
        gpu: [...prev.gpu.slice(-23), sample.gpuPercent ?? 0],
        ram: [...prev.ram.slice(-23), sample.ramPercent || 0],
        fps: [...prev.fps.slice(-23), sample.fps ?? 0],
      }));
    };

    samplePerf();
    refreshAudio();
    refreshMedia();

    const perfTimer = setInterval(samplePerf, 1800);
    const mediaTimer = setInterval(refreshMedia, 3500);
    return () => {
      alive = false;
      clearInterval(perfTimer);
      clearInterval(mediaTimer);
    };
  }, [state.open, refreshAudio, refreshMedia]);

  // Live game state reader progress & readout
  useEffect(() => {
    const unsub = window.api.onStateAnalysisProgress((ev) => {
      if (!ev || ev.gameId !== state.activeGame?.id) return;
      if (ev.stage === 'done') {
        setStateAnalysisMsg('');
        if (ev.ok && ev.state) setLiveGameState(ev.state);
      } else if (ev.stage === 'error') {
        setStateAnalysisMsg('');
      } else {
        setStateAnalysisMsg(ev.message || 'AI sedang menganalisa state game...');
      }
    });
    return unsub;
  }, [state.activeGame?.id]);

  useEffect(() => {
    const g = state.activeGame;
    const allowed = g?.safetyVerdict ? g.safetyVerdict.allowed : true;
    if (!state.open || !g?.id || !g?.liveStateReaderEnabled || !allowed) {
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
  }, [state.open, state.activeGame?.id, state.activeGame?.liveStateReaderEnabled, state.activeGame?.safetyVerdict]);

  // Sub-tab data fetches
  useEffect(() => {
    if (!state.open || activeTab !== 'system') return;
    if (sysSub === 'audio') refreshAudio();
    else if (sysSub === 'gallery') refreshCaptures();
    else if (sysSub === 'perf') refreshProcesses();
    else if (sysSub === 'windows') refreshSystem();
  }, [state.open, activeTab, sysSub, refreshAudio, refreshCaptures, refreshProcesses, refreshSystem]);

  // Load notes & lore archive for active game
  const notesKey = state.activeGame?.id || 'global';
  useEffect(() => {
    let alive = true;
    window.api.notesLoad(notesKey).then((n) => {
      if (alive && n) setNotes(n);
    });
    window.api.loreList?.(notesKey).then((list) => {
      if (alive && Array.isArray(list)) setLoreEntries(list);
    });
    const unsubNotes = window.api.onNotesUpdated?.((payload) => {
      if (!alive || !payload?.notes) return;
      if (payload.gameId === notesKey) setNotes(payload.notes);
    });
    const unsubLore = window.api.onLoreArchiveUpdated?.((payload) => {
      if (!alive || !Array.isArray(payload?.entries)) return;
      if (payload.gameId === notesKey) setLoreEntries(payload.entries);
    });
    return () => {
      alive = false;
      unsubNotes?.();
      unsubLore?.();
    };
  }, [notesKey]);

  const persistNotes = useCallback(
    async (nextNotes) => {
      setNotes(nextNotes);
      const saved = await window.api.notesSave({ gameId: notesKey, notes: nextNotes });
      if (saved) setNotes(saved);
    },
    [notesKey]
  );

  // Media stream acquisition helper for Recording & Instant Replay
  const createCaptureStream = useCallback(async ({ withSystemAudio, withMicAudio }) => {
    const src = await window.api.captureGetScreenSource();
    if (!src?.ok || !src.sourceId) {
      throw new Error(src?.error || 'Sumber layar tidak tersedia.');
    }

    const desktopConstraints = {
      audio: withSystemAudio
        ? {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: src.sourceId,
            },
          }
        : false,
      video: {
        mandatory: {
          chromeMediaSource: 'desktop',
          chromeMediaSourceId: src.sourceId,
          maxWidth: Math.min(1920, src.width || 1920),
          maxHeight: Math.min(1080, src.height || 1080),
          maxFrameRate: 30,
        },
      },
    };

    let desktopStream;
    try {
      desktopStream = await navigator.mediaDevices.getUserMedia(desktopConstraints);
    } catch {
      desktopStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: desktopConstraints.video,
      });
    }

    const extraStreams = [];
    let micStream = null;
    if (withMicAudio) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
        extraStreams.push(micStream);
      } catch {
        // Ignore mic denial gracefully
      }
    }

    const videoTracks = desktopStream.getVideoTracks();
    const sysAudioTracks = desktopStream.getAudioTracks();
    const micAudioTracks = micStream ? micStream.getAudioTracks() : [];

    let finalStream = desktopStream;
    let audioCtx = null;

    if (sysAudioTracks.length > 0 && micAudioTracks.length > 0) {
      audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      audioCtx.createMediaStreamSource(new window.MediaStream(sysAudioTracks)).connect(dest);
      audioCtx.createMediaStreamSource(new window.MediaStream(micAudioTracks)).connect(dest);
      finalStream = new window.MediaStream([...videoTracks, ...dest.stream.getAudioTracks()]);
    } else if (micAudioTracks.length > 0 && sysAudioTracks.length === 0) {
      finalStream = new window.MediaStream([...videoTracks, ...micAudioTracks]);
    }

    const cleanup = () => {
      try {
        desktopStream.getTracks().forEach((t) => t.stop());
      } catch {}
      for (const es of extraStreams) {
        try {
          es.getTracks().forEach((t) => t.stop());
        } catch {}
      }
      if (audioCtx) {
        try {
          audioCtx.close();
        } catch {}
      }
    };

    return { stream: finalStream, cleanup };
  }, []);

  // --- Screen Recorder ---
  const handleStartRecording = async () => {
    if (isRecording) return;
    try {
      const { stream, cleanup } = await createCaptureStream({
        withSystemAudio: recSystemAudio,
        withMicAudio: recMicAudio,
      });
      const started = await window.api.captureStartRecordingFile({
        gameName: state.activeGame?.name || 'Gameplay',
        kind: 'Recording',
      });
      if (!started?.ok) {
        cleanup();
        showBarToast('Gagal Rekam', started?.error || 'Tidak dapat membuat file rekaman.', false);
        return;
      }

      const mimeType = pickSupportedRecorderMime();
      const rec = mimeType
        ? new window.MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6000000 })
        : new window.MediaRecorder(stream);

      const pendingWrites = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          const p = blobToBase64(ev.data).then((dataBase64) =>
            window.api.captureAppendRecordingChunk({ recordingId: started.recordingId, dataBase64 })
          );
          pendingWrites.push(p);
        }
      };

      rec.onstop = async () => {
        cleanup();
        await Promise.allSettled(pendingWrites);
        const finished = await window.api.captureFinishRecordingFile({ recordingId: started.recordingId });
        setIsRecording(false);
        setRecSeconds(0);
        recorderRef.current = null;
        if (finished?.ok) {
          showBarToast('Rekaman Tersimpan', finished.item?.filename || 'Video tersimpan', true);
          refreshCaptures();
        } else {
          showBarToast('Gagal Rekam', finished?.error || 'Gagal menyimpan rekaman.', false);
        }
      };

      recorderRef.current = rec;
      setRecSeconds(0);
      setIsRecording(true);
      rec.start(1500);
      showBarToast('Perekaman Dimulai', 'Merekam layar ke folder Captures...', true);
    } catch (err) {
      showBarToast('Gagal Rekam', err?.message || 'Gagal memulai perekam layar.', false);
    }
  };

  const handleStopRecording = () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  // --- Instant Replay ---
  const stopReplayEngine = useCallback(() => {
    if (replayCycleTimerRef.current) {
      clearInterval(replayCycleTimerRef.current);
      replayCycleTimerRef.current = null;
    }
    for (const slot of replaySlotsRef.current) {
      try {
        if (slot.rec && slot.rec.state !== 'inactive') {
          slot.discard = true;
          slot.rec.stop();
        }
      } catch {}
    }
    replaySlotsRef.current = [];
    if (replayStreamRef.current) {
      try {
        replayStreamRef.current.cleanup();
      } catch {}
      replayStreamRef.current = null;
    }
    setReplayArmed(false);
  }, []);

  const spawnReplaySlot = useCallback((stream, mimeType) => {
    const slot = {
      startedAt: Date.now(),
      chunks: [],
      mimeType: mimeType || 'video/webm',
      discard: false,
      rec: null,
    };
    const rec = mimeType
      ? new window.MediaRecorder(stream, { mimeType, videoBitsPerSecond: 5000000 })
      : new window.MediaRecorder(stream);
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0 && !slot.discard) {
        slot.chunks.push(ev.data);
      }
    };
    slot.rec = rec;
    rec.start(1000);
    return slot;
  }, []);

  const handleToggleReplay = async () => {
    if (replayArmed) {
      stopReplayEngine();
      showBarToast('Instant Replay Mati', 'Buffer rekaman melingkar dihentikan.', true);
      return;
    }
    try {
      const durationSec = Number(state.settings?.replayDurationSec) || 30;
      const { stream, cleanup } = await createCaptureStream({
        withSystemAudio: recSystemAudio,
        withMicAudio: recMicAudio,
      });
      const mimeType = pickSupportedRecorderMime();
      replayStreamRef.current = { stream, cleanup, mimeType };

      const firstSlot = spawnReplaySlot(stream, mimeType);
      replaySlotsRef.current = [firstSlot];
      setReplayArmed(true);

      const halfMs = Math.max(5000, Math.round((durationSec * 1000) / 2));
      replayCycleTimerRef.current = setInterval(() => {
        const ctx = replayStreamRef.current;
        if (!ctx?.stream) return;
        const slots = replaySlotsRef.current;
        const fresh = spawnReplaySlot(ctx.stream, ctx.mimeType);
        slots.push(fresh);
        while (slots.length > 2) {
          const oldest = slots.shift();
          if (oldest?.rec && oldest.rec.state !== 'inactive') {
            oldest.discard = true;
            try {
              oldest.rec.stop();
            } catch {}
          }
        }
      }, halfMs);

      showBarToast('Instant Replay Aktif', `Menjaga ${durationSec} detik gameplay terakhir.`, true);
    } catch (err) {
      stopReplayEngine();
      showBarToast('Instant Replay Gagal', err?.message || 'Tidak dapat mengaktifkan replay.', false);
    }
  };

  const handleSaveReplay = async () => {
    if (!replayArmed || replayBusy) return;
    const slots = replaySlotsRef.current;
    if (slots.length === 0) return;

    const target = slots[0];
    setReplayBusy(true);
    try {
      await new Promise((resolve) => {
        if (!target.rec || target.rec.state === 'inactive') {
          resolve();
          return;
        }
        const origStop = target.rec.onstop;
        target.rec.onstop = () => {
          origStop?.();
          resolve();
        };
        target.rec.stop();
      });

      const idx = slots.indexOf(target);
      if (idx >= 0) slots.splice(idx, 1);

      const ctx = replayStreamRef.current;
      if (ctx?.stream && slots.length === 0) {
        slots.push(spawnReplaySlot(ctx.stream, ctx.mimeType));
      }

      const blob = new Blob(target.chunks, { type: target.mimeType || 'video/webm' });
      if (blob.size < 1024) {
        showBarToast('Replay Terlalu Pendek', 'Tunggu beberapa detik lalu coba simpan lagi.', false);
        return;
      }
      const dataBase64 = await blobToBase64(blob);
      const saved = await window.api.captureSaveReplayBuffer({
        gameName: state.activeGame?.name || 'Gameplay',
        dataBase64,
      });
      if (saved?.ok) {
        showBarToast('Instant Replay Tersimpan', saved.item?.filename || 'Replay tersimpan', true);
        refreshCaptures();
      } else {
        showBarToast('Gagal Simpan Replay', saved?.error || 'Gagal menyimpan replay.', false);
      }
    } finally {
      setReplayBusy(false);
    }
  };

  useEffect(() => () => stopReplayEngine(), [stopReplayEngine]);

  const handleInstantScreenshot = useCallback(async () => {
    const targetName = state.activeGame?.name || 'Desktop';
    const res = await window.api.captureTakeScreenshot({ gameName: targetName });
    if (res?.ok !== false) {
      showBarToast('Screenshot Disimpan', targetName, true);
      refreshCaptures();
    } else {
      showBarToast('Screenshot Gagal', res?.error || 'Gagal mengambil gambar.', false);
    }
  }, [state.activeGame?.name, showBarToast, refreshCaptures]);

  const handleToggleMic = useCallback(async () => {
    const nextMuted = !audioState.input?.muted;
    const res = await window.api.gameBarSetMicAudio({ muted: nextMuted });
    if (res?.ok) {
      setAudioState(res);
      showBarToast(nextMuted ? 'Mikrofon Dibisukan' : 'Mikrofon Aktif', '', true);
    }
  }, [audioState.input?.muted, showBarToast]);

  const handleForceCloseStep = useCallback(async () => {
    if (!state.activeGame) return;
    if (!confirmCloseArmed) {
      setConfirmCloseArmed(true);
      if (confirmCloseTimerRef.current) clearTimeout(confirmCloseTimerRef.current);
      confirmCloseTimerRef.current = setTimeout(() => setConfirmCloseArmed(false), 3500);
      return;
    }
    setConfirmCloseArmed(false);
    if (confirmCloseTimerRef.current) clearTimeout(confirmCloseTimerRef.current);
    const res = await window.api.gameBarForceCloseGame(state.activeGame.id);
    showBarToast(
      res?.ok ? 'Game Ditutup' : 'Gagal Menutup',
      res?.message || res?.error || '',
      Boolean(res?.ok)
    );
  }, [state.activeGame, confirmCloseArmed, showBarToast]);

  // Direct Controller-First Navigation (No 2-Level Rail Trap)
  const { inputMode, glyphFamily } = useGamepad(
    (action) => {
      if (!state.open) return;
      const activeEl = document.activeElement;
      const tag = activeEl?.tagName;
      const inputType = tag === 'INPUT' ? String(activeEl.type || '').toLowerCase() : '';
      const isTextTyping =
        tag === 'TEXTAREA' ||
        (tag === 'INPUT' && inputType !== 'range' && inputType !== 'checkbox');

      if (action === 'back') {
        if (previewItem) {
          setPreviewItem(null);
          return;
        }
        if (readerLoreEntry) {
          setReaderLoreEntry(null);
          return;
        }
        if (isTextTyping) {
          activeEl.blur();
          return;
        }
        if (expanded) {
          setExpanded(false);
          return;
        }
        window.api.gameBarClose();
        return;
      }

      if (isTextTyping) return;

      if (action === 'prevTab' || action === 'nextTab') {
        const curIdx = TOP_TABS.findIndex((t) => t.id === activeTab);
        const delta = action === 'nextTab' ? 1 : -1;
        const nextIdx = (curIdx + delta + TOP_TABS.length) % TOP_TABS.length;
        setActiveTab(TOP_TABS[nextIdx].id);
        return;
      }

      if (action === 'quickPlay') {
        handleInstantScreenshot();
        return;
      }

      if (action === 'secondary') {
        handleToggleMic();
        return;
      }

      if (action === 'toggleBigPicture') {
        window.api.gameBarOpenMainLauncher({ enterBigPicture: true });
        return;
      }

      if (!expanded) {
        if (action === 'left' || action === 'right') {
          const curIdx = TOP_TABS.findIndex((t) => t.id === activeTab);
          const delta = action === 'right' ? 1 : -1;
          const nextIdx = (curIdx + delta + TOP_TABS.length) % TOP_TABS.length;
          setActiveTab(TOP_TABS[nextIdx].id);
          return;
        }
        if (action === 'down' || action === 'confirm') {
          setExpanded(true);
        }
        return;
      }

      if (tag === 'INPUT' && inputType === 'range' && (action === 'left' || action === 'right')) {
        nudgeRangeInput(activeEl, action === 'right' ? 5 : -5);
        return;
      }

      if (
        activeEl?.dataset?.cycleControl === 'true' &&
        (action === 'left' || action === 'right')
      ) {
        activeEl.dispatchEvent(
          new window.CustomEvent('gb-cycle', { detail: { dir: action === 'right' ? 1 : -1 } })
        );
        return;
      }

      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const root = contentRef.current;
        if (!root) return;
        const selector = 'button:not(:disabled), input:not(:disabled), textarea:not(:disabled)';
        const spatialTarget = findNextSpatialTarget(
          root,
          root.contains(activeEl) ? activeEl : null,
          action,
          selector
        );
        if (spatialTarget) {
          spatialTarget.focus();
          spatialTarget.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
          return;
        }
        const focusables = Array.from(root.querySelectorAll(selector)).filter((el) => el.offsetParent !== null);
        if (focusables.length === 0) return;
        const idx = focusables.indexOf(activeEl);
        const step = action === 'up' || action === 'left' ? -1 : 1;
        const nextIdx = idx < 0 ? 0 : (idx + step + focusables.length) % focusables.length;
        const targetEl = focusables[nextIdx];
        targetEl?.focus();
        targetEl?.scrollIntoView?.({ block: 'nearest' });
        return;
      }

      if (action === 'confirm') {
        const root = contentRef.current;
        if (!activeEl || !root?.contains(activeEl)) {
          focusFirstContentControl();
          return;
        }
        if (tag === 'BUTTON' || (tag === 'INPUT' && inputType === 'checkbox')) {
          activeEl.click();
        }
      }
    },
    { suspended: !state.open, hapticsEnabled: state.settings?.gamepadHaptics !== false }
  );

  const isPlayStation = glyphFamily === 'playstation';
  const glyph = isPlayStation
    ? { lb: 'L1', rb: 'R1', a: '✕', b: '○', x: '□', y: '△' }
    : { lb: 'LB', rb: 'RB', a: 'A', b: 'B', x: 'X', y: 'Y' };

  const pinned = state.settings?.gameBarPinnedWidgets || {};
  const pinnedCount = Object.values(pinned).filter(Boolean).length;
  const togglePin = async (key) => {
    const nextPins = { ...pinned, [key]: !pinned[key] };
    const updated = await window.api.gameBarUpdateHudConfig({ gameBarPinnedWidgets: nextPins });
    if (updated) setState((prev) => ({ ...prev, settings: updated }));
  };

  const quickLaunchGames = useMemo(() => {
    const runningSet = new Set((state.runningGames || []).map((g) => g.id));
    return (state.games || [])
      .filter((g) => !runningSet.has(g.id))
      .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)))
      .slice(0, 4);
  }, [state.games, state.runningGames]);

  const battPct = perf?.power?.hasBattery ? perf.power.batteryPercent : -1;
  const hudLayout = state.settings?.gameBarHudLayout || {};
  const anyHudUnlocked = Object.values(hudLayout).some((entry) => entry && entry.locked === false);
  const breakLabel =
    BREAK_OPTIONS.find((b) => b.value === Number(state.settings?.breakReminderMinutes || 0))?.label ||
    'Nonaktif';
  const replayDurLabel = `${Number(state.settings?.replayDurationSec || 30)} dtk`;

  const cycleOutputDevice = async (dir) => {
    const list = audioState.output?.devices || [];
    if (list.length <= 1) return;
    const cur = list.findIndex((d) => d.id === audioState.output?.defaultId);
    const next = list[(cur + dir + list.length) % list.length];
    if (next) {
      const res = await window.api.gameBarSetDefaultAudioDevice(next.id);
      if (res?.ok) refreshAudio();
    }
  };

  const cycleInputDevice = async (dir) => {
    const list = audioState.input?.devices || [];
    if (list.length <= 1) return;
    const cur = list.findIndex((d) => d.id === audioState.input?.defaultId);
    const next = list[(cur + dir + list.length) % list.length];
    if (next) {
      const res = await window.api.gameBarSetDefaultAudioDevice(next.id);
      if (res?.ok) refreshAudio();
    }
  };

  const outputDeviceName =
    (audioState.output?.devices || []).find((d) => d.id === audioState.output?.defaultId)?.name ||
    (audioState.output?.devices?.[0]?.name || 'Default Audio');
  const inputDeviceName =
    (audioState.input?.devices || []).find((d) => d.id === audioState.input?.defaultId)?.name ||
    (audioState.input?.devices?.[0]?.name || 'Default Mikrofon');

  const safetyVerdict = state.activeGame?.safetyVerdict;
  const liveStateBlocked = safetyVerdict ? !safetyVerdict.allowed : false;
  const liveStateEnabled = Boolean(state.activeGame && !liveStateBlocked && state.activeGame.liveStateReaderEnabled);

  const toggleLiveStateReader = async () => {
    if (!state.activeGame || liveStateBlocked) return;
    const nextEnabled = !state.activeGame.liveStateReaderEnabled;
    const res = await window.api.setLiveStateReader({
      gameId: state.activeGame.id,
      enabled: nextEnabled,
    });
    if (!res?.ok) {
      showBarToast('Terkunci', res?.error || 'Tidak diizinkan untuk game ini.', false);
    } else if (nextEnabled && res?.needsAiAnalysis) {
      showBarToast('Menganalisa State', 'AI memindai save game ini...', true);
      window.api
        .analyzeGameState(state.activeGame.id)
        .then((aRes) => {
          if (aRes?.ok && aRes.state) {
            setLiveGameState(aRes.state);
            showBarToast('Baca State Siap', aRes.state.summaryLine, true);
          } else if (aRes?.error) {
            showBarToast('Info Baca State', aRes.error, false);
          }
        })
        .catch(() => {});
    } else {
      const warn = res?.verdict?.warnings?.[0];
      showBarToast(
        nextEnabled ? 'Baca State Aktif' : 'Baca State Nonaktif',
        warn || (nextEnabled ? res?.initialState?.summaryLine || 'Aktif untuk game offline.' : 'Dimatikan.'),
        true
      );
    }
  };

  return (
    <div
      data-input-mode={inputMode}
      data-theme={state.settings?.themePreset || 'unrendered'}
      className="w-screen h-screen bg-transparent flex items-stretch p-0 select-none overflow-hidden text-[#DCEBD2]"
    >
      <aside
        ref={bladeRef}
        style={{
          backgroundImage:
            'radial-gradient(ellipse 80% 40% at 90% 5%, rgba(var(--theme-accent-rgb, 216, 255, 61), 0.06), transparent 65%), radial-gradient(var(--theme-dot-rgba, rgba(216, 255, 61, 0.045)) 1.15px, transparent 1.15px)',
          backgroundSize: '100% 100%, 16px 16px',
        }}
        className="relative w-full h-full rounded-xl bg-[rgba(var(--theme-bg-rgb),0.93)] backdrop-blur-2xl border-[1.5px] border-[var(--theme-accent)]/60 shadow-[-12px_0_48px_rgba(0,0,0,0.78),inset_0_1px_0_rgba(255,255,255,0.12)] flex flex-col overflow-hidden gamebar-blade"
      >
        <span className="unr-corner unr-corner--tl rounded-tl-[10px]" />
        <span className="unr-corner unr-corner--tr rounded-tr-[10px]" />
        <span className="unr-corner unr-corner--bl rounded-bl-[10px]" />
        <span className="unr-corner unr-corner--br rounded-br-[10px]" />

        {/* Clean Single-Row Header */}
        <header className="px-3.5 pt-3 pb-2.5 flex items-center justify-between gap-2 shrink-0 bg-[#041000]/45">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={logoUnrendered}
              alt="UNRENDERED"
              className="w-7 h-7 rounded-[7px] border border-[#D8FF3D] [image-rendering:pixelated] shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    state.activeGame ? 'bg-[#D8FF3D] shadow-[0_0_8px_#D8FF3D]' : 'bg-white/25'
                  }`}
                />
                <span className="text-[13px] font-bold text-white truncate">
                  {state.activeGame ? state.activeGame.name : 'Siap Siaga'}
                </span>
              </div>
              <div className="flex items-center gap-2 mt-0.5 text-[11px] text-[#DCEBD2]/70">
                <span className="unr-terminal text-[15px] leading-none text-[#D8FF3D] tabular-nums">
                  {state.activeGame ? formatDurationClock(sessionSec) : 'GAME BAR'}
                </span>
                {isRecording && (
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[#FF3B3B]/20 border border-[#FF3B3B] unr-kicker text-[6px] text-white animate-pulse tabular-nums">
                    REC {formatDurationClock(recSeconds)}
                  </span>
                )}
                {replayArmed && !isRecording && (
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[#2FA8FF]/18 border border-[#2FA8FF] unr-kicker text-[6px] text-white">
                    REPLAY {state.settings?.replayDurationSec || 30}S
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleMic}
              title={audioState.input?.muted ? `Unmute Mikrofon (${glyph.y})` : `Mute Mikrofon (${glyph.y})`}
              aria-label={audioState.input?.muted ? 'Unmute Mikrofon' : 'Mute Mikrofon'}
              className={`h-8 px-2 rounded-[8px] border inline-flex items-center gap-1 text-[11px] font-bold transition gb-focus ${
                audioState.input?.muted
                  ? 'bg-[#FF3B3B]/20 border-[#FF3B3B] text-[#FF9B9B]'
                  : 'bg-[#0D2405]/75 hover:border-[#D8FF3D]/55 border-white/10 text-[#DCEBD2]'
              }`}
            >
              <MicIcon className="w-3.5 h-3.5" />
              <span className="text-[10px] font-extrabold opacity-80 leading-none">{glyph.y}</span>
            </button>

            {battPct >= 0 && (
              <span className="px-2 py-1 rounded-[8px] bg-[#041000]/75 border border-white/10 unr-terminal text-[15px] leading-none text-[#DCEBD2] tabular-nums">
                {perf?.power?.charging ? '⚡' : ''}
                {battPct}%
              </span>
            )}

            <span className="px-2 py-1 rounded-[8px] bg-[#041000]/75 border border-white/10 unr-terminal text-[16px] leading-none text-white tabular-nums">
              {clockText}
            </span>

            <button
              type="button"
              onClick={() => window.api.gameBarClose()}
              title={`Tutup Game Bar (${glyph.b} / Esc)`}
              aria-label="Tutup Game Bar"
              className="w-8 h-8 rounded-[8px] bg-[#0D2405]/75 hover:bg-[#FF3B3B] border border-white/10 text-[#DCEBD2] hover:text-white flex items-center justify-center transition gb-focus"
            >
              <CloseIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        {/* Top 4-Pillar Controller Tab Dock (LB / RB) */}
        <nav
          aria-label="Tab Game Bar"
          className={`px-3.5 pb-2.5 pt-1 flex items-center gap-2 shrink-0 bg-[#041000]/45 ${
            expanded ? 'border-b border-white/10' : ''
          }`}
        >
          <span className="px-2 py-1 rounded-[6px] bg-[#12340A] border border-[#D8FF3D]/45 text-[10px] font-extrabold tracking-wider text-[#D8FF3D] shrink-0">
            {glyph.lb}
          </span>

          <div className="flex-1 grid grid-cols-4 gap-1 p-1 rounded-[10px] bg-[#041000]/80 border border-white/10">
            {TOP_TABS.map(({ id, label, Icon }) => {
              const displayLabel = id === 'ai' && !aiEnabled ? 'Catatan' : label;
              const DisplayIcon = id === 'ai' && !aiEnabled ? NoteIcon : Icon;
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  ref={(el) => {
                    tabBtnRefs.current[id] = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (isActive) {
                      setExpanded((prev) => !prev);
                    } else {
                      setActiveTab(id);
                      setExpanded(true);
                    }
                  }}
                  className={`h-8 rounded-[8px] inline-flex items-center justify-center gap-1.5 text-xs font-bold transition gb-focus ${
                    isActive
                      ? 'bg-[#D8FF3D] text-[#071801] shadow-[0_3px_12px_rgba(216,255,61,0.28)]'
                      : 'text-[#DCEBD2]/75 hover:text-white hover:bg-white/6'
                  }`}
                >
                  <DisplayIcon className="w-3.5 h-3.5" />
                  <span>{displayLabel}</span>
                </button>
              );
            })}
          </div>

          <span className="px-2 py-1 rounded-[6px] bg-[#12340A] border border-[#D8FF3D]/45 text-[10px] font-extrabold tracking-wider text-[#D8FF3D] shrink-0">
            {glyph.rb}
          </span>
        </nav>

        {/* Main Direct-Focus Content Surface (Hidden until user confirms in Compact Mode) */}
        {expanded && (
        <main ref={contentRef} className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {activeTab === 'actions' && (
            <div key="tab-actions" className="gb-tab-enter flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
              {/* Hero Reflex Actions */}
              {state.activeGame ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    data-gb-primary="true"
                    onClick={() => window.api.gameBarClose()}
                    className="gb-focus w-full h-12 px-4 rounded-[10px] bg-[#D8FF3D] hover:bg-[#E4FF75] text-sm font-extrabold text-[#071801] shadow-[0_8px_22px_rgba(216,255,61,0.28),3px_3px_0_#020800] flex items-center justify-center gap-2 transition"
                  >
                    <PlayIcon className="w-4 h-4" />
                    <span>Lanjut Main</span>
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleInstantScreenshot}
                      className="gb-focus h-11 px-3 rounded-[10px] bg-[#0D2405]/75 hover:border-[#D8FF3D]/60 border border-white/12 flex items-center justify-center gap-2 text-xs font-bold text-white transition"
                    >
                      <CameraIcon className="w-4 h-4 text-[#D8FF3D]" />
                      <span>Foto ({glyph.x})</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleForceCloseStep}
                      className={`gb-focus h-11 px-3 rounded-[10px] border flex items-center justify-center gap-2 text-xs font-bold transition ${
                        confirmCloseArmed
                          ? 'bg-[#FF3B3B] border-white text-white shadow-[0_4px_16px_rgba(255,59,59,0.45)]'
                          : 'bg-[#FF3B3B]/14 hover:bg-[#FF3B3B]/28 border-[#FF3B3B]/50 text-[#FFA8A8]'
                      }`}
                    >
                      <PowerIcon className="w-4 h-4" />
                      <span>{confirmCloseArmed ? 'Tekan Lagi: Tutup?' : 'Tutup Game'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-gb-primary="true"
                    onClick={handleInstantScreenshot}
                    className="gb-focus h-12 px-3 rounded-[10px] bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] flex items-center justify-center gap-2 shadow transition"
                  >
                    <CameraIcon className="w-4 h-4" />
                    <span>Screenshot ({glyph.x})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.api.gameBarOpenMainLauncher({ enterBigPicture: false })}
                    className="gb-focus h-12 px-3 rounded-[10px] bg-[#0D2405]/75 hover:border-[#D8FF3D]/60 border border-white/12 text-xs font-bold text-white flex items-center justify-center gap-2 transition"
                  >
                    <HomeIcon className="w-4 h-4 text-[#D8FF3D]" />
                    <span>Buka Launcher</span>
                  </button>
                </div>
              )}

              {/* Master Volume Row */}
              <section className="gb-slider-row rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2 transition">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-[#DCEBD2]/80">Volume Utama</span>
                  <span className="unr-terminal text-[18px] leading-none text-[#D8FF3D] tabular-nums">
                    ◀ {audioState.output?.volume ?? 100}% ▶
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.api.gameBarSetMasterAudio({ muted: !audioState.output?.muted });
                      if (res?.ok) setAudioState(res);
                    }}
                    aria-label={audioState.output?.muted ? 'Unmute Output' : 'Mute Output'}
                    className="gb-focus w-10 h-10 rounded-[9px] bg-[#041000]/75 hover:border-[#D8FF3D]/55 border border-white/12 flex items-center justify-center shrink-0 transition"
                  >
                    {audioState.output?.muted ? (
                      <VolumeOffIcon className="w-4 h-4 text-[#FF5E5E]" />
                    ) : (
                      <VolumeOnIcon className="w-4 h-4 text-[#D8FF3D]" />
                    )}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    aria-label="Volume Utama"
                    value={audioState.output?.volume ?? 100}
                    onChange={async (e) => {
                      const vol = Number(e.target.value);
                      setAudioState((p) => ({ ...p, output: { ...p.output, volume: vol } }));
                      await window.api.gameBarSetMasterAudio({ volume: vol });
                    }}
                    className="flex-1 gamebar-slider"
                  />
                </div>
              </section>

              {/* Capture & Replay Quick Row */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={isRecording ? handleStopRecording : handleStartRecording}
                  className={`gb-focus h-11 px-3 rounded-[10px] border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                    isRecording
                      ? 'bg-[#FF3B3B] hover:bg-[#DC2626] border-white/40 text-white'
                      : 'bg-[#0D2405]/70 hover:border-[#D8FF3D]/55 border-white/12 text-white'
                  }`}
                >
                  <VideoIcon className="w-3.5 h-3.5" />
                  <span>{isRecording ? `Stop (${formatDurationClock(recSeconds)})` : 'Rekam Layar'}</span>
                </button>

                <button
                  type="button"
                  onClick={replayArmed ? handleSaveReplay : handleToggleReplay}
                  disabled={replayBusy}
                  className={`gb-focus h-11 px-3 rounded-[10px] border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                    replayArmed
                      ? 'bg-[#D8FF3D]/16 hover:bg-[#D8FF3D]/26 border-[#D8FF3D]/60 text-[#D8FF3D]'
                      : 'bg-[#0D2405]/70 hover:border-[#D8FF3D]/55 border-white/12 text-[#DCEBD2]'
                  }`}
                >
                  <span>
                    {replayArmed ? (replayBusy ? 'Menyimpan...' : 'Simpan Replay') : `Replay ${replayDurLabel}`}
                  </span>
                </button>
              </div>

              {/* AI Quick Actions */}
              {aiEnabled && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => window.api.gameBarQuickTranslate()}
                  className="gb-focus h-11 px-3 rounded-[10px] bg-[#884CFA]/20 hover:bg-[#884CFA]/32 border border-[#884CFA]/55 flex items-center justify-center gap-1.5 text-xs font-bold text-[#EFE6FF] transition"
                >
                  <SparklesIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                  <span>Terjemah Layar</span>
                </button>

                <button
                  type="button"
                  onClick={() => window.api.gameBarQuickBookTranslate()}
                  className="gb-focus h-11 px-3 rounded-[10px] bg-[#0D2405]/70 hover:border-[#D8FF3D]/55 border border-[#D8FF3D]/35 flex items-center justify-center gap-1.5 text-xs font-bold text-[#F1FFE0] transition"
                >
                  <NoteIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                  <span>Baca Buku</span>
                </button>
              </div>
              )}

              {/* Contextual Media Controls (only visible when player active) */}
              {mediaState.hasSession && mediaState.title && (
                <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {mediaState.thumbnail ? (
                        <img
                          src={mediaState.thumbnail}
                          alt="Album art"
                          className="w-8 h-8 rounded-[7px] object-cover border border-white/15 shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-[7px] bg-[#041000]/75 border border-white/10 flex items-center justify-center text-[#D8FF3D] shrink-0 text-xs">
                          ♫
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate">{mediaState.title}</div>
                        {mediaState.artist && (
                          <div className="text-[11px] text-[#DCEBD2]/65 truncate">{mediaState.artist}</div>
                        )}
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
                      aria-label="Lagu Sebelumnya"
                      className="gb-focus h-10 rounded-[8px] bg-[#041000]/70 hover:border-[#D8FF3D]/55 border border-white/10 flex items-center justify-center"
                    >
                      <SkipBackIcon className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.gameBarControlMedia('play_pause');
                        if (res) setMediaState(res);
                      }}
                      className="gb-focus h-10 rounded-[8px] bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] flex items-center justify-center gap-1"
                    >
                      {mediaState.isPlaying ? <PauseIcon className="w-4 h-4" /> : <PlayIcon className="w-4 h-4" />}
                      <span>{mediaState.isPlaying ? 'Pause' : 'Play'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.gameBarControlMedia('next');
                        if (res) setMediaState(res);
                      }}
                      aria-label="Lagu Berikutnya"
                      className="gb-focus h-10 rounded-[8px] bg-[#041000]/70 hover:border-[#D8FF3D]/55 border border-white/10 flex items-center justify-center"
                    >
                      <SkipForwardIcon className="w-4 h-4" />
                    </button>
                  </div>
                </section>
              )}

              {/* Accordion 1: HUD Widget Overlay */}
              <div className="rounded-[10px] bg-[#0D2405]/65 border border-white/10 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setHudAccordionOpen((o) => !o)}
                  aria-expanded={hudAccordionOpen}
                  className="gb-focus w-full h-11 px-3 flex items-center justify-between text-xs font-bold text-white hover:bg-white/5 transition"
                >
                  <span>Widget HUD Overlay</span>
                  <span className="inline-flex items-center gap-2 text-[11px] text-[#D8FF3D]">
                    {pinnedCount > 0 ? `${pinnedCount} aktif` : 'Atur'}
                    <span>{hudAccordionOpen ? '▾' : '▸'}</span>
                  </span>
                </button>

                {hudAccordionOpen && (
                  <div className="p-3 pt-1 space-y-2.5 border-t border-white/8">
                    <div className="grid grid-cols-2 gap-1.5">
                      {[
                        { key: 'performance', label: 'Performa FPS' },
                        { key: 'clock', label: 'Jam & Sesi' },
                        { key: 'media', label: 'Musik Mini' },
                        { key: 'notes', label: 'Catatan Game' },
                        { key: 'minimap', label: 'Mini-Map' },
                      ].map((w) => {
                        const active = Boolean(pinned[w.key]);
                        return (
                          <button
                            key={w.key}
                            type="button"
                            onClick={() => togglePin(w.key)}
                            className={`gb-focus h-10 px-2.5 rounded-[8px] border text-xs font-semibold flex items-center justify-between transition ${
                              active
                                ? 'bg-[#D8FF3D]/16 border-[#D8FF3D]/60 text-[#D8FF3D]'
                                : 'bg-[#041000]/65 border-white/10 text-[#DCEBD2] hover:border-[#D8FF3D]/40'
                            }`}
                          >
                            <span className="truncate">{w.label}</span>
                            <span>{active ? '✓' : '+'}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="gb-slider-row p-2.5 rounded-[8px] bg-[#041000]/65 border border-white/10 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#DCEBD2]/75 font-semibold">Transparansi HUD</span>
                        <span className="unr-terminal text-[16px] leading-none text-[#D8FF3D]">
                          ◀ {state.settings?.gameBarHudOpacity ?? 85}% ▶
                        </span>
                      </div>
                      <input
                        type="range"
                        min="30"
                        max="100"
                        aria-label="Transparansi HUD"
                        value={state.settings?.gameBarHudOpacity ?? 85}
                        onChange={async (e) => {
                          const val = Number(e.target.value);
                          const updated = await window.api.gameBarUpdateHudConfig({ gameBarHudOpacity: val });
                          if (updated) setState((p) => ({ ...p, settings: updated }));
                        }}
                        className="w-full gamebar-slider gb-focus"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          const nextLock = anyHudUnlocked;
                          const nextLayout = {};
                          for (const [id, coords] of Object.entries(HUD_DEFAULT_COORDS)) {
                            const cur = hudLayout[id];
                            nextLayout[id] = {
                              x: cur?.x ?? coords.x,
                              y: cur?.y ?? coords.y,
                              locked: nextLock,
                            };
                          }
                          const updated = await window.api.gameBarUpdateHudConfig({
                            gameBarHudLayout: nextLayout,
                          });
                          if (updated) setState((p) => ({ ...p, settings: updated }));
                        }}
                        className={`gb-focus h-10 px-2.5 rounded-[8px] border text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                          anyHudUnlocked
                            ? 'bg-[#D8FF3D] border-[#D8FF3D] text-[#071801]'
                            : 'bg-[#041000]/65 border-[#D8FF3D]/45 text-[#D8FF3D] hover:bg-[#D8FF3D]/14'
                        }`}
                      >
                        <span>{anyHudUnlocked ? 'Kunci Semua HUD' : 'Atur Posisi (Drag)'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          const updated = await window.api.gameBarUpdateHudConfig({
                            gameBarHudLayout: {},
                          });
                          if (updated) setState((p) => ({ ...p, settings: updated }));
                          showBarToast('Posisi HUD Direset', 'Semua widget kembali ke posisi awal.', true);
                        }}
                        className="gb-focus h-10 px-2.5 rounded-[8px] bg-[#041000]/65 hover:border-[#D8FF3D]/45 border border-white/10 text-xs font-semibold text-[#DCEBD2]"
                      >
                        Reset Posisi
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={async () => {
                        const nextVal = !(state.settings?.gameBarHudClickThrough !== false);
                        const updated = await window.api.gameBarUpdateHudConfig({
                          gameBarHudClickThrough: nextVal,
                        });
                        if (updated) setState((p) => ({ ...p, settings: updated }));
                      }}
                      className="gb-focus w-full h-10 px-3 rounded-[8px] bg-[#041000]/65 border border-white/10 flex items-center justify-between text-xs font-semibold text-white"
                    >
                      <span>HUD Tembus Klik</span>
                      <span className="unr-kicker text-[7px] text-[#D8FF3D]">
                        {state.settings?.gameBarHudClickThrough !== false ? 'ON' : 'OFF'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Accordion 2: Quick Launch Switcher */}
              <div className="rounded-[10px] bg-[#0D2405]/65 border border-white/10 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setQuickLaunchOpen((o) => !o)}
                  aria-expanded={quickLaunchOpen}
                  className="gb-focus w-full h-11 px-3 flex items-center justify-between text-xs font-bold text-white hover:bg-white/5 transition"
                >
                  <span>Ganti Game Cepat</span>
                  <span className="inline-flex items-center gap-2 text-[11px] text-[#D8FF3D]">
                    {quickLaunchGames.length} game
                    <span>{quickLaunchOpen ? '▾' : '▸'}</span>
                  </span>
                </button>

                {quickLaunchOpen && (
                  <div className="p-3 pt-1 space-y-2 border-t border-white/8">
                    {quickLaunchGames.length === 0 ? (
                      <div className="text-xs text-[#DCEBD2]/60 py-1">Belum ada game lain di library.</div>
                    ) : (
                      quickLaunchGames.map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          onClick={async () => {
                            window.api.gameBarClose();
                            await window.api.launchGame(g.id);
                          }}
                          className="gb-focus w-full h-11 px-3 rounded-[8px] bg-[#041000]/65 hover:border-[#D8FF3D]/60 border border-white/10 flex items-center justify-between gap-2 text-left transition"
                        >
                          <span className="text-xs font-semibold text-white truncate">{g.name}</span>
                          <span className="px-2.5 py-1 rounded-md bg-[#D8FF3D] text-[10px] font-extrabold text-[#071801] shrink-0">
                            Main
                          </span>
                        </button>
                      ))
                    )}

                    <button
                      type="button"
                      onClick={() => window.api.gameBarOpenMainLauncher({ enterBigPicture: true })}
                      className="gb-focus w-full h-10 px-3 rounded-[8px] bg-[#D8FF3D]/14 hover:bg-[#D8FF3D]/24 border border-[#D8FF3D]/45 text-xs font-bold text-[#D8FF3D] flex items-center justify-center gap-2"
                    >
                      <GamepadIcon className="w-4 h-4" />
                      <span>Buka Mode Konsol Penuh</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'ai' && (
            <div key="tab-ai" className="gb-tab-enter flex-1 min-h-0 flex flex-col">
              {/* Sub-Pill Bar + Baca State Game Toggle */}
              <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 bg-[#041000]/35">
                <div className="flex items-center gap-1 p-1 rounded-[9px] bg-[#041000]/75 border border-white/10">
                  {aiEnabled && (
                  <button
                    type="button"
                    data-gb-primary={aiSub === 'chat' ? 'true' : undefined}
                    onClick={() => setAiSub('chat')}
                    className={`gb-focus h-8 px-3 rounded-[7px] text-xs font-bold transition ${
                      aiSub === 'chat'
                        ? 'bg-[#D8FF3D] text-[#071801]'
                        : 'text-[#DCEBD2]/75 hover:text-white'
                    }`}
                  >
                    Chat AI
                  </button>
                  )}
                  <button
                    type="button"
                    data-gb-primary={aiSub === 'notes' ? 'true' : undefined}
                    onClick={() => setAiSub('notes')}
                    className={`gb-focus h-8 px-3 rounded-[7px] text-xs font-bold transition ${
                      aiSub === 'notes'
                        ? 'bg-[#D8FF3D] text-[#071801]'
                        : 'text-[#DCEBD2]/75 hover:text-white'
                    }`}
                  >
                    Catatan &amp; Lore
                  </button>
                </div>

                {state.activeGame && (
                  liveStateBlocked ? (
                    <span
                      title={safetyVerdict?.reasons?.join(' • ') || 'Dikunci untuk game online / anti-cheat'}
                      className="inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] bg-black/35 border border-white/10 text-[11px] font-semibold text-[#DCEBD2]/45"
                    >
                      <ShieldIcon className="w-3.5 h-3.5" />
                      <span>Terkunci</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={toggleLiveStateReader}
                      className={`gb-focus inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[8px] border text-[11px] font-bold transition ${
                        liveStateEnabled
                          ? 'bg-[#D8FF3D]/16 border-[#D8FF3D]/60 text-[#D8FF3D]'
                          : 'bg-[#0D2405]/75 border-white/12 text-[#DCEBD2]'
                      }`}
                    >
                      <ShieldIcon className="w-3.5 h-3.5" />
                      <span>State: {liveStateEnabled ? 'ON' : 'OFF'}</span>
                    </button>
                  )
                )}
              </div>

              {liveStateEnabled && (
                <div className="px-3.5 py-2 border-b border-white/10 bg-[#0D2405]/60 flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    {stateAnalysisMsg ? (
                      <div className="text-[11px] font-semibold text-[#D8FF3D] truncate">{stateAnalysisMsg}</div>
                    ) : liveGameState?.ok ? (
                      <div className="unr-terminal text-[16px] leading-tight text-[#D8FF3D] truncate">
                        {liveGameState.summaryLine}
                      </div>
                    ) : (
                      <div className="text-[11px] text-[#DCEBD2]/75">Pembaca state offline siap.</div>
                    )}
                  </div>
                  {aiEnabled && !stateAnalysisMsg && (
                    <button
                      type="button"
                      onClick={async () => {
                        setStateAnalysisMsg('Menjalankan analisa Deep REA...');
                        try {
                          const aRes = await window.api.analyzeGameState(state.activeGame.id, { mode: 'deep_rea' });
                          if (aRes?.ok && aRes.state) {
                            setLiveGameState(aRes.state);
                            showBarToast('Deep REA Selesai', aRes.state.summaryLine, true);
                          } else if (aRes?.error) {
                            showBarToast('Info Deep REA', aRes.error, false);
                          }
                        } finally {
                          setStateAnalysisMsg('');
                        }
                      }}
                      className="gb-focus shrink-0 px-2.5 h-7 rounded-[7px] bg-[#884CFA]/25 hover:bg-[#884CFA]/40 border border-[#884CFA]/55 text-[11px] font-bold text-[#EFE6FF]"
                    >
                      Deep REA
                    </button>
                  )}
                </div>
              )}

              {aiEnabled && aiSub === 'chat' ? (
                <div className="flex-1 min-h-0 flex">
                  <AiCompanionDrawer
                    open={state.open}
                    embedded
                    activeGame={state.activeGame}
                    games={state.games}
                    settings={state.settings}
                    initialCapture={aiCapture}
                    initialPrompt={aiPrompt}
                    initialDocumentMode={aiDocumentMode}
                    onConsumeInitial={() => {
                      setAiCapture(null);
                      setAiPrompt('');
                      setAiDocumentMode('');
                    }}
                    onClose={() => window.api.gameBarClose()}
                    onOpenSettingsAi={() => window.api.overlayOpenSettings()}
                    onGamesUpdated={(updated) => setState((p) => ({ ...p, games: updated }))}
                    onSettingsUpdated={(updated) => setState((p) => ({ ...p, settings: updated }))}
                    onLaunchGame={(id) => {
                      window.api.gameBarClose();
                      window.api.launchGame(id);
                    }}
                    onToast={(msg, type) => showBarToast('AI Companion', msg, type !== 'error')}
                  />
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                  {/* Session & Break Timer */}
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Timer &amp; Pengingat Istirahat</span>
                      <button
                        type="button"
                        onClick={() => togglePin('clock')}
                        className={`gb-focus px-2.5 h-7 rounded-[7px] text-[11px] font-bold border ${
                          pinned.clock
                            ? 'bg-[#D8FF3D]/18 border-[#D8FF3D]/60 text-[#D8FF3D]'
                            : 'bg-[#041000]/65 border-white/12 text-[#DCEBD2]'
                        }`}
                      >
                        {pinned.clock ? 'Di-Pin ✓' : 'Pin Jam'}
                      </button>
                    </div>
                    <div className="flex items-center justify-between px-3 py-2 rounded-[8px] bg-[#041000]/70 border border-white/10">
                      <span className="text-xs text-[#DCEBD2]/75">Durasi Sesi</span>
                      <span className="unr-terminal text-[22px] leading-none text-[#D8FF3D] tabular-nums">
                        {formatDurationClock(sessionSec)}
                      </span>
                    </div>
                    <CycleButton
                      label="Pengingat"
                      valueLabel={breakLabel}
                      onCycle={async (dir) => {
                        const cur = BREAK_OPTIONS.findIndex(
                          (b) => b.value === Number(state.settings?.breakReminderMinutes || 0)
                        );
                        const next = BREAK_OPTIONS[(cur + dir + BREAK_OPTIONS.length) % BREAK_OPTIONS.length];
                        const updated = await window.api.gameBarUpdateHudConfig({
                          breakReminderMinutes: next.value,
                        });
                        if (updated) setState((p) => ({ ...p, settings: updated }));
                      }}
                    />
                  </section>

                  {/* Notes & Checklist */}
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white truncate">
                        Catatan: {state.activeGame?.name || 'Umum'}
                      </span>
                      <button
                        type="button"
                        onClick={() => togglePin('notes')}
                        className={`gb-focus px-2.5 h-7 rounded-[7px] text-[11px] font-bold border shrink-0 ${
                          pinned.notes
                            ? 'bg-[#D8FF3D]/18 border-[#D8FF3D]/60 text-[#D8FF3D]'
                            : 'bg-[#041000]/65 border-white/12 text-[#DCEBD2]'
                        }`}
                      >
                        {pinned.notes ? 'Di-Pin ✓' : 'Pin Catatan'}
                      </button>
                    </div>

                    <textarea
                      rows={3}
                      value={notes.text || ''}
                      onChange={(e) => persistNotes({ ...notes, text: e.target.value })}
                      placeholder="Kode brankas, build, puzzle, atau progress quest..."
                      className="gb-focus w-full px-3 py-2 rounded-[8px] bg-[#041000]/75 border border-white/12 text-xs text-white placeholder-[#DCEBD2]/45 resize-none"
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
                        placeholder="Tambah checklist..."
                        className="gb-focus flex-1 min-w-0 h-10 px-3 rounded-[8px] bg-[#041000]/75 border border-white/12 text-xs text-white placeholder-[#DCEBD2]/45"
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
                        className="gb-focus w-11 h-10 rounded-[8px] bg-[#D8FF3D] hover:bg-[#E4FF75] text-sm font-extrabold text-[#071801]"
                      >
                        +
                      </button>
                    </div>

                    {(notes.checklist || []).length > 0 && (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto gamebar-scroll">
                        {notes.checklist.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-2 px-2.5 h-10 rounded-[8px] bg-[#041000]/65 border border-white/10 text-xs"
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
                                className="gb-focus w-4 h-4 accent-[#D8FF3D]"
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
                              aria-label="Hapus item"
                              className="gb-focus w-8 h-8 rounded-md text-[#DCEBD2]/65 hover:text-[#FF8E8E] flex items-center justify-center"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Lore Archive */}
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#D7C2FF]">
                        Arsip Bacaan / Lore ({loreEntries.length})
                      </span>
                      <span className="font-mono text-[10px] text-[#D8FF3D]">Ctrl+Shift+B</span>
                    </div>
                    {loreEntries.length === 0 ? (
                      <div className="text-xs text-[#DCEBD2]/65">
                        Belum ada buku/surat tersimpan. Gunakan tombol Baca Buku di tab Aksi untuk menerjemahkan otomatis.
                      </div>
                    ) : (
                      <div className="space-y-1.5 max-h-40 overflow-y-auto gamebar-scroll">
                        {loreEntries.map((entry) => (
                          <button
                            key={entry.id}
                            type="button"
                            onClick={() => setReaderLoreEntry(entry)}
                            className="gb-focus w-full text-left px-3 py-2 rounded-[8px] bg-[#041000]/65 hover:border-[#884CFA]/60 border border-white/10 transition"
                          >
                            <div className="text-xs font-bold text-white truncate">{entry.title}</div>
                            <div className="text-[11px] text-[#DCEBD2]/65 truncate mt-0.5">
                              {entry.summary || entry.content.replace(/^#+\s*/gm, '').slice(0, 80)}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}
            </div>
          )}

          {activeTab === 'map' && state.open && (
            <div key="tab-map" className="gb-tab-enter flex-1 min-h-0 flex">
              <InteractiveMapPanel
                compact
                gameId={state.activeGame?.id || 'global'}
                gameName={state.activeGame?.name || 'Umum'}
                pinnedMiniMap={Boolean(pinned.minimap)}
                onTogglePinMiniMap={() => togglePin('minimap')}
                onAskAiFindMap={aiEnabled ? (name, intent, targetUrl) => {
                  setAiPrompt(
                    intent === 'import_web' && targetUrl
                      ? `Inspeksi peta web "${targetUrl}" untuk game "${name}" menggunakan tool inspect_web_map (dan endpoint JSON/GeoJSON open-source yang ditemukan). Lalu susun blok gc-action import_native_map_recipe agar launcher mengimpornya menjadi Peta Native offline. Jika situs terproteksi Cloudflare/komersial, sarankan tetap memakai mode Peta Web (set_game_map).`
                      : intent === 'native'
                        ? `Carikan peta web open-source untuk game "${name}" lalu inspeksi endpoint JSON/tile-nya dengan inspect_web_map dan susun gc-action import_native_map_recipe; atau jika tidak ada peta web open-source, scan folder instalasi/save game "${name}" menggunakan scan_game_files / read_file untuk merakit gc-action save_native_map_pack.`
                        : `Carikan URL peta interaktif web terbaik yang gratis untuk game "${name}" menggunakan search_game_wiki bila perlu, lalu sertakan blok gc-action set_game_map agar saya bisa langsung simpan.`
                  );
                  setAiSub('chat');
                  setActiveTab('ai');
                } : undefined}
              />
            </div>
          )}

          {activeTab === 'system' && (
            <div key="tab-system" className="gb-tab-enter flex-1 min-h-0 flex flex-col">
              {/* 4 Sub-Section Pills */}
              <div className="px-3.5 py-2.5 border-b border-white/10 shrink-0 bg-[#041000]/35">
                <div className="grid grid-cols-4 gap-1 p-1 rounded-[9px] bg-[#041000]/75 border border-white/10">
                  {SYSTEM_SUBTABS.map((st) => {
                    const active = sysSub === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setSysSub(st.id)}
                        className={`gb-focus h-8 rounded-[7px] text-xs font-bold transition ${
                          active
                            ? 'bg-[#D8FF3D] text-[#071801]'
                            : 'text-[#DCEBD2]/75 hover:text-white'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {sysSub === 'perf' && (
                <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#DCEBD2]/80">Telemetri Real-Time</span>
                    <button
                      type="button"
                      data-gb-primary="true"
                      onClick={() => togglePin('performance')}
                      className={`gb-focus h-9 px-3 rounded-[8px] text-xs font-bold border transition ${
                        pinned.performance
                          ? 'bg-[#D8FF3D]/18 border-[#D8FF3D]/60 text-[#D8FF3D]'
                          : 'bg-[#0D2405]/70 hover:border-[#D8FF3D]/55 border-white/12 text-white'
                      }`}
                    >
                      {pinned.performance ? 'HUD Di-Pin ✓' : 'Pin HUD FPS'}
                    </button>
                  </div>

                  {/* 2x2 KPI Bento */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="p-3 rounded-[10px] bg-[#0D2405]/70 border border-white/10 border-l-[3px] border-l-[#D8FF3D]">
                      <div className="unr-kicker text-[6.5px] text-[#DCEBD2]/65">CPU</div>
                      <div className="unr-terminal text-[22px] leading-tight text-[#D8FF3D] tabular-nums">
                        {perf?.cpuPercent ?? '--'}%
                      </div>
                      <Sparkline values={perfHistory.cpu} color="#D8FF3D" />
                    </div>
                    <div className="p-3 rounded-[10px] bg-[#0D2405]/70 border border-white/10 border-l-[3px] border-l-[#2FA8FF]">
                      <div className="unr-kicker text-[6.5px] text-[#DCEBD2]/65">GPU &amp; SUHU</div>
                      <div className="unr-terminal text-[22px] leading-tight text-[#2FA8FF] tabular-nums truncate">
                        {perf?.gpuPercent != null ? `${perf.gpuPercent}%` : 'N/A'}
                        {perf?.gpuTempC != null ? ` · ${perf.gpuTempC}°C` : ''}
                      </div>
                      <Sparkline values={perfHistory.gpu} color="#2FA8FF" />
                    </div>
                    <div className="p-3 rounded-[10px] bg-[#0D2405]/70 border border-white/10 border-l-[3px] border-l-[#884CFA]">
                      <div className="unr-kicker text-[6.5px] text-[#DCEBD2]/65">RAM &amp; VRAM</div>
                      <div className="unr-terminal text-[20px] leading-tight text-[#D7C2FF] tabular-nums">
                        {perf ? `${perf.ramUsedGb}/${perf.ramTotalGb} GB` : '--'}
                      </div>
                      <div className="unr-terminal text-[14px] text-[#DCEBD2]/65">
                        VRAM: {perf?.vramUsedGb != null ? `${perf.vramUsedGb}/${perf.vramTotalGb}G` : 'N/A'}
                      </div>
                      <Sparkline values={perfHistory.ram} color="#884CFA" />
                    </div>
                    <div className="p-3 rounded-[10px] bg-[#0D2405]/70 border border-white/10 border-l-[3px] border-l-[#FFB020]">
                      <div className="unr-kicker text-[6.5px] text-[#DCEBD2]/65">FPS (DWM)</div>
                      <div className="unr-terminal text-[22px] leading-tight text-[#FFB020] tabular-nums">
                        {perf?.fps != null ? `${perf.fps} FPS` : perf?.refreshHz ? `${perf.refreshHz}Hz` : '--'}
                      </div>
                      <div className="unr-terminal text-[14px] text-[#DCEBD2]/65">
                        {perf?.frameTimeMs != null ? `${perf.frameTimeMs} ms` : 'Anti-cheat safe'}
                      </div>
                      <Sparkline values={perfHistory.fps} color="#FFB020" max={Math.max(120, perf?.refreshHz || 144)} />
                    </div>
                  </div>

                  {/* Background Processes */}
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Proses Pemakan RAM</span>
                      <button
                        type="button"
                        disabled={procLoading}
                        onClick={refreshProcesses}
                        className="gb-focus h-8 px-2.5 rounded-[7px] bg-[#041000]/70 border border-white/10 text-xs font-semibold text-[#D8FF3D]"
                      >
                        {procLoading ? 'Memuat...' : 'Segarkan'}
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto gamebar-scroll pr-1">
                      {processes.map((proc) => (
                        <div
                          key={proc.pid}
                          className="flex items-center justify-between gap-2 px-3 h-11 rounded-[8px] bg-[#041000]/65 border border-white/10 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-white truncate">{proc.name}.exe</div>
                            <div className="text-[11px] font-mono text-[#DCEBD2]/65">
                              {proc.ramMb} MB · CPU {proc.cpuSec}s
                            </div>
                          </div>
                          {proc.protected ? (
                            <span className="px-2.5 py-1 rounded-md bg-white/6 text-[10px] text-[#DCEBD2]/55 shrink-0">
                              Sistem
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                const res = await window.api.gameBarKillProcess({ pid: proc.pid, name: proc.name });
                                showBarToast(
                                  res?.ok ? 'Proses Ditutup' : 'Gagal',
                                  res?.message || res?.error || '',
                                  Boolean(res?.ok)
                                );
                                if (res?.ok) refreshProcesses();
                              }}
                              className="gb-focus h-8 px-3 rounded-[7px] bg-[#FF3B3B]/18 hover:bg-[#FF3B3B]/35 border border-[#FF3B3B]/45 text-xs font-bold text-[#FFA8A8] shrink-0"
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

              {sysSub === 'audio' && (
                <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                  {/* Master Output */}
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">Output Audio Utama</span>
                      <button
                        type="button"
                        onClick={refreshAudio}
                        aria-label="Segarkan Audio"
                        className="gb-focus w-8 h-8 rounded-[7px] bg-[#041000]/70 border border-white/10 flex items-center justify-center text-[#DCEBD2] hover:text-[#D8FF3D]"
                      >
                        <RefreshIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <CycleButton
                      valueLabel={outputDeviceName}
                      disabled={(audioState.output?.devices || []).length <= 1}
                      onCycle={cycleOutputDevice}
                    />

                    <div className="gb-slider-row p-2 rounded-[8px] bg-[#041000]/65 border border-white/10 flex items-center gap-2.5">
                      <button
                        type="button"
                        data-gb-primary="true"
                        onClick={async () => {
                          const res = await window.api.gameBarSetMasterAudio({ muted: !audioState.output?.muted });
                          if (res?.ok) setAudioState(res);
                        }}
                        className="gb-focus h-9 px-3 rounded-[7px] bg-[#0D2405] border border-white/12 text-xs font-bold text-white shrink-0"
                      >
                        {audioState.output?.muted ? 'Unmute' : 'Mute'}
                      </button>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        aria-label="Volume Output"
                        value={audioState.output?.volume ?? 100}
                        onChange={async (e) => {
                          const vol = Number(e.target.value);
                          setAudioState((p) => ({ ...p, output: { ...p.output, volume: vol } }));
                          await window.api.gameBarSetMasterAudio({ volume: vol });
                        }}
                        className="flex-1 gamebar-slider gb-focus"
                      />
                      <span className="unr-terminal text-[17px] text-[#D8FF3D] w-11 text-right tabular-nums">
                        {audioState.output?.volume ?? 100}%
                      </span>
                    </div>
                  </section>

                  {/* Input / Mic */}
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2.5">
                    <span className="text-xs font-bold text-white block">Input Mikrofon</span>

                    <CycleButton
                      valueLabel={inputDeviceName}
                      disabled={(audioState.input?.devices || []).length <= 1}
                      onCycle={cycleInputDevice}
                    />

                    <div className="gb-slider-row p-2 rounded-[8px] bg-[#041000]/65 border border-white/10 flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleToggleMic}
                        className={`gb-focus h-9 px-3 rounded-[7px] border text-xs font-bold shrink-0 ${
                          audioState.input?.muted
                            ? 'bg-[#FF3B3B]/22 border-[#FF3B3B] text-[#FFA8A8]'
                            : 'bg-[#0D2405] border-white/12 text-white'
                        }`}
                      >
                        {audioState.input?.muted ? 'Unmute' : 'Mute Mic'}
                      </button>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        aria-label="Volume Mikrofon"
                        value={audioState.input?.volume ?? 100}
                        onChange={async (e) => {
                          const vol = Number(e.target.value);
                          setAudioState((p) => ({ ...p, input: { ...p.input, volume: vol } }));
                          await window.api.gameBarSetMicAudio({ volume: vol });
                        }}
                        className="flex-1 gamebar-slider gb-focus"
                      />
                      <span className="unr-terminal text-[17px] text-[#D8FF3D] w-11 text-right tabular-nums">
                        {audioState.input?.volume ?? 100}%
                      </span>
                    </div>
                  </section>

                  {/* Per-App WASAPI Mixer */}
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2">
                    <span className="text-xs font-bold text-white block">Mixer Aplikasi (WASAPI)</span>
                    {(audioState.sessions || []).length === 0 ? (
                      <div className="text-xs text-[#DCEBD2]/60 py-4 text-center">
                        Belum ada aplikasi yang memutar suara.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {audioState.sessions.map((sess) => (
                          <div key={sess.pid} className="gb-slider-row p-2.5 rounded-[8px] bg-[#041000]/65 border border-white/10 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-white truncate">
                                  {sess.displayName || sess.processName}
                                </div>
                                <div className="text-[10px] font-mono text-[#DCEBD2]/60">
                                  {sess.processName}.exe · PID {sess.pid}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  const nextMute = !sess.muted;
                                  setAudioState((p) => ({
                                    ...p,
                                    sessions: p.sessions.map((s) =>
                                      s.pid === sess.pid ? { ...s, muted: nextMute } : s
                                    ),
                                  }));
                                  await window.api.gameBarSetAppAudio({ pid: sess.pid, muted: nextMute });
                                }}
                                className={`gb-focus h-8 px-2.5 rounded-[7px] text-xs font-bold border ${
                                  sess.muted
                                    ? 'bg-[#FF3B3B]/22 text-[#FFA8A8] border-[#FF3B3B]/50'
                                    : 'bg-[#0D2405] border-white/12 text-white'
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
                                aria-label={`Volume ${sess.displayName || sess.processName}`}
                                value={sess.volume}
                                onChange={async (e) => {
                                  const vol = Number(e.target.value);
                                  setAudioState((p) => ({
                                    ...p,
                                    sessions: p.sessions.map((s) => (s.pid === sess.pid ? { ...s, volume: vol } : s)),
                                  }));
                                  await window.api.gameBarSetAppAudio({ pid: sess.pid, volume: vol });
                                }}
                                className="flex-1 gamebar-slider gb-focus"
                              />
                              <span className="unr-terminal text-[16px] text-[#D8FF3D] w-10 text-right tabular-nums">
                                {sess.volume}%
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {sysSub === 'gallery' && (
                <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-gb-primary="true"
                        onClick={handleInstantScreenshot}
                        className="gb-focus h-11 px-3 rounded-[9px] bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] inline-flex items-center justify-center gap-1.5"
                      >
                        <CameraIcon className="w-4 h-4" />
                        <span>Screenshot</span>
                      </button>
                      <button
                        type="button"
                        onClick={isRecording ? handleStopRecording : handleStartRecording}
                        className={`gb-focus h-11 px-3 rounded-[9px] border text-xs font-bold ${
                          isRecording
                            ? 'bg-[#FF3B3B] border-white/40 text-white'
                            : 'bg-[#041000]/75 border-white/12 text-white'
                        }`}
                      >
                        {isRecording ? `Stop (${formatDurationClock(recSeconds)})` : '● Rekam Video'}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleToggleReplay}
                        className={`gb-focus h-10 px-3 rounded-[8px] text-xs font-bold border ${
                          replayArmed
                            ? 'bg-[#D8FF3D]/18 border-[#D8FF3D]/60 text-[#D8FF3D]'
                            : 'bg-[#041000]/70 border-white/12 text-[#DCEBD2]'
                        }`}
                      >
                        {replayArmed ? 'Replay: Aktif' : 'Aktifkan Replay'}
                      </button>
                      {replayArmed ? (
                        <button
                          type="button"
                          disabled={replayBusy}
                          onClick={handleSaveReplay}
                          className="gb-focus h-10 px-3 rounded-[8px] bg-[#884CFA]/28 border border-[#884CFA]/65 text-xs font-bold text-white"
                        >
                          {replayBusy ? 'Menyimpan...' : 'Simpan Klip'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => window.api.captureOpenFolder()}
                          className="gb-focus h-10 px-3 rounded-[8px] bg-[#041000]/70 border border-white/12 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5"
                        >
                          <FolderIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                          <span>Buka Folder</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRecSystemAudio((v) => !v)}
                        className={`gb-focus h-9 px-2.5 rounded-[8px] border text-xs font-semibold flex items-center justify-between ${
                          recSystemAudio
                            ? 'bg-[#D8FF3D]/14 border-[#D8FF3D]/45 text-[#D8FF3D]'
                            : 'bg-[#041000]/65 border-white/10 text-[#DCEBD2]/70'
                        }`}
                      >
                        <span>Audio Game</span>
                        <span>{recSystemAudio ? 'ON' : 'OFF'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecMicAudio((v) => !v)}
                        className={`gb-focus h-9 px-2.5 rounded-[8px] border text-xs font-semibold flex items-center justify-between ${
                          recMicAudio
                            ? 'bg-[#D8FF3D]/14 border-[#D8FF3D]/45 text-[#D8FF3D]'
                            : 'bg-[#041000]/65 border-white/10 text-[#DCEBD2]/70'
                        }`}
                      >
                        <span>Rekam Mic</span>
                        <span>{recMicAudio ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>

                    <CycleButton
                      label="Durasi Replay"
                      valueLabel={replayDurLabel}
                      onCycle={async (dir) => {
                        const cur = REPLAY_DURATIONS.findIndex(
                          (d) => d.value === Number(state.settings?.replayDurationSec || 30)
                        );
                        const next = REPLAY_DURATIONS[(cur + dir + REPLAY_DURATIONS.length) % REPLAY_DURATIONS.length];
                        const updated = await window.api.gameBarUpdateHudConfig({
                          replayDurationSec: next.value,
                        });
                        if (updated) setState((p) => ({ ...p, settings: updated }));
                      }}
                    />
                  </section>

                  {captures.length === 0 ? (
                    <div className="p-5 rounded-[10px] bg-[#0D2405]/50 border border-dashed border-white/12 text-center text-xs text-[#DCEBD2]/65">
                      Belum ada screenshot atau rekaman. Tekan <code className="text-[#D8FF3D]">[{glyph.x}]</code> atau <code className="text-[#D8FF3D]">Ctrl+Shift+S</code> kapan saja.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2.5">
                      {captures.map((item) => (
                        <div
                          key={item.filename}
                          className="rounded-[10px] bg-[#041000]/75 border border-white/10 overflow-hidden flex flex-col"
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="gb-focus relative aspect-video bg-black flex items-center justify-center overflow-hidden"
                          >
                            {item.type === 'image' ? (
                              <img
                                src={item.url}
                                alt={item.filename}
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <video src={item.url} className="w-full h-full object-cover" preload="metadata" muted />
                            )}
                            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-bold uppercase text-white">
                              {item.type === 'image' ? 'PNG' : 'VIDEO'}
                            </span>
                          </button>
                          <div className="p-2 space-y-1.5">
                            {renamingFile === item.filename ? (
                              <div className="flex gap-1">
                                <input
                                  type="text"
                                  value={renameDraft}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  className="gb-focus flex-1 min-w-0 px-2 py-1 rounded bg-[#071801] border border-white/15 text-[11px] text-white"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const res = await window.api.captureRename({
                                      filename: item.filename,
                                      newName: renameDraft,
                                    });
                                    setRenamingFile('');
                                    if (res?.ok) refreshCaptures();
                                    else showBarToast('Gagal Rename', res?.error || '', false);
                                  }}
                                  className="gb-focus px-2 py-1 rounded bg-[#D8FF3D] text-[#071801] text-[10px] font-extrabold"
                                >
                                  OK
                                </button>
                              </div>
                            ) : (
                              <div className="text-[11px] font-bold text-white truncate" title={item.filename}>
                                {item.filename}
                              </div>
                            )}
                            <div className="flex items-center justify-between text-[10px] text-[#DCEBD2]/65">
                              <span>{formatBytesShort(item.sizeBytes)}</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingFile(item.filename);
                                    setRenameDraft(item.filename.replace(/\.[^.]+$/, ''));
                                  }}
                                  className="gb-focus px-1.5 py-1 rounded bg-white/8 hover:bg-white/16 text-[#DCEBD2]"
                                >
                                  Nama
                                </button>
                                <button
                                  type="button"
                                  onClick={() => window.api.captureReveal(item.filename)}
                                  className="gb-focus px-1.5 py-1 rounded bg-white/8 hover:bg-white/16 text-[#DCEBD2]"
                                >
                                  Cek
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await window.api.captureDelete(item.filename);
                                    refreshCaptures();
                                  }}
                                  className="gb-focus p-1 rounded bg-[#FF3B3B]/16 hover:bg-[#FF3B3B]/32 text-[#FFA8A8]"
                                  title="Hapus"
                                >
                                  <TrashIcon className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {sysSub === 'windows' && (
                <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2.5">
                    <div className="gb-slider-row p-2.5 rounded-[8px] bg-[#041000]/65 border border-white/10 space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-bold text-white">Kecerahan Layar</span>
                        <span className="unr-terminal text-[17px] leading-none text-[#D8FF3D]">
                          {sysSettings.brightness?.supported ? `◀ ${sysSettings.brightness.level}% ▶` : 'Eksternal'}
                        </span>
                      </div>
                      {sysSettings.brightness?.supported ? (
                        <input
                          type="range"
                          min="0"
                          max="100"
                          data-gb-primary="true"
                          aria-label="Kecerahan Layar"
                          value={sysSettings.brightness.level}
                          onChange={async (e) => {
                            const level = Number(e.target.value);
                            setSysSettings((p) => ({ ...p, brightness: { ...p.brightness, level } }));
                            await window.api.gameBarSetBrightness(level);
                          }}
                          className="w-full gamebar-slider gb-focus"
                        />
                      ) : (
                        <p className="text-[11px] text-[#DCEBD2]/65">
                          Monitor desktop ini tidak mengekspos kontrol kecerahan WMI/DDC.
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-bold text-[#DCEBD2]/80">Windows Power Plan</div>
                      {sysSettings.powerPlans.map((plan, idx) => (
                        <button
                          key={plan.guid}
                          type="button"
                          data-gb-primary={!sysSettings.brightness?.supported && idx === 0 ? 'true' : undefined}
                          onClick={async () => {
                            const res = await window.api.gameBarSetPowerPlan(plan.guid);
                            if (res?.ok) setSysSettings((p) => ({ ...p, powerPlans: res.powerPlans }));
                          }}
                          className={`gb-focus w-full h-11 flex items-center justify-between px-3 rounded-[8px] border text-xs font-bold transition ${
                            plan.active
                              ? 'bg-[#D8FF3D]/18 border-[#D8FF3D] text-white'
                              : 'bg-[#041000]/65 border-white/10 text-[#DCEBD2] hover:border-[#D8FF3D]/45'
                          }`}
                        >
                          <span className="truncate">{plan.name}</span>
                          {plan.active && <span className="unr-kicker text-[7px] text-[#D8FF3D]">AKTIF</span>}
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 p-3 space-y-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.gameBarSetDoNotDisturb(!sysSettings.dndEnabled);
                        if (res?.ok) setSysSettings((p) => ({ ...p, dndEnabled: res.dndEnabled }));
                      }}
                      className="gb-focus w-full h-11 px-3 rounded-[8px] bg-[#041000]/65 border border-white/10 flex items-center justify-between gap-2 text-left"
                    >
                      <div>
                        <div className="text-xs font-bold text-white">Do Not Disturb</div>
                        <div className="text-[10.5px] text-[#DCEBD2]/65">Matikan toast notifikasi Windows</div>
                      </div>
                      <span className={`unr-kicker text-[7.5px] ${sysSettings.dndEnabled ? 'text-[#D8FF3D]' : 'text-[#DCEBD2]/55'}`}>
                        {sysSettings.dndEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.gameBarSetWindowsGameMode(!sysSettings.gameModeEnabled);
                        if (res?.ok) setSysSettings((p) => ({ ...p, gameModeEnabled: res.gameModeEnabled }));
                      }}
                      className="gb-focus w-full h-11 px-3 rounded-[8px] bg-[#041000]/65 border border-white/10 flex items-center justify-between gap-2 text-left"
                    >
                      <div>
                        <div className="text-xs font-bold text-white">Windows Game Mode</div>
                        <div className="text-[10.5px] text-[#DCEBD2]/65">Prioritaskan proses game aktif</div>
                      </div>
                      <span className={`unr-kicker text-[7.5px] ${sysSettings.gameModeEnabled ? 'text-[#D8FF3D]' : 'text-[#DCEBD2]/55'}`}>
                        {sysSettings.gameModeEnabled ? 'ON' : 'OFF'}
                      </span>
                    </button>

                    {sysSettings.display && (
                      <div className="px-3 py-2 rounded-[8px] bg-[#041000]/65 border border-white/10 text-[11px] font-mono text-[#DCEBD2]/80">
                        {sysSettings.display.width}×{sysSettings.display.height} @ {sysSettings.display.refreshRateHz}Hz
                        {' · '}
                        {Math.round((sysSettings.display.scaleFactor || 1) * 100)}%
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        window.api.gameBarOpenMainLauncher({ enterBigPicture: false });
                        window.api.overlayOpenSettings();
                      }}
                      className="gb-focus w-full h-11 inline-flex items-center justify-center gap-2 px-3 rounded-[8px] bg-[#D8FF3D]/14 hover:bg-[#D8FF3D]/24 border border-[#D8FF3D]/45 text-xs font-bold text-[#D8FF3D]"
                    >
                      <SettingsIcon className="w-4 h-4" />
                      <span>Pengaturan Lengkap Launcher</span>
                    </button>
                  </section>
                </div>
              )}
            </div>
          )}
        </main>
        )}

        <LoreReaderModal
          entry={readerLoreEntry}
          onClose={() => setReaderLoreEntry(null)}
          onDelete={async (entry) => {
            await window.api.loreDelete({ gameId: notesKey, entryId: entry.id });
            setReaderLoreEntry(null);
          }}
        />

        {/* Single-Line Controller Hint Footer (Expanded Mode) */}
        {expanded && (
        <footer className="px-3.5 py-2 border-t border-white/10 bg-[#041000]/80 flex items-center justify-between gap-2 text-[10.5px] text-[#DCEBD2]/80 shrink-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span>
              <strong className="text-[#D8FF3D]">{glyph.lb}/{glyph.rb}</strong> Tab
            </span>
            <span>
              <strong className="text-[#D8FF3D]">{glyph.a}</strong> Pilih
            </span>
            <span>
              <strong className="text-[#D8FF3D]">{glyph.x}</strong> Foto
            </span>
            <span>
              <strong className="text-[#D8FF3D]">{glyph.y}</strong> Mic
            </span>
            <span>
              <strong className="text-[#D8FF3D]">{glyph.b}</strong> Lipat
            </span>
          </div>
        </footer>
        )}
      </aside>

      {/* Media Preview Modal */}
      {previewItem && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewItem(null);
          }}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-6"
        >
          <div className="max-w-4xl w-full rounded-xl bg-[#071801] border border-[#D8FF3D]/45 overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <span className="text-xs font-semibold text-white truncate">{previewItem.filename}</span>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="gb-focus p-1.5 rounded-lg hover:bg-white/10"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black flex items-center justify-center max-h-[75vh]">
              {previewItem.type === 'image' ? (
                <img src={previewItem.url} alt={previewItem.filename} className="max-h-[75vh] object-contain" />
              ) : (
                <video src={previewItem.url} controls autoPlay className="max-h-[75vh] w-full" />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Toast Banner */}
      {toast && (
        <div className="fixed bottom-6 left-6 z-50 px-4 py-3 rounded-xl bg-[#071801]/95 border border-[#D8FF3D]/55 shadow-2xl max-w-sm">
          <div className={`unr-kicker text-[7.5px] ${toast.ok ? 'text-[#D8FF3D]' : 'text-[#FF3B3B]'}`}>
            {toast.title}
          </div>
          {toast.message && <div className="text-[11px] text-[#DCEBD2] mt-1">{toast.message}</div>}
        </div>
      )}
    </div>
  );
}
