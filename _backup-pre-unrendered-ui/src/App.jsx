import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useScroll, useTransform } from 'framer-motion';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  EditIcon,
  FolderIcon,
  GamepadIcon,
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SettingsIcon,
  SparklesIcon,
  StarIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './components/Icons.jsx';
import { GameDetailView } from './components/GameDetailView.jsx';
import { EditGameModal } from './components/EditGameModal.jsx';
import { SettingsModal } from './components/SettingsModal.jsx';
import { BigPictureView } from './components/BigPictureView.jsx';
import { ControllerHud } from './components/ControllerHud.jsx';
import { DownloadsView } from './components/DownloadsView.jsx';
import { TrailerBackdrop } from './components/TrailerBackdrop.jsx';
import { WebGLAuroraCanvas } from './components/WebGLAuroraCanvas.jsx';
import { PosterCard3D } from './components/PosterCard3D.jsx';
import { LaunchOverlay } from './components/LaunchOverlay.jsx';
import { ScanLoadingOverlay } from './components/ScanLoadingOverlay.jsx';
import { ControlCenterOverlay } from './components/ControlCenterOverlay.jsx';
import { AttractModeOverlay } from './components/AttractModeOverlay.jsx';
import { TelemetryPill } from './components/TelemetryPill.jsx';
import { CommandSearchModal } from './components/CommandSearchModal.jsx';
import { AiCompanionDrawer } from './components/AiCompanionDrawer.jsx';
import { GameOptimizerModal } from './components/GameOptimizerModal.jsx';
import { triggerHaptic, useGamepad } from './hooks/useGamepad.js';
import { usePowerSuspend } from './hooks/usePowerSuspend.js';
import { extractAmbientPalette } from './utils/ambientColor.js';
import { buildSmartCollections, filterByCollection } from './utils/collections.js';
import {
  playBackTick,
  playConfirmChime,
  playEdgeThud,
  playHoverTick,
  playLaunchPulse,
  setAudioSuspended,
  syncAmbientSoundscape,
} from './utils/uiSound.js';
import {
  filterAndSortGames,
  formatLastPlayed,
  formatPlaytime,
  sourceBadgeClasses,
  sourceDisplayName,
} from './utils/format.js';

const BIG_PICTURE_CATS = ['all', 'recent', 'favorites', 'steam', 'epic', 'local'];

