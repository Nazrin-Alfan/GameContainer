import { memo, useEffect, useRef } from 'react';
import { GameCover } from './GameCover.jsx';
import { DownloadIcon } from './Icons.jsx';

export const CatalogPosterCard = memo(function CatalogPosterCard({
  item = null,
  index = 0,
  title,
  cover,
  hero,
  icon = '',
  badgeLabel,
  badgeClass = 'bg-[rgba(var(--theme-bg-rgb),0.88)] text-[var(--theme-accent)] border-[rgba(var(--theme-accent-rgb),0.45)]',
  rightPill = null,
  rightPillText = '',
  rightPillTone = 'muted',
  subtitle = '',
  aspect = '2:3',
  isFocused = false,
  isDwelling = false,
  isStageLocked = false,
  onHover,
  onHoverLeave,
  onClick,
  actionTitle = 'Lihat Detail & Pasang',
}) {
  const localRef = useRef(null);
  const rafRef = useRef(0);
  const pendingCoordsRef = useRef(null);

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
    if (!el || el.closest('[data-scrolling="true"]')) return;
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
    onHoverLeave?.(item?.id);
  };

  const coverGame = {
    name: title,
    cover: cover || '',
    hero: hero || cover || '',
    icon: icon || '',
  };

  const renderedRightPill =
    rightPill ||
    (rightPillText ? (
      <span
        className={`px-1.5 py-0.5 rounded-[6px] unr-kicker text-[6px] ${
          rightPillTone === 'accent'
            ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)]'
            : 'bg-[rgba(var(--theme-bg-rgb),0.88)] border border-white/18 text-[#DCEBD2]'
        }`}
      >
        {rightPillText}
      </span>
    ) : null);

  return (
    <div
      ref={localRef}
      role="button"
      tabIndex={0}
      onMouseEnter={() => onHover?.(item, index)}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      onClick={() => onClick?.(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.(item);
        }
      }}
      style={{
        boxShadow: isFocused
          ? '4px 4px 0 var(--theme-accent), 0 14px 32px rgba(var(--theme-accent-rgb), 0.24)'
          : '0 10px 26px rgba(0, 0, 0, 0.45)',
      }}
      className={`poster-card-3d group relative rounded-xl overflow-hidden bg-[var(--theme-surface)] border cursor-pointer ${
        aspect === '16:9' ? 'aspect-video' : 'aspect-[2/3]'
      } ${
        isFocused
          ? 'gp-focus z-20 border-2 border-[var(--theme-accent)]'
          : 'border-white/10 hover:z-20 hover:border-[rgba(var(--theme-accent-rgb),0.65)]'
      }`}
    >
      <GameCover
        game={coverGame}
        variant={aspect === '16:9' ? 'hero' : 'cover'}
        className="w-full h-full object-cover"
      />

      {/* Dynamic Cursor Specular Foil Glare */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-200 z-10"
        style={{
          background:
            'radial-gradient(circle at var(--mx) var(--my), rgba(var(--theme-accent-rgb),0.18) 0%, rgba(136,76,250,0.10) 28%, transparent 62%)',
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

      {/* Top Floating Badges (solid translucent surface, zero per-card backdrop-blur for smooth Windows scroll) */}
      <div className="absolute top-2 left-2 right-2 flex items-center justify-between gap-1.5 pointer-events-none z-20">
        {badgeLabel ? (
          <span
            className={`transition-opacity duration-200 px-2 py-0.5 rounded-[6px] unr-kicker text-[6.5px] uppercase border bg-[rgba(var(--theme-bg-rgb),0.88)] truncate max-w-[65%] ${
              isFocused ? 'opacity-100' : 'opacity-88 group-hover:opacity-100'
            } ${badgeClass}`}
          >
            {badgeLabel}
          </span>
        ) : (
          <span />
        )}
        {renderedRightPill}
      </div>

      {/* Intentional 420ms Hover-Dwell Micro Reticle & Stage Lock */}
      {isDwelling && (
        <div className="absolute top-9 left-2 z-20 pointer-events-none inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[rgba(var(--theme-deep-rgb),0.92)] border border-[rgba(var(--theme-accent-rgb),0.7)] unr-kicker text-[5.5px] text-[var(--theme-accent)]">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--theme-accent)] animate-ping" />
          PREVIEW...
        </div>
      )}
      {isStageLocked && !isDwelling && (
        <div className="absolute top-9 left-2 z-20 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[rgba(var(--theme-deep-rgb),0.9)] border border-[rgba(var(--theme-accent-rgb),0.6)] unr-kicker text-[5.5px] text-[var(--theme-accent)]">
          STAGE LOCKED
        </div>
      )}
      {isDwelling && (
        <div
          aria-hidden="true"
          className="absolute inset-x-0 bottom-0 h-[3px] bg-[rgba(var(--theme-accent-rgb),0.2)] z-30 pointer-events-none overflow-hidden"
        >
          <div className="w-full h-full bg-[var(--theme-accent)] shadow-[0_0_10px_var(--theme-accent)] origin-left animate-[dwellFill_420ms_linear_forwards]" />
        </div>
      )}

      {/* Bottom Scrim Info + Action */}
      <div
        className={`absolute inset-x-0 bottom-0 p-2.5 pt-10 bg-gradient-to-t from-[rgb(var(--theme-bg-rgb))] via-[rgba(var(--theme-bg-rgb),0.8)] to-transparent transition-opacity duration-200 flex items-end justify-between gap-2 z-20 ${
          isFocused ? 'opacity-100' : 'opacity-90 group-hover:opacity-100'
        }`}
      >
        <div className="min-w-0">
          <div
            className={`text-[13px] font-bold truncate transition-colors ${
              isFocused ? 'text-[var(--theme-accent)]' : 'text-white group-hover:text-[var(--theme-accent)]'
            }`}
          >
            {title}
          </div>
          {subtitle && (
            <div className="unr-terminal text-[15px] leading-none text-[#DCEBD2]/75 truncate mt-0.5">
              {subtitle}
            </div>
          )}
        </div>

        <span
          title={actionTitle}
          className="shrink-0 w-7 h-7 rounded-lg bg-[var(--theme-accent)] text-[var(--theme-on-accent)] flex items-center justify-center shadow-[2px_2px_0_#020800] transition group-hover:scale-110 opacity-0 group-hover:opacity-100"
        >
          <DownloadIcon className="w-3.5 h-3.5" />
        </span>
      </div>
    </div>
  );
});
