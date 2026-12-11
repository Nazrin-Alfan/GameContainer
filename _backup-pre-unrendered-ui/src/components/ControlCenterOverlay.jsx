import { AnimatePresence, motion } from 'framer-motion';
import {
  CameraIcon,
  CloseIcon,
  GamepadIcon,
  MinimizeIcon,
  PlayIcon,
  SettingsIcon,
  SparklesIcon,
} from './Icons.jsx';

const THEME_PRESETS = [
  {
    id: 'obsidian-ps5',
    name: 'Obsidian PS5',
    desc: 'Sutra aura gelap & refleksi kaca PS5',
    swatch: 'from-[#0B1222] via-[#2563EB]/50 to-[#A78BFA]/40',
  },
  {
    id: 'cyber-deck',
    name: 'Neon Cyber Deck',
    desc: 'Micro-grid perspektif & aksen cyan',
    swatch: 'from-[#061325] via-[#06B6D4]/55 to-[#EC4899]/40',
  },
  {
    id: 'frosted-glass',
    name: 'Frosted Spatial',
    desc: 'Kaca buram bercahaya tinggi ala spatial OS',
    swatch: 'from-[#1B2232] via-[#E2E8F0]/35 to-[#60A5FA]/40',
  },
];

export function ControlCenterOverlay({
  open,
  settings,
  runningGames = [],
  bigPictureMode = false,
  gamepadConnected = false,
  onClose,
  onUpdateSettings,
  onStartAttractMode,
  onToggleBigPicture,
  onOpenSettings,
  onOpenAiCompanion,
  onQuickCaptureAi,
}) {
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[75] flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/55 backdrop-blur-sm"
          />

          <motion.aside
            initial={{ x: '100%', opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.6 }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="relative z-10 w-full max-w-sm h-full glass-pill border-l border-white/15 bg-[#0C101A]/90 p-6 flex flex-col justify-between overflow-y-auto shadow-2xl"
          >
            <div className="space-y-6">
              {/* Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div
                    className="w-2.5 h-2.5 rounded-full"
                    style={{
                      backgroundColor: 'rgb(var(--ambient-rgb))',
                      boxShadow: '0 0 12px rgba(var(--ambient-rgb), 0.9)',
                    }}
                  />
                  <h2 className="text-base font-bold tracking-tight text-[#F3F5F9]">Control Center</h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-full text-[#A6B0C3] hover:text-white hover:bg-white/10 transition"
                  aria-label="Tutup Control Center"
                >
                  <CloseIcon className="w-4 h-4" />
                </button>
              </div>

              {/* Active Game Session */}
              {runningGames.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-[#34D399]/10 border border-[#34D399]/35">
                  <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#34D399] mb-1">
                    <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
                    Sedang Berjalan
                  </div>
                  <div className="text-sm font-semibold text-[#F3F5F9] truncate">{runningGames[0].name}</div>
                </div>
              )}

              {/* Spatial Theme Switcher */}
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-[#8B98B0] mb-2.5">
                  Tema Spasial
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {THEME_PRESETS.map((preset) => {
                    const active = (settings?.themePreset || 'obsidian-ps5') === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onUpdateSettings({ themePreset: preset.id })}
                        className={`flex items-center gap-3 p-2.5 rounded-xl border text-left transition ${
                          active
                            ? 'bg-white/10 border-[#60A5FA]/70 shadow-md'
                            : 'bg-black/25 border-white/10 hover:bg-white/6'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-lg bg-gradient-to-br ${preset.swatch} border border-white/20 shrink-0`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-[#F3F5F9]">{preset.name}</div>
                          <div className="text-[11px] text-[#8B98B0] truncate">{preset.desc}</div>
                        </div>
                        {active && (
                          <span className="w-2 h-2 rounded-full bg-[#60A5FA] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Audio, Haptics & Video Toggles */}
              <div>
                <div className="text-[11px] font-bold uppercase tracking-widest text-[#8B98B0] mb-2.5">
                  Sensorik &amp; Media
                </div>
                <div className="space-y-2">
                  {[
                    {
                      key: 'uiSounds',
                      label: 'Efek Suara Navigasi UI',
                      checked: settings?.uiSounds !== false,
                    },
                    {
                      key: 'ambientSoundscape',
                      label: 'Ambient Soundscape Konsol',
                      checked: settings?.ambientSoundscape !== false,
                    },
                    {
                      key: 'gamepadHaptics',
                      label: gamepadConnected ? 'Getaran Haptics (Controller Aktif)' : 'Getaran Haptics Controller',
                      checked: settings?.gamepadHaptics !== false,
                    },
                    {
                      key: 'autoPlayTrailers',
                      label: 'Auto-Play Trailer 1080p',
                      checked: settings?.autoPlayTrailers !== false,
                    },
                    {
                      key: 'inGameAiOverlay',
                      label: 'AI Companion Overlay (Saat Main)',
                      checked: settings?.inGameAiOverlay !== false,
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-black/25 border border-white/10 cursor-pointer hover:bg-white/5 transition"
                    >
                      <span className="text-xs font-medium text-[#F3F5F9]">{item.label}</span>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) => onUpdateSettings({ [item.key]: e.target.checked })}
                        className="w-4 h-4 accent-[#60A5FA]"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Quick Actions */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    window.api.gameBarToggle({ open: true, initialTab: 'home' });
                  }}
                  className="col-span-2 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB]/30 to-[#34D399]/20 hover:from-[#2563EB]/45 hover:to-[#34D399]/35 border border-[#60A5FA]/40 text-xs font-bold text-[#F3F5F9] transition"
                >
                  <GamepadIcon className="w-3.5 h-3.5 text-[#93C5FD]" />
                  Buka Game Bar Overlay (Ctrl+Shift+O)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAiCompanion?.();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-gradient-to-r from-[#2563EB]/25 to-[#7C3AED]/25 hover:from-[#2563EB]/40 hover:to-[#7C3AED]/40 border border-[#60A5FA]/35 text-xs font-semibold text-[#F3F5F9] transition"
                >
                  <SparklesIcon className="w-3.5 h-3.5 text-[#93C5FD]" />
                  AI Companion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onQuickCaptureAi?.();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-[#F3F5F9] transition"
                >
                  <CameraIcon className="w-3.5 h-3.5 text-[#34D399]" />
                  Lihat Layar (AI)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartAttractMode?.();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-[#F3F5F9] transition"
                >
                  <PlayIcon className="w-3.5 h-3.5 text-[#60A5FA]" />
                  Attract Mode
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onToggleBigPicture?.(!bigPictureMode);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-[#F3F5F9] transition"
                >
                  <GamepadIcon className="w-3.5 h-3.5 text-[#A78BFA]" />
                  {bigPictureMode ? 'Mode Desktop' : 'Mode Konsol'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettings?.();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-[#F3F5F9] transition"
                >
                  <SettingsIcon className="w-3.5 h-3.5" />
                  Pengaturan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    window.api.close();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-semibold text-[#F3F5F9] transition"
                >
                  <MinimizeIcon className="w-3.5 h-3.5" />
                  Ke System Tray
                </button>
              </div>
            </div>

            <div className="pt-5 mt-6 border-t border-white/10">
              <button
                type="button"
                onClick={() => window.api.quitApp()}
                className="w-full py-2.5 rounded-xl bg-[#2A1519] hover:bg-[#3B1B20] border border-[#F87171]/35 text-xs font-semibold text-[#FCA5A5] transition"
              >
                Keluar Sepenuhnya
              </button>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
