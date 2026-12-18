import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { GameCover } from './GameCover.jsx';
import { CollectorCase3D } from './CollectorCase3D.jsx';
import { KineticImpactSparks } from './KineticImpactSparks.jsx';
import { ControllerHud } from './ControllerHud.jsx';
import { TrailerBackdrop } from './TrailerBackdrop.jsx';
import { WebGLAuroraCanvas } from './WebGLAuroraCanvas.jsx';
import { TelemetryPill } from './TelemetryPill.jsx';
import { findNextSpatialTarget } from '../hooks/useSpatialNav.js';
import {
  GamepadIcon,
  PauseIcon,
  PlayIcon,
  SearchIcon,
  SlidersIcon,
  SparklesIcon,
  StarIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons.jsx';
import { formatLastPlayed, formatPlaytime, sourceBadgeClasses, sourceDisplayName } from '../utils/format.js';
import logoUnrendered from '../assets/unrendered/logo/logo-unrendered.png';

const AZ_LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];

const DEFAULT_CATEGORIES = [
  { id: 'all', label: 'Semua' },
  { id: 'recent', label: 'Terakhir' },
  { id: 'favorites', label: 'Favorit' },
  { id: 'steam', label: 'Steam' },
  { id: 'epic', label: 'Epic' },
  { id: 'local', label: 'Lokal' },
];

