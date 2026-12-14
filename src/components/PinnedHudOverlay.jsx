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

function computeHudWaypoint(pos, wp, bounds) {
  if (!pos || !wp) return null;
  let dx = null;
  let dz = null;
  if (
    Number.isFinite(Number(pos.x)) &&
    Number.isFinite(Number(pos.z)) &&
    Number.isFinite(Number(wp.worldX)) &&
    Number.isFinite(Number(wp.worldZ))
  ) {
    dx = Number(wp.worldX) - Number(pos.x);
    dz = Number(wp.worldZ) - Number(pos.z);
  } else if (
    Number.isFinite(Number(pos.mapX)) &&
    Number.isFinite(Number(pos.mapY)) &&
    Number.isFinite(Number(wp.mapX)) &&
    Number.isFinite(Number(wp.mapY))
  ) {
    const b = bounds || { minX: -6000, maxX: 6288, minZ: -5000, maxZ: 5240 };
    dx = ((Number(wp.mapX) - Number(pos.mapX)) / 100) * (b.maxX - b.minX);
    dz = ((Number(wp.mapY) - Number(pos.mapY)) / 100) * (b.maxZ - b.minZ);
  }
  if (dx === null || dz === null) return null;
  const distanceM = Math.round(Math.hypot(dx, dz));
  const bearingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
  const heading = Number(pos.headingDeg);
  const relativeDeg = Number.isFinite(heading) ? (((bearingDeg - heading) % 360) + 360) % 360 : bearingDeg;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return {
    distanceM,
    relativeDeg: Math.round(relativeDeg),
    cardinal: dirs[Math.round(bearingDeg / 45) % 8],
  };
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
  const [gpsPos, setGpsPos] = useState(null);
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
        activeWaypoint: st.activeWaypoint || null,
        mapBounds: st.mapBounds || null,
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
    const unsubMap = window.api.onMapConfigUpdated?.((bundle) => {
      if (!bundle || bundle.gameId !== targetGameId) return;
      setHudState((prev) => ({
        ...prev,
        activeWaypoint: bundle.config?.activeWaypoint || null,
        mapBounds: bundle.tilePreset?.bounds || prev.mapBounds || null,
      }));
    });
    const unsubGps = window.api.onGpsPositionUpdated?.((snapshot) => {
      if (!snapshot || snapshot.gameId !== targetGameId) return;
      setGpsPos(snapshot.position || null);
    });
    return () => {
      unsubNotes?.();
      unsubMap?.();
      unsubGps?.();
    };
  }, [hudState.activeGame?.id]);

  useEffect(() => {
    if (!hudState.activeWaypoint) {
      setGpsPos(null);
      return undefined;
    }
    let alive = true;
    const targetGameId = hudState.activeGame?.id || 'global';
    window.api.gpsGetState?.(targetGameId).then((snap) => {
      if (alive && snap?.position) setGpsPos(snap.position);
    });
    return () => {
      alive = false;
    };
  }, [hudState.activeWaypoint, hudState.activeGame?.id]);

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

  useEffect(() => {
    if (!pins.minimap) {
      window.api?.hudSetInteractive?.(false);
    }
    return () => {
      window.api?.hudSetInteractive?.(false);
    };
  }, [pins.minimap]);

  const opacity = Math.max(0.3, Math.min(1, (Number(hudState.settings?.gameBarHudOpacity) || 85) / 100));
  const rec = hudState.recordingStatus || {};
  const activeWaypoint = hudState.activeWaypoint || null;
  const wpNav = computeHudWaypoint(gpsPos, activeWaypoint, hudState.mapBounds);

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

      {activeWaypoint && (
        <div
          onMouseEnter={() => window.api?.hudSetInteractive?.(true)}
          onMouseLeave={() => window.api?.hudSetInteractive?.(false)}
          className="px-2.5 py-2 rounded-[10px] bg-[#071801]/90 backdrop-blur-md border border-[#D8FF3D]/60 border-l-[3px] border-l-[#D8FF3D] shadow-lg flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-full bg-[#12340A] border border-[#D8FF3D]/50 flex items-center justify-center shrink-0">
              <svg
                viewBox="0 0 24 24"
                style={{
                  transform: `rotate(${wpNav ? wpNav.relativeDeg : 0}deg)`,
                  transition: 'transform 160ms linear',
                }}
                className="w-4 h-4"
                aria-hidden="true"
              >
                <polygon points="12,2 19,20 12,16 5,20" fill={activeWaypoint.color || '#D8FF3D'} />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-white truncate">{activeWaypoint.label}</div>
              <div className="unr-terminal text-[14px] leading-none text-[#D8FF3D] mt-0.5">
                {wpNav ? `${wpNav.distanceM}m · ${wpNav.cardinal}` : 'Menunggu sinyal GPS...'}
              </div>
            </div>
          </div>
          <button
            type="button"
            title="Batalkan Tujuan Kompas"
            onClick={() =>
              window.api?.mapSaveConfig?.({
                gameId: hudState.activeGame?.id || 'global',
                partial: { activeWaypoint: null },
              })
            }
            className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-rose-500/35 text-[11px] font-bold text-[#DCEBD2]"
          >
            ×
          </button>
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
        <div
          onMouseEnter={() => window.api?.hudSetInteractive?.(true)}
          onMouseLeave={() => window.api?.hudSetInteractive?.(false)}
        >
          <InteractiveMapPanel
            minimap
            gameId={hudState.activeGame?.id || 'global'}
            gameName={hudState.activeGame?.name || 'Umum'}
          />
        </div>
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
