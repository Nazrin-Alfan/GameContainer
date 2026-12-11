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
          className="fixed inset-0 z-[65] flex flex-col items-center justify-center bg-[#080A0F]/92 backdrop-blur-xl select-none"
        >
          {/* Ambient Dual-Color Aura */}
          <motion.div
            initial={{ scale: 0.82, opacity: 0 }}
            animate={{ scale: 1.15, opacity: 0.85 }}
            transition={{ duration: 0.9, ease: 'easeOut' }}
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'radial-gradient(circle at 50% 44%, rgba(var(--ambient-rgb), 0.28) 0%, rgba(var(--ambient-secondary-rgb), 0.14) 36%, transparent 66%)',
            }}
          />

          <motion.div
            initial={{ y: 18, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 10, scale: 0.96, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            className="relative z-10 max-w-lg w-full mx-4 rounded-3xl bg-[#10141E]/90 border border-white/14 p-8 shadow-[0_32px_90px_-16px_rgba(0,0,0,0.9)]"
          >
            {/* Animated Concentric Scanner Radar Rings + Center Icon */}
            <div className="relative flex items-center justify-center w-24 h-24 mx-auto mb-6">
              <motion.span
                animate={{ scale: [1, 1.55, 1.55], opacity: [0.55, 0, 0] }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'easeOut' }}
                className="absolute inset-0 rounded-full border border-[#60A5FA]/50"
              />
              <motion.span
                animate={{ scale: [1, 1.35, 1.35], opacity: [0.65, 0, 0] }}
                transition={{ duration: 2.2, delay: 0.7, repeat: Infinity, ease: 'easeOut' }}
                className="absolute inset-2 rounded-full border border-[#A78BFA]/45"
              />
              <div
                className="relative flex items-center justify-center w-16 h-16 rounded-2xl bg-[#161C2B] border border-white/15 shadow-lg"
                style={{ boxShadow: '0 0 28px rgba(var(--ambient-rgb), 0.32)' }}
              >
                {stage === 'scan' ? (
                  <FolderIcon className="w-7 h-7 text-[#60A5FA] animate-pulse" />
                ) : (
                  <RefreshIcon className="w-7 h-7 text-[#60A5FA] animate-spin" />
                )}
              </div>
            </div>

            {/* Title & Subtitle */}
            <div className="text-center mb-6">
              <h2 className="text-xl font-bold tracking-tight text-[#F3F5F9]">
                {STAGE_TITLES[stage] || 'Memproses Library'}
              </h2>
              <p className="text-xs text-[#A6B0C3] mt-1.5 min-h-[1rem]">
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
                      className={`px-2.5 py-2 rounded-xl border text-[11px] font-semibold text-center transition ${
                        isActive
                          ? 'bg-[#2563EB]/20 border-[#60A5FA]/55 text-[#F3F5F9]'
                          : isDone
                            ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                            : 'bg-[#0B0D12]/70 border-white/8 text-[#6E7B94]'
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
                <span className="font-semibold text-[#A6B0C3]">
                  {isDeterminate ? `${current} / ${total} item` : 'Memindai struktur folder...'}
                </span>
                {isDeterminate && (
                  <span className="font-bold text-[#F3F5F9] tabular-nums">{percent}%</span>
                )}
              </div>

              <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden relative">
                {isDeterminate ? (
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${percent}%` }}
                    transition={{ duration: 0.25, ease: 'easeOut' }}
                    className="h-full rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, rgba(var(--ambient-rgb), 0.85), #60A5FA, rgba(var(--ambient-secondary-rgb), 0.95))',
                      boxShadow: '0 0 16px rgba(var(--ambient-rgb), 0.75)',
                    }}
                  />
                ) : (
                  <motion.div
                    animate={{ x: ['-100%', '220%'] }}
                    transition={{ duration: 1.35, repeat: Infinity, ease: 'easeInOut' }}
                    className="w-1/2 h-full rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, transparent, #60A5FA, rgba(var(--ambient-secondary-rgb), 0.95), transparent)',
                      boxShadow: '0 0 16px rgba(var(--ambient-rgb), 0.75)',
                    }}
                  />
                )}
              </div>
            </div>

            {/* Live Target Badge & Found Candidate Pill */}
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#0B0D12]/80 border border-white/10 mb-6">
              <div className="min-w-0 flex-1">
                <div className="text-[10px] uppercase tracking-wider text-[#6E7B94] font-semibold">
                  Sedang Diproses
                </div>
                <div className="text-xs font-medium text-[#F3F5F9] truncate">
                  {progress.label || 'Mempersiapkan...'}
                </div>
              </div>
              {typeof progress.foundCount === 'number' && progress.foundCount > 0 && (
                <span className="px-2.5 py-1 rounded-full bg-[#60A5FA]/15 border border-[#60A5FA]/35 text-[11px] font-semibold text-[#7AB0FF] shrink-0">
                  {progress.foundCount} kandidat ditemukan
                </span>
              )}
            </div>

            {/* Minimize to Background Footer */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={onMinimize}
                className="px-4 py-2 rounded-xl bg-[#171D2B] hover:bg-[#20283B] border border-white/12 text-xs font-semibold text-[#A6B0C3] hover:text-[#F3F5F9] transition"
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
