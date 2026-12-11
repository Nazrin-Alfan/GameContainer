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
    <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-40">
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
