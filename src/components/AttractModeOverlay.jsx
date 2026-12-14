import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { TrailerBackdrop } from './TrailerBackdrop.jsx';
import { WebGLAuroraCanvas } from './WebGLAuroraCanvas.jsx';
import { extractAmbientPalette } from '../utils/ambientColor.js';

export function AttractModeOverlay({ open, games, themePreset = 'unrendered', onWake }) {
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
    primary: '216, 255, 61',
    secondary: '136, 76, 250',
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
          className="fixed inset-0 z-[80] bg-[#041000] text-[#DCEBD2] overflow-hidden cursor-none select-none p-3"
        >
          <div className="unr-frame relative w-full h-full overflow-hidden">
            <span className="unr-corner unr-corner--tl" />
            <span className="unr-corner unr-corner--tr" />
            <span className="unr-corner unr-corner--bl" />
            <span className="unr-corner unr-corner--br" />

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
                pulseKey={current.id}
                className="absolute inset-0 opacity-80"
              />
              <div className="unr-bayer-dither absolute inset-0" />
              <div className="absolute inset-0 bg-gradient-to-t from-[#071801] via-transparent to-[#071801]/55" />
            </div>

            <div className="relative z-10 h-full flex flex-col justify-between p-10">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-[7px] bg-[#071801]/80 backdrop-blur-md border border-[#D8FF3D]/60 unr-kicker text-[8px] text-[#D8FF3D]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                  UNRENDERED // CINEMA ATTRACT
                </span>
                <span className="unr-terminal text-4xl text-white tabular-nums drop-shadow-xl">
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
                    <h2 className="unr-hero-title text-5xl md:text-6xl uppercase text-white mb-2 leading-[0.94]">
                      {current.name}
                    </h2>
                  )}
                  {current.metadata?.genres?.length > 0 && (
                    <div className="unr-kicker text-[8px] uppercase text-[#D8FF3D]/90">
                      {current.metadata.genres.slice(0, 3).join(' · ')}
                    </div>
                  )}
                </motion.div>

                <span className="px-4 py-2 rounded-[8px] bg-[#071801]/80 backdrop-blur-md border border-[#D8FF3D]/45 text-xs font-semibold text-[#DCEBD2]">
                  Gerakkan mouse atau tekan tombol apa saja untuk kembali
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
