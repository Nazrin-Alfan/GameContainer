import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronLeftIcon,
  CloseIcon,
  CpuIcon,
  EditIcon,
  FolderIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  ShieldIcon,
  SparklesIcon,
  StarIcon,
  TrashIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons.jsx';
import { GameCover } from './GameCover.jsx';
import { TrailerBackdrop } from './TrailerBackdrop.jsx';
import { WebGLAuroraCanvas } from './WebGLAuroraCanvas.jsx';
import {
  formatLastPlayed,
  formatPlaytime,
  isLikelyOnlineGame,
  sourceBadgeClasses,
  sourceDisplayName,
} from '../utils/format.js';

function RatingGauge({ rating }) {
  if (!rating) return null;
  const pct = Math.min(100, Math.max(0, (rating / 5) * 100));
  const r = 18;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct / 100);

  return (
    <div className="glass-pill inline-flex items-center gap-2.5 px-3.5 py-2 rounded-2xl">
      <div className="relative w-11 h-11 flex items-center justify-center">
        <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
          <circle cx="22" cy="22" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3.5" />
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            stroke="#FBBF24"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
          />
        </svg>
        <span className="absolute text-xs font-extrabold text-[#F3F5F9]">{rating}</span>
      </div>
      <div className="text-[11px] leading-tight">
        <div className="font-bold text-[#FBBF24]">Skor</div>
        <div className="text-[#8B98B0]">dari 5.0</div>
      </div>
    </div>
  );
}

