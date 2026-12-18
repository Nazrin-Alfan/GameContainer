import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CloseIcon,
  ExpandIcon,
  ExternalLinkIcon,
  MapIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  TrashIcon,
} from './Icons.jsx';
import {
  isLiveWebMapSupported,
  applyWebMapGpsToWindow,
  buildWebMapGpsScript,
  buildWebMapGpsUpdateScript,
} from '../utils/webMapGpsBridge.js';

const PIN_CATEGORIES = [
  { id: 'quest', label: 'Quest', color: '#D8FF3D' },
  { id: 'boss', label: 'Boss', color: '#FF3B3B' },
  { id: 'loot', label: 'Loot', color: '#2FA8FF' },
  { id: 'note', label: 'Catatan', color: '#C7A6FF' },
];

function projectMarkerPercent(m, bounds, calibration) {
  if (!m) return null;
  if (Number.isFinite(Number(m.mapX)) && Number.isFinite(Number(m.mapY))) {
    return {
      mapX: Math.max(0, Math.min(100, Number(m.mapX))),
      mapY: Math.max(0, Math.min(100, Number(m.mapY))),
    };
  }
  const wx = Number(m.x);
  const wz = Number(m.z);
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return null;
  if (calibration?.p1 && calibration?.p2) {
    const dxW = calibration.p2.worldX - calibration.p1.worldX;
    const dzW = calibration.p2.worldZ - calibration.p1.worldZ;
    if (Math.abs(dxW) >= 1 && Math.abs(dzW) >= 1) {
      const rx = (wx - calibration.p1.worldX) / dxW;
      const rz = (wz - calibration.p1.worldZ) / dzW;
      return {
        mapX: Math.max(0, Math.min(100, calibration.p1.mapX + rx * (calibration.p2.mapX - calibration.p1.mapX))),
        mapY: Math.max(0, Math.min(100, calibration.p1.mapY + rz * (calibration.p2.mapY - calibration.p1.mapY))),
      };
    }
  }
  if (bounds && bounds.maxX !== bounds.minX && bounds.maxZ !== bounds.minZ) {
    return {
      mapX: Math.max(0, Math.min(100, ((wx - bounds.minX) / (bounds.maxX - bounds.minX)) * 100)),
      mapY: Math.max(0, Math.min(100, ((wz - bounds.minZ) / (bounds.maxZ - bounds.minZ)) * 100)),
    };
  }
  return null;
}

function NativeMarkersCanvas({
  markers = [],
  categoryColors = {},
  activeWaypoint = null,
  selectedMarkerId = '',
  gpsPos = null,
  zoom = 1,
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const draw = () => {
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (!w || !h) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(w * dpr);
      const targetH = Math.round(h * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const safeZoom = Math.max(0.8, Number(zoom) || 1);
      const invScale = 1 / Math.pow(Math.max(1, safeZoom), 0.72);

      if (activeWaypoint && gpsPos) {
        const sx = (gpsPos.mapX / 100) * w;
        const sy = (gpsPos.mapY / 100) * h;
        const tx = (activeWaypoint.mapX / 100) * w;
        const ty = (activeWaypoint.mapY / 100) * h;
        ctx.save();
        ctx.strokeStyle = '#D8FF3D';
        ctx.lineWidth = Math.max(1.2, 2.2 * invScale);
        ctx.setLineDash([4 * invScale, 3 * invScale]);
        ctx.globalAlpha = 0.85;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        ctx.restore();
      }

      for (let i = 0; i < markers.length; i += 1) {
        const m = markers[i];
        const cx = (m.mapX / 100) * w;
        const cy = (m.mapY / 100) * h;
        const col = categoryColors[m.cat] || '#D8FF3D';
        const isSelected = m.id === selectedMarkerId || m.id === activeWaypoint?.id;
        const baseR = m.cat === 'korok' ? 2.4 : m.cat === 'tower' ? 4.2 : 3.4;
        const r = Math.max(1.4, baseR * invScale);

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = Math.max(0.6, 1.1 * invScale);
        ctx.strokeStyle = '#071801';
        ctx.stroke();

        if (isSelected) {
          ctx.beginPath();
          ctx.arc(cx, cy, r + 3.2 * invScale, 0, Math.PI * 2);
          ctx.lineWidth = Math.max(1, 1.6 * invScale);
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();
        }
      }

      if (activeWaypoint) {
        const ax = (activeWaypoint.mapX / 100) * w;
        const ay = (activeWaypoint.mapY / 100) * h;
        ctx.beginPath();
        ctx.arc(ax, ay, Math.max(4, 7 * invScale), 0, Math.PI * 2);
        ctx.lineWidth = Math.max(1.2, 1.8 * invScale);
        ctx.strokeStyle = '#D8FF3D';
        ctx.stroke();
      }
    };

    draw();
    let ro = null;
    if (typeof window.ResizeObserver === 'function') {
      ro = new window.ResizeObserver(draw);
      ro.observe(canvas);
    }
    return () => ro?.disconnect?.();
  }, [markers, categoryColors, activeWaypoint, selectedMarkerId, gpsPos, zoom]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full pointer-events-none z-10"
    />
  );
}

