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
    onHover,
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
          ? '0 24px 48px -12px rgba(0,0,0,0.92), 0 0 36px -6px rgba(var(--ambient-rgb), 0.52)'
          : '0 10px 26px -10px rgba(0,0,0,0.72)',
      }}
      className={`poster-card-3d group relative rounded-2xl overflow-hidden bg-[#10141E] border cursor-pointer ${
        aspect === '16:9' ? 'aspect-video' : 'aspect-[2/3]'
      } ${
        isFocused
          ? 'gp-focus z-20 border-white/50'
          : isRunning
            ? 'border-[#34D399]/75'
            : 'border-white/8 hover:z-20 hover:border-white/35'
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
            'radial-gradient(circle at var(--mx) var(--my), rgba(255,255,255,0.24) 0%, rgba(var(--ambient-rgb), 0.14) 26%, transparent 62%)',
        }}
      />

      {/* Anisotropic Fresnel Rim Border */}
      <div
        aria-hidden="true"
        className={`fresnel-rim pointer-events-none absolute inset-0 rounded-2xl transition-opacity duration-200 z-10 ${
          isFocused ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      />

      {/* Subtle Inner Specular Edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-inset ring-white/10 z-10"
      />

      {/* Top Floating Badges (lightweight solid backing to avoid N*3 backdrop readbacks) */}
      <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none z-20">
        {isRunning ? (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#080A0F]/88 text-[#34D399] border border-[#34D399]/50">
            <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse" />
            Playing
          </span>
        ) : (
          <span
            className={`transition-opacity duration-200 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#080A0F]/82 border ${
              isFocused ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            } ${sourceBadgeClasses(game.source)}`}
          >
            {sourceDisplayName(game.source)}
          </span>
        )}

        {game.favorite && (
          <span className="p-1 rounded-full bg-[#080A0F]/82 text-[#FBBF24]">
            <StarIcon filled className="w-3 h-3" />
          </span>
        )}
      </div>

      {/* Bottom Scrim Info + Quick Play */}
      <div
        className={`absolute inset-x-0 bottom-0 p-3 pt-12 bg-gradient-to-t from-[#080A0F]/95 via-[#080A0F]/65 to-transparent transition-opacity duration-200 flex items-end justify-between gap-2 z-20 ${
          isFocused ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        <div className="min-w-0">
          <div className="text-xs font-bold text-[#F3F5F9] truncate">{game.name}</div>
          <div className="text-[10px] text-[#A6B0C3] truncate">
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
          className="shrink-0 w-8 h-8 rounded-full bg-[#F3F5F9] hover:bg-white text-[#080A0F] flex items-center justify-center shadow-lg transition hover:scale-110"
        >
          <PlayIcon className="w-3.5 h-3.5 ml-0.5" />
        </button>
      </div>
    </motion.div>
  );
});
