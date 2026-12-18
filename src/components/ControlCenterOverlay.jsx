import { useEffect, useRef, useState } from 'react';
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
import { findNextSpatialTarget } from '../hooks/useSpatialNav.js';

const THEME_PRESETS = [
  {
    id: 'unrendered',
    name: 'UNRENDERED',
    swatch: 'from-[#071801] via-[#D8FF3D]/70 to-[#884CFA]/55',
  },
  {
    id: 'cinema-vault',
    name: 'Cinema Vault',
    swatch: 'from-[#080A0C] via-[#1C2129] to-[#D8FF3D]/75',
  },
  {
    id: 'obsidian-ps5',
    name: 'Obsidian',
    swatch: 'from-[#050814] via-[#4F7BFF]/65 to-[#E2ECFF]/45',
  },
  {
    id: 'cyber-deck',
    name: 'Cyber Deck',
    swatch: 'from-[#040E16] via-[#00F0FF]/70 to-[#FF2E93]/60',
  },
  {
    id: 'frosted-glass',
    name: 'Frosted',
    swatch: 'from-[#0B1E17] via-[#4DFF9E]/65 to-[#9B6DFF]/50',
  },
];

const NAV_SELECTOR = '[data-nav-item]:not([disabled])';

function ToggleRow({ label, sublabel, active, onClick }) {
  return (
    <button
      type="button"
      data-nav-item="true"
      onClick={onClick}
      className="gb-focus w-full h-10 px-3 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.45)] flex items-center justify-between gap-2 text-left transition"
    >
      <div className="min-w-0">
        <div className="text-xs font-semibold text-white truncate">{label}</div>
        {sublabel && <div className="text-[10px] text-[#DCEBD2]/60 truncate">{sublabel}</div>}
      </div>
      <span
        className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-extrabold tracking-wider ${
          active
            ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)]'
            : 'bg-white/8 text-[#DCEBD2]/55 border border-white/10'
        }`}
      >
        {active ? 'ON' : 'OFF'}
      </span>
    </button>
  );
}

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
  const [activeTab, setActiveTab] = useState('main'); // 'main' | 'prefs'
  const panelRef = useRef(null);
  const bodyRef = useRef(null);
  const prevFocusRef = useRef(null);
  const wasOpenRef = useRef(false);

  // Auto-focus first action inside Control Center on open, and restore previous focus on close
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      wasOpenRef.current = true;
      prevFocusRef.current = document.activeElement;
      setActiveTab('main');

      const focusPrimary = () => {
        const container = bodyRef.current || panelRef.current;
        if (!container) return;
        const first = container.querySelector(NAV_SELECTOR);
        if (first && typeof first.focus === 'function') {
          first.focus({ preventScroll: true });
        }
      };

      const raf = window.requestAnimationFrame(focusPrimary);
      const timer = window.setTimeout(focusPrimary, 60);
      return () => {
        window.cancelAnimationFrame(raf);
        window.clearTimeout(timer);
      };
    }

    if (!open && wasOpenRef.current) {
      wasOpenRef.current = false;
      const prev = prevFocusRef.current;
      prevFocusRef.current = null;
      if (prev && prev.isConnected && typeof prev.focus === 'function') {
        window.requestAnimationFrame(() => prev.focus({ preventScroll: true }));
      }
    }
    return undefined;
  }, [open]);

  // Re-focus first nav item inside body cleanly whenever tab changes while open
  useEffect(() => {
    if (!open) return undefined;
    const raf = window.requestAnimationFrame(() => {
      const first = bodyRef.current?.querySelector(NAV_SELECTOR);
      if (first && typeof first.focus === 'function') {
        first.focus({ preventScroll: true });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open, activeTab]);

  // Listen for LB/RB modal tab switches dispatched by gamepad handler
  useEffect(() => {
    if (!open) return undefined;
    const handleTabSwitch = (e) => {
      if (e.detail?.modal !== 'control-center') return;
      setActiveTab((cur) => (cur === 'main' ? 'prefs' : 'main'));
    };
    window.addEventListener('gc-modal-tab', handleTabSwitch);
    return () => window.removeEventListener('gc-modal-tab', handleTabSwitch);
  }, [open]);

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose?.();
      return;
    }
    const dirMap = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
    };
    const dir = dirMap[e.key];
    if (dir && panelRef.current) {
      e.preventDefault();
      e.stopPropagation();
      const next = findNextSpatialTarget(panelRef.current, document.activeElement, dir, NAV_SELECTOR);
      if (next) {
        next.focus({ preventScroll: false });
        next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[75] flex justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <motion.aside
            ref={panelRef}
            data-modal-root="control-center"
            role="dialog"
            aria-modal="true"
            aria-label="Control Center"
            onKeyDown={handleKeyDown}
            initial={{ x: '100%', opacity: 0.7 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: '100%', opacity: 0.7 }}
            transition={{ type: 'spring', stiffness: 360, damping: 34 }}
            className="relative z-10 w-full max-w-[360px] h-full border-l border-[rgba(var(--theme-accent-rgb),0.26)] bg-[rgba(var(--theme-bg-rgb),0.96)] backdrop-blur-xl flex flex-col shadow-2xl"
          >
            {/* Header */}
            <div className="shrink-0 unr-modal-header px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--theme-accent)] shadow-[0_0_10px_rgba(var(--theme-accent-rgb),0.8)]" />
                <h2 className="unr-tech text-xs text-white tracking-wider">CONTROL CENTER</h2>
              </div>
              <button
                type="button"
                data-nav-item="true"
                onClick={onClose}
                className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/75 hover:text-[var(--theme-accent)] hover:bg-white/10 transition"
                aria-label="Tutup Control Center"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            {/* 2-Tab Pill Switcher */}
            <div className="shrink-0 px-5 pt-3 pb-2">
              <div className="grid grid-cols-2 gap-1 p-1 rounded-[10px] unr-modal-surface">
                {[
                  { id: 'main', label: 'Utama' },
                  { id: 'prefs', label: 'Tampilan & Tema' },
                ].map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      data-nav-item="true"
                      onClick={() => setActiveTab(tab.id)}
                      className={`gb-focus h-8 rounded-[8px] text-xs font-bold transition ${
                        active
                          ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)] shadow-sm'
                          : 'text-[#DCEBD2]/70 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body */}
            <div ref={bodyRef} className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-4">
              {runningGames.length > 0 && (
                <div className="px-3 py-2 rounded-[10px] bg-[rgba(var(--theme-accent-rgb),0.1)] border border-[rgba(var(--theme-accent-rgb),0.35)] flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[var(--theme-accent)] animate-pulse shrink-0" />
                  <span className="text-xs font-semibold text-white truncate">{runningGames[0].name}</span>
                </div>
              )}

              {activeTab === 'main' ? (
                <>
                  {/* Primary Hero CTA */}
                  <button
                    type="button"
                    data-nav-item="true"
                    onClick={() => {
                      onClose();
                      window.api.gameBarToggle({ open: true, initialTab: 'home' });
                    }}
                    className="gb-focus w-full h-11 px-4 rounded-[10px] bg-[var(--theme-accent)] hover:brightness-110 text-xs font-extrabold text-[var(--theme-on-accent)] flex items-center justify-between transition"
                  >
                    <span className="inline-flex items-center gap-2">
                      <GamepadIcon className="w-4 h-4" />
                      Buka Game Bar
                    </span>
                    <span className="text-[10px] font-mono opacity-75">Ctrl+Shift+O</span>
                  </button>

                  {/* 2x2 Action Grid */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-nav-item="true"
                      onClick={() => {
                        onClose();
                        onToggleBigPicture?.(!bigPictureMode);
                      }}
                      className="gb-focus h-11 px-3 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.45)] flex items-center gap-2 text-xs font-semibold text-white transition"
                    >
                      <GamepadIcon className="w-4 h-4 text-[var(--theme-accent)] shrink-0" />
                      <span className="truncate">{bigPictureMode ? 'Mode Desktop' : 'Mode Konsol'}</span>
                    </button>

                    {onOpenAiCompanion && (
                    <button
                      type="button"
                      data-nav-item="true"
                      onClick={() => {
                        onClose();
                        onOpenAiCompanion?.();
                      }}
                      className="gb-focus h-11 px-3 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.45)] flex items-center gap-2 text-xs font-semibold text-white transition"
                    >
                      <SparklesIcon className="w-4 h-4 text-[#C7A6FF] shrink-0" />
                      <span className="truncate">AI Companion</span>
                    </button>
                    )}

                    <button
                      type="button"
                      data-nav-item="true"
                      onClick={() => {
                        onClose();
                        onOpenSettings?.();
                      }}
                      className="gb-focus h-11 px-3 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.45)] flex items-center gap-2 text-xs font-semibold text-white transition"
                    >
                      <SettingsIcon className="w-4 h-4 text-[#DCEBD2]/80 shrink-0" />
                      <span className="truncate">Pengaturan</span>
                    </button>

                    {onQuickCaptureAi && (
                    <button
                      type="button"
                      data-nav-item="true"
                      onClick={() => {
                        onClose();
                        onQuickCaptureAi?.();
                      }}
                      className="gb-focus h-11 px-3 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.45)] flex items-center gap-2 text-xs font-semibold text-white transition"
                    >
                      <CameraIcon className="w-4 h-4 text-[var(--theme-accent)] shrink-0" />
                      <span className="truncate">Lihat Layar</span>
                    </button>
                    )}
                  </div>

                  {/* Essential Toggles */}
                  <div className="space-y-2">
                    <div className="unr-kicker text-[7px] text-[#DCEBD2]/55 px-0.5">KONTROL CEPAT</div>
                    <ToggleRow
                      label="Suara Navigasi UI"
                      active={settings?.uiSounds !== false}
                      onClick={() => onUpdateSettings({ uiSounds: !(settings?.uiSounds !== false) })}
                    />
                    <ToggleRow
                      label="Auto-Play Trailer HD"
                      active={settings?.autoPlayTrailers !== false}
                      onClick={() => onUpdateSettings({ autoPlayTrailers: !(settings?.autoPlayTrailers !== false) })}
                    />
                  </div>

                  {/* Power Row */}
                  <div className="pt-1 space-y-2">
                    <div className="unr-kicker text-[7px] text-[#DCEBD2]/55 px-0.5">JENDELA</div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-nav-item="true"
                        onClick={() => {
                          onClose();
                          window.api.close();
                        }}
                        className="gb-focus h-10 px-3 rounded-[10px] unr-modal-surface hover:border-white/25 flex items-center justify-center gap-1.5 text-xs font-semibold text-[#F3F5F9] transition"
                      >
                        <MinimizeIcon className="w-3.5 h-3.5" />
                        System Tray
                      </button>
                      <button
                        type="button"
                        data-nav-item="true"
                        onClick={() => window.api.quitApp()}
                        className="gb-focus h-10 px-3 rounded-[10px] bg-[#2A1519]/90 hover:bg-[#3B1B20] border border-[#F87171]/35 flex items-center justify-center text-xs font-semibold text-[#FCA5A5] transition"
                      >
                        Keluar
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* Compact 2-Column Theme Grid */}
                  <div className="space-y-2">
                    <div className="unr-kicker text-[7px] text-[#DCEBD2]/55 px-0.5">TEMA VISUAL</div>
                    <div className="grid grid-cols-2 gap-2">
                      {THEME_PRESETS.map((preset) => {
                        const active = (settings?.themePreset || 'unrendered') === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            data-nav-item="true"
                            onClick={() => onUpdateSettings({ themePreset: preset.id })}
                            className={`gb-focus h-11 px-2.5 rounded-[10px] border flex items-center gap-2 text-left transition ${
                              active
                                ? 'bg-[rgba(var(--theme-accent-rgb),0.14)] border-[var(--theme-accent)]'
                                : 'unr-modal-surface hover:border-white/25'
                            }`}
                          >
                            <span
                              className={`w-6 h-6 rounded-md bg-gradient-to-br ${preset.swatch} border border-white/20 shrink-0`}
                            />
                            <span className="text-[11px] font-bold text-white truncate flex-1">{preset.name}</span>
                            {active && (
                              <span className="w-1.5 h-1.5 rounded-full bg-[var(--theme-accent)] shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Sensory & Capsule */}
                  <div className="space-y-2">
                    <div className="unr-kicker text-[7px] text-[#DCEBD2]/55 px-0.5">SENSORIK &amp; OVERLAY</div>
                    <ToggleRow
                      label="Ambient Sound Konsol"
                      active={settings?.ambientSoundscape !== false}
                      onClick={() =>
                        onUpdateSettings({ ambientSoundscape: !(settings?.ambientSoundscape !== false) })
                      }
                    />
                    <ToggleRow
                      label="Getaran Haptics"
                      sublabel={gamepadConnected ? 'Controller terhubung' : undefined}
                      active={settings?.gamepadHaptics !== false}
                      onClick={() => onUpdateSettings({ gamepadHaptics: !(settings?.gamepadHaptics !== false) })}
                    />
                    {Boolean(settings?.aiEnabled) && (
                      <>
                        <ToggleRow
                          label="Kapsul AI In-Game"
                          active={settings?.inGameAiOverlay !== false}
                          onClick={() => onUpdateSettings({ inGameAiOverlay: !(settings?.inGameAiOverlay !== false) })}
                        />

                        {settings?.inGameAiOverlay !== false && (
                          <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                            {[
                              { id: 'stealth', label: 'Auto-Fade' },
                              { id: 'always', label: 'Tampil' },
                              { id: 'hidden', label: 'Sembunyi' },
                            ].map((m) => {
                              const active = (settings?.inGameCapsuleMode || 'stealth') === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  data-nav-item="true"
                                  onClick={() => onUpdateSettings({ inGameCapsuleMode: m.id })}
                                  className={`gb-focus h-8 rounded-[8px] text-[10.5px] font-bold border transition ${
                                    active
                                      ? 'bg-[var(--theme-accent)] border-[var(--theme-accent)] text-[var(--theme-on-accent)]'
                                      : 'unr-modal-surface text-[#DCEBD2]/75 hover:text-white'
                                  }`}
                                >
                                  {m.label}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Attract Mode */}
                  <button
                    type="button"
                    data-nav-item="true"
                    onClick={() => {
                      onClose();
                      onStartAttractMode?.();
                    }}
                    className="gb-focus w-full h-10 px-3 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.45)] flex items-center justify-between text-xs font-semibold text-white transition"
                  >
                    <span className="inline-flex items-center gap-2">
                      <PlayIcon className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                      Attract Mode (Cinema)
                    </span>
                    <span className="text-[10px] text-[#DCEBD2]/55">Screensaver</span>
                  </button>
                </>
              )}
            </div>

            {/* Single-Line Controller Hint Footer */}
            <div className="shrink-0 unr-modal-footer px-5 py-2.5 text-[10px] text-[#DCEBD2]/60 flex items-center justify-between">
              <span>D-Pad Navigasi · LB/RB Tab</span>
              <span>A Pilih · B Tutup</span>
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}