function formatCompassHeading(deg) {
  if (!Number.isFinite(Number(deg))) return '--';
  const d = ((Number(deg) % 360) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(d / 45) % 8;
  return `${Math.round(d)}° ${dirs[idx]}`;
}

function NativeTileGrid({ tilePreset, tileSpec, hdTiles = false }) {
  const spec = tileSpec || null;
  const z = spec
    ? hdTiles
      ? spec.hdZoom ?? Math.min(8, (spec.zoom || 3) + 1)
      : spec.zoom ?? 3
    : hdTiles
      ? 4
      : tilePreset?.zoom || 3;
  const cols = spec
    ? hdTiles
      ? spec.hdCols ?? Math.min(32, (spec.cols || 6) * 2)
      : spec.cols || 6
    : hdTiles
      ? 12
      : tilePreset?.cols || 6;
  const rows = spec
    ? hdTiles
      ? spec.hdRows ?? Math.min(32, (spec.rows || 5) * 2)
      : spec.rows || 5
    : hdTiles
      ? 10
      : tilePreset?.rows || 5;
  const template =
    spec?.template ||
    `${(tilePreset?.tileBaseUrl || 'https://objmap.zeldamods.org/game_files/maptex').replace(/\/+$/, '')}/{z}/{x}/{y}.png`;

  const tiles = useMemo(() => {
    const arr = [];
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const url = template
          .replace(/\{z\}/gi, String(z))
          .replace(/\{x\}/gi, String(x))
          .replace(/\{y\}/gi, String(y));
        arr.push({ x, y, url });
      }
    }
    return arr;
  }, [template, z, cols, rows]);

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