export function BigPictureView({
  games,
  categories = DEFAULT_CATEGORIES,
  activeCategory,
  focusedIndex,
  runningMap,
  anyGameRunning = false,
  isSuspended = false,
  themePreset = 'unrendered',
  gamepadConnected = false,
  inputMode = 'pointer',
  glyphFamily,
  ambientPalette,
  autoPlayTrailers = true,
  onEnsureTrailer,
  onTrailerAudioActive,
  onSelectCategory,
  onFocusIndex,
  onLaunch,
  onOpenDetail,
  onToggleFavorite,
  onOpenControlCenter,
  aiEnabled = false,
  onOpenAi,
  onOpenSearch,
  onExitBigPicture,
}) {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );
  const [logoFailed, setLogoFailed] = useState(false);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerPaused, setTrailerPaused] = useState(false);
  const [videoState, setVideoState] = useState({ ready: false, playing: false, height: 0 });
  const [bpZone, setBpZone] = useState('carousel'); // 'topbar' | 'hero' | 'az' | 'carousel'
  const [navDir, setNavDir] = useState(1);
  const [wipeSeq, setWipeSeq] = useState(0);
  const [sparkSeq, setSparkSeq] = useState(0);
  const [elasticOffset, setElasticOffset] = useState(0);
  const bpRootRef = useRef(null);
  const cardRefs = useRef([]);
  const triedTrailerRef = useRef(new Set());
  const prevIndexRef = useRef(0);
  const prevGameIdRef = useRef('');
  const carouselScrollRef = useRef(null);
  const dragStateRef = useRef({ down: false, dragged: false, startX: 0, startScrollLeft: 0 });

  useEffect(() => {
    const t = setInterval(() => {
      setClock(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(t);
  }, []);

  const safeIndex = games.length > 0 ? Math.max(0, Math.min(focusedIndex, games.length - 1)) : 0;
  const activeGame = games[safeIndex] || null;
  const isRunning = activeGame ? Boolean(runningMap[activeGame.id]) : false;

  useEffect(() => {
    setLogoFailed(false);
    setTrailerPaused(false);
  }, [activeGame?.id, activeGame?.logo]);

  useEffect(() => {
    const nextId = activeGame?.id || '';
    if (nextId && prevGameIdRef.current && nextId !== prevGameIdRef.current) {
      setNavDir(safeIndex >= prevIndexRef.current ? 1 : -1);
      setWipeSeq((n) => n + 1);
      setSparkSeq((n) => n + 1);
    }
    prevIndexRef.current = safeIndex;
    prevGameIdRef.current = nextId;
  }, [activeGame?.id, safeIndex]);

  useEffect(() => {
    onTrailerAudioActive?.(Boolean(videoState.playing && !trailerMuted && !anyGameRunning && !isSuspended));
    return () => onTrailerAudioActive?.(false);
  }, [videoState.playing, trailerMuted, anyGameRunning, isSuspended, onTrailerAudioActive]);

  // On-demand 1080p official trailer resolution if activeGame lacks trailerUrl
  useEffect(() => {
    if (!autoPlayTrailers || anyGameRunning || isSuspended || !activeGame || activeGame.metadata?.trailerUrl) {
      return undefined;
    }
    if (triedTrailerRef.current.has(activeGame.id)) return undefined;

    const timer = setTimeout(() => {
      triedTrailerRef.current.add(activeGame.id);
      onEnsureTrailer?.(activeGame.id);
    }, 350);

    return () => clearTimeout(timer);
  }, [activeGame, autoPlayTrailers, anyGameRunning, isSuspended, onEnsureTrailer]);

  useEffect(() => {
    const el = cardRefs.current[safeIndex];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [safeIndex, games.length]);

  const showLogo = Boolean(activeGame?.logo) && !logoFailed;
  const trailerUrl = activeGame?.metadata?.trailerUrl || '';
  const globalPaused = anyGameRunning || isSuspended;

  const letterFirstIndexMap = useMemo(() => {
    const map = new Map();
    games.forEach((g, i) => {
      const ch = String(g.name || '').trim().charAt(0).toUpperCase();
      const key = /[A-Z]/.test(ch) ? ch : '#';
      if (!map.has(key)) map.set(key, i);
    });
    return map;
  }, [games]);

  const activeLetter = useMemo(() => {
    const ch = String(activeGame?.name || '').trim().charAt(0).toUpperCase();
    return /[A-Z]/.test(ch) ? ch : '#';
  }, [activeGame?.name]);

  const handleJumpLetter = useCallback(
    (letter) => {
      const idx = letterFirstIndexMap.get(letter);
      if (typeof idx === 'number') {
        onFocusIndex?.(idx);
      } else {
        onOpenSearch?.(letter === '#' ? '' : letter);
      }
    },
    [letterFirstIndexMap, onFocusIndex, onOpenSearch]
  );

  useEffect(() => {
    const ZONES = ['topbar', 'hero', 'az', 'carousel'];
    const focusFirstInZone = (zone) => {
      const root = bpRootRef.current;
      if (!root) return;
      if (zone === 'carousel') {
        if (document.activeElement && root.contains(document.activeElement)) {
          document.activeElement.blur();
        }
        return;
      }
      const first =
        root.querySelector(`[data-nav-item][data-bp-zone="${zone}"][data-az-active="true"]:not([disabled])`) ||
        root.querySelector(`[data-nav-item][data-bp-zone="${zone}"]:not([disabled])`);
      first?.focus();
    };

    const onBpNav = (e) => {
      const detail = e?.detail;
      if (!detail?.action) return;
      const action = detail.action;
      const root = bpRootRef.current;
      if (!root) return;

      if (action === 'up' || action === 'down') {
        const curIdx = ZONES.indexOf(bpZone);
        const nextIdx =
          action === 'up'
            ? Math.max(0, curIdx - 1)
            : Math.min(ZONES.length - 1, curIdx + 1);
        const nextZone = ZONES[nextIdx];
        if (nextZone !== bpZone) {
          setBpZone(nextZone);
          focusFirstInZone(nextZone);
        } else if (nextZone !== 'carousel') {
          const nextEl = findNextSpatialTarget(
            root,
            document.activeElement,
            action,
            `[data-nav-item][data-bp-zone="${nextZone}"]:not([disabled])`
          );
          nextEl?.focus();
        }
        detail.handled = true;
        return;
      }

      if (bpZone === 'carousel') return;

      if (action === 'left' || action === 'right') {
        const nextEl = findNextSpatialTarget(
          root,
          root.contains(document.activeElement) ? document.activeElement : null,
          action,
          `[data-nav-item][data-bp-zone="${bpZone}"]:not([disabled])`
        );
        nextEl?.focus();
        detail.handled = true;
        return;
      }

      if (action === 'confirm') {
        const activeEl = document.activeElement;
        if (activeEl && root.contains(activeEl) && typeof activeEl.click === 'function') {
          activeEl.click();
          detail.handled = true;
        }
      }
    };

    window.addEventListener('gc-bp-nav', onBpNav);
    return () => window.removeEventListener('gc-bp-nav', onBpNav);
  }, [bpZone]);

  return (
    <motion.div
      ref={bpRootRef}
      data-mode="big-picture"
      data-input-mode={inputMode}
      data-theme={themePreset}
      initial={{ opacity: 0, scale: 1.02 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="fixed inset-0 z-40 flex flex-col justify-between bg-[var(--theme-bg)] unr-dot-matrix text-[#DCEBD2] overflow-hidden p-2.5"
    >
      <div className="unr-frame relative flex-1 min-h-0 flex flex-col justify-between overflow-hidden" style={{ padding: '1.5rem 2rem' }}>
        <span className="unr-corner unr-corner--tl" />
        <span className="unr-corner unr-corner--tr" />
        <span className="unr-corner unr-corner--bl" />
        <span className="unr-corner unr-corner--br" />

      {/* Full-Bleed 1080p Official Trailer + UNRENDERED Scrims */}
      <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
        {activeGame && (
          <TrailerBackdrop
            game={activeGame}
            trailerUrl={trailerUrl}
            enabled={autoPlayTrailers}
            prefer1080p
            startDelayMs={650}
            videoOpacityClass="opacity-95"
            muted={trailerMuted}
            paused={globalPaused || trailerPaused}
            onVideoStateChange={setVideoState}
          />
        )}
        <WebGLAuroraCanvas
          primaryRgb={ambientPalette?.primary}
          secondaryRgb={ambientPalette?.secondary}
          themePreset={themePreset}
          pulseKey={activeGame?.id}
          paused={globalPaused || videoState.playing}
          className="absolute inset-0"
        />
        <div className="unr-bayer-dither absolute inset-0" />
        {themePreset === 'cyber-deck' && <div className="cyber-grid-overlay absolute inset-0" />}
        {wipeSeq > 0 && (
          <div
            key={wipeSeq}
            className={`kinetic-diagonal-wipe ${
              navDir >= 0 ? 'kinetic-diagonal-wipe--right' : 'kinetic-diagonal-wipe--left'
            }`}
          />
        )}
        <div className="cinema-grain absolute inset-0" />
        <div className="theme-hero-scrim-v absolute inset-0" />
        <div className="theme-hero-scrim-h absolute inset-0" />
      </div>

      {/* Top Floating Translucent Console Dock Bar */}
      <header className="relative z-10 flex items-center justify-between gap-4 pb-3 border-b border-[#D8FF3D]/16">
        <div className="flex items-center gap-3 overflow-x-auto no-scrollbar py-0.5">
          <div className="flex items-center gap-2 pr-3 border-r border-[#D8FF3D]/25 shrink-0">
            <img
              src={logoUnrendered}
              alt="UNRENDERED"
              className="w-7 h-7 rounded-[6px] border border-[#D8FF3D] [image-rendering:pixelated]"
            />
            <div className="leading-none">
              <div className="unr-kicker text-[8px] text-[#D8FF3D]">UNRENDERED</div>
              <div className="text-[10px] font-semibold text-[#DCEBD2]/70 tracking-wider mt-0.5">LAUNCHER · 10-FOOT</div>
            </div>
          </div>

          <span className="px-2 py-1 rounded-[5px] bg-[#12340A] border border-[#D8FF3D]/55 unr-kicker text-[7px] text-[#D8FF3D] shrink-0">
            {glyphFamily === 'playstation' ? 'L1' : 'LB'}
          </span>
          <div className="flex items-center gap-1 p-[3px] rounded-[10px] bg-[#0D2405]/75 border border-[#D8FF3D]/18">
            {categories.map((cat) => {
              const active = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => onSelectCategory(cat.id)}
                  className={`relative px-3.5 py-1.5 rounded-[8px] text-[13px] transition shrink-0 ${
                    active
                      ? 'text-[#071801] font-extrabold'
                      : 'text-[#DCEBD2]/70 font-semibold hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="bpCatPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-[8px] bg-[#D8FF3D] shadow-[0_2px_12px_rgba(216,255,61,0.3)] -z-10"
                    />
                  )}
                  {cat.label}
                </button>
              );
            })}
          </div>
          <span className="px-2 py-1 rounded-[5px] bg-[#12340A] border border-[#D8FF3D]/55 unr-kicker text-[7px] text-[#D8FF3D] shrink-0">
            {glyphFamily === 'playstation' ? 'R1' : 'RB'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {trailerUrl && autoPlayTrailers && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#071801]/90 border border-[#D8FF3D]/45">
              {videoState.playing && (
                <span className="inline-flex items-center gap-1.5 unr-kicker text-[7px] text-[#D8FF3D] px-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                  TRAILER {videoState.height ? `${videoState.height}p` : ''}
                </span>
              )}
              <button
                onClick={() => setTrailerMuted((m) => !m)}
                className="p-1 rounded-full text-white hover:bg-white/14"
                title={trailerMuted ? 'Nyalakan suara trailer' : 'Bisukan trailer'}
              >
                {trailerMuted ? <VolumeOffIcon className="w-4 h-4" /> : <VolumeOnIcon className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setTrailerPaused((p) => !p)}
                className="p-1 rounded-full text-white hover:bg-white/14"
                title={trailerPaused ? 'Putar trailer' : 'Jeda trailer'}
              >
                {trailerPaused ? <PlayIcon className="w-4 h-4" /> : <PauseIcon className="w-4 h-4" />}
              </button>
            </div>
          )}

          {(inputMode !== 'pointer' || bpZone !== 'carousel') && (
            <span className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--theme-surface)]/85 border border-[var(--theme-accent)]/50 unr-kicker text-[6.5px] text-[var(--theme-accent)] shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--theme-accent)] animate-pulse" />
              KONTROL:{' '}
              {bpZone === 'carousel'
                ? 'CAROUSEL'
                : bpZone === 'az'
                  ? 'LONCAT A–Z'
                  : bpZone === 'hero'
                    ? 'AKSI HERO'
                    : 'MENU ATAS'}
            </span>
          )}

          <TelemetryPill suspended={globalPaused} gamepadConnected={gamepadConnected} />

          <span className="unr-terminal text-[22px] text-white tabular-nums px-1">{clock}</span>

          <button
            data-nav-item="true"
            data-bp-zone="topbar"
            onClick={() => onOpenSearch?.('')}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-[9px] bg-[#0D2405]/75 border border-white/14 text-xs font-bold text-[#DCEBD2] hover:text-[#D8FF3D] hover:border-[#D8FF3D]/60 transition"
            title="Cari Game (Ctrl+K)"
          >
            <SearchIcon className="w-4 h-4 text-[#D8FF3D]" />
            Cari
          </button>

          {aiEnabled && (
          <button
            data-nav-item="true"
            data-bp-zone="topbar"
            onClick={() => onOpenAi?.(activeGame)}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-[9px] bg-[#884CFA]/25 border border-[#884CFA] text-xs font-bold text-white hover:bg-[#884CFA]/40 transition"
            title="AI Companion (Ctrl+Shift+A)"
          >
            <SparklesIcon className="w-4 h-4 text-[#D7C2FF]" />
            AI
          </button>
          )}

          <button
            data-nav-item="true"
            data-bp-zone="topbar"
            onClick={onOpenControlCenter}
            className="w-9 h-9 inline-flex items-center justify-center rounded-[9px] bg-[#0D2405]/75 border border-white/12 text-[#DCEBD2] hover:text-[#D8FF3D] hover:border-[#D8FF3D]/60 transition"
            title="Control Center"
            aria-label="Control Center"
          >
            <SlidersIcon className="w-4 h-4" />
          </button>

          <button
            data-nav-item="true"
            data-bp-zone="topbar"
            onClick={onExitBigPicture}
            className="inline-flex items-center gap-2 px-3.5 h-9 rounded-[9px] bg-[#0D2405]/75 border border-white/12 text-xs font-bold text-white hover:border-[#D8FF3D]/60 transition"
          >
            <GamepadIcon className="w-4 h-4 text-[#D8FF3D]" />
            Mode Desktop
          </button>
        </div>
      </header>

      {/* Mid-Left 10-Foot Hero Stage + 3D Collector Case Showcase */}
      <main className="relative z-10 flex-1 flex items-center justify-between gap-8 py-2">
        <div className="flex-1 min-w-0 max-w-2xl">
          {activeGame ? (
            <div key={activeGame.id}>
              <div className="kinetic-wave-lead">
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className={`px-2.5 py-0.5 rounded-[7px] unr-kicker text-[8px] uppercase border ${sourceBadgeClasses(activeGame.source)}`}>
                    {sourceDisplayName(activeGame.source)}
                  </span>
                  {isRunning && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[7px] unr-kicker text-[8px] bg-[#12340A]/90 text-[#D8FF3D] border border-[#D8FF3D]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                      PLAYING
                    </span>
                  )}
                  {activeGame.metadata?.genres?.slice(0, 3).map((g) => (
                    <span
                      key={g}
                      className="text-[11px] font-bold uppercase tracking-widest text-[#DCEBD2]/70"
                    >
                      · {g}
                    </span>
                  ))}
                </div>

                {showLogo ? (
                  <img
                    src={activeGame.logo}
                    alt={activeGame.name}
                    onError={() => setLogoFailed(true)}
                    className="max-h-28 max-w-md object-contain mb-3 drop-shadow-[0_14px_34px_rgba(0,0,0,0.95)]"
                  />
                ) : (
                  <h1 className="unr-hero-title text-5xl md:text-[62px] leading-[0.92] uppercase text-white mb-2.5 line-clamp-2">
                    {activeGame.name}
                  </h1>
                )}

                <div className="w-24 h-1 rounded-full bg-[#D8FF3D] mb-3" />
              </div>

              <div className="kinetic-wave-support-a">
                {activeGame.metadata?.description && (
                  <p className="text-base text-[#DCEBD2]/90 line-clamp-2 mb-4 max-w-2xl leading-relaxed">
                    {activeGame.metadata.description}
                  </p>
                )}

                {/* Activity & Playtime Telemetry Left-Accent Cards (10-Foot Scale) */}
                <div className="flex flex-wrap items-center gap-3 mb-5">
                  <div className="px-4 py-2 rounded-[10px] bg-[#0D2405]/78 border border-white/12 border-l-[3px] border-l-[#D8FF3D]">
                    <div className="text-xs uppercase tracking-wider font-semibold text-[#DCEBD2]/70">Playtime</div>
                    <div className="unr-terminal text-[22px] leading-tight text-white">{formatPlaytime(activeGame.playtimeMinutes)}</div>
                  </div>
                  <div className="px-4 py-2 rounded-[10px] bg-[#0D2405]/78 border border-white/12 border-l-[3px] border-l-[#2FA8FF]">
                    <div className="text-xs uppercase tracking-wider font-semibold text-[#DCEBD2]/70">Terakhir Main</div>
                    <div className="unr-terminal text-[22px] leading-tight text-white">{formatLastPlayed(activeGame.lastPlayedAt)}</div>
                  </div>
                  {activeGame.metadata?.rating ? (
                    <div className="px-4 py-2 rounded-[10px] bg-[#0D2405]/78 border border-white/12 border-l-[3px] border-l-[#FFB020]">
                      <div className="text-xs uppercase tracking-wider font-semibold text-[#DCEBD2]/70">Rating</div>
                      <div className="unr-terminal text-[22px] leading-tight text-[#FFB020]">★ {activeGame.metadata.rating}</div>
                    </div>
                  ) : null}
                  {activeGame.metadata?.released ? (
                    <div className="px-4 py-2 rounded-[10px] bg-[#0D2405]/78 border border-white/12">
                      <div className="text-xs uppercase tracking-wider font-semibold text-[#DCEBD2]/70">Rilis</div>
                      <div className="unr-terminal text-[22px] leading-tight text-white">{activeGame.metadata.released}</div>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="kinetic-wave-support-b flex items-center gap-3">
                <div className="relative inline-flex">
                  <KineticImpactSparks fireKey={sparkSeq} />
                  <button
                    data-nav-item="true"
                    data-bp-zone="hero"
                    onClick={() => {
                      setSparkSeq((n) => n + 1);
                      onLaunch(activeGame.id);
                    }}
                    disabled={isRunning}
                    className={`relative z-10 inline-flex items-center gap-2.5 px-6 h-12 rounded-[11px] text-base font-extrabold transition ${
                      isRunning
                        ? 'bg-[#D8FF3D]/20 text-[#D8FF3D] border border-[#D8FF3D]/55'
                        : 'bg-[#D8FF3D] text-[#071801] shadow-[0_8px_24px_rgba(216,255,61,0.28),3px_3px_0_#020800] hover:bg-[#E4FF75] hover:scale-[1.02]'
                    }`}
                  >
                    <PlayIcon className="w-5 h-5" />
                    {isRunning ? 'Sedang Berjalan' : 'Mainkan Sekarang'}
                  </button>
                </div>

                <button
                  data-nav-item="true"
                  data-bp-zone="hero"
                  onClick={() => onOpenDetail(activeGame.id)}
                  className="px-5 h-12 rounded-[11px] bg-[#12340A]/90 border border-[#D8FF3D]/55 text-sm font-bold text-white hover:border-[#D8FF3D] transition"
                >
                  Detail &amp; Galeri
                </button>

                <button
                  data-nav-item="true"
                  data-bp-zone="hero"
                  onClick={() => onToggleFavorite(activeGame)}
                  className={`w-12 h-12 inline-flex items-center justify-center rounded-[11px] bg-[#12340A]/80 border transition ${
                    activeGame.favorite
                      ? 'text-[#FFB020] border-[#FFB020]/60'
                      : 'text-[#DCEBD2]/75 border-white/12 hover:text-[#D8FF3D]'
                  }`}
                  aria-label="Favorit"
                >
                  <StarIcon filled={activeGame.favorite} className="w-5 h-5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="glass-pill p-8 rounded-xl">
              <h2 className="text-2xl font-bold text-white mb-2">Tidak ada game di kategori ini</h2>
              <p className="text-sm text-[#DCEBD2]/75">
                Tekan {glyphFamily === 'playstation' ? 'L1 / R1' : 'LB / RB'} untuk pindah kategori atau keluar ke Mode Desktop untuk menambahkan game.
              </p>
            </div>
          )}
        </div>

        {activeGame && (
          <div className="hidden lg:flex shrink-0 items-center justify-center">
            <CollectorCase3D
              game={activeGame}
              themePreset={themePreset}
              direction={navDir}
              paused={globalPaused}
              navZone="hero"
            />
          </div>
        )}
      </main>

      {/* Couch Quick-Jump A–Z Scrubber + Bottom Kinetic 3D Coverflow Carousel */}
      <section className="relative z-10 pb-8 space-y-2">
        {games.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar px-2 py-1 rounded-[10px] bg-[#041000]/75 border border-white/10">
            <span className="unr-kicker text-[7px] text-[#D8FF3D] px-2 shrink-0">LONCAT A–Z</span>
            {AZ_LETTERS.map((letter) => {
              const hasMatch = letterFirstIndexMap.has(letter);
              const isCur = activeLetter === letter;
              return (
                <button
                  key={letter}
                  data-nav-item="true"
                  data-bp-zone="az"
                  data-az-active={isCur ? 'true' : undefined}
                  type="button"
                  onClick={() => handleJumpLetter(letter)}
                  className={`min-w-7 h-7 px-1.5 rounded-[6px] text-xs font-bold transition shrink-0 ${
                    isCur
                      ? 'bg-[#D8FF3D] text-[#071801] shadow-[0_0_10px_rgba(216,255,61,0.35)]'
                      : hasMatch
                        ? 'text-white hover:bg-white/12 hover:text-[#D8FF3D]'
                        : 'text-[#DCEBD2]/30 hover:text-[#DCEBD2]/70'
                  }`}
                >
                  {letter}
                </button>
              );
            })}
          </div>
        )}

        {games.length > 0 && (
          <div className="reflection-floor">
            <div
              ref={carouselScrollRef}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                const el = carouselScrollRef.current;
                if (!el) return;
                dragStateRef.current = {
                  down: true,
                  dragged: false,
                  startX: e.clientX,
                  startScrollLeft: el.scrollLeft,
                };
              }}
              onPointerMove={(e) => {
                const d = dragStateRef.current;
                const el = carouselScrollRef.current;
                if (!d.down || !el) return;
                const dx = e.clientX - d.startX;
                if (Math.abs(dx) > 5) d.dragged = true;
                if (!d.dragged) return;
                const nextScroll = d.startScrollLeft - dx;
                const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
                if (nextScroll < 0) {
                  el.scrollLeft = 0;
                  setElasticOffset(Math.tanh(-nextScroll / 160) * 42);
                } else if (nextScroll > maxScroll) {
                  el.scrollLeft = maxScroll;
                  setElasticOffset(-Math.tanh((nextScroll - maxScroll) / 160) * 42);
                } else {
                  el.scrollLeft = nextScroll;
                  if (elasticOffset !== 0) setElasticOffset(0);
                }
              }}
              onPointerUp={() => {
                dragStateRef.current.down = false;
                setElasticOffset(0);
              }}
              onPointerCancel={() => {
                dragStateRef.current.down = false;
                setElasticOffset(0);
              }}
              onPointerLeave={() => {
                dragStateRef.current.down = false;
                setElasticOffset(0);
              }}
              className="flex items-center gap-5 overflow-x-auto no-scrollbar px-4 py-6 cursor-grab active:cursor-grabbing"
              style={{
                perspective: '1100px',
                transform: `translate3d(${elasticOffset}px, 0, 0)`,
                transition: dragStateRef.current.down
                  ? 'none'
                  : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
              }}
            >
              {games.map((game, idx) => {
                const delta = idx - safeIndex;
                const dist = Math.abs(delta);
                const focused = delta === 0;
                const cardFocused = focused && bpZone === 'carousel';
                const cardDimmedFocus = focused && bpZone !== 'carousel';
                const running = Boolean(runningMap[game.id]);
                const rotateY = Math.max(-14, Math.min(14, delta * -5));
                const scale = cardFocused ? 1.09 : cardDimmedFocus ? 1.02 : Math.max(0.84, 1 - dist * 0.045);
                const translateY = cardFocused ? -6 : cardDimmedFocus ? -2 : Math.min(8, dist * 2);
                const opacity = focused ? (bpZone === 'carousel' ? 1 : 0.85) : Math.max(0.55, 1 - dist * 0.14);

                return (
                  <button
                    key={game.id}
                    ref={(el) => {
                      cardRefs.current[idx] = el;
                    }}
                    onClick={() => {
                      if (dragStateRef.current.dragged) {
                        dragStateRef.current.dragged = false;
                        return;
                      }
                      if (cardFocused) onLaunch(game.id);
                      else {
                        setBpZone('carousel');
                        onFocusIndex(idx);
                      }
                    }}
                    style={{
                      transform: `perspective(1000px) rotateY(${rotateY}deg) translateY(${translateY}px) scale(${scale})`,
                      opacity,
                      boxShadow: cardFocused
                        ? '0 0 0 2px #FFFFFF, 4px 4px 0 var(--theme-accent), 0 14px 32px rgba(var(--theme-accent-rgb), 0.30)'
                        : cardDimmedFocus
                          ? '0 10px 24px rgba(0, 0, 0, 0.78)'
                          : '0 10px 24px rgba(0, 0, 0, 0.72)',
                    }}
                    className={`relative shrink-0 w-36 aspect-[2/3] rounded-[14px] overflow-hidden bg-[#0D2405] transition-[transform,opacity,border-color] duration-250 ease-out ${
                      cardFocused
                        ? 'z-20 border-2 border-[#D8FF3D]'
                        : cardDimmedFocus
                          ? 'z-10 border border-white/30'
                          : 'border border-white/10 hover:opacity-100'
                    }`}
                  >
                    <GameCover game={game} variant="cover" />
                    {focused && (
                      <div
                        aria-hidden="true"
                        className="fresnel-rim pointer-events-none absolute inset-0 rounded-[14px] opacity-100"
                      />
                    )}
                    {running && (
                      <span className="absolute top-2.5 left-2.5 w-2.5 h-2.5 rounded-full bg-[#D8FF3D] ring-2 ring-[#071801] animate-pulse" />
                    )}
                    {game.favorite && (
                      <span className="absolute top-2.5 right-2.5 text-[#FFB020]">
                        <StarIcon filled className="w-3.5 h-3.5 drop-shadow" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <ControllerHud
        visible
        glyphFamily={glyphFamily}
        hints={[
          { key: 'confirm', label: 'Mainkan' },
          { key: 'quickPlay', label: 'Detail' },
          { key: 'secondary', label: 'Favorit' },
          { key: 'bumpers', label: 'Kategori' },
          { key: 'menu', label: 'Control Center' },
        ]}
      />
      </div>
    </motion.div>
  );
}
