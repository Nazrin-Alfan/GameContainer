import { useEffect, useState } from 'react';

function formatElapsed(startedAt) {
  if (!startedAt) return '00:00';
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(s)}` : `${pad(mins)}:${pad(s)}`;
}

export function PinnedHudOverlay() {
  const [hudState, setHudState] = useState({
    settings: {
      gameBarPinnedWidgets: { performance: false, clock: false, media: false, notes: false },
      gameBarHudOpacity: 85,
      gameBarHudPosition: 'top-left',
    },
    activeGame: null,
    recordingStatus: { recording: false, recSeconds: 0, replayArmed: false, replayDurationSec: 30, micMuted: false },
  });
  const [perf, setPerf] = useState(null);
  const [media, setMedia] = useState(null);
  const [notes, setNotes] = useState(null);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );
  const [toast, setToast] = useState(null);

  useEffect(() => {
    let alive = true;
    window.api.gameBarGetState().then((st) => {
      if (!alive || !st) return;
      setHudState({
        settings: st.settings || {},
        activeGame: st.activeGame || null,
        recordingStatus: st.recordingStatus || {},
      });
    });
    const unsubHud = window.api.onHudStateChanged((payload) => {
      if (payload) setHudState(payload);
    });
    const unsubToast = window.api.onGameBarToast((t) => {
      if (t) setToast(t);
    });
    const timer = setInterval(() => {
      setClock(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    }, 5000);
    return () => {
      alive = false;
      unsubHud?.();
      unsubToast?.();
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const pins = hudState.settings?.gameBarPinnedWidgets || {};

  useEffect(() => {
    if (!pins.performance) return undefined;
    let alive = true;
    const sample = async () => {
      const res = await window.api.gameBarGetPerformance();
      if (alive && res) setPerf(res);
    };
    sample();
    const t = setInterval(sample, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pins.performance]);

  useEffect(() => {
    if (!pins.media) return undefined;
    let alive = true;
    const sample = async () => {
      const res = await window.api.gameBarGetMediaState();
      if (alive && res) setMedia(res);
    };
    sample();
    const t = setInterval(sample, 3500);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pins.media]);

  useEffect(() => {
    if (!pins.notes) return undefined;
    let alive = true;
    window.api.notesLoad(hudState.activeGame?.id || 'global').then((n) => {
      if (alive && n) setNotes(n);
    });
    return () => {
      alive = false;
    };
  }, [pins.notes, hudState.activeGame?.id]);

  const opacity = Math.max(0.3, Math.min(1, (Number(hudState.settings?.gameBarHudOpacity) || 85) / 100));
  const rec = hudState.recordingStatus || {};

  return (
    <div
      className="w-screen h-screen p-1.5 flex flex-col gap-2 select-none overflow-hidden text-[#F3F5F9]"
      style={{ opacity }}
    >
      {(rec.recording || rec.replayArmed || rec.micMuted) && (
        <div className="flex flex-wrap gap-1.5">
          {rec.recording && (
            <span className="px-2.5 py-1 rounded-full bg-rose-600/90 border border-rose-300/40 text-[10px] font-bold shadow">
              ● REC {Math.floor((rec.recSeconds || 0) / 60)}:{String((rec.recSeconds || 0) % 60).padStart(2, '0')}
            </span>
          )}
          {rec.replayArmed && (
            <span className="px-2.5 py-1 rounded-full bg-[#0C101A]/90 border border-[#60A5FA]/45 text-[10px] font-bold text-[#93C5FD] shadow">
              REPLAY {rec.replayDurationSec || 30}s
            </span>
          )}
          {rec.micMuted && (
            <span className="px-2.5 py-1 rounded-full bg-[#0C101A]/90 border border-rose-400/45 text-[10px] font-bold text-rose-200 shadow">
              MIC MUTED
            </span>
          )}
        </div>
      )}

      {pins.performance && (
        <div className="p-2.5 rounded-xl bg-[#0B0F19]/90 border border-white/16 shadow-lg text-[11px] font-mono space-y-1">
          <div className="flex items-center justify-between text-[10px] font-sans font-bold text-[#93C5FD]">
            <span>PERFORMA</span>
            {perf?.fps != null && <span className="text-[#FBBF24]">{perf.fps} FPS</span>}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
            <span>CPU: {perf?.cpuPercent ?? '--'}%</span>
            <span>GPU: {perf?.gpuPercent != null ? `${perf.gpuPercent}%` : 'N/A'}</span>
            <span>RAM: {perf ? `${perf.ramUsedGb}G` : '--'}</span>
            <span>VRAM: {perf?.vramUsedGb != null ? `${perf.vramUsedGb}G` : 'N/A'}</span>
          </div>
        </div>
      )}

      {pins.clock && (
        <div className="px-3 py-2 rounded-xl bg-[#0B0F19]/90 border border-white/16 shadow-lg flex items-center justify-between text-xs font-mono">
          <span className="font-bold">{clock}</span>
          {hudState.activeGame?.startedAt && (
            <span className="text-[#34D399]">Sesi {formatElapsed(hudState.activeGame.startedAt)}</span>
          )}
        </div>
      )}

      {pins.media && media?.hasSession && media?.title && (
        <div className="px-3 py-2 rounded-xl bg-[#0B0F19]/90 border border-white/16 shadow-lg">
          <div className="text-[11px] font-bold truncate">{media.title}</div>
          {media.artist && <div className="text-[10px] text-[#94A3B8] truncate">{media.artist}</div>}
        </div>
      )}

      {pins.notes && notes && (notes.text || (notes.checklist || []).length > 0) && (
        <div className="p-2.5 rounded-xl bg-[#0B0F19]/90 border border-white/16 shadow-lg space-y-1">
          <div className="text-[10px] font-bold text-[#34D399]">CATATAN GAME</div>
          {notes.text && <p className="text-[11px] text-[#CBD5E1] line-clamp-2">{notes.text}</p>}
          {(notes.checklist || [])
            .filter((c) => !c.done)
            .slice(0, 3)
            .map((c) => (
              <div key={c.id} className="text-[10px] text-[#E2E8F0] truncate">
                • {c.text}
              </div>
            ))}
        </div>
      )}

      {toast && (
        <div className="p-2.5 rounded-xl bg-[#0B0F19]/95 border border-[#60A5FA]/45 shadow-lg">
          <div className="text-[11px] font-bold text-[#93C5FD]">{toast.title}</div>
          {toast.message && <div className="text-[10px] text-[#CBD5E1] truncate">{toast.message}</div>}
        </div>
      )}
    </div>
  );
}
