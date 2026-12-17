import { DownloadIcon, RefreshIcon } from './Icons.jsx';

const GLYPHS = {
  xbox: {
    confirm: 'A',
    back: 'B',
    quickPlay: 'X',
    secondary: 'Y',
    bumpers: 'LB / RB',
    menu: 'Menu',
    view: 'View',
  },
  playstation: {
    confirm: '✕',
    back: '○',
    quickPlay: '□',
    secondary: '△',
    bumpers: 'L1 / R1',
    menu: 'Options',
    view: 'Share',
  },
};

export function ControllerHud({ glyphFamily = 'xbox', hints = [], visible = false }) {
  if (!visible || hints.length === 0) return null;
  const map = GLYPHS[glyphFamily] || GLYPHS.xbox;

  return (
    <div className="pointer-events-none fixed bottom-10 left-1/2 -translate-x-1/2 z-40">
      <div className="flex items-center gap-4 px-5 py-2 rounded-xl bg-[#041000]/94 backdrop-blur-md border border-[#D8FF3D]/35 shadow-[0_12px_36px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.1)]">
        {hints.slice(0, 5).map((h) => (
          <div key={h.key} className="flex items-center gap-2 text-xs font-medium text-[#DCEBD2]">
            <span className="inline-flex items-center justify-center min-w-6 h-5 px-2 rounded-[5px] bg-[#12340A] border border-[#D8FF3D]/60 text-[#D8FF3D] unr-kicker text-[7px] leading-none">
              {map[h.key] || h.key}
            </span>
            <span className="text-[#DCEBD2]/85">{h.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AnchoredBottomHud({
  totalGames = 0,
  runningGame = null,
  activeDownload = null,
  importProgress = null,
  scanMinimized = false,
  inputMode = 'pointer',
  glyphFamily = 'xbox',
  contextTitle = 'UNRENDERED // LAUNCHER',
  desktopHints = [],
  gamepadHints = [],
  onOpenDownloads,
  onRestoreScan,
  onOpenShortcuts,
}) {
  const map = GLYPHS[glyphFamily] || GLYPHS.xbox;
  const useGamepadGlyphs = inputMode === 'gamepad';

  return (
    <footer className="h-[34px] shrink-0 px-4 bg-[var(--theme-deep)]/94 border-t border-[var(--theme-glass-border)] flex items-center justify-between gap-3 z-30 select-none transition-colors">
      {/* Left Status Cluster */}
      <div className="flex items-center gap-3 min-w-0">
        <span className="unr-kicker text-[7px] text-[#D8FF3D] shrink-0">
          {contextTitle}
        </span>
        <span className="text-[11px] font-semibold text-[#DCEBD2]/65 truncate">
          {totalGames} Game
        </span>

        {runningGame && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] bg-[#12340A] border border-[#D8FF3D]/55 text-[11px] font-semibold text-white shrink-0 max-w-52">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse shrink-0" />
            <span className="truncate">Aktif: {runningGame.name}</span>
          </span>
        )}

        {activeDownload && (
          <button
            type="button"
            onClick={onOpenDownloads}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] bg-[#2FA8FF]/14 hover:bg-[#2FA8FF]/24 border border-[#2FA8FF]/50 text-[11px] font-semibold text-[#8FD2FF] shrink-0 transition"
            title="Klik untuk membuka antrean download"
          >
            <DownloadIcon className="w-3 h-3 animate-bounce shrink-0" />
            <span className="truncate max-w-44">
              {activeDownload.status === 'extracting' ? `Ekstrak: ${activeDownload.title}` : activeDownload.title}
            </span>
            <span className="unr-terminal text-[14px] leading-none text-[#D8FF3D]">
              {activeDownload.percent || 0}%
            </span>
          </button>
        )}

        {importProgress && scanMinimized && (
          <button
            type="button"
            onClick={onRestoreScan}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] bg-[#D8FF3D]/14 hover:bg-[#D8FF3D]/24 border border-[#D8FF3D]/55 text-[11px] font-semibold text-[#D8FF3D] shrink-0 transition"
            title="Klik untuk tampilkan layar penuh proses scan"
          >
            <RefreshIcon className="w-3 h-3 animate-spin shrink-0" />
            <span>
              {importProgress.total > 0
                ? `Memproses (${importProgress.current}/${importProgress.total})`
                : 'Memindai...'}
            </span>
          </button>
        )}
      </div>

      {/* Right Adaptive Keycaps / Gamepad Glyphs */}
      <div className="hidden md:flex items-center gap-3.5 shrink-0">
        {useGamepadGlyphs
          ? gamepadHints.slice(0, 5).map((h) => (
              <div key={h.key} className="flex items-center gap-1.5 text-[11px] font-semibold text-[#DCEBD2]/85">
                <span className="inline-flex items-center justify-center min-w-5 h-[18px] px-1.5 rounded-[4px] bg-[#12340A] border border-[#D8FF3D]/60 text-[#D8FF3D] unr-kicker text-[6.5px] leading-none">
                  {map[h.key] || h.key}
                </span>
                <span>{h.label}</span>
              </div>
            ))
          : desktopHints.slice(0, 5).map((h) => (
              <div key={h.key} className="flex items-center gap-1.5 text-[11px] font-semibold text-[#DCEBD2]/85">
                <span
                  className={`inline-flex items-center justify-center min-w-5 h-[18px] px-1.5 rounded-[4px] border unr-kicker text-[6.5px] leading-none ${
                    h.purple
                      ? 'bg-[#884CFA]/22 border-[#884CFA] text-[#D7C2FF]'
                      : 'bg-[#12340A] border-[#D8FF3D]/58 text-[#D8FF3D]'
                  }`}
                >
                  {h.key}
                </span>
                <span>{h.label}</span>
              </div>
            ))}
        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[5px] bg-[#0D2405]/80 hover:bg-[#12340A] border border-white/12 hover:border-[#D8FF3D]/55 text-[11px] font-semibold text-[#DCEBD2]/85 hover:text-[#D8FF3D] transition"
            title="Lihat Panduan Pintasan Keyboard & Controller (?)"
          >
            <span className="unr-kicker text-[6.5px] text-[#D8FF3D]">?</span>
            <span>Pintasan</span>
          </button>
        )}
      </div>
    </footer>
  );
}
