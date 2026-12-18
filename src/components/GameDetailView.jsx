import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import QRCode from 'qrcode';
import {
  ChevronLeftIcon,
  CloseIcon,
  CpuIcon,
  EditIcon,
  FolderIcon,
  MapIcon,
  MoreHorizontalIcon,
  NoteIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  ShieldIcon,
  SmartphoneIcon,
  SparklesIcon,
  StarIcon,
  TrashIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons.jsx';
import { GameCover } from './GameCover.jsx';
import { KineticImpactSparks } from './KineticImpactSparks.jsx';
import { InteractiveMapPanel } from './InteractiveMapPanel.jsx';
import { LoreReaderModal } from './LoreReaderModal.jsx';
import { TrailerBackdrop } from './TrailerBackdrop.jsx';
import { WebGLAuroraCanvas } from './WebGLAuroraCanvas.jsx';
import { findNextSpatialTarget } from '../hooks/useSpatialNav.js';
import {
  formatLastPlayed,
  formatPlaytime,
  isLikelyOnlineGame,
  sourceBadgeClasses,
  sourceDisplayName,
} from '../utils/format.js';

const DETAIL_TABS = [
  { id: 'overview', kicker: '01 //', label: 'Ikhtisar & Media' },
  { id: 'journal', kicker: '02 //', label: 'Jurnal & Lore Codex' },
  { id: 'system', kicker: '03 //', label: 'Optimasi & Sistem' },
  { id: 'mods', kicker: '04 //', label: 'Mods & Port' },
];

export function GameDetailView({
  game,
  isRunning,
  anyGameRunning = false,
  isSuspended = false,
  themePreset = 'unrendered',
  ambientPalette,
  autoPlayTrailers = true,
  inputMode = 'pointer',
  focusedActionIndex = 0,
  showFocusRing = false,
  refreshingMeta = false,
  onTrailerAudioActive,
  onBack,
  onLaunch,
  onToggleFavorite,
  onOpenFolder,
  onEdit,
  onRefreshMetadata,
  onDelete,
  onOpenOptimizer,
  aiEnabled = false,
  onAskAi,
  onAskAiPrompt,
  onOpenMap,
  autoOpenMapSignal = 0,
  onToggleAiOverlay,
  onToggleLiveStateReader,
  crashReport = null,
  onCrashReportFound,
  onDiagnoseCrash,
  onDismissCrash,
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [launchSparkSeq, setLaunchSparkSeq] = useState(0);
  const [activeTab, setActiveTab] = useState('overview');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(null);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerPaused, setTrailerPaused] = useState(false);
  const [videoState, setVideoState] = useState({ ready: false, playing: false });
  const [safetyVerdict, setSafetyVerdict] = useState(null);
  const [liveState, setLiveState] = useState(null);
  const [liveStateLoading, setLiveStateLoading] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(null);
  const [analysisNotice, setAnalysisNotice] = useState('');
  const [recapData, setRecapData] = useState(null);
  const [daysSincePlayed, setDaysSincePlayed] = useState(null);
  const [recapLoading, setRecapLoading] = useState(false);
  const [recapError, setRecapError] = useState('');
  const [localCrashReport, setLocalCrashReport] = useState(null);
  const [crashCheckMsg, setCrashCheckMsg] = useState('');
  const [checkingCrash, setCheckingCrash] = useState(false);
  const [loreEntries, setLoreEntries] = useState([]);
  const [readerLoreEntry, setReaderLoreEntry] = useState(null);
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [notes, setNotes] = useState({ text: '', checklist: [] });
  const [newCheckText, setNewCheckText] = useState('');
  const [mobileStatus, setMobileStatus] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [enablingMobile, setEnablingMobile] = useState(false);
  const [portManifest, setPortManifest] = useState(null);
  const [portVersions, setPortVersions] = useState([]);
  const [installedMods, setInstalledMods] = useState([]);
  const [modConflicts, setModConflicts] = useState([]);
  const [remoteProvider, setRemoteProvider] = useState('gamebanana');
  const [remoteQuery, setRemoteQuery] = useState('');
  const [remoteMods, setRemoteMods] = useState([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [modsFeedback, setModsFeedback] = useState('');
  const [runtimeStatus, setRuntimeStatus] = useState(null);
  const [runtimeLoading, setRuntimeLoading] = useState(false);
  const [installingRuntimes, setInstallingRuntimes] = useState(false);
  const [saveBackups, setSaveBackups] = useState([]);
  const detailRootRef = useRef(null);
  const modsRefreshSeqRef = useRef(0);

  const isOnlineGame = game ? isLikelyOnlineGame(game) : false;
  const safetyAllowed = safetyVerdict ? Boolean(safetyVerdict.allowed) : !isOnlineGame;
  const liveStateActive = Boolean(game && safetyAllowed && game.liveStateReaderEnabled);

  useEffect(() => {
    setLogoFailed(false);
    setLightboxIdx(null);
    setTrailerPaused(false);
  }, [game?.id, game?.logo]);

  useEffect(() => {
    setActiveTab('overview');
    setMoreMenuOpen(false);
    setMapModalOpen(false);
  }, [game?.id]);

  const refreshModsAndPortData = useCallback(async () => {
    if (!game?.installDir) return;
    const seq = ++modsRefreshSeqRef.current;
    const installDir = game.installDir;

    setRuntimeLoading(true);
    window.api.checkGameRuntimes?.(installDir)
      .then((rts) => {
        if (modsRefreshSeqRef.current === seq) {
          setRuntimeStatus(rts || null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (modsRefreshSeqRef.current === seq) {
          setRuntimeLoading(false);
        }
      });

    const [mf, vers, mods, bks] = await Promise.all([
      window.api.getDecompPortManifest?.(installDir),
      window.api.listDecompVersions?.(installDir),
      window.api.listGameMods?.({ installDir }),
      window.api.listSaveBackups?.(installDir),
    ]);
    if (modsRefreshSeqRef.current !== seq) return;
    setPortManifest(mf || null);
    setPortVersions(Array.isArray(vers) ? vers : []);
    setInstalledMods(Array.isArray(mods) ? mods : []);
    setSaveBackups(Array.isArray(bks) ? bks : []);
  }, [game?.installDir]);

  useEffect(() => {
    if (activeTab !== 'mods' || !game?.installDir) return;
    refreshModsAndPortData();
  }, [activeTab, game?.installDir, refreshModsAndPortData]);

  useEffect(() => {
    if (!game?.id) {
      setSafetyVerdict(null);
      return undefined;
    }
    let alive = true;
    window.api
      .evaluateGameSafety(game.id)
      .then((res) => {
        if (alive && res?.ok && res.verdict) {
          setSafetyVerdict(res.verdict);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [game?.id, game?.installDir, game?.path, game?.metadata?.storeSignals]);

  useEffect(() => {
    onTrailerAudioActive?.(Boolean(videoState.playing && !trailerMuted && !anyGameRunning && !isSuspended));
    return () => onTrailerAudioActive?.(false);
  }, [videoState.playing, trailerMuted, anyGameRunning, isSuspended, onTrailerAudioActive]);

  useEffect(() => {
    if (lightboxIdx === null) return undefined;
    const onKey = (e) => {
      const shots = game?.metadata?.screenshots || [];
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLightboxIdx(null);
      } else if (e.key === 'ArrowRight' && shots.length > 0) {
        setLightboxIdx((i) => (i + 1) % shots.length);
      } else if (e.key === 'ArrowLeft' && shots.length > 0) {
        setLightboxIdx((i) => (i - 1 + shots.length) % shots.length);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [lightboxIdx, game]);

  useEffect(() => {
    setAnalysisProgress(null);
    setAnalysisNotice('');
    setRecapData(null);
    setDaysSincePlayed(null);
    setRecapError('');
    setLocalCrashReport(null);
    setCrashCheckMsg('');
    setNotes({ text: '', checklist: [] });
    if (!game?.id) return undefined;
    let alive = true;
    window.api
      .aiGetCachedRecap(game.id)
      .then((res) => {
        if (!alive || !res?.ok) return;
        setRecapData(res.recap || null);
        setDaysSincePlayed(typeof res.daysSincePlayed === 'number' ? res.daysSincePlayed : null);
      })
      .catch(() => {});
    window.api
      .getLastCrashReport(game.id)
      .then((res) => {
        if (!alive || !res?.ok || !res.report) return;
        setLocalCrashReport(res.report);
      })
      .catch(() => {});
    window.api
      .loreList?.(game.id)
      .then((list) => {
        if (alive && Array.isArray(list)) setLoreEntries(list);
      })
      .catch(() => {});
    window.api
      .notesLoad?.(game.id)
      .then((loaded) => {
        if (alive && loaded) {
          setNotes({
            text: loaded.text || '',
            checklist: Array.isArray(loaded.checklist) ? loaded.checklist : [],
          });
        }
      })
      .catch(() => {});
    const unsubLore = window.api.onLoreArchiveUpdated?.((payload) => {
      if (!alive || !Array.isArray(payload?.entries)) return;
      if (payload.gameId === game.id) {
        setLoreEntries(payload.entries);
      }
    });
    const unsubNotes = window.api.onNotesUpdated?.((payload) => {
      if (!alive || !payload?.notes) return;
      if (payload.gameId === game.id) {
        setNotes({
          text: payload.notes.text || '',
          checklist: Array.isArray(payload.notes.checklist) ? payload.notes.checklist : [],
        });
      }
    });
    return () => {
      alive = false;
      unsubLore?.();
      unsubNotes?.();
    };
  }, [game?.id]);

  // Mobile Companion QR Handoff state when viewing Journal & Lore tab
  const refreshMobileQr = useCallback(async () => {
    if (!game?.id || !window.api?.mobileGetStatus) return;
    try {
      const st = await window.api.mobileGetStatus();
      setMobileStatus(st || null);
      if (st?.running && st?.recommendedUrl) {
        const handoffUrl = `${st.recommendedUrl}&tab=lore&gameId=${encodeURIComponent(game.id)}`;
        const url = await QRCode.toDataURL(handoffUrl, {
          width: 176,
          margin: 1,
          color: { dark: '#071801', light: '#D8FF3D' },
        });
        setQrDataUrl(url);
      } else {
        setQrDataUrl('');
      }
    } catch {
      setQrDataUrl('');
    }
  }, [game?.id]);

  useEffect(() => {
    if (activeTab !== 'journal') return undefined;
    refreshMobileQr();
    const unsub = window.api.onMobileStatusChanged?.(() => {
      refreshMobileQr();
    });
    return () => unsub?.();
  }, [activeTab, refreshMobileQr]);

  useEffect(() => {
    if (autoOpenMapSignal > 0 && game?.id) {
      setMapModalOpen(true);
    }
  }, [autoOpenMapSignal, game?.id]);

  useEffect(() => {
    const unsub = window.api.onStateAnalysisProgress((ev) => {
      if (!ev || ev.gameId !== game?.id) return;
      if (ev.stage === 'done') {
        setAnalysisProgress(null);
        setLiveStateLoading(false);
        if (ev.ok && ev.state) {
          setLiveState(ev.state);
        }
      } else if (ev.stage === 'error') {
        setAnalysisProgress(null);
        setLiveStateLoading(false);
        if (ev.error) {
          setLiveState({ ok: false, error: ev.error });
        }
      } else {
        setAnalysisProgress(ev);
      }
    });
    return unsub;
  }, [game?.id]);

  useEffect(() => {
    if (!game?.id || !liveStateActive) {
      setLiveState(null);
      return undefined;
    }
    let alive = true;
    setLiveStateLoading(true);
    window.api
      .readGameLiveState(game.id)
      .then((res) => {
        if (!alive) return;
        setLiveState(res?.ok ? res.state : { ok: false, error: res?.error || '' });
      })
      .catch(() => {
        if (alive) setLiveState(null);
      })
      .finally(() => {
        if (alive) setLiveStateLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [game?.id, liveStateActive]);

  // 2D Spatial Navigation + LB/RB sub-tab switching inside Game Detail
  useEffect(() => {
    const onDetailNav = (e) => {
      const action = e?.detail?.action;
      if (!action || mapModalOpen || readerLoreEntry || lightboxIdx !== null) return;
      if (action === 'prevTab' || action === 'nextTab') {
        setActiveTab((cur) => {
          const idx = DETAIL_TABS.findIndex((t) => t.id === cur);
          const next =
            action === 'nextTab'
              ? (idx + 1) % DETAIL_TABS.length
              : (idx - 1 + DETAIL_TABS.length) % DETAIL_TABS.length;
          return DETAIL_TABS[next].id;
        });
        return;
      }
      const root = detailRootRef.current;
      if (!root) return;
      if (action === 'up' || action === 'down' || action === 'left' || action === 'right') {
        const activeEl = document.activeElement;
        const target = findNextSpatialTarget(
          root,
          root.contains(activeEl) ? activeEl : null,
          action,
          '[data-nav-item]:not([disabled])'
        );
        if (target) {
          target.focus();
          target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        }
        return;
      }
      if (action === 'confirm') {
        const activeEl = document.activeElement;
        if (activeEl && root.contains(activeEl) && typeof activeEl.click === 'function') {
          activeEl.click();
        } else if (game?.id) {
          onLaunch?.(game.id);
        }
      }
    };

    const onWindowClick = () => setMoreMenuOpen(false);
    window.addEventListener('gc-detail-nav', onDetailNav);
    window.addEventListener('click', onWindowClick);
    return () => {
      window.removeEventListener('gc-detail-nav', onDetailNav);
      window.removeEventListener('click', onWindowClick);
    };
  }, [game?.id, lightboxIdx, mapModalOpen, onLaunch, readerLoreEntry]);

  // Auto-focus primary CTA when opening Detail view with gamepad or keyboard
  useEffect(() => {
    if (inputMode === 'pointer' || !game?.id) return undefined;
    const rafId = requestAnimationFrame(() => {
      const root = detailRootRef.current;
      if (!root) return;
      if (root.contains(document.activeElement)) return;
      const target =
        root.querySelector('[data-nav-item][data-detail-primary="true"]:not([disabled])') ||
        root.querySelector('[data-nav-item]:not([disabled])');
      target?.focus?.({ preventScroll: true });
    });
    return () => cancelAnimationFrame(rafId);
  }, [game?.id, inputMode]);

  if (!game) return null;

  const genres = game.metadata?.genres || [];
  const screenshots = game.metadata?.screenshots || [];
  const trailerUrl = game.metadata?.trailerUrl || '';
  const showLogo = Boolean(game.logo) && !logoFailed;
  const lockReasonText = safetyVerdict?.reasons?.join(' • ') || 'Game online atau memiliki anti-cheat';
  const activeCrashReport = crashReport || localCrashReport;
  const journalCount = (notes.checklist?.length || 0) + loreEntries.length;

  const persistNotes = (nextNotes) => {
    setNotes(nextNotes);
    window.api.notesSave?.({ gameId: game.id, notes: nextNotes });
  };

  const handleOpenMapClick = () => {
    if (onOpenMap) onOpenMap(game);
    else setMapModalOpen(true);
  };

  const handleEnableMobileBridge = async () => {
    if (!window.api?.mobileSetConfig || enablingMobile) return;
    setEnablingMobile(true);
    try {
      await window.api.mobileSetConfig({ enabled: true });
      await refreshMobileQr();
    } finally {
      setEnablingMobile(false);
    }
  };

  return (
    <motion.div
      ref={detailRootRef}
      data-input-mode={inputMode}
      data-theme={themePreset}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
      className="relative h-full overflow-y-auto bg-[var(--theme-bg)]"
    >
      {/* Full-Bleed Live Video / Hero Backdrop */}
      <div className="relative w-full h-[52vh] min-h-[340px] max-h-[480px] overflow-hidden border-b border-[#D8FF3D]/14">
        <TrailerBackdrop
          game={game}
          trailerUrl={trailerUrl}
          enabled={autoPlayTrailers && lightboxIdx === null}
          muted={trailerMuted}
          paused={isRunning || anyGameRunning || isSuspended || trailerPaused}
          onVideoStateChange={setVideoState}
        />

        <div className="absolute inset-0 pointer-events-none">
          <WebGLAuroraCanvas
            primaryRgb={ambientPalette?.primary}
            secondaryRgb={ambientPalette?.secondary}
            themePreset={themePreset}
            pulseKey={game.id}
            paused={isRunning || anyGameRunning || isSuspended || videoState.playing}
          />
          <div className="unr-bayer-dither absolute inset-0" />
          {themePreset === 'cyber-deck' && <div className="cyber-grid-overlay absolute inset-0" />}
        </div>

        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 22% 78%, rgba(216, 255, 61, 0.14) 0%, rgba(136, 76, 250, 0.10) 36%, transparent 62%)',
          }}
        />
        <div className="cinema-grain absolute inset-0" />
        <div className="theme-hero-scrim-v absolute inset-0" />
        <div className="theme-hero-scrim-h absolute inset-0" />

        {/* Floating Top Controls (Clean Icon-Only Back Button) */}
        <div className="absolute top-16 left-7 right-7 flex items-center justify-between z-20">
          <button
            data-nav-item="true"
            onClick={onBack}
            aria-label="Kembali"
            title="Kembali (ESC)"
            className="w-9 h-9 rounded-[10px] inline-flex items-center justify-center bg-[#071801]/90 border border-white/16 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] text-white hover:border-[#D8FF3D] hover:text-[#D8FF3D] transition"
          >
            <ChevronLeftIcon className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2">
            {trailerUrl && autoPlayTrailers && (
              <div className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full bg-[#071801]/90 border border-[#D8FF3D]/45">
                {videoState.playing && (
                  <span className="inline-flex items-center gap-1.5 unr-kicker text-[7px] text-[#D8FF3D] px-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                    TRAILER HD
                  </span>
                )}
                <button
                  onClick={() => setTrailerMuted((m) => !m)}
                  className="p-1 rounded-full text-white hover:bg-white/12"
                  title={trailerMuted ? 'Nyalakan suara trailer' : 'Bisukan trailer'}
                >
                  {trailerMuted ? <VolumeOffIcon className="w-3.5 h-3.5" /> : <VolumeOnIcon className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={() => setTrailerPaused((p) => !p)}
                  className="p-1 rounded-full text-white hover:bg-white/12"
                  title={trailerPaused ? 'Putar trailer' : 'Jeda trailer'}
                >
                  {trailerPaused ? <PlayIcon className="w-3.5 h-3.5" /> : <PauseIcon className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}

            <span className={`px-2.5 py-1 rounded-[7px] unr-kicker text-[7.5px] uppercase bg-[rgba(var(--theme-bg-rgb),0.88)] border ${sourceBadgeClasses(game.source)}`}>
              {sourceDisplayName(game.source)}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content Overlapping Hero Seamlessly */}
      <div className="relative z-10 -mt-48 px-7 pb-16 max-w-6xl mx-auto">
        <div className="flex flex-col md:flex-row gap-7 items-end md:items-start">
          {/* Floating Poster with Lime Dual Signature Border */}
          <motion.div
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            className="w-44 shrink-0 aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#D8FF3D] shadow-[4px_4px_0_#D8FF3D,0_20px_48px_rgba(0,0,0,0.8)] bg-[#0D2405]"
          >
            <GameCover game={game} variant="cover" />
          </motion.div>

          <div className="flex-1 min-w-0 pt-2">
            {/* Badges */}
            <div className="flex flex-wrap items-center gap-2 mb-2.5">
              {isRunning && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[7px] unr-kicker text-[7.5px] bg-[#12340A]/90 text-[#D8FF3D] border border-[#D8FF3D]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                  PLAYING
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-[7px] unr-kicker text-[7.5px] bg-[#12340A]/85 text-white border border-[#D8FF3D]/70">
                {safetyAllowed ? 'OFFLINE SAFE' : 'ONLINE / ANTI-CHEAT'}
              </span>
              {game.metadata?.released ? (
                <span className="px-2.5 py-0.5 rounded-[7px] text-xs font-semibold bg-[#0D2405]/80 border border-white/10 text-[#DCEBD2]/75">
                  Rilis {game.metadata.released}
                </span>
              ) : null}
            </div>

            {/* Official Transparent PNG Logo or Hero Title */}
            {showLogo ? (
              <div className="mb-3.5">
                <img
                  src={game.logo}
                  alt={game.name}
                  onError={() => setLogoFailed(true)}
                  className="max-h-24 max-w-md object-contain drop-shadow-[0_14px_34px_rgba(0,0,0,0.95)]"
                />
                <div className="text-xs font-medium text-[#DCEBD2]/65 mt-1.5">{game.name}</div>
              </div>
            ) : (
              <h1 className="unr-hero-title text-4xl md:text-5xl uppercase text-white mb-3.5 break-words leading-[0.94]">
                {game.name}
              </h1>
            )}

            {/* Clean 3-CTA Primary Dock + Tactical Overflow */}
            <div className="flex flex-wrap items-center gap-2.5 mb-5">
              <div className="relative inline-flex">
                <KineticImpactSparks fireKey={launchSparkSeq} />
                <button
                  data-nav-item="true"
                  data-detail-primary="true"
                  onClick={() => {
                    setLaunchSparkSeq((n) => n + 1);
                    onLaunch(game.id);
                  }}
                  disabled={isRunning}
                  className={`relative z-10 inline-flex items-center gap-2 px-5 h-9 rounded-[9px] font-extrabold text-[13px] transition ${
                    isRunning
                      ? 'bg-[#D8FF3D]/20 text-[#D8FF3D] border border-[#D8FF3D]/55 cursor-default'
                      : 'bg-[#D8FF3D] text-[#071801] shadow-[0_8px_24px_rgba(216,255,61,0.28),3px_3px_0_#020800] hover:bg-[#E4FF75] hover:scale-[1.02]'
                  }`}
                >
                  <PlayIcon className="w-4 h-4" />
                  {isRunning ? 'Sedang Berjalan' : 'Mainkan Sekarang'}
                </button>
              </div>

              {safetyAllowed && (
                <>
                  {aiEnabled && (
                  <button
                    data-nav-item="true"
                    onClick={() => onAskAi?.(game)}
                    className="inline-flex items-center gap-2 px-4 h-9 rounded-[9px] bg-[#884CFA]/32 border border-[#884CFA] shadow-[0_8px_22px_rgba(136,76,250,0.26)] text-xs font-semibold text-white hover:bg-[#884CFA]/42 transition"
                  >
                    <SparklesIcon className="w-4 h-4 text-[#D7C2FF]" />
                    AI Companion
                  </button>
                  )}

                  <button
                    data-nav-item="true"
                    onClick={() => onOpenOptimizer?.(game)}
                    className="inline-flex items-center gap-2 px-4 h-9 rounded-[9px] bg-[#12340A]/90 border border-[#D8FF3D]/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] text-xs font-semibold text-white hover:border-[#D8FF3D] transition"
                  >
                    <CpuIcon className="w-4 h-4 text-[#D8FF3D]" />
                    {aiEnabled ? 'Smart Optimizer' : 'Config & Backup'}
                  </button>
                </>
              )}

              <button
                data-nav-item="true"
                type="button"
                onClick={handleOpenMapClick}
                className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-[9px] bg-[#12340A]/85 border border-[#2FA8FF]/55 text-xs font-semibold text-[#8FD2FF] hover:border-[#2FA8FF] transition"
                title="Buka Peta Interaktif Game (Ctrl+Shift+M)"
              >
                <MapIcon className="w-3.5 h-3.5" />
                Peta
              </button>

              <button
                data-nav-item="true"
                onClick={() => onToggleFavorite(game)}
                className={`w-9 h-9 inline-flex items-center justify-center rounded-[9px] bg-[#12340A]/80 border transition ${
                  game.favorite ? 'text-[#FFB020] border-[#FFB020]/60' : 'text-[#DCEBD2]/75 border-white/12 hover:text-[#D8FF3D] hover:border-[#D8FF3D]/55'
                }`}
                title={game.favorite ? 'Favorit' : 'Favoritkan'}
                aria-label="Favorit"
              >
                <StarIcon filled={game.favorite} className="w-4 h-4" />
              </button>

              <div className="relative">
                <button
                  data-nav-item="true"
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMoreMenuOpen((o) => !o);
                  }}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-[9px] bg-[#12340A]/80 border border-white/12 text-[#DCEBD2]/80 hover:text-[#D8FF3D] hover:border-[#D8FF3D]/55 transition"
                  title="Tindakan Lainnya"
                  aria-label="Tindakan Lainnya"
                >
                  <MoreHorizontalIcon className="w-4 h-4" />
                </button>

                <AnimatePresence>
                  {moreMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -4, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.96 }}
                      transition={{ duration: 0.14 }}
                      onClick={(e) => e.stopPropagation()}
                      className="unr-modal-panel absolute right-0 mt-2 w-56 py-1.5 z-50"
                    >
                      <span className="unr-corner unr-corner--tl" />
                      <span className="unr-corner unr-corner--tr" />
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onOpenFolder(game.id);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-white hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <FolderIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                        Buka Folder Instalasi
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onEdit(game);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-white hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <EditIcon className="w-3.5 h-3.5 text-[#2FA8FF]" />
                        Edit Game &amp; Cover
                      </button>
                      <button
                        type="button"
                        disabled={refreshingMeta}
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onRefreshMetadata(game.id);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-white hover:bg-[#12340A] flex items-center gap-2.5 disabled:opacity-50"
                      >
                        <RefreshIcon className={`w-3.5 h-3.5 text-[#D8FF3D] ${refreshingMeta ? 'animate-spin' : ''}`} />
                        {refreshingMeta ? 'Mengambil Metadata...' : 'Refresh Metadata'}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setMoreMenuOpen(false);
                          setActiveTab('system');
                          setCheckingCrash(true);
                          setCrashCheckMsg('');
                          try {
                            const rep = await window.api.checkGameCrashLogs(game.id);
                            if (rep?.hasLog) {
                              setLocalCrashReport(rep);
                              onCrashReportFound?.(rep);
                            } else {
                              setCrashCheckMsg(rep?.summary || 'Tidak ditemukan crash log terbaru.');
                            }
                          } finally {
                            setCheckingCrash(false);
                          }
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-white hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <ShieldIcon className="w-3.5 h-3.5 text-[#FFB020]" />
                        Cek Crash Log
                      </button>
                      <div className="my-1 border-t border-white/10" />
                      <button
                        type="button"
                        onClick={() => {
                          setMoreMenuOpen(false);
                          onDelete(game);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-[#FF8E8E] hover:bg-[#FF3B3B]/18 flex items-center gap-2.5"
                      >
                        <TrashIcon className="w-3.5 h-3.5" />
                        Hapus dari Library
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>

        {/* 3-Tab Editorial Hub Bar */}
        <div className="mt-6 mb-5 flex items-center justify-between gap-3 border-b border-white/10 pb-2.5 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {DETAIL_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  data-nav-item="true"
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative px-3.5 py-2 rounded-[9px] text-xs font-bold border transition flex items-center gap-2 ${
                    active
                      ? 'text-[#071801] border-[#D8FF3D]'
                      : 'bg-[#0D2405]/70 border-white/10 text-[#DCEBD2]/75 hover:text-white hover:border-[#D8FF3D]/45'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="detailEditorialTab"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-[8px] bg-[#D8FF3D] -z-10"
                    />
                  )}
                  <span className={`unr-kicker text-[7px] ${active ? 'text-[#071801]/75' : 'text-[#D8FF3D]'}`}>
                    {tab.kicker}
                  </span>
                  <span>{tab.label}</span>
                  {tab.id === 'journal' && journalCount > 0 && (
                    <span className={`px-1.5 py-0.2 rounded text-[10px] ${active ? 'bg-[#071801]/15 text-[#071801]' : 'bg-[#884CFA]/25 text-[#D7C2FF]'}`}>
                      {journalCount}
                    </span>
                  )}
                  {tab.id === 'system' && (liveStateActive || activeCrashReport) && (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        activeCrashReport ? 'bg-rose-400 animate-ping' : 'bg-emerald-400 animate-pulse'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>
          <span className="hidden sm:inline text-[11px] text-[#DCEBD2]/50">
            LB / RB untuk berpindah tab
          </span>
        </div>

        {/* TAB 01: IKHTISAR & MEDIA */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {activeCrashReport && (
              <div className="p-3.5 rounded-[10px] bg-rose-500/12 border border-rose-400/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="unr-kicker text-[8px] text-rose-300">{aiEnabled ? '// AI CRASH DOCTOR' : '// CRASH DOCTOR'}</span>
                      {activeCrashReport.logFileName && (
                        <span className="px-2 py-0.5 rounded bg-black/40 border border-white/10 font-mono text-[10px] text-[#DCEBD2]">
                          {activeCrashReport.logFileName}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-white mt-1">{activeCrashReport.summary}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {activeCrashReport.missingRuntimes?.length > 0 && (
                      <button
                        type="button"
                        disabled={installingRuntimes}
                        onClick={async () => {
                          setInstallingRuntimes(true);
                          await window.api.installWindowsRuntimes?.(
                            activeCrashReport.missingRuntimes.map((r) => r.id)
                          );
                          setInstallingRuntimes(false);
                          refreshModsAndPortData();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-400 hover:bg-rose-300 text-[11px] font-extrabold text-[#071801] transition disabled:opacity-50"
                      >
                        {installingRuntimes
                          ? 'Memasang Runtime...'
                          : `Pasang ${activeCrashReport.missingRuntimes.length} Runtime Kurang`}
                      </button>
                    )}
                    {aiEnabled && (
                    <button
                      data-nav-item="true"
                      type="button"
                      onClick={() => onDiagnoseCrash?.(activeCrashReport)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-[11px] font-extrabold text-[#071801] transition"
                    >
                      <SparklesIcon className="w-3.5 h-3.5" />
                      <span>Diagnosa dengan AI</span>
                    </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setLocalCrashReport(null);
                        onDismissCrash?.(game.id);
                      }}
                      aria-label="Tutup peringatan crash"
                      className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-[#DCEBD2]/70 hover:text-white transition"
                    >
                      <CloseIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {activeCrashReport.logSnippet && (
                  <pre className="p-2.5 rounded-lg bg-[#041000]/80 border border-white/10 font-mono text-[10px] text-rose-200/90 max-h-24 overflow-y-auto whitespace-pre-wrap break-words">
                    {activeCrashReport.logSnippet}
                  </pre>
                )}
              </div>
            )}

            {/* Left-Accent 4-Stat Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="px-3.5 py-2.5 rounded-[10px] bg-[#0D2405]/75 border border-white/10 border-l-[3px] border-l-[#FFB020] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
                <div className="unr-kicker text-[13px] text-[#FFB020]">
                  {game.metadata?.rating ? `${game.metadata.rating} / 5` : 'N/A'}
                </div>
                <div className="text-[11.5px] text-[#DCEBD2]/65 mt-1">Skor Komunitas</div>
              </div>
              <div className="px-3.5 py-2.5 rounded-[10px] bg-[#0D2405]/75 border border-white/10 border-l-[3px] border-l-[#D8FF3D] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
                <div className="unr-kicker text-[13px] text-[#D8FF3D]">
                  {formatPlaytime(game.playtimeMinutes)}
                </div>
                <div className="text-[11.5px] text-[#DCEBD2]/65 mt-1">Total Playtime</div>
              </div>
              <div className="px-3.5 py-2.5 rounded-[10px] bg-[#0D2405]/75 border border-white/10 border-l-[3px] border-l-[#2FA8FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
                <div className="unr-kicker text-[11px] text-[#2FA8FF] truncate">
                  {formatLastPlayed(game.lastPlayedAt)}
                </div>
                <div className="text-[11.5px] text-[#DCEBD2]/65 mt-1">Terakhir Dimainkan</div>
              </div>
              <div className="px-3.5 py-2.5 rounded-[10px] bg-[#0D2405]/75 border border-white/10 border-l-[3px] border-l-[#D8FF3D] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
                <div className={`unr-kicker text-[12px] ${safetyAllowed ? 'text-[#D8FF3D]' : 'text-[#FFB020]'}`}>
                  {safetyAllowed ? 'OFFLINE' : 'ONLINE'}
                </div>
                <div className="text-[11.5px] text-[#DCEBD2]/65 mt-1">
                  {safetyAllowed ? 'Anti-Cheat Clear' : 'Overlay Terkunci'}
                </div>
              </div>
            </div>

            <div className="border-l-[3.5px] border-[#D8FF3D] pl-3.5 space-y-2.5">
              <div className="unr-kicker text-[8px] text-[#D8FF3D]">// SINOPSIS &amp; DESKRIPSI</div>
              {game.metadata?.description ? (
                <p className="text-[13.5px] leading-relaxed text-[#DCEBD2]">
                  {game.metadata.description}
                </p>
              ) : (
                <p className="text-[13px] text-[#DCEBD2]/60 italic">
                  Belum ada deskripsi. Buka menu ⋯ &gt; Refresh Metadata untuk mengambil info, logo, trailer HD, &amp; galeri screenshot otomatis.
                </p>
              )}

              {(genres.length > 0 || (game.tags || []).length > 0) && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {genres.map((g) => (
                    <span key={`g-${g}`} className="px-2.5 py-0.5 rounded-[6px] text-[11px] font-semibold bg-[#0D2405]/80 text-[#DCEBD2] border border-white/10">
                      {g}
                    </span>
                  ))}
                  {(game.tags || []).map((t) => (
                    <span key={`t-${t}`} className="px-2.5 py-0.5 rounded-[6px] text-[11px] font-semibold bg-[#884CFA]/18 text-[#D7C2FF] border border-[#884CFA]/45">
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {screenshots.length > 0 && (
              <section>
                <h2 className="unr-kicker text-[8px] text-[#D8FF3D] mb-2.5">
                  // GALERI &amp; CUPLIKAN VISUAL ({screenshots.length})
                </h2>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                  {screenshots.map((shotUrl, idx) => (
                    <button
                      data-nav-item="true"
                      key={`${shotUrl}-${idx}`}
                      onClick={() => setLightboxIdx(idx)}
                      className="group relative aspect-video rounded-[9px] overflow-hidden bg-[#0D2405] border border-white/10 hover:border-[#D8FF3D] transition"
                    >
                      <img
                        src={shotUrl}
                        alt={`${game.name} screenshot ${idx + 1}`}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {/* TAB 02: JURNAL & LORE CODEX + QR PHONE HANDOFF */}
        {activeTab === 'journal' && (
          <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_0.95fr] gap-5 items-start">
            <div className="space-y-4 min-w-0">
              {/* "Previously On..." Auto-Recap Card */}
              {(aiEnabled || recapData) && (
              <div className="rounded-[10px] bg-[#0D2405]/75 border border-[#884CFA]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="unr-kicker text-[8px] text-[#C7A6FF]">// PREVIOUSLY ON...</span>
                    {typeof daysSincePlayed === 'number' && daysSincePlayed >= 1 && (
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                          daysSincePlayed >= 3
                            ? 'bg-[#D8FF3D]/15 border-[#D8FF3D]/50 text-[#D8FF3D]'
                            : 'bg-white/6 border-white/10 text-[#DCEBD2]/75'
                        }`}
                      >
                        Jeda {daysSincePlayed} hari
                      </span>
                    )}
                    {Array.isArray(recapData?.sources) &&
                      recapData.sources.map((src) => (
                        <span
                          key={src}
                          className="px-1.5 py-0.5 rounded bg-[#041000]/75 border border-white/10 text-[9.5px] text-[#DCEBD2]/70"
                        >
                          {src}
                        </span>
                      ))}
                  </div>
                  {aiEnabled && (
                  <button
                    data-nav-item="true"
                    type="button"
                    disabled={recapLoading}
                    onClick={async () => {
                      setRecapLoading(true);
                      setRecapError('');
                      try {
                        const res = await window.api.aiGenerateRecap(game.id, { force: Boolean(recapData) });
                        if (res?.ok && res.recap) {
                          setRecapData(res.recap);
                        } else {
                          setRecapError(res?.error || 'Gagal membuat rekap AI.');
                        }
                      } catch (err) {
                        setRecapError(err?.message || 'Gagal membuat rekap AI.');
                      } finally {
                        setRecapLoading(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#884CFA]/25 hover:bg-[#884CFA]/40 border border-[#884CFA]/60 text-[11px] font-bold text-[#E8DCFF] transition disabled:opacity-55"
                  >
                    <SparklesIcon className={`w-3 h-3 text-[#D8FF3D] ${recapLoading ? 'animate-spin' : ''}`} />
                    <span>{recapLoading ? 'Menyusun...' : recapData ? 'Perbarui Rekap' : 'Buat Rekap Anti-Spoiler'}</span>
                  </button>
                  )}
                </div>

                {recapError && (
                  <div className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-400/30 rounded-lg px-2.5 py-1.5">
                    {recapError}
                  </div>
                )}

                {recapData?.bullets?.length > 0 ? (
                  <ul className="space-y-1.5 text-[12.5px] leading-relaxed text-[#DCEBD2]">
                    {recapData.bullets.map((b, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-[#D8FF3D] font-bold mt-0.5 shrink-0">›</span>
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                ) : recapData?.text ? (
                  <p className="text-[12.5px] leading-relaxed text-[#DCEBD2] whitespace-pre-wrap">{recapData.text}</p>
                ) : (
                  <p className="text-[11.5px] text-[#DCEBD2]/65 leading-relaxed">
                    Lupa sedang mengerjakan misi apa? Klik <span className="text-[#D8FF3D] font-semibold">Buat Rekap Anti-Spoiler</span> untuk meringkas save game, checklist, &amp; sesi terakhirmu secara instan.
                  </p>
                )}
              </div>
              )}

              {/* Lore Codex Archive */}
              {(aiEnabled || loreEntries.length > 0) && (
              <div className="rounded-[10px] bg-[#0D2405]/70 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="unr-kicker text-[8px] text-[#D8FF3D]">
                    // LORE CODEX &amp; ARSIP BACAAN ({loreEntries.length})
                  </span>
                  {aiEnabled && (
                  <span className="text-[10.5px] text-[#DCEBD2]/60">
                    Shortcut in-game: <code className="text-[#D8FF3D] font-semibold">Ctrl+Shift+B</code>
                  </span>
                  )}
                </div>
                {loreEntries.length === 0 ? (
                  <p className="text-[11.5px] text-[#DCEBD2]/65 leading-relaxed">
                    Belum ada buku, surat, atau jurnal tersimpan. Tekan <code className="text-[#D8FF3D]">Ctrl+Shift+B</code> saat menemukan surat/buku di dalam game untuk mencari naskah lengkapnya dan menerjemahkannya otomatis.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {loreEntries.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-start justify-between gap-2 p-3 rounded-lg bg-[#041000]/75 border border-white/10 hover:border-[#884CFA]/65 transition"
                      >
                        <button
                          data-nav-item="true"
                          type="button"
                          onClick={() => setReaderLoreEntry(entry)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="text-xs font-bold text-white truncate hover:text-[#D8FF3D] transition">
                            {entry.title}
                          </div>
                          <div className="text-[11px] text-[#DCEBD2]/65 line-clamp-2 mt-0.5">
                            {entry.summary || entry.content.replace(/^#+\s*/gm, '').slice(0, 110)}
                          </div>
                        </button>
                        <button
                          data-nav-item="true"
                          type="button"
                          onClick={() => window.api.loreDelete({ gameId: game.id, entryId: entry.id })}
                          title="Hapus dari Arsip"
                          className="p-1 rounded text-[#DCEBD2]/50 hover:text-rose-300 hover:bg-rose-500/15 shrink-0"
                        >
                          <TrashIcon className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              )}
            </div>

            {/* Right Column: Per-Game Quick Notes + QR Phone Handoff */}
            <div className="space-y-4 min-w-0">
              <div className="rounded-[10px] bg-[#0D2405]/75 border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="unr-kicker text-[8px] text-[#D8FF3D] inline-flex items-center gap-1.5">
                    <NoteIcon className="w-3.5 h-3.5" />
                    // CATATAN &amp; CHECKLIST
                  </span>
                  <span className="text-[10px] text-[#DCEBD2]/55">Sinkron dengan Game Bar</span>
                </div>

                <textarea
                  rows={4}
                  value={notes.text || ''}
                  onChange={(e) => persistNotes({ ...notes, text: e.target.value })}
                  placeholder="Kode brankas, build item, puzzle, atau pengingat quest..."
                  className="w-full px-3 py-2 rounded-lg bg-[#041000]/80 border border-white/12 text-xs text-white placeholder-[#DCEBD2]/40 focus:outline-none focus:border-[#D8FF3D] resize-none"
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
                    placeholder="Tambah target checklist..."
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#041000]/80 border border-white/12 text-xs text-white placeholder-[#DCEBD2]/40 focus:outline-none focus:border-[#D8FF3D]"
                  />
                  <button
                    data-nav-item="true"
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
                    className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801]"
                  >
                    +
                  </button>
                </div>

                {(notes.checklist || []).length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {(notes.checklist || []).map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#041000]/65 border border-white/8 text-xs"
                      >
                        <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(item.done)}
                            onChange={() => {
                              const nextList = (notes.checklist || []).map((c) =>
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
                            const nextList = (notes.checklist || []).filter((c) => c.id !== item.id);
                            persistNotes({ ...notes, checklist: nextList });
                          }}
                          className="text-[#DCEBD2]/45 hover:text-rose-300 px-1"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* QR Phone Handoff for Lore Codex */}
              <div className="rounded-[10px] bg-[#0D2405]/75 border border-[#D8FF3D]/30 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="unr-kicker text-[8px] text-[#D8FF3D] inline-flex items-center gap-1.5">
                    <SmartphoneIcon className="w-3.5 h-3.5" />
                    // BACA DI HP (QR HANDOFF)
                  </span>
                  {mobileStatus?.running && mobileStatus?.pin && (
                    <span className="px-2 py-0.5 rounded bg-[#041000] border border-[#D8FF3D]/45 unr-terminal text-[15px] text-[#D8FF3D]">
                      PIN: {mobileStatus.pin}
                    </span>
                  )}
                </div>

                {mobileStatus?.running && qrDataUrl ? (
                  <div className="flex items-center gap-3.5">
                    <img
                      src={qrDataUrl}
                      alt="QR Lore Companion"
                      className="w-24 h-24 rounded-lg border border-[#D8FF3D] shrink-0"
                    />
                    <div className="min-w-0 space-y-1.5">
                      <div className="text-xs font-bold text-white">Scan untuk buka Lore di HP</div>
                      <p className="text-[11px] text-[#DCEBD2]/70 leading-relaxed">
                        {aiEnabled
                          ? 'Langsung membuka arsip buku, catatan, & AI companion game ini lewat Wi-Fi lokal.'
                          : 'Langsung membuka arsip buku, catatan, & peta game ini lewat Wi-Fi lokal.'}
                      </p>
                      <div className="text-[10px] font-mono text-[#D8FF3D]/80 truncate">
                        {mobileStatus.recommendedUrl}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <p className="text-[11.5px] text-[#DCEBD2]/70 leading-relaxed">
                      Aktifkan Mobile Wi-Fi Companion agar Anda bisa membaca Lore Codex dan catatan di HP sambil bermain.
                    </p>
                    <button
                      data-nav-item="true"
                      type="button"
                      disabled={enablingMobile}
                      onClick={handleEnableMobileBridge}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] disabled:opacity-60"
                    >
                      <SmartphoneIcon className="w-3.5 h-3.5" />
                      {enablingMobile ? 'Menghidupkan...' : 'Aktifkan QR Handoff'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 03: BEDAH SISTEM & REA */}
        {activeTab === 'system' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <div className="rounded-[10px] bg-[#0D2405]/75 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="unr-tech text-[12px] text-white">PROTEKSI AI &amp; OVERLAY</span>
                <span className="px-2 py-0.5 rounded-[5px] bg-[#D8FF3D]/14 border border-[#D8FF3D] text-[#D8FF3D] unr-kicker text-[6.5px] shadow-[2px_2px_0_#D8FF3D]">
                  {safetyAllowed ? 'CONFIRMED' : 'LOCKED'}
                </span>
              </div>

              {safetyAllowed ? (
                <div className="space-y-2">
                  <button
                    data-nav-item="true"
                    type="button"
                    onClick={() => onToggleAiOverlay?.(game)}
                    className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg bg-[#041000]/60 border border-white/8 hover:border-[#D8FF3D]/45 transition text-left"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">In-Game AI Overlay</div>
                      <div className="text-[11px] text-[#DCEBD2]/60">Smart morphing capsule di dalam game</div>
                    </div>
                    <div className={`w-9 h-5 rounded-full relative shrink-0 transition-colors ${!game.disableAiOverlay ? 'bg-[#D8FF3D] shadow-[0_0_10px_rgba(216,255,61,0.35)]' : 'bg-[#303F2A]'}`}>
                      <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full transition-all ${!game.disableAiOverlay ? 'right-[3px] bg-[#071801]' : 'left-[3px] bg-[#DCEBD2]/60'}`} />
                    </div>
                  </button>

                  <button
                    data-nav-item="true"
                    type="button"
                    onClick={async () => {
                      const nextVerdict = await onToggleLiveStateReader?.(game);
                      if (nextVerdict) setSafetyVerdict(nextVerdict);
                    }}
                    className="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-lg bg-[#041000]/60 border border-white/8 hover:border-[#D8FF3D]/45 transition text-left"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">Baca State AI (Offline)</div>
                      <div className="text-[11px] text-[#DCEBD2]/60">Bebas kernel anti-cheat</div>
                    </div>
                    <div className={`w-9 h-5 rounded-full relative shrink-0 transition-colors ${liveStateActive ? 'bg-[#D8FF3D] shadow-[0_0_10px_rgba(216,255,61,0.35)]' : 'bg-[#303F2A]'}`}>
                      <span className={`absolute top-[3px] w-3.5 h-3.5 rounded-full transition-all ${liveStateActive ? 'right-[3px] bg-[#071801]' : 'left-[3px] bg-[#DCEBD2]/60'}`} />
                    </div>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-2.5 py-2 rounded-lg bg-[#041000]/75 border border-[#FF3B3B]/35 text-[11px] text-[#DCEBD2]/75">
                  <ShieldIcon className="w-4 h-4 text-[#FF3B3B] shrink-0" />
                  <span>Terkunci otomatis: {lockReasonText}</span>
                </div>
              )}
            </div>

            {/* Info & Instalasi Card */}
            <div className="rounded-[10px] bg-[#0D2405]/75 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="unr-tech text-[12px] text-white">INFO &amp; INSTALASI</span>
                <div className="flex items-center gap-2">
                  <button
                    data-nav-item="true"
                    type="button"
                    disabled={checkingCrash}
                    onClick={async () => {
                      setCheckingCrash(true);
                      setCrashCheckMsg('');
                      try {
                        const rep = await window.api.checkGameCrashLogs(game.id);
                        if (rep?.hasLog) {
                          setLocalCrashReport(rep);
                          onCrashReportFound?.(rep);
                        } else {
                          setCrashCheckMsg(rep?.summary || 'Tidak ditemukan crash log terbaru.');
                        }
                      } finally {
                        setCheckingCrash(false);
                      }
                    }}
                    className="px-2 py-0.5 rounded bg-white/8 hover:bg-rose-500/20 border border-white/12 hover:border-rose-400/45 text-[10px] font-semibold text-[#DCEBD2] hover:text-rose-200 transition disabled:opacity-50"
                    title="Pindai folder game & AppData untuk crash log terbaru"
                  >
                    {checkingCrash ? 'Memindai...' : 'Cek Crash Log'}
                  </button>
                  <span className="unr-kicker text-[6.5px] text-[#DCEBD2]/55">{sourceDisplayName(game.source).toUpperCase()}</span>
                </div>
              </div>
              {crashCheckMsg && (
                <div className="text-[11px] text-[#DCEBD2]/70 px-2 py-1 rounded bg-[#041000]/65 border border-white/8">
                  {crashCheckMsg}
                </div>
              )}
              <div className="grid grid-cols-1 gap-2">
                <div className="px-2.5 py-2 rounded-lg bg-[#041000]/55 border border-white/6 min-w-0">
                  <div className="text-[10.5px] text-[#DCEBD2]/60 mb-0.5">
                    {game.launchType === 'uri' ? 'Launch URI' : 'Executable Path'}
                  </div>
                  <div className="unr-terminal text-[16px] leading-tight text-white truncate" title={game.launchType === 'uri' ? game.launchUri : game.path}>
                    {game.launchType === 'uri' ? game.launchUri : game.path || '-'}
                  </div>
                </div>
                <div className="px-2.5 py-2 rounded-lg bg-[#041000]/55 border border-white/6 min-w-0">
                  <div className="text-[10.5px] text-[#DCEBD2]/60 mb-0.5">Launch Arguments</div>
                  <div className="unr-terminal text-[16px] leading-tight text-[#D8FF3D] truncate">
                    {game.launchArgs || '(Tidak ada)'}
                  </div>
                </div>
              </div>
            </div>

            {liveStateActive && (
              <div className="lg:col-span-2 p-4 rounded-[10px] bg-[#0D2405]/85 border border-[#D8FF3D]/35 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex items-center gap-2 unr-kicker text-[7.5px] text-[#D8FF3D] flex-wrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                    <span>LIVE STATE {liveState?.sourceLabel ? `· ${liveState.sourceLabel}` : ''}</span>
                    {liveState?.ok && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-sans text-[9.5px] font-bold tracking-normal ${
                          liveState.gameType === 'ai_state_profile'
                            ? liveState.sourceMode === 'deep_rea'
                              ? 'bg-[#D8FF3D]/15 border border-[#D8FF3D]/40 text-[#D8FF3D]'
                              : 'bg-[#884CFA]/20 border border-[#884CFA]/45 text-[#D7C2FF]'
                            : 'bg-white/10 border border-white/15 text-[#DCEBD2]'
                        }`}
                      >
                        {liveState.gameType === 'ai_state_profile'
                          ? liveState.sourceMode === 'deep_rea'
                            ? 'Tool Deep REA'
                            : 'Profil AI'
                          : 'Parser Bawaan'}
                      </span>
                    )}
                    {(liveState?.ramAttached || liveState?.ramProfileAvailable) && (
                      <span
                        className={`px-1.5 py-0.5 rounded font-sans text-[9.5px] font-bold tracking-normal ${
                          liveState.ramAttached
                            ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                            : 'bg-[#D8FF3D]/12 border border-[#D8FF3D]/35 text-[#D8FF3D]'
                        }`}
                      >
                        {liveState.ramAttached ? 'RAM Live Aktif' : 'Profil RAM Siap'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {aiEnabled && (
                    <>
                    <button
                      data-nav-item="true"
                      type="button"
                      disabled={Boolean(analysisProgress) || liveStateLoading}
                      onClick={async (e) => {
                        setAnalysisNotice('');
                        setAnalysisProgress({
                          gameId: game.id,
                          stage: 'scanning',
                          deepRea: true,
                          message: `Menghubungi AI (/reverse-engineer-anything) untuk ${game.name}...`,
                        });
                        try {
                          const res = await window.api.analyzeGameState(game.id, {
                            mode: 'deep_rea',
                            force: Boolean(e?.shiftKey),
                          });
                          if (res?.ok && res.state) {
                            setLiveState(res.state);
                          } else if (res?.error) {
                            if (liveState?.ok) {
                              setAnalysisNotice(res.error);
                            } else {
                              setLiveState({ ok: false, error: res.error });
                            }
                          }
                        } finally {
                          setAnalysisProgress(null);
                        }
                      }}
                      title={
                        liveState?.ok && liveState.gameType === 'ai_state_profile'
                          ? 'Gunakan tool tersimpan (Shift+Klik untuk bedah ulang format save via Deep REA)'
                          : 'Bedah format file save biner dengan /reverse-engineer-anything (REA) dan simpan tool pembacanya'
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#D8FF3D]/15 hover:bg-[#D8FF3D]/25 border border-[#D8FF3D]/45 text-[10px] font-semibold text-[#D8FF3D] disabled:opacity-50"
                    >
                      <CpuIcon className="w-3 h-3" />
                      <span>Deep REA</span>
                    </button>
                    <button
                      data-nav-item="true"
                      type="button"
                      disabled={Boolean(analysisProgress) || liveStateLoading}
                      onClick={async (e) => {
                        setAnalysisNotice('');
                        setAnalysisProgress({
                          gameId: game.id,
                          stage: 'scanning',
                          message: `Menghubungi AI untuk menganalisa state ${game.name}...`,
                        });
                        try {
                          const res = await window.api.analyzeGameState(game.id, {
                            mode: 'fast',
                            force: Boolean(e?.shiftKey),
                          });
                          if (res?.ok && res.state) {
                            setLiveState(res.state);
                          } else if (res?.error) {
                            if (liveState?.ok) {
                              setAnalysisNotice(res.error);
                            } else {
                              setLiveState({ ok: false, error: res.error });
                            }
                          }
                        } finally {
                          setAnalysisProgress(null);
                        }
                      }}
                      title="Analisa cepat file save teks/JSON/INI/GVAS dan buat profil pembaca"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#884CFA]/25 hover:bg-[#884CFA]/40 border border-[#884CFA]/55 text-[10px] font-semibold text-[#D7C2FF] disabled:opacity-50"
                    >
                      <SparklesIcon className="w-3 h-3" />
                      <span>{analysisProgress ? 'Analisa...' : 'Analisis AI'}</span>
                    </button>
                    </>
                    )}
                    <button
                      data-nav-item="true"
                      type="button"
                      disabled={liveStateLoading || Boolean(analysisProgress)}
                      onClick={async () => {
                        setAnalysisNotice('');
                        setLiveStateLoading(true);
                        try {
                          const res = await window.api.readGameLiveState(game.id);
                          setLiveState(res?.ok ? res.state : { ok: false, error: res?.error || '' });
                        } finally {
                          setLiveStateLoading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/8 hover:bg-white/15 text-[10px] font-semibold text-[#DCEBD2] disabled:opacity-50"
                    >
                      <RefreshIcon className={`w-3 h-3 ${liveStateLoading ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>
                </div>
                {analysisProgress ? (
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[#D8FF3D]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-[#D8FF3D] animate-ping shrink-0" />
                      <span className="truncate">
                        {analysisProgress.message || 'AI sedang menganalisa cara membaca state game ini...'}
                      </span>
                    </div>
                    {analysisProgress.requestId && (
                      <button
                        type="button"
                        onClick={() => window.api.aiAbort(analysisProgress.requestId)}
                        className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/40 text-[10px] font-semibold text-rose-200 shrink-0"
                      >
                        Batal
                      </button>
                    )}
                  </div>
                ) : liveState?.ok ? (
                  <div className="space-y-1.5">
                    <div className="unr-terminal text-[17px] leading-snug text-[#D8FF3D]">{liveState.summaryLine}</div>
                    {analysisNotice && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-amber-500/10 border border-amber-400/30 text-[11px] text-amber-200">
                        <span>{analysisNotice}</span>
                        <button
                          type="button"
                          onClick={() => setAnalysisNotice('')}
                          className="text-[10px] font-semibold text-amber-300 hover:text-white shrink-0"
                        >
                          Tutup
                        </button>
                      </div>
                    )}
                    {liveState.analysisSummary && (
                      <div className="text-[11px] text-[#DCEBD2]/80">{liveState.analysisSummary}</div>
                    )}
                    {Array.isArray(liveState.displayFields) && liveState.displayFields.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {liveState.displayFields.map((df) => (
                          <span
                            key={df.name || df.label}
                            className="px-2 py-0.5 rounded bg-[#041000]/75 border border-white/10 text-[#DCEBD2]"
                          >
                            <span className="text-[#DCEBD2]/60">{df.label}: </span>
                            <span className="font-semibold text-white">{String(df.value)}</span>
                          </span>
                        ))}
                      </div>
                    ) : liveState.fields ? (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {(liveState.fields.hearts ||
                          (liveState.fields.currentHearts != null && liveState.fields.maxHearts != null)) && (
                          <span className="px-2 py-0.5 rounded bg-[#041000]/75 border border-white/10 text-[#FF8E8E]">
                            {liveState.fields.hearts ||
                              `${liveState.fields.currentHearts}/${liveState.fields.maxHearts} Hearts`}
                          </span>
                        )}
                        {liveState.fields.location && (
                          <span className="px-2 py-0.5 rounded bg-[#041000]/75 border border-white/10 text-[#2FA8FF]">
                            {liveState.fields.location}
                            {liveState.fields.era
                              ? ` (${liveState.fields.era})`
                              : liveState.fields.district
                                ? ` (${liveState.fields.district})`
                                : ''}
                          </span>
                        )}
                        {liveState.fields.level != null && (
                          <span className="px-2 py-0.5 rounded bg-[#041000]/75 border border-white/10 text-[#FFB020]">
                            Level {liveState.fields.level}
                            {liveState.fields.inGameDay != null ? ` • Hari ${liveState.fields.inGameDay}` : ''}
                          </span>
                        )}
                        {liveState.fields.calendar && (
                          <span className="px-2 py-0.5 rounded bg-[#041000]/75 border border-white/10 text-[#D8FF3D]">
                            {liveState.fields.calendar}
                            {liveState.fields.timeZone ? ` • ${liveState.fields.timeZone}` : ''}
                          </span>
                        )}
                        {liveState.fields.uniquePalsCaptured > 0 && (
                          <span className="px-2 py-0.5 rounded bg-[#041000]/75 border border-white/10 text-[#D8FF3D]">
                            {liveState.fields.uniquePalsCaptured} Spesies Pal ({liveState.fields.totalPalsCaptured} Total)
                          </span>
                        )}
                        {(liveState.fields.activeQuests?.[0] || liveState.fields.questFlags?.[0]) && (
                          <span className="px-2 py-0.5 rounded bg-[#041000]/75 border border-white/10 text-[#D7C2FF]">
                            Misi: {liveState.fields.activeQuests?.[0] || liveState.fields.questFlags?.[0]}
                          </span>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#DCEBD2]/70">
                    {liveStateLoading
                      ? 'Membaca data progress terbaru...'
                      : liveState?.error || (aiEnabled ? 'Belum ada save/state terbaca. Klik "Analisis AI" untuk analisa otomatis.' : 'Belum ada save/state terbaca untuk game ini.')}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 04: MODS, VERSI PORT, RUNTIME & BACKUP SAVE */}
        {activeTab === 'mods' && (
          <div className="space-y-4">
            {modsFeedback && (
              <div className="px-3.5 py-2 rounded-lg bg-[#12340A] border border-[#D8FF3D]/35 text-xs text-[#D8FF3D]">
                {modsFeedback}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              {/* Installed Mods */}
              <div className="rounded-[10px] bg-[#0D2405]/75 border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <span className="unr-tech text-[12px] text-white">MOD LOKAL TERPASANG ({installedMods.length})</span>
                    <div className="text-[11px] text-[#DCEBD2]/60">
                      Folder: <code>{portManifest?.modFolder || 'mods'}</code>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.addLocalGameMod?.({ installDir: game.installDir });
                        if (res?.ok) {
                          setInstalledMods(res.mods || []);
                          setModsFeedback('Mod lokal ditambahkan.');
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801] text-[11px] font-extrabold"
                    >
                      + Tambah Mod Lokal
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.api.checkModConflicts?.({ installDir: game.installDir });
                        setModConflicts(res?.conflicts || []);
                        setModsFeedback(
                          res?.conflicts?.length
                            ? `Ditemukan ${res.conflicts.length} file mod yang bentrok.`
                            : 'Tidak ada konflik file antar mod.'
                        );
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[#12340A] border border-white/15 text-[11px] font-semibold text-white"
                    >
                      Cek Bentrok
                    </button>
                  </div>
                </div>

                {modConflicts.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-500/12 border border-amber-400/40 text-[11px] text-amber-200 space-y-1 max-h-28 overflow-y-auto">
                    {modConflicts.map((c) => (
                      <div key={c.path}>
                        <code>{c.path}</code> → {c.mods.join(', ')}
                      </div>
                    ))}
                  </div>
                )}

                {installedMods.length === 0 ? (
                  <div className="text-xs text-[#DCEBD2]/60 py-4">
                    Belum ada mod di folder mod game ini.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {installedMods.map((mod, idx) => (
                      <div
                        key={`${mod.enabled ? 'on' : 'off'}-${mod.fileName}`}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#041000]/70 border border-white/8"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{mod.baseName}</div>
                          <div className="text-[10px] font-mono text-[#DCEBD2]/55">{mod.fileName}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {mod.enabled && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={async () => {
                                  const enabledNames = installedMods.filter((m) => m.enabled).map((m) => m.baseName);
                                  if (idx <= 0 || idx >= enabledNames.length) return;
                                  const nextOrder = [...enabledNames];
                                  [nextOrder[idx - 1], nextOrder[idx]] = [nextOrder[idx], nextOrder[idx - 1]];
                                  const res = await window.api.reorderGameMods?.({
                                    installDir: game.installDir,
                                    orderedBaseNames: nextOrder,
                                  });
                                  if (res?.mods) setInstalledMods(res.mods);
                                }}
                                className="px-1.5 py-1 rounded bg-white/8 text-[10px] text-white disabled:opacity-30"
                                title="Naikkan prioritas"
                              >
                                ↑
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  const enabledNames = installedMods.filter((m) => m.enabled).map((m) => m.baseName);
                                  if (idx >= enabledNames.length - 1) return;
                                  const nextOrder = [...enabledNames];
                                  [nextOrder[idx], nextOrder[idx + 1]] = [nextOrder[idx + 1], nextOrder[idx]];
                                  const res = await window.api.reorderGameMods?.({
                                    installDir: game.installDir,
                                    orderedBaseNames: nextOrder,
                                  });
                                  if (res?.mods) setInstalledMods(res.mods);
                                }}
                                className="px-1.5 py-1 rounded bg-white/8 text-[10px] text-white"
                                title="Turunkan prioritas"
                              >
                                ↓
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await window.api.toggleGameMod?.({
                                installDir: game.installDir,
                                modName: mod.fileName,
                                enabled: !mod.enabled,
                              });
                              if (res?.mods) setInstalledMods(res.mods);
                            }}
                            className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                              mod.enabled
                                ? 'bg-[#D8FF3D] text-[#071801]'
                                : 'bg-white/10 text-[#DCEBD2]/70'
                            }`}
                          >
                            {mod.enabled ? 'Aktif' : 'Nonaktif'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Remote Mod Browser: GameBanana & Thunderstore */}
              <div className="rounded-[10px] bg-[#0D2405]/75 border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="unr-tech text-[12px] text-white">JELAJAH MOD &amp; HD TEXTURE</span>
                  <div className="flex rounded-lg bg-[#041000] p-0.5 border border-white/10">
                    {[
                      { id: 'gamebanana', label: 'GameBanana' },
                      { id: 'thunderstore', label: 'Thunderstore' },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setRemoteProvider(p.id)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                          remoteProvider === p.id ? 'bg-[#D8FF3D] text-[#071801]' : 'text-[#DCEBD2]/75'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setRemoteLoading(true);
                    const res = await window.api.browseRemoteMods?.({
                      provider: remoteProvider,
                      repoKey: portManifest?.repoKey || game.externalId || '',
                      title: game.name,
                      query: remoteQuery.trim(),
                    });
                    setRemoteLoading(false);
                    setRemoteMods(res?.mods || []);
                    if (res?.error) setModsFeedback(res.error);
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={remoteQuery}
                    onChange={(e) => setRemoteQuery(e.target.value)}
                    placeholder={`Cari mod / texture untuk ${game.name}...`}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[#041000] border border-white/12 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={remoteLoading}
                    className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801] text-xs font-extrabold"
                  >
                    {remoteLoading ? 'Mencari...' : 'Cari'}
                  </button>
                </form>

                <div className="space-y-1.5 max-h-60 overflow-y-auto">
                  {remoteMods.map((rm) => (
                    <div
                      key={rm.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#041000]/70 border border-white/8"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{rm.name}</div>
                        <div className="text-[10px] text-[#DCEBD2]/60 truncate">
                          {rm.author || rm.source} {rm.version ? `• v${rm.version}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!rm.downloadUrl}
                        onClick={async () => {
                          setModsFeedback(`Mengunduh ${rm.name}...`);
                          const res = await window.api.installRemoteMod?.({
                            installDir: game.installDir,
                            downloadUrl: rm.downloadUrl,
                            fileName: rm.fileName,
                            expectedMd5: rm.expectedMd5 || '',
                          });
                          if (res?.ok) {
                            setInstalledMods(res.mods || []);
                            setModsFeedback(`${rm.name} berhasil dipasang!`);
                          } else {
                            setModsFeedback(res?.error || 'Gagal memasang mod.');
                          }
                        }}
                        className="px-2.5 py-1 rounded bg-[#D8FF3D] text-[#071801] text-[11px] font-extrabold shrink-0 disabled:opacity-40"
                      >
                        Pasang
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Port Versions, Windows Runtimes & Save Backups */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
              {/* Port Version & Rollback */}
              <div className="rounded-[10px] bg-[#0D2405]/75 border border-white/10 p-4 space-y-2.5">
                <div className="unr-tech text-[12px] text-white">VERSI PORT &amp; ROLLBACK</div>
                <div className="text-xs text-[#DCEBD2]/80">
                  Versi terpasang:{' '}
                  <span className="font-mono text-[#D8FF3D]">{portManifest?.installedTag || 'Manual / Non-Port'}</span>
                </div>
                {portVersions.length === 0 ? (
                  <div className="text-[11px] text-[#DCEBD2]/55">Belum ada cadangan versi lama.</div>
                ) : (
                  <div className="space-y-1.5">
                    {portVersions.map((v) => (
                      <div key={v.dirName} className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-mono text-white">{v.tag}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await window.api.rollbackDecompVersion?.({
                              installDir: game.installDir,
                              tag: v.tag,
                            });
                            if (res?.ok) {
                              setModsFeedback(`Berhasil rollback ke versi ${v.tag}.`);
                              refreshModsAndPortData();
                            }
                          }}
                          className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-white"
                        >
                          Rollback
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Windows Runtimes */}
              <div className="rounded-[10px] bg-[#0D2405]/75 border border-white/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="unr-tech text-[12px] text-white">KOMPONEN WINDOWS</div>
                  {runtimeLoading && runtimeStatus && (
                    <span className="text-[10px] text-[#DCEBD2]/55">Memeriksa ulang...</span>
                  )}
                </div>
                {runtimeLoading && !runtimeStatus ? (
                  <div className="text-[11px] text-[#DCEBD2]/55">Memeriksa runtime...</div>
                ) : !runtimeStatus ? (
                  <div className="text-[11px] text-[#DCEBD2]/55">Memeriksa runtime...</div>
                ) : runtimeStatus.missing?.length === 0 ? (
                  <div className="text-xs text-emerald-300">Semua komponen runtime yang dibutuhkan sudah terpasang.</div>
                ) : (
                  <div className="space-y-2">
                    <div className="text-xs text-amber-300">
                      Kurang: {runtimeStatus.missing.map((m) => m.label).join(', ')}
                    </div>
                    <button
                      type="button"
                      disabled={installingRuntimes}
                      onClick={async () => {
                        setInstallingRuntimes(true);
                        await window.api.installWindowsRuntimes?.(runtimeStatus.missing.map((m) => m.id));
                        setInstallingRuntimes(false);
                        refreshModsAndPortData();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801] text-xs font-extrabold disabled:opacity-50"
                    >
                      {installingRuntimes ? 'Memasang...' : 'Pasang Runtime Otomatis'}
                    </button>
                  </div>
                )}
              </div>

              {/* Port Save Backups */}
              <div className="rounded-[10px] bg-[#0D2405]/75 border border-white/10 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="unr-tech text-[12px] text-white">BACKUP SAVE PORT</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.api.createSaveBackup?.({ installDir: game.installDir });
                      if (res?.ok) {
                        setModsFeedback(`Backup save dibuat: ${res.fileName}`);
                        refreshModsAndPortData();
                      } else {
                        setModsFeedback(res?.error || 'Folder save belum terdeteksi.');
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-[#12340A] border border-white/15 text-[10px] font-semibold text-white"
                  >
                    + Backup Sekarang
                  </button>
                </div>
                {saveBackups.length === 0 ? (
                  <div className="text-[11px] text-[#DCEBD2]/55">Belum ada cadangan save.</div>
                ) : (
                  <div className="space-y-1.5 max-h-32 overflow-y-auto">
                    {saveBackups.map((bk) => (
                      <div key={bk.fileName} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-[#DCEBD2] truncate">{bk.fileName}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await window.api.restoreSaveBackup?.({
                              installDir: game.installDir,
                              fileName: bk.fileName,
                            });
                            if (res?.ok) setModsFeedback(`Save dipulihkan dari ${bk.fileName}.`);
                          }}
                          className="px-2 py-0.5 rounded bg-white/10 text-[10px] text-white shrink-0"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Animated Screenshot Lightbox */}
      <AnimatePresence>
        {lightboxIdx !== null && screenshots[lightboxIdx] && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setLightboxIdx(null)}
            className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-6"
          >
            <button
              onClick={() => setLightboxIdx(null)}
              className="absolute top-6 right-6 p-2.5 rounded-full glass-pill text-white hover:bg-white/20"
              aria-label="Tutup Galeri"
            >
              <CloseIcon className="w-5 h-5" />
            </button>

            {screenshots.length > 1 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((i) => (i - 1 + screenshots.length) % screenshots.length);
                }}
                className="absolute left-6 p-3 rounded-full glass-pill text-white hover:bg-white/20"
                aria-label="Sebelumnya"
              >
                <ChevronLeftIcon className="w-5 h-5" />
              </button>
            )}

            <motion.img
              key={screenshots[lightboxIdx]}
              initial={{ scale: 0.94, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 26 }}
              src={screenshots[lightboxIdx]}
              alt=""
              onClick={(e) => e.stopPropagation()}
              className="max-h-[86vh] max-w-[88vw] rounded-2xl object-contain shadow-2xl border border-white/15"
            />

            {screenshots.length > 1 && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIdx((i) => (i + 1) % screenshots.length);
                }}
                className="absolute right-6 p-3 rounded-full glass-pill text-white hover:bg-white/20 rotate-180"
                aria-label="Berikutnya"
              >
                <ChevronLeftIcon className="w-5 h-5" />
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <LoreReaderModal
        entry={readerLoreEntry}
        onClose={() => setReaderLoreEntry(null)}
        onDelete={async (entry) => {
          await window.api.loreDelete({ gameId: game.id, entryId: entry.id });
          setReaderLoreEntry(null);
        }}
      />

      {mapModalOpen && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
          onClick={() => setMapModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[92vw] max-w-6xl h-[86vh] rounded-[12px] overflow-hidden border border-[#D8FF3D]/45 shadow-2xl flex flex-col bg-[#061402]"
          >
            <InteractiveMapPanel
              gameId={game.id}
              gameName={game.name}
              onClose={() => setMapModalOpen(false)}
              onAskAiFindMap={aiEnabled ? (name, intent, targetUrl) => {
                setMapModalOpen(false);
                onAskAiPrompt?.(
                  intent === 'import_web' && targetUrl
                    ? `Inspeksi peta web "${targetUrl}" untuk game "${name}" menggunakan tool inspect_web_map (dan inspeksi endpoint JSON/GeoJSON open-source yang ditemukan). Lalu susun blok gc-action import_native_map_recipe agar launcher mengimpornya menjadi Peta Native offline. Jika situs terproteksi Cloudflare/komersial, sarankan tetap memakai mode Peta Web (set_game_map).`
                    : intent === 'native'
                      ? `Carikan peta web open-source untuk game "${name}" lalu inspeksi endpoint JSON/tile-nya dengan tool inspect_web_map dan susun gc-action import_native_map_recipe; atau jika tidak ada peta web open-source, scan folder instalasi/save game "${name}" menggunakan scan_game_files / read_file untuk merakit gc-action save_native_map_pack.`
                      : `Carikan URL peta interaktif web terbaik yang gratis dan paling lengkap untuk game "${name}" menggunakan search_game_wiki bila perlu, lalu sertakan blok gc-action set_game_map agar saya bisa langsung simpan dan buka petanya.`
                );
              } : undefined}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}
