import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { GameCover } from './GameCover.jsx';

export function LaunchOverlay({ game }) {
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setLogoFailed(false);
  }, [game?.id, game?.logo]);

  return (
    <AnimatePresence>
      {game && (
        <motion.div
          key={game.id}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28 }}
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-[#06080D]/96 overflow-hidden select-none"
        >
          {/* Beat 1: Blurred Hero Flash */}
          <motion.div
            initial={{ scale: 1.06, opacity: 0 }}
            animate={{ scale: 1.18, opacity: 0.44 }}
            transition={{ duration: 0.95, ease: [0.2, 0.8, 0.2, 1] }}
            className="absolute inset-0"
          >
            <GameCover game={game} variant="hero" className="w-full h-full object-cover blur-2xl" />
          </motion.div>

          {/* Expanding Dual Shockwave Rings */}
          <motion.div
            initial={{ scale: 0.35, opacity: 0.75 }}
            animate={{ scale: 2.35, opacity: 0 }}
            transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
            className="absolute w-72 h-72 rounded-full border-2 pointer-events-none"
            style={{ borderColor: 'rgba(var(--ambient-rgb), 0.7)' }}
          />
          <motion.div
            initial={{ scale: 0.25, opacity: 0.65 }}
            animate={{ scale: 1.85, opacity: 0 }}
            transition={{ duration: 0.85, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
            className="absolute w-72 h-72 rounded-full border pointer-events-none"
            style={{ borderColor: 'rgba(var(--ambient-secondary-rgb), 0.65)' }}
          />

          {/* Dual Ambient Aura Burst */}
          <motion.div
            initial={{ scale: 0.65, opacity: 0 }}
            animate={{ scale: 1.3, opacity: 0.95 }}
            transition={{ duration: 0.85, ease: 'easeOut' }}
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 50% 48%, rgba(var(--ambient-rgb), 0.38) 0%, rgba(var(--ambient-secondary-rgb), 0.16) 36%, transparent 66%)',
            }}
          />

          <div className="absolute inset-0 bg-gradient-to-t from-[#06080D] via-transparent to-[#06080D]/80" />

          {/* Beat 2: Poster Emblem + Transparent Logo Reveal with Specular Sweep */}
          <motion.div
            initial={{ y: 24, scale: 0.88, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 250, damping: 24 }}
            className="relative z-10 flex flex-col items-center text-center px-8 max-w-xl"
          >
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.45 }}
              className="w-24 aspect-[2/3] rounded-2xl overflow-hidden border border-white/25 mb-5 shadow-2xl"
              style={{ boxShadow: '0 22px 48px -10px rgba(var(--ambient-rgb), 0.55)' }}
            >
              <GameCover game={game} variant="cover" />
            </motion.div>

            <div className="relative overflow-hidden mb-6 px-4 py-1">
              {game.logo && !logoFailed ? (
                <img
                  src={game.logo}
                  alt={game.name}
                  onError={() => setLogoFailed(true)}
                  className="max-h-28 max-w-md object-contain drop-shadow-[0_18px_42px_rgba(0,0,0,0.95)]"
                />
              ) : (
                <h2 className="text-3xl md:text-5xl font-black tracking-tight text-[#F3F5F9] drop-shadow-2xl">
                  {game.name}
                </h2>
              )}
              <div
                aria-hidden="true"
                className="animate-logo-sweep pointer-events-none absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-white/45 to-transparent"
              />
            </div>

            {/* Beat 3: Energy Progress Bar + Launch Label */}
            <div className="w-72 h-1.5 rounded-full bg-white/12 overflow-hidden mb-3">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '0%' }}
                transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(var(--ambient-rgb), 0.65), #F3F5F9, rgba(var(--ambient-secondary-rgb), 0.95))',
                  boxShadow: '0 0 18px rgba(var(--ambient-rgb), 0.95)',
                }}
              />
            </div>

            <div className="text-xs font-semibold tracking-widest uppercase text-[#A6B0C3]">
              Memulai {game.name}...
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
