import { useEffect, useState } from 'react';
import { InteractiveMapPanel } from './InteractiveMapPanel.jsx';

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
    const targetGameId = hudState.activeGame?.id || 'global';
    const unsubNotes = window.api.onNotesUpdated?.((payload) => {
      if (!payload?.notes) return;
      if (payload.gameId === targetGameId || (targetGameId === 'global' && payload.gameId === 'global')) {
        setNotes(payload.notes);
      }
    });
    return () => unsubNotes?.();
  }, [hudState.activeGame?.id]);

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
      className="w-screen h-screen p-1.5 flex flex-col gap-2 select-none overflow-hidden text-[#DCEBD2]"
      style={{ opacity }}
    >
      {(rec.recording || rec.replayArmed || rec.micMuted) && (
        <div className="flex flex-wrap gap-1.5">
          {rec.recording && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] bg-[#12340A]/90 border border-[#FF3B3B] unr-kicker text-[7px] text-white shadow">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FF3B3B] shadow-[0_0_8px_#FF3B3B]" />
              REC {Math.floor((rec.recSeconds || 0) / 60)}:{String((rec.recSeconds || 0) % 60).padStart(2, '0')}
            </span>
          )}
          {rec.replayArmed && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-[7px] bg-[#12340A]/90 border border-[#2FA8FF] unr-kicker text-[7px] text-white shadow">
              REPLAY {rec.replayDurationSec || 30}S
            </span>
          )}
          {rec.micMuted && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-[7px] bg-[#12340A]/90 border border-[#FF3B3B] unr-kicker text-[7px] text-[#FF8E8E] shadow">
              MIC MUTED
            </span>
          )}
        </div>
      )}

      {pins.performance && (
        <div className="p-2.5 rounded-[10px] bg-[#071801]/84 backdrop-blur-md border border-[#D8FF3D]/25 border-l-[3px] border-l-[#D8FF3D] shadow-[0_12px_28px_rgba(0,0,0,0.52)] space-y-1">
          <div className="flex items-center justify-between">
            <span className="unr-kicker text-[7px] text-[#D8FF3D]">PERFORMA</span>
            {perf?.fps != null && <span className="unr-terminal text-[19px] leading-none text-[#FFB020]">{perf.fps} FPS</span>}
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 unr-terminal text-[16px] leading-tight">
            <span>CPU <span className="text-white">{perf?.cpuPercent ?? '--'}%</span></span>
            <span>GPU <span className="text-white">{perf?.gpuPercent != null ? `${perf.gpuPercent}%` : 'N/A'}</span></span>
            <span>RAM <span className="text-white">{perf ? `${perf.ramUsedGb}G` : '--'}</span></span>
            <span>VRAM <span className="text-white">{perf?.vramUsedGb != null ? `${perf.vramUsedGb}G` : 'N/A'}</span></span>
          </div>
        </div>
      )}

      {pins.clock && (
        <div className="px-3 py-2 rounded-[10px] bg-[#071801]/84 backdrop-blur-md border border-white/14 shadow-[0_10px_24px_rgba(0,0,0,0.48)] flex items-center justify-between">
          <span className="unr-terminal text-[20px] leading-none text-white">{clock}</span>
          {hudState.activeGame?.startedAt && (
            <span className="unr-terminal text-[18px] leading-none text-[#D8FF3D]">Sesi {formatElapsed(hudState.activeGame.startedAt)}</span>
          )}
        </div>
      )}

      {pins.media && media?.hasSession && media?.title && (
        <div className="px-3 py-2 rounded-[10px] bg-[#071801]/84 backdrop-blur-md border border-white/14 border-l-[3px] border-l-[#2FA8FF] shadow-lg">
          <div className="text-[11.5px] font-bold text-white truncate">{media.title}</div>
          {media.artist && <div className="text-[10.5px] text-[#DCEBD2]/65 truncate">{media.artist}</div>}
        </div>
      )}

      {pins.notes && notes && (notes.text || (notes.checklist || []).length > 0) && (
        <div className="p-2.5 rounded-[10px] bg-[#071801]/84 backdrop-blur-md border border-[#884CFA]/35 border-l-[3px] border-l-[#884CFA] shadow-lg space-y-1">
          <div className="unr-kicker text-[7px] text-[#C7A6FF]">CATATAN GAME</div>
          {notes.text && <p className="text-[11px] text-[#DCEBD2] line-clamp-2">{notes.text}</p>}
          {(notes.checklist || [])
            .filter((c) => !c.done)
            .slice(0, 3)
            .map((c) => (
              <div key={c.id} className="text-[11px] text-[#DCEBD2] truncate">
                • {c.text}
              </div>
            ))}
        </div>
      )}

      {pins.minimap && (
        <InteractiveMapPanel
          minimap
          gameId={hudState.activeGame?.id || 'global'}
          gameName={hudState.activeGame?.name || 'Umum'}
        />
      )}

      {toast && (
        <div className="p-2.5 rounded-[10px] bg-[#071801]/92 backdrop-blur-md border border-[#D8FF3D]/55 shadow-lg">
          <div className="unr-kicker text-[7.5px] text-[#D8FF3D]">{toast.title}</div>
          {toast.message && <div className="text-[11px] text-[#DCEBD2] truncate mt-1">{toast.message}</div>}
        </div>
      )}
    </div>
  );
}