function LiveGpsPointerOverlay({ gps, pins = [], zoom = 1, onTogglePin, interactive = true }) {
  const pos = gps?.position || null;
  const trail = Array.isArray(gps?.trail) ? gps.trail : [];
  const heading = Number.isFinite(Number(pos?.headingDeg)) ? Number(pos.headingDeg) : 0;
  const safeZoom = Math.max(0.8, Number(zoom) || 1);
  const pointerScale = 1 / Math.pow(Math.max(1, safeZoom), 1.12);
  const pinScale = 1 / Math.pow(Math.max(1, safeZoom), 0.9);

  return (
    <div className="absolute inset-0 pointer-events-none">
      {/* Breadcrumb Trail */}
      {trail.length >= 2 && (
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 w-full h-full">
          <polyline
            fill="none"
            stroke="#2FA8FF"
            strokeWidth={Math.max(0.18, 0.45 / Math.sqrt(Math.max(1, safeZoom)))}
            strokeDasharray="1.1 0.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.82"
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
              transform: `translate(-50%, -50%) scale(${pinScale.toFixed(3)})`,
            }}
            title={`${pin.label} (${pin.done ? 'Selesai' : 'Aktif'})`}
            className={`absolute w-3 h-3 rounded-full border-2 shadow-md transition ${
              interactive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
            } ${pin.done ? 'bg-black/70 opacity-45' : 'bg-[#071801]'}`}
          >
            <span style={{ backgroundColor: cat.color }} className="block w-1.5 h-1.5 rounded-full mx-auto" />
          </button>
        );
      })}

      {/* Live Directional Player GPS Pointer (enlarged & shrinks gently as map zooms in) */}
      {pos && (
        <div
          style={{
            left: `${pos.mapX}%`,
            top: `${pos.mapY}%`,
            transform: `translate(-50%, -50%) scale(${pointerScale.toFixed(3)})`,
            transition: 'left 180ms linear, top 180ms linear, transform 180ms linear',
          }}
          className="absolute z-20"
        >
          <span
            className={`absolute -inset-1.5 rounded-full border-2 opacity-75 ${
              gps?.source === 'live-ram' || gps?.source === 'telemetry'
                ? 'border-[#D8FF3D] shadow-[0_0_8px_rgba(216,255,61,0.75)]'
                : 'border-[#2FA8FF] shadow-[0_0_8px_rgba(47,168,255,0.75)]'
            }`}
          />
          <div
            style={{
              transform: `rotate(${heading}deg)`,
              transition: 'transform 160ms linear',
            }}
            className="relative w-5 h-5 flex items-center justify-center"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" aria-hidden="true">
              <polygon
                points="12,2 20,21 12,16.5 4,21"
                fill={gps?.source === 'live-ram' || gps?.source === 'telemetry' ? '#D8FF3D' : '#2FA8FF'}
                stroke="#071801"
                strokeWidth="2.4"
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
  docked = false,
  minimap = false,
  isMobileRemote = false,
  pinnedMiniMap = false,
  onTogglePinMiniMap,
  onToggleExpand,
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
  const [zoom, setZoom] = useState(minimap ? 2.4 : 1);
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
  const mobileIframeRef = useRef(null);
  const bridgeInstalledRef = useRef(false);
  const lastWebGpsSigRef = useRef('');
  const [webviewReady, setWebviewReady] = useState(false);
  const [mobileIframeReady, setMobileIframeReady] = useState(false);
  const [mobileReloadKey, setMobileReloadKey] = useState(0);
  const [mobileCenterHash, setMobileCenterHash] = useState('');

  // Native Map Pack + Save Auto-Hide state
  const [nativePack, setNativePack] = useState(null);
  const [activeLayerId, setActiveLayerId] = useState('');
  const [saveCollectedIds, setSaveCollectedIds] = useState([]);
  const [saveStats, setSaveStats] = useState({});
  const [saveLabel, setSaveLabel] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedMarker, setSelectedMarker] = useState(null);

  const loadBundle = useCallback(async () => {
    setLoading(true);
    try {
      const [mapRes, gpsRes, packRes] = await Promise.all([
        window.api?.mapGetBundle?.(keyId),
        window.api?.gpsGetState?.(keyId),
        window.api?.mapGetNativePack?.(keyId),
      ]);
      if (mapRes?.ok) {
        setBundle(mapRes);
        if (!gpsRes && mapRes.gpsSnapshot) setGps(mapRes.gpsSnapshot);
      }
      if (gpsRes) setGps(gpsRes);
      if (packRes?.ok && packRes.hasPack && packRes.pack) {
        setNativePack(packRes.pack);
        setSaveCollectedIds(Array.isArray(packRes.collectedIds) ? packRes.collectedIds : []);
        setSaveStats(packRes.stats && typeof packRes.stats === 'object' ? packRes.stats : {});
        setSaveLabel(packRes.saveLabel || '');
      } else {
        setNativePack(null);
        setSaveCollectedIds([]);
        setSaveStats({});
        setSaveLabel('');
      }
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
    const unsubCollectibles = window.api?.onMapCollectiblesUpdated?.((payload) => {
      if (payload && payload.gameId === keyId) {
        setSaveCollectedIds(Array.isArray(payload.collectedIds) ? payload.collectedIds : []);
        setSaveStats(payload.stats && typeof payload.stats === 'object' ? payload.stats : {});
        setSaveLabel(payload.saveLabel || '');
      }
    });
    return () => {
      unsubMap?.();
      unsubGps?.();
      unsubCollectibles?.();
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
  const packLayers = useMemo(
    () => (Array.isArray(nativePack?.layers) ? nativePack.layers : []),
    [nativePack]
  );

  useEffect(() => {
    if (packLayers.length === 0) {
      setActiveLayerId('');
      return;
    }
    const cfgLayer = config.activeLayerId;
    if (cfgLayer && packLayers.some((l) => l.id === cfgLayer)) {
      setActiveLayerId(cfgLayer);
    } else if (!activeLayerId || !packLayers.some((l) => l.id === activeLayerId)) {
      setActiveLayerId(packLayers[0].id);
    }
  }, [packLayers, config.activeLayerId, activeLayerId]);

  useEffect(() => {
    if (!autoFollow || !gps?.position?.layerId || packLayers.length === 0) return;
    if (packLayers.some((l) => l.id === gps.position.layerId) && activeLayerId !== gps.position.layerId) {
      setActiveLayerId(gps.position.layerId);
    }
  }, [autoFollow, gps?.position?.layerId, packLayers, activeLayerId]);

  const activeLayer = useMemo(
    () => packLayers.find((l) => l.id === activeLayerId) || packLayers[0] || null,
    [packLayers, activeLayerId]
  );
  const activeTileSpec = activeLayer?.tileSpec || nativePack?.tileSpec || null;
  const activeLayerImageUrl = activeLayer?.imageUrl || '';

  const isNativeCapable = Boolean(
    bundle?.hasNativePack || nativePack || tilePreset || bundle?.localImageDataUrl || activeTileSpec || activeLayerImageUrl
  );
  const mode =
    config.mode === 'web'
      ? 'web'
      : config.mode === 'local' || config.mode === 'native'
        ? 'native'
        : isNativeCapable
          ? 'native'
          : activeUrl
            ? 'web'
            : 'native';
  const isNativeMode = mode === 'native';
  const useTileGrid = Boolean(
    isNativeMode && !bundle?.localImageDataUrl && !activeLayerImageUrl && (activeTileSpec || tilePreset)
  );
  const localPins = Array.isArray(config.localPins) ? config.localPins : [];
  const hideCompleted = config.hideCompleted !== false;
  const hiddenCategories = useMemo(
    () => (Array.isArray(config.hiddenCategories) ? config.hiddenCategories : []),
    [config.hiddenCategories]
  );
  const completedMarkerSet = useMemo(() => {
    const s = new Set(saveCollectedIds);
    for (const id of config.completedMarkerIds || []) s.add(id);
    return s;
  }, [saveCollectedIds, config.completedMarkerIds]);
  const saveCollectedSet = useMemo(() => new Set(saveCollectedIds), [saveCollectedIds]);
  const activeWaypoint = config.activeWaypoint || null;

  const nativeBounds = activeLayer?.bounds || nativePack?.bounds || tilePreset?.bounds || null;
  const surfaceAspectRatio = useMemo(() => {
    if (activeTileSpec?.cols && activeTileSpec?.rows) {
      return `${activeTileSpec.cols} / ${activeTileSpec.rows}`;
    }
    if (tilePreset?.cols && tilePreset?.rows) {
      return `${tilePreset.cols} / ${tilePreset.rows}`;
    }
    if (nativeBounds) {
      const spanX = Math.abs(nativeBounds.maxX - nativeBounds.minX);
      const spanZ = Math.abs(nativeBounds.maxZ - nativeBounds.minZ);
      if (spanX > 0 && spanZ > 0) {
        const ratio = Math.max(0.55, Math.min(2, spanX / spanZ));
        return ratio.toFixed(3);
      }
    }
    return '6 / 5';
  }, [activeTileSpec, tilePreset, nativeBounds]);
  const nativeCategoryColors = useMemo(() => {
    const map = {};
    for (const c of nativePack?.categories || []) {
      map[c.id] = c.color || '#D8FF3D';
    }
    return map;
  }, [nativePack]);

  const projectedMarkers = useMemo(() => {
    if (!nativePack?.markers?.length) return [];
    const list = [];
    for (let i = 0; i < nativePack.markers.length; i += 1) {
      const m = nativePack.markers[i];
      const pt = projectMarkerPercent(m, nativeBounds, config.calibration);
      if (!pt) continue;
      list.push({ ...m, mapX: pt.mapX, mapY: pt.mapY });
    }
    return list;
  }, [nativePack, nativeBounds, config.calibration]);

  const visibleNativeMarkers = useMemo(() => {
    if (!projectedMarkers.length) return [];
    const q = searchQuery.trim().toLowerCase();
    const hiddenSet = new Set(hiddenCategories);
    const activeLayerKey = packLayers.length > 0 && activeLayer?.id ? activeLayer.id : '';
    return projectedMarkers.filter((m) => {
      const isWp = activeWaypoint?.id === m.id;
      if (!isWp) {
        if (activeLayerKey && m.layer && m.layer !== activeLayerKey) return false;
        if (hiddenSet.has(m.cat)) return false;
        if (hideCompleted && completedMarkerSet.has(m.id)) return false;
        if (minimap && m.cat === 'korok' && zoom < 2) return false;
      }
      if (q && !m.label.toLowerCase().includes(q) && !String(m.sub || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [projectedMarkers, packLayers.length, activeLayer?.id, hiddenCategories, hideCompleted, completedMarkerSet, activeWaypoint?.id, minimap, zoom, searchQuery]);

  useEffect(() => {
    setMobileCenterHash('');
    setSelectedMarker(null);
    setSearchQuery('');
  }, [activeUrl, keyId]);

  useEffect(() => {
    setMobileIframeReady(false);
  }, [activeUrl, mobileReloadKey, mode]);

  const mobileIframeUrl = useMemo(() => {
    if (!activeUrl) return '';
    if (isLiveWebMapSupported(activeUrl)) {
      const hashIdx = activeUrl.indexOf('#');
      const initialHash = hashIdx >= 0 ? activeUrl.slice(hashIdx) : '';
      return `/api/mobile/map-proxy/zeldamods/${mobileCenterHash || initialHash}`;
    }
    return activeUrl;
  }, [activeUrl, mobileCenterHash]);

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
    if (dragStartRef.current.moved) return;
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
      return;
    }

    if (isNativeMode && visibleNativeMarkers.length > 0) {
      let best = null;
      let bestDist = 18;
      for (let i = 0; i < visibleNativeMarkers.length; i += 1) {
        const m = visibleNativeMarkers[i];
        const dx = ((m.mapX - xPct) / 100) * rect.width;
        const dy = ((m.mapY - yPct) / 100) * rect.height;
        const dist = Math.hypot(dx, dy);
        if (dist < bestDist) {
          bestDist = dist;
          best = m;
        }
      }
      setSelectedMarker(best);
    }
  };

  // Compute Auto-Follow offset when autoFollow && gps?.position is present
  const canvasTransform = useMemo(() => {
    if (autoFollow && gps?.position && (minimap || zoom > 1)) {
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
  const webMapGpsSupported = mode === 'web' && isLiveWebMapSupported(activeUrl);

  useEffect(() => {
    setWebviewReady(false);
    bridgeInstalledRef.current = false;
    lastWebGpsSigRef.current = '';
    const wv = webviewRef.current;
    if (!wv || !activeUrl || mode !== 'web' || isMobileRemote) return undefined;
    const onReady = () => {
      bridgeInstalledRef.current = false;
      lastWebGpsSigRef.current = '';
      setWebviewReady(true);
    };
    wv.addEventListener?.('dom-ready', onReady);
    wv.addEventListener?.('did-finish-load', onReady);
    try {
      if (typeof wv.isLoading === 'function' && !wv.isLoading()) setWebviewReady(true);
    } catch {}
    return () => {
      wv.removeEventListener?.('dom-ready', onReady);
      wv.removeEventListener?.('did-finish-load', onReady);
    };
  }, [activeUrl, mode, isMobileRemote, minimap, loading]);

  useEffect(() => {
    if (!webMapGpsSupported || !webviewReady || !gpsPos) return;
    const wv = webviewRef.current;
    if (!wv || typeof wv.executeJavaScript !== 'function') return;
    const trail = gps?.trail || [];
    const sig = `${Math.round(gpsPos.x)}:${Math.round(gpsPos.z)}:${Math.round(
      gpsPos.headingDeg ?? 0
    )}:${gps?.source || ''}:${autoFollow ? 1 : 0}:${trail.length}`;
    if (bridgeInstalledRef.current && lastWebGpsSigRef.current === sig) return;
    lastWebGpsSigRef.current = sig;

    const payload = {
      x: gpsPos.x,
      z: gpsPos.z,
      headingDeg: gpsPos.headingDeg,
      source: gps?.source,
      trail,
      autoFollow,
    };

    if (bridgeInstalledRef.current) {
      wv.executeJavaScript(buildWebMapGpsUpdateScript(payload), true)
        .then((applied) => {
          if (applied === false) {
            bridgeInstalledRef.current = true;
            return wv.executeJavaScript(buildWebMapGpsScript(payload), true);
          }
          return undefined;
        })
        .catch(() => {});
      return;
    }

    bridgeInstalledRef.current = true;
    wv.executeJavaScript(buildWebMapGpsScript(payload), true).catch(() => {});
  }, [webMapGpsSupported, webviewReady, gpsPos, gps?.source, gps?.trail, autoFollow]);

  useEffect(() => {
    if (!isMobileRemote || !webMapGpsSupported || !mobileIframeReady || !gpsPos) return;
    try {
      const iframeWin = mobileIframeRef.current?.contentWindow;
      if (!iframeWin) return;
      applyWebMapGpsToWindow(iframeWin, {
        x: gpsPos.x,
        z: gpsPos.z,
        headingDeg: gpsPos.headingDeg,
        source: gps?.source,
        trail: gps?.trail || [],
        autoFollow,
      });
    } catch {}
  }, [isMobileRemote, webMapGpsSupported, mobileIframeReady, gpsPos, gps?.source, gps?.trail, autoFollow]);

  // Compact Mini-Map HUD view (inside PinnedHudOverlay)
  if (minimap) {
    const canRenderCanvasGps =
      isNativeMode && Boolean(bundle?.localImageDataUrl || tilePreset || nativePack || activeTileSpec || activeLayerImageUrl);
    const webTargetUrl = activeUrl || presets[0]?.url || '';
    const hasLocalOption = Boolean(bundle?.localImageDataUrl || tilePreset || nativePack || activeTileSpec || activeLayerImageUrl);
    return (
      <div className="rounded-[10px] bg-[#041000]/94 border border-[#D8FF3D]/50 overflow-hidden flex flex-col">
        <div className="px-2.5 py-1.5 border-b border-white/10 bg-[#0D2405]/92 flex items-center justify-between gap-1.5">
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
          <div className="flex items-center gap-1 shrink-0">
            {gpsPos && (
              <span className="unr-terminal text-[12px] leading-none text-[#DCEBD2] mr-0.5">
                {Math.round(gpsPos.x)},{Math.round(gpsPos.z)} · {formatCompassHeading(gpsPos.headingDeg)}
              </span>
            )}
            {hasLocalOption && webTargetUrl && (
              <button
                type="button"
                onClick={() =>
                  mode === 'web'
                    ? updateMapConfig({ mode: 'native' })
                    : updateMapConfig({ mode: 'web', selectedUrl: webTargetUrl })
                }
                title={mode === 'web' ? 'Ganti ke Peta Native' : 'Ganti ke Peta Web'}
                className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[9.5px] font-bold text-[#DCEBD2]"
              >
                {mode === 'web' ? 'Native' : 'Web'}
              </button>
            )}
            <button
              type="button"
              onClick={() => window.api?.gameBarToggle?.({ open: true, initialTab: 'map' })}
              title="Buka Peta Penuh"
              className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[#D8FF3D]"
            >
              ↗
            </button>
          </div>
        </div>

        <div
          onWheel={(e) => {
            if (!canRenderCanvasGps) return;
            const delta = e.deltaY < 0 ? 0.25 : -0.25;
            setZoom((z) => Math.max(0.8, Math.min(5, Number((z + delta).toFixed(2)))));
          }}
          onMouseDown={(e) => {
            if (!canRenderCanvasGps) return;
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
          className={`relative w-full h-[225px] bg-[#041000] overflow-hidden flex items-center justify-center ${
            canRenderCanvasGps ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : ''
          }`}
        >
          {canRenderCanvasGps ? (
            <>
              <div style={{ ...canvasTransform, aspectRatio: surfaceAspectRatio }} className="relative w-[220px]">
                {useTileGrid ? (
                  <NativeTileGrid tilePreset={tilePreset} tileSpec={activeTileSpec} />
                ) : activeLayerImageUrl ? (
                  <img
                    src={activeLayerImageUrl}
                    alt={activeLayer?.label || 'Mini Map'}
                    draggable={false}
                    className="w-full h-full object-fill pointer-events-none"
                  />
                ) : bundle?.localImageDataUrl ? (
                  <img
                    src={bundle.localImageDataUrl}
                    alt="Mini Map"
                    draggable={false}
                    className="w-full h-full object-fill pointer-events-none"
                  />
                ) : (
                  <div className="w-full h-full bg-[#061402] border border-white/10" />
                )}
                <NativeMarkersCanvas
                  markers={visibleNativeMarkers}
                  categoryColors={nativeCategoryColors}
                  activeWaypoint={activeWaypoint}
                  selectedMarkerId={selectedMarker?.id || ''}
                  gpsPos={gps?.position || null}
                  zoom={zoom}
                />
                <LiveGpsPointerOverlay
                  gps={gps}
                  pins={localPins}
                  zoom={zoom}
                  interactive={!isMobileRemote}
                  onTogglePin={(pin) => {
                    const nextPins = localPins.map((p) =>
                      p.id === pin.id ? { ...p, done: !p.done } : p
                    );
                    updateMapConfig({ localPins: nextPins });
                  }}
                />
              </div>
              <div
                onMouseDown={(e) => e.stopPropagation()}
                className="absolute bottom-1.5 right-1.5 flex items-center gap-1 px-1 py-0.5 rounded-md bg-[#041000]/85 border border-white/15 text-[10px] z-30"
              >
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.35).toFixed(2))))}
                  className="px-1.5 py-0.5 rounded hover:bg-white/15 font-bold"
                >
                  -
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(5, Number((z + 0.35).toFixed(2))))}
                  className="px-1.5 py-0.5 rounded hover:bg-white/15 font-bold"
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoFollow((v) => !v);
                    setPan({ x: 0, y: 0 });
                  }}
                  className={`px-1.5 py-0.5 rounded font-semibold ${
                    autoFollow ? 'bg-[#D8FF3D] text-[#071801]' : 'bg-white/10 text-[#DCEBD2]'
                  }`}
                >
                  Follow
                </button>
              </div>
            </>
          ) : activeUrl ? (
            <>
              <webview
                ref={webviewRef}
                src={activeUrl}
                partition="persist:gamemaps"
                allowpopups="false"
                className="w-full h-full bg-[#041000]"
              />
              {webMapGpsSupported && (
                <button
                  type="button"
                  onClick={() => setAutoFollow((v) => !v)}
                  className={`absolute bottom-1.5 right-1.5 px-2 py-0.5 rounded-md border text-[10px] font-semibold z-30 ${
                    autoFollow
                      ? 'bg-[#D8FF3D] border-[#D8FF3D] text-[#071801]'
                      : 'bg-[#041000]/85 border-white/15 text-[#DCEBD2]'
                  }`}
                >
                  Follow: {autoFollow ? 'ON' : 'OFF'}
                </button>
              )}
            </>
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
              <button
                type="button"
                onClick={() => updateMapConfig({ mode: 'native' })}
                className={`px-2 py-0.5 rounded-md font-semibold transition ${
                  isNativeMode ? 'bg-[#D8FF3D] text-[#071801]' : 'text-[#DCEBD2]/75 hover:text-white'
                }`}
              >
                Peta Native ({nativePack ? visibleNativeMarkers.length : localPins.length})
              </button>
              <button
                type="button"
                onClick={() => updateMapConfig({ mode: 'web', selectedUrl: activeUrl || presets[0]?.url || '' })}
                className={`px-2 py-0.5 rounded-md font-semibold transition ${
                  mode === 'web' ? 'bg-[#D8FF3D] text-[#071801]' : 'text-[#DCEBD2]/75 hover:text-white'
                }`}
              >
                Peta Web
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

            {onToggleExpand && !isMobileRemote && (
              <button
                type="button"
                onClick={onToggleExpand}
                title={docked ? 'Perluas Peta ke Layar Penuh' : 'Tempel Peta ke Split-Pane'}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-[#D8FF3D]/40 text-[10.5px] font-semibold text-[#D8FF3D] transition"
              >
                <ExpandIcon className="w-3 h-3" />
                <span>{docked ? 'Perluas' : 'Split'}</span>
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

        {/* GPS Live Control Strip (in Native or supported Web Map Mode) */}
        {(isNativeMode || webMapGpsSupported) && (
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

              {useTileGrid && (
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

        {mode === 'web' && hasGpsTileMode && !webMapGpsSupported && !isMobileRemote && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#D8FF3D]/10 border border-[#D8FF3D]/35 text-[10.5px]">
            <span className="text-[#DCEBD2]/85">Live GPS otomatis tampil di ZeldaMods Object Map.</span>
            <button
              type="button"
              onClick={() => updateMapConfig({ mode: 'web', selectedUrl: 'https://objmap.zeldamods.org/' })}
              className="px-2 py-0.5 rounded bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] font-bold shrink-0"
            >
              Buka ZeldaMods (Live GPS)
            </button>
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
                    {src.isCustom ? `★ ${src.label}` : src.openSource ? `[Open-Source] ${src.label}` : src.label}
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

            {onAskAiFindMap && !isMobileRemote && activeUrl && (
              <button
                type="button"
                onClick={() => onAskAiFindMap(bundle?.gameName || gameName, 'import_web', activeUrl)}
                title="Minta AI menginspeksi endpoint open-source peta ini dan mengimpornya menjadi Peta Native offline"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#D8FF3D]/18 hover:bg-[#D8FF3D]/30 border border-[#D8FF3D]/55 text-[10.5px] font-semibold text-[#D8FF3D]"
              >
                <SparklesIcon className="w-3 h-3" />
                <span>Impor ke Peta Native</span>
              </button>
            )}

            {activeUrl && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (isMobileRemote) {
                      setMobileIframeReady(false);
                      setMobileReloadKey((k) => k + 1);
                    } else {
                      setWebviewReady(false);
                      bridgeInstalledRef.current = false;
                      lastWebGpsSigRef.current = '';
                      webviewRef.current?.reload?.();
                    }
                  }}
                  title="Muat Ulang Peta"
                  className="p-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-[#DCEBD2]"
                >
                  <RefreshIcon className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (isMobileRemote) {
                      window.open(activeUrl, '_blank', 'noopener,noreferrer');
                    } else {
                      window.api?.openExternalUrl?.(activeUrl);
                    }
                  }}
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
          activeUrl ? (
            <div className="flex-1 min-h-0 flex flex-col bg-[#041000]">
              {(!webMapGpsSupported || gpsPos) && (
                <div className="px-2.5 py-1 border-b border-white/10 bg-[#071801]/90 flex items-center justify-between gap-2 text-[10px] shrink-0">
                  <span className="text-[#DCEBD2]/75 truncate">
                    {!webMapGpsSupported
                      ? 'Jika peta kosong, ketuk ikon ↗ di kanan atas'
                      : 'GPS live aktif langsung di Peta Interaktif'}
                  </span>
                  {webMapGpsSupported && gpsPos && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextHash = `#/map/z5,${Math.round(gpsPos.x)},${Math.round(gpsPos.z)}`;
                        if (mobileCenterHash === nextHash) {
                          setMobileIframeReady(false);
                          setMobileReloadKey((k) => k + 1);
                        } else {
                          setMobileCenterHash(nextHash);
                        }
                      }}
                      className="px-2 py-0.5 rounded bg-[#D8FF3D] text-[#071801] font-bold shrink-0"
                    >
                      Ke Posisi Link
                    </button>
                  )}
                </div>
              )}
              <div className="flex-1 min-h-0 relative">
                <iframe
                  ref={mobileIframeRef}
                  key={`${activeUrl}-${mobileReloadKey}`}
                  src={mobileIframeUrl}
                  title="Peta Interaktif"
                  onLoad={() => setMobileIframeReady(true)}
                  className="w-full h-full border-0 bg-[#041000]"
                  allow="fullscreen"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2">
              <MapIcon className="w-8 h-8 text-[#D8FF3D]/60" />
              <div className="text-xs font-bold text-white">Belum ada preset peta</div>
              <p className="text-[11px] text-[#DCEBD2]/70 max-w-xs">
                Ketuk tombol + URL di atas untuk menambahkan link peta interaktif HTTPS.
              </p>
            </div>
          )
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
              {onAskAiFindMap
                ? 'Kamu bisa meminta AI mencarikan peta interaktif komunitas di internet, menempel Custom URL sendiri, atau memuat file gambar peta lokal untuk mode offline + GPS/pin.'
                : 'Kamu bisa menempel Custom URL peta interaktif komunitas sendiri, atau memuat file gambar peta lokal untuk mode offline + GPS/pin.'}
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
        /* Native Canvas Map (3 Data Lanes + Save Auto-Hide + Waypoint) */
        <div className={`flex-1 min-h-0 flex ${compact ? 'flex-col' : 'flex-col md:flex-row'} overflow-hidden`}>
          <div className="flex-1 min-h-[240px] flex flex-col bg-[#041000] relative overflow-hidden">
            {nativePack && (
              <div className="px-3 py-1.5 border-b border-white/10 bg-[#0D2405]/70 flex items-center justify-between gap-2 flex-wrap z-10 text-[10px]">
                <div className="flex items-center gap-1 flex-wrap">
                  {(nativePack.categories || []).map((cat) => {
                    const isHidden = hiddenCategories.includes(cat.id);
                    const st = saveStats[cat.id];
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => {
                          const nextHidden = isHidden
                            ? hiddenCategories.filter((c) => c !== cat.id)
                            : [...hiddenCategories, cat.id];
                          updateMapConfig({ hiddenCategories: nextHidden });
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold transition ${
                          isHidden
                            ? 'bg-white/5 border-white/10 text-[#DCEBD2]/40 line-through'
                            : 'bg-[#041000]/80 border-white/18 text-white'
                        }`}
                      >
                        <span
                          style={{ backgroundColor: cat.color }}
                          className="w-2 h-2 rounded-full shrink-0"
                        />
                        <span>{cat.label}</span>
                        {st && (
                          <span className="text-[9.5px] text-[#D8FF3D] font-mono">
                            {st.done}/{st.total}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {packLayers.length > 1 && (
                    <div className="inline-flex rounded-md bg-[#041000] border border-white/15 p-0.5 gap-0.5">
                      {packLayers.map((layer) => {
                        const isAct = activeLayer?.id === layer.id;
                        return (
                          <button
                            key={layer.id}
                            type="button"
                            onClick={() => {
                              setActiveLayerId(layer.id);
                              if (gpsPos?.layerId && gpsPos.layerId !== layer.id) {
                                setAutoFollow(false);
                              }
                              updateMapConfig({ activeLayerId: layer.id });
                            }}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition ${
                              isAct
                                ? 'bg-[#D8FF3D] text-[#071801]'
                                : 'text-[#DCEBD2]/75 hover:text-white'
                            }`}
                          >
                            {layer.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari titik..."
                    className="w-28 px-2 py-0.5 rounded bg-[#041000] border border-white/15 text-[10.5px] text-white placeholder:text-[#DCEBD2]/45"
                  />
                  <button
                    type="button"
                    onClick={() => updateMapConfig({ hideCompleted: !hideCompleted })}
                    title={saveLabel ? `Sinkron save: ${saveLabel}` : 'Sembunyikan item yang sudah diambil'}
                    className={`px-2 py-0.5 rounded border font-semibold transition ${
                      hideCompleted
                        ? 'bg-emerald-500/20 border-emerald-400/55 text-emerald-200'
                        : 'bg-white/8 border-white/15 text-[#DCEBD2]/75'
                    }`}
                  >
                    {hideCompleted ? 'Auto-Hide Selesai: ON' : 'Auto-Hide: OFF'}
                  </button>
                  {nativePack.attribution && (
                    <span className="text-[9.5px] text-[#DCEBD2]/55 truncate max-w-[140px]" title={nativePack.attribution}>
                      Sumber: {nativePack.attribution}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="px-3 py-1.5 border-b border-white/10 bg-[#071801]/90 flex items-center justify-between gap-2 flex-wrap z-10">
              <div className="flex items-center gap-1.5 flex-wrap">
                {isNativeMode && !isMobileRemote && (
                  <button
                    type="button"
                    onClick={() => window.api?.mapPickLocalImage?.(keyId)}
                    className="px-2 py-1 rounded bg-white/10 hover:bg-white/18 text-[10.5px] font-semibold text-white"
                  >
                    {bundle?.localImageDataUrl ? 'Ganti Gambar' : 'Pilih Gambar Peta (.png/.jpg)'}
                  </button>
                )}

                {onAskAiFindMap && !isMobileRemote && (
                  <button
                    type="button"
                    onClick={() =>
                      onAskAiFindMap(
                        bundle?.gameName || gameName,
                        activeUrl ? 'import_web' : 'native',
                        activeUrl || ''
                      )
                    }
                    title="Minta AI mengimpor peta web open-source atau merakit Peta Native lokal"
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#D8FF3D]/18 hover:bg-[#D8FF3D]/30 border border-[#D8FF3D]/55 text-[10.5px] font-semibold text-[#D8FF3D]"
                  >
                    <SparklesIcon className="w-3 h-3 text-[#D8FF3D]" />
                    <span>Impor ke Peta Native</span>
                  </button>
                )}

                {Boolean(bundle?.localImageDataUrl || tilePreset || nativePack || activeTileSpec || activeLayerImageUrl) && !isMobileRemote && (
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

                {bundle?.localImageDataUrl && !isMobileRemote && (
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

              {Boolean(bundle?.localImageDataUrl || tilePreset || nativePack || activeTileSpec || activeLayerImageUrl) && (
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

            {bundle?.localImageDataUrl || tilePreset || nativePack || activeTileSpec || activeLayerImageUrl ? (
              <div
                ref={viewportRef}
                onWheel={(e) => {
                  const delta = e.deltaY < 0 ? 0.2 : -0.2;
                  setZoom((z) => Math.max(0.6, Math.min(5, Number((z + delta).toFixed(2)))));
                }}
                onPointerDown={(e) => {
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
                onPointerMove={(e) => {
                  if (!dragging) return;
                  const dx = e.clientX - dragStartRef.current.x;
                  const dy = e.clientY - dragStartRef.current.y;
                  if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragStartRef.current.moved = true;
                  setPan({ x: dragStartRef.current.panX + dx, y: dragStartRef.current.panY + dy });
                }}
                onPointerUp={() => setDragging(false)}
                onPointerCancel={() => setDragging(false)}
                className={`flex-1 relative overflow-hidden flex items-center justify-center select-none touch-none ${
                  placingPinMode || calStep > 0
                    ? 'cursor-crosshair'
                    : dragging
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                }`}
              >
                <div
                  style={{
                    ...canvasTransform,
                    ...(useTileGrid || (!bundle?.localImageDataUrl && (nativePack || activeLayerImageUrl))
                      ? { aspectRatio: surfaceAspectRatio }
                      : {}),
                  }}
                  onClick={handleSurfaceClick}
                  className={`relative inline-block ${
                    useTileGrid || (!bundle?.localImageDataUrl && (nativePack || activeLayerImageUrl))
                      ? 'w-[min(88%,560px)]'
                      : 'max-w-full max-h-full'
                  }`}
                >
                  {useTileGrid ? (
                    <NativeTileGrid tilePreset={tilePreset} tileSpec={activeTileSpec} hdTiles={hdTiles} />
                  ) : activeLayerImageUrl ? (
                    <img
                      src={activeLayerImageUrl}
                      alt={activeLayer?.label || 'Layer Peta Native'}
                      draggable={false}
                      className="w-full h-full object-contain pointer-events-none block"
                    />
                  ) : bundle?.localImageDataUrl ? (
                    <img
                      src={bundle.localImageDataUrl}
                      alt="Peta Game Lokal"
                      draggable={false}
                      className="max-w-full max-h-[65vh] object-contain pointer-events-none block"
                    />
                  ) : (
                    <div className="w-full h-full rounded-lg bg-[#061402] border border-white/12" />
                  )}

                  <NativeMarkersCanvas
                    markers={visibleNativeMarkers}
                    categoryColors={nativeCategoryColors}
                    activeWaypoint={activeWaypoint}
                    selectedMarkerId={selectedMarker?.id || ''}
                    gpsPos={gps?.position || null}
                    zoom={zoom}
                  />

                  <LiveGpsPointerOverlay
                    gps={gps}
                    pins={localPins}
                    zoom={zoom}
                    interactive={!isMobileRemote}
                    onTogglePin={(pin) => {
                      const nextPins = localPins.map((p) =>
                        p.id === pin.id ? { ...p, done: !p.done } : p
                      );
                      updateMapConfig({ localPins: nextPins });
                    }}
                  />
                </div>

                {selectedMarker && !pendingPinCoords && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute bottom-3 left-3 max-w-xs p-2.5 rounded-xl bg-[#071801]/95 border border-[#D8FF3D]/65 shadow-xl space-y-2 z-30"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            style={{ backgroundColor: nativeCategoryColors[selectedMarker.cat] || '#D8FF3D' }}
                            className="w-2 h-2 rounded-full shrink-0"
                          />
                          <span className="text-xs font-bold text-white truncate">{selectedMarker.label}</span>
                        </div>
                        {selectedMarker.sub && (
                          <div className="text-[10px] text-[#DCEBD2]/70 truncate mt-0.5">{selectedMarker.sub}</div>
                        )}
                        <div className="text-[10px] font-mono text-[#8FD2FF] mt-0.5">
                          {Number.isFinite(Number(selectedMarker.x))
                            ? `X:${Math.round(selectedMarker.x)} Z:${Math.round(selectedMarker.z)}`
                            : `${selectedMarker.mapX}%, ${selectedMarker.mapY}%`}
                          {saveCollectedSet.has(selectedMarker.id)
                            ? ' · Selesai di Save'
                            : completedMarkerSet.has(selectedMarker.id)
                              ? ' · Ditandai Selesai'
                              : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedMarker(null)}
                        className="p-0.5 text-[#DCEBD2]/60 hover:text-white"
                      >
                        <CloseIcon className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => {
                          const isSameWp = activeWaypoint?.id === selectedMarker.id;
                          updateMapConfig({
                            activeWaypoint: isSameWp
                              ? null
                              : {
                                  id: selectedMarker.id,
                                  label: selectedMarker.label,
                                  category: selectedMarker.cat,
                                  color: nativeCategoryColors[selectedMarker.cat] || '#D8FF3D',
                                  worldX: Number.isFinite(Number(selectedMarker.x)) ? selectedMarker.x : null,
                                  worldZ: Number.isFinite(Number(selectedMarker.z)) ? selectedMarker.z : null,
                                  mapX: selectedMarker.mapX,
                                  mapY: selectedMarker.mapY,
                                },
                          });
                        }}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-bold transition ${
                          activeWaypoint?.id === selectedMarker.id
                            ? 'bg-rose-500/25 border border-rose-400/50 text-rose-200'
                            : 'bg-[#D8FF3D] text-[#071801]'
                        }`}
                      >
                        {activeWaypoint?.id === selectedMarker.id ? 'Batal Tujuan' : 'Lacak Tujuan (Kompas)'}
                      </button>
                      {!saveCollectedSet.has(selectedMarker.id) && (
                        <button
                          type="button"
                          onClick={() => {
                            const curIds = config.completedMarkerIds || [];
                            const isManualDone = curIds.includes(selectedMarker.id);
                            const nextIds = isManualDone
                              ? curIds.filter((id) => id !== selectedMarker.id)
                              : [selectedMarker.id, ...curIds].slice(0, 2000);
                            updateMapConfig({ completedMarkerIds: nextIds });
                            if (!isManualDone && hideCompleted && activeWaypoint?.id !== selectedMarker.id) {
                              setSelectedMarker(null);
                            }
                          }}
                          className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10.5px] font-semibold text-white"
                        >
                          {(config.completedMarkerIds || []).includes(selectedMarker.id) ? 'Batalkan Selesai' : 'Tandai Diambil'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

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
                  <div className="flex items-center gap-2 flex-wrap justify-center">
                    {onAskAiFindMap && (
                      <button
                        type="button"
                        onClick={() =>
                          onAskAiFindMap(
                            bundle?.gameName || gameName,
                            activeUrl ? 'import_web' : 'native',
                            activeUrl || ''
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#884CFA] hover:bg-[#7C3AED] text-xs font-bold text-white"
                      >
                        <SparklesIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                        <span>Impor ke Peta Native (AI)</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => window.api?.mapPickLocalImage?.(keyId)}
                      className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801] text-xs font-bold"
                    >
                      Pilih Gambar Peta Lokal
                    </button>
                  </div>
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
                        title={activeWaypoint?.id === pin.id ? 'Batal Tujuan Kompas' : 'Lacak Tujuan di Kompas HUD'}
                        onClick={() =>
                          updateMapConfig({
                            activeWaypoint:
                              activeWaypoint?.id === pin.id
                                ? null
                                : {
                                    id: pin.id,
                                    label: pin.label,
                                    category: pin.category || 'pin',
                                    color: cat.color,
                                    worldX: null,
                                    worldZ: null,
                                    mapX: pin.x,
                                    mapY: pin.y,
                                  },
                          })
                        }
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                          activeWaypoint?.id === pin.id
                            ? 'bg-[#D8FF3D] text-[#071801]'
                            : 'bg-white/8 text-[#DCEBD2]/75 hover:text-[#D8FF3D]'
                        }`}
                      >
                        Kompas
                      </button>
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
