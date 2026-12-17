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
    id: 'unrendered',
    name: 'UNRENDERED (Default)',
    desc: 'Hijau gelap #071801, lime #D8FF3D & ungu #884CFA',
    swatch: 'from-[#071801] via-[#D8FF3D]/60 to-[#884CFA]/45',
  },
  {
    id: 'obsidian-ps5',
    name: 'Obsidian Cinema',
    desc: 'Biru obsidian gelap & sutra perak konsol',
    swatch: 'from-[#050814] via-[#4F7BFF]/55 to-[#E2ECFF]/40',
  },
  {
    id: 'cyber-deck',
    name: 'Neon Cyber Deck',
    desc: 'Grid perspektif cyan #00F0FF & magenta #FF2E93',
    swatch: 'from-[#040E16] via-[#00F0FF]/65 to-[#FF2E93]/55',
  },
  {
    id: 'frosted-glass',
    name: 'Frosted Emerald',
    desc: 'Kaca buram mint #4DFF9E & violet bercahaya',
    swatch: 'from-[#0B1E17] via-[#4DFF9E]/55 to-[#9B6DFF]/45',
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
            className="relative z-10 w-full max-w-sm h-full border-l border-[#D8FF3D]/35 bg-[#071801]/94 backdrop-blur-2xl p-6 flex flex-col justify-between overflow-y-auto shadow-2xl"
          >
            <div className="space-y-6">
              {/* Header */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-[#D8FF3D] shadow-[0_0_12px_#D8FF3D]" />
                  <div>
                    <h2 className="unr-tech text-sm text-white">CONTROL CENTER</h2>
                    <div className="text-[10.5px] text-[#DCEBD2]/60">Aksi cepat, tema, &amp; media</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1.5 rounded-lg text-[#DCEBD2]/75 hover:text-[#D8FF3D] hover:bg-white/10 transition"
                  aria-label="Tutup Control Center"
                >
                  <CloseIcon className="w-4 h-4" />
                </button>
              </div>

              {/* Active Game Session */}
              {runningGames.length > 0 && (
                <div className="p-3.5 rounded-xl bg-[#D8FF3D]/10 border border-[#D8FF3D]/45">
                  <div className="flex items-center gap-2 unr-kicker text-[7.5px] text-[#D8FF3D] mb-1">
                    <span className="w-2 h-2 rounded-full bg-[#D8FF3D] animate-pulse" />
                    SEDANG BERJALAN
                  </div>
                  <div className="text-sm font-semibold text-white truncate">{runningGames[0].name}</div>
                </div>
              )}

              {/* Spatial Theme Switcher */}
              <div>
                <div className="unr-kicker text-[7.5px] text-[#D8FF3D] mb-2.5">
                  // TEMA VISUAL
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {THEME_PRESETS.map((preset) => {
                    const active = (settings?.themePreset || 'unrendered') === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onUpdateSettings({ themePreset: preset.id })}
                        className={`flex items-center gap-3 p-2.5 rounded-xl border text-left transition ${
                          active
                            ? 'bg-[#12340A] border-[#D8FF3D] shadow-md'
                            : 'bg-[#041000]/65 border-white/10 hover:border-[#D8FF3D]/45'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-lg bg-gradient-to-br ${preset.swatch} border border-white/20 shrink-0`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white">{preset.name}</div>
                          <div className="text-[11px] text-[#DCEBD2]/65 truncate">{preset.desc}</div>
                        </div>
                        {active && (
                          <span className="w-2 h-2 rounded-full bg-[#D8FF3D] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Audio, Haptics & Video Toggles */}
              <div>
                <div className="unr-kicker text-[7.5px] text-[#D8FF3D] mb-2.5">
                  // SENSORIK &amp; MEDIA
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
                      className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#041000]/65 border border-white/10 cursor-pointer hover:border-[#D8FF3D]/40 transition"
                    >
                      <span className="text-xs font-medium text-white">{item.label}</span>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) => onUpdateSettings({ [item.key]: e.target.checked })}
                        className="w-4 h-4 accent-[#D8FF3D]"
                      />
                    </label>
                  ))}

                  {settings?.inGameAiOverlay !== false && (
                    <div className="p-3 rounded-xl bg-[#041000]/65 border border-white/10 space-y-2">
                      <div className="text-[11px] font-semibold text-[#DCEBD2]/85">
                        Mode Kapsul AI In-Game (188×44)
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { id: 'stealth', label: 'Auto-Fade' },
                          { id: 'always', label: 'Selalu Tampil' },
                          { id: 'hidden', label: 'Sembunyikan' },
                        ].map((m) => {
                          const active = (settings?.inGameCapsuleMode || 'stealth') === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => onUpdateSettings({ inGameCapsuleMode: m.id })}
                              className={`py-1.5 px-2 rounded-lg text-[10.5px] font-bold border transition ${
                                active
                                  ? 'bg-[#D8FF3D] border-[#D8FF3D] text-[#071801]'
                                  : 'bg-[#0D2405] border-white/10 text-[#DCEBD2]/75 hover:border-[#D8FF3D]/45'
                              }`}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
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
                  className="col-span-2 flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] transition"
                >
                  <GamepadIcon className="w-3.5 h-3.5" />
                  Buka Game Bar Overlay (Ctrl+Shift+O)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAiCompanion?.();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#884CFA]/25 hover:bg-[#884CFA]/40 border border-[#884CFA] text-xs font-semibold text-white transition"
                >
                  <SparklesIcon className="w-3.5 h-3.5 text-[#D7C2FF]" />
                  AI Companion
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onQuickCaptureAi?.();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white transition"
                >
                  <CameraIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                  Lihat Layar (AI)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartAttractMode?.();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white transition"
                >
                  <PlayIcon className="w-3.5 h-3.5 text-[#2FA8FF]" />
                  Attract Mode
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onToggleBigPicture?.(!bigPictureMode);
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white transition"
                >
                  <GamepadIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                  {bigPictureMode ? 'Mode Desktop' : 'Mode Konsol'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettings?.();
                  }}
                  className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white transition"
                >
                  <SettingsIcon className="w-3.5 h-3.5" />
                  Pengaturan Lengkap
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
