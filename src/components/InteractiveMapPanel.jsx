import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CloseIcon,
  ExternalLinkIcon,
  MapIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  TrashIcon,
} from './Icons.jsx';

const PIN_CATEGORIES = [
  { id: 'quest', label: 'Quest', color: '#D8FF3D' },
  { id: 'boss', label: 'Boss', color: '#FF3B3B' },
  { id: 'loot', label: 'Loot', color: '#2FA8FF' },
  { id: 'note', label: 'Catatan', color: '#C7A6FF' },
];

function formatCompassHeading(deg) {
  if (!Number.isFinite(Number(deg))) return '--';
  const d = ((Number(deg) % 360) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(d / 45) % 8;
  return `${Math.round(d)}° ${dirs[idx]}`;
}

function HyruleTileGrid({ tilePreset, hdTiles = false }) {
  const z = hdTiles ? 4 : tilePreset?.zoom || 3;
  const cols = hdTiles ? 12 : tilePreset?.cols || 6;
  const rows = hdTiles ? 10 : tilePreset?.rows || 5;
  const baseUrl = tilePreset?.tileBaseUrl || 'https://objmap.zeldamods.org/game_files/maptex';

  const tiles = useMemo(() => {
    const arr = [];
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        arr.push({ x, y, url: `${baseUrl}/${z}/${x}/${y}.png` });
      }
    }
    return arr;
  }, [baseUrl, z, cols, rows]);

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
        width: '100%',
        height: '100%',
      }}
      className="select-none pointer-events-none"
    >
      {tiles.map((t) => (
        <img
          key={`${z}-${t.x}-${t.y}`}
          src={t.url}
          alt=""
          draggable={false}
          loading="lazy"
          className="w-full h-full object-fill block select-none"
        />
      ))}
    </div>
  );
}

function LiveGpsPointerOverlay({ gps, pins = [], onTogglePin, interactive = true }) {
  const pos = gps?.position || null;
  const trail = Array.isArray(gps?.trail) ? gps.trail : [];
  const heading = Number.isFinite(Number(pos?.headingDeg)) ? Number(pos.headingDeg) : 0;

  return (
    <div className="absolute inset-0 pointer-events-none">
      {/* Breadcrumb Trail */}
      {trail.length >= 2 && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          <polyline
            fill="none"
            stroke="#2FA8FF"
            strokeWidth="0.45"
            strokeDasharray="1.1 0.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.85"
            points={trail.map((pt) => `${pt.mapX},${pt.mapY}`).join(' ')}
          />
        </svg>
      )}

      {/* Custom Pins */}
      {pins.map((pin) => {
        const cat = PIN_CATEGORIES.find((c) => c.id === pin.category) || PIN_CATEGORIES[3];
        return (
          <button
            key={pin.id}
            type="button"
            disabled={!interactive}
            onClick={(ev) => {
              ev.stopPropagation();
              if (interactive) onTogglePin?.(pin);
            }}
            style={{
              left: `${pin.x}%`,
              top: `${pin.y}%`,
              borderColor: cat.color,
            }}
            title={`${pin.label} (${pin.done ? 'Selesai' : 'Aktif'})`}
            className={`absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 shadow-md transition ${
              interactive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
            } ${pin.done ? 'bg-black/70 opacity-45' : 'bg-[#071801]'}`}
          >
            <span style={{ backgroundColor: cat.color }} className="block w-1.5 h-1.5 rounded-full mx-auto" />
          </button>
        );
      })}

      {/* Live Directional Player GPS Pointer */}
      {pos && (
        <div
          style={{
            left: `${pos.mapX}%`,
            top: `${pos.mapY}%`,
            transition: 'left 180ms linear, top 180ms linear',
          }}
          className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
        >
          {/* Pulse Ring */}
          <span
            className={`absolute -inset-2.5 rounded-full animate-ping ${
              gps?.source === 'live-ram' || gps?.source === 'telemetry'
                ? 'bg-[#D8FF3D]/35'
                : 'bg-[#2FA8FF]/30'
            }`}
          />
          {/* Rotated Directional Arrow + Vision Cone */}
          <div
            style={{
              transform: `rotate(${heading}deg)`,
              transition: 'transform 160ms linear',
            }}
            className="relative w-6 h-6 flex items-center justify-center"
          >
            {/* Vision Cone */}
            {Number.isFinite(Number(pos.headingDeg)) && (
              <svg
                viewBox="0 0 24 24"
                className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-6 h-6 opacity-55"
                aria-hidden="true"
              >
                <path d="M12 12 L4 1 Q12 -1 20 1 Z" fill="rgba(216, 255, 61, 0.32)" />
              </svg>
            )}
            <svg viewBox="0 0 24 24" className="w-5 h-5 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]" aria-hidden="true">
              <polygon
                points="12,2 20,20 12,15.5 4,20"
                fill={gps?.source === 'live-ram' || gps?.source === 'telemetry' ? '#D8FF3D' : '#2FA8FF'}
                stroke="#071801"
                strokeWidth="2"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        </div>
      )}
    </div>
  );
}

