import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { GameCover } from './GameCover.jsx';
import { ControllerHud } from './ControllerHud.jsx';
import { TrailerBackdrop } from './TrailerBackdrop.jsx';
import { WebGLAuroraCanvas } from './WebGLAuroraCanvas.jsx';
import { TelemetryPill } from './TelemetryPill.jsx';
import {
  GamepadIcon,
  PauseIcon,
  PlayIcon,
  SettingsIcon,
  SparklesIcon,
  StarIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './Icons.jsx';
import { formatLastPlayed, formatPlaytime, sourceBadgeClasses, sourceDisplayName } from '../utils/format.js';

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
  themePreset = 'obsidian-ps5',
  gamepadConnected = false,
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
  onOpenAi,
  onExitBigPicture,
}) {
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );
  const [logoFailed, setLogoFailed] = useState(false);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerPaused, setTrailerPaused] = useState(false);
  const [videoState, setVideoState] = useState({ ready: false, playing: false, height: 0 });
  const cardRefs = useRef([]);
  const triedTrailerRef = useRef(new Set());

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

  return (
    <motion.div
      data-mode="big-picture"
      initial={{ opacity: 0, scale: 1.02 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.25 }}
      className="fixed inset-0 z-40 flex flex-col justify-between bg-[var(--theme-bg)] text-[#F3F5F9] overflow-hidden"
      style={{ padding: 'var(--shell-pad)' }}
    >
      {/* Full-Bleed 1080p Official Trailer + WebGL2 Volumetric Aurora Backdrop */}
      <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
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
          paused={globalPaused}
          className="absolute inset-0"
        />
        {themePreset === 'cyber-deck' && <div className="cyber-grid-overlay absolute inset-0" />}
        <div className="cinema-grain absolute inset-0" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#06080D] via-[#06080D]/26 to-[#06080D]/52" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#06080D]/90 via-[#06080D]/34 to-transparent" />
      </div>

      {/* Top Floating Spatial Dock Bar */}
      <header className="relative z-10 flex items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1">
          <span className="glass-pill px-2.5 py-1 rounded-full text-xs font-bold text-[#A6B0C3] shrink-0">
            {glyphFamily === 'playstation' ? 'L1' : 'LB'}
          </span>
          {categories.map((cat) => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => onSelectCategory(cat.id)}
                className={`relative px-4 py-1.5 rounded-full text-sm font-semibold transition shrink-0 ${
                  active
                    ? 'text-[#080A0F]'
                    : 'glass-pill text-[#A6B0C3] hover:bg-white/14 hover:text-[#F3F5F9]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="bpCatPill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-[#F3F5F9] shadow-md -z-10"
                  />
                )}
                {cat.label}
              </button>
            );
          })}
          <span className="glass-pill px-2.5 py-1 rounded-full text-xs font-bold text-[#A6B0C3] shrink-0">
            {glyphFamily === 'playstation' ? 'R1' : 'RB'}
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {trailerUrl && autoPlayTrailers && (
            <div className="glass-pill inline-flex items-center gap-1.5 px-3 py-1 rounded-full">
              {videoState.playing && (
                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-[#34D399] px-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse" />
                  TRAILER {videoState.height ? `${videoState.height}p` : ''}
                </span>
              )}
              <button
                onClick={() => setTrailerMuted((m) => !m)}
                className="p-1 rounded-full text-[#F3F5F9] hover:bg-white/14"
                title={trailerMuted ? 'Nyalakan suara trailer' : 'Bisukan trailer'}
              >
                {trailerMuted ? <VolumeOffIcon className="w-4 h-4" /> : <VolumeOnIcon className="w-4 h-4" />}
              </button>
              <button
                onClick={() => setTrailerPaused((p) => !p)}
                className="p-1 rounded-full text-[#F3F5F9] hover:bg-white/14"
                title={trailerPaused ? 'Putar trailer' : 'Jeda trailer'}
              >
                {trailerPaused ? <PlayIcon className="w-4 h-4" /> : <PauseIcon className="w-4 h-4" />}
              </button>
            </div>
          )}

          <TelemetryPill suspended={globalPaused} gamepadConnected={gamepadConnected} />

          <span className="text-sm font-bold text-[#F3F5F9]/85 tabular-nums px-1">{clock}</span>

          <button
            onClick={() => onOpenAi?.(activeGame)}
            className="glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-[#93C5FD] hover:text-white hover:bg-white/14 transition"
            title="AI Companion (Ctrl+Shift+A)"
          >
            <SparklesIcon className="w-3.5 h-3.5" />
            AI
          </button>

          <button
            onClick={onOpenControlCenter}
            className="glass-pill p-2 rounded-full text-[#A6B0C3] hover:text-white hover:bg-white/14 transition"
            title="Control Center"
            aria-label="Control Center"
          >
            <SettingsIcon className="w-4 h-4" />
          </button>

          <button
            onClick={onExitBigPicture}
            className="glass-pill inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold text-[#F3F5F9] hover:bg-white/14 transition"
          >
            <GamepadIcon className="w-4 h-4 text-[#60A5FA]" />
            Mode Desktop
          </button>
        </div>
      </header>

      {/* Mid-Left 10-Foot Hero Stage + Activity Telemetry Cards */}
      <main className="relative z-10 flex-1 flex flex-col justify-center max-w-3xl py-2">
        <AnimatePresence mode="wait">
          {activeGame ? (
            <motion.div
              key={activeGame.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
            >
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className={`px-3 py-0.5 rounded-full text-xs font-semibold border ${sourceBadgeClasses(activeGame.source)}`}>
                  {sourceDisplayName(activeGame.source)}
                </span>
                {isRunning && (
                  <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-xs font-semibold bg-[#34D399]/20 text-[#34D399] border border-[#34D399]/35">
                    <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
                    Sedang Berjalan
                  </span>
                )}
                {activeGame.metadata?.genres?.slice(0, 3).map((g) => (
                  <span
                    key={g}
                    className="glass-pill px-2.5 py-0.5 rounded-full text-[11px] font-medium text-[#A6B0C3]"
                  >
                    {g}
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
                <h1 className="text-4xl md:text-5xl font-black tracking-tight text-[#F3F5F9] mb-2.5 drop-shadow-lg line-clamp-2">
                  {activeGame.name}
                </h1>
              )}

              {activeGame.metadata?.description && (
                <p className="text-sm text-[#A6B0C3] line-clamp-2 mb-4 max-w-xl">
                  {activeGame.metadata.description}
                </p>
              )}

              {/* Activity & Playtime Telemetry Glass Cards */}
              <div className="flex flex-wrap items-center gap-2.5 mb-5">
                <div className="glass-pill px-3.5 py-2 rounded-xl">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B98B0]">Playtime</div>
                  <div className="text-xs font-bold text-[#F3F5F9]">{formatPlaytime(activeGame.playtimeMinutes)}</div>
                </div>
                <div className="glass-pill px-3.5 py-2 rounded-xl">
                  <div className="text-[10px] uppercase tracking-wider text-[#8B98B0]">Terakhir Main</div>
                  <div className="text-xs font-bold text-[#F3F5F9]">{formatLastPlayed(activeGame.lastPlayedAt)}</div>
                </div>
                {activeGame.metadata?.rating ? (
                  <div className="glass-pill px-3.5 py-2 rounded-xl">
                    <div className="text-[10px] uppercase tracking-wider text-[#8B98B0]">Rating</div>
                    <div className="text-xs font-bold text-[#FBBF24]">★ {activeGame.metadata.rating}</div>
                  </div>
                ) : null}
                {activeGame.metadata?.released ? (
                  <div className="glass-pill px-3.5 py-2 rounded-xl">
                    <div className="text-[10px] uppercase tracking-wider text-[#8B98B0]">Rilis</div>
                    <div className="text-xs font-bold text-[#F3F5F9]">{activeGame.metadata.released}</div>
                  </div>
                ) : null}
              </div>

              <div className="flex items-center gap-3.5">
                <button
                  onClick={() => onLaunch(activeGame.id)}
                  disabled={isRunning}
                  style={
                    isRunning
                      ? undefined
                      : { boxShadow: '0 12px 34px -6px rgba(var(--ambient-rgb), 0.65)' }
                  }
                  className={`inline-flex items-center gap-2.5 px-8 py-3 rounded-full text-base font-bold transition ${
                    isRunning
                      ? 'bg-[#34D399]/20 text-[#34D399] border border-[#34D399]/40'
                      : 'bg-[#F3F5F9] text-[#080A0F] hover:bg-white hover:scale-[1.03]'
                  }`}
                >
                  <PlayIcon className="w-5 h-5" />
                  {isRunning ? 'Sedang Berjalan' : 'Mainkan'}
                </button>

                <button
                  onClick={() => onOpenDetail(activeGame.id)}
                  className="glass-pill px-5 py-3 rounded-full text-sm font-semibold text-[#F3F5F9] hover:bg-white/14 transition"
                >
                  Detail &amp; Galeri
                </button>

                <button
                  onClick={() => onToggleFavorite(activeGame)}
                  className={`glass-pill p-3 rounded-full transition ${
                    activeGame.favorite
                      ? 'text-[#FBBF24] border-[#FBBF24]/40'
                      : 'text-[#A6B0C3] hover:text-white'
                  }`}
                  aria-label="Favorit"
                >
                  <StarIcon filled={activeGame.favorite} className="w-5 h-5" />
                </button>
              </div>
            </motion.div>
          ) : (
            <div className="glass-pill p-8 rounded-2xl">
              <h2 className="text-2xl font-bold mb-2">Tidak ada game di kategori ini</h2>
              <p className="text-sm text-[#A6B0C3]">
                Tekan {glyphFamily === 'playstation' ? 'L1 / R1' : 'LB / RB'} untuk pindah kategori atau keluar ke Mode Desktop untuk menambahkan game.
              </p>
            </div>
          )}
        </AnimatePresence>
      </main>

      {/* Bottom Kinetic 3D Perspective Coverflow Carousel + Reflection Floor */}
      <section className="relative z-10 pb-10">
        {games.length > 0 && (
          <div className="reflection-floor">
            <div
              className="flex items-center gap-5 overflow-x-auto no-scrollbar px-8 py-5"
              style={{ perspective: '1100px' }}
            >
              {games.map((game, idx) => {
                const delta = idx - safeIndex;
                const dist = Math.abs(delta);
                const focused = delta === 0;
                const running = Boolean(runningMap[game.id]);
                const rotateY = Math.max(-14, Math.min(14, delta * -5));
                const scale = focused ? 1.13 : Math.max(0.84, 1 - dist * 0.045);
                const translateY = focused ? -8 : Math.min(8, dist * 2);
                const opacity = focused ? 1 : Math.max(0.52, 1 - dist * 0.14);

                return (
                  <button
                    key={game.id}
                    ref={(el) => {
                      cardRefs.current[idx] = el;
                    }}
                    onClick={() => {
                      if (focused) onLaunch(game.id);
                      else onFocusIndex(idx);
                    }}
                    style={{
                      transform: `perspective(1000px) rotateY(${rotateY}deg) translateY(${translateY}px) scale(${scale})`,
                      opacity,
                      boxShadow: focused
                        ? '0 22px 48px -10px rgba(var(--ambient-rgb), 0.62)'
                        : '0 10px 24px -10px rgba(0, 0, 0, 0.78)',
                    }}
                    className={`relative shrink-0 w-36 aspect-[2/3] rounded-2xl overflow-hidden bg-[#10141E] transition-all duration-300 ease-out ${
                      focused ? 'gp-focus z-20 border border-white/55' : 'border border-white/10 hover:opacity-100'
                    }`}
                  >
                    <GameCover game={game} variant="cover" />
                    {focused && (
                      <div
                        aria-hidden="true"
                        className="fresnel-rim pointer-events-none absolute inset-0 rounded-2xl opacity-100"
                      />
                    )}
                    {running && (
                      <span className="absolute top-2.5 left-2.5 w-2.5 h-2.5 rounded-full bg-[#34D399] ring-2 ring-[#080A0F] animate-pulse" />
                    )}
                    {game.favorite && (
                      <span className="absolute top-2.5 right-2.5 text-[#FBBF24]">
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
    </motion.div>
  );
}
