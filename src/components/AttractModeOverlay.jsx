import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { TrailerBackdrop } from './TrailerBackdrop.jsx';
import { WebGLAuroraCanvas } from './WebGLAuroraCanvas.jsx';
import { extractAmbientPalette } from '../utils/ambientColor.js';

export function AttractModeOverlay({ open, games, themePreset = 'obsidian-ps5', onWake }) {
  const showcaseList = useMemo(() => {
    const preferred = games.filter((g) => g.metadata?.trailerUrl || g.hero || g.cover);
    preferred.sort((a, b) => {
      const aScore = (a.favorite ? 100 : 0) + (a.metadata?.trailerUrl ? 50 : 0) + (a.metadata?.rating || 0);
      const bScore = (b.favorite ? 100 : 0) + (b.metadata?.trailerUrl ? 50 : 0) + (b.metadata?.rating || 0);
      return bScore - aScore;
    });
    return preferred.slice(0, 12);
  }, [games]);

  const [idx, setIdx] = useState(0);
  const [logoFailed, setLogoFailed] = useState(false);
  const [palette, setPalette] = useState({
    primary: '96, 165, 250',
    secondary: '167, 139, 250',
  });
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    if (!open || showcaseList.length <= 1) return undefined;
    const timer = setInterval(() => {
      setIdx((prev) => (prev + 1) % showcaseList.length);
    }, 18000);
    return () => clearInterval(timer);
  }, [open, showcaseList.length]);

  useEffect(() => {
    if (!open) return undefined;
    const t = setInterval(() => {
      setClock(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(t);
  }, [open]);

  const current = showcaseList[idx % Math.max(1, showcaseList.length)] || null;

  useEffect(() => {
    setLogoFailed(false);
    if (!open || !current) return undefined;
    let cancelled = false;
    extractAmbientPalette(current.hero || current.cover).then((p) => {
      if (!cancelled) setPalette(p);
    });
    return () => {
      cancelled = true;
    };
  }, [open, current]);

  // Wake immediately on any mouse movement, click, or key press
  useEffect(() => {
    if (!open) return undefined;
    const wake = () => onWake?.();
    const t = setTimeout(() => {
      window.addEventListener('keydown', wake, { once: true });
      window.addEventListener('mousedown', wake, { once: true });
      window.addEventListener('mousemove', wake, { once: true });
    }, 400);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', wake);
      window.removeEventListener('mousedown', wake);
      window.removeEventListener('mousemove', wake);
    };
  }, [open, onWake]);

  return (
    <AnimatePresence>
      {open && current && (
        <motion.div
          key="attract-mode-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.6 }}
          onClick={onWake}
          className="fixed inset-0 z-[80] bg-[#05070B] text-[#F3F5F9] overflow-hidden cursor-none select-none"
        >
          <div className="absolute inset-0">
            <TrailerBackdrop
              game={current}
              trailerUrl={current.metadata?.trailerUrl || ''}
              enabled
              prefer1080p
              startDelayMs={500}
              videoOpacityClass="opacity-95"
              muted
            />
            <WebGLAuroraCanvas
              primaryRgb={palette.primary}
              secondaryRgb={palette.secondary}
              themePreset={themePreset}
              className="absolute inset-0 opacity-75"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#05070B] via-transparent to-[#05070B]/45" />
          </div>

          <div className="relative z-10 h-full flex flex-col justify-between p-12">
            <div className="flex items-center justify-between">
              <span className="glass-pill px-4 py-1.5 rounded-full text-xs font-bold tracking-widest uppercase text-[#A6B0C3]">
                Cinema Attract Showcase
              </span>
              <span className="text-3xl font-black tracking-tight text-[#F3F5F9]/85 tabular-nums drop-shadow-xl">
                {clock}
              </span>
            </div>

            <div className="flex items-end justify-between gap-6">
              <motion.div
                key={current.id}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
                className="max-w-xl"
              >
                {current.logo && !logoFailed ? (
                  <img
                    src={current.logo}
                    alt={current.name}
                    onError={() => setLogoFailed(true)}
                    className="max-h-28 max-w-md object-contain mb-3 drop-shadow-[0_14px_34px_rgba(0,0,0,0.95)]"
                  />
                ) : (
                  <h2 className="text-4xl md:text-5xl font-black tracking-tight text-[#F3F5F9] mb-2 drop-shadow-2xl">
                    {current.name}
                  </h2>
                )}
                {current.metadata?.genres?.length > 0 && (
                  <div className="text-xs font-semibold uppercase tracking-widest text-[#A6B0C3]">
                    {current.metadata.genres.slice(0, 3).join(' • ')}
                  </div>
                )}
              </motion.div>

              <span className="glass-pill px-4 py-2 rounded-full text-xs font-medium text-[#A6B0C3]">
                Gerakkan mouse atau tekan tombol apa saja untuk kembali
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