export function InteractiveMapPanel({
  gameId = 'global',
  gameName = 'Umum',
  compact = false,
  minimap = false,
  isMobileRemote = false,
  pinnedMiniMap = false,
  onTogglePinMiniMap,
  onAskAiFindMap,
  onClose,
}) {
  const keyId = gameId || 'global';
  const [bundle, setBundle] = useState(null);
  const [gps, setGps] = useState(null);
  const [loading, setLoading] = useState(true);
  const [gpsError, setGpsError] = useState('');
  const [autoFollow, setAutoFollow] = useState(true);
  const [hdTiles, setHdTiles] = useState(false);

  const [showAddUrl, setShowAddUrl] = useState(false);
  const [newUrlLabel, setNewUrlLabel] = useState('');
  const [newUrlVal, setNewUrlVal] = useState('');
  const [urlError, setUrlError] = useState('');

  // Pan/zoom & pin placement
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [placingPinMode, setPlacingPinMode] = useState(false);
  const [pendingPinCoords, setPendingPinCoords] = useState(null);
  const [newPinLabel, setNewPinLabel] = useState('');
  const [newPinCategory, setNewPinCategory] = useState('quest');

  // 2-Point Calibration Wizard (for custom local maps)
  const [calStep, setCalStep] = useState(0); // 0=off, 1=pick P1, 2=pick P2
  const [calP1, setCalP1] = useState(null);

  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0, moved: false });
  const viewportRef = useRef(null);
  const webviewRef = useRef(null);

  const loadBundle = useCallback(async () => {
    setLoading(true);
    try {
      const [mapRes, gpsRes] = await Promise.all([
        window.api?.mapGetBundle?.(keyId),
        window.api?.gpsGetState?.(keyId),
      ]);
      if (mapRes?.ok) {
        setBundle(mapRes);
        if (!gpsRes && mapRes.gpsSnapshot) setGps(mapRes.gpsSnapshot);
      }
      if (gpsRes) setGps(gpsRes);
    } finally {
      setLoading(false);
    }
  }, [keyId]);

  useEffect(() => {
    loadBundle();
    const unsubMap = window.api?.onMapConfigUpdated?.((updated) => {
      if (updated && updated.gameId === keyId) {
        setBundle(updated);
      }
    });
    const unsubGps = window.api?.onGpsPositionUpdated?.((snapshot) => {
      if (snapshot && snapshot.gameId === keyId) {
        setGps(snapshot);
      }
    });
    return () => {
      unsubMap?.();
      unsubGps?.();
    };
  }, [keyId, loadBundle]);

  const config = bundle?.config || {};
  const tilePreset = bundle?.tilePreset || null;
  const presets = useMemo(() => bundle?.presets || [], [bundle?.presets]);
  const customUrls = useMemo(() => config.customUrls || [], [config.customUrls]);
  const allSources = useMemo(() => {
    const merged = [];
    const seen = new Set();
    for (const c of customUrls) {
      if (!seen.has(c.url)) {
        seen.add(c.url);
        merged.push({ ...c, isCustom: true });
      }
    }
    for (const p of presets) {
      if (!seen.has(p.url)) {
        seen.add(p.url);
        merged.push({ ...p, isCustom: false });
      }
    }
    return merged;
  }, [customUrls, presets]);

  const activeUrl = bundle?.activeUrl || '';
  const hasGpsTileMode = Boolean(tilePreset);
  const mode =
    config.mode === 'local'
      ? 'local'
      : config.mode === 'web'
        ? hasGpsTileMode && !config.selectedUrl
          ? 'gps'
          : 'web'
        : config.mode === 'gps' && hasGpsTileMode
          ? 'gps'
          : hasGpsTileMode
            ? 'gps'
            : 'web';
  const localPins = Array.isArray(config.localPins) ? config.localPins : [];

  const updateMapConfig = async (partial) => {
    const res = await window.api?.mapSaveConfig?.({ gameId: keyId, partial });
    if (res?.ok) setBundle(res);
    return res;
  };

  const handleToggleGps = async () => {
    setGpsError('');
    if (gps?.enabled) {
      const res = await window.api?.gpsStop?.(keyId);
      if (res?.snapshot) setGps(res.snapshot);
    } else {
      const res = await window.api?.gpsStart?.(keyId);
      if (res?.ok && res.snapshot) {
        setGps(res.snapshot);
      } else if (res?.error) {
        setGpsError(res.error);
      }
    }
  };

  const handleAddCustomUrl = async (e) => {
    e?.preventDefault?.();
    setUrlError('');
    const raw = String(newUrlVal || '').trim();
    try {
      const parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
      if (parsed.protocol !== 'https:') {
        setUrlError('Gunakan URL HTTPS yang aman.');
        return;
      }
      const nextCustom = [
        {
          id: `cmap-${Date.now()}`,
          label: newUrlLabel.trim() || parsed.hostname,
          url: parsed.href,
        },
        ...customUrls.filter((c) => c.url !== parsed.href),
      ].slice(0, 15);
      await updateMapConfig({ customUrls: nextCustom, selectedUrl: parsed.href, mode: 'web' });
      setNewUrlLabel('');
      setNewUrlVal('');
      setShowAddUrl(false);
    } catch {
      setUrlError('Format URL tidak valid.');
    }
  };

  const handleSaveNewPin = async () => {
    if (!pendingPinCoords || !newPinLabel.trim()) return;
    const nextPin = {
      id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: pendingPinCoords.x,
      y: pendingPinCoords.y,
      label: newPinLabel.trim().slice(0, 120),
      category: newPinCategory,
      done: false,
    };
    await updateMapConfig({ localPins: [nextPin, ...localPins].slice(0, 200) });
    setPendingPinCoords(null);
    setNewPinLabel('');
    setPlacingPinMode(false);
  };

  const handleSurfaceClick = async (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const xPct =
      Math.round(Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100)) * 100) / 100;
    const yPct =
      Math.round(Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100)) * 100) / 100;

    if (calStep === 1 && gps?.position) {
      setCalP1({
        worldX: gps.position.x,
        worldZ: gps.position.z,
        mapX: xPct,
        mapY: yPct,
      });
      setCalStep(2);
      return;
    }
    if (calStep === 2 && calP1 && gps?.position) {
      const p2 = {
        worldX: gps.position.x,
        worldZ: gps.position.z,
        mapX: xPct,
        mapY: yPct,
      };
      await updateMapConfig({ calibration: { p1: calP1, p2 } });
      setCalStep(0);
      setCalP1(null);
      return;
    }

    if (placingPinMode && !isMobileRemote) {
      setPendingPinCoords({ x: xPct, y: yPct });
    }
  };

  // Compute Auto-Follow offset when autoFollow && gps?.position is present
  const canvasTransform = useMemo(() => {
    if (minimap) {
      const mmZoom = 2.4;
      const mx = gps?.position?.mapX ?? 50;
      const my = gps?.position?.mapY ?? 50;
      const tx = (50 - mx) * mmZoom;
      const ty = (50 - my) * mmZoom;
      return {
        transform: `translate(${tx}%, ${ty}%) scale(${mmZoom})`,
        transformOrigin: 'center center',
        transition: 'transform 220ms linear',
      };
    }

    if (autoFollow && gps?.position && zoom > 1) {
      const txPct = (50 - gps.position.mapX) * zoom;
      const tyPct = (50 - gps.position.mapY) * zoom;
      return {
        transform: `translate(${txPct}%, ${tyPct}%) scale(${zoom})`,
        transformOrigin: 'center center',
        transition: 'transform 220ms linear',
      };
    }

    return {
      transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
      transformOrigin: 'center center',
    };
  }, [minimap, autoFollow, gps?.position, zoom, pan.x, pan.y]);

  const gpsPos = gps?.position || null;
  const gpsLiveActive = gps?.source === 'live-ram' || gps?.source === 'telemetry';

  // Compact Mini-Map HUD view (inside PinnedHudOverlay)
  if (minimap) {
    const canRenderCanvasGps = Boolean(tilePreset || (mode === 'local' && bundle?.localImageDataUrl));
    return (
      <div className="rounded-[10px] bg-[#041000]/94 border border-[#D8FF3D]/50 overflow-hidden flex flex-col">
        <div className="px-2.5 py-1.5 border-b border-white/10 bg-[#0D2405]/92 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                gpsLiveActive ? 'bg-[#D8FF3D] animate-pulse' : 'bg-[#2FA8FF]'
              }`}
            />
            <span className="unr-kicker text-[7px] text-[#D8FF3D] truncate">
              {bundle?.gameName || gameName}
            </span>
          </div>
          {gpsPos ? (
            <span className="unr-terminal text-[13px] leading-none text-[#DCEBD2] shrink-0">
              {Math.round(gpsPos.x)},{Math.round(gpsPos.z)} · {formatCompassHeading(gpsPos.headingDeg)}
            </span>
          ) : (
            bundle?.liveStateSummary && (
              <span className="text-[9px] text-[#DCEBD2]/75 truncate max-w-[115px]">{bundle.liveStateSummary}</span>
            )
          )}
        </div>

        <div className="relative w-full h-[225px] bg-[#041000] overflow-hidden flex items-center justify-center">
          {canRenderCanvasGps ? (
            <div style={canvasTransform} className="relative w-[220px] aspect-[6/5]">
              {tilePreset ? (
                <HyruleTileGrid tilePreset={tilePreset} />
              ) : (
                <img
                  src={bundle.localImageDataUrl}
                  alt="Mini Map"
                  className="w-full h-full object-fill"
                />
              )}
              <LiveGpsPointerOverlay gps={gps} pins={localPins} interactive={false} />
            </div>
          ) : activeUrl ? (
            <webview
              ref={webviewRef}
              src={activeUrl}
              partition="persist:gamemaps"
              allowpopups="false"
              className="w-full h-full bg-[#041000]"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center p-3 text-center text-[11px] text-[#DCEBD2]/70">
              Belum ada peta dipilih untuk game ini.
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full bg-[#061402] text-[#DCEBD2] overflow-hidden">
      {/* Toolbar */}
      <div className="px-3.5 py-2.5 border-b border-white/10 bg-[#0D2405]/85 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <MapIcon className="w-4 h-4 text-[#D8FF3D] shrink-0" />
            <span className="unr-kicker text-[8px] text-[#D8FF3D] truncate">
              PETA INTERAKTIF · {(bundle?.gameName || gameName).toUpperCase()}
            </span>
            {gpsPos && (
              <span
                className={`px-2 py-0.5 rounded border text-[10px] font-mono truncate ${
                  gpsLiveActive
                    ? 'bg-[#D8FF3D]/15 border-[#D8FF3D]/55 text-[#D8FF3D]'
                    : 'bg-[#2FA8FF]/15 border-[#2FA8FF]/45 text-[#8FD2FF]'
                }`}
              >
                {gpsLiveActive ? 'GPS LIVE' : 'SAVE'} · X:{Math.round(gpsPos.x)} Y:{Math.round(gpsPos.y)} Z:
                {Math.round(gpsPos.z)}
                {gpsPos.headingDeg !== null ? ` · ${formatCompassHeading(gpsPos.headingDeg)}` : ''}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="inline-flex rounded-lg bg-[#041000]/80 border border-white/12 p-0.5 text-[10.5px]">
              {hasGpsTileMode && (
                <button
                  type="button"
                  onClick={() => updateMapConfig({ mode: 'gps' })}
                  className={`px-2 py-0.5 rounded-md font-semibold transition ${
                    mode === 'gps' ? 'bg-[#D8FF3D] text-[#071801]' : 'text-[#DCEBD2]/75 hover:text-white'
                  }`}
                >
                  Live GPS
                </button>
              )}
              <button
                type="button"
                onClick={() => updateMapConfig({ mode: 'web' })}
                className={`px-2 py-0.5 rounded-md font-semibold transition ${
                  mode === 'web' ? 'bg-[#D8FF3D] text-[#071801]' : 'text-[#DCEBD2]/75 hover:text-white'
                }`}
              >
                Web Map
              </button>
              <button
                type="button"
                onClick={() => updateMapConfig({ mode: 'local' })}
                className={`px-2 py-0.5 rounded-md font-semibold transition ${
                  mode === 'local' ? 'bg-[#D8FF3D] text-[#071801]' : 'text-[#DCEBD2]/75 hover:text-white'
                }`}
              >
                Peta Lokal ({localPins.length})
              </button>
            </div>

            {onTogglePinMiniMap && !isMobileRemote && (
              <button
                type="button"
                onClick={onTogglePinMiniMap}
                className={`px-2 py-1 rounded-lg border text-[10.5px] font-semibold transition ${
                  pinnedMiniMap
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-white/8 border-white/12 text-[#DCEBD2] hover:border-[#D8FF3D]/45'
                }`}
              >
                {pinnedMiniMap ? 'Mini-Map Di-Pin ✓' : 'Pin Mini-Map'}
              </button>
            )}

            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup Peta"
                className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-[#DCEBD2] transition"
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* GPS Live Control Strip (in GPS or Local Mode) */}
        {(mode === 'gps' || mode === 'local') && (
          <div className="flex items-center justify-between gap-2 flex-wrap text-[10.5px]">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={handleToggleGps}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-bold transition ${
                  gps?.enabled
                    ? 'bg-emerald-500/20 border-emerald-400/55 text-emerald-200'
                    : 'bg-[#D8FF3D] border-[#D8FF3D] text-[#071801]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    gps?.enabled ? 'bg-emerald-300 animate-pulse' : 'bg-[#071801]'
                  }`}
                />
                <span>{gps?.enabled ? 'Hentikan Live GPS' : 'Aktifkan Live GPS'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !autoFollow;
                  setAutoFollow(next);
                  if (next && zoom <= 1) setZoom(2);
                }}
                className={`px-2 py-1 rounded-lg border font-semibold transition ${
                  autoFollow
                    ? 'bg-[#2FA8FF]/20 border-[#2FA8FF]/55 text-[#8FD2FF]'
                    : 'bg-white/8 border-white/12 text-[#DCEBD2]/75'
                }`}
              >
                Auto-Follow: {autoFollow ? 'ON' : 'OFF'}
              </button>

              {(gps?.trail?.length || 0) > 1 && (
                <button
                  type="button"
                  onClick={() => window.api?.gpsClearTrail?.(keyId)}
                  className="px-2 py-1 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-[#DCEBD2]/80"
                >
                  Hapus Jejak
                </button>
              )}

              {mode === 'gps' && tilePreset && (
                <button
                  type="button"
                  onClick={() => setHdTiles((v) => !v)}
                  className={`px-2 py-1 rounded-lg border font-semibold ${
                    hdTiles
                      ? 'bg-[#884CFA]/25 border-[#884CFA]/60 text-[#E8DCFF]'
                      : 'bg-white/8 border-white/12 text-[#DCEBD2]/75'
                  }`}
                >
                  {hdTiles ? 'Tile HD (12×10)' : 'Tile Hemat (6×5)'}
                </button>
              )}
            </div>

            <div className="text-[10px] text-[#DCEBD2]/70 truncate max-w-xs">
              {gpsError ? (
                <span className="text-rose-300">{gpsError}</span>
              ) : (
                gps?.statusText || 'Siap melacak koordinat'
              )}
            </div>
          </div>
        )}

        {/* Source selector + action row for Web Map */}
        {mode === 'web' && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {allSources.length > 0 && (
              <select
                aria-label="Pilih Sumber Peta"
                value={activeUrl}
                onChange={(e) => updateMapConfig({ selectedUrl: e.target.value, mode: 'web' })}
                className="flex-1 min-w-[160px] px-2.5 py-1 rounded-lg bg-[#041000]/90 border border-white/14 text-[11px] text-white"
              >
                {allSources.map((src) => (
                  <option key={src.url} value={src.url}>
                    {src.isCustom ? `★ ${src.label}` : src.label}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowAddUrl((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-[10.5px] font-semibold text-[#DCEBD2]"
            >
              <PlusIcon className="w-3 h-3" />
              <span>URL</span>
            </button>

            {onAskAiFindMap && !isMobileRemote && (
              <button
                type="button"
                onClick={() => onAskAiFindMap(bundle?.gameName || gameName)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#884CFA]/25 hover:bg-[#884CFA]/40 border border-[#884CFA]/60 text-[10.5px] font-semibold text-[#E8DCFF]"
              >
                <SparklesIcon className="w-3 h-3 text-[#D8FF3D]" />
                <span>Cari AI</span>
              </button>
            )}

            {activeUrl && !isMobileRemote && (
              <>
                <button
                  type="button"
                  onClick={() => webviewRef.current?.reload?.()}
                  title="Muat Ulang Peta"
                  className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-[#DCEBD2]"
                >
                  <RefreshIcon className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => window.api?.openExternalUrl?.(activeUrl)}
                  title="Buka di Browser Eksternal"
                  className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-[#DCEBD2]"
                >
                  <ExternalLinkIcon className="w-3 h-3" />
                </button>
              </>
            )}
          </div>
        )}

        {showAddUrl && (
          <form onSubmit={handleAddCustomUrl} className="p-2.5 rounded-lg bg-[#041000]/90 border border-[#D8FF3D]/35 space-y-1.5">
            <div className="flex gap-1.5 flex-wrap">
              <input
                type="text"
                value={newUrlLabel}
                onChange={(e) => setNewUrlLabel(e.target.value)}
                placeholder="Nama peta (opsional)"
                className="w-36 px-2 py-1 rounded bg-[#0D2405] border border-white/12 text-[11px] text-white"
              />
              <input
                type="text"
                value={newUrlVal}
                onChange={(e) => setNewUrlVal(e.target.value)}
                placeholder="https://mapgenie.io/... atau link peta lain"
                className="flex-1 min-w-[180px] px-2 py-1 rounded bg-[#0D2405] border border-white/12 text-[11px] text-white"
              />
              <button
                type="submit"
                className="px-2.5 py-1 rounded bg-[#D8FF3D] text-[#071801] text-[11px] font-bold"
              >
                Simpan
              </button>
            </div>
            {urlError && <div className="text-[10.5px] text-rose-300">{urlError}</div>}
          </form>
        )}
      </div>

      {/* Main Map Area */}
      {loading && !bundle ? (
        <div className="flex-1 flex items-center justify-center text-xs text-[#DCEBD2]/70">
          Memuat konfigurasi peta...
        </div>
      ) : mode === 'web' ? (
        isMobileRemote ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            <div className="p-4 rounded-xl bg-[#0D2405]/80 border border-[#D8FF3D]/40 space-y-3">
              <div className="unr-kicker text-[8px] text-[#D8FF3D]">SECOND-SCREEN MAP DI HP</div>
              <p className="text-xs text-[#DCEBD2]/85 leading-relaxed">
                Buka peta interaktif <strong className="text-white">{bundle?.gameName || gameName}</strong> langsung di tab browser HP agar layar PC tetap fullscreen 100% tanpa Alt-Tab.
              </p>
              {activeUrl ? (
                <button
                  type="button"
                  onClick={() => window.open(activeUrl, '_blank', 'noopener,noreferrer')}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] text-xs font-extrabold inline-flex items-center justify-center gap-2 transition"
                >
                  <ExternalLinkIcon className="w-4 h-4" />
                  <span>Buka Peta Fullscreen di Browser HP</span>
                </button>
              ) : (
                <div className="text-xs text-[#DCEBD2]/70">
                  Belum ada preset peta untuk game ini. Tambahkan URL peta HTTPS di form di atas!
                </div>
              )}
            </div>

            {allSources.length > 0 && (
              <div className="space-y-1.5">
                <div className="unr-kicker text-[7.5px] text-[#C7A6FF]">SUMBER PETA TERSEDIA</div>
                {allSources.map((src) => (
                  <div
                    key={src.url}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#0D2405]/65 border border-white/10"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{src.label}</div>
                      <div className="text-[10px] text-[#DCEBD2]/60 truncate">{src.url}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => window.open(src.url, '_blank', 'noopener,noreferrer')}
                      className="px-2.5 py-1 rounded-lg bg-[#884CFA]/25 border border-[#884CFA]/55 text-[11px] font-bold text-white shrink-0"
                    >
                      Buka
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : activeUrl ? (
          <div className="flex-1 min-h-0 relative bg-[#041000]">
            <webview
              ref={webviewRef}
              src={activeUrl}
              partition="persist:gamemaps"
              allowpopups="false"
              className="w-full h-full"
            />
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <MapIcon className="w-10 h-10 text-[#D8FF3D]/60" />
            <div className="text-sm font-bold text-white">
              Belum Ada Preset Peta untuk {bundle?.gameName || gameName}
            </div>
            <p className="text-xs text-[#DCEBD2]/70 max-w-md leading-relaxed">
              Kamu bisa meminta AI mencarikan peta interaktif komunitas di internet, menempel Custom URL sendiri, atau memuat file gambar peta lokal untuk mode offline + GPS/pin.
            </p>
            <div className="flex items-center gap-2 flex-wrap justify-center">
              {onAskAiFindMap && (
                <button
                  type="button"
                  onClick={() => onAskAiFindMap(bundle?.gameName || gameName)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#884CFA] hover:bg-[#7C3AED] text-xs font-bold text-white"
                >
                  <SparklesIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                  <span>Cari Peta dengan AI</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAddUrl(true)}
                className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801] text-xs font-bold"
              >
                + Tambah URL Peta
              </button>
              <button
                type="button"
                onClick={() => window.api?.mapPickLocalImage?.(keyId)}
                className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-semibold text-white"
              >
                Pilih Gambar Lokal
              </button>
            </div>
          </div>
        )
      ) : (
        /* Live GPS Tile Mode (Hyrule) OR Offline Local Image + 2-Point Calibration + Unlimited Custom Pins */
        <div className={`flex-1 min-h-0 flex ${compact ? 'flex-col' : 'flex-col md:flex-row'} overflow-hidden`}>
          <div className="flex-1 min-h-[240px] flex flex-col bg-[#041000] relative overflow-hidden">
            <div className="px-3 py-1.5 border-b border-white/10 bg-[#071801]/90 flex items-center justify-between gap-2 flex-wrap z-10">
              <div className="flex items-center gap-1.5 flex-wrap">
                {mode === 'local' && !isMobileRemote && (
                  <button
                    type="button"
                    onClick={() => window.api?.mapPickLocalImage?.(keyId)}
                    className="px-2 py-1 rounded bg-white/10 hover:bg-white/18 text-[10.5px] font-semibold text-white"
                  >
                    {bundle?.localImageDataUrl ? 'Ganti Gambar' : 'Pilih Gambar Peta (.png/.jpg)'}
                  </button>
                )}

                {((mode === 'gps' && tilePreset) || (mode === 'local' && bundle?.localImageDataUrl)) &&
                  !isMobileRemote && (
                    <button
                      type="button"
                      onClick={() => {
                        setPlacingPinMode((v) => !v);
                        setPendingPinCoords(null);
                        setCalStep(0);
                      }}
                      className={`px-2 py-1 rounded text-[10.5px] font-bold border transition ${
                        placingPinMode
                          ? 'bg-[#D8FF3D] border-[#D8FF3D] text-[#071801]'
                          : 'bg-[#884CFA]/25 border-[#884CFA]/55 text-[#E8DCFF]'
                      }`}
                    >
                      {placingPinMode ? 'Klik Peta untuk Taruh Pin...' : '+ Taruh Pin'}
                    </button>
                  )}

                {mode === 'local' && bundle?.localImageDataUrl && !isMobileRemote && (
                  <button
                    type="button"
                    disabled={!gpsPos}
                    title={
                      gpsPos
                        ? 'Kalibrasi koordinat dunia game ke gambar peta ini dengan 2 titik'
                        : 'Aktifkan GPS terlebih dahulu agar koordinat game tersedia'
                    }
                    onClick={() => {
                      setPlacingPinMode(false);
                      setPendingPinCoords(null);
                      setCalStep((s) => (s > 0 ? 0 : 1));
                      setCalP1(null);
                    }}
                    className={`px-2 py-1 rounded text-[10.5px] font-bold border transition disabled:opacity-45 ${
                      calStep > 0
                        ? 'bg-amber-400 border-amber-300 text-black'
                        : 'bg-white/10 border-white/15 text-[#DCEBD2]'
                    }`}
                  >
                    {calStep === 1
                      ? 'Langkah 1/2: Klik Posisi A di Peta'
                      : calStep === 2
                        ? 'Langkah 2/2: Pindah di Game lalu Klik B'
                        : config.calibration
                          ? 'Kalibrasi Ulang (2 Titik)'
                          : 'Kalibrasi 2 Titik'}
                  </button>
                )}
              </div>

              {((mode === 'gps' && tilePreset) || (mode === 'local' && bundle?.localImageDataUrl)) && (
                <div className="flex items-center gap-1 text-[10.5px]">
                  <button
                    type="button"
                    onClick={() => {
                      setAutoFollow(false);
                      setZoom((z) => Math.max(0.6, Number((z - 0.35).toFixed(2))));
                    }}
                    className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/18"
                  >
                    -
                  </button>
                  <span className="font-mono w-10 text-center">{Math.round(zoom * 100)}%</span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(5, Number((z + 0.35).toFixed(2))))}
                    className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/18"
                  >
                    +
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/18"
                  >
                    Reset
                  </button>
                </div>
              )}
            </div>

            {(mode === 'gps' && tilePreset) || (mode === 'local' && bundle?.localImageDataUrl) ? (
              <div
                ref={viewportRef}
                onWheel={(e) => {
                  const delta = e.deltaY < 0 ? 0.2 : -0.2;
                  setZoom((z) => Math.max(0.6, Math.min(5, Number((z + delta).toFixed(2)))));
                }}
                onMouseDown={(e) => {
                  if (placingPinMode || calStep > 0) return;
                  setAutoFollow(false);
                  setDragging(true);
                  dragStartRef.current = {
                    x: e.clientX,
                    y: e.clientY,
                    panX: pan.x,
                    panY: pan.y,
                    moved: false,
                  };
                }}
                onMouseMove={(e) => {
                  if (!dragging) return;
                  const dx = e.clientX - dragStartRef.current.x;
                  const dy = e.clientY - dragStartRef.current.y;
                  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragStartRef.current.moved = true;
                  setPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy });
                }}
                onMouseUp={() => setDragging(false)}
                onMouseLeave={() => setDragging(false)}
                className={`flex-1 relative overflow-hidden flex items-center justify-center select-none ${
                  placingPinMode || calStep > 0
                    ? 'cursor-crosshair'
                    : dragging
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                }`}
              >
                <div
                  style={canvasTransform}
                  onClick={handleSurfaceClick}
                  className={`relative inline-block ${
                    mode === 'gps' && tilePreset
                      ? 'w-[min(88%,560px)] aspect-[6/5]'
                      : 'max-w-full max-h-full'
                  }`}
                >
                  {mode === 'gps' && tilePreset ? (
                    <HyruleTileGrid tilePreset={tilePreset} hdTiles={hdTiles} />
                  ) : (
                    <img
                      src={bundle.localImageDataUrl}
                      alt="Peta Game Lokal"
                      draggable={false}
                      className="max-w-full max-h-[65vh] object-contain pointer-events-none block"
                    />
                  )}

                  <LiveGpsPointerOverlay
                    gps={gps}
                    pins={localPins}
                    interactive={!isMobileRemote}
                    onTogglePin={(pin) => {
                      const nextPins = localPins.map((p) =>
                        p.id === pin.id ? { ...p, done: !p.done } : p
                      );
                      updateMapConfig({ localPins: nextPins });
                    }}
                  />
                </div>

                {pendingPinCoords && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute bottom-3 left-3 right-3 max-w-sm mx-auto p-3 rounded-xl bg-[#071801]/95 border border-[#D8FF3D] shadow-xl space-y-2 z-30"
                  >
                    <div className="unr-kicker text-[7.5px] text-[#D8FF3D]">
                      PIN BARU ({pendingPinCoords.x}%, {pendingPinCoords.y}%)
                    </div>
                    <input
                      type="text"
                      autoFocus
                      value={newPinLabel}
                      onChange={(e) => setNewPinLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveNewPin();
                      }}
                      placeholder="Mis. Lokasi Shrine / Boss / Peti"
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D2405] border border-white/15 text-xs text-white"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <select
                        value={newPinCategory}
                        onChange={(e) => setNewPinCategory(e.target.value)}
                        className="px-2 py-1 rounded bg-[#0D2405] border border-white/15 text-[11px] text-white"
                      >
                        {PIN_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPendingPinCoords(null)}
                          className="px-2.5 py-1 rounded bg-white/10 text-[11px]"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveNewPin}
                          className="px-2.5 py-1 rounded bg-[#D8FF3D] text-[#071801] text-[11px] font-bold"
                        >
                          Simpan Pin
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-5 text-center space-y-2.5">
                <p className="text-xs text-[#DCEBD2]/75 max-w-xs">
                  Pilih file gambar peta (.png/.jpg/.webp) untuk membuka mode peta offline dengan zoom, geser, kalibrasi GPS 2-titik, &amp; pin tanpa batas.
                </p>
                {!isMobileRemote && (
                  <button
                    type="button"
                    onClick={() => window.api?.mapPickLocalImage?.(keyId)}
                    className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801] text-xs font-bold"
                  >
                    Pilih Gambar Peta Lokal
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Local Pins Sidebar */}
          <div className={`${compact ? 'max-h-36 border-t' : 'w-full md:w-64 border-t md:border-t-0 md:border-l'} border-white/10 bg-[#0D2405]/65 p-3 overflow-y-auto space-y-2 shrink-0`}>
            <div className="unr-kicker text-[7.5px] text-[#C7A6FF]">
              PENANDA LOKAL ({localPins.length})
            </div>
            {localPins.length === 0 ? (
              <div className="text-[11px] text-[#DCEBD2]/60">
                Belum ada pin tersimpan.
              </div>
            ) : (
              <div className="space-y-1.5">
                {localPins.map((pin) => {
                  const cat = PIN_CATEGORIES.find((c) => c.id === pin.category) || PIN_CATEGORIES[3];
                  return (
                    <div
                      key={pin.id}
                      className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-[#041000]/75 border border-white/8 text-[11px]"
                    >
                      <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(pin.done)}
                          onChange={() => {
                            const nextPins = localPins.map((p) =>
                              p.id === pin.id ? { ...p, done: !p.done } : p
                            );
                            updateMapConfig({ localPins: nextPins });
                          }}
                          className="accent-[#D8FF3D]"
                        />
                        <span
                          style={{ backgroundColor: cat.color }}
                          className="w-2 h-2 rounded-full shrink-0"
                        />
                        <span className={`truncate ${pin.done ? 'line-through text-[#DCEBD2]/45' : 'text-white'}`}>
                          {pin.label}
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => updateMapConfig({ localPins: localPins.filter((p) => p.id !== pin.id) })}
                        className="p-0.5 text-[#DCEBD2]/45 hover:text-rose-300 shrink-0"
                      >
                        <TrashIcon className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
