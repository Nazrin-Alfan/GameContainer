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
    <div className="pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 z-40">
      <div className="flex items-center gap-4 px-5 py-2 rounded-full bg-[#121620]/95 border border-white/14 shadow-[0_12px_36px_rgba(0,0,0,0.75)]">
        {hints.slice(0, 5).map((h) => (
          <div key={h.key} className="flex items-center gap-2 text-xs font-medium text-[#F3F5F9]">
            <span className="inline-flex items-center justify-center min-w-6 h-6 px-2 rounded-full bg-[#F3F5F9] text-[#0B0D12] font-bold text-[11px]">
              {map[h.key] || h.key}
            </span>
            <span className="text-[#A6B0C3]">{h.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