export function GameDetailView({
  game,
  isRunning,
  anyGameRunning = false,
  isSuspended = false,
  themePreset = 'obsidian-ps5',
  ambientPalette,
  autoPlayTrailers = true,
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
  onAskAi,
  onToggleAiOverlay,
  onToggleLiveStateReader,
}) {
  const [logoFailed, setLogoFailed] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(null);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerPaused, setTrailerPaused] = useState(false);
  const [videoState, setVideoState] = useState({ ready: false, playing: false });
  const [safetyVerdict, setSafetyVerdict] = useState(null);
  const [liveState, setLiveState] = useState(null);
  const [liveStateLoading, setLiveStateLoading] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(null);

  useEffect(() => {
    setLogoFailed(false);
    setLightboxIdx(null);
    setTrailerPaused(false);
  }, [game?.id, game?.logo]);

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

  if (!game) return null;

  const focusCls = (idx) => (showFocusRing && focusedActionIndex === idx ? 'gp-focus' : '');
  const genres = game.metadata?.genres || [];
  const screenshots = game.metadata?.screenshots || [];
  const trailerUrl = game.metadata?.trailerUrl || '';
  const showLogo = Boolean(game.logo) && !logoFailed;
  const isOnlineGame = isLikelyOnlineGame(game);
  const safetyAllowed = safetyVerdict ? Boolean(safetyVerdict.allowed) : !isOnlineGame;
  const liveStateActive = Boolean(safetyAllowed && game.liveStateReaderEnabled);
  const lockReasonText = safetyVerdict?.reasons?.join(' • ') || 'Game online atau memiliki anti-cheat';

  useEffect(() => {
    setAnalysisProgress(null);
  }, [game?.id]);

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

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
      transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
      className="relative h-full overflow-y-auto bg-[#080A0F]"
    >
      {/* Full-Bleed Live Video / Hero Backdrop */}
      <div className="relative w-full h-[58vh] min-h-[380px] max-h-[540px] overflow-hidden">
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
            paused={isRunning || anyGameRunning || isSuspended}
          />
          {themePreset === 'cyber-deck' && <div className="cyber-grid-overlay absolute inset-0" />}
        </div>

        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 22% 78%, rgba(var(--ambient-rgb), 0.36) 0%, rgba(var(--ambient-secondary-rgb), 0.14) 36%, transparent 62%)',
          }}
        />
        <div className="cinema-grain absolute inset-0" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#080A0F] via-[#080A0F]/45 to-[#080A0F]/68" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#080A0F]/92 via-[#080A0F]/45 to-transparent" />

        {/* Floating Top Controls */}
        <div className="absolute top-16 left-8 right-8 flex items-center justify-between z-20">
          <button
            onClick={onBack}
            className={`glass-pill inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-semibold text-[#F3F5F9] hover:bg-white/14 transition ${focusCls(-1)}`}
          >
            <ChevronLeftIcon className="w-4 h-4" />
            Kembali ke Library
          </button>

          <div className="flex items-center gap-2">
            {trailerUrl && autoPlayTrailers && (
              <div className="glass-pill inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full">
                {videoState.playing && (
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-[#34D399] px-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse" />
                    TRAILER HD
                  </span>
                )}
                <button
                  onClick={() => setTrailerMuted((m) => !m)}
                  className="p-1 rounded-full text-[#F3F5F9] hover:bg-white/12"
                  title={trailerMuted ? 'Nyalakan suara trailer' : 'Bisukan trailer'}
                >
                  {trailerMuted ? <VolumeOffIcon className="w-3.5 h-3.5" /> : <VolumeOnIcon className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={() => setTrailerPaused((p) => !p)}
                  className="p-1 rounded-full text-[#F3F5F9] hover:bg-white/12"
                  title={trailerPaused ? 'Putar trailer' : 'Jeda trailer'}
                >
                  {trailerPaused ? <PlayIcon className="w-3.5 h-3.5" /> : <PauseIcon className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}

            <span className={`px-3 py-1 rounded-full text-xs font-semibold backdrop-blur-md border ${sourceBadgeClasses(game.source)}`}>
              {sourceDisplayName(game.source)}
            </span>
          </div>
        </div>
      </div>

      {/* Main Content Overlapping Hero Seamlessly */}
      <div className="relative z-10 -mt-56 px-8 pb-16 max-w-6xl mx-auto">
        <div className="flex flex-col md:flex-row gap-8 items-end md:items-start">
          {/* Floating Borderless Poster with Shared-Element Continuity */}
          <motion.div
            layoutId={`poster-${game.id}`}
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            className="w-48 shrink-0 aspect-[2/3] rounded-2xl overflow-hidden border border-white/16 shadow-[0_28px_64px_rgba(0,0,0,0.88)] bg-[#10141E]"
          >
            <GameCover game={game} variant="cover" />
          </motion.div>

          <div className="flex-1 min-w-0 pt-2">
            {/* Badges */}
            <div className="flex flex-wrap items-center gap-2.5 mb-3">
              {isRunning && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-[#34D399]/20 text-[#34D399] border border-[#34D399]/40">
                  <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
                  Sedang Berjalan
                </span>
              )}
              {game.metadata?.released ? (
                <span className="px-3 py-0.5 rounded-full text-xs font-medium glass-pill text-[#A6B0C3]">
                  Rilis {game.metadata.released}
                </span>
              ) : null}
            </div>

            {/* Official Transparent PNG Logo or Bold Editorial Title */}
            {showLogo ? (
              <div className="mb-4">
                <img
                  src={game.logo}
                  alt={game.name}
                  onError={() => setLogoFailed(true)}
                  className="max-h-28 max-w-md object-contain drop-shadow-[0_14px_34px_rgba(0,0,0,0.95)]"
                />
                <div className="text-xs font-medium text-[#8B98B0] mt-1.5">{game.name}</div>
              </div>
            ) : (
              <h1 className="text-4xl md:text-5xl font-black tracking-tight text-[#F3F5F9] mb-4 drop-shadow-[0_8px_28px_rgba(0,0,0,0.85)] break-words">
                {game.name}
              </h1>
            )}

            {/* Telemetry Cards (Rating Gauge + Playtime + Last Played) */}
            <div className="flex flex-wrap items-center gap-3 mb-6">
              <RatingGauge rating={game.metadata?.rating} />
              <div className="glass-pill px-4 py-2 rounded-2xl">
                <div className="text-[10px] uppercase tracking-wider text-[#8B98B0]">Playtime</div>
                <div className="text-sm font-bold text-[#F3F5F9]">{formatPlaytime(game.playtimeMinutes)}</div>
              </div>
              <div className="glass-pill px-4 py-2 rounded-2xl">
                <div className="text-[10px] uppercase tracking-wider text-[#8B98B0]">Terakhir Dimainkan</div>
                <div className="text-sm font-bold text-[#F3F5F9]">{formatLastPlayed(game.lastPlayedAt)}</div>
              </div>
            </div>

            {/* Floating Glass Action Dock */}
            <div className="flex flex-wrap items-center gap-3 mb-7">
              <button
                onClick={() => onLaunch(game.id)}
                disabled={isRunning}
                style={
                  isRunning
                    ? undefined
                    : { boxShadow: '0 10px 34px -6px rgba(var(--ambient-rgb), 0.65)' }
                }
                className={`inline-flex items-center gap-2.5 px-7 py-3 rounded-full font-bold text-sm transition ${
                  isRunning
                    ? 'bg-[#34D399]/20 text-[#34D399] border border-[#34D399]/40 cursor-default'
                    : 'bg-[#F3F5F9] text-[#080A0F] hover:bg-white hover:scale-[1.03]'
                } ${focusCls(0)}`}
              >
                <PlayIcon className="w-4 h-4" />
                {isRunning ? 'Sedang Berjalan' : 'Mainkan'}
              </button>

              {safetyAllowed && (
                <>
                  <button
                    onClick={() => onOpenOptimizer?.(game)}
                    className={`glass-pill inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold text-[#93C5FD] hover:bg-white/12 transition ${focusCls(1)}`}
                  >
                    <CpuIcon className="w-4 h-4" />
                    Optimasi PC
                  </button>

                  <button
                    onClick={() => onAskAi?.(game)}
                    className={`glass-pill inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold text-[#C4B5FD] hover:bg-white/12 transition ${focusCls(2)}`}
                  >
                    <SparklesIcon className="w-4 h-4" />
                    Tanya AI
                  </button>

                  <button
                    onClick={() => onToggleAiOverlay?.(game)}
                    className={`glass-pill inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full text-xs font-semibold transition ${
                      game.disableAiOverlay
                        ? 'text-[#8B98B0] border-white/12 hover:bg-white/10'
                        : 'text-[#34D399] border-[#34D399]/35 hover:bg-white/12'
                    }`}
                    title="Tampilkan / sembunyikan AI Companion floating overlay saat memainkan game ini"
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${game.disableAiOverlay ? 'bg-[#64748B]' : 'bg-[#34D399]'}`} />
                    AI Overlay: {game.disableAiOverlay ? 'OFF' : 'ON'}
                  </button>
                </>
              )}

              {/* Live Game State Reader Toggle (Default OFF, Dark Gray Locked for Online/Anti-Cheat) */}
              {!safetyAllowed ? (
                <button
                  type="button"
                  disabled
                  title={`Terkunci (Game Online / Anti-Cheat): ${lockReasonText}`}
                  className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-[#151821] border border-[#262B38] text-xs font-semibold text-[#5B6478] cursor-not-allowed opacity-85"
                >
                  <ShieldIcon className="w-4 h-4 text-[#525B70]" />
                  <span>Baca State: Terkunci</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    const nextVerdict = await onToggleLiveStateReader?.(game);
                    if (nextVerdict) setSafetyVerdict(nextVerdict);
                  }}
                  title={
                    liveStateActive
                      ? 'Pembacaan state/progress game aktif untuk AI Companion (klik untuk nonaktifkan)'
                      : 'Aktifkan pembacaan state/progress game untuk AI Companion (default nonaktif)'
                  }
                  className={`glass-pill inline-flex items-center gap-2 px-3.5 py-2.5 rounded-full text-xs font-semibold transition ${
                    liveStateActive
                      ? 'bg-emerald-500/18 hover:bg-emerald-500/26 border-emerald-500/40 text-emerald-200'
                      : 'bg-white/6 hover:bg-white/12 border-white/14 text-[#A6B0C3]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      liveStateActive ? 'bg-[#34D399] animate-pulse' : 'bg-[#64748B]'
                    }`}
                  />
                  <ShieldIcon className="w-3.5 h-3.5" />
                  <span>Baca State: {liveStateActive ? 'ON' : 'OFF'}</span>
                </button>
              )}

              <button
                onClick={() => onToggleFavorite(game)}
                className={`glass-pill inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold transition ${
                  game.favorite ? 'text-[#FBBF24] border-[#FBBF24]/40' : 'text-[#F3F5F9] hover:bg-white/12'
                } ${focusCls(3)}`}
              >
                <StarIcon filled={game.favorite} className="w-4 h-4" />
                {game.favorite ? 'Favorit' : 'Favoritkan'}
              </button>

              <button
                onClick={() => onOpenFolder(game.id)}
                className={`glass-pill inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold text-[#F3F5F9] hover:bg-white/12 transition ${focusCls(4)}`}
              >
                <FolderIcon className="w-4 h-4" />
                Folder
              </button>

              <button
                onClick={() => onEdit(game)}
                className={`glass-pill inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold text-[#F3F5F9] hover:bg-white/12 transition ${focusCls(5)}`}
              >
                <EditIcon className="w-4 h-4" />
                Edit &amp; Cover
              </button>

              <button
                onClick={() => onRefreshMetadata(game.id)}
                disabled={refreshingMeta}
                className={`glass-pill inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-semibold text-[#F3F5F9] hover:bg-white/12 transition disabled:opacity-60 ${focusCls(6)}`}
              >
                <RefreshIcon className={`w-4 h-4 ${refreshingMeta ? 'animate-spin' : ''}`} />
                {refreshingMeta ? 'Mengambil...' : 'Refresh Metadata'}
              </button>

              <button
                onClick={() => onDelete(game)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#DC2626]/15 hover:bg-[#DC2626]/25 border border-[#F87171]/30 text-xs font-semibold text-[#F87171] transition ${focusCls(7)}`}
              >
                <TrashIcon className="w-4 h-4" />
                Hapus
              </button>
            </div>

            {!safetyAllowed && safetyVerdict?.reasons?.length > 0 && (
              <div className="mb-5 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#13161E] border border-white/8 text-[11px] text-[#7A8499]">
                <ShieldIcon className="w-3.5 h-3.5 text-[#525B70] shrink-0" />
                <span>Terkunci otomatis: {safetyVerdict.reasons[0]}</span>
              </div>
            )}

            {liveStateActive && (
              <div className="mb-5 p-3.5 rounded-2xl bg-emerald-500/[0.07] border border-emerald-500/25 space-y-2 max-w-2xl">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse" />
                    <span>Live State Reader {liveState?.sourceLabel ? `• ${liveState.sourceLabel}` : ''}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(analysisProgress) || liveStateLoading}
                      onClick={async () => {
                        setAnalysisProgress({
                          gameId: game.id,
                          stage: 'scanning',
                          message: `Menghubungi AI untuk menganalisa state ${game.name}...`,
                        });
                        try {
                          const res = await window.api.analyzeGameState(game.id, { force: true });
                          if (res?.ok && res.state) {
                            setLiveState(res.state);
                          } else if (res?.error) {
                            setLiveState({ ok: false, error: res.error });
                          }
                        } finally {
                          setAnalysisProgress(null);
                        }
                      }}
                      title="Minta AI menganalisa ulang lokasi save & cara membaca state game ini"
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#60A5FA]/15 hover:bg-[#60A5FA]/25 border border-[#60A5FA]/30 text-[10px] font-semibold text-[#93C5FD] disabled:opacity-50"
                    >
                      <SparklesIcon className="w-3 h-3" />
                      <span>{analysisProgress ? 'Menganalisa...' : 'Analisis AI'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={liveStateLoading || Boolean(analysisProgress)}
                      onClick={async () => {
                        setLiveStateLoading(true);
                        try {
                          const res = await window.api.readGameLiveState(game.id);
                          setLiveState(res?.ok ? res.state : { ok: false, error: res?.error || '' });
                        } finally {
                          setLiveStateLoading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/8 hover:bg-white/15 text-[10px] font-semibold text-[#CBD5E1] disabled:opacity-50"
                    >
                      <RefreshIcon className={`w-3 h-3 ${liveStateLoading ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>
                </div>
                {analysisProgress ? (
                  <div className="flex items-center gap-2 text-[11px] text-[#93C5FD]">
                    <span className="w-2 h-2 rounded-full bg-[#60A5FA] animate-ping shrink-0" />
                    <span>{analysisProgress.message || 'AI sedang menganalisa cara membaca state game ini...'}</span>
                  </div>
                ) : liveState?.ok ? (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-[#F3F5F9]">{liveState.summaryLine}</div>
                    {liveState.analysisSummary && (
                      <div className="text-[11px] text-emerald-200/80">{liveState.analysisSummary}</div>
                    )}
                    {Array.isArray(liveState.displayFields) && liveState.displayFields.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {liveState.displayFields.map((df) => (
                          <span
                            key={df.name || df.label}
                            className="px-2 py-0.5 rounded-lg bg-black/35 border border-white/10 text-[#E2E8F0]"
                          >
                            <span className="text-[#8B98B0]">{df.label}: </span>
                            <span className="font-semibold text-white">{String(df.value)}</span>
                          </span>
                        ))}
                      </div>
                    ) : liveState.fields ? (
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {(liveState.fields.hearts ||
                          (liveState.fields.currentHearts != null && liveState.fields.maxHearts != null)) && (
                          <span className="px-2 py-0.5 rounded-lg bg-black/35 border border-white/10 text-rose-200">
                            {liveState.fields.hearts ||
                              `${liveState.fields.currentHearts}/${liveState.fields.maxHearts} Hearts`}
                          </span>
                        )}
                        {liveState.fields.location && (
                          <span className="px-2 py-0.5 rounded-lg bg-black/35 border border-white/10 text-[#93C5FD]">
                            {liveState.fields.location}
                            {liveState.fields.era
                              ? ` (${liveState.fields.era})`
                              : liveState.fields.district
                                ? ` (${liveState.fields.district})`
                                : ''}
                          </span>
                        )}
                        {liveState.fields.level != null && (
                          <span className="px-2 py-0.5 rounded-lg bg-black/35 border border-white/10 text-[#FBBF24]">
                            Level {liveState.fields.level}
                            {liveState.fields.inGameDay != null ? ` • Hari ${liveState.fields.inGameDay}` : ''}
                          </span>
                        )}
                        {liveState.fields.calendar && (
                          <span className="px-2 py-0.5 rounded-lg bg-black/35 border border-white/10 text-[#93C5FD]">
                            {liveState.fields.calendar}
                            {liveState.fields.timeZone ? ` • ${liveState.fields.timeZone}` : ''}
                          </span>
                        )}
                        {liveState.fields.uniquePalsCaptured > 0 && (
                          <span className="px-2 py-0.5 rounded-lg bg-black/35 border border-white/10 text-emerald-200">
                            {liveState.fields.uniquePalsCaptured} Spesies Pal ({liveState.fields.totalPalsCaptured} Total)
                          </span>
                        )}
                        {(liveState.fields.activeQuests?.[0] || liveState.fields.questFlags?.[0]) && (
                          <span className="px-2 py-0.5 rounded-lg bg-black/35 border border-white/10 text-[#C4B5FD]">
                            Misi: {liveState.fields.activeQuests?.[0] || liveState.fields.questFlags?.[0]}
                          </span>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#A6B0C3]">
                    {liveStateLoading
                      ? 'Membaca data progress terbaru...'
                      : liveState?.error || 'Belum ada save/state terbaca. Klik "Analisis AI" untuk analisa otomatis.'}
                  </div>
                )}
              </div>
            )}

            {/* Genres & Tags */}
            {(genres.length > 0 || (game.tags || []).length > 0) && (
              <div className="flex flex-wrap gap-2 mb-5">
                {genres.map((g) => (
                  <span key={`g-${g}`} className="px-3 py-1 rounded-full text-xs bg-white/6 text-[#A6B0C3] border border-white/10">
                    {g}
                  </span>
                ))}
                {(game.tags || []).map((t) => (
                  <span key={`t-${t}`} className="px-3 py-1 rounded-full text-xs bg-[#5B9BFF]/15 text-[#7AB0FF] border border-[#5B9BFF]/30">
                    #{t}
                  </span>
                ))}
              </div>
            )}

            {/* Description */}
            {game.metadata?.description ? (
              <p className="text-sm leading-relaxed text-[#A6B0C3] mb-8 max-w-3xl">
                {game.metadata.description}
              </p>
            ) : (
              <p className="text-sm text-[#8B98B0] italic mb-8">
                Belum ada deskripsi. Klik &ldquo;Refresh Metadata&rdquo; untuk mengambil info, logo, trailer HD, &amp; galeri screenshot otomatis.
              </p>
            )}
          </div>
        </div>

        {/* In-Game Screenshot Gallery */}
        {screenshots.length > 0 && (
          <section className="mt-8">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#8B98B0] mb-3">
              Galeri Screenshot
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5">
              {screenshots.map((shotUrl, idx) => (
                <button
                  key={`${shotUrl}-${idx}`}
                  onClick={() => setLightboxIdx(idx)}
                  className="group relative aspect-video rounded-xl overflow-hidden bg-[#10141E] border border-white/10 hover:border-white/35 transition"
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

        {/* Technical Path Info */}
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-3 p-4 rounded-2xl bg-[#10141E]/70 border border-white/8 text-xs">
          <div className="min-w-0">
            <div className="text-[#8B98B0] mb-1">
              {game.launchType === 'uri' ? 'Launch URI' : 'Executable Path'}
            </div>
            <div className="font-mono text-[#A6B0C3] truncate" title={game.launchType === 'uri' ? game.launchUri : game.path}>
              {game.launchType === 'uri' ? game.launchUri : game.path || '-'}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[#8B98B0] mb-1">Launch Arguments</div>
            <div className="font-mono text-[#A6B0C3] truncate">
              {game.launchArgs || '(Tidak ada)'}
            </div>
          </div>
        </div>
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
    </motion.div>
  );
}
