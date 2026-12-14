import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { GameCover } from './GameCover.jsx';

export function LaunchOverlay({ game, onSkip }) {
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [game?.id, game?.logo]);

  useEffect(() => {
    if (!game) return undefined;
    const onKey = (e) => {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onSkip?.();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [game, onSkip]);

  const targetExec = game?.launchType === 'uri'
    ? (game?.launchUri || game?.name || '')
    : (game?.path || game?.name || '');

  return (
    <AnimatePresence>
      {game && (
        <motion.div
          key={game.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
          onClick={() => onSkip?.()}
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-[#071801]/96 overflow-hidden select-none cursor-pointer"
        >
          {/* Beat 1: Blurred Hero Flash + Bayer Ordered Dither */}
          <motion.div
            initial={{ scale: 1.06, opacity: 0 }}
            animate={{ scale: 1.16, opacity: 0.42 }}
            transition={{ duration: 0.85, ease: [0.2, 0.8, 0.2, 1] }}
            className="absolute inset-0 pointer-events-none"
          >
            <GameCover game={game} variant="hero" className="w-full h-full object-cover blur-2xl" />
          </motion.div>

          <div className="unr-bayer-dither absolute inset-0" />

          {/* Horizontal Phosphor Aperture Flash Beam */}
          <motion.div
            initial={{ scaleX: 0.15, opacity: 0 }}
            animate={{ scaleX: 1, opacity: [0, 0.9, 0.55] }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[2px]"
            style={{
              background:
                'linear-gradient(90deg, transparent 4%, rgba(216, 255, 61, 0.92) 50%, transparent 96%)',
              boxShadow: '0 0 24px rgba(216, 255, 61, 0.85)',
            }}
          />

          {/* Expanding Dual Shockwave Rings */}
          <motion.div
            initial={{ scale: 0.35, opacity: 0.78 }}
            animate={{ scale: 2.35, opacity: 0 }}
            transition={{ duration: 0.85, ease: [0.16, 1, 0.3, 1] }}
            className="absolute w-72 h-72 rounded-full border-2 pointer-events-none border-[#D8FF3D]/70"
          />
          <motion.div
            initial={{ scale: 0.25, opacity: 0.65 }}
            animate={{ scale: 1.85, opacity: 0 }}
            transition={{ duration: 0.8, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
            className="absolute w-72 h-72 rounded-full border pointer-events-none border-[#884CFA]/70"
          />

          {/* Dual Ambient Aura Burst */}
          <motion.div
            initial={{ scale: 0.65, opacity: 0 }}
            animate={{ scale: 1.3, opacity: 0.9 }}
            transition={{ duration: 0.75, ease: 'easeOut' }}
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 50% 48%, rgba(var(--ambient-rgb), 0.26) 0%, rgba(136, 76, 250, 0.16) 36%, transparent 66%)',
            }}
          />

          <div className="absolute inset-0 bg-gradient-to-t from-[#071801] via-transparent to-[#071801]/80 pointer-events-none" />

          {/* Beat 2: UNRENDERED Cartridge Reticle Frame */}
          <motion.div
            initial={{ y: 20, scale: 0.92, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-xl mx-4 rounded-[8px] border-[1.5px] border-[#D8FF3D]/65 bg-[#071801]/90 backdrop-blur-2xl px-8 py-7 shadow-[0_28px_80px_rgba(0,0,0,0.9),0_0_48px_rgba(216,255,61,0.14)] flex flex-col items-center text-center"
          >
            <span className="unr-corner unr-corner--tl" />
            <span className="unr-corner unr-corner--tr" />
            <span className="unr-corner unr-corner--bl" />
            <span className="unr-corner unr-corner--br" />

            <div className="flex items-center gap-2 mb-4">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[6px] bg-[#12340A]/90 border border-[#D8FF3D] unr-kicker text-[7px] text-[#D8FF3D]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                CARTRIDGE LOCK-IN
              </span>
              <span className="px-2.5 py-0.5 rounded-[6px] bg-[#884CFA]/20 border border-[#884CFA] unr-kicker text-[7px] text-[#D7C2FF]">
                FOLEY ARMED
              </span>
            </div>

            <motion.div
              layoutId={`poster-${game.id}`}
              initial={{ scale: 0.86, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.35 }}
              className="w-28 aspect-[2/3] rounded-[10px] overflow-hidden border-2 border-[#D8FF3D] mb-4 shadow-[4px_4px_0_#D8FF3D,0_18px_42px_rgba(216,255,61,0.28)] bg-[#0D2405]"
            >
              <GameCover game={game} variant="cover" />
            </motion.div>

            <div className="relative overflow-hidden mb-4 px-3 py-0.5">
              {game.logo && !logoFailed ? (
                <img
                  src={game.logo}
                  alt={game.name}
                  onError={() => setLogoFailed(true)}
                  className="max-h-24 max-w-md object-contain drop-shadow-[0_18px_42px_rgba(0,0,0,0.95)]"
                />
              ) : (
                <h2 className="unr-hero-title text-4xl md:text-5xl uppercase text-white leading-[0.94]">
                  {game.name}
                </h2>
              )}
              <div
                aria-hidden="true"
                className="animate-logo-sweep pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-[#D8FF3D]/45 to-transparent"
              />
            </div>

            {/* Pre-Flight VT323 Terminal Ticker */}
            <div className="w-full rounded-lg bg-[#041000]/92 border border-[#D8FF3D]/28 px-3.5 py-2.5 mb-4 text-left unr-terminal text-[16px] leading-snug text-[#DCEBD2] space-y-0.5">
              <div className="truncate">
                <span className="text-[#D8FF3D] font-bold">[✓]</span> MOUNTING CONTAINER:{' '}
                <span className="text-white">{targetExec}</span>
              </div>
              <div>
                <span className="text-[#D8FF3D] font-bold">[✓]</span> ANTI-CHEAT GUARD: VERIFIED · CONTAINER READY
              </div>
              <div>
                <span className="text-[#D8FF3D] font-bold">[●]</span> ZERO-TAX GPU SUSPEND: ENGAGED (0% OVERHEAD)
              </div>
            </div>

            {/* Beat 3: Energy Progress Bar + Skip Control */}
            <div className="w-full h-1.5 rounded-full bg-white/10 border border-[#D8FF3D]/25 overflow-hidden mb-3">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '0%' }}
                transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full"
                style={{
                  background: 'linear-gradient(90deg, #884CFA, #D8FF3D)',
                  boxShadow: '0 0 18px rgba(216, 255, 61, 0.9)',
                }}
              />
            </div>

            <div className="w-full flex items-center justify-between gap-3">
              <span className="unr-kicker text-[7px] text-[#D8FF3D]">
                IGNITION SEQUENCE · 850MS
              </span>
              <button
                type="button"
                onClick={() => onSkip?.()}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#DCEBD2]/85 hover:text-[#D8FF3D] transition"
              >
                <span className="px-1.5 py-0.5 rounded bg-[#12340A] border border-[#D8FF3D]/55 unr-kicker text-[6.5px] text-[#D8FF3D]">
                  SPACE / A
                </span>
                <span>Lewati Instan</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
