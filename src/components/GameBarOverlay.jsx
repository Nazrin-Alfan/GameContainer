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

const TABS = [
  { id: 'home', label: 'Beranda', shortLabel: 'BERANDA', Icon: HomeIcon },
  { id: 'audio', label: 'Audio', shortLabel: 'AUDIO', Icon: SlidersIcon },
  { id: 'capture', label: 'Capture', shortLabel: 'CAPTURE', Icon: VideoIcon },
  { id: 'perf', label: 'Performa', shortLabel: 'PERF', Icon: CpuIcon },
  { id: 'system', label: 'Sistem', shortLabel: 'SISTEM', Icon: SettingsIcon },
  { id: 'ai', label: 'AI Copilot', shortLabel: 'AI', Icon: SparklesIcon },
  { id: 'map', label: 'Peta', shortLabel: 'PETA', Icon: MapIcon },
  { id: 'notes', label: 'Catatan', shortLabel: 'CATATAN', Icon: NoteIcon },
];

const FOCUS_RING =
  'focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-[#071801] focus:shadow-[0_0_0_4.5px_#D8FF3D,0_0_18px_rgba(216,255,61,0.48)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#071801]';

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

function Sparkline({ values = [], color = '#D8FF3D', max = 100 }) {
  const clean = values.slice(-24);
  if (clean.length < 2) {
    return <div className="h-7 flex items-center text-[10px] text-[#64748B]">Mengumpulkan...</div>;
  }
  const w = 150;
  const h = 28;
  const pts = clean
    .map((v, i) => {
      const x = (i / Math.max(1, clean.length - 1)) * w;
      const ratio = Math.max(0, Math.min(1, Number(v || 0) / Math.max(1, max)));
      const y = h - ratio * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-7 overflow-visible" aria-hidden="true">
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

function cycleSelectInput(el, delta) {
  const options = Array.from(el.options || []);
  if (options.length === 0) return;
  const curIdx = el.selectedIndex >= 0 ? el.selectedIndex : 0;
  const nextIdx = (curIdx + delta + options.length) % options.length;
  const nextVal = options[nextIdx].value;
  const descriptor = window.HTMLSelectElement?.prototype
    ? Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value')
    : null;
  if (descriptor?.set) {
    descriptor.set.call(el, nextVal);
  } else {
    el.value = nextVal;
  }
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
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
  const [activeTab, setActiveTab] = useState('home');
  const [focusZone, setFocusZone] = useState('rail'); // 'rail' | 'content'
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

  // Notes & Timer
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
  const railBtnRefs = useRef({});
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const recorderRef = useRef(null);
  const replaySlotsRef = useRef([]);
  const replayCycleTimerRef = useRef(null);
  const replayStreamRef = useRef(null);
  const lastBreakNotifiedRef = useRef(0);

  const showBarToast = useCallback((title, message, ok = true) => {
    setToast({ title, message, ok, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3400);
    return () => clearTimeout(t);
  }, [toast]);

  // Initial state & subscriptions
  useEffect(() => {
    let alive = true;
    window.api.gameBarGetState().then((st) => {
      if (!alive || !st) return;
      setState(st);
      if (st.initialTab && TABS.some((t) => t.id === st.initialTab)) {
        setActiveTab(st.initialTab);
      }
      if (st.capture?.base64) {
        setAiCapture(st.capture);
      }
      if (st.initialPrompt) {
        setAiPrompt(st.initialPrompt);
      }
      if (st.documentMode) {
        setAiDocumentMode(st.documentMode);
      }
    });

    const unsubState = window.api.onGameBarStateChanged((st) => {
      if (!st) return;
      setState(st);
      if (st.open && st.initialTab && TABS.some((t) => t.id === st.initialTab)) {
        setActiveTab(st.initialTab);
      }
      if (st.capture?.base64) {
        setAiCapture(st.capture);
      }
      if (st.initialPrompt) {
        setAiPrompt(st.initialPrompt);
      }
      if (st.documentMode) {
        setAiDocumentMode(st.documentMode);
      }
    });

    const unsubToast = window.api.onGameBarToast((t) => {
      if (t) showBarToast(t.title || 'Game Bar', t.message || '', t.ok !== false);
    });

    const unsubLib = window.api.onLibraryUpdated((payload) => {
      if (Array.isArray(payload?.games)) {
        setState((prev) => ({ ...prev, games: payload.games }));
      }
    });

    const clockTimer = setInterval(() => {
      setClockText(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    }, 10000);

    return () => {
      alive = false;
      unsubState?.();
      unsubToast?.();
      unsubLib?.();
      clearInterval(clockTimer);
    };
  }, [showBarToast]);

  const focusRailTab = useCallback((tabId) => {
    const targetId = tabId || activeTabRef.current;
    requestAnimationFrame(() => {
      railBtnRefs.current[targetId]?.focus({ preventScroll: true });
    });
  }, []);

  const focusFirstContentControl = useCallback(() => {
    requestAnimationFrame(() => {
      const root = contentRef.current;
      if (!root) return;
      const first = Array.from(
        root.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)')
      ).find((el) => el.offsetParent !== null);
      first?.focus({ preventScroll: true });
      first?.scrollIntoView?.({ block: 'nearest' });
    });
  }, []);

  // Reset to page-selection rail whenever Game Bar opens
  useEffect(() => {
    if (!state.open) return undefined;
    setFocusZone('rail');
    focusRailTab(activeTabRef.current);
    return undefined;
  }, [state.open, focusRailTab]);

  // Keep DOM focus aligned with active zone when switching via gamepad or clicks
  useEffect(() => {
    if (!state.open) return undefined;
    if (focusZone === 'rail') {
      focusRailTab(activeTab);
    } else {
      const root = contentRef.current;
      if (root && !root.contains(document.activeElement)) {
        focusFirstContentControl();
      }
    }
    return undefined;
  }, [focusZone, activeTab, state.open, focusRailTab, focusFirstContentControl]);

  // Session stopwatch & break reminder
  useEffect(() => {
    const startedAt = state.activeGame?.startedAt || null;
    const updateElapsed = () => {
      if (startedAt) {
        setSessionSec(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
      }
    };
    updateElapsed();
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
              `Anda sudah bermain ${bucket * breakMin} menit. Istirahatkan mata sejenak.`,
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

  // Recording elapsed timer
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

  // Refresh live progress readout when Game Bar opens & active game has Baca State ON
  useEffect(() => {
    const unsub = window.api.onStateAnalysisProgress((ev) => {
      if (!ev || ev.gameId !== state.activeGame?.id) return;
      if (ev.stage === 'done') {
        setStateAnalysisMsg('');
        if (ev.ok && ev.state) {
          setLiveGameState(ev.state);
        }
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

  // Tab-specific fetches
  useEffect(() => {
    if (!state.open) return;
    if (activeTab === 'audio') refreshAudio();
    else if (activeTab === 'capture') refreshCaptures();
    else if (activeTab === 'perf') refreshProcesses();
    else if (activeTab === 'system') refreshSystem();
  }, [state.open, activeTab, refreshAudio, refreshCaptures, refreshProcesses, refreshSystem]);

  // Load notes for focused game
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
      if (payload.gameId === notesKey) {
        setNotes(payload.notes);
      }
    });
    const unsubLore = window.api.onLoreArchiveUpdated?.((payload) => {
      if (!alive || !Array.isArray(payload?.entries)) return;
      if (payload.gameId === notesKey) {
        setLoreEntries(payload.entries);
      }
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
        // ignore mic denial cleanly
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

  // --- Screen Recorder (3B) ---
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

  // --- Instant Replay (3C) ---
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

  // 2-level console navigation:
  // Level 1 ('rail'): LB/RB switch pages only (no D-pad page switching), A enters menu, B closes Game Bar
  // Level 2 ('content'): D-Pad navigates inside active page controls, A activates, B returns to rail
  const { inputMode } = useGamepad(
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
        if (isTextTyping) {
          activeEl.blur();
          return;
        }
        if (focusZone === 'content') {
          setFocusZone('rail');
          return;
        }
        window.api.gameBarClose();
        return;
      }

      if (isTextTyping) return;

      if (action === 'prevTab' || action === 'nextTab') {
        const curIdx = TABS.findIndex((t) => t.id === activeTab);
        const delta = action === 'nextTab' ? 1 : -1;
        const nextIdx = (curIdx + delta + TABS.length) % TABS.length;
        const nextId = TABS[nextIdx].id;
        setActiveTab(nextId);
        setFocusZone('rail');
        focusRailTab(nextId);
        return;
      }

      if (focusZone === 'rail') {
        if (action === 'up' || action === 'down') {
          const curIdx = TABS.findIndex((t) => t.id === activeTab);
          const delta = action === 'down' ? 1 : -1;
          const nextIdx = (curIdx + delta + TABS.length) % TABS.length;
          const nextId = TABS[nextIdx].id;
          setActiveTab(nextId);
          focusRailTab(nextId);
          return;
        }
        if (action === 'right' || action === 'confirm') {
          setFocusZone('content');
          focusFirstContentControl();
        }
        return;
      }

      // focusZone === 'content'
      if (tag === 'INPUT' && inputType === 'range' && (action === 'left' || action === 'right')) {
        nudgeRangeInput(activeEl, action === 'right' ? 5 : -5);
        return;
      }

      if (tag === 'SELECT' && (action === 'left' || action === 'right')) {
        cycleSelectInput(activeEl, action === 'right' ? 1 : -1);
        return;
      }

      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const root = contentRef.current;
        if (!root) return;
        const selector = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)';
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
        if (action === 'left') {
          setFocusZone('rail');
          focusRailTab(activeTab);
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
        if (tag === 'SELECT') {
          cycleSelectInput(activeEl, 1);
          return;
        }
        if (tag === 'BUTTON' || (tag === 'INPUT' && inputType === 'checkbox')) {
          activeEl.click();
        }
      }
    },
    { suspended: !state.open, hapticsEnabled: state.settings?.gamepadHaptics !== false }
  );

  const pinned = state.settings?.gameBarPinnedWidgets || {};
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
  const padBatt = perf?.power?.controllerBattery || 'none';
  const currentTabMeta = TABS.find((t) => t.id === activeTab) || TABS[0];

  return (
    <div
      data-input-mode={inputMode}
      data-theme={state.settings?.themePreset || 'unrendered'}
      onClick={(e) => {
        if (e.target === e.currentTarget && !previewItem) {
          window.api.gameBarClose();
        }
      }}
      className="w-screen h-screen bg-black/24 flex justify-end items-stretch p-3 select-none overflow-hidden text-[#DCEBD2]"
    >
      {/* Compact Console Quick-Access Blade (UNRENDERED v2) */}
      <aside
        ref={bladeRef}
        style={{
          backgroundImage:
            'radial-gradient(ellipse 80% 40% at 90% 5%, rgba(216, 255, 61, 0.06), transparent 65%), radial-gradient(rgba(216, 255, 61, 0.045) 1.15px, transparent 1.15px)',
          backgroundSize: '100% 100%, 16px 16px',
        }}
        className={`relative h-full max-w-[94vw] ${
          activeTab === 'map' ? 'w-[740px]' : activeTab === 'ai' ? 'w-[500px]' : 'w-[442px]'
        } rounded-xl bg-[rgba(var(--theme-bg-rgb),0.90)] backdrop-blur-2xl border-[1.5px] border-[var(--theme-accent)]/65 shadow-[-12px_0_48px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.14)] flex overflow-hidden transition-[width] duration-200 ease-out gamebar-blade`}
      >
        {/* Corner Accent Ticks */}
        <span className="unr-corner unr-corner--tl rounded-tl-[10px]" />
        <span className="unr-corner unr-corner--tr rounded-tr-[10px]" />
        <span className="unr-corner unr-corner--bl rounded-bl-[10px]" />
        <span className="unr-corner unr-corner--br rounded-br-[10px]" />

        {/* Left Vertical Console Icon + Label Rail */}
        <nav
          aria-label="Navigasi Game Bar"
          className={`w-[68px] shrink-0 border-r py-2.5 flex flex-col items-center justify-between z-10 transition-colors ${
            focusZone === 'rail'
              ? 'bg-[#041000]/75 border-[#D8FF3D]/35 ring-1 ring-inset ring-[#D8FF3D]/35'
              : 'bg-[#041000]/58 border-[#D8FF3D]/14'
          }`}
        >
          <div className="flex flex-col items-center gap-2">
            <img
              src={logoUnrendered}
              alt="UNRENDERED"
              className="w-8 h-8 rounded-[7px] border border-[#D8FF3D] [image-rendering:pixelated]"
              title="UNRENDERED LAUNCHER Game Bar"
            />
            <span className="px-1.5 py-0.5 rounded-[5px] bg-[#12340A] border border-[#D8FF3D]/55 unr-kicker text-[6.5px] text-[#D8FF3D]">LB</span>
          </div>

          <div className="flex flex-col items-center gap-1 my-1.5 overflow-y-auto no-scrollbar">
            {TABS.map(({ id, label, shortLabel, Icon }) => {
              const isActive = activeTab === id;
              const isRailFocused = isActive && focusZone === 'rail';
              const hasRecBadge = id === 'capture' && (isRecording || replayArmed);
              const isAiTab = id === 'ai';
              return (
                <button
                  key={id}
                  ref={(el) => {
                    railBtnRefs.current[id] = el;
                  }}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => {
                    setActiveTab(id);
                    setFocusZone('rail');
                  }}
                  className={`relative w-[54px] py-1.5 rounded-[10px] border flex flex-col items-center justify-center gap-1 transition-all ${FOCUS_RING} ${
                    isActive
                      ? `bg-[#D8FF3D] border-[#D8FF3D] text-[#071801] shadow-[0_4px_14px_rgba(216,255,61,0.34)] ${
                          isRailFocused ? 'ring-2 ring-white scale-[1.03]' : ''
                        }`
                      : isAiTab
                        ? 'border-[#884CFA]/45 text-[#C7A6FF] hover:bg-white/8 hover:text-white'
                        : 'border-transparent text-[#DCEBD2]/65 hover:text-white hover:bg-white/8'
                  }`}
                >
                  {isActive && (
                    <span className="absolute -left-[7px] top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#D8FF3D]" />
                  )}
                  <Icon className="w-[15px] h-[15px]" />
                  <span className="unr-kicker text-[5.5px] leading-none tracking-tight">
                    {shortLabel || label}
                  </span>
                  {hasRecBadge && (
                    <span
                      className={`absolute top-1 right-1.5 w-1.5 h-1.5 rounded-full ${
                        isRecording ? 'bg-[#FF3B3B] shadow-[0_0_6px_#FF3B3B] animate-ping' : 'bg-[#2FA8FF]'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col items-center gap-2">
            <span className="px-1.5 py-0.5 rounded-[5px] bg-[#12340A] border border-[#D8FF3D]/55 unr-kicker text-[6.5px] text-[#D8FF3D]">RB</span>
            <button
              type="button"
              onClick={() => window.api.gameBarOpenMainLauncher({ enterBigPicture: false })}
              title="Buka Window Utama Launcher"
              aria-label="Buka Launcher Utama"
              className={`w-[38px] h-[38px] rounded-[10px] bg-white/5 hover:bg-white/12 border border-white/10 flex items-center justify-center text-[#DCEBD2] hover:text-[#D8FF3D] transition ${FOCUS_RING}`}
            >
              <HomeIcon className="w-4 h-4" />
            </button>
          </div>
        </nav>

        {/* Right Single-Column Main Blade Canvas */}
        <div className="flex-1 min-w-0 flex flex-col relative z-10">
          {/* Compact Top Status Header */}
          <header className="px-3.5 py-2.5 border-b border-[#D8FF3D]/14 flex items-center justify-between gap-2 shrink-0 bg-[#041000]/42">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h1 className="unr-tech text-[13px] text-white uppercase truncate">{currentTabMeta.label}</h1>
                <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] bg-[#884CFA]/20 border border-[#884CFA]/55 unr-kicker text-[6px] text-[#D7C2FF]">
                  AI DOCKED
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-[5px] border text-[9.5px] font-bold tracking-tight shrink-0 ${
                    focusZone === 'content'
                      ? 'bg-[#D8FF3D] border-[#D8FF3D] text-[#071801]'
                      : 'bg-[#D8FF3D]/12 border-[#D8FF3D]/42 text-[#D8FF3D]'
                  }`}
                >
                  {focusZone === 'content' ? 'Di Menu • B Kembali' : 'Pilih Tab • ↑↓ / A'}
                </span>
                {isRecording && (
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[#FF3B3B]/20 border border-[#FF3B3B] unr-kicker text-[6.5px] text-white animate-pulse tabular-nums">
                    REC {formatDurationClock(recSeconds)}
                  </span>
                )}
                {replayArmed && !isRecording && (
                  <span className="px-1.5 py-0.5 rounded-[5px] bg-[#2FA8FF]/18 border border-[#2FA8FF] unr-kicker text-[6.5px] text-white">
                    REPLAY {state.settings?.replayDurationSec || 30}S
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-[#DCEBD2]/65 min-w-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    state.activeGame ? 'bg-[#D8FF3D] shadow-[0_0_8px_#D8FF3D]' : 'bg-[#303F2A]'
                  }`}
                />
                <span className="truncate">
                  {state.activeGame ? `${state.activeGame.name} · ${formatDurationClock(sessionSec)}` : 'Siap Siaga'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  const res = await window.api.gameBarSetMicAudio({ muted: !audioState.input?.muted });
                  if (res?.ok) setAudioState(res);
                }}
                title={audioState.input?.muted ? 'Unmute Mikrofon' : 'Mute Mikrofon'}
                aria-label={audioState.input?.muted ? 'Unmute Mikrofon' : 'Mute Mikrofon'}
                className={`w-7 h-7 rounded-lg border flex items-center justify-center transition ${FOCUS_RING} ${
                  audioState.input?.muted
                    ? 'bg-[#FF3B3B]/22 border-[#FF3B3B] text-[#FF8E8E]'
                    : 'bg-[#0D2405]/75 hover:border-[#D8FF3D]/55 border-white/10 text-[#DCEBD2]'
                }`}
              >
                <MicIcon className="w-3.5 h-3.5" />
              </button>

              {battPct >= 0 && (
                <span className="px-2 py-1 rounded-lg bg-[#041000]/75 border border-white/10 unr-terminal text-[15px] leading-none text-[#DCEBD2] tabular-nums">
                  {perf?.power?.charging ? '⚡' : ''}
                  {battPct}%
                </span>
              )}

              {padBatt !== 'none' && (
                <span
                  className="px-1.5 py-1 rounded-lg bg-[#041000]/75 border border-white/10 text-[10px] text-[#D8FF3D] capitalize"
                  title="Baterai Controller"
                >
                  {padBatt}
                </span>
              )}

              <span className="px-2 py-1 rounded-[7px] bg-[#041000]/75 border border-white/10 unr-terminal text-[17px] leading-none text-white tabular-nums">
                {clockText}
              </span>

              <button
                type="button"
                onClick={() => window.api.gameBarClose()}
                title="Tutup Game Bar (Esc / B)"
                aria-label="Tutup Game Bar"
                className={`w-7 h-7 rounded-lg bg-[#0D2405]/75 hover:bg-[#FF3B3B] border border-white/10 text-[#DCEBD2] hover:text-white flex items-center justify-center transition ${FOCUS_RING}`}
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {/* Main Scrollable Content */}
          <main
            ref={contentRef}
            onPointerDownCapture={() => setFocusZone('content')}
            className={`flex-1 min-h-0 flex flex-col overflow-hidden transition-shadow ${
              focusZone === 'content' ? 'ring-1 ring-inset ring-[#D8FF3D]/35' : ''
            }`}
          >
            {activeTab === 'home' && (
              <div className="flex-1 overflow-y-auto gamebar-scroll p-3 space-y-2.5">
                {/* Active Game Hero Card */}
                <section className="relative overflow-hidden rounded-[10px] bg-gradient-to-br from-[#12340A]/85 to-[#071801]/82 border border-[#D8FF3D]/25 p-3 space-y-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                  {state.activeGame ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="unr-kicker text-[7px] text-[#D8FF3D]">
                            SEDANG BERJALAN
                          </div>
                          <div className="text-sm font-bold text-white truncate mt-0.5">{state.activeGame.name}</div>
                        </div>
                        <span className="px-2 py-0.5 rounded-[7px] bg-[#041000]/80 border border-[#D8FF3D]/45 unr-terminal text-[18px] leading-none text-[#D8FF3D] tabular-nums shrink-0">
                          {formatDurationClock(sessionSec)}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => window.api.gameBarClose()}
                          className={`h-8 px-2.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] shadow transition ${FOCUS_RING}`}
                        >
                          Lanjut
                        </button>
                        <button
                          type="button"
                          onClick={() => window.api.captureTakeScreenshot({ gameName: state.activeGame.name })}
                          className={`inline-flex items-center justify-center gap-1 h-8 px-2 rounded-lg bg-[#041000]/65 hover:border-[#D8FF3D]/55 border border-white/10 text-xs font-semibold text-white transition ${FOCUS_RING}`}
                        >
                          <CameraIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                          Foto
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await window.api.gameBarForceCloseGame(state.activeGame.id);
                            showBarToast(
                              res?.ok ? 'Game Ditutup' : 'Gagal',
                              res?.message || res?.error || '',
                              Boolean(res?.ok)
                            );
                          }}
                          className={`inline-flex items-center justify-center gap-1 h-8 px-2 rounded-lg bg-[#FF3B3B]/16 hover:bg-[#FF3B3B]/30 border border-[#FF3B3B]/55 text-xs font-semibold text-[#FF8E8E] transition ${FOCUS_RING}`}
                        >
                          <PowerIcon className="w-3.5 h-3.5" />
                          Tutup
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => window.api.gameBarQuickTranslate()}
                        className={`w-full px-3 py-2 rounded-lg bg-[#884CFA]/18 hover:bg-[#884CFA]/30 border border-[#884CFA]/55 flex items-center justify-between gap-2 text-xs font-semibold text-[#E8DCFF] transition ${FOCUS_RING}`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <SparklesIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                          <span>Terjemahkan Layar &amp; Item (AI)</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#D8FF3D]">Ctrl+Shift+T</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => window.api.gameBarQuickBookTranslate()}
                        className={`w-full px-3 py-2 rounded-lg bg-[#D8FF3D]/12 hover:bg-[#D8FF3D]/22 border border-[#D8FF3D]/45 flex items-center justify-between gap-2 text-xs font-semibold text-[#F1FFE0] transition ${FOCUS_RING}`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <NoteIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                          <span>Baca Buku / Surat Lengkap (AI)</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#D8FF3D]">Ctrl+Shift+B</span>
                      </button>

                      {/* Opt-in Baca State Game (Default OFF, Dark Gray Disabled for Online / Anti-Cheat) */}
                      {(() => {
                        const verdict = state.activeGame?.safetyVerdict;
                        const isBlocked = verdict ? !verdict.allowed : false;
                        const isEnabled = !isBlocked && Boolean(state.activeGame?.liveStateReaderEnabled);
                        if (isBlocked) {
                          return (
                            <button
                              type="button"
                              disabled
                              title={verdict?.reasons?.join(' • ') || 'Dikunci untuk game online / anti-cheat'}
                              className="w-full px-3 py-2 rounded-xl bg-[#131720] border border-white/8 text-[#5B6478] cursor-not-allowed flex items-center justify-between gap-2 text-left"
                            >
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold min-w-0 truncate">
                                <ShieldIcon className="w-3.5 h-3.5 text-[#525B70] shrink-0" />
                                <span className="truncate">Baca State Game: Terkunci</span>
                              </span>
                              <span className="text-[9px] text-[#525B70] truncate max-w-[140px]">
                                {verdict?.reasons?.[0] || 'Online / Anti-Cheat'}
                              </span>
                            </button>
                          );
                        }
                        return (
                          <div className="space-y-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                const nextEnabled = !state.activeGame.liveStateReaderEnabled;
                                const res = await window.api.setLiveStateReader({
                                  gameId: state.activeGame.id,
                                  enabled: nextEnabled,
                                });
                                if (!res?.ok) {
                                  showBarToast('Terkunci', res?.error || 'Tidak diizinkan untuk game ini.', false);
                                } else if (nextEnabled && res?.needsAiAnalysis) {
                                  showBarToast(
                                    'Menganalisa State',
                                    'AI sedang memindai save & menyusun pembaca state game ini...',
                                    true
                                  );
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
                                    warn ||
                                      (nextEnabled
                                        ? res?.initialState?.summaryLine || 'Mode baca state offline diaktifkan.'
                                        : 'Fitur dimatikan.'),
                                    true
                                  );
                                }
                              }}
                              className={`w-full px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-xs font-semibold transition ${FOCUS_RING} ${
                                isEnabled
                                  ? 'bg-[#D8FF3D]/12 hover:bg-[#D8FF3D]/18 border-[#D8FF3D]/45 text-white'
                                  : 'bg-[#041000]/65 hover:border-[#D8FF3D]/35 border-white/10 text-[#DCEBD2]'
                              }`}
                            >
                              <span className="inline-flex items-center gap-1.5 text-[11px]">
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    isEnabled ? 'bg-[#D8FF3D] animate-pulse' : 'bg-[#303F2A]'
                                  }`}
                                />
                                <ShieldIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                                <span>Baca State Game (AI)</span>
                              </span>
                              <span className={`unr-kicker text-[7px] ${isEnabled ? 'text-[#D8FF3D]' : 'text-[#DCEBD2]/55'}`}>{isEnabled ? 'ON' : 'OFF'}</span>
                            </button>
                            {isEnabled && stateAnalysisMsg && (
                              <div className="px-2.5 py-1.5 rounded-lg bg-[#041000]/75 border border-[#D8FF3D]/30 text-[10px] text-[#D8FF3D] leading-snug">
                                <div className="font-medium truncate">{stateAnalysisMsg}</div>
                              </div>
                            )}
                            {isEnabled && !stateAnalysisMsg && liveGameState?.ok && (
                              <div className="px-2.5 py-1.5 rounded-lg bg-[#041000]/75 border border-[#D8FF3D]/30 unr-terminal text-[16px] text-[#D8FF3D] leading-tight">
                                <div className="truncate">{liveGameState.summaryLine}</div>
                              </div>
                            )}
                            {isEnabled && !stateAnalysisMsg && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setStateAnalysisMsg('Menjalankan analisis Deep REA...');
                                  showBarToast(
                                    'Deep REA Aktif',
                                    'AI menganalisa format save game via /reverse-engineer-anything...',
                                    true
                                  );
                                  try {
                                    const aRes = await window.api.analyzeGameState(state.activeGame.id, {
                                      mode: 'deep_rea',
                                    });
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
                                className={`w-full px-2.5 py-1.5 rounded-lg bg-[#884CFA]/20 hover:bg-[#884CFA]/35 border border-[#884CFA]/45 flex items-center justify-center gap-1.5 text-[10px] font-semibold text-[#D7C2FF] transition ${FOCUS_RING}`}
                              >
                                <CpuIcon className="w-3 h-3" />
                                <span>Analisa Save (Deep REA)</span>
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#F3F5F9]">Belum Ada Game Aktif</div>
                          <p className="text-[11px] text-[#8B98B0] mt-0.5">
                            Kontrol audio, capture, &amp; AI Copilot tetap siap digunakan.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => window.api.captureTakeScreenshot({ gameName: 'Desktop' })}
                          className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] transition ${FOCUS_RING}`}
                        >
                          <CameraIcon className="w-3.5 h-3.5" />
                          Screenshot
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => window.api.gameBarQuickTranslate()}
                        className={`w-full px-3 py-2 rounded-lg bg-[#884CFA]/18 hover:bg-[#884CFA]/30 border border-[#884CFA]/55 flex items-center justify-between gap-2 text-xs font-semibold text-[#E8DCFF] transition ${FOCUS_RING}`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <SparklesIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                          <span>Terjemahkan Layar &amp; Item (AI)</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#D8FF3D]">Ctrl+Shift+T</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => window.api.gameBarQuickBookTranslate()}
                        className={`w-full px-3 py-2 rounded-lg bg-[#D8FF3D]/12 hover:bg-[#D8FF3D]/22 border border-[#D8FF3D]/45 flex items-center justify-between gap-2 text-xs font-semibold text-[#F1FFE0] transition ${FOCUS_RING}`}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <NoteIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                          <span>Baca Buku / Surat Lengkap (AI)</span>
                        </span>
                        <span className="font-mono text-[10px] text-[#D8FF3D]">Ctrl+Shift+B</span>
                      </button>
                    </div>
                  )}
                </section>

                {/* Quick Audio + Record/Replay Deck */}
                <section className="rounded-[10px] bg-[#0D2405]/68 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="unr-kicker text-[7px] text-[#DCEBD2]/65">VOLUME &amp; CAPTURE CEPAT</span>
                    <span className="unr-terminal text-[18px] leading-none text-[#D8FF3D]">{audioState.output?.volume ?? 100}%</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.gameBarSetMasterAudio({ muted: !audioState.output?.muted });
                        if (res?.ok) setAudioState(res);
                      }}
                      aria-label={audioState.output?.muted ? 'Unmute Output' : 'Mute Output'}
                      className={`p-1.5 rounded-lg bg-[#041000]/65 hover:border-[#D8FF3D]/55 border border-white/10 transition ${FOCUS_RING}`}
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
                      aria-label="Volume Utama"
                      value={audioState.output?.volume ?? 100}
                      onChange={async (e) => {
                        const vol = Number(e.target.value);
                        setAudioState((p) => ({ ...p, output: { ...p.output, volume: vol } }));
                        await window.api.gameBarSetMasterAudio({ volume: vol });
                      }}
                      className={`flex-1 gamebar-slider ${FOCUS_RING}`}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={isRecording ? handleStopRecording : handleStartRecording}
                      className={`h-8 px-3 rounded-lg text-xs font-bold transition ${FOCUS_RING} ${
                        isRecording
                          ? 'bg-[#FF3B3B] hover:bg-[#DC2626] text-white'
                          : 'bg-[#041000]/65 hover:border-[#D8FF3D]/55 border border-white/10 text-white'
                      }`}
                    >
                      {isRecording ? `Stop (${formatDurationClock(recSeconds)})` : '● Rekam Layar'}
                    </button>
                    <button
                      type="button"
                      onClick={replayArmed ? handleSaveReplay : handleToggleReplay}
                      disabled={replayBusy}
                      className={`h-8 px-3 rounded-lg text-xs font-bold transition ${FOCUS_RING} ${
                        replayArmed
                          ? 'bg-[#2FA8FF]/18 hover:bg-[#2FA8FF]/28 border border-[#2FA8FF]/65 text-[#8FD2FF]'
                          : 'bg-[#041000]/65 hover:border-[#2FA8FF]/55 border border-white/10 text-[#DCEBD2]'
                      }`}
                    >
                      {replayArmed ? (replayBusy ? 'Menyimpan...' : 'Simpan Replay') : 'Aktifkan Replay'}
                    </button>
                  </div>
                </section>

                {/* Now Playing Media Card */}
                <section className="rounded-[10px] bg-[#0D2405]/68 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="unr-kicker text-[7px] text-[#DCEBD2]/65">MEDIA &amp; MUSIK</span>
                    <button
                      type="button"
                      onClick={refreshMedia}
                      aria-label="Segarkan Media"
                      className={`p-1 rounded-lg text-[#DCEBD2]/65 hover:text-[#D8FF3D] hover:bg-white/8 ${FOCUS_RING}`}
                    >
                      <RefreshIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2.5">
                    {mediaState.thumbnail ? (
                      <img
                        src={mediaState.thumbnail}
                        alt="Album art"
                        className="w-9 h-9 rounded-lg object-cover border border-white/15 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-[#041000]/75 border border-white/10 flex items-center justify-center text-[#D8FF3D] shrink-0 text-sm">
                        ♫
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white truncate">
                        {mediaState.hasSession && mediaState.title ? mediaState.title : 'Kontrol Media Siap'}
                      </div>
                      <div className="text-[11px] text-[#DCEBD2]/65 truncate">
                        {mediaState.hasSession && mediaState.artist
                          ? mediaState.artist
                          : 'Spotify / Browser / Pemutar aktif'}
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
                      className={`h-7 rounded-lg bg-[#041000]/65 hover:border-[#D8FF3D]/55 border border-white/10 flex items-center justify-center ${FOCUS_RING}`}
                    >
                      <SkipBackIcon className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.gameBarControlMedia('play_pause');
                        if (res) setMediaState(res);
                      }}
                      className={`h-7 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] flex items-center justify-center gap-1 ${FOCUS_RING}`}
                    >
                      {mediaState.isPlaying ? <PauseIcon className="w-3.5 h-3.5" /> : <PlayIcon className="w-3.5 h-3.5" />}
                      <span>{mediaState.isPlaying ? 'Pause' : 'Play'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.gameBarControlMedia('next');
                        if (res) setMediaState(res);
                      }}
                      aria-label="Lagu Berikutnya"
                      className={`h-7 rounded-lg bg-[#041000]/65 hover:border-[#D8FF3D]/55 border border-white/10 flex items-center justify-center ${FOCUS_RING}`}
                    >
                      <SkipForwardIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </section>

                {/* Compact Pinned HUD Widget Controls */}
                <section className="rounded-[10px] bg-[#0D2405]/68 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="unr-kicker text-[7px] text-[#DCEBD2]/65">PIN WIDGET HUD</span>
                    <span className="unr-terminal text-[16px] leading-none text-[#DCEBD2]">{state.settings?.gameBarHudOpacity ?? 85}% Opacity</span>
                  </div>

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
                          className={`px-2.5 h-7 rounded-[7px] border text-[11px] font-semibold text-left flex items-center justify-between transition ${FOCUS_RING} ${
                            active
                              ? 'bg-[#D8FF3D]/14 border-[#D8FF3D]/60 text-[#D8FF3D]'
                              : 'bg-[#041000]/55 border-white/10 text-[#DCEBD2] hover:border-[#D8FF3D]/40'
                          }`}
                        >
                          <span className="truncate">{w.label}</span>
                          <span className="text-[10px]">{active ? '✓' : '+'}</span>
                        </button>
                      );
                    })}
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
                    className={`w-full gamebar-slider ${FOCUS_RING}`}
                  />

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <select
                      aria-label="Posisi HUD"
                      value={state.settings?.gameBarHudPosition || 'top-left'}
                      onChange={async (e) => {
                        const updated = await window.api.gameBarUpdateHudConfig({ gameBarHudPosition: e.target.value });
                        if (updated) setState((p) => ({ ...p, settings: updated }));
                      }}
                      className={`px-2.5 py-1 rounded-[7px] bg-[#041000]/80 border border-white/12 text-[11px] text-white ${FOCUS_RING}`}
                    >
                      <option value="top-left">HUD: Kiri Atas</option>
                      <option value="top-right">HUD: Kanan Atas</option>
                      <option value="bottom-left">HUD: Kiri Bawah</option>
                      <option value="bottom-right">HUD: Kanan Bawah</option>
                    </select>

                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] bg-[#041000]/65 border border-white/10 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={state.settings?.gameBarHudClickThrough !== false}
                        onChange={async (e) => {
                          const updated = await window.api.gameBarUpdateHudConfig({
                            gameBarHudClickThrough: e.target.checked,
                          });
                          if (updated) setState((p) => ({ ...p, settings: updated }));
                        }}
                        className="accent-[#D8FF3D]"
                      />
                      <span>Click-Through</span>
                    </label>
                  </div>
                </section>

                {/* Quick Launch Switcher */}
                <section className="rounded-[10px] bg-[#0D2405]/68 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="unr-kicker text-[7px] text-[#DCEBD2]/65">QUICK LAUNCH</span>
                    <button
                      type="button"
                      onClick={() => window.api.gameBarOpenMainLauncher({ enterBigPicture: true })}
                      className={`unr-kicker text-[7px] text-[#D8FF3D] hover:underline ${FOCUS_RING}`}
                    >
                      Mode Konsol &rarr;
                    </button>
                  </div>
                  {quickLaunchGames.length === 0 ? (
                    <div className="text-[11px] text-[#DCEBD2]/55">Belum ada game lain di library.</div>
                  ) : (
                    <div className="space-y-1.5">
                      {quickLaunchGames.map((g) => (
                        <div
                          key={g.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[7px] bg-[#041000]/55 border border-white/8"
                        >
                          <span className="text-[11.5px] font-semibold text-white truncate">{g.name}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              window.api.gameBarClose();
                              await window.api.launchGame(g.id);
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 h-[22px] rounded-md bg-[#D8FF3D] hover:bg-[#E4FF75] text-[10.5px] font-extrabold text-[#071801] shrink-0 ${FOCUS_RING}`}
                          >
                            <PlayIcon className="w-3 h-3" />
                            Main
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === 'audio' && (
              <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                {/* Master Output */}
                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#93C5FD]">
                      Output Audio Utama
                    </span>
                    <button
                      type="button"
                      onClick={refreshAudio}
                      className={`p-1 rounded-lg text-[#8B98B0] hover:text-white hover:bg-white/10 ${FOCUS_RING}`}
                    >
                      <RefreshIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <select
                    value={audioState.output?.defaultId || ''}
                    onChange={async (e) => {
                      const res = await window.api.gameBarSetDefaultAudioDevice(e.target.value);
                      if (res?.ok) refreshAudio();
                    }}
                    className={`w-full px-2.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white ${FOCUS_RING}`}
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
                      className={`px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/16 text-xs font-semibold ${FOCUS_RING}`}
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
                      className={`flex-1 gamebar-slider ${FOCUS_RING}`}
                    />
                    <span className="w-9 text-right text-xs font-mono tabular-nums">
                      {audioState.output?.volume ?? 100}%
                    </span>
                  </div>
                </section>

                {/* Input / Mic */}
                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#34D399] block">
                    Input Mikrofon
                  </span>
                  <select
                    value={audioState.input?.defaultId || ''}
                    onChange={async (e) => {
                      const res = await window.api.gameBarSetDefaultAudioDevice(e.target.value);
                      if (res?.ok) refreshAudio();
                    }}
                    className={`w-full px-2.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white ${FOCUS_RING}`}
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
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold ${FOCUS_RING} ${
                        audioState.input?.muted
                          ? 'bg-rose-500/25 border border-rose-500/45 text-rose-200'
                          : 'bg-white/10 hover:bg-white/16'
                      }`}
                    >
                      {audioState.input?.muted ? 'Unmute' : 'Mute Mic'}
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
                      className={`flex-1 gamebar-slider ${FOCUS_RING}`}
                    />
                    <span className="w-9 text-right text-xs font-mono tabular-nums">
                      {audioState.input?.volume ?? 100}%
                    </span>
                  </div>
                </section>

                {/* Per-App WASAPI Audio Mixer */}
                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A6B0C3]">
                      Mixer Aplikasi (WASAPI)
                    </span>
                    <button
                      type="button"
                      onClick={refreshAudio}
                      className={`text-[11px] font-semibold text-[#7AB0FF] hover:underline ${FOCUS_RING}`}
                    >
                      Segarkan
                    </button>
                  </div>
                  {(audioState.sessions || []).length === 0 ? (
                    <div className="text-xs text-[#64748B] py-5 text-center">
                      Belum ada aplikasi yang memutar suara.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {audioState.sessions.map((sess) => (
                        <div key={sess.pid} className="p-2.5 rounded-xl bg-black/25 border border-white/8 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">{sess.displayName || sess.processName}</div>
                              <div className="text-[10px] font-mono text-[#8B98B0]">
                                {sess.processName}.exe &bull; PID {sess.pid}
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
                              className={`px-2 py-1 rounded-lg text-[10px] font-semibold ${FOCUS_RING} ${
                                sess.muted
                                  ? 'bg-rose-500/25 text-rose-200 border border-rose-500/40'
                                  : 'bg-white/10 hover:bg-white/18 text-[#E2E8F0]'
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
                              value={sess.volume}
                              onChange={async (e) => {
                                const vol = Number(e.target.value);
                                setAudioState((p) => ({
                                  ...p,
                                  sessions: p.sessions.map((s) => (s.pid === sess.pid ? { ...s, volume: vol } : s)),
                                }));
                                await window.api.gameBarSetAppAudio({ pid: sess.pid, volume: vol });
                              }}
                              className={`flex-1 gamebar-slider ${FOCUS_RING}`}
                            />
                            <span className="w-8 text-right text-[11px] font-mono tabular-nums">{sess.volume}%</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === 'capture' && (
              <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        window.api
                          .captureTakeScreenshot({ gameName: state.activeGame?.name || 'Desktop' })
                          .then(refreshCaptures)
                      }
                      className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] ${FOCUS_RING}`}
                    >
                      <CameraIcon className="w-3.5 h-3.5" />
                      Screenshot
                    </button>
                    <button
                      type="button"
                      onClick={isRecording ? handleStopRecording : handleStartRecording}
                      className={`py-2 px-3 rounded-xl text-xs font-bold ${FOCUS_RING} ${
                        isRecording
                          ? 'bg-rose-600 hover:bg-rose-500 text-white'
                          : 'bg-white/10 hover:bg-white/18 text-[#F3F5F9]'
                      }`}
                    >
                      {isRecording ? `Stop (${formatDurationClock(recSeconds)})` : '● Rekam Video'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleToggleReplay}
                      className={`flex-1 py-1.5 px-2.5 rounded-xl text-[11px] font-semibold border ${FOCUS_RING} ${
                        replayArmed
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                          : 'bg-white/8 hover:bg-white/14 border-white/12 text-[#CBD5E1]'
                      }`}
                    >
                      {replayArmed ? 'Replay: Aktif' : 'Aktifkan Replay'}
                    </button>
                    {replayArmed && (
                      <button
                        type="button"
                        disabled={replayBusy}
                        onClick={handleSaveReplay}
                        className={`flex-1 py-1.5 px-2.5 rounded-xl bg-[#884CFA]/25 hover:bg-[#884CFA]/40 border border-[#884CFA]/60 text-[11px] font-bold text-[#E8DCFF] ${FOCUS_RING}`}
                      >
                        {replayBusy ? 'Menyimpan...' : 'Simpan Klip'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => window.api.captureOpenFolder()}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-[11px] font-semibold ${FOCUS_RING}`}
                    >
                      <FolderIcon className="w-3.5 h-3.5" />
                      Folder
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#CBD5E1]">
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={recSystemAudio}
                          onChange={(e) => setRecSystemAudio(e.target.checked)}
                          className="accent-[#D8FF3D]"
                        />
                        Audio
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={recMicAudio}
                          onChange={(e) => setRecMicAudio(e.target.checked)}
                          className="accent-[#D8FF3D]"
                        />
                        Mic
                      </label>
                    </div>
                    <select
                      value={String(state.settings?.replayDurationSec || 30)}
                      onChange={async (e) => {
                        const updated = await window.api.gameBarUpdateHudConfig({
                          replayDurationSec: Number(e.target.value),
                        });
                        if (updated) setState((p) => ({ ...p, settings: updated }));
                      }}
                      className={`px-2 py-1 rounded-lg bg-[#041000] border border-white/14 text-[11px] text-white ${FOCUS_RING}`}
                    >
                      <option value="30">Replay 30s</option>
                      <option value="60">Replay 60s</option>
                      <option value="120">Replay 120s</option>
                    </select>
                  </div>
                </section>

                {/* 2-Column Captures Gallery */}
                {captures.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-white/[0.03] border border-dashed border-white/12 text-center text-xs text-[#8B98B0]">
                    Belum ada screenshot atau rekaman. Tekan <code className="text-[#7AB0FF]">Ctrl+Shift+S</code> kapan
                    saja untuk ambil screenshot.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {captures.map((item) => (
                      <div
                        key={item.filename}
                        className="rounded-xl bg-black/30 border border-white/10 overflow-hidden flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className={`relative aspect-video bg-black flex items-center justify-center overflow-hidden ${FOCUS_RING}`}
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
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[9px] font-bold uppercase">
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
                                className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-[#041000] border border-white/15 text-[11px] text-white"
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
                                className="px-1.5 py-0.5 rounded bg-[#D8FF3D] text-[#071801] text-[10px] font-extrabold"
                              >
                                OK
                              </button>
                            </div>
                          ) : (
                            <div className="text-[11px] font-semibold truncate" title={item.filename}>
                              {item.filename}
                            </div>
                          )}
                          <div className="flex items-center justify-between text-[10px] text-[#8B98B0]">
                            <span>{formatBytesShort(item.sizeBytes)}</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingFile(item.filename);
                                  setRenameDraft(item.filename.replace(/\.[^.]+$/, ''));
                                }}
                                className="px-1.5 py-0.5 rounded bg-white/8 hover:bg-white/16 text-[#CBD5E1]"
                              >
                                Nama
                              </button>
                              <button
                                type="button"
                                onClick={() => window.api.captureReveal(item.filename)}
                                className="px-1.5 py-0.5 rounded bg-white/8 hover:bg-white/16 text-[#CBD5E1]"
                              >
                                Cek
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await window.api.captureDelete(item.filename);
                                  refreshCaptures();
                                }}
                                className="p-0.5 rounded bg-rose-500/15 hover:bg-rose-500/30 text-rose-300"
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

            {activeTab === 'perf' && (
              <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#93C5FD]">
                    Telemetri Real-Time (Non-Injeksi)
                  </span>
                  <button
                    type="button"
                    onClick={() => togglePin('performance')}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition ${FOCUS_RING} ${
                      pinned.performance
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                        : 'bg-white/8 hover:bg-white/14 border-white/12 text-[#CBD5E1]'
                    }`}
                  >
                    {pinned.performance ? 'HUD Di-Pin ✓' : 'Pin HUD'}
                  </button>
                </div>

                {/* 2x2 KPI Bento Cards */}
                  <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-[10px] bg-[#0D2405]/70 border border-white/10 border-l-[3px] border-l-[#D8FF3D]">
                    <div className="unr-kicker text-[7px] text-[#DCEBD2]/65">CPU</div>
                    <div className="unr-terminal text-[22px] leading-tight text-[#D8FF3D] tabular-nums">
                      {perf?.cpuPercent ?? '--'}%
                    </div>
                    <Sparkline values={perfHistory.cpu} color="#D8FF3D" />
                  </div>
                  <div className="p-3 rounded-[10px] bg-[#0D2405]/70 border border-white/10 border-l-[3px] border-l-[#2FA8FF]">
                    <div className="unr-kicker text-[7px] text-[#DCEBD2]/65">GPU &amp; SUHU</div>
                    <div className="unr-terminal text-[22px] leading-tight text-[#2FA8FF] tabular-nums truncate">
                      {perf?.gpuPercent != null ? `${perf.gpuPercent}%` : 'N/A'}
                      {perf?.gpuTempC != null ? ` · ${perf.gpuTempC}°C` : ''}
                    </div>
                    <Sparkline values={perfHistory.gpu} color="#2FA8FF" />
                  </div>
                  <div className="p-3 rounded-[10px] bg-[#0D2405]/70 border border-white/10 border-l-[3px] border-l-[#884CFA]">
                    <div className="unr-kicker text-[7px] text-[#DCEBD2]/65">RAM &amp; VRAM</div>
                    <div className="unr-terminal text-[20px] leading-tight text-[#D7C2FF] tabular-nums">
                      {perf ? `${perf.ramUsedGb}/${perf.ramTotalGb} GB` : '--'}
                    </div>
                    <div className="unr-terminal text-[15px] text-[#DCEBD2]/65">
                      VRAM: {perf?.vramUsedGb != null ? `${perf.vramUsedGb}/${perf.vramTotalGb}G` : 'N/A'}
                    </div>
                    <Sparkline values={perfHistory.ram} color="#884CFA" />
                  </div>
                  <div className="p-3 rounded-[10px] bg-[#0D2405]/70 border border-white/10 border-l-[3px] border-l-[#FFB020]">
                    <div className="unr-kicker text-[7px] text-[#DCEBD2]/65">FPS (DWM)</div>
                    <div className="unr-terminal text-[22px] leading-tight text-[#FFB020] tabular-nums">
                      {perf?.fps != null ? `${perf.fps} FPS` : perf?.refreshHz ? `${perf.refreshHz}Hz` : '--'}
                    </div>
                    <div className="unr-terminal text-[15px] text-[#DCEBD2]/65">
                      {perf?.frameTimeMs != null ? `${perf.frameTimeMs} ms` : 'Anti-cheat safe'}
                    </div>
                    <Sparkline values={perfHistory.fps} color="#FFB020" max={Math.max(120, perf?.refreshHz || 144)} />
                  </div>
                </div>

                {/* Background Processes */}
                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#A6B0C3]">
                      Proses Pemakan RAM
                    </span>
                    <button
                      type="button"
                      disabled={procLoading}
                      onClick={refreshProcesses}
                      className={`text-[11px] font-semibold text-[#7AB0FF] hover:underline ${FOCUS_RING}`}
                    >
                      {procLoading ? 'Memuat...' : 'Segarkan'}
                    </button>
                  </div>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto gamebar-scroll pr-1">
                    {processes.map((proc) => (
                      <div
                        key={proc.pid}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/8 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold truncate text-[11px]">{proc.name}.exe</div>
                          <div className="text-[10px] font-mono text-[#8B98B0]">
                            {proc.ramMb} MB &bull; CPU {proc.cpuSec}s
                          </div>
                        </div>
                        {proc.protected ? (
                          <span className="px-2 py-0.5 rounded-lg bg-white/6 text-[10px] text-[#64748B] shrink-0">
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
                            className={`px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/35 text-[10px] font-semibold text-rose-200 shrink-0 ${FOCUS_RING}`}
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

            {activeTab === 'system' && (
              <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#93C5FD]">
                    Kecerahan &amp; Power Plan
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span>Kecerahan Layar</span>
                      <span className="font-mono text-[#7AB0FF]">
                        {sysSettings.brightness?.supported ? `${sysSettings.brightness.level}%` : 'Monitor Eksternal'}
                      </span>
                    </div>
                    {sysSettings.brightness?.supported ? (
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
                        className={`w-full gamebar-slider ${FOCUS_RING}`}
                      />
                    ) : (
                      <p className="text-[11px] text-[#8B98B0]">
                        Monitor desktop ini tidak mengekspos kontrol kecerahan WMI/DDC.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-semibold text-[#CBD5E1]">Windows Power Plan</div>
                    {sysSettings.powerPlans.map((plan) => (
                      <button
                        key={plan.guid}
                        type="button"
                        onClick={async () => {
                          const res = await window.api.gameBarSetPowerPlan(plan.guid);
                          if (res?.ok) setSysSettings((p) => ({ ...p, powerPlans: res.powerPlans }));
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-medium transition ${FOCUS_RING} ${
                          plan.active
                            ? 'bg-[#D8FF3D]/20 border-[#D8FF3D] text-white'
                            : 'bg-black/25 border-white/10 text-[#DCEBD2] hover:bg-white/10'
                        }`}
                      >
                        <span className="truncate">{plan.name}</span>
                        {plan.active && <span className="text-[10px] font-bold text-[#D8FF3D]">AKTIF</span>}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#34D399]">
                    Mode Fokus &amp; Display
                  </div>

                  <label className="flex items-center justify-between p-2.5 rounded-xl bg-black/25 border border-white/8 cursor-pointer gap-2">
                    <div>
                      <div className="text-xs font-bold">Do Not Disturb</div>
                      <div className="text-[10px] text-[#8B98B0]">Matikan toast notifikasi Windows</div>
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

                  <label className="flex items-center justify-between p-2.5 rounded-xl bg-black/25 border border-white/8 cursor-pointer gap-2">
                    <div>
                      <div className="text-xs font-bold">Windows Game Mode</div>
                      <div className="text-[10px] text-[#8B98B0]">Prioritaskan proses game aktif</div>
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

                  {sysSettings.display && (
                    <div className="p-2.5 rounded-xl bg-black/25 border border-white/8 text-[11px] font-mono text-[#A6B0C3]">
                      {sysSettings.display.width}×{sysSettings.display.height} @ {sysSettings.display.refreshRateHz}Hz
                      {' '}• {Math.round((sysSettings.display.scaleFactor || 1) * 100)}%
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      window.api.gameBarOpenMainLauncher({ enterBigPicture: false });
                      window.api.overlayOpenSettings();
                    }}
                    className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold ${FOCUS_RING}`}
                  >
                    <SettingsIcon className="w-3.5 h-3.5" />
                    Pengaturan Lengkap Launcher
                  </button>
                </section>
              </div>
            )}

            {activeTab === 'ai' && (
              <div className="flex-1 min-h-0 flex">
                <AiCompanionDrawer
                  open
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
            )}

            {activeTab === 'map' && state.open && (
              <div className="flex-1 min-h-0 flex">
                <InteractiveMapPanel
                  compact
                  gameId={state.activeGame?.id || 'global'}
                  gameName={state.activeGame?.name || 'Umum'}
                  pinnedMiniMap={Boolean(pinned.minimap)}
                  onTogglePinMiniMap={() => togglePin('minimap')}
                  onAskAiFindMap={(name, intent) => {
                    setAiPrompt(
                      intent === 'native'
                        ? `Scan folder instalasi/save game "${name}" menggunakan tool scan_game_files / read_file atau REA untuk mengekstrak koordinat marker/peta lokal, lalu susun blok gc-action save_native_map_pack agar launcher dapat merakit Peta Native offline.`
                        : `Carikan URL peta interaktif web terbaik yang gratis untuk game "${name}" menggunakan search_game_wiki bila perlu, lalu sertakan blok gc-action set_game_map agar saya bisa langsung simpan.`
                    );
                    setActiveTab('ai');
                  }}
                />
              </div>
            )}

            {activeTab === 'notes' && (
              <div className="flex-1 overflow-y-auto gamebar-scroll p-3.5 space-y-3">
                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#93C5FD]">
                      Timer &amp; Pengingat Istirahat
                    </span>
                    <button
                      type="button"
                      onClick={() => togglePin('clock')}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border ${FOCUS_RING} ${
                        pinned.clock
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                          : 'bg-white/8 border-white/12 text-[#CBD5E1]'
                      }`}
                    >
                      {pinned.clock ? 'Di-Pin ✓' : 'Pin'}
                    </button>
                  </div>
                  <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-black/30 border border-white/8">
                    <span className="text-xs text-[#8B98B0]">Durasi Sesi</span>
                    <span className="text-xl font-bold font-mono text-[#F3F5F9] tabular-nums">
                      {formatDurationClock(sessionSec)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#CBD5E1]">Pengingat</span>
                    <select
                      value={String(state.settings?.breakReminderMinutes || 0)}
                      onChange={async (e) => {
                        const updated = await window.api.gameBarUpdateHudConfig({
                          breakReminderMinutes: Number(e.target.value),
                        });
                        if (updated) setState((p) => ({ ...p, settings: updated }));
                      }}
                      className={`px-2.5 py-1.5 rounded-xl bg-[#041000] border border-white/15 text-xs text-white ${FOCUS_RING}`}
                    >
                      <option value="0">Nonaktif</option>
                      <option value="30">Tiap 30 menit</option>
                      <option value="45">Tiap 45 menit</option>
                      <option value="60">Tiap 60 menit</option>
                      <option value="90">Tiap 90 menit</option>
                    </select>
                  </div>
                </section>

                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#34D399] truncate">
                      Catatan: {state.activeGame?.name || 'Umum'}
                    </span>
                    <button
                      type="button"
                      onClick={() => togglePin('notes')}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold border ${FOCUS_RING} ${
                        pinned.notes
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                          : 'bg-white/8 border-white/12 text-[#CBD5E1]'
                      }`}
                    >
                      {pinned.notes ? 'Di-Pin ✓' : 'Pin'}
                    </button>
                  </div>

                  <textarea
                    rows={4}
                    value={notes.text || ''}
                    onChange={(e) => persistNotes({ ...notes, text: e.target.value })}
                    placeholder="Kode brankas, build, puzzle, atau progress quest..."
                    className="w-full px-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white placeholder-[#DCEBD2]/45 focus:outline-none focus:border-[#D8FF3D] resize-none"
                  />

                  <div className="flex gap-1.5">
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
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl bg-[#041000] border border-white/12 text-xs text-white"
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
                      className={`px-3 py-1.5 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] ${FOCUS_RING}`}
                    >
                      +
                    </button>
                  </div>

                  <div className="space-y-1.5 max-h-40 overflow-y-auto gamebar-scroll">
                    {(notes.checklist || []).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-black/25 border border-white/8 text-xs"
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
                            className="accent-[#34D399]"
                          />
                          <span className={item.done ? 'line-through text-[#64748B] truncate' : 'truncate'}>
                            {item.text}
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const nextList = notes.checklist.filter((c) => c.id !== item.id);
                            persistNotes({ ...notes, checklist: nextList });
                          }}
                          className="text-[#8B98B0] hover:text-rose-300 px-1"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                </section>

                {/* Per-Game Lore Archive */}
                <section className="p-3.5 rounded-2xl bg-white/[0.04] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-[#C7A6FF]">
                      Arsip Bacaan / Lore ({loreEntries.length})
                    </span>
                    <span className="font-mono text-[9.5px] text-[#D8FF3D]">Ctrl+Shift+B</span>
                  </div>
                  {loreEntries.length === 0 ? (
                    <div className="text-[11px] text-[#8B98B0]">
                      Belum ada buku/surat tersimpan. Tekan <code className="text-[#D8FF3D]">Ctrl+Shift+B</code> di depan surat/buku game untuk mencari &amp; menerjemahkan utuh otomatis.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto gamebar-scroll">
                      {loreEntries.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => setReaderLoreEntry(entry)}
                          className={`w-full text-left px-2.5 py-2 rounded-lg bg-black/30 hover:bg-[#884CFA]/18 border border-white/10 hover:border-[#884CFA]/55 transition ${FOCUS_RING}`}
                        >
                          <div className="text-xs font-semibold text-white truncate">{entry.title}</div>
                          <div className="text-[10px] text-[#8B98B0] truncate mt-0.5">
                            {entry.summary || entry.content.replace(/^#+\s*/gm, '').slice(0, 80)}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </main>
          <LoreReaderModal
            entry={readerLoreEntry}
            onClose={() => setReaderLoreEntry(null)}
            onDelete={async (entry) => {
              await window.api.loreDelete({ gameId: notesKey, entryId: entry.id });
              setReaderLoreEntry(null);
            }}
          />

          {/* Bottom Hint & Hotkey Cheat-Sheet Bar */}
          <footer className="px-3.5 py-2 border-t border-[#D8FF3D]/16 bg-[#041000]/82 flex items-center justify-between gap-2 text-[10px] text-[#DCEBD2]/75 shrink-0 flex-wrap">
            {focusZone === 'rail' ? (
              <span>
                <span className="unr-kicker text-[6.5px] text-[#D8FF3D]">↑/↓ · LB/RB</span> Tab &bull;{' '}
                <span className="unr-kicker text-[6.5px] text-[#D8FF3D]">A/→</span> Masuk &bull;{' '}
                <span className="unr-kicker text-[6.5px] text-[#D8FF3D]">B</span> Tutup
              </span>
            ) : (
              <span>
                <span className="unr-kicker text-[6.5px] text-[#D8FF3D]">D-Pad 2D</span> Navigasi &bull;{' '}
                <span className="unr-kicker text-[6.5px] text-[#D8FF3D]">A</span> Pilih &bull;{' '}
                <span className="unr-kicker text-[6.5px] text-[#D8FF3D]">B</span> Rail
              </span>
            )}
            <span className="hidden md:inline font-mono text-[9.5px] text-[#DCEBD2]/55">
              CTRL+SHIFT: [O] Bar · [A] AI · [T] Translate · [B] Lore · [M] Peta
            </span>
          </footer>
        </div>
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
                className="p-1 rounded-lg hover:bg-white/10"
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
          <div className={`unr-kicker text-[7.5px] ${toast.ok ? 'text-[#D8FF3D]' : 'text-[#FF3B3B]'}`}>{toast.title}</div>
          {toast.message && <div className="text-[11px] text-[#DCEBD2] mt-1">{toast.message}</div>}
        </div>
      )}
    </div>
  );
}
