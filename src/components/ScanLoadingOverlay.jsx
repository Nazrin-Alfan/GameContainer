import { AnimatePresence, motion } from 'framer-motion';
import { FolderIcon, RefreshIcon } from './Icons.jsx';

const STAGE_TITLES = {
  scan: 'Memindai Folder Game',
  steam: 'Mengimpor Library Steam',
  epic: 'Mengimpor Library Epic Games',
  riot: 'Mengimpor Library Riot Games',
  rockstar: 'Mengimpor Library Rockstar Games',
  ubisoft: 'Mengimpor Library Ubisoft Connect',
  gog: 'Mengimpor Library GOG Galaxy',
  emulator: 'Memindai Folder ROM Emulator',
  metadata: 'Memperbarui Metadata Library',
  add: 'Menambahkan Game',
};

const SCAN_STEPS = [
  { key: 'discovering', label: '1. Pindai Folder' },
  { key: 'analyzing', label: '2. Analisis .exe' },
  { key: 'enriching', label: '3. Unduh Metadata' },
];

export function ScanLoadingOverlay({ progress, onMinimize }) {
  const stage = progress?.stage || 'scan';
  const phase = progress?.phase || 'enriching';
  const current = progress?.current || 0;
  const total = progress?.total || 0;
  const isDeterminate = total > 0;
  const percent = isDeterminate ? Math.min(100, Math.round((current / total) * 100)) : 0;

  const activeScanIdx = Math.max(
    0,
    SCAN_STEPS.findIndex((s) => s.key === phase)
  );

  return (
    <AnimatePresence>
      {progress && (
        <motion.div
          key="scan-loading-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
          className="fixed inset-0 z-[65] flex flex-col items-center justify-center bg-[#071801]/94 backdrop-blur-xl select-none"
        >
          <div className="unr-bayer-dither absolute inset-0" />

          {/* Ambient Dual-Color Aura */}
          <motion.div
            initial={{ scale: 0.82, opacity: 0 }}
            animate={{ scale: 1.15, opacity: 0.85 }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 50% 44%, rgba(216, 255, 61, 0.16) 0%, rgba(136, 76, 250, 0.14) 36%, transparent 66%)',
            }}
          />

          <motion.div
            initial={{ y: 18, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 10, scale: 0.96, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            className="unr-modal-panel relative z-10 max-w-lg w-full mx-4 bg-[#0D2405]/95 p-8"
          >
            <span className="unr-corner unr-corner--tl" />
            <span className="unr-corner unr-corner--tr" />
            <span className="unr-corner unr-corner--bl" />
            <span className="unr-corner unr-corner--br" />

            {/* Animated Concentric Scanner Radar Rings + Center Icon */}
            <div className="relative flex items-center justify-center w-24 h-24 mx-auto mb-6">
              <motion.span
                animate={{ scale: [1, 1.55, 1.55], opacity: [0.55, 0, 0] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
                className="absolute inset-0 rounded-full border border-[#D8FF3D]/60"
              />
              <motion.span
                animate={{ scale: [1, 1.35, 1.35], opacity: [0.65, 0, 0] }}
                transition={{ duration: 2.2, delay: 0.7, repeat: Infinity, ease: 'easeOut' }}
                className="absolute inset-2 rounded-full border border-[#884CFA]/60"
              />
              <div
                className="relative flex items-center justify-center w-16 h-16 rounded-2xl bg-[#12340A] border border-[#D8FF3D]/55 shadow-lg"
                style={{ boxShadow: '0 0 28px rgba(216, 255, 61, 0.28)' }}
              >
                {stage === 'scan' ? (
                  <FolderIcon className="w-7 h-7 text-[#D8FF3D] animate-pulse" />
                ) : (
                  <RefreshIcon className="w-7 h-7 text-[#D8FF3D] animate-spin" />
                )}
              </div>
            </div>

            {/* Title & Subtitle */}
            <div className="text-center mb-6">
              <h2 className="unr-tech text-base text-white">
                {STAGE_TITLES[stage] || 'MEMPROSES LIBRARY'}
              </h2>
              <p className="text-xs text-[#DCEBD2]/75 mt-1.5 min-h-[1rem]">
                {progress.detail || 'Menyiapkan data game Anda...'}
              </p>
            </div>

            {/* 3-Step Phase Indicator Pills (for Folder Scan) */}
            {stage === 'scan' && (
              <div className="grid grid-cols-3 gap-2 mb-6">
                {SCAN_STEPS.map((step, idx) => {
                  const isDone = idx < activeScanIdx;
                  const isActive = idx === activeScanIdx;
                  return (
                    <div
                      key={step.key}
                      className={`px-2.5 py-2 rounded-lg border text-[11px] font-semibold text-center transition ${
                        isActive
                          ? 'bg-[#D8FF3D]/18 border-[#D8FF3D] text-[#D8FF3D]'
                          : isDone
                            ? 'bg-[#12340A] border-[#D8FF3D]/45 text-white'
                            : 'bg-[#041000]/80 border-white/10 text-[#DCEBD2]/45'
                      }`}
                    >
                      {step.label}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Energy Progress Bar */}
            <div className="space-y-2 mb-5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#DCEBD2]/80">
                  {isDeterminate ? `${current} / ${total} item` : 'Memindai struktur folder...'}
                </span>
                {isDeterminate && (
                  <span className="unr-terminal text-lg text-[#D8FF3D] tabular-nums">{percent}%</span>
                )}
              </div>

              <div className="w-full h-2 rounded-full bg-white/10 border border-[#D8FF3D]/25 overflow-hidden relative">
                {isDeterminate ? (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${percent}%` }}
                    transition={{ duration: 0.25, ease: 'easeOut' }}
                    className="h-full rounded-full"
                    style={{
                      background: 'linear-gradient(90deg, #884CFA, #D8FF3D)',
                      boxShadow: '0 0 16px rgba(216, 255, 61, 0.75)',
                    }}
                  />
                ) : (
                  <motion.div
                    animate={{ x: ['-100%', '220%'] }}
                    transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
                    className="w-1/2 h-full rounded-full"
                    style={{
                      background: 'linear-gradient(90deg, transparent, #D8FF3D, #884CFA, transparent)',
                      boxShadow: '0 0 16px rgba(216, 255, 61, 0.75)',
                    }}
                  />
                )}
              </div>
            </div>

            {/* Live Target Badge & Found Candidate Pill */}
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#041000]/85 border border-white/10 mb-6">
              <div className="min-w-0 flex-1">
                <div className="unr-kicker text-[6.5px] text-[#D8FF3D]/75 mb-0.5">
                  SEDANG DIPROSES
                </div>
                <div className="text-xs font-medium text-white truncate">
                  {progress.label || 'Mempersiapkan...'}
                </div>
              </div>
              {typeof progress.foundCount === 'number' && progress.foundCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-[#884CFA]/25 border border-[#884CFA] text-[11px] font-semibold text-[#D7C2FF] shrink-0">
                  {progress.foundCount} kandidat
                </span>
              )}
            </div>

            {/* Minimize to Background Footer */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={onMinimize}
                className="px-4 py-2 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-[#D8FF3D]/40 text-xs font-semibold text-white hover:text-[#D8FF3D] transition"
              >
                Sembunyikan ke Latar Belakang
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