export default function App() {
  const [games, setGames] = useState([]);
  const [settings, setSettings] = useState({
    rawgApiKey: '',
    steamGridDbApiKey: '',
    googleApiKey: '',
    googleCx: '',
    aiProvider: 'gemini',
    aiProtocol: 'gemini',
    aiBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    aiModel: 'gemini-2.5-flash',
    aiApiKey: '',
    aiCustomHeaders: '',
    aiAcpCommand: 'agy',
    aiAcpArgs: 'acp',
    aiAcpPermissionMode: 'ask',
    aiSpoilerFree: true,
    aiGoogleSearch: true,
    inGameAiOverlay: true,
    launchBehavior: 'minimize-restore',
    autoBigPictureOnGamepad: false,
    uiSounds: true,
    autoPlayTrailers: true,
    launchOnStartup: true,
    runInBackground: true,
    controllerHomeWake: true,
    openBigPictureOnHome: true,
    suppressXboxGameBarHome: true,
    homeOpensGameBarInGame: true,
    capturesFolder: '',
    replayDurationSec: 30,
    breakReminderMinutes: 0,
    gameBarPinnedWidgets: {
      performance: false,
      clock: false,
      media: false,
      notes: false,
    },
    gameBarHudOpacity: 85,
    gameBarHudClickThrough: true,
    gameBarHudPosition: 'top-left',
    themePreset: 'obsidian-ps5',
    ambientSoundscape: true,
    gamepadHaptics: true,
    attractModeMinutes: 2,
    defaultScanFolder: '',
    defaultDownloadFolder: '',
    steamPath: '',
    emulators: [],
  });
  const [downloads, setDownloads] = useState([]);
  const [activePage, setActivePage] = useState('library'); // 'library' | 'downloads'
  const [downloadsTab, setDownloadsTab] = useState('browse');
  const [runningMap, setRunningMap] = useState({});
  const [windowState, setWindowState] = useState({ isMaximized: false, isFullScreen: false });

  // Filters & Layout
  const [viewFilter, setViewFilter] = useState('all'); // 'all' | 'recent' | 'favorites'
  const [sourceFilter, setSourceFilter] = useState('all');
  const [collectionFilter, setCollectionFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('lastPlayed');
  const [cardAspect, setCardAspect] = useState('2:3'); // '2:3' | '16:9'
  const [density, setDensity] = useState('comfortable'); // 'compact' | 'comfortable' | 'large'

  // Navigation & Modals
  const [selectedGameId, setSelectedGameId] = useState(null);
  const [lastFocusedGameId, setLastFocusedGameId] = useState(null);
  const [focusedGridIndex, setFocusedGridIndex] = useState(0);
  const [stageGameId, setStageGameId] = useState(null);
  const [stageLogoFailed, setStageLogoFailed] = useState(false);
  const [detailActionIndex, setDetailActionIndex] = useState(0);
  const [deleteFocusIndex, setDeleteFocusIndex] = useState(0);
  const [bigPictureMode, setBigPictureMode] = useState(false);
  const [bigPictureCat, setBigPictureCat] = useState('all');

  const [editingGame, setEditingGame] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState('general');
  const [commandOpen, setCommandOpen] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [launchingGame, setLaunchingGame] = useState(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState(null);
  const [refreshingMeta, setRefreshingMeta] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [importProgress, setImportProgress] = useState(null);
  const [scanOverlayMinimized, setScanOverlayMinimized] = useState(false);
  const [toast, setToast] = useState(null);

  // Trailer, Attract Mode, & GPU Scroll Parallax
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerPaused, setTrailerPaused] = useState(false);
  const [stageVideoState, setStageVideoState] = useState({ ready: false, playing: false, height: 0 });
  const [childTrailerAudioActive, setChildTrailerAudioActive] = useState(false);
  const [headerSolid, setHeaderSolid] = useState(false);
  const [stageInView, setStageInView] = useState(true);
  const [controlCenterOpen, setControlCenterOpen] = useState(false);
  const [attractModeOpen, setAttractModeOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiInitialCapture, setAiInitialCapture] = useState(null);
  const [aiInitialPrompt, setAiInitialPrompt] = useState('');
  const [optimizerGame, setOptimizerGame] = useState(null);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );

  // 3-Color Dynamic Ambient Palette
  const [ambientPalette, setAmbientPalette] = useState({
    primary: '96, 165, 250',
    secondary: '167, 139, 250',
    glow: '96, 165, 250',
  });

  const libraryScrollRef = useRef(null);
  const topSentinelRef = useRef(null);
  const stageSentinelRef = useRef(null);
  const gridRef = useRef(null);
  const railRef = useRef(null);
  const cardRefs = useRef([]);
  const toastTimerRef = useRef(null);
  const triedTrailersRef = useRef(new Set());

  const { scrollY: motionScrollY } = useScroll({ container: libraryScrollRef });
  const heroParallaxY = useTransform(motionScrollY, [0, 520], [0, 140]);

  const uiSoundsEnabled = settings.uiSounds !== false;
  const autoPlayTrailers = settings.autoPlayTrailers !== false;
  const themePreset = settings.themePreset || 'obsidian-ps5';
  const ambientSoundEnabled = settings.ambientSoundscape !== false;
  const hapticsEnabled = settings.gamepadHaptics !== false;

  useEffect(() => {
    const t = setInterval(() => {
      setClock(new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
    }, 15000);
    return () => clearInterval(t);
  }, []);

  const showToast = useCallback((message, type = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type });
    toastTimerRef.current = setTimeout(() => setToast(null), 3800);
  }, []);

  // Load initial data + subscribe IPC events
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [loadedGames, loadedSettings, winState, loadedDownloads] = await Promise.all([
        window.api.loadGames(),
        window.api.loadSettings(),
        window.api.getWindowState(),
        window.api.listDownloads(),
      ]);
      if (!mounted) return;
      setGames(loadedGames || []);
      if (loadedSettings) setSettings(loadedSettings);
      if (Array.isArray(loadedDownloads)) setDownloads(loadedDownloads);
      if (winState) {
        setWindowState({ isMaximized: winState.isMaximized, isFullScreen: winState.isFullScreen });
        const initRunning = {};
        for (const id of winState.runningIds || []) initRunning[id] = true;
        setRunningMap(initRunning);
      }
    })();

    const unsubWin = window.api.onWindowStateChanged((st) => setWindowState(st));
    const unsubProg = window.api.onImportProgress((prog) => {
      setImportProgress((prev) => {
        if (!prev && prog) setScanOverlayMinimized(false);
        if (!prog) setScanOverlayMinimized(false);
        return prog;
      });
    });
    const unsubDl = window.api.onDownloadProgress((item) => {
      if (!item || !item.id) return;
      setDownloads((prev) => {
        const exists = prev.some((d) => d.id === item.id);
        return exists ? prev.map((d) => (d.id === item.id ? { ...d, ...item } : d)) : [item, ...prev];
      });
      if (item.status === 'completed') {
        showToast(`Download "${item.title}" selesai!`, 'success');
      } else if (item.status === 'error') {
        showToast(`Download "${item.title}" gagal: ${item.error || 'Error'}`, 'error');
      }
    });
    const unsubLib = window.api.onLibraryUpdated((payload) => {
      if (payload?.games) {
        setGames(payload.games);
        setSelectedGameId((cur) =>
          cur && !payload.games.some((g) => g.id === cur) ? null : cur
        );
      }
      if (payload?.addedCount > 0) {
        showToast(`${payload.addedCount} game baru otomatis ditambahkan ke Library!`, 'success');
      } else if (payload?.removedCount > 0) {
        showToast(`${payload.removedCount} game yang sudah dihapus dari disk dibersihkan.`, 'info');
      }
    });
    const unsubStatus = window.api.onGameStatusChanged((payload) => {
      if (!payload || !payload.id) return;
      setRunningMap((prev) => {
        const next = { ...prev };
        if (payload.running) next[payload.id] = true;
        else delete next[payload.id];
        return next;
      });

      if (payload.running && payload.lastPlayedAt) {
        setGames((prev) =>
          prev.map((g) => (g.id === payload.id ? { ...g, lastPlayedAt: payload.lastPlayedAt } : g))
        );
      } else if (!payload.running) {
        setGames((prev) =>
          prev.map((g) => {
            if (g.id !== payload.id) return g;
            const added = payload.addedMinutes || 0;
            if (added > 0) {
              showToast(`Sesi selesai • +${added} menit ditambahkan ke ${g.name}`, 'success');
            }
            return {
              ...g,
              playtimeMinutes: (g.playtimeMinutes || 0) + added,
              lastPlayedAt: payload.lastPlayedAt || g.lastPlayedAt,
            };
          })
        );
      }
    });

    const unsubHome = window.api.onControllerHomePressed?.((payload) => {
      setAddMenuOpen(false);
      setContextMenu(null);
      setCommandOpen(false);
      setControlCenterOpen(false);
      setAttractModeOpen(false);
      setAiDrawerOpen(false);
      setOptimizerGame(null);
      setSelectedGameId(null);
      setActivePage('library');
      playConfirmChime(true);
      if (payload?.openBigPicture) {
        setBigPictureMode(true);
        window.api.setFullscreen(true);
      }
    });

    const unsubAiCap = window.api.onAiQuickCapture?.((capture) => {
      setControlCenterOpen(false);
      setAttractModeOpen(false);
      if (capture?.ok && capture?.base64) {
        setAiInitialCapture(capture);
      }
      setAiDrawerOpen(true);
    });

    const unsubSettingsTab = window.api.onOpenSettingsTab?.((targetTab) => {
      setAiDrawerOpen(false);
      setOptimizerGame(null);
      setSettingsInitialTab(targetTab || 'ai');
      setShowSettings(true);
    });

    return () => {
      mounted = false;
      unsubWin?.();
      unsubProg?.();
      unsubDl?.();
      unsubLib?.();
      unsubStatus?.();
      unsubHome?.();
      unsubAiCap?.();
      unsubSettingsTab?.();
    };
  }, [showToast]);

  // Close menus on outside click
  useEffect(() => {
    if (!contextMenu && !addMenuOpen) return undefined;
    const close = () => {
      setContextMenu(null);
      setAddMenuOpen(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu, addMenuOpen]);

  // Derived counts
  const counts = useMemo(() => {
    let favorites = 0;
    let recent = 0;
    let steam = 0;
    let epic = 0;
    let riot = 0;
    let rockstar = 0;
    let ubisoft = 0;
    let gog = 0;
    let emulator = 0;
    let recomp = 0;
    let local = 0;
    let needsRefresh = 0;
    const tagMap = new Map();
    for (const g of games) {
      if (g.favorite) favorites += 1;
      if (g.lastPlayedAt) recent += 1;
      if (g.source === 'steam') steam += 1;
      else if (g.source === 'epic') epic += 1;
      else if (g.source === 'riot') riot += 1;
      else if (g.source === 'rockstar') rockstar += 1;
      else if (g.source === 'ubisoft') ubisoft += 1;
      else if (g.source === 'gog') gog += 1;
      else if (g.source === 'emulator') emulator += 1;
      else if (g.source === 'recomp') {
        recomp += 1;
        local += 1;
      } else {
        local += 1;
      }
      if (!g.cover || !g.logo || !g.metadata?.trailerUrl) needsRefresh += 1;
      for (const t of g.tags || []) {
        tagMap.set(t, (tagMap.get(t) || 0) + 1);
      }
    }
    return {
      all: games.length,
      favorites,
      recent,
      steam,
      epic,
      riot,
      rockstar,
      ubisoft,
      gog,
      emulator,
      recomp,
      local,
      needsRefresh,
      tags: Array.from(tagMap.entries()).sort((a, b) => a[0].localeCompare(b[0])),
    };
  }, [games]);

  const bigPictureCategories = useMemo(() => {
    const base = [
      { id: 'all', label: 'Semua' },
      { id: 'recent', label: 'Terakhir' },
      { id: 'favorites', label: 'Favorit' },
    ];
    if (counts.steam > 0) base.push({ id: 'steam', label: 'Steam' });
    if (counts.epic > 0) base.push({ id: 'epic', label: 'Epic' });
    if (counts.recomp > 0) base.push({ id: 'recomp', label: 'Recomp' });
    if (counts.riot > 0) base.push({ id: 'riot', label: 'Riot' });
    if (counts.rockstar > 0) base.push({ id: 'rockstar', label: 'Rockstar' });
    if (counts.ubisoft > 0) base.push({ id: 'ubisoft', label: 'Ubisoft' });
    if (counts.gog > 0) base.push({ id: 'gog', label: 'GOG' });
    if (counts.emulator > 0) base.push({ id: 'emulator', label: 'Emulator' });
    if (counts.local > 0) base.push({ id: 'local', label: 'Lokal' });
    return base;
  }, [counts]);

  const smartCollections = useMemo(() => buildSmartCollections(games), [games]);

  const effectiveView = bigPictureMode
    ? ['recent', 'favorites'].includes(bigPictureCat)
      ? bigPictureCat
      : 'all'
    : viewFilter;
  const effectiveSource = bigPictureMode
    ? ['steam', 'epic', 'recomp', 'riot', 'rockstar', 'ubisoft', 'gog', 'emulator', 'local'].includes(
        bigPictureCat
      )
      ? bigPictureCat
      : 'all'
    : sourceFilter;

  const filteredGames = useMemo(() => {
    const baseList = filterAndSortGames(games, {
      viewFilter: effectiveView,
      sourceFilter: effectiveSource,
      tagFilter: bigPictureMode ? '' : tagFilter,
      searchQuery: bigPictureMode ? '' : searchQuery,
      sortBy,
    });
    return !bigPictureMode && collectionFilter ? filterByCollection(baseList, collectionFilter) : baseList;
  }, [games, effectiveView, effectiveSource, bigPictureMode, tagFilter, collectionFilter, searchQuery, sortBy]);

  // Spotlight horizontal rail (top 8 recent / highlighted games)
  const spotlightRail = useMemo(() => {
    if (games.length === 0) return [];
    const sorted = [...games].sort((a, b) => {
      const ta = a.lastPlayedAt ? new Date(a.lastPlayedAt).getTime() : 0;
      const tb = b.lastPlayedAt ? new Date(b.lastPlayedAt).getTime() : 0;
      if (tb !== ta) return tb - ta;
      if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
      return (b.metadata?.rating || 0) - (a.metadata?.rating || 0);
    });
    return sorted.slice(0, 8);
  }, [games]);

  // Clamp focus index cleanly
  useEffect(() => {
    if (filteredGames.length === 0) {
      setFocusedGridIndex(0);
    } else if (focusedGridIndex >= filteredGames.length) {
      setFocusedGridIndex(filteredGames.length - 1);
    }
  }, [filteredGames.length, focusedGridIndex]);

  const selectedGame = useMemo(
    () => games.find((g) => g.id === selectedGameId) || null,
    [games, selectedGameId]
  );

  const fallbackHeroGame = useMemo(() => {
    if (spotlightRail.length > 0) return spotlightRail[0];
    if (filteredGames.length > 0) return filteredGames[0];
    return games[0] || null;
  }, [spotlightRail, filteredGames, games]);

  const focusedGame = filteredGames[focusedGridIndex] || fallbackHeroGame || null;

  // Debounced Living Stage Hero (160ms)
  useEffect(() => {
    const targetId = focusedGame?.id || null;
    const t = setTimeout(() => {
      setStageGameId(targetId);
    }, 160);
    return () => clearTimeout(t);
  }, [focusedGame?.id]);

  const stageGame = useMemo(
    () => games.find((g) => g.id === stageGameId) || focusedGame || fallbackHeroGame || null,
    [games, stageGameId, focusedGame, fallbackHeroGame]
  );

  useEffect(() => {
    setStageLogoFailed(false);
    setTrailerPaused(false);
  }, [stageGame?.id, stageGame?.logo]);

  const handleEnsureTrailer = useCallback(async (gameId) => {
    if (!gameId) return '';
    const res = await window.api.ensureTrailer(gameId);
    if (res?.games) {
      setGames(res.games);
    } else if (res?.game) {
      setGames((prev) => prev.map((g) => (g.id === res.game.id ? res.game : g)));
    }
    return res?.trailerUrl || '';
  }, []);

  // Auto-fetch 1080p trailer on-demand for active stage game if missing
  useEffect(() => {
    if (!autoPlayTrailers || !stageGame || stageGame.metadata?.trailerUrl) return undefined;
    if (triedTrailersRef.current.has(stageGame.id)) return undefined;
    const t = setTimeout(() => {
      triedTrailersRef.current.add(stageGame.id);
      handleEnsureTrailer(stageGame.id);
    }, 550);
    return () => clearTimeout(t);
  }, [autoPlayTrailers, stageGame, handleEnsureTrailer]);

  // 3-Color Dynamic Ambient Palette extraction
  const activeArtworkUrl = selectedGame
    ? selectedGame.hero || selectedGame.cover
    : stageGame
      ? stageGame.hero || stageGame.cover
      : '';

  useEffect(() => {
    let cancelled = false;
    extractAmbientPalette(activeArtworkUrl).then((palette) => {
      if (!cancelled) setAmbientPalette(palette);
    });
    return () => {
      cancelled = true;
    };
  }, [activeArtworkUrl]);

  const runningGames = useMemo(
    () => games.filter((g) => runningMap[g.id]),
    [games, runningMap]
  );
  const anyGameRunning = runningGames.length > 0;
  const { isSuspended } = usePowerSuspend(anyGameRunning);

  const activeDownloads = useMemo(
    () => downloads.filter((d) => d.status === 'downloading' || d.status === 'extracting'),
    [downloads]
  );

  // Actions
  const handleLaunchGame = useCallback(
    async (gameId) => {
      const target = games.find((g) => g.id === gameId);
      if (!target || launchingGame || runningMap[gameId]) return;

      playLaunchPulse(uiSoundsEnabled);
      triggerHaptic('launch', hapticsEnabled);
      setLaunchingGame(target);
      await new Promise((r) => setTimeout(r, 950));

      const res = await window.api.launchGame(gameId);
      setLaunchingGame(null);
      if (!res?.success) {
        showToast(res?.error || 'Gagal menjalankan game.', 'error');
      }
    },
    [games, launchingGame, runningMap, showToast, uiSoundsEnabled, hapticsEnabled]
  );

  const handleToggleFavorite = useCallback(
    async (game) => {
      playConfirmChime(uiSoundsEnabled);
      const res = await window.api.saveGame({ ...game, favorite: !game.favorite });
      if (res?.games) setGames(res.games);
    },
    [uiSoundsEnabled]
  );

  const handleSaveGame = useCallback(
    async (updated) => {
      playConfirmChime(uiSoundsEnabled);
      const res = await window.api.saveGame(updated);
      if (res?.games) setGames(res.games);
      setEditingGame(null);
      showToast(`"${updated.name}" disimpan.`, 'success');
    },
    [showToast, uiSoundsEnabled]
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteCandidate) return;
    playBackTick(uiSoundsEnabled);
    const name = deleteCandidate.name;
    const id = deleteCandidate.id;
    const res = await window.api.deleteGame(id);
    if (res?.games) setGames(res.games);
    if (selectedGameId === id) setSelectedGameId(null);
    setDeleteCandidate(null);
    setDeleteFocusIndex(0);
    showToast(`"${name}" dihapus dari library.`, 'info');
  }, [deleteCandidate, selectedGameId, showToast, uiSoundsEnabled]);

  const handleOpenDetail = useCallback(
    (gameId) => {
      playConfirmChime(uiSoundsEnabled);
      setLastFocusedGameId(gameId);
      setDetailActionIndex(0);
      setSelectedGameId(gameId);
    },
    [uiSoundsEnabled]
  );

  const handleBackFromDetail = useCallback(() => {
    playBackTick(uiSoundsEnabled);
    setSelectedGameId(null);
    if (lastFocusedGameId) {
      const idx = filteredGames.findIndex((g) => g.id === lastFocusedGameId);
      if (idx >= 0) {
        setFocusedGridIndex(idx);
        setTimeout(() => {
          cardRefs.current[idx]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }, 30);
      }
    }
  }, [lastFocusedGameId, filteredGames, uiSoundsEnabled]);

  const toggleBigPicture = useCallback(
    async (target) => {
      playConfirmChime(uiSoundsEnabled);
      setBigPictureMode((prev) => {
        const next = typeof target === 'boolean' ? target : !prev;
        window.api.setFullscreen(next);
        return next;
      });
    },
    [uiSoundsEnabled]
  );

  const handleScanFolder = useCallback(async () => {
    setAddMenuOpen(false);
    const res = await window.api.scanFolder();
    if (res?.canceled) return;
    if (res?.games) setGames(res.games);
    const extra = res.removedCount > 0 ? `, ${res.removedCount} game terhapus dibersihkan` : '';
    showToast(
      `Scan selesai: ${res.addedCount} game ditambahkan (${res.skippedCount} duplikat dilewati${extra}).`,
      res.addedCount > 0 || res.removedCount > 0 ? 'success' : 'info'
    );
  }, [showToast]);

  const handlePruneMissing = useCallback(async () => {
    setAddMenuOpen(false);
    const res = await window.api.pruneMissingGames();
    if (res?.games) {
      setGames(res.games);
      setSelectedGameId((cur) =>
        cur && !res.games.some((g) => g.id === cur) ? null : cur
      );
    }
    if (res?.removedCount > 0) {
      showToast(`${res.removedCount} game yang sudah tidak ada di disk dibersihkan.`, 'success');
    } else {
      showToast('Semua game di library masih tersedia di disk.', 'info');
    }
  }, [showToast]);

  const handleAddSingleFile = useCallback(async () => {
    setAddMenuOpen(false);
    const res = await window.api.addSingleFile();
    if (res?.canceled) return;
    if (res?.error) {
      showToast(res.error, 'error');
      return;
    }
    if (res?.games) setGames(res.games);
    if (res?.addedCount > 0) showToast(`"${res.addedGame?.name}" ditambahkan.`, 'success');
    else showToast('Game tersebut sudah ada di library.', 'info');
  }, [showToast]);

  const handleImportSteam = useCallback(async () => {
    setAddMenuOpen(false);
    const res = await window.api.importSteam();
    if (res?.games) setGames(res.games);
    if (res?.error && res.addedCount === 0) {
      showToast(res.error, 'error');
    } else {
      const extra = res.removedCount > 0 ? `, ${res.removedCount} dibersihkan` : '';
      showToast(`Import Steam: ${res.addedCount} game baru (${res.skippedCount} sudah ada${extra}).`, 'success');
    }
  }, [showToast]);

  const runSourceImport = useCallback(
    async (label, apiFn) => {
      setAddMenuOpen(false);
      const res = await apiFn();
      if (res?.games) setGames(res.games);
      if (res?.error && res.addedCount === 0) {
        showToast(res.error, 'error');
      } else {
        const extra = res?.removedCount > 0 ? `, ${res.removedCount} dibersihkan` : '';
        showToast(
          `Import ${label}: ${res?.addedCount || 0} game baru (${res?.skippedCount || 0} sudah ada${extra}).`,
          'success'
        );
      }
    },
    [showToast]
  );

  const handleImportEpic = useCallback(() => runSourceImport('Epic', window.api.importEpic), [runSourceImport]);
  const handleImportRiot = useCallback(() => runSourceImport('Riot', window.api.importRiot), [runSourceImport]);
  const handleImportRockstar = useCallback(
    () => runSourceImport('Rockstar', window.api.importRockstar),
    [runSourceImport]
  );
  const handleImportUbisoft = useCallback(
    () => runSourceImport('Ubisoft', window.api.importUbisoft),
    [runSourceImport]
  );
  const handleImportGog = useCallback(() => runSourceImport('GOG', window.api.importGog), [runSourceImport]);

  const handleScanEmulator = useCallback(
    async (profile) => {
      const res = await window.api.scanEmulator(profile);
      if (res?.games) setGames(res.games);
      if (res?.error && res.addedCount === 0) {
        showToast(res.error, 'error');
      } else {
        const extra = res?.removedCount > 0 ? `, ${res.removedCount} dibersihkan` : '';
        showToast(
          `Scan ${profile.name}: ${res?.addedCount || 0} ROM ditambahkan (${res?.skippedCount || 0} duplikat dilewati${extra}).`,
          res?.addedCount > 0 ? 'success' : 'info'
        );
      }
    },
    [showToast]
  );

  const handleOpenFolder = useCallback(
    async (gameId) => {
      const res = await window.api.openGameFolder(gameId);
      if (!res?.success) showToast(res?.error || 'Folder tidak ditemukan.', 'error');
    },
    [showToast]
  );

  const handleRefreshMetadata = useCallback(
    async (gameId) => {
      setRefreshingMeta(true);
      const res = await window.api.refreshMetadata(gameId);
      setRefreshingMeta(false);
      if (res?.games) setGames(res.games);
      if (res?.success) showToast('Metadata, logo, & trailer HD diperbarui.', 'success');
      else showToast(res?.error || 'Gagal mengambil metadata.', 'error');
    },
    [showToast]
  );

  const handleRefreshAllMetadata = useCallback(async () => {
    if (refreshingAll) return;
    setAddMenuOpen(false);
    setRefreshingAll(true);
    try {
      const res = await window.api.refreshAllMetadata();
      if (res?.games) setGames(res.games);
      if (res?.totalChecked === 0) {
        showToast('Semua game sudah memiliki cover, logo, trailer, & screenshot lengkap.', 'info');
      } else {
        showToast(
          `Metadata diperbarui untuk ${res.updatedCount} dari ${res.totalChecked} game.`,
          res.updatedCount > 0 ? 'success' : 'info'
        );
      }
    } finally {
      setRefreshingAll(false);
    }
  }, [refreshingAll, showToast]);

  const handleSaveSettings = useCallback(
    async (partial) => {
      const saved = await window.api.saveSettings(partial);
      setSettings(saved);
      showToast('Pengaturan disimpan.', 'success');
    },
    [showToast]
  );

  const handleExportJson = useCallback(async () => {
    const res = await window.api.exportJson();
    if (!res?.canceled) showToast(`Berhasil mengekspor ${res.count} game.`, 'success');
  }, [showToast]);

  const handleImportJson = useCallback(async () => {
    const res = await window.api.importJson();
    if (res?.canceled) return;
    if (res?.error) {
      showToast(res.error, 'error');
      return;
    }
    if (res?.games) setGames(res.games);
    showToast(`Import JSON: ${res.addedCount} game ditambahkan (${res.skippedCount} dilewati).`, 'success');
  }, [showToast]);

  const getGridColumnCount = useCallback(() => {
    if (!gridRef.current) return 4;
    const cols = getComputedStyle(gridRef.current).gridTemplateColumns.split(' ').filter(Boolean).length;
    return Math.max(1, cols);
  }, []);

  // Unified Controller & Keyboard Navigation Handler
  const handleInputAction = useCallback(
    (action) => {
      if (attractModeOpen) {
        setAttractModeOpen(false);
        return;
      }

      if (importProgress && !scanOverlayMinimized) {
        return;
      }

      if (controlCenterOpen) {
        if (action === 'back' || action === 'openSettings') {
          playBackTick(uiSoundsEnabled);
          setControlCenterOpen(false);
        }
        return;
      }

      if (action === 'search') {
        if (!bigPictureMode && !editingGame && !showSettings && !deleteCandidate) {
          setCommandOpen((o) => !o);
        }
        return;
      }

      if (commandOpen) {
        if (action === 'back') setCommandOpen(false);
        return;
      }

      if (action === 'toggleBigPicture') {
        if (!editingGame && !showSettings && !deleteCandidate) {
          toggleBigPicture();
        }
        return;
      }

      if (action === 'openSettings') {
        if (!editingGame && !deleteCandidate) {
          playConfirmChime(uiSoundsEnabled);
          setControlCenterOpen((c) => !c);
        }
        return;
      }

      if (deleteCandidate) {
        if (action === 'left' || action === 'right') {
          playHoverTick(uiSoundsEnabled);
          setDeleteFocusIndex((i) => (i === 0 ? 1 : 0));
        } else if (action === 'back') {
          playBackTick(uiSoundsEnabled);
          setDeleteCandidate(null);
          setDeleteFocusIndex(0);
        } else if (action === 'confirm') {
          if (deleteFocusIndex === 1) handleConfirmDelete();
          else {
            playBackTick(uiSoundsEnabled);
            setDeleteCandidate(null);
            setDeleteFocusIndex(0);
          }
        }
        return;
      }

      if (editingGame) {
        if (action === 'back') setEditingGame(null);
        return;
      }
      if (optimizerGame) {
        if (action === 'back') setOptimizerGame(null);
        return;
      }
      if (aiDrawerOpen) {
        if (action === 'back') setAiDrawerOpen(false);
        return;
      }
      if (showSettings) {
        if (action === 'back') setShowSettings(false);
        return;
      }

      if (selectedGame) {
        if (action === 'back') {
          handleBackFromDetail();
        } else if (action === 'left') {
          playHoverTick(uiSoundsEnabled);
          setDetailActionIndex((i) => Math.max(0, i - 1));
        } else if (action === 'right') {
          playHoverTick(uiSoundsEnabled);
          setDetailActionIndex((i) => Math.min(7, i + 1));
        } else if (action === 'quickPlay') {
          handleToggleFavorite(selectedGame);
        } else if (action === 'secondary') {
          setEditingGame(selectedGame);
        } else if (action === 'confirm') {
          if (detailActionIndex === 0) handleLaunchGame(selectedGame.id);
          else if (detailActionIndex === 1) setOptimizerGame(selectedGame);
          else if (detailActionIndex === 2) setAiDrawerOpen(true);
          else if (detailActionIndex === 3) handleToggleFavorite(selectedGame);
          else if (detailActionIndex === 4) handleOpenFolder(selectedGame.id);
          else if (detailActionIndex === 5) setEditingGame(selectedGame);
          else if (detailActionIndex === 6) handleRefreshMetadata(selectedGame.id);
          else if (detailActionIndex === 7) {
            setDeleteFocusIndex(0);
            setDeleteCandidate(selectedGame);
          }
        }
        return;
      }

      if (bigPictureMode) {
        const current = filteredGames[focusedGridIndex];
        const catIds = bigPictureCategories.map((c) => c.id);
        if (action === 'back') {
          toggleBigPicture(false);
        } else if (action === 'left') {
          const nextIdx = Math.max(0, focusedGridIndex - 1);
          if (nextIdx === focusedGridIndex) {
            playEdgeThud(uiSoundsEnabled);
            triggerHaptic('edge', hapticsEnabled);
          } else {
            playHoverTick(uiSoundsEnabled, -0.45);
          }
          setFocusedGridIndex(nextIdx);
        } else if (action === 'right') {
          const maxI = Math.max(0, filteredGames.length - 1);
          const nextIdx = Math.min(maxI, focusedGridIndex + 1);
          if (nextIdx === focusedGridIndex) {
            playEdgeThud(uiSoundsEnabled);
            triggerHaptic('edge', hapticsEnabled);
          } else {
            playHoverTick(uiSoundsEnabled, 0.45);
          }
          setFocusedGridIndex(nextIdx);
        } else if (action === 'prevTab' || action === 'nextTab') {
          playHoverTick(uiSoundsEnabled, action === 'prevTab' ? -0.35 : 0.35);
          const curIdx = Math.max(0, catIds.indexOf(bigPictureCat));
          const nextIdx =
            action === 'nextTab'
              ? (curIdx + 1) % catIds.length
              : (curIdx - 1 + catIds.length) % catIds.length;
          setBigPictureCat(catIds[nextIdx]);
          setFocusedGridIndex(0);
        } else if (action === 'confirm' && current) {
          handleLaunchGame(current.id);
        } else if (action === 'quickPlay' && current) {
          handleOpenDetail(current.id);
        } else if (action === 'secondary' && current) {
          handleToggleFavorite(current);
        }
        return;
      }

      if (activePage === 'downloads') {
        if (action === 'back') {
          playBackTick(uiSoundsEnabled);
          setActivePage('library');
        }
        return;
      }

      // Desktop Library Grid
      if (action === 'back') {
        playBackTick(uiSoundsEnabled);
        setSearchQuery('');
        setTagFilter('');
        setCollectionFilter('');
        setViewFilter('all');
        setSourceFilter('all');
        return;
      }
      if (action === 'secondary') {
        setCommandOpen(true);
        return;
      }
      if (action === 'prevTab' || action === 'nextTab') {
        playHoverTick(uiSoundsEnabled, action === 'prevTab' ? -0.35 : 0.35);
        const views = ['all', 'recent', 'favorites'];
        const cur = views.indexOf(viewFilter);
        const nxt = action === 'nextTab' ? (cur + 1) % views.length : (cur - 1 + views.length) % views.length;
        setViewFilter(views[nxt]);
        return;
      }

      if (filteredGames.length === 0) return;
      const cols = getGridColumnCount();
      const maxIdx = filteredGames.length - 1;
      const current = filteredGames[focusedGridIndex];

      const moveTo = (nextIdx, pan = 0) => {
        const clamped = Math.max(0, Math.min(maxIdx, nextIdx));
        if (clamped === focusedGridIndex) {
          playEdgeThud(uiSoundsEnabled);
          triggerHaptic('edge', hapticsEnabled);
        } else {
          playHoverTick(uiSoundsEnabled, pan);
        }
        setFocusedGridIndex(clamped);
        cardRefs.current[clamped]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };

      if (action === 'left') moveTo(focusedGridIndex - 1, -0.45);
      else if (action === 'right') moveTo(focusedGridIndex + 1, 0.45);
      else if (action === 'up') moveTo(focusedGridIndex - cols, 0);
      else if (action === 'down') moveTo(focusedGridIndex + cols, 0);
      else if (action === 'confirm' && current) handleOpenDetail(current.id);
      else if (action === 'quickPlay' && current) handleLaunchGame(current.id);
    },
    [
      activePage,
      attractModeOpen,
      aiDrawerOpen,
      optimizerGame,
      bigPictureCategories,
      bigPictureMode,
      bigPictureCat,
      commandOpen,
      controlCenterOpen,
      deleteCandidate,
      deleteFocusIndex,
      detailActionIndex,
      editingGame,
      filteredGames,
      focusedGridIndex,
      getGridColumnCount,
      handleBackFromDetail,
      handleConfirmDelete,
      handleLaunchGame,
      handleOpenDetail,
      handleOpenFolder,
      handleRefreshMetadata,
      handleToggleFavorite,
      hapticsEnabled,
      importProgress,
      scanOverlayMinimized,
      selectedGame,
      showSettings,
      toggleBigPicture,
      uiSoundsEnabled,
      viewFilter,
    ]
  );

  const { connected: gamepadConnected, glyphFamily, inputMode } = useGamepad(handleInputAction, {
    suspended: isSuspended || anyGameRunning,
    hapticsEnabled,
    onFirstConnect: () => {
      if (settings.autoBigPictureOnGamepad && !bigPictureMode) {
        toggleBigPicture(true);
      }
    },
  });

  const showFocusRings = inputMode !== 'pointer';

  const gridColsClass = useMemo(() => {
    if (cardAspect === '16:9') {
      if (density === 'compact') return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5';
      if (density === 'large') return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
    }
    if (density === 'compact') return 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-7';
    if (density === 'large') return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
    return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';
  }, [cardAspect, density]);

  const showLivingStage =
    !bigPictureMode &&
    !selectedGame &&
    activePage === 'library' &&
    games.length > 0 &&
    Boolean(stageGame) &&
    !searchQuery.trim();

  const stagePaused =
    Boolean(selectedGame) ||
    bigPictureMode ||
    Boolean(editingGame) ||
    showSettings ||
    commandOpen ||
    controlCenterOpen ||
    aiDrawerOpen ||
    Boolean(optimizerGame) ||
    attractModeOpen ||
    Boolean(launchingGame) ||
    anyGameRunning ||
    isSuspended ||
    !stageInView ||
    trailerPaused;

  // Power suspend AudioContext & generative ambient soundscape with automatic trailer ducking
  const desktopTrailerAudioActive = Boolean(
    showLivingStage && stageVideoState.playing && !trailerMuted && !stagePaused
  );
  useEffect(() => {
    setAudioSuspended(isSuspended);
    syncAmbientSoundscape({
      enabled: ambientSoundEnabled,
      suspended: isSuspended || anyGameRunning,
      ducked: Boolean(launchingGame) || desktopTrailerAudioActive || childTrailerAudioActive,
    });
  }, [
    ambientSoundEnabled,
    isSuspended,
    anyGameRunning,
    launchingGame,
    desktopTrailerAudioActive,
    childTrailerAudioActive,
  ]);

  // Zero-re-render IntersectionObserver sentinels for header glass + off-screen trailer pause
  useEffect(() => {
    const root = libraryScrollRef.current;
    if (!root || bigPictureMode || selectedGame || activePage !== 'library') {
      setHeaderSolid(false);
      setStageInView(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          if (ent.target === topSentinelRef.current) {
            setHeaderSolid(!ent.isIntersecting);
          } else if (ent.target === stageSentinelRef.current) {
            setStageInView(ent.isIntersecting);
          }
        }
      },
      { root, threshold: 0 }
    );

    if (topSentinelRef.current) observer.observe(topSentinelRef.current);
    if (stageSentinelRef.current) observer.observe(stageSentinelRef.current);
    return () => observer.disconnect();
  }, [bigPictureMode, selectedGame, activePage, showLivingStage, games.length]);

  // Idle Attract Mode / Cinema Screensaver timer
  useEffect(() => {
    const mins = Number(settings.attractModeMinutes ?? 2);
    if (isSuspended || anyGameRunning || attractModeOpen) {
      if (isSuspended || anyGameRunning) setAttractModeOpen(false);
      return undefined;
    }
    if (
      !mins ||
      games.length === 0 ||
      launchingGame ||
      editingGame ||
      showSettings ||
      deleteCandidate ||
      commandOpen ||
      controlCenterOpen ||
      aiDrawerOpen ||
      Boolean(optimizerGame) ||
      importProgress
    ) {
      return undefined;
    }

    let timer = null;
    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => setAttractModeOpen(true), mins * 60000);
    };

    schedule();
    window.addEventListener('mousemove', schedule, { passive: true });
    window.addEventListener('keydown', schedule);
    window.addEventListener('mousedown', schedule);

    return () => {
      if (timer) clearTimeout(timer);
      window.removeEventListener('mousemove', schedule);
      window.removeEventListener('keydown', schedule);
      window.removeEventListener('mousedown', schedule);
    };
  }, [
    settings.attractModeMinutes,
    isSuspended,
    anyGameRunning,
    attractModeOpen,
    games.length,
    launchingGame,
    editingGame,
    showSettings,
    deleteCandidate,
    commandOpen,
    controlCenterOpen,
    importProgress,
  ]);

  const [ambR, ambG, ambB] = ambientPalette.primary.split(',').map((n) => n.trim());
  const [amb2R, amb2G, amb2B] = ambientPalette.secondary.split(',').map((n) => n.trim());

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-mode={bigPictureMode ? 'big-picture' : 'desktop'}
        data-theme={themePreset}
        data-suspended={isSuspended ? 'true' : 'false'}
        style={{
          '--amb-r': ambR || 96,
          '--amb-g': ambG || 165,
          '--amb-b': ambB || 250,
          '--amb2-r': amb2R || 167,
          '--amb2-g': amb2G || 139,
          '--amb2-b': amb2B || 250,
        }}
        className="relative h-screen w-screen flex flex-col bg-[var(--theme-bg)] text-[#F3F5F9] overflow-hidden"
      >
        {/* Floating Transparent Spatial Header */}
        {!bigPictureMode && (
          <header
            className={`titlebar-drag fixed top-0 left-0 right-0 z-30 h-14 flex items-center justify-between px-5 transition-colors duration-300 ${
              headerSolid
                ? 'bg-[var(--theme-bg)]/88 backdrop-blur-xl border-b border-white/10'
                : 'bg-gradient-to-b from-[#080A0F]/85 via-[#080A0F]/40 to-transparent'
            }`}
          >
            {/* Left: Brand + Spring-Animated Glass Nav Pill */}
            <div className="titlebar-no-drag flex items-center gap-3">
              <button
                onClick={() => {
                  setSelectedGameId(null);
                  setActivePage('library');
                }}
                className="flex items-center gap-2 pr-1 group"
                title="GameContainer Home"
              >
                <div
                  className="w-2.5 h-2.5 rounded-full transition-colors duration-300"
                  style={{
                    backgroundColor: 'rgb(var(--ambient-rgb))',
                    boxShadow: '0 0 14px rgba(var(--ambient-rgb), 0.95)',
                  }}
                />
                <span className="text-xs font-extrabold tracking-wide text-[#F3F5F9] group-hover:text-white">
                  GameContainer
                </span>
              </button>

              <nav className="glass-pill flex items-center gap-1 p-1 rounded-full">
                {[
                  { id: 'all', label: 'Semua', count: counts.all },
                  { id: 'recent', label: 'Terakhir', count: counts.recent },
                  { id: 'favorites', label: 'Favorit', count: counts.favorites },
                ].map((nav) => {
                  const active = activePage === 'library' && !selectedGame && viewFilter === nav.id;
                  return (
                    <button
                      key={nav.id}
                      onClick={() => {
                        playHoverTick(uiSoundsEnabled);
                        setSelectedGameId(null);
                        setActivePage('library');
                        setViewFilter(nav.id);
                      }}
                      className={`relative px-3.5 py-1 rounded-full text-xs font-semibold transition ${
                        active ? 'text-[#080A0F]' : 'text-[#A6B0C3] hover:text-[#F3F5F9]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="topNavPill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-full bg-[#F3F5F9] shadow-sm -z-10"
                        />
                      )}
                      {nav.label}
                      {nav.count > 0 && (
                        <span className={`ml-1.5 text-[10px] ${active ? 'text-[#080A0F]/70' : 'text-[#8B98B0]'}`}>
                          {nav.count}
                        </span>
                      )}
                    </button>
                  );
                })}

                <button
                  onClick={() => {
                    playHoverTick(uiSoundsEnabled);
                    setSelectedGameId(null);
                    setActivePage('downloads');
                  }}
                  className={`relative inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold transition ${
                    activePage === 'downloads' && !selectedGame
                      ? 'text-[#080A0F]'
                      : 'text-[#A6B0C3] hover:text-[#F3F5F9]'
                  }`}
                >
                  {activePage === 'downloads' && !selectedGame && (
                    <motion.span
                      layoutId="topNavPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-full bg-[#F3F5F9] shadow-sm -z-10"
                    />
                  )}
                  <DownloadIcon className="w-3.5 h-3.5" />
                  Download
                  {activeDownloads.length > 0 && (
                    <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
                  )}
                </button>
              </nav>
            </div>

            {/* Right: Search Command Button + Clock + Quick Actions + Window Controls */}
            <div className="titlebar-no-drag flex items-center gap-2">
              <button
                onClick={() => setCommandOpen(true)}
                className="glass-pill inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full text-xs text-[#A6B0C3] hover:text-[#F3F5F9] hover:bg-white/12 transition"
                title="Cari Cepat (Ctrl+K)"
              >
                <SearchIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cari game...</span>
                <kbd className="px-1.5 py-0.2 rounded bg-white/10 text-[10px] font-mono text-[#F3F5F9]">
                  Ctrl+K
                </kbd>
              </button>

              <TelemetryPill suspended={isSuspended || anyGameRunning} gamepadConnected={gamepadConnected} />

              <span className="hidden md:inline text-xs font-semibold text-[#A6B0C3] px-1">
                {clock}
              </span>

              {/* + Add Dropdown */}
              <div className="relative">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setAddMenuOpen((o) => !o);
                  }}
                  className="glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-[#F3F5F9] hover:bg-white/14 transition"
                >
                  <PlusIcon className="w-3.5 h-3.5" />
                  Tambah
                </button>

                <AnimatePresence>
                  {addMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={{ duration: 0.14 }}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 mt-2 w-56 rounded-2xl bg-[#10141E]/95 backdrop-blur-xl border border-white/14 shadow-[0_20px_50px_rgba(0,0,0,0.85)] py-1.5 z-50"
                    >
                      <button
                        onClick={handleScanFolder}
                        className="w-full px-4 py-2 text-left text-xs text-[#F3F5F9] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <FolderIcon className="w-3.5 h-3.5 text-[#A78BFA]" />
                        Scan Folder (.exe)
                      </button>
                      <button
                        onClick={handleAddSingleFile}
                        className="w-full px-4 py-2 text-left text-xs text-[#F3F5F9] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <PlusIcon className="w-3.5 h-3.5 text-[#5B9BFF]" />
                        Tambah File (.exe / .lnk / .url)
                      </button>
                      <div className="my-1 border-t border-white/8" />
                      <button
                        onClick={handleImportSteam}
                        className="w-full px-4 py-2 text-left text-xs text-[#66C0F4] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <RefreshIcon className="w-3.5 h-3.5" />
                        Import Steam Library
                      </button>
                      <button
                        onClick={handleImportEpic}
                        className="w-full px-4 py-2 text-left text-xs text-[#E2E8F0] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <RefreshIcon className="w-3.5 h-3.5" />
                        Import Epic Games
                      </button>
                      <button
                        onClick={handleImportRiot}
                        className="w-full px-4 py-2 text-left text-xs text-[#FCA5A5] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <RefreshIcon className="w-3.5 h-3.5" />
                        Import Riot Games
                      </button>
                      <button
                        onClick={handleImportRockstar}
                        className="w-full px-4 py-2 text-left text-xs text-[#FDE68A] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <RefreshIcon className="w-3.5 h-3.5" />
                        Import Rockstar Games
                      </button>
                      <button
                        onClick={() => {
                          setAddMenuOpen(false);
                          setSettingsInitialTab('library');
                          setShowSettings(true);
                        }}
                        className="w-full px-4 py-2 text-left text-xs text-[#7AB0FF] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <GamepadIcon className="w-3.5 h-3.5" />
                        Emulator &amp; Launcher Lainnya...
                      </button>
                      <div className="my-1 border-t border-white/8" />
                      <button
                        onClick={handleRefreshAllMetadata}
                        className="w-full px-4 py-2 text-left text-xs text-[#34D399] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <RefreshIcon className="w-3.5 h-3.5" />
                        Refresh Semua Metadata
                      </button>
                      <button
                        onClick={handlePruneMissing}
                        className="w-full px-4 py-2 text-left text-xs text-[#FCA5A5] hover:bg-white/8 flex items-center gap-2.5"
                      >
                        <CloseIcon className="w-3.5 h-3.5" />
                        Bersihkan Game Terhapus
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <button
                onClick={() => setAiDrawerOpen(true)}
                className="glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-[#C4B5FD] hover:text-white hover:bg-white/14 transition"
                title="AI Companion & Optimasi PC (Ctrl+Shift+A)"
              >
                <SparklesIcon className="w-3.5 h-3.5" />
                AI
              </button>

              <button
                onClick={() => toggleBigPicture(true)}
                className={`glass-pill inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                  gamepadConnected ? 'text-[#7AB0FF] border-[#60A5FA]/40' : 'text-[#F3F5F9] hover:bg-white/14'
                }`}
                title="Masuk Big Picture / Mode Konsol"
              >
                <GamepadIcon className="w-3.5 h-3.5" />
                {gamepadConnected ? 'Controller' : 'Console'}
              </button>

              <button
                onClick={() => setControlCenterOpen(true)}
                className="glass-pill p-1.5 rounded-full text-[#A6B0C3] hover:text-white hover:bg-white/14 transition"
                title="Control Center & Tema"
                aria-label="Control Center"
              >
                <SettingsIcon className="w-4 h-4" />
              </button>

              <div className="w-px h-4 bg-white/12 mx-0.5" />

              <button
                onClick={() => window.api.minimize()}
                className="p-1.5 rounded-full text-[#A6B0C3] hover:text-white hover:bg-white/10"
                aria-label="Minimize"
              >
                <MinimizeIcon />
              </button>
              <button
                onClick={() => window.api.toggleMaximize()}
                className="p-1.5 rounded-full text-[#A6B0C3] hover:text-white hover:bg-white/10"
                aria-label={windowState.isMaximized ? 'Restore' : 'Maximize'}
              >
                <MaximizeIcon />
              </button>
              <button
                onClick={() => window.api.close()}
                className="p-1.5 rounded-full text-[#A6B0C3] hover:text-white hover:bg-[#DC2626]"
                aria-label="Tutup"
              >
                <CloseIcon />
              </button>
            </div>
          </header>
        )}

        {/* Main Immersive Viewport */}
        {(!bigPictureMode || selectedGame) && (
          <main className="relative flex-1 min-h-0 overflow-hidden">
            <AnimatePresence mode="wait">
              {selectedGame ? (
                <GameDetailView
                  key={`detail-${selectedGame.id}`}
                  game={selectedGame}
                  isRunning={Boolean(runningMap[selectedGame.id])}
                  anyGameRunning={anyGameRunning}
                  isSuspended={isSuspended}
                  themePreset={themePreset}
                  ambientPalette={ambientPalette}
                  autoPlayTrailers={autoPlayTrailers}
                  focusedActionIndex={detailActionIndex}
                  showFocusRing={showFocusRings}
                  refreshingMeta={refreshingMeta}
                  onTrailerAudioActive={setChildTrailerAudioActive}
                  onBack={handleBackFromDetail}
                  onLaunch={handleLaunchGame}
                  onToggleFavorite={handleToggleFavorite}
                  onOpenFolder={handleOpenFolder}
                  onEdit={(g) => setEditingGame(g)}
                  onRefreshMetadata={handleRefreshMetadata}
                  onDelete={(g) => {
                    setDeleteFocusIndex(0);
                    setDeleteCandidate(g);
                  }}
                  onOpenOptimizer={(g) => setOptimizerGame(g)}
                  onAskAi={() => setAiDrawerOpen(true)}
                  onToggleAiOverlay={async (g) => {
                    const nextVal = !g.disableAiOverlay;
                    const res = await window.api.saveGame({ ...g, disableAiOverlay: nextVal });
                    if (Array.isArray(res?.games)) setGames(res.games);
                    else if (Array.isArray(res)) setGames(res);
                    showToast(
                      nextVal
                        ? `AI Companion Overlay dimatikan untuk ${g.name}.`
                        : `AI Companion Overlay diaktifkan untuk ${g.name}.`,
                      'info'
                    );
                  }}
                  onToggleLiveStateReader={async (g) => {
                    const wantEnabled = !g.liveStateReaderEnabled;
                    const res = await window.api.setLiveStateReader({
                      gameId: g.id,
                      enabled: wantEnabled,
                    });
                    if (Array.isArray(res?.games)) {
                      setGames(res.games);
                    }
                    if (!res?.ok) {
                      showToast(res?.error || `Baca State dikunci untuk ${g.name}.`, 'error');
                    } else if (wantEnabled) {
                      const warn = res?.verdict?.warnings?.[0];
                      if (res.needsAiAnalysis) {
                        showToast(
                          `Baca State aktif — AI sedang menganalisa struktur state ${g.name}...`,
                          'info'
                        );
                        window.api
                          .analyzeGameState(g.id)
                          .then((aRes) => {
                            if (aRes?.ok && aRes.state?.summaryLine) {
                              showToast(
                                `AI berhasil membaca ${g.name}: ${aRes.state.summaryLine}`,
                                'success'
                              );
                            } else if (aRes?.error) {
                              showToast(aRes.error, 'error');
                            }
                          })
                          .catch(() => {});
                      } else {
                        showToast(
                          warn
                            ? `Baca State AI aktif untuk ${g.name}. Catatan: ${warn}`
                            : res?.initialState?.summaryLine
                              ? `Baca State aktif: ${res.initialState.summaryLine}`
                              : `Baca State AI diaktifkan untuk ${g.name}.`,
                          'success'
                        );
                      }
                    } else {
                      showToast(`Baca State AI dimatikan untuk ${g.name}.`, 'info');
                    }
                    return res?.verdict || null;
                  }}
                />
              ) : activePage === 'downloads' ? (
                <motion.div
                  key="downloads-page"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.22 }}
                  className="h-full pt-14"
                >
                  <DownloadsView
                    settings={settings}
                    downloads={downloads}
                    initialTab={downloadsTab}
                    onDownloadsChange={setDownloads}
                    onLibraryRefresh={(updatedGames) => setGames(updatedGames)}
                    onToast={showToast}
                  />
                </motion.div>
              ) : (
                <motion.div
                  ref={libraryScrollRef}
                  key="library-page"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="relative h-full overflow-y-auto"
                >
                  <div ref={topSentinelRef} aria-hidden="true" className="absolute top-10 h-1 w-px pointer-events-none" />
                  {games.length === 0 ? (
                    /* Zero-State Onboarding */
                    <div className="pt-28 px-8 pb-12 max-w-4xl mx-auto text-center">
                      <div className="w-16 h-16 mx-auto mb-5 rounded-2xl bg-[#5B9BFF]/15 border border-[#5B9BFF]/35 flex items-center justify-center text-[#60A5FA]">
                        <GamepadIcon className="w-8 h-8" />
                      </div>
                      <h1 className="text-3xl font-black tracking-tight text-[#F3F5F9] mb-2">
                        Selamat Datang di GameContainer
                      </h1>
                      <p className="text-sm text-[#A6B0C3] mb-8 max-w-lg mx-auto">
                        Kumpulkan semua game PC Anda dalam satu panggung sinematik dengan trailer HD, logo resmi, &amp; pencahayaan ambient dinamis.
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-left">
                        <button
                          onClick={async () => {
                            await handleImportSteam();
                            await handleImportEpic();
                          }}
                          className="p-6 rounded-2xl bg-[#10141E] hover:bg-[#171D2B] border border-white/10 hover:border-[#66C0F4]/50 transition"
                        >
                          <div className="text-sm font-bold text-[#66C0F4] mb-1.5">
                            Auto-Import Steam &amp; Epic
                          </div>
                          <p className="text-xs text-[#A6B0C3]">
                            Deteksi game terinstal lengkap dengan poster, logo, trailer, &amp; screenshot.
                          </p>
                        </button>

                        <button
                          onClick={handleScanFolder}
                          className="p-6 rounded-2xl bg-[#10141E] hover:bg-[#171D2B] border border-white/10 hover:border-[#A78BFA]/50 transition"
                        >
                          <div className="text-sm font-bold text-[#A78BFA] mb-1.5">
                            Scan Folder Lokal
                          </div>
                          <p className="text-xs text-[#A6B0C3]">
                            Pilih folder kumpulan game `.exe` dengan penamaan folder cerdas otomatis.
                          </p>
                        </button>

                        <button
                          onClick={handleAddSingleFile}
                          className="p-6 rounded-2xl bg-[#10141E] hover:bg-[#171D2B] border border-white/10 hover:border-white/30 transition"
                        >
                          <div className="text-sm font-bold text-[#F3F5F9] mb-1.5">
                            Tambah 1 Game Manual
                          </div>
                          <p className="text-xs text-[#A6B0C3]">
                            Pilih langsung file `.exe`, shortcut `.lnk`, atau `.url` game Anda.
                          </p>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* GPU-COMPOSITED PARALLAX FULL-BLEED LIVING STAGE */}
                      {showLivingStage && (
                        <section className="relative w-full h-[66vh] min-h-[450px] max-h-[600px] overflow-hidden flex items-end">
                          {/* Parallax Background Layers */}
                          <motion.div
                            className="absolute inset-0 will-change-transform"
                            style={{ y: heroParallaxY }}
                          >
                            <TrailerBackdrop
                              game={stageGame}
                              trailerUrl={stageGame.metadata?.trailerUrl || ''}
                              enabled={autoPlayTrailers}
                              prefer1080p
                              muted={trailerMuted}
                              paused={stagePaused}
                              onVideoStateChange={setStageVideoState}
                            />

                            <WebGLAuroraCanvas
                              primaryRgb={ambientPalette.primary}
                              secondaryRgb={ambientPalette.secondary}
                              themePreset={themePreset}
                              paused={stagePaused}
                              className="absolute inset-0"
                            />
                            {themePreset === 'cyber-deck' && (
                              <div className="cyber-grid-overlay absolute inset-0" />
                            )}

                            <div className="cinema-grain absolute inset-0" />
                            <div className="absolute inset-0 bg-gradient-to-t from-[var(--theme-bg)] via-[var(--theme-bg)]/42 to-[#080A0F]/68" />
                            <div className="absolute inset-0 bg-gradient-to-r from-[var(--theme-bg)]/94 via-[var(--theme-bg)]/48 to-transparent" />
                          </motion.div>
                          <div
                            ref={stageSentinelRef}
                            aria-hidden="true"
                            className="absolute bottom-12 h-1 w-px pointer-events-none"
                          />

                          {/* Floating Trailer Controls (Top Right below Header) */}
                          {stageGame.metadata?.trailerUrl && autoPlayTrailers && (
                            <div className="absolute top-18 right-8 z-20 glass-pill inline-flex items-center gap-1.5 px-3 py-1 rounded-full">
                              {stageVideoState.playing && (
                                <span className="inline-flex items-center gap-1.5 text-[10px] font-bold tracking-wider text-[#34D399] px-1">
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse" />
                                  LIVE TRAILER {stageVideoState.height ? `· ${stageVideoState.height}p` : ''}
                                </span>
                              )}
                              <button
                                onClick={() => setTrailerMuted((m) => !m)}
                                className="p-1 rounded-full text-[#F3F5F9] hover:bg-white/14"
                                title={trailerMuted ? 'Nyalakan suara trailer' : 'Bisukan trailer'}
                              >
                                {trailerMuted ? <VolumeOffIcon className="w-3.5 h-3.5" /> : <VolumeOnIcon className="w-3.5 h-3.5" />}
                              </button>
                              <button
                                onClick={() => setTrailerPaused((p) => !p)}
                                className="p-1 rounded-full text-[#F3F5F9] hover:bg-white/14"
                                title={trailerPaused ? 'Putar trailer' : 'Jeda trailer'}
                              >
                                {trailerPaused ? <PlayIcon className="w-3.5 h-3.5" /> : <PauseIcon className="w-3.5 h-3.5" />}
                              </button>
                            </div>
                          )}

                          {/* Choreographed Stage Foreground */}
                          <div className="relative z-10 w-full px-8 pb-20 pt-20 max-w-3xl">
                            <AnimatePresence mode="wait">
                              <motion.div
                                key={stageGame.id}
                                initial={{ opacity: 0, y: 14 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -10 }}
                                transition={{ duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
                              >
                                <div className="flex flex-wrap items-center gap-2.5 mb-3">
                                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold backdrop-blur-md border ${sourceBadgeClasses(stageGame.source)}`}>
                                    {sourceDisplayName(stageGame.source)}
                                  </span>
                                  {runningMap[stageGame.id] && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#34D399]/20 text-[#34D399] border border-[#34D399]/40">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse" />
                                      Sedang Berjalan
                                    </span>
                                  )}
                                  {stageGame.metadata?.rating ? (
                                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FBBF24]/15 text-[#FBBF24] border border-[#FBBF24]/25">
                                      ★ {stageGame.metadata.rating}
                                    </span>
                                  ) : null}
                                  {(stageGame.metadata?.genres || []).slice(0, 3).map((gr) => (
                                    <span key={gr} className="text-xs text-[#A6B0C3]">
                                      • {gr}
                                    </span>
                                  ))}
                                </div>

                                {stageGame.logo && !stageLogoFailed ? (
                                  <img
                                    src={stageGame.logo}
                                    alt={stageGame.name}
                                    onError={() => setStageLogoFailed(true)}
                                    className="max-h-24 max-w-md object-contain object-left mb-3 drop-shadow-[0_14px_34px_rgba(0,0,0,0.95)]"
                                  />
                                ) : (
                                  <h1 className="text-4xl md:text-5xl font-black tracking-tight text-[#F3F5F9] mb-2.5 drop-shadow-[0_8px_28px_rgba(0,0,0,0.85)] line-clamp-2">
                                    {stageGame.name}
                                  </h1>
                                )}

                                <p className="text-xs text-[#A6B0C3] mb-3">
                                  {formatPlaytime(stageGame.playtimeMinutes)} • Terakhir {formatLastPlayed(stageGame.lastPlayedAt)}
                                </p>

                                {stageGame.metadata?.description && (
                                  <p className="text-sm text-[#A6B0C3]/90 line-clamp-2 mb-5 max-w-2xl">
                                    {stageGame.metadata.description}
                                  </p>
                                )}

                                <div className="flex flex-wrap items-center gap-3">
                                  <button
                                    onClick={() => handleLaunchGame(stageGame.id)}
                                    disabled={Boolean(runningMap[stageGame.id])}
                                    style={
                                      runningMap[stageGame.id]
                                        ? undefined
                                        : { boxShadow: '0 10px 34px -6px rgba(var(--ambient-rgb), 0.65)' }
                                    }
                                    className={`inline-flex items-center gap-2.5 px-7 py-2.5 rounded-full text-sm font-bold transition ${
                                      runningMap[stageGame.id]
                                        ? 'bg-[#34D399]/20 text-[#34D399] border border-[#34D399]/40'
                                        : 'bg-[#F3F5F9] hover:bg-white text-[#080A0F] hover:scale-[1.03]'
                                    }`}
                                  >
                                    <PlayIcon className="w-4 h-4" />
                                    {runningMap[stageGame.id] ? 'Sedang Berjalan' : 'Mainkan'}
                                  </button>

                                  <button
                                    onClick={() => handleOpenDetail(stageGame.id)}
                                    className="glass-pill px-5 py-2.5 rounded-full text-xs font-semibold text-[#F3F5F9] hover:bg-white/14 transition"
                                  >
                                    Detail &amp; Galeri
                                  </button>

                                  <button
                                    onClick={() => handleToggleFavorite(stageGame)}
                                    className={`glass-pill p-2.5 rounded-full transition ${
                                      stageGame.favorite ? 'text-[#FBBF24] border-[#FBBF24]/40' : 'text-[#A6B0C3] hover:text-white'
                                    }`}
                                    title="Favoritkan"
                                  >
                                    <StarIcon filled={stageGame.favorite} className="w-4 h-4" />
                                  </button>

                                  <button
                                    onClick={() => setEditingGame(stageGame)}
                                    className="glass-pill p-2.5 rounded-full text-[#A6B0C3] hover:text-white transition"
                                    title="Edit & Cover"
                                  >
                                    <EditIcon className="w-4 h-4" />
                                  </button>
                                </div>
                              </motion.div>
                            </AnimatePresence>
                          </div>
                        </section>
                      )}

                      {/* Horizontal Spotlight Rail ("Lanjutkan & Sorotan") */}
                      {showLivingStage && viewFilter === 'all' && sourceFilter === 'all' && !tagFilter && spotlightRail.length > 1 && (
                        <section className="relative z-20 -mt-12 px-8 mb-9">
                          <div className="flex items-center justify-between mb-3">
                            <h2 className="text-xs font-bold uppercase tracking-widest text-[#A6B0C3]">
                              Sorotan &amp; Lanjutkan Bermain
                            </h2>
                            <div className="flex items-center gap-1.5">
                              <button
                                onClick={() => railRef.current?.scrollBy({ left: -340, behavior: 'smooth' })}
                                className="glass-pill p-1.5 rounded-full text-[#A6B0C3] hover:text-white"
                                aria-label="Geser kiri"
                              >
                                <ChevronLeftIcon className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => railRef.current?.scrollBy({ left: 340, behavior: 'smooth' })}
                                className="glass-pill p-1.5 rounded-full text-[#A6B0C3] hover:text-white"
                                aria-label="Geser kanan"
                              >
                                <ChevronRightIcon className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          <div
                            ref={railRef}
                            className="reflection-floor flex items-center gap-4 overflow-x-auto no-scrollbar py-2 px-1"
                          >
                            {spotlightRail.map((game) => (
                              <div key={`rail-${game.id}`} className="w-36 sm:w-40 shrink-0">
                                <PosterCard3D
                                  game={game}
                                  aspect="2:3"
                                  isRunning={Boolean(runningMap[game.id])}
                                  isFocused={stageGame?.id === game.id}
                                  onHover={() => {
                                    playHoverTick(uiSoundsEnabled);
                                    setStageGameId(game.id);
                                  }}
                                  onClick={() => handleOpenDetail(game.id)}
                                  onQuickPlay={() => handleLaunchGame(game.id)}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    setContextMenu({ game, x: e.clientX, y: e.clientY });
                                  }}
                                />
                              </div>
                            ))}
                          </div>
                        </section>
                      )}

                      {/* Floating Filter Bar + Full 3D Poster Collection */}
                      <div className={`relative z-10 px-8 pb-16 ${showLivingStage ? '' : 'pt-20'}`}>
                        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="glass-pill flex items-center gap-1 p-1 rounded-full">
                              {[
                                { id: 'all', label: 'Semua', count: counts.all },
                                { id: 'steam', label: 'Steam', count: counts.steam, dot: 'bg-[#66C0F4]' },
                                { id: 'epic', label: 'Epic', count: counts.epic, dot: 'bg-[#E2E8F0]' },
                                { id: 'local', label: 'Lokal', count: counts.local, dot: 'bg-[#A78BFA]' },
                                ...(counts.recomp > 0 || sourceFilter === 'recomp'
                                  ? [{ id: 'recomp', label: 'Recomp', count: counts.recomp, dot: 'bg-[#F472B6]' }]
                                  : []),
                                ...(counts.riot > 0 || sourceFilter === 'riot'
                                  ? [{ id: 'riot', label: 'Riot', count: counts.riot, dot: 'bg-[#F87171]' }]
                                  : []),
                                ...(counts.rockstar > 0 || sourceFilter === 'rockstar'
                                  ? [{ id: 'rockstar', label: 'Rockstar', count: counts.rockstar, dot: 'bg-[#FBBF24]' }]
                                  : []),
                                ...(counts.ubisoft > 0 || sourceFilter === 'ubisoft'
                                  ? [{ id: 'ubisoft', label: 'Ubisoft', count: counts.ubisoft, dot: 'bg-[#38BDF8]' }]
                                  : []),
                                ...(counts.gog > 0 || sourceFilter === 'gog'
                                  ? [{ id: 'gog', label: 'GOG', count: counts.gog, dot: 'bg-[#C084FC]' }]
                                  : []),
                                ...(counts.emulator > 0 || sourceFilter === 'emulator'
                                  ? [{ id: 'emulator', label: 'Emulator', count: counts.emulator, dot: 'bg-[#34D399]' }]
                                  : []),
                              ].map((src) => {
                                const active = sourceFilter === src.id;
                                return (
                                  <button
                                    key={src.id}
                                    onClick={() => {
                                      playHoverTick(uiSoundsEnabled);
                                      setSourceFilter(src.id);
                                    }}
                                    className={`relative inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition ${
                                      active ? 'text-[#080A0F]' : 'text-[#A6B0C3] hover:text-[#F3F5F9]'
                                    }`}
                                  >
                                    {active && (
                                      <motion.span
                                        layoutId="sourcePill"
                                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                        className="absolute inset-0 rounded-full bg-[#F3F5F9] -z-10"
                                      />
                                    )}
                                    {src.dot && <span className={`w-1.5 h-1.5 rounded-full ${src.dot}`} />}
                                    {src.label}
                                    <span className={`text-[10px] ${active ? 'text-[#080A0F]/70' : 'text-[#8B98B0]'}`}>
                                      {src.count}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>

                            {smartCollections.map((col) => {
                              const active = collectionFilter === col.id;
                              return (
                                <button
                                  key={col.id}
                                  onClick={() => setCollectionFilter(active ? '' : col.id)}
                                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition border ${
                                    active
                                      ? 'bg-white text-[#080A0F] border-white shadow-sm'
                                      : 'glass-pill text-[#7AB0FF] hover:text-white'
                                  }`}
                                >
                                  {col.label}
                                  <span className={`ml-1 text-[10px] ${active ? 'text-[#080A0F]/70' : 'text-[#8B98B0]'}`}>
                                    {col.count}
                                  </span>
                                </button>
                              );
                            })}

                            {counts.tags.slice(0, 5).map(([tag]) => {
                              const active = tagFilter === tag;
                              return (
                                <button
                                  key={tag}
                                  onClick={() => setTagFilter(active ? '' : tag)}
                                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition border ${
                                    active
                                      ? 'bg-[#5B9BFF]/25 text-[#F3F5F9] border-[#60A5FA]/50'
                                      : 'glass-pill text-[#A6B0C3] hover:text-white'
                                  }`}
                                >
                                  #{tag}
                                </button>
                              );
                            })}
                          </div>

                          {/* Right Utility Controls */}
                          <div className="flex items-center gap-2">
                            <button
                              onClick={handleRefreshAllMetadata}
                              disabled={refreshingAll}
                              className="glass-pill relative inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold text-[#F3F5F9] hover:bg-white/14 transition disabled:opacity-60"
                              title="Ambil cover, logo transparan, trailer HD, & screenshot otomatis"
                            >
                              <RefreshIcon className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin text-[#60A5FA]' : ''}`} />
                              {refreshingAll ? 'Memperbarui...' : 'Refresh Metadata'}
                              {counts.needsRefresh > 0 && !refreshingAll && (
                                <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
                              )}
                            </button>

                            <select
                              value={sortBy}
                              onChange={(e) => setSortBy(e.target.value)}
                              className="glass-pill px-3 py-1.5 rounded-full text-xs text-[#F3F5F9] focus:outline-none bg-[#10141E]"
                            >
                              <option value="lastPlayed">Terakhir Dimainkan</option>
                              <option value="name">Nama (A–Z)</option>
                              <option value="playtime">Playtime Terbanyak</option>
                              <option value="rating">Rating Tertinggi</option>
                              <option value="addedAt">Terbaru Ditambahkan</option>
                            </select>

                            <div className="glass-pill flex rounded-full p-0.5">
                              {['2:3', '16:9'].map((asp) => (
                                <button
                                  key={asp}
                                  onClick={() => setCardAspect(asp)}
                                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
                                    cardAspect === asp ? 'bg-[#F3F5F9] text-[#080A0F]' : 'text-[#8B98B0] hover:text-white'
                                  }`}
                                >
                                  {asp}
                                </button>
                              ))}
                            </div>

                            <div className="glass-pill flex rounded-full p-0.5" title="Ukuran Grid">
                              {[
                                { id: 'compact', label: 'S' },
                                { id: 'comfortable', label: 'M' },
                                { id: 'large', label: 'L' },
                              ].map((d) => (
                                <button
                                  key={d.id}
                                  onClick={() => setDensity(d.id)}
                                  className={`px-2 py-1 rounded-full text-[11px] font-semibold transition ${
                                    density === d.id ? 'bg-[#F3F5F9] text-[#080A0F]' : 'text-[#8B98B0] hover:text-white'
                                  }`}
                                >
                                  {d.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {filteredGames.length === 0 ? (
                          <div className="py-20 text-center text-sm text-[#8B98B0]">
                            Tidak ada game yang cocok dengan filter atau pencarian saat ini.
                          </div>
                        ) : (
                          <div ref={gridRef} className={`grid ${gridColsClass} gap-4`}>
                            {filteredGames.map((game, idx) => (
                              <PosterCard3D
                                key={game.id}
                                layoutId={`poster-${game.id}`}
                                ref={(el) => {
                                  cardRefs.current[idx] = el;
                                }}
                                game={game}
                                aspect={cardAspect}
                                isRunning={Boolean(runningMap[game.id])}
                                isFocused={showFocusRings && idx === focusedGridIndex}
                                onHover={() => {
                                  if (focusedGridIndex !== idx) {
                                    playHoverTick(uiSoundsEnabled);
                                    setFocusedGridIndex(idx);
                                  }
                                }}
                                onClick={() => handleOpenDetail(game.id)}
                                onQuickPlay={() => handleLaunchGame(game.id)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  setContextMenu({ game, x: e.clientX, y: e.clientY });
                                }}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </main>
        )}

        {/* Big Picture Mode (Cinematic Console Showcase) */}
        <AnimatePresence>
          {bigPictureMode && !selectedGame && (
            <BigPictureView
              games={filteredGames}
              categories={bigPictureCategories}
              activeCategory={bigPictureCat}
              focusedIndex={focusedGridIndex}
              runningMap={runningMap}
              anyGameRunning={anyGameRunning}
              isSuspended={isSuspended}
              themePreset={themePreset}
              gamepadConnected={gamepadConnected}
              glyphFamily={glyphFamily}
              ambientPalette={ambientPalette}
              autoPlayTrailers={autoPlayTrailers}
              onEnsureTrailer={handleEnsureTrailer}
              onTrailerAudioActive={setChildTrailerAudioActive}
              onSelectCategory={(cat) => {
                setBigPictureCat(cat);
                setFocusedGridIndex(0);
              }}
              onFocusIndex={(idx) => setFocusedGridIndex(idx)}
              onLaunch={handleLaunchGame}
              onOpenDetail={handleOpenDetail}
              onToggleFavorite={handleToggleFavorite}
              onOpenControlCenter={() => setControlCenterOpen(true)}
              onOpenAi={() => setAiDrawerOpen(true)}
              onExitBigPicture={() => toggleBigPicture(false)}
            />
          )}
        </AnimatePresence>

        {/* Desktop & Console Detail Controller HUD */}
        {(!bigPictureMode || selectedGame) && !editingGame && !showSettings && !deleteCandidate && !commandOpen && (
          <ControllerHud
            visible={inputMode === 'gamepad'}
            glyphFamily={glyphFamily}
            hints={
              selectedGame
                ? [
                    { key: 'confirm', label: 'Eksekusi' },
                    { key: 'quickPlay', label: 'Favorit' },
                    { key: 'secondary', label: 'Edit' },
                    { key: 'back', label: 'Kembali' },
                  ]
                : [
                    { key: 'confirm', label: 'Detail' },
                    { key: 'quickPlay', label: 'Mainkan' },
                    { key: 'bumpers', label: 'Filter' },
                    { key: 'view', label: 'Console' },
                    { key: 'menu', label: 'Settings' },
                  ]
            }
          />
        )}

        {/* Context Menu */}
        {contextMenu && (
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              top: Math.min(contextMenu.y, window.innerHeight - 190),
              left: Math.min(contextMenu.x, window.innerWidth - 210),
            }}
            className="fixed z-50 w-52 rounded-2xl bg-[#10141E]/95 backdrop-blur-xl border border-white/14 shadow-[0_20px_50px_rgba(0,0,0,0.88)] py-1.5"
          >
            <button
              onClick={() => {
                const g = contextMenu.game;
                setContextMenu(null);
                handleLaunchGame(g.id);
              }}
              className="w-full px-4 py-2 text-left text-xs font-semibold text-[#F3F5F9] hover:bg-white/8"
            >
              ▶ Mainkan Game
            </button>
            <button
              onClick={() => {
                const g = contextMenu.game;
                setContextMenu(null);
                handleToggleFavorite(g);
              }}
              className="w-full px-4 py-2 text-left text-xs text-[#F3F5F9] hover:bg-white/8"
            >
              {contextMenu.game.favorite ? '☆ Hapus dari Favorit' : '★ Tandai Favorit'}
            </button>
            <button
              onClick={() => {
                const g = contextMenu.game;
                setContextMenu(null);
                handleOpenFolder(g.id);
              }}
              className="w-full px-4 py-2 text-left text-xs text-[#F3F5F9] hover:bg-white/8"
            >
              📂 Buka Folder Instalasi
            </button>
            <button
              onClick={() => {
                const g = contextMenu.game;
                setContextMenu(null);
                setEditingGame(g);
              }}
              className="w-full px-4 py-2 text-left text-xs text-[#F3F5F9] hover:bg-white/8"
            >
              ✏️ Edit &amp; Cover
            </button>
            <div className="my-1 border-t border-white/8" />
            <button
              onClick={() => {
                const g = contextMenu.game;
                setContextMenu(null);
                setDeleteFocusIndex(0);
                setDeleteCandidate(g);
              }}
              className="w-full px-4 py-2 text-left text-xs text-[#F87171] hover:bg-[#DC2626]/15"
            >
              🗑️ Hapus dari Library
            </button>
          </div>
        )}

        {/* Spotlight / Raycast-Style Command Search */}
        <CommandSearchModal
          open={commandOpen}
          games={games}
          runningMap={runningMap}
          onClose={() => setCommandOpen(false)}
          onSelectDetail={handleOpenDetail}
          onLaunch={handleLaunchGame}
        />

        {/* Cinematic Console Launch Overlay */}
        <LaunchOverlay game={launchingGame} />

        {/* Cinematic Scanning / Metadata Loading Screen */}
        <ScanLoadingOverlay
          progress={importProgress && !scanOverlayMinimized ? importProgress : null}
          onMinimize={() => setScanOverlayMinimized(true)}
        />

        {/* Quick-Access Console Control Center Overlay */}
        <ControlCenterOverlay
          open={controlCenterOpen}
          settings={settings}
          runningGames={runningGames}
          bigPictureMode={bigPictureMode}
          gamepadConnected={gamepadConnected}
          onClose={() => setControlCenterOpen(false)}
          onUpdateSettings={async (patch) => {
            const saved = await window.api.saveSettings(patch);
            setSettings(saved);
          }}
          onStartAttractMode={() => setAttractModeOpen(true)}
          onToggleBigPicture={(next) => toggleBigPicture(next)}
          onOpenSettings={() => {
            setSettingsInitialTab('general');
            setShowSettings(true);
          }}
          onOpenAiCompanion={() => setAiDrawerOpen(true)}
          onQuickCaptureAi={async () => {
            const cap = await window.api.aiCaptureScreen();
            if (cap?.ok) setAiInitialCapture(cap);
            setAiDrawerOpen(true);
          }}
        />

        {/* AI Companion Slide-Over Drawer */}
        <AiCompanionDrawer
          open={aiDrawerOpen}
          activeGame={runningGames[0] || null}
          selectedGame={selectedGame || (bigPictureMode ? filteredGames[focusedGridIndex] || null : null)}
          games={games}
          settings={settings}
          initialCapture={aiInitialCapture}
          initialPrompt={aiInitialPrompt}
          onConsumeInitial={() => {
            setAiInitialCapture(null);
            setAiInitialPrompt('');
          }}
          onClose={() => setAiDrawerOpen(false)}
          onOpenSettingsAi={() => {
            setAiDrawerOpen(false);
            setSettingsInitialTab('ai');
            setShowSettings(true);
          }}
          onOpenOptimizer={(g) => setOptimizerGame(g)}
          onGamesUpdated={(updated) => setGames(updated)}
          onSettingsUpdated={(updated) => setSettings(updated)}
          onLaunchGame={(id) => {
            setAiDrawerOpen(false);
            handleLaunchGame(id);
          }}
          onSelectDetail={(id) => {
            setAiDrawerOpen(false);
            handleOpenDetail(id);
          }}
          onToast={showToast}
        />

        {/* Smart PC Game Optimizer Modal */}
        {optimizerGame && (
          <GameOptimizerModal
            game={optimizerGame}
            onClose={() => setOptimizerGame(null)}
            onAskAiOptimize={(_g, prompt) => {
              setAiInitialPrompt(prompt);
              setAiDrawerOpen(true);
            }}
            onToast={showToast}
          />
        )}

        {/* Idle Cinema Attract Mode Overlay */}
        <AttractModeOverlay
          open={attractModeOpen}
          games={games}
          themePreset={themePreset}
          onWake={() => setAttractModeOpen(false)}
        />

        {/* Edit Modal */}
        {editingGame && (
          <EditGameModal
            game={editingGame}
            onClose={() => setEditingGame(null)}
            onSave={handleSaveGame}
            onOpenSettings={() => {
              setEditingGame(null);
              setShowSettings(true);
            }}
          />
        )}

        {/* Settings Modal */}
        {showSettings && (
          <SettingsModal
            settings={settings}
            initialTab={settingsInitialTab}
            onClose={() => {
              setShowSettings(false);
              setSettingsInitialTab('general');
            }}
            onSaveSettings={handleSaveSettings}
            onImportSteam={handleImportSteam}
            onImportEpic={handleImportEpic}
            onImportRiot={handleImportRiot}
            onImportRockstar={handleImportRockstar}
            onImportUbisoft={handleImportUbisoft}
            onImportGog={handleImportGog}
            onScanEmulator={handleScanEmulator}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
          />
        )}

        {/* Delete Confirmation Modal */}
        {deleteCandidate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-[#10141E] border border-white/14 p-6 shadow-2xl">
              <h3 className="text-base font-bold text-[#F3F5F9] mb-2">Hapus Game dari Library?</h3>
              <p className="text-xs text-[#A6B0C3] mb-5">
                &ldquo;{deleteCandidate.name}&rdquo; akan dihapus dari daftar GameContainer. File game asli di disk Anda tidak akan disentuh.
              </p>
              <div className="flex justify-end gap-2.5">
                <button
                  onClick={() => setDeleteCandidate(null)}
                  className={`px-4 py-2 rounded-xl bg-[#171D2B] hover:bg-[#20283B] border border-white/12 text-xs font-semibold text-[#F3F5F9] ${
                    showFocusRings && deleteFocusIndex === 0 ? 'gp-focus' : ''
                  }`}
                >
                  Batal
                </button>
                <button
                  onClick={handleConfirmDelete}
                  className={`px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-xs font-bold text-white ${
                    showFocusRings && deleteFocusIndex === 1 ? 'gp-focus' : ''
                  }`}
                >
                  Hapus
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Active Running Session Pill */}
        {runningGames.length > 0 && !bigPictureMode && (
          <div className="glass-pill fixed bottom-4 left-6 z-30 flex items-center gap-2 px-3.5 py-2 rounded-full border-[#34D399]/40 shadow-lg text-xs">
            <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
            <span className="font-semibold text-[#34D399]">Playing:</span>
            <span className="text-[#F3F5F9] truncate max-w-44">{runningGames[0].name}</span>
          </div>
        )}

        {/* Active Download Pill */}
        {!bigPictureMode &&
          activePage !== 'downloads' &&
          !importProgress &&
          activeDownloads.length > 0 && (() => {
            const activeDl = activeDownloads[0];
            return (
              <button
                onClick={() => {
                  setSelectedGameId(null);
                  setDownloadsTab('queue');
                  setActivePage('downloads');
                }}
                className="glass-pill fixed bottom-4 right-6 z-40 flex items-center gap-3 px-4 py-2.5 rounded-2xl hover:bg-white/12 border-[#60A5FA]/40 shadow-xl text-xs text-left transition"
              >
                <DownloadIcon className="w-4 h-4 text-[#60A5FA] animate-bounce" />
                <div>
                  <div className="font-semibold text-[#F3F5F9] truncate max-w-48">
                    {activeDl.status === 'extracting' ? `Ekstrak: ${activeDl.title}` : activeDl.title}
                  </div>
                  <div className="text-[#A6B0C3]">{activeDl.percent || 0}% • Klik untuk lihat antrean</div>
                </div>
              </button>
            );
          })()}

        {/* Minimized Background Scan / Import Progress Pill */}
        {importProgress && scanOverlayMinimized && (
          <button
            type="button"
            onClick={() => setScanOverlayMinimized(false)}
            className="glass-pill fixed bottom-4 right-6 z-50 flex items-center gap-3 px-4 py-2.5 rounded-2xl hover:bg-white/12 border-[#60A5FA]/40 shadow-xl text-xs text-left transition"
          >
            <RefreshIcon className="w-4 h-4 text-[#60A5FA] animate-spin" />
            <div>
              <div className="font-semibold text-[#F3F5F9]">
                {importProgress.total > 0
                  ? `Memproses (${importProgress.current}/${importProgress.total})`
                  : 'Memindai Folder...'}
              </div>
              <div className="text-[#A6B0C3] truncate max-w-60">
                {importProgress.label ? `${importProgress.label} • ` : ''}Klik untuk tampilkan layar penuh
              </div>
            </div>
          </button>
        )}

        {/* Toast Notification */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className={`fixed top-16 right-6 z-50 px-4 py-2.5 rounded-2xl backdrop-blur-xl border shadow-xl text-xs font-medium ${
                toast.type === 'error'
                  ? 'bg-[#2A1519]/90 border-[#F87171]/40 text-[#FCA5A5]'
                  : toast.type === 'success'
                    ? 'bg-[#10241D]/90 border-[#34D399]/40 text-[#6EE7B7]'
                    : 'bg-[#10141E]/90 border-white/14 text-[#F3F5F9]'
              }`}
            >
              {toast.message}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
