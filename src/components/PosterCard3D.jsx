import { forwardRef, useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { GameCover } from './GameCover.jsx';
import { PlayIcon, StarIcon } from './Icons.jsx';
import {
  formatPlaytime,
  sourceBadgeClasses,
  sourceDisplayName,
} from '../utils/format.js';

export const PosterCard3D = forwardRef(function PosterCard3D(
  {
    game,
    aspect = '2:3',
    layoutId,
    isRunning = false,
    isFocused = false,
    isDwelling = false,
    isStageLocked = false,
    onHover,
    onHoverLeave,
    onClick,
    onQuickPlay,
    onContextMenu,
  },
  forwardedRef
) {
  const localRef = useRef(null);
  const rafRef = useRef(0);
  const pendingCoordsRef = useRef(null);

  const setMergedRef = (el) => {
    localRef.current = el;
    if (typeof forwardedRef === 'function') forwardedRef(el);
    else if (forwardedRef && typeof forwardedRef === 'object') forwardedRef.current = el;
  };

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const applyPendingTilt = () => {
    rafRef.current = 0;
    const el = localRef.current;
    const coords = pendingCoordsRef.current;
    if (!el || !coords) return;
    el.setAttribute('data-tilting', 'true');
    el.style.setProperty('--rx', `${coords.rx.toFixed(2)}deg`);
    el.style.setProperty('--ry', `${coords.ry.toFixed(2)}deg`);
    el.style.setProperty('--mx', `${coords.mx}%`);
    el.style.setProperty('--my', `${coords.my}%`);
  };

  const handleMouseMove = (e) => {
    const el = localRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    pendingCoordsRef.current = {
      ry: (px - 0.5) * 14,
      rx: (0.5 - py) * 14,
      mx: Math.round(px * 100),
      my: Math.round(py * 100),
    };
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(applyPendingTilt);
    }
  };

  const handleMouseLeave = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    const el = localRef.current;
    if (!el) return;
    el.removeAttribute('data-tilting');
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--mx', '50%');
    el.style.setProperty('--my', '50%');
    onHoverLeave?.();
  };

  return (
    <motion.div
      ref={setMergedRef}
      layoutId={layoutId}
      onMouseEnter={() => onHover?.()}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={onClick}
      onContextMenu={onContextMenu}
      style={{
        boxShadow: isFocused
          ? '4px 4px 0 #D8FF3D, 0 14px 32px rgba(216, 255, 61, 0.24)'
          : '0 10px 26px rgba(0, 0, 0, 0.45)',
      }}
      className={`poster-card-3d group relative rounded-xl overflow-hidden bg-[#0D2405] border cursor-pointer ${
        aspect === '16:9' ? 'aspect-video' : 'aspect-[2/3]'
      } ${
        isFocused
          ? 'z-20 border-2 border-[#D8FF3D]'
          : isRunning
            ? 'border-[#D8FF3D]/75'
            : 'border-white/10 hover:z-20 hover:border-[#D8FF3D]/65'
      }`}
    >
      <GameCover
        game={game}
        variant={aspect === '16:9' ? 'hero' : 'cover'}
        className="w-full h-full object-cover"
      />

      {/* Dynamic Cursor Specular Foil Glare */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10"
        style={{
          background:
            'radial-gradient(circle at var(--mx) var(--my), rgba(216,255,61,0.18) 0%, rgba(136,76,250,0.10) 28%, transparent 62%)',
        }}
      />

      {/* Anisotropic Fresnel Rim Border */}
      <div
        aria-hidden="true"
        className={`fresnel-rim pointer-events-none absolute inset-0 rounded-xl transition-opacity duration-200 z-10 ${
          isFocused ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      />

      {/* Subtle Inner Specular Edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.16)] z-10"
      />

      {/* Top Floating A1 Badges */}
      <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none z-20">
        {isRunning ? (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] unr-kicker text-[6.5px] bg-[#071801]/88 text-[#D8FF3D] border border-[#D8FF3D]">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
            PLAYING
          </span>
        ) : (
          <span
            className={`transition-opacity duration-200 px-2 py-0.5 rounded-[6px] unr-kicker text-[6.5px] uppercase border backdrop-blur-sm ${
              isFocused ? 'opacity-100' : 'opacity-85 group-hover:opacity-100'
            } ${sourceBadgeClasses(game.source)}`}
          >
            {sourceDisplayName(game.source)}
          </span>
        )}

        {game.favorite && (
          <span className="p-1 rounded-[6px] bg-[#071801]/85 border border-[#FFB020]/55 text-[#FFB020]">
            <StarIcon filled className="w-3 h-3" />
          </span>
        )}
      </div>

      {/* Intentional 420ms Hover-Dwell Micro Reticle & Stage Lock */}
      {isDwelling && (
        <div className="absolute top-9 left-2 z-20 pointer-events-none inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#041000]/92 border border-[#D8FF3D]/70 unr-kicker text-[5.5px] text-[#D8FF3D]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-ping" />
          PREVIEW...
        </div>
      )}
      {isStageLocked && !isDwelling && (
        <div className="absolute top-9 left-2 z-20 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#041000]/90 border border-[#D8FF3D]/60 unr-kicker text-[5.5px] text-[#D8FF3D]">
          STAGE LOCKED
        </div>
      )}
      {isDwelling && (
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px] bg-[#D8FF3D]/20 z-30 pointer-events-none overflow-hidden">
          <div className="w-full h-full bg-[#D8FF3D] shadow-[0_0_10px_#D8FF3D] origin-left animate-[dwellFill_420ms_linear_forwards]" />
        </div>
      )}

      {/* Bottom Scrim Info + Quick Play */}
      <div
        className={`absolute inset-x-0 bottom-0 p-2.5 pt-10 bg-gradient-to-t from-[#071801] via-[#071801]/78 to-transparent transition-opacity duration-200 flex items-end justify-between gap-2 z-20 ${
          isFocused ? 'opacity-100' : 'opacity-90 group-hover:opacity-100'
        }`}
      >
        <div className="min-w-0">
          <div className={`text-[13px] font-bold truncate ${isFocused ? 'text-[#D8FF3D]' : 'text-white'}`}>
            {game.name}
          </div>
          <div className="unr-terminal text-[15px] leading-none text-[#DCEBD2]/75 truncate mt-0.5">
            {game.playtimeMinutes > 0 ? formatPlaytime(game.playtimeMinutes) : 'Belum dimainkan'}
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onQuickPlay?.(e);
          }}
          title={`Mainkan ${game.name}`}
          className="shrink-0 w-7 h-7 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] flex items-center justify-center shadow-[2px_2px_0_#020800] transition hover:scale-110 opacity-0 group-hover:opacity-100"
        >
          <PlayIcon className="w-3.5 h-3.5 ml-0.5" />
        </button>
      </div>
    </motion.div>
  );
});
