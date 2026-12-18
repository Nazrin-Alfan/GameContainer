import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  EditIcon,
  FolderIcon,
  GamepadIcon,
  MapIcon,
  MaximizeIcon,
  MinimizeIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SettingsIcon,
  SlidersIcon,
  SparklesIcon,
  StarIcon,
  VolumeOffIcon,
  VolumeOnIcon,
} from './components/Icons.jsx';
import { GameDetailView } from './components/GameDetailView.jsx';
import { GameCover } from './components/GameCover.jsx';
import { CollectorCase3D } from './components/CollectorCase3D.jsx';
import { KineticImpactSparks } from './components/KineticImpactSparks.jsx';
import { InteractiveMapPanel } from './components/InteractiveMapPanel.jsx';
import { EditGameModal } from './components/EditGameModal.jsx';
import { SettingsModal } from './components/SettingsModal.jsx';
import { BigPictureView } from './components/BigPictureView.jsx';
import { AnchoredBottomHud, ControllerHud } from './components/ControllerHud.jsx';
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
import { DownloadsView } from './components/DownloadsView.jsx';
import { triggerHaptic, useGamepad } from './hooks/useGamepad.js';
import { findNextSpatialTarget } from './hooks/useSpatialNav.js';
import { usePowerSuspend } from './hooks/usePowerSuspend.js';
import { extractAmbientPalette } from './utils/ambientColor.js';
import { buildSmartCollections, filterByCollection } from './utils/collections.js';
import {
  playBackTick,
  playConfirmChime,
  playEdgeThud,
  playHoverTick,
  playLaunchPulse,
  playStageLock,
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
import logoUnrendered from './assets/unrendered/logo/logo-unrendered.png';
import logoSubHead from './assets/unrendered/logo/logo-sub-head.png';

const BIG_PICTURE_CATS = ['all', 'recent', 'favorites', 'steam', 'epic', 'local'];

export default function App() {
  const [games, setGames] = useState([]);
  const [settings, setSettings] = useState({
    rawgApiKey: '',
    steamGridDbApiKey: '',
    googleApiKey: '',
    googleCx: '',
    aiEnabled: false,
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
    autoCheckUpdates: true,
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
      minimap: false,
    },
    gameBarHudOpacity: 85,
    gameBarHudClickThrough: true,
    gameBarHudPosition: 'top-left',
    themePreset: 'unrendered',
    inGameCapsuleMode: 'stealth',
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
  const [stageNavDir, setStageNavDir] = useState(1);
  const [stageWipeSeq, setStageWipeSeq] = useState(0);
  const [stageSparkSeq, setStageSparkSeq] = useState(0);
  const prevStageIdxRef = useRef(0);
  const prevStageIdRef = useRef('');
  const [detailActionIndex, setDetailActionIndex] = useState(0);
  const [deleteFocusIndex, setDeleteFocusIndex] = useState(0);
  const [bigPictureMode, setBigPictureMode] = useState(false);
  const [bigPictureCat, setBigPictureCat] = useState('all');

  const [editingGame, setEditingGame] = useState(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState('general');
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandLetter, setCommandLetter] = useState('');
  const [deleteCandidate, setDeleteCandidate] = useState(null);
  const [launchingGame, setLaunchingGame] = useState(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [moreStoreOpen, setMoreStoreOpen] = useState(false);
  const [dwellingGameId, setDwellingGameId] = useState(null);
  const [contextMenu, setContextMenu] = useState(null);
  const [refreshingMeta, setRefreshingMeta] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [importProgress, setImportProgress] = useState(null);
  const [scanOverlayMinimized, setScanOverlayMinimized] = useState(false);
  const [toast, setToast] = useState(null);
  const [updaterState, setUpdaterState] = useState(null);
  const [dismissedUpdateVersion, setDismissedUpdateVersion] = useState('');
  const [activeDecompJob, setActiveDecompJob] = useState(null);
  const [decompSetupModal, setDecompSetupModal] = useState(null);
  const [decompModalHidden, setDecompModalHidden] = useState(false);
  const [decompClockTick, setDecompClockTick] = useState(0);

  // Trailer, Attract Mode, Workbench & GPU Scroll Parallax
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerPaused, setTrailerPaused] = useState(false);
  const [stageVideoState, setStageVideoState] = useState({ ready: false, playing: false, height: 0 });
  const [childTrailerAudioActive, setChildTrailerAudioActive] = useState(false);
  const [stageInView, setStageInView] = useState(true);
  const [controlCenterOpen, setControlCenterOpen] = useState(false);
  const [attractModeOpen, setAttractModeOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiInitialCapture, setAiInitialCapture] = useState(null);
  const [aiInitialPrompt, setAiInitialPrompt] = useState('');
  const [aiInitialDocumentMode, setAiInitialDocumentMode] = useState('');
  const [crashReportsByGame, setCrashReportsByGame] = useState({});
  const [openMapSignal, setOpenMapSignal] = useState(0);
  const [fallbackMapOpen, setFallbackMapOpen] = useState(false);
  const [mapExpandedModal, setMapExpandedModal] = useState(false);
  const [workbenchMode, setWorkbenchMode] = useState('docked'); // 'docked' | 'floating'
  const [workbenchPanel, setWorkbenchPanel] = useState('map'); // 'ai' | 'map'
  const aiEnabled = Boolean(settings?.aiEnabled);
  const aiEnabledRef = useRef(aiEnabled);
  useEffect(() => {
    aiEnabledRef.current = aiEnabled;
    if (!aiEnabled) {
      setAiDrawerOpen(false);
      setWorkbenchPanel((prev) => (prev === 'ai' ? 'map' : prev));
    }
  }, [aiEnabled]);
  const [workbenchWidth, setWorkbenchWidth] = useState(424);
  const [isWideDesktop, setIsWideDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1280 : true
  );
  const [optimizerGame, setOptimizerGame] = useState(null);
  const [clock, setClock] = useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );

  // 3-Color Dynamic Ambient Palette (Harmonized UNRENDERED default)
  const [ambientPalette, setAmbientPalette] = useState({
    primary: '216, 255, 61',
    secondary: '136, 76, 250',
    glow: '216, 255, 61',
    luminance: 0.48,
  });

  const libraryScrollRef = useRef(null);
  const headerRef = useRef(null);
  const scrollIdleTimerRef = useRef(null);
  const topSentinelRef = useRef(null);
  const stageSentinelRef = useRef(null);
  const gridRef = useRef(null);
  const railRef = useRef(null);
  const cardRefs = useRef([]);
  const toastTimerRef = useRef(null);
  const dwellTimerRef = useRef(null);
  const skipLaunchRef = useRef(null);
  const resizingWorkbenchRef = useRef(false);
  const triedTrailersRef = useRef(new Set());
  const activePageRef = useRef(activePage);
  const decompModalHiddenRef = useRef(decompModalHidden);
  const lastNotifiedDecompJobRef = useRef('');

  useEffect(() => {
    activePageRef.current = activePage;
  }, [activePage]);

  useEffect(() => {
    decompModalHiddenRef.current = decompModalHidden;
  }, [decompModalHidden]);

  useEffect(() => {
    if (activeDecompJob?.status !== 'running') return undefined;
    const t = setInterval(() => setDecompClockTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [activeDecompJob?.status]);

  const uiSoundsEnabled = settings.uiSounds !== false;
  const autoPlayTrailers = settings.autoPlayTrailers !== false;
  const themePreset = settings.themePreset || 'unrendered';
  const ambientSoundEnabled = settings.ambientSoundscape !== false;
  const hapticsEnabled = settings.gamepadHaptics !== false;

  useEffect(() => {
    document.documentElement.dataset.theme = themePreset;
  }, [themePreset]);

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

    const unsubWin = window.api.onWindowStateChanged((st) => {
      setWindowState(st);
      if (st?.leftFullScreen) {
        setBigPictureMode((prev) => (prev ? false : prev));
      }
    });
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
      if (payload?.openBigPicture === true) {
        setBigPictureMode(true);
      } else if (payload?.openBigPicture === false) {
        setBigPictureMode(false);
      }
    });

    const unsubAiCap = window.api.onAiQuickCapture?.((capture) => {
      if (!aiEnabledRef.current) return;
      setControlCenterOpen(false);
      setAttractModeOpen(false);
      if (capture?.ok && capture?.base64) {
        setAiInitialCapture(capture);
      }
      if (capture?.initialPrompt) {
        setAiInitialPrompt(capture.initialPrompt);
      }
      setAiInitialDocumentMode(capture?.documentMode || '');
      setAiDrawerOpen(true);
    });

    const unsubCrash = window.api.onGameCrashDetected?.((report) => {
      if (!report?.gameId) return;
      setCrashReportsByGame((prev) => ({
        ...prev,
        [report.gameId]: report,
      }));
      showToast(
        aiEnabledRef.current
          ? `Crash Doctor: ${report.gameName || 'Game'} berhenti tak terduga. Buka detail game untuk diagnosa AI.`
          : `Crash Doctor: ${report.gameName || 'Game'} berhenti tak terduga. Buka detail game untuk melihat log.`,
        'error'
      );
    });

    const unsubSettingsTab = window.api.onOpenSettingsTab?.((targetTab) => {
      setAiDrawerOpen(false);
      setOptimizerGame(null);
      setSettingsInitialTab(targetTab || 'ai');
      setShowSettings(true);
    });

    const unsubOpenMap = window.api.onOpenInteractiveMap?.((payload) => {
      setControlCenterOpen(false);
      setAttractModeOpen(false);
      setWorkbenchPanel('map');
      if (payload?.gameId) {
        setSelectedGameId(payload.gameId);
        if (isWideDesktop && workbenchMode === 'docked') {
          setFallbackMapOpen(true);
        } else {
          setOpenMapSignal((n) => n + 1);
        }
      } else {
        setFallbackMapOpen(true);
      }
    });

    window.api.updaterGetState?.().then((st) => {
      if (mounted && st) setUpdaterState(st);
    }).catch(() => {});
    const unsubUpdater = window.api.onUpdaterStateChanged?.((next) => {
      if (next) setUpdaterState(next);
    });

    window.api.getActiveDecompJob?.().then((job) => {
      if (mounted && job) setActiveDecompJob(job);
    }).catch(() => {});
    const unsubDecomp = window.api.onDecompSetupProgress?.((job) => {
      if (!job) return;
      setActiveDecompJob(job);
      if (job.jobId) {
        setDecompSetupModal((prev) => {
          if (!prev) return prev;
          const isMainInstall = prev.activeJobId && prev.activeJobId === job.jobId;
          const isAiBatch = prev.aiJobId && prev.aiJobId === job.jobId;
          if (!isMainInstall && !isAiBatch) return prev;
          const next = { ...prev };
          if (job.actionResults && Object.keys(job.actionResults).length > 0) {
            next.aiActionResults = job.actionResults;
          }
          if (job.status === 'done') {
            if (isMainInstall) {
              next.installing = false;
              next.activeJobId = '';
              if (job.installDir) next.installedDir = job.installDir;
            }
            if (isAiBatch) {
              next.aiPhase = 'done';
              next.aiJobId = '';
              next.aiError = '';
            }
          } else if (job.status === 'extracted') {
            if (isMainInstall) {
              next.installing = false;
              next.activeJobId = '';
              if (job.installDir) next.installedDir = job.installDir;
            }
          } else if (job.status === 'error' || job.status === 'canceled') {
            const canceled = job.status === 'canceled';
            if (isMainInstall) {
              next.installing = false;
              next.activeJobId = '';
              next.installError = canceled ? 'Instalasi dibatalkan.' : job.error || next.installError;
            }
            if (isAiBatch) {
              next.aiPhase = canceled ? 'ready' : 'error';
              next.aiJobId = '';
              next.aiError = canceled ? 'Dibatalkan oleh pengguna.' : job.error || next.aiError;
            }
          }
          return next;
        });
      }

      if (
        (job.status === 'done' || job.status === 'error') &&
        (decompModalHiddenRef.current || activePageRef.current !== 'downloads')
      ) {
        const key = `${job.jobId || 'job'}:${job.status}`;
        if (lastNotifiedDecompJobRef.current !== key) {
          lastNotifiedDecompJobRef.current = key;
          if (job.status === 'done') {
            showToast(`${job.title || 'Port'} selesai di-setup & siap dimainkan!`, 'success');
          } else {
            showToast(`Setup ${job.title || 'Port'} gagal: ${job.error || 'Error'}`, 'error');
          }
        }
      }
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
      unsubCrash?.();
      unsubSettingsTab?.();
      unsubOpenMap?.();
      unsubUpdater?.();
      unsubDecomp?.();
    };
  }, [showToast]);

  useEffect(() => {
    const onResize = () => setIsWideDesktop(window.innerWidth >= 1280);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Close menus on outside click
  useEffect(() => {
    if (!contextMenu && !addMenuOpen && !filterPopoverOpen && !moreStoreOpen) return undefined;
    const close = () => {
      setContextMenu(null);
      setAddMenuOpen(false);
      setFilterPopoverOpen(false);
      setMoreStoreOpen(false);
    };
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [contextMenu, addMenuOpen, filterPopoverOpen, moreStoreOpen]);

  // Resizable Docked Split-Pane Workbench drag handler
  useEffect(() => {
    const onMove = (e) => {
      if (!resizingWorkbenchRef.current) return;
      const next = Math.max(360, Math.min(580, window.innerWidth - e.clientX - 10));
      setWorkbenchWidth(next);
    };
    const onUp = () => {
      resizingWorkbenchRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  // Cleanup hover dwell timer
  useEffect(() => {
    return () => {
      if (dwellTimerRef.current) clearTimeout(dwellTimerRef.current);
    };
  }, []);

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

  // Non-duplicating "// 01 LANJUTKAN SESI" active/in-progress deck
  const activeSessionDeck = useMemo(() => {
    if (games.length === 0) return [];
    const withProgress = games.filter(
      (g) => Boolean(runningMap[g.id]) || (g.playtimeMinutes || 0) > 0 || Boolean(g.lastPlayedAt)
    );
    const sorted = [...withProgress].sort((a, b) => {
      const aRun = runningMap[a.id] ? 1 : 0;
      const bRun = runningMap[b.id] ? 1 : 0;
      if (bRun !== aRun) return bRun - aRun;
      const ta = a.lastPlayedAt ? new Date(a.lastPlayedAt).getTime() : 0;
      const tb = b.lastPlayedAt ? new Date(b.lastPlayedAt).getTime() : 0;
      if (tb !== ta) return tb - ta;
      return (b.playtimeMinutes || 0) - (a.playtimeMinutes || 0);
    });
    return sorted.slice(0, 6);
  }, [games, runningMap]);

  // Spotlight fallback list for initial hero stage
  const spotlightRail = useMemo(() => {
    if (activeSessionDeck.length > 0) return activeSessionDeck;
    if (games.length === 0) return [];
    return [...games].sort((a, b) => (b.metadata?.rating || 0) - (a.metadata?.rating || 0)).slice(0, 6);
  }, [activeSessionDeck, games]);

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

  // Hydrate initial hero stage when library loads or current stage game disappears
  useEffect(() => {
    if (!stageGameId && fallbackHeroGame?.id) {
      setStageGameId(fallbackHeroGame.id);
    }
  }, [stageGameId, fallbackHeroGame?.id]);

  useEffect(
    () => () => {
      if (dwellTimerRef.current) clearTimeout(dwellTimerRef.current);
    },
    []
  );

  const focusedGridIndexRef = useRef(focusedGridIndex);
  focusedGridIndexRef.current = focusedGridIndex;
  const stageGameIdRef = useRef(stageGameId);
  stageGameIdRef.current = stageGameId;

  // Intentional 420ms Hover-Dwell for Living Hero Stage (fast sweeps only tilt cards)
  const handleCardHoverStart = useCallback(
    (game, idx) => {
      if (focusedGridIndexRef.current !== idx) {
        playHoverTick(uiSoundsEnabled);
        setFocusedGridIndex(idx);
      }
      if (!game?.id) return;
      if (dwellTimerRef.current) clearTimeout(dwellTimerRef.current);
      if (stageGameIdRef.current === game.id) {
        setDwellingGameId(null);
        return;
      }
      setDwellingGameId(game.id);
      dwellTimerRef.current = setTimeout(() => {
        setStageGameId(game.id);
        setDwellingGameId(null);
        playStageLock(uiSoundsEnabled);
        dwellTimerRef.current = null;
      }, 420);
    },
    [uiSoundsEnabled]
  );

  const handleCardHoverLeave = useCallback((gameId) => {
    if (dwellTimerRef.current) {
      clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
    setDwellingGameId((prev) => (prev === gameId ? null : prev));
  }, []);

  const registerCardRef = useCallback((idx, el) => {
    cardRefs.current[idx] = el;
  }, []);

  const handleCardContextMenu = useCallback((e, game) => {
    e.preventDefault();
    setContextMenu({ game, x: e.clientX, y: e.clientY });
  }, []);

  const stageGame = useMemo(
    () => games.find((g) => g.id === stageGameId) || fallbackHeroGame || focusedGame || null,
    [games, stageGameId, fallbackHeroGame, focusedGame]
  );

  useEffect(() => {
    setStageLogoFailed(false);
    setTrailerPaused(false);
    const nextId = stageGame?.id || '';
    const nextIdx = nextId ? games.findIndex((g) => g.id === nextId) : 0;
    if (nextId && prevStageIdRef.current && nextId !== prevStageIdRef.current) {
      setStageNavDir(nextIdx >= prevStageIdxRef.current ? 1 : -1);
      setStageWipeSeq((n) => n + 1);
      setStageSparkSeq((n) => n + 1);
    }
    prevStageIdxRef.current = nextIdx >= 0 ? nextIdx : 0;
    prevStageIdRef.current = nextId;
  }, [stageGame?.id, stageGame?.logo, games]);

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

  const handleSkipLaunch = useCallback(() => {
    if (skipLaunchRef.current) {
      skipLaunchRef.current();
      skipLaunchRef.current = null;
    }
  }, []);

  // Actions
  const handleLaunchGame = useCallback(
    async (gameId) => {
      const target = games.find((g) => g.id === gameId);
      if (!target || launchingGame || runningMap[gameId]) return;

      playLaunchPulse(uiSoundsEnabled);
      triggerHaptic('tick', hapticsEnabled);
      setLaunchingGame(target);

      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          skipLaunchRef.current = null;
          resolve();
        }, 850);
        skipLaunchRef.current = () => {
          clearTimeout(timer);
          resolve();
        };
      });

      triggerHaptic('launch', hapticsEnabled);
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
  const handleImportDecompBuddy = useCallback(
    () => runSourceImport('Decomp Buddy', window.api.importDecompBuddy),
    [runSourceImport]
  );

  const handleImportAllLaunchers = useCallback(async () => {
    setAddMenuOpen(false);
    const tasks = [
      window.api.importSteam,
      window.api.importEpic,
      window.api.importRiot,
      window.api.importRockstar,
      window.api.importUbisoft,
      window.api.importGog,
      window.api.importDecompBuddy,
    ].filter((fn) => typeof fn === 'function');

    let totalAdded = 0;
    let totalSkipped = 0;
    let scannedSources = 0;
    let latestGames = null;

    for (const apiFn of tasks) {
      try {
        const res = await apiFn();
        if (Array.isArray(res?.games)) latestGames = res.games;
        totalAdded += Number(res?.addedCount || 0);
        totalSkipped += Number(res?.skippedCount || 0);
        scannedSources += 1;
      } catch {
        // Lewati sumber yang gagal agar launcher lain tetap terpindai
      }
    }

    if (latestGames) setGames(latestGames);
    showToast(
      `Auto-Scan Semua Launcher: ${totalAdded} game baru (${totalSkipped} sudah ada dari ${scannedSources} sumber).`,
      totalAdded > 0 ? 'success' : 'info'
    );
  }, [showToast]);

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

  const runModalGamepadAction = useCallback(
    (modalRootId, action, { onClose, allowTabs = false } = {}) => {
      if (action === 'back') {
        playBackTick(uiSoundsEnabled);
        onClose?.();
        return;
      }

      if (allowTabs && (action === 'prevTab' || action === 'nextTab')) {
        playHoverTick(uiSoundsEnabled, action === 'prevTab' ? -0.35 : 0.35);
        window.dispatchEvent(
          new window.CustomEvent('gc-modal-tab', { detail: { modal: modalRootId, dir: action } })
        );
        return;
      }

      const root = document.querySelector(`[data-modal-root="${modalRootId}"]`);
      if (!root) return;

      const SEL =
        '[data-nav-item]:not([disabled]), button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled])';
      const candidates = Array.from(root.querySelectorAll(SEL)).filter((el) => {
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') return false;
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
      });
      if (candidates.length === 0) return;

      const active = document.activeElement;
      if (['up', 'down', 'left', 'right'].includes(action)) {
        let next = findNextSpatialTarget(root, active, action, SEL);
        if (!next) {
          const curIdx = candidates.indexOf(active);
          if (curIdx === -1) {
            next = candidates[0];
          } else if (action === 'down' || action === 'right') {
            next = candidates[(curIdx + 1) % candidates.length];
          } else {
            next = candidates[(curIdx - 1 + candidates.length) % candidates.length];
          }
        }
        if (next) {
          next.focus({ preventScroll: false });
          next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          playHoverTick(uiSoundsEnabled);
        }
        return;
      }

      if (action === 'confirm') {
        if (root.contains(active) && typeof active?.click === 'function') {
          playConfirmChime(uiSoundsEnabled);
          active.click();
        } else {
          candidates[0].focus({ preventScroll: false });
          playHoverTick(uiSoundsEnabled);
        }
      }
    },
    [uiSoundsEnabled]
  );

  // Unified Controller & Keyboard Navigation Handler
  const handleInputAction = useCallback(
    (action) => {
      if (launchingGame) {
        if (action === 'confirm' || action === 'back') {
          handleSkipLaunch();
        }
        return;
      }

      if (attractModeOpen) {
        setAttractModeOpen(false);
        return;
      }

      if (importProgress && !scanOverlayMinimized) {
        return;
      }

      if (filterPopoverOpen || moreStoreOpen) {
        if (action === 'back') {
          playBackTick(uiSoundsEnabled);
          setFilterPopoverOpen(false);
          setMoreStoreOpen(false);
        }
        return;
      }

      if (mapExpandedModal || (fallbackMapOpen && workbenchMode !== 'docked')) {
        if (action === 'back') {
          playBackTick(uiSoundsEnabled);
          setMapExpandedModal(false);
          setFallbackMapOpen(false);
        }
        return;
      }

      if (controlCenterOpen) {
        if (action === 'openSettings') {
          playBackTick(uiSoundsEnabled);
          setControlCenterOpen(false);
        } else {
          runModalGamepadAction('control-center', action, {
            onClose: () => setControlCenterOpen(false),
            allowTabs: true,
          });
        }
        return;
      }

      if (shortcutsOpen) {
        runModalGamepadAction('shortcuts', action, {
          onClose: () => setShortcutsOpen(false),
        });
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
        runModalGamepadAction('edit-game', action, {
          onClose: () => setEditingGame(null),
          allowTabs: true,
        });
        return;
      }
      if (optimizerGame) {
        runModalGamepadAction('optimizer', action, {
          onClose: () => setOptimizerGame(null),
        });
        return;
      }
      if (aiDrawerOpen && !(isWideDesktop && workbenchMode === 'docked' && !bigPictureMode)) {
        if (action === 'back') setAiDrawerOpen(false);
        return;
      }
      if (showSettings) {
        runModalGamepadAction('settings', action, {
          onClose: () => setShowSettings(false),
          allowTabs: true,
        });
        return;
      }

      if (selectedGame) {
        if (action === 'back') {
          handleBackFromDetail();
        } else if (action === 'quickPlay') {
          handleToggleFavorite(selectedGame);
        } else if (action === 'secondary') {
          setEditingGame(selectedGame);
        } else if (['up', 'down', 'left', 'right', 'prevTab', 'nextTab', 'confirm'].includes(action)) {
          if (action !== 'confirm') playHoverTick(uiSoundsEnabled);
          window.dispatchEvent(new window.CustomEvent('gc-detail-nav', { detail: { action } }));
        }
        return;
      }

      if (bigPictureMode) {
        const current = filteredGames[focusedGridIndex];
        const catIds = bigPictureCategories.map((c) => c.id);
        if (action === 'back') {
          toggleBigPicture(false);
          return;
        }
        if (['up', 'down', 'left', 'right', 'confirm'].includes(action)) {
          const detail = { action, handled: false };
          window.dispatchEvent(new window.CustomEvent('gc-bp-nav', { detail }));
          if (detail.handled) {
            if (action !== 'confirm') playHoverTick(uiSoundsEnabled);
            return;
          }
        }
        if (action === 'left') {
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
        const dlModalRoot = ['download-setup', 'byos-sources', 'decomp-repo-paste', 'decomp-setup'].find(
          (id) => Boolean(document.querySelector(`[data-modal-root="${id}"]`))
        );
        if (dlModalRoot) {
          runModalGamepadAction(dlModalRoot, action, {
            onClose: () => {
              const closeBtn = document.querySelector(
                `[data-modal-root="${dlModalRoot}"] button[aria-label^="Tutup"]`
              );
              closeBtn?.click();
            },
          });
          return;
        }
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
      fallbackMapOpen,
      filterPopoverOpen,
      filteredGames,
      focusedGridIndex,
      getGridColumnCount,
      handleBackFromDetail,
      handleConfirmDelete,
      handleLaunchGame,
      handleOpenDetail,
      handleOpenFolder,
      handleRefreshMetadata,
      handleSkipLaunch,
      handleToggleFavorite,
      hapticsEnabled,
      importProgress,
      launchingGame,
      mapExpandedModal,
      moreStoreOpen,
      runModalGamepadAction,
      scanOverlayMinimized,
      selectedGame,
      shortcutsOpen,
      showSettings,
      toggleBigPicture,
      uiSoundsEnabled,
      viewFilter,
      workbenchMode,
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

  // Sync Living Stage immediately when navigating via keyboard or gamepad
  useEffect(() => {
    if (inputMode === 'pointer') return undefined;
    const targetId = focusedGame?.id || null;
    if (!targetId) return undefined;
    const t = setTimeout(() => {
      setStageGameId(targetId);
    }, 140);
    return () => clearTimeout(t);
  }, [inputMode, focusedGame?.id]);

  // Global desktop shortcuts: Ctrl+\ toggles Docked AI Workbench; P launches focused game
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      const isTyping =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(document.activeElement?.isContentEditable);

      if (e.key === 'Escape' && shortcutsOpen) {
        e.preventDefault();
        setShortcutsOpen(false);
        return;
      }

      if (!isTyping && e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }

      if (e.ctrlKey && e.key === '\\') {
        e.preventDefault();
        if (aiEnabled) {
          setWorkbenchPanel('ai');
          setAiDrawerOpen((prev) => !prev);
        } else {
          setWorkbenchPanel('map');
          setFallbackMapOpen((prev) => !prev);
        }
        return;
      }

      if (
        !isTyping &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        (e.key === 'p' || e.key === 'P') &&
        !bigPictureMode &&
        !selectedGame &&
        activePage === 'library' &&
        !commandOpen &&
        !controlCenterOpen &&
        !editingGame &&
        !showSettings &&
        !deleteCandidate &&
        !optimizerGame &&
        focusedGame
      ) {
        e.preventDefault();
        handleLaunchGame(focusedGame.id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activePage,
    aiEnabled,
    bigPictureMode,
    commandOpen,
    controlCenterOpen,
    deleteCandidate,
    editingGame,
    focusedGame,
    handleLaunchGame,
    optimizerGame,
    selectedGame,
    shortcutsOpen,
    showSettings,
  ]);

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
      luminance: ambientPalette.luminance ?? 0.48,
    });
  }, [
    ambientSoundEnabled,
    ambientPalette.luminance,
    isSuspended,
    anyGameRunning,
    launchingGame,
    desktopTrailerAudioActive,
    childTrailerAudioActive,
  ]);

  // Zero-re-render IntersectionObserver sentinels + passive scroll gate for silky-smooth Windows scroll
  useEffect(() => {
    const root = libraryScrollRef.current;
    if (!root || bigPictureMode || selectedGame || activePage !== 'library') {
      headerRef.current?.classList.remove('is-solid');
      if (root) delete root.dataset.scrolling;
      setStageInView(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          if (ent.target === topSentinelRef.current) {
            headerRef.current?.classList.toggle('is-solid', !ent.isIntersecting);
          } else if (ent.target === stageSentinelRef.current) {
            setStageInView(ent.isIntersecting);
          }
        }
      },
      { root, threshold: 0 }
    );

    const onScroll = () => {
      root.dataset.scrolling = 'true';
      if (scrollIdleTimerRef.current) clearTimeout(scrollIdleTimerRef.current);
      scrollIdleTimerRef.current = setTimeout(() => {
        delete root.dataset.scrolling;
      }, 140);
    };

    root.addEventListener('scroll', onScroll, { passive: true });
    if (topSentinelRef.current) observer.observe(topSentinelRef.current);
    if (stageSentinelRef.current) observer.observe(stageSentinelRef.current);
    return () => {
      observer.disconnect();
      root.removeEventListener('scroll', onScroll);
      if (scrollIdleTimerRef.current) clearTimeout(scrollIdleTimerRef.current);
      delete root.dataset.scrolling;
    };
  }, [bigPictureMode, selectedGame, activePage, showLivingStage, games.length]);

  // Idle Attract Mode / Cinema Screensaver timer (Console Mode only to avoid interrupting Desktop work)
  useEffect(() => {
    const mins = Number(settings.attractModeMinutes ?? 2);
    if (!bigPictureMode || isSuspended || anyGameRunning || attractModeOpen) {
      if (isSuspended || anyGameRunning) setAttractModeOpen(false);
      return undefined;
    }
    if (
      !mins ||
      games.length === 0 ||
      launchingGame ||
      editingGame ||
      showSettings ||
      shortcutsOpen ||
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
    bigPictureMode,
    isSuspended,
    anyGameRunning,
    attractModeOpen,
    games.length,
    launchingGame,
    editingGame,
    showSettings,
    shortcutsOpen,
    deleteCandidate,
    commandOpen,
    controlCenterOpen,
    aiDrawerOpen,
    optimizerGame,
    importProgress,
  ]);

  const [ambR, ambG, ambB] = ambientPalette.primary.split(',').map((n) => n.trim());
  const [amb2R, amb2G, amb2B] = ambientPalette.secondary.split(',').map((n) => n.trim());
  const isWorkbenchDockedOpen =
    !bigPictureMode &&
    isWideDesktop &&
    workbenchMode === 'docked' &&
    (aiEnabled && aiDrawerOpen) || fallbackMapOpen;

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-mode={bigPictureMode ? 'big-picture' : 'desktop'}
        data-theme={themePreset}
        data-input-mode={inputMode}
        data-suspended={isSuspended ? 'true' : 'false'}
        style={{
          '--amb-r': ambR || 216,
          '--amb-g': ambG || 255,
          '--amb-b': ambB || 61,
          '--amb2-r': amb2R || 136,
          '--amb2-g': amb2G || 76,
          '--amb2-b': amb2B || 250,
        }}
        className="relative h-screen w-screen flex flex-col bg-[var(--theme-bg)] unr-dot-matrix text-[#DCEBD2] overflow-hidden p-2.5"
      >
        <div className="unr-frame relative flex-1 min-h-0 flex flex-col overflow-hidden">
          <span className="unr-corner unr-corner--tl" />
          <span className="unr-corner unr-corner--tr" />
          <span className="unr-corner unr-corner--bl" />
          <span className="unr-corner unr-corner--br" />

        {/* Floating Translucent UNRENDERED Header */}
        {!bigPictureMode && (
          <header
            ref={headerRef}
            className="titlebar-drag unr-desktop-header absolute top-0 left-0 right-0 z-30 h-[52px] flex items-center justify-between px-4 transition-colors duration-300"
          >
            {/* Left: Brand Lockup + Segmented Glass Nav */}
            <div className="titlebar-no-drag flex items-center gap-3">
              <button
                onClick={() => {
                  setSelectedGameId(null);
                  setActivePage('library');
                }}
                className="flex items-center gap-2.5 pr-3 border-r border-white/12 group"
                title="UNRENDERED LAUNCHER Home"
              >
                <img
                  src={logoUnrendered}
                  alt="UNRENDERED"
                  className="w-7 h-7 rounded-[6px] border border-[#D8FF3D] object-cover [image-rendering:pixelated]"
                />
                <div className="flex flex-col items-start gap-0.5 leading-none">
                  <span className="unr-kicker text-[8.5px] text-[#D8FF3D] group-hover:text-[#E4FF75]">
                    UNRENDERED
                  </span>
                  <span className="text-[10px] font-semibold tracking-wider text-[#DCEBD2]/68">
                    LAUNCHER
                  </span>
                </div>
              </button>

              <nav className="flex items-center gap-1 p-[3px] rounded-[10px] bg-[#0D2405]/75 border border-[#D8FF3D]/18 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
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
                      className={`relative px-3 py-1 rounded-[7px] text-xs transition ${
                        active ? 'text-[#071801] font-bold' : 'text-[#DCEBD2]/70 font-semibold hover:text-white'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="topNavPill"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-[7px] bg-[#D8FF3D] shadow-[0_2px_10px_rgba(216,255,61,0.28)] -z-10"
                        />
                      )}
                      {nav.label}
                      {nav.count > 0 && (
                        <span className={`ml-1.5 unr-terminal text-[15px] leading-none ${active ? 'text-[#071801]/80' : 'text-[#DCEBD2]/55'}`}>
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
                  className={`relative inline-flex items-center gap-1.5 px-3 py-1 rounded-[7px] text-xs transition ${
                    activePage === 'downloads' && !selectedGame
                      ? 'text-[#071801] font-bold'
                      : 'text-[#DCEBD2]/70 font-semibold hover:text-white'
                  }`}
                >
                  {activePage === 'downloads' && !selectedGame && (
                    <motion.span
                      layoutId="topNavPill"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-[7px] bg-[#D8FF3D] shadow-[0_2px_10px_rgba(216,255,61,0.28)] -z-10"
                    />
                  )}
                  <DownloadIcon className="w-3.5 h-3.5" />
                  Download
                  {activeDownloads.length > 0 && (
                    <span className="w-2 h-2 rounded-full bg-[#D8FF3D] animate-pulse" />
                  )}
                </button>
              </nav>
            </div>

            {/* Right: Search Command Button + Clock + Quick Actions + Window Controls */}
            <div className="titlebar-no-drag flex items-center gap-1.5">
              <button
                onClick={() => setCommandOpen(true)}
                className="inline-flex items-center gap-2 px-2.5 h-[30px] rounded-[9px] bg-[#041000]/68 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-xs text-[#DCEBD2]/70 hover:text-white hover:border-[#D8FF3D]/55 transition whitespace-nowrap"
                title="Cari Cepat (Ctrl+K)"
              >
                <SearchIcon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Cari game...</span>
                <kbd className="px-1.5 py-0.5 rounded bg-[#D8FF3D]/12 border border-[#D8FF3D]/35 unr-kicker text-[6.5px] text-[#D8FF3D]">
                  CTRL+K
                </kbd>
              </button>

              <TelemetryPill suspended={isSuspended || anyGameRunning} gamepadConnected={gamepadConnected} />

              <span className="hidden xl:inline unr-terminal text-[18px] text-white px-1">
                {clock}
              </span>

              {/* + Add Dropdown */}
              <div className="relative">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setAddMenuOpen((o) => !o);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-[9px] bg-[#0D2405]/75 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-xs font-semibold text-white hover:border-[#D8FF3D]/55 transition whitespace-nowrap"
                >
                  <PlusIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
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
                      className="absolute right-0 mt-2 w-60 rounded-xl bg-[#071801]/96 backdrop-blur-xl border border-[#D8FF3D]/35 shadow-[0_20px_50px_rgba(0,0,0,0.85)] py-1.5 z-50"
                    >
                      <button
                        onClick={handleImportAllLaunchers}
                        className="w-full px-4 py-2 text-left text-xs font-bold text-[#D8FF3D] hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <RefreshIcon className="w-3.5 h-3.5 shrink-0" />
                        Auto-Scan Semua Launcher PC
                      </button>
                      <div className="my-1 border-t border-white/10" />
                      <button
                        onClick={handleScanFolder}
                        className="w-full px-4 py-2 text-left text-xs text-white hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <FolderIcon className="w-3.5 h-3.5 text-[#C7A6FF]" />
                        Scan Folder (.exe)
                      </button>
                      <button
                        onClick={handleAddSingleFile}
                        className="w-full px-4 py-2 text-left text-xs text-white hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <PlusIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                        Tambah File (.exe / .lnk / .url)
                      </button>
                      <div className="my-1 border-t border-white/10" />
                      <button
                        onClick={handleImportSteam}
                        className="w-full px-4 py-2 text-left text-xs text-[#2FA8FF] hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <RefreshIcon className="w-3.5 h-3.5" />
                        Import Steam Library
                      </button>
                      <button
                        onClick={() => {
                          setAddMenuOpen(false);
                          setSettingsInitialTab('library');
                          setShowSettings(true);
                        }}
                        className="w-full px-4 py-2 text-left text-xs text-[#DCEBD2] hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <GamepadIcon className="w-3.5 h-3.5 text-[#D8FF3D]" />
                        Emulator &amp; Launcher Lainnya...
                      </button>
                      <div className="my-1 border-t border-white/10" />
                      <button
                        onClick={handleRefreshAllMetadata}
                        className="w-full px-4 py-2 text-left text-xs text-[#D8FF3D] hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <RefreshIcon className="w-3.5 h-3.5" />
                        Refresh Semua Metadata
                      </button>
                      <button
                        onClick={handlePruneMissing}
                        className="w-full px-4 py-2 text-left text-xs text-[#FF7B7B] hover:bg-[#12340A] flex items-center gap-2.5"
                      >
                        <CloseIcon className="w-3.5 h-3.5" />
                        Bersihkan Game Terhapus
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {aiEnabled && (
              <button
                onClick={() => {
                  setWorkbenchPanel('ai');
                  setAiDrawerOpen((prev) => (isWideDesktop && workbenchMode === 'docked' ? !prev : true));
                }}
                className={`inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-[9px] border shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-xs font-semibold text-white transition whitespace-nowrap ${
                  aiDrawerOpen && workbenchPanel === 'ai'
                    ? 'bg-[#884CFA]/40 border-[#884CFA] shadow-[0_0_16px_rgba(136,76,250,0.35)]'
                    : 'bg-[#884CFA]/22 border-[#884CFA]/70 hover:bg-[#884CFA]/38'
                }`}
                title="AI Companion Workbench (Ctrl+\\ / Ctrl+Shift+A)"
              >
                <img src={logoSubHead} alt="" className="w-3.5 h-4 object-contain" />
                AI
              </button>
              )}

              <button
                onClick={() => toggleBigPicture(true)}
                className={`inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-[9px] bg-[#0D2405]/75 border shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] text-xs font-semibold transition whitespace-nowrap ${
                  gamepadConnected ? 'text-[#D8FF3D] border-[#D8FF3D]/60' : 'text-white border-white/10 hover:border-[#D8FF3D]/55'
                }`}
                title="Masuk Big Picture / Mode Konsol"
              >
                <GamepadIcon className="w-3.5 h-3.5" />
                {gamepadConnected ? 'Controller' : 'Console'}
              </button>

              <button
                onClick={() => setControlCenterOpen(true)}
                className="inline-flex items-center justify-center w-[30px] h-[30px] rounded-[9px] bg-[#0D2405]/75 border border-white/10 text-[#DCEBD2]/75 hover:text-[#D8FF3D] hover:border-[#D8FF3D]/55 transition"
                title="Control Center (Aksi Cepat & Tema)"
                aria-label="Control Center"
              >
                <SlidersIcon className="w-4 h-4" />
              </button>

              <button
                onClick={() => {
                  setSettingsInitialTab('general');
                  setShowSettings(true);
                }}
                className="inline-flex items-center justify-center w-[30px] h-[30px] rounded-[9px] bg-[#0D2405]/75 border border-white/10 text-[#DCEBD2]/75 hover:text-[#D8FF3D] hover:border-[#D8FF3D]/55 transition"
                title="Pengaturan Lengkap"
                aria-label="Pengaturan"
              >
                <SettingsIcon className="w-4 h-4" />
              </button>

              <div className="w-px h-4 bg-white/12 mx-0.5" />

              <button
                onClick={() => window.api.minimize()}
                className="w-[26px] h-[26px] inline-flex items-center justify-center rounded-[7px] text-[#DCEBD2]/70 hover:text-white hover:bg-white/10"
                aria-label="Minimize"
              >
                <MinimizeIcon />
              </button>
              <button
                onClick={() => window.api.toggleMaximize()}
                className="w-[26px] h-[26px] inline-flex items-center justify-center rounded-[7px] text-[#DCEBD2]/70 hover:text-white hover:bg-white/10"
                aria-label={windowState.isMaximized ? 'Restore' : 'Maximize'}
              >
                <MaximizeIcon />
              </button>
              <button
                onClick={() => window.api.close()}
                className="w-[26px] h-[26px] inline-flex items-center justify-center rounded-[7px] text-[#DCEBD2]/70 hover:text-white hover:bg-[#FF3B3B]"
                aria-label="Tutup"
              >
                <CloseIcon />
              </button>
            </div>
          </header>
        )}

        {/* Main Immersive Viewport + Optional Docked Split-Pane Workbench */}
        {(!bigPictureMode || selectedGame) && (
          <div className="relative flex-1 min-h-0 flex overflow-hidden">
          <main className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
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
                  inputMode={inputMode}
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
                  aiEnabled={aiEnabled}
                  onOpenOptimizer={(g) => setOptimizerGame(g)}
                  onAskAi={() => {
                    setWorkbenchPanel('ai');
                    setAiDrawerOpen(true);
                  }}
                  onAskAiPrompt={(prompt) => {
                    if (!prompt) return;
                    setAiInitialPrompt(prompt);
                    setWorkbenchPanel('ai');
                    setAiDrawerOpen(true);
                  }}
                  onOpenMap={() => {
                    if (isWideDesktop && workbenchMode === 'docked') {
                      setWorkbenchPanel('map');
                      setFallbackMapOpen(true);
                    } else {
                      setOpenMapSignal((n) => n + 1);
                    }
                  }}
                  autoOpenMapSignal={openMapSignal}
                  crashReport={crashReportsByGame[selectedGame.id] || null}
                  onCrashReportFound={(report) => {
                    if (!report?.gameId) return;
                    setCrashReportsByGame((prev) => ({ ...prev, [report.gameId]: report }));
                  }}
                  onDiagnoseCrash={(report) => {
                    if (!report?.diagnosePrompt) return;
                    setAiInitialPrompt(report.diagnosePrompt);
                    setWorkbenchPanel('ai');
                    setAiDrawerOpen(true);
                  }}
                  onDismissCrash={async (gId) => {
                    try {
                      await window.api.dismissCrashReport(gId);
                    } catch {
                      // ignore dismiss IPC errors
                    }
                    setCrashReportsByGame((prev) => {
                      const next = { ...prev };
                      delete next[gId];
                      return next;
                    });
                  }}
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
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="h-full"
                >
                  <DownloadsView
                    settings={settings}
                    downloads={downloads}
                    initialTab={downloadsTab}
                    themePreset={themePreset}
                    ambientPalette={ambientPalette}
                    isSuspended={isSuspended}
                    uiSoundsEnabled={uiSoundsEnabled}
                    cardAspect={cardAspect}
                    onChangeCardAspect={setCardAspect}
                    density={density}
                    onChangeDensity={setDensity}
                    onHeaderSolidChange={(solid) => headerRef.current?.classList.toggle('is-solid', Boolean(solid))}
                    onDownloadsChange={setDownloads}
                    onLibraryRefresh={(updatedGames) => setGames(updatedGames)}
                    onOpenGame={(gameId) => {
                      setActivePage('library');
                      if (gameId) handleOpenDetail(gameId);
                    }}
                    onToast={showToast}
                    decompSetupModal={decompSetupModal}
                    setDecompSetupModal={setDecompSetupModal}
                    decompModalHidden={decompModalHidden}
                    setDecompModalHidden={setDecompModalHidden}
                    activeDecompJob={activeDecompJob}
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
                  className="relative h-full overflow-y-auto overscroll-contain"
                >
                  <div ref={topSentinelRef} aria-hidden="true" className="absolute top-10 h-1 w-px pointer-events-none" />
                  {games.length === 0 ? (
                    /* Zero-State Onboarding */
                    <div className="pt-28 px-8 pb-12 max-w-4xl mx-auto text-center">
                      <img src={logoUnrendered} alt="UNRENDERED" className="w-16 h-16 mx-auto mb-5 rounded-xl border-2 border-[#D8FF3D] [image-rendering:pixelated]" />
                      <h1 className="unr-hero-title text-4xl text-white uppercase mb-2">
                        SELAMAT DATANG DI UNRENDERED LAUNCHER
                      </h1>
                      <p className="text-sm text-[#DCEBD2]/80 mb-8 max-w-lg mx-auto">
                        {aiEnabled
                          ? 'Kumpulkan semua game PC Anda dalam satu panggung sinematik dengan trailer HD, logo resmi, & AI Companion anti-spoiler.'
                          : 'Kumpulkan semua game PC Anda dalam satu panggung sinematik dengan trailer HD, logo resmi, peta interaktif, & mode konsol.'}
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-left">
                        <button
                          onClick={handleImportAllLaunchers}
                          className="p-6 rounded-xl bg-[#0D2405] hover:bg-[#12340A] border border-white/10 hover:border-[#2FA8FF]/70 transition"
                        >
                          <div className="text-sm font-bold text-[#2FA8FF] mb-1.5">
                            Auto-Scan Semua Launcher PC
                          </div>
                          <p className="text-xs text-[#DCEBD2]/70">
                            Deteksi otomatis Steam, Epic, Riot, Rockstar, Ubisoft, GOG, &amp; Decomp Buddy dalam 1 klik.
                          </p>
                        </button>

                        <button
                          onClick={handleScanFolder}
                          className="p-6 rounded-xl bg-[#0D2405] hover:bg-[#12340A] border border-white/10 hover:border-[#884CFA]/70 transition"
                        >
                          <div className="text-sm font-bold text-[#C7A6FF] mb-1.5">
                            Scan Folder Lokal
                          </div>
                          <p className="text-xs text-[#DCEBD2]/70">
                            Pilih folder kumpulan game `.exe` dengan penamaan folder cerdas otomatis.
                          </p>
                        </button>

                        <button
                          onClick={handleAddSingleFile}
                          className="p-6 rounded-xl bg-[#0D2405] hover:bg-[#12340A] border border-white/10 hover:border-[#D8FF3D]/70 transition"
                        >
                          <div className="text-sm font-bold text-[#D8FF3D] mb-1.5">
                            Tambah 1 Game Manual
                          </div>
                          <p className="text-xs text-[#DCEBD2]/70">
                            Pilih langsung file `.exe`, shortcut `.lnk`, atau `.url` game Anda.
                          </p>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* GPU-COMPOSITED FULL-BLEED LIVING STAGE */}
                      {showLivingStage && (
                        <section className="relative w-full h-[66vh] min-h-[450px] max-h-[600px] overflow-hidden flex items-end">
                          {/* Background Stage Layers */}
                          <div className="absolute inset-0">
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
                              pulseKey={stageGame.id}
                              paused={stagePaused || stageVideoState.playing}
                              className="absolute inset-0"
                            />
                            <div className="unr-bayer-dither absolute inset-0" />
                            {themePreset === 'cyber-deck' && (
                              <div className="cyber-grid-overlay absolute inset-0" />
                            )}
                            {stageWipeSeq > 0 && (
                              <div
                                key={stageWipeSeq}
                                className={`kinetic-diagonal-wipe ${
                                  stageNavDir >= 0 ? 'kinetic-diagonal-wipe--right' : 'kinetic-diagonal-wipe--left'
                                }`}
                              />
                            )}

                            <div className="cinema-grain absolute inset-0" />
                            <div className="theme-hero-scrim-v absolute inset-0" />
                            <div className="theme-hero-scrim-h absolute inset-0" />
                          </div>
                          <div
                            ref={stageSentinelRef}
                            aria-hidden="true"
                            className="absolute bottom-12 h-1 w-px pointer-events-none"
                          />

                          {/* Floating Trailer Controls + Sub-Logo Watermark */}
                          <div className="absolute top-[66px] right-6 z-20 flex items-center gap-2.5">
                            {stageGame.metadata?.trailerUrl && autoPlayTrailers && (
                              <div className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full bg-[#071801]/90 border border-[#D8FF3D]/45 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                                {stageVideoState.playing && (
                                  <span className="inline-flex items-center gap-1.5 unr-kicker text-[7px] text-[#D8FF3D] px-1">
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                                    LIVE TRAILER {stageVideoState.height ? `· ${stageVideoState.height}p` : ''}
                                  </span>
                                )}
                                <button
                                  onClick={() => setTrailerMuted((m) => !m)}
                                  className="p-1 rounded-full text-white hover:bg-white/14"
                                  title={trailerMuted ? 'Nyalakan suara trailer' : 'Bisukan trailer'}
                                >
                                  {trailerMuted ? <VolumeOffIcon className="w-3.5 h-3.5" /> : <VolumeOnIcon className="w-3.5 h-3.5" />}
                                </button>
                                <button
                                  onClick={() => setTrailerPaused((p) => !p)}
                                  className="p-1 rounded-full text-white hover:bg-white/14"
                                  title={trailerPaused ? 'Putar trailer' : 'Jeda trailer'}
                                >
                                  {trailerPaused ? <PlayIcon className="w-3.5 h-3.5" /> : <PauseIcon className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            )}
                            <img
                              src={logoSubHead}
                              alt=""
                              className="w-8 h-auto opacity-38 drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)] pointer-events-none"
                            />
                          </div>

                          {/* Choreographed Stage Foreground + 3D Collector Case */}
                          <div className="relative z-10 w-full px-7 pb-18 pt-20 flex items-end justify-between gap-8">
                            <div key={stageGame.id} className="flex-1 min-w-0 max-w-2xl">
                              <div className="kinetic-wave-lead">
                                <div className="flex flex-wrap items-center gap-2 mb-2.5">
                                  <span className={`px-2.5 py-0.5 rounded-[7px] unr-kicker text-[7.5px] uppercase bg-[rgba(var(--theme-bg-rgb),0.86)] border ${sourceBadgeClasses(stageGame.source)}`}>
                                    {sourceDisplayName(stageGame.source)}
                                  </span>
                                  {runningMap[stageGame.id] && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[7px] unr-kicker text-[7.5px] bg-[#12340A]/90 text-[#D8FF3D] border border-[#D8FF3D]">
                                      <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                                      PLAYING
                                    </span>
                                  )}
                                  {stageGame.metadata?.rating ? (
                                    <span className="px-2.5 py-0.5 rounded-[7px] unr-kicker text-[7.5px] bg-[#12340A]/90 text-[#FFB020] border border-[#FFB020]">
                                      {stageGame.metadata.rating} ★
                                    </span>
                                  ) : null}
                                  {(stageGame.metadata?.genres || []).slice(0, 3).map((gr) => (
                                    <span key={gr} className="text-[11px] font-bold uppercase tracking-widest text-[#DCEBD2]/68">
                                      · {gr}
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
                                  <h1 className="unr-hero-title text-5xl md:text-[54px] leading-[0.94] uppercase text-white mb-2.5 line-clamp-2">
                                    {stageGame.name}
                                  </h1>
                                )}

                                <div className="w-[72px] h-[3px] rounded-full bg-[#D8FF3D] mb-2.5" />
                              </div>

                              <div className="kinetic-wave-support-a border-l-[3.5px] border-[#D8FF3D] pl-3.5 mb-4 max-w-2xl">
                                <p className="unr-kicker text-[7.5px] text-[#D8FF3D] mb-1">
                                  // {formatPlaytime(stageGame.playtimeMinutes).toUpperCase()} · TERAKHIR {formatLastPlayed(stageGame.lastPlayedAt).toUpperCase()}
                                </p>
                                {stageGame.metadata?.description && (
                                  <p className="text-[13.5px] leading-snug text-[#DCEBD2] line-clamp-2">
                                    {stageGame.metadata.description}
                                  </p>
                                )}
                              </div>

                              <div className="kinetic-wave-support-b flex flex-wrap items-center gap-2.5">
                                <div className="relative inline-flex">
                                  <KineticImpactSparks fireKey={stageSparkSeq} />
                                  <button
                                    onClick={() => {
                                      setStageSparkSeq((n) => n + 1);
                                      handleLaunchGame(stageGame.id);
                                    }}
                                    disabled={Boolean(runningMap[stageGame.id])}
                                    style={
                                      runningMap[stageGame.id]
                                        ? undefined
                                        : { boxShadow: '0 8px 24px rgba(216, 255, 61, 0.28), 3px 3px 0 #020800' }
                                    }
                                    className={`relative z-10 inline-flex items-center gap-2 px-5 h-9 rounded-[9px] text-[13px] font-extrabold tracking-wide transition ${
                                      runningMap[stageGame.id]
                                        ? 'bg-[#D8FF3D]/20 text-[#D8FF3D] border border-[#D8FF3D]/55'
                                        : 'bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] hover:scale-[1.02]'
                                    }`}
                                  >
                                    <PlayIcon className="w-4 h-4" />
                                    {runningMap[stageGame.id] ? 'Sedang Berjalan' : 'Mainkan'}
                                  </button>
                                </div>

                                <button
                                  onClick={() => handleOpenDetail(stageGame.id)}
                                  className="px-4 h-9 rounded-[9px] bg-[#12340A]/90 border border-[#D8FF3D]/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] text-xs font-semibold text-white hover:border-[#D8FF3D] transition"
                                >
                                  Detail &amp; Galeri
                                </button>

                                {aiEnabled && (
                                <button
                                  onClick={() => setAiDrawerOpen(true)}
                                  className="inline-flex items-center gap-1.5 px-4 h-9 rounded-[9px] bg-[#884CFA]/32 border border-[#884CFA] shadow-[0_8px_22px_rgba(136,76,250,0.26)] text-xs font-semibold text-white hover:bg-[#884CFA]/40 transition"
                                >
                                  <SparklesIcon className="w-3.5 h-3.5 text-[#D7C2FF]" />
                                  AI Companion
                                </button>
                                )}

                                <button
                                  onClick={() => handleToggleFavorite(stageGame)}
                                  className={`w-9 h-9 inline-flex items-center justify-center rounded-[9px] bg-[#12340A]/80 border transition ${
                                    stageGame.favorite ? 'text-[#FFB020] border-[#FFB020]/60' : 'text-[#DCEBD2]/75 border-white/12 hover:text-[#D8FF3D] hover:border-[#D8FF3D]/55'
                                  }`}
                                  title="Favoritkan"
                                >
                                  <StarIcon filled={stageGame.favorite} className="w-4 h-4" />
                                </button>

                                <button
                                  onClick={() => setEditingGame(stageGame)}
                                  className="w-9 h-9 inline-flex items-center justify-center rounded-[9px] bg-[#12340A]/80 border border-white/12 text-[#DCEBD2]/75 hover:text-[#D8FF3D] hover:border-[#D8FF3D]/55 transition"
                                  title="Edit & Cover"
                                >
                                  <EditIcon className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            <div className="hidden xl:flex shrink-0 -mb-2">
                              <CollectorCase3D
                                game={stageGame}
                                themePreset={themePreset}
                                direction={stageNavDir}
                                paused={stagePaused}
                                compact
                              />
                            </div>
                          </div>
                        </section>
                      )}

                      {/* "// 01 LANJUTKAN SESI" Landscape Active/In-Progress Session Deck (No Poster Duplication) */}
                      {showLivingStage &&
                        viewFilter === 'all' &&
                        sourceFilter === 'all' &&
                        !tagFilter &&
                        !collectionFilter &&
                        activeSessionDeck.length > 0 && (
                          <section className="relative z-20 -mt-10 px-7 mb-7">
                            <div className="flex items-center justify-between mb-2.5">
                              <h2 className="unr-kicker text-[8.5px] text-[#D8FF3D] flex items-center gap-2">
                                <span>// 01 LANJUTKAN SESI</span>
                                <span className="font-sans text-xs font-semibold text-[#DCEBD2]/65 tracking-normal">
                                  {activeSessionDeck.length} Riwayat Aktif
                                </span>
                              </h2>
                              <div className="flex items-center gap-1.5">
                                <button
                                  onClick={() => railRef.current?.scrollBy({ left: -340, behavior: 'smooth' })}
                                  className="glass-pill p-1.5 rounded-lg text-[#DCEBD2]/75 hover:text-[#D8FF3D]"
                                  aria-label="Geser kiri"
                                >
                                  <ChevronLeftIcon className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => railRef.current?.scrollBy({ left: 340, behavior: 'smooth' })}
                                  className="glass-pill p-1.5 rounded-lg text-[#DCEBD2]/75 hover:text-[#D8FF3D]"
                                  aria-label="Geser kanan"
                                >
                                  <ChevronRightIcon className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            <div
                              ref={railRef}
                              className="flex items-center gap-3 overflow-x-auto no-scrollbar py-1 px-0.5"
                            >
                              {activeSessionDeck.map((game) => {
                                const isRun = Boolean(runningMap[game.id]);
                                return (
                                  <div
                                    key={`session-${game.id}`}
                                    onClick={() => handleOpenDetail(game.id)}
                                    onMouseEnter={() => {
                                      playHoverTick(uiSoundsEnabled);
                                      if (dwellTimerRef.current) clearTimeout(dwellTimerRef.current);
                                      setDwellingGameId(game.id);
                                      dwellTimerRef.current = setTimeout(() => {
                                        setStageGameId(game.id);
                                        setDwellingGameId(null);
                                        playStageLock(uiSoundsEnabled);
                                      }, 420);
                                    }}
                                    onMouseLeave={() => handleCardHoverLeave(game.id)}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      setContextMenu({ game, x: e.clientX, y: e.clientY });
                                    }}
                                    role="button"
                                    tabIndex={0}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        handleOpenDetail(game.id);
                                      }
                                    }}
                                    className={`group relative w-[272px] shrink-0 h-[84px] rounded-[11px] overflow-hidden bg-[#0D2405]/90 border transition-colors cursor-pointer flex items-center gap-3 p-2 ${
                                      isRun
                                        ? 'border-[#D8FF3D] shadow-[0_0_20px_rgba(216,255,61,0.18)]'
                                        : stageGame?.id === game.id
                                          ? 'border-[#D8FF3D]/65'
                                          : 'border-white/10 hover:border-[#D8FF3D]/55'
                                    }`}
                                  >
                                    <div className="w-[92px] h-full rounded-[7px] overflow-hidden shrink-0 bg-[#041000]">
                                      <GameCover game={game} variant="hero" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-1.5 mb-0.5">
                                        {isRun ? (
                                          <span className="inline-flex items-center gap-1 unr-kicker text-[6.5px] text-[#D8FF3D]">
                                            <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                                            PLAYING
                                          </span>
                                        ) : (
                                          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#DCEBD2]/55 truncate">
                                            {formatLastPlayed(game.lastPlayedAt)}
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-xs font-bold text-white truncate group-hover:text-[#D8FF3D] transition-colors">
                                        {game.name}
                                      </div>
                                      <div className="unr-terminal text-[15px] leading-tight text-[#DCEBD2]/75">
                                        {formatPlaytime(game.playtimeMinutes)}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleLaunchGame(game.id);
                                      }}
                                      title={`Mainkan ${game.name}`}
                                      aria-label={`Mainkan ${game.name}`}
                                      className="shrink-0 w-8 h-8 rounded-[8px] bg-[#D8FF3D] text-[#071801] flex items-center justify-center opacity-85 group-hover:opacity-100 hover:bg-[#E4FF75] shadow-[2px_2px_0_#020800] transition"
                                    >
                                      <PlayIcon className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </section>
                        )}

                      {/* 1-Line Progressive Command Bar + Full 3D Poster Collection */}
                      <div className={`relative z-10 px-7 pb-14 ${showLivingStage ? '' : 'pt-20'}`}>
                        <div className="flex items-center justify-between gap-3 mb-4 min-h-[38px]">
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <span className="unr-kicker text-[8.5px] text-[#D8FF3D] mr-1 whitespace-nowrap">
                              // 02 KOLEKSI PUSTAKA
                            </span>

                            {/* Primary Source Pills */}
                            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0D2405]/75 border border-white/10">
                              {[
                                { id: 'all', label: 'Semua', count: counts.all },
                                { id: 'steam', label: 'Steam', count: counts.steam, dot: 'bg-[#2FA8FF]' },
                                { id: 'epic', label: 'Epic', count: counts.epic, dot: 'bg-white' },
                                { id: 'local', label: 'Lokal', count: counts.local, dot: 'bg-[#884CFA]' },
                              ].map((src) => {
                                const active = sourceFilter === src.id;
                                return (
                                  <button
                                    key={src.id}
                                    onClick={() => {
                                      playHoverTick(uiSoundsEnabled);
                                      setSourceFilter(src.id);
                                    }}
                                    className={`relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-xs transition ${
                                      active ? 'text-[#071801] font-bold' : 'text-[#DCEBD2]/75 font-semibold hover:text-white'
                                    }`}
                                  >
                                    {active && (
                                      <motion.span
                                        layoutId="sourcePill"
                                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                                        className="absolute inset-0 rounded-[6px] bg-[#D8FF3D] -z-10"
                                      />
                                    )}
                                    {src.dot && <span className={`w-1.5 h-1.5 rounded-full ${src.dot}`} />}
                                    {src.label}
                                    <span className={`unr-terminal text-[14px] leading-none ${active ? 'text-[#071801]/80' : 'text-[#DCEBD2]/55'}`}>
                                      {src.count}
                                    </span>
                                  </button>
                                );
                              })}

                              {/* Overflow Store Platforms (+Lainnya) */}
                              {(counts.recomp > 0 ||
                                counts.riot > 0 ||
                                counts.rockstar > 0 ||
                                counts.ubisoft > 0 ||
                                counts.gog > 0 ||
                                counts.emulator > 0 ||
                                ['recomp', 'riot', 'rockstar', 'ubisoft', 'gog', 'emulator'].includes(sourceFilter)) && (
                                <div className="relative">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setFilterPopoverOpen(false);
                                      setMoreStoreOpen((o) => !o);
                                    }}
                                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-[6px] text-xs font-semibold transition ${
                                      ['recomp', 'riot', 'rockstar', 'ubisoft', 'gog', 'emulator'].includes(sourceFilter)
                                        ? 'bg-[#D8FF3D] text-[#071801]'
                                        : 'text-[#DCEBD2]/70 hover:text-white'
                                    }`}
                                  >
                                    {['recomp', 'riot', 'rockstar', 'ubisoft', 'gog', 'emulator'].includes(sourceFilter)
                                      ? sourceFilter.toUpperCase()
                                      : '+Lainnya'}{' '}
                                    ▾
                                  </button>
                                  <AnimatePresence>
                                    {moreStoreOpen && (
                                      <motion.div
                                        initial={{ opacity: 0, y: -4, scale: 0.97 }}
                                        animate={{ opacity: 1, y: 0, scale: 1 }}
                                        exit={{ opacity: 0, y: -4, scale: 0.97 }}
                                        transition={{ duration: 0.14 }}
                                        onClick={(e) => e.stopPropagation()}
                                        className="unr-modal-panel absolute left-0 mt-2 w-48 py-1.5 z-50"
                                      >
                                        {[
                                          { id: 'recomp', label: 'Recomp', count: counts.recomp, dot: 'bg-[#FFB020]' },
                                          { id: 'riot', label: 'Riot Games', count: counts.riot, dot: 'bg-[#FF3B3B]' },
                                          { id: 'rockstar', label: 'Rockstar', count: counts.rockstar, dot: 'bg-[#FFB020]' },
                                          { id: 'ubisoft', label: 'Ubisoft', count: counts.ubisoft, dot: 'bg-[#2FA8FF]' },
                                          { id: 'gog', label: 'GOG Galaxy', count: counts.gog, dot: 'bg-[#884CFA]' },
                                          { id: 'emulator', label: 'Emulator', count: counts.emulator, dot: 'bg-[#D8FF3D]' },
                                        ]
                                          .filter((s) => s.count > 0 || sourceFilter === s.id)
                                          .map((extra) => (
                                            <button
                                              key={extra.id}
                                              onClick={() => {
                                                setSourceFilter(extra.id);
                                                setMoreStoreOpen(false);
                                              }}
                                              className={`w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[#12340A] ${
                                                sourceFilter === extra.id ? 'text-[#D8FF3D] font-bold' : 'text-white'
                                              }`}
                                            >
                                              <span className="inline-flex items-center gap-2">
                                                <span className={`w-1.5 h-1.5 rounded-full ${extra.dot}`} />
                                                {extra.label}
                                              </span>
                                              <span className="unr-terminal text-sm text-[#DCEBD2]/65">{extra.count}</span>
                                            </button>
                                          ))}
                                      </motion.div>
                                    )}
                                  </AnimatePresence>
                                </div>
                              )}
                            </div>

                            {/* Removable Active Filter Chips */}
                            {collectionFilter && (
                              <button
                                onClick={() => setCollectionFilter('')}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] bg-[#D8FF3D]/18 border border-[#D8FF3D]/60 text-xs font-semibold text-[#D8FF3D] hover:bg-[#D8FF3D]/25"
                                title="Hapus filter koleksi"
                              >
                                {smartCollections.find((c) => c.id === collectionFilter)?.label || collectionFilter}
                                <span>✕</span>
                              </button>
                            )}
                            {tagFilter && (
                              <button
                                onClick={() => setTagFilter('')}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[7px] bg-[#884CFA]/25 border border-[#884CFA]/70 text-xs font-semibold text-white hover:bg-[#884CFA]/35"
                                title="Hapus filter tag"
                              >
                                #{tagFilter}
                                <span>✕</span>
                              </button>
                            )}
                          </div>

                          {/* Right Tactical Utility Controls */}
                          <div className="flex items-center gap-2 shrink-0 relative">
                            <button
                              onClick={handleRefreshAllMetadata}
                              disabled={refreshingAll}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#0D2405]/75 border border-white/10 text-xs font-semibold text-white hover:border-[#D8FF3D]/55 transition disabled:opacity-60"
                              title="Ambil cover, logo transparan, trailer HD, & screenshot otomatis"
                            >
                              <RefreshIcon className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin text-[#D8FF3D]' : 'text-[#D8FF3D]'}`} />
                              {refreshingAll ? 'Memperbarui...' : 'Metadata'}
                              {counts.needsRefresh > 0 && !refreshingAll && (
                                <span className="w-2 h-2 rounded-full bg-[#D8FF3D] animate-pulse" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMoreStoreOpen(false);
                                setFilterPopoverOpen((o) => !o);
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] border text-xs font-semibold transition ${
                                filterPopoverOpen || collectionFilter || tagFilter || sortBy !== 'lastPlayed' || cardAspect !== '2:3' || density !== 'comfortable'
                                  ? 'bg-[#12340A] border-[#D8FF3D]/60 text-[#D8FF3D]'
                                  : 'bg-[#0D2405]/75 border-white/10 text-white hover:border-[#D8FF3D]/55'
                              }`}
                            >
                              <SlidersIcon className="w-3.5 h-3.5" />
                              Filter, Sort &amp; Grid ▾
                            </button>

                            <AnimatePresence>
                              {filterPopoverOpen && (
                                <motion.div
                                  initial={{ opacity: 0, y: -6, scale: 0.97 }}
                                  animate={{ opacity: 1, y: 0, scale: 1 }}
                                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                                  transition={{ duration: 0.14 }}
                                  onClick={(e) => e.stopPropagation()}
                                  className="unr-modal-panel absolute right-0 top-10 w-[340px] p-4 z-50 space-y-4"
                                >
                                  {/* Sort Pills */}
                                  <div>
                                    <div className="unr-kicker-sm text-[#D8FF3D] mb-2">URUTKAN</div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {[
                                        { id: 'lastPlayed', label: 'Terakhir Main' },
                                        { id: 'name', label: 'Nama A–Z' },
                                        { id: 'playtime', label: 'Playtime' },
                                        { id: 'rating', label: 'Rating' },
                                        { id: 'addedAt', label: 'Terbaru' },
                                      ].map((opt) => (
                                        <button
                                          key={opt.id}
                                          onClick={() => setSortBy(opt.id)}
                                          className={`px-2.5 py-1 rounded-[6px] text-xs font-semibold border transition ${
                                            sortBy === opt.id
                                              ? 'bg-[#D8FF3D] text-[#071801] border-[#D8FF3D]'
                                              : 'bg-[#071801]/70 text-[#DCEBD2]/80 border-white/10 hover:border-[#D8FF3D]/50'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Aspect & Grid Density */}
                                  <div className="grid grid-cols-2 gap-3">
                                    <div>
                                      <div className="unr-kicker-sm text-[#DCEBD2]/70 mb-1.5">RASIO KARTU</div>
                                      <div className="flex rounded-[7px] p-0.5 bg-[#041000] border border-white/10">
                                        {['2:3', '16:9'].map((asp) => (
                                          <button
                                            key={asp}
                                            onClick={() => setCardAspect(asp)}
                                            className={`flex-1 py-1 rounded-[5px] text-xs font-bold transition ${
                                              cardAspect === asp ? 'bg-[#D8FF3D] text-[#071801]' : 'text-[#DCEBD2]/65 hover:text-white'
                                            }`}
                                          >
                                            {asp}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="unr-kicker-sm text-[#DCEBD2]/70 mb-1.5">UKURAN GRID</div>
                                      <div className="flex rounded-[7px] p-0.5 bg-[#041000] border border-white/10">
                                        {[
                                          { id: 'compact', label: 'S' },
                                          { id: 'comfortable', label: 'M' },
                                          { id: 'large', label: 'L' },
                                        ].map((d) => (
                                          <button
                                            key={d.id}
                                            onClick={() => setDensity(d.id)}
                                            className={`flex-1 py-1 rounded-[5px] text-xs font-bold transition ${
                                              density === d.id ? 'bg-[#D8FF3D] text-[#071801]' : 'text-[#DCEBD2]/65 hover:text-white'
                                            }`}
                                          >
                                            {d.label}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  </div>

                                  {/* Smart Collections */}
                                  {smartCollections.length > 0 && (
                                    <div>
                                      <div className="unr-kicker-sm text-[#DCEBD2]/70 mb-1.5">KOLEKSI PINTAR</div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {smartCollections.map((col) => {
                                          const active = collectionFilter === col.id;
                                          return (
                                            <button
                                              key={col.id}
                                              onClick={() => setCollectionFilter(active ? '' : col.id)}
                                              className={`px-2.5 py-1 rounded-[6px] text-xs font-semibold border transition ${
                                                active
                                                  ? 'bg-[#D8FF3D] text-[#071801] border-[#D8FF3D]'
                                                  : 'bg-[#071801]/70 text-[#DCEBD2]/80 border-white/10 hover:border-[#D8FF3D]/50'
                                              }`}
                                            >
                                              {col.label} ({col.count})
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}

                                  {/* Top Genre Tags */}
                                  {counts.tags.length > 0 && (
                                    <div>
                                      <div className="unr-kicker-sm text-[#DCEBD2]/70 mb-1.5">GENRE &amp; TAG</div>
                                      <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                        {counts.tags.slice(0, 12).map(([tag]) => {
                                          const active = tagFilter === tag;
                                          return (
                                            <button
                                              key={tag}
                                              onClick={() => setTagFilter(active ? '' : tag)}
                                              className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border transition ${
                                                active
                                                  ? 'bg-[#884CFA]/35 text-white border-[#884CFA]'
                                                  : 'bg-[#071801]/70 text-[#DCEBD2]/70 border-white/10 hover:text-white'
                                              }`}
                                            >
                                              #{tag}
                                            </button>
                                          );
                                        })}
                                      </div>
                                    </div>
                                  )}
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </div>
                        </div>

                        {filteredGames.length === 0 ? (
                          <div className="py-20 text-center text-sm text-[#DCEBD2]/65">
                            Tidak ada game yang cocok dengan filter atau pencarian saat ini.
                          </div>
                        ) : (
                          <div ref={gridRef} className={`grid ${gridColsClass} gap-4`}>
                            {filteredGames.map((game, idx) => (
                              <PosterCard3D
                                key={game.id}
                                index={idx}
                                registerCardRef={registerCardRef}
                                game={game}
                                aspect={cardAspect}
                                isRunning={Boolean(runningMap[game.id])}
                                isFocused={showFocusRings && idx === focusedGridIndex}
                                isDwelling={dwellingGameId === game.id}
                                isStageLocked={stageGame?.id === game.id}
                                onHover={handleCardHoverStart}
                                onHoverLeave={handleCardHoverLeave}
                                onClick={handleOpenDetail}
                                onQuickPlay={handleLaunchGame}
                                onContextMenu={handleCardContextMenu}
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

          {/* Resizable Docked Split-Pane Workbench (>=1280px Desktop) */}
          {isWorkbenchDockedOpen && (
            <>
              <div
                onMouseDown={() => {
                  resizingWorkbenchRef.current = true;
                }}
                className="w-[6px] shrink-0 h-full cursor-col-resize bg-[#041000] hover:bg-[#D8FF3D]/55 border-l border-[#D8FF3D]/18 transition-colors z-20"
                title="Tarik untuk ubah lebar panel (360–580px)"
              />
              <aside
                style={{ width: workbenchWidth }}
                className="shrink-0 h-full pt-[52px] bg-[#061402] border-l border-[#D8FF3D]/25 flex flex-col overflow-hidden z-20"
              >
                <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#041000]/90 border-b border-[#D8FF3D]/18 shrink-0">
                  <div className="flex items-center gap-1 p-0.5 rounded-[8px] bg-[#071801] border border-white/10">
                    {aiEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setWorkbenchPanel('ai');
                        setAiDrawerOpen(true);
                      }}
                      className={`px-2.5 py-1 rounded-[6px] text-[11px] font-bold transition ${
                        workbenchPanel === 'ai' || !fallbackMapOpen
                          ? 'bg-[#884CFA] text-white'
                          : 'text-[#DCEBD2]/70 hover:text-white'
                      }`}
                    >
                      AI Companion
                    </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setWorkbenchPanel('map');
                        setFallbackMapOpen(true);
                      }}
                      className={`px-2.5 py-1 rounded-[6px] text-[11px] font-bold transition ${
                        workbenchPanel === 'map' && fallbackMapOpen
                          ? 'bg-[#D8FF3D] text-[#071801]'
                          : 'text-[#DCEBD2]/70 hover:text-white'
                      }`}
                    >
                      Peta Interaktif
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setWorkbenchMode('floating')}
                      className="px-2 py-1 rounded-[6px] bg-white/6 hover:bg-white/12 text-[10px] font-semibold text-[#DCEBD2]/80 hover:text-white"
                      title="Lepas ke jendela melayang"
                    >
                      Float
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (workbenchPanel === 'map' && fallbackMapOpen) setFallbackMapOpen(false);
                        else setAiDrawerOpen(false);
                      }}
                      className="w-6 h-6 rounded-[6px] inline-flex items-center justify-center text-[#DCEBD2]/70 hover:text-white hover:bg-white/10"
                      aria-label="Tutup panel"
                    >
                      ✕
                    </button>
                  </div>
                </div>

                <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                  {workbenchPanel === 'map' && fallbackMapOpen ? (
                    <InteractiveMapPanel
                      docked
                      gameId={selectedGame?.id || runningGames[0]?.id || 'global'}
                      gameName={selectedGame?.name || runningGames[0]?.name || 'Umum'}
                      onToggleExpand={() => setMapExpandedModal(true)}
                      onClose={() => setFallbackMapOpen(false)}
                      onAskAiFindMap={aiEnabled ? (name, intent, targetUrl) => {
                        setWorkbenchPanel('ai');
                        setAiInitialPrompt(
                          intent === 'import_web' && targetUrl
                            ? `Inspeksi peta web "${targetUrl}" untuk game "${name}" menggunakan tool inspect_web_map (dan endpoint JSON/GeoJSON open-source yang ditemukan). Lalu susun blok gc-action import_native_map_recipe agar launcher mengimpornya menjadi Peta Native offline. Jika situs terproteksi Cloudflare/komersial, sarankan tetap memakai mode Peta Web (set_game_map).`
                            : intent === 'native'
                              ? `Carikan peta web open-source untuk game "${name}" lalu inspeksi endpoint JSON/tile-nya dengan tool inspect_web_map dan susun gc-action import_native_map_recipe; atau jika tidak ada peta web open-source, scan folder instalasi/save game "${name}" menggunakan scan_game_files / read_file untuk merakit gc-action save_native_map_pack.`
                              : `Carikan URL peta interaktif web terbaik yang gratis dan paling lengkap untuk game "${name}" menggunakan search_game_wiki bila perlu, lalu sertakan blok gc-action set_game_map agar saya bisa langsung simpan dan buka petanya.`
                        );
                        setAiDrawerOpen(true);
                      } : undefined}
                    />
                  ) : aiEnabled ? (
                    <AiCompanionDrawer
                      docked
                      open={aiDrawerOpen}
                      activeGame={runningGames[0] || null}
                      selectedGame={selectedGame || null}
                      games={games}
                      settings={settings}
                      initialCapture={aiInitialCapture}
                      initialPrompt={aiInitialPrompt}
                      initialDocumentMode={aiInitialDocumentMode}
                      onConsumeInitial={() => {
                        setAiInitialCapture(null);
                        setAiInitialPrompt('');
                        setAiInitialDocumentMode('');
                      }}
                      onToggleDock={() => setWorkbenchMode('floating')}
                      onClose={() => setAiDrawerOpen(false)}
                      onOpenSettingsAi={() => {
                        setSettingsInitialTab('ai');
                        setShowSettings(true);
                      }}
                      onOpenSettingsMobile={() => {
                        setSettingsInitialTab('mobile');
                        setShowSettings(true);
                      }}
                      aiEnabled={aiEnabled}
                  onOpenOptimizer={(g) => setOptimizerGame(g)}
                      onGamesUpdated={(updated) => setGames(updated)}
                      onSettingsUpdated={(updated) => setSettings(updated)}
                      onLaunchGame={(id) => handleLaunchGame(id)}
                      onSelectDetail={(id) => handleOpenDetail(id)}
                      onToast={showToast}
                    />
                  ) : null}
                </div>
              </aside>
            </>
          )}
          </div>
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
              inputMode={inputMode}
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
              aiEnabled={aiEnabled}
              onOpenAi={() => {
                setWorkbenchPanel('ai');
                setAiDrawerOpen(true);
              }}
              onOpenSearch={(letter = '') => {
                setCommandLetter(letter);
                setCommandOpen(true);
              }}
              onExitBigPicture={() => toggleBigPicture(false)}
            />
          )}
        </AnimatePresence>

        {/* Console Detail Controller HUD (when inside Big Picture detail view) */}
        {bigPictureMode && selectedGame && !editingGame && !showSettings && !deleteCandidate && !commandOpen && (
          <ControllerHud
            visible={inputMode === 'gamepad'}
            glyphFamily={glyphFamily}
            hints={[
              { key: 'confirm', label: 'Eksekusi' },
              { key: 'quickPlay', label: 'Favorit' },
              { key: 'secondary', label: 'Edit' },
              { key: 'back', label: 'Kembali' },
            ]}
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
            className="fixed z-50 w-52 rounded-xl bg-[#071801]/96 backdrop-blur-xl border border-[#D8FF3D]/35 shadow-[0_20px_50px_rgba(0,0,0,0.88)] py-1.5"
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
          initialLetter={commandLetter}
          games={games}
          runningMap={runningMap}
          onClose={() => {
            setCommandOpen(false);
            setCommandLetter('');
          }}
          onSelectDetail={handleOpenDetail}
          onLaunch={handleLaunchGame}
        />

        {/* Cinematic Console Launch Overlay */}
        <LaunchOverlay game={launchingGame} onSkip={handleSkipLaunch} />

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
          onOpenAiCompanion={aiEnabled ? () => setAiDrawerOpen(true) : undefined}
          onQuickCaptureAi={aiEnabled ? async () => {
            const cap = await window.api.aiCaptureScreen();
            if (cap?.ok) setAiInitialCapture(cap);
            setAiDrawerOpen(true);
          } : undefined}
        />

        {/* AI Companion Floating Slide-Over Drawer (when undocked or narrow screen) */}
        <AiCompanionDrawer
          open={aiEnabled && aiDrawerOpen && !isWorkbenchDockedOpen}
          activeGame={runningGames[0] || null}
          selectedGame={selectedGame || (bigPictureMode ? filteredGames[focusedGridIndex] || null : null)}
          games={games}
          settings={settings}
          initialCapture={aiInitialCapture}
          initialPrompt={aiInitialPrompt}
          initialDocumentMode={aiInitialDocumentMode}
          onConsumeInitial={() => {
            setAiInitialCapture(null);
            setAiInitialPrompt('');
            setAiInitialDocumentMode('');
          }}
          onToggleDock={isWideDesktop && !bigPictureMode ? () => setWorkbenchMode('docked') : undefined}
          onClose={() => setAiDrawerOpen(false)}
          onOpenSettingsAi={() => {
            setAiDrawerOpen(false);
            setSettingsInitialTab('ai');
            setShowSettings(true);
          }}
          onOpenSettingsMobile={() => {
            setAiDrawerOpen(false);
            setSettingsInitialTab('mobile');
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
            aiEnabled={aiEnabled}
            onClose={() => setOptimizerGame(null)}
            onAskAiOptimize={aiEnabled ? (_g, prompt) => {
              setAiInitialPrompt(prompt);
              setWorkbenchPanel('ai');
              setAiDrawerOpen(true);
            } : undefined}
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

        {((fallbackMapOpen && !isWorkbenchDockedOpen) || mapExpandedModal) && (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
            onClick={() => {
              setMapExpandedModal(false);
              if (!isWorkbenchDockedOpen) setFallbackMapOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="unr-modal-panel w-[92vw] max-w-6xl h-[86vh] overflow-hidden flex flex-col"
            >
              <InteractiveMapPanel
                gameId={selectedGame?.id || runningGames[0]?.id || 'global'}
                gameName={selectedGame?.name || runningGames[0]?.name || 'Umum'}
                onToggleExpand={
                  isWideDesktop && workbenchMode === 'docked'
                    ? () => setMapExpandedModal(false)
                    : undefined
                }
                onClose={() => {
                  setMapExpandedModal(false);
                  if (!isWorkbenchDockedOpen) setFallbackMapOpen(false);
                }}
                onAskAiFindMap={aiEnabled ? (name, intent, targetUrl) => {
                  setMapExpandedModal(false);
                  if (!isWorkbenchDockedOpen) setFallbackMapOpen(false);
                  setWorkbenchPanel('ai');
                  setAiInitialPrompt(
                    intent === 'import_web' && targetUrl
                      ? `Inspeksi peta web "${targetUrl}" untuk game "${name}" menggunakan tool inspect_web_map (dan endpoint JSON/GeoJSON open-source yang ditemukan). Lalu susun blok gc-action import_native_map_recipe agar launcher mengimpornya menjadi Peta Native offline. Jika situs terproteksi Cloudflare/komersial, sarankan tetap memakai mode Peta Web (set_game_map).`
                      : intent === 'native'
                        ? `Carikan peta web open-source untuk game "${name}" lalu inspeksi endpoint JSON/tile-nya dengan tool inspect_web_map dan susun gc-action import_native_map_recipe; atau jika tidak ada peta web open-source, scan folder instalasi/save game "${name}" menggunakan scan_game_files / read_file untuk merakit gc-action save_native_map_pack.`
                        : `Carikan URL peta interaktif web terbaik yang gratis dan paling lengkap untuk game "${name}" menggunakan search_game_wiki bila perlu, lalu sertakan blok gc-action set_game_map agar saya bisa langsung simpan dan buka petanya.`
                  );
                  setAiDrawerOpen(true);
                } : undefined}
              />
            </div>
          </div>
        )}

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
            onImportDecompBuddy={handleImportDecompBuddy}
            onImportAllLaunchers={handleImportAllLaunchers}
            onScanEmulator={handleScanEmulator}
            onExportJson={handleExportJson}
            onImportJson={handleImportJson}
          />
        )}

        {/* Delete Confirmation Modal */}
        {deleteCandidate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4">
            <div data-modal-root="delete-confirm" className="unr-modal-panel w-full max-w-sm p-6">
              <h3 className="text-base font-bold text-white mb-2">Hapus Game dari Library?</h3>
              <p className="text-xs text-[#DCEBD2]/75 mb-5 leading-relaxed">
                &ldquo;{deleteCandidate.name}&rdquo; akan dihapus dari daftar UNRENDERED LAUNCHER. File game asli di disk Anda tidak akan disentuh.
              </p>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  data-nav-item="true"
                  onClick={() => setDeleteCandidate(null)}
                  className={`gb-focus px-4 py-2 rounded-[10px] unr-modal-surface hover:border-white/25 text-xs font-semibold text-white transition ${
                    showFocusRings && deleteFocusIndex === 0 ? 'gp-focus' : ''
                  }`}
                >
                  Batal
                </button>
                <button
                  type="button"
                  data-nav-item="true"
                  onClick={handleConfirmDelete}
                  className={`gb-focus px-4 py-2 rounded-[10px] bg-[#FF3B3B] hover:bg-[#DC2626] text-xs font-bold text-white transition ${
                    showFocusRings && deleteFocusIndex === 1 ? 'gp-focus' : ''
                  }`}
                >
                  Hapus
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Panduan Pintasan Keyboard & Controller (?) */}
        {shortcutsOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4"
            onClick={() => setShortcutsOpen(false)}
          >
            <div
              data-modal-root="shortcuts"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              className="unr-modal-panel w-full max-w-lg overflow-hidden flex flex-col"
            >
              <div className="unr-modal-header px-5 py-3.5 flex items-center justify-between gap-3">
                <div>
                  <h3 className="unr-tech text-xs text-white tracking-wider">PANDUAN PINTAS</h3>
                  <p className="text-[11px] text-[#DCEBD2]/65 mt-0.5">
                    Tekan <code className="text-[var(--theme-accent)] font-mono">Ctrl+Shift+O</code> saat bermain untuk akses cepat Game Bar.
                  </p>
                </div>
                <button
                  type="button"
                  data-nav-item="true"
                  autoFocus
                  onClick={() => setShortcutsOpen(false)}
                  className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-[var(--theme-accent)] hover:bg-white/10 transition shrink-0"
                  aria-label="Tutup Panduan Pintas"
                >
                  <CloseIcon className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div>
                  <div className="unr-kicker text-[7px] text-[var(--theme-accent)] mb-2">UTAMA</div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {[
                      ['Ctrl+Shift+O', 'Buka Game Bar Overlay saat bermain'],
                      ['Ctrl+Shift+G', 'Buka / fokuskan Launcher & Mode Konsol'],
                      ['Ctrl+K', 'Cari Game Cepat'],
                      ['Ctrl+\\', aiEnabled ? 'Buka / tutup Workbench AI & Peta' : 'Buka / tutup Panel Peta Interaktif'],
                    ].map(([keys, desc]) => (
                      <div key={keys} className="flex items-center justify-between px-3 py-2 rounded-[10px] unr-modal-surface">
                        <span className="text-[#DCEBD2]/85">{desc}</span>
                        <kbd className="px-2 py-0.5 rounded-md bg-white/8 border border-[rgba(var(--theme-accent-rgb),0.35)] font-mono text-[10px] text-[var(--theme-accent)] shrink-0">{keys}</kbd>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="unr-kicker text-[7px] text-[var(--theme-accent)] mb-2">IN-GAME CEPAT</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {[
                      ...(aiEnabled
                        ? [
                            ['Ctrl+Shift+A', 'Tanya AI / Lihat Layar'],
                            ['Ctrl+Shift+T', 'Terjemahkan Layar'],
                            ['Ctrl+Shift+B', 'Baca Buku / Surat'],
                          ]
                        : []),
                      ['Ctrl+Shift+M', 'Peta Interaktif'],
                      ['Ctrl+Shift+S', 'Screenshot Cepat'],
                    ].map(([keys, desc]) => (
                      <div key={keys} className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[10px] unr-modal-surface">
                        <span className="text-[#DCEBD2]/80 truncate">{desc}</span>
                        <kbd className="px-1.5 py-0.5 rounded-md bg-white/8 border border-white/15 font-mono text-[10px] text-white shrink-0">{keys}</kbd>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="unr-kicker text-[7px] text-[var(--theme-accent)] mb-2">CONTROLLER</div>
                  <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                    <div className="px-3 py-2 rounded-[10px] unr-modal-surface">
                      <div className="font-bold text-[var(--theme-accent)]">Guide / Home</div>
                      <div className="text-[#DCEBD2]/70 mt-0.5">Game Bar / Konsol</div>
                    </div>
                    <div className="px-3 py-2 rounded-[10px] unr-modal-surface">
                      <div className="font-bold text-[var(--theme-accent)]">LB / RB</div>
                      <div className="text-[#DCEBD2]/70 mt-0.5">Pindah Tab</div>
                    </div>
                    <div className="px-3 py-2 rounded-[10px] unr-modal-surface">
                      <div className="font-bold text-[var(--theme-accent)]">Menu / Options</div>
                      <div className="text-[#DCEBD2]/70 mt-0.5">Control Center</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 34px Anchored Bottom HUD Rail (replaces overlapping corner pills) */}
        {!bigPictureMode && (
          <AnchoredBottomHud
            totalGames={games.length}
            runningGame={runningGames[0] || null}
            activeDownload={activePage !== 'downloads' && !importProgress ? activeDownloads[0] || null : null}
            importProgress={importProgress}
            scanMinimized={scanOverlayMinimized}
            inputMode={inputMode}
            glyphFamily={glyphFamily}
            contextTitle={
              selectedGame
                ? 'UNRENDERED // DETAIL'
                : activePage === 'downloads'
                  ? 'UNRENDERED // DISCOVER'
                  : 'UNRENDERED // LIBRARY'
            }
            onOpenDownloads={() => {
              setSelectedGameId(null);
              setDownloadsTab('queue');
              setActivePage('downloads');
            }}
            onRestoreScan={() => setScanOverlayMinimized(false)}
            onOpenShortcuts={() => setShortcutsOpen(true)}
            desktopHints={
              selectedGame
                ? [
                    { key: 'P', label: 'Mainkan' },
                    { key: 'ESC', label: 'Kembali' },
                    { key: 'CTRL+\\', label: 'Workbench', purple: true },
                    { key: 'CTRL+K', label: 'Cari' },
                  ]
                : [
                    { key: 'ENTER', label: 'Buka' },
                    { key: 'P', label: 'Mainkan' },
                    { key: 'CTRL+K', label: 'Cari' },
                    { key: 'CTRL+\\', label: 'Workbench', purple: true },
                  ]
            }
            gamepadHints={
              selectedGame
                ? [
                    { key: 'confirm', label: 'Eksekusi' },
                    { key: 'bumpers', label: 'Tab' },
                    { key: 'quickPlay', label: 'Favorit' },
                    { key: 'back', label: 'Kembali' },
                  ]
                : [
                    { key: 'confirm', label: 'Detail' },
                    { key: 'quickPlay', label: 'Mainkan' },
                    { key: 'bumpers', label: 'Filter' },
                    { key: 'view', label: 'Console' },
                  ]
            }
          />
        )}

        {/* Floating Background Decomp / Recomp Setup Progress Card */}
        <AnimatePresence>
          {!bigPictureMode &&
            activeDecompJob &&
            (activeDecompJob.status === 'running' ||
              activeDecompJob.status === 'done' ||
              activeDecompJob.status === 'error') &&
            (!decompSetupModal || decompModalHidden || activePage !== 'downloads') && (
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.97 }}
                transition={{ duration: 0.18 }}
                className={`fixed right-6 z-40 w-80 rounded-2xl bg-[#071801]/95 backdrop-blur-xl border p-4 shadow-2xl ${
                  activeDecompJob.status === 'error'
                    ? 'border-rose-400/55'
                    : activeDecompJob.status === 'done'
                      ? 'border-emerald-400/55'
                      : 'border-[#D8FF3D]/55'
                } ${
                  updaterState &&
                  (updaterState.status === 'downloading' ||
                    updaterState.status === 'downloaded' ||
                    (updaterState.status === 'available' &&
                      dismissedUpdateVersion !== updaterState.latestVersion))
                    ? 'bottom-56'
                    : 'bottom-12'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#D8FF3D]/15 text-[#D8FF3D]">
                        {activeDecompJob.mode === 'ai' ? 'AI Setup' : 'Setup Port'}
                      </span>
                      {activeDecompJob.status === 'running' && activeDecompJob.startedAt && decompClockTick >= 0 && (
                        <span className="text-[10.5px] font-mono text-[#DCEBD2]/70">
                          {(() => {
                            const sec = Math.max(0, Math.floor((Date.now() - activeDecompJob.startedAt) / 1000));
                            const m = Math.floor(sec / 60);
                            const s = sec % 60;
                            return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
                          })()}
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-bold text-white truncate mt-1">
                      {activeDecompJob.title || 'Port PC'}
                    </div>
                  </div>
                  {activeDecompJob.status !== 'running' && (
                    <button
                      type="button"
                      onClick={() => {
                        window.api.clearActiveDecompJob?.();
                        setActiveDecompJob(null);
                      }}
                      className="p-1 rounded-lg text-[#DCEBD2]/60 hover:text-white hover:bg-white/10"
                      aria-label="Tutup kartu setup"
                    >
                      <CloseIcon className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {activeDecompJob.status === 'running' && (
                  <>
                    <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[#DCEBD2]/85">
                      <span className="truncate">{activeDecompJob.detail || activeDecompJob.phase}</span>
                      <span className="font-mono font-bold text-[#D8FF3D] shrink-0">
                        {activeDecompJob.percent ?? 0}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-[#12340A] overflow-hidden">
                      <div
                        className="h-full bg-[#D8FF3D] transition-all duration-300"
                        style={{ width: `${activeDecompJob.percent ?? 0}%` }}
                      />
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      {decompSetupModal && (
                        <button
                          type="button"
                          onClick={() => {
                            setActivePage('downloads');
                            setDecompModalHidden(false);
                          }}
                          className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-[11px] font-extrabold text-[#071801]"
                        >
                          Lihat Detail
                        </button>
                      )}
                      {activeDecompJob.jobId && (
                        <button
                          type="button"
                          onClick={() => window.api.cancelDecompInstall?.(activeDecompJob.jobId)}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-[11px] font-bold text-rose-200"
                        >
                          Batalkan
                        </button>
                      )}
                    </div>
                  </>
                )}

                {activeDecompJob.status === 'done' && (
                  <>
                    <p className="mt-1.5 text-[11px] text-emerald-200">
                      {activeDecompJob.detail || 'Setup selesai & siap dimainkan!'}
                    </p>
                    <div className="mt-3 flex items-center gap-2">
                      {activeDecompJob.installedGameId && (
                        <button
                          type="button"
                          onClick={() => {
                            const gId = activeDecompJob.installedGameId;
                            window.api.clearActiveDecompJob?.();
                            setActiveDecompJob(null);
                            setDecompSetupModal(null);
                            setActivePage('library');
                            handleOpenDetail(gId);
                          }}
                          className="flex-1 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-[11px] font-extrabold text-[#071801]"
                        >
                          Buka Game
                        </button>
                      )}
                      {decompSetupModal && (
                        <button
                          type="button"
                          onClick={() => {
                            setActivePage('downloads');
                            setDecompModalHidden(false);
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-[#12340A] border border-white/15 text-[11px] font-semibold text-white"
                        >
                          Lihat Modal
                        </button>
                      )}
                    </div>
                  </>
                )}

                {activeDecompJob.status === 'error' && (
                  <>
                    <p className="mt-1.5 text-[11px] text-rose-200 line-clamp-3">
                      {activeDecompJob.error || activeDecompJob.detail || 'Setup port gagal.'}
                    </p>
                    {decompSetupModal && (
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setActivePage('downloads');
                            setDecompModalHidden(false);
                          }}
                          className="flex-1 px-3 py-1.5 rounded-lg bg-rose-400/25 border border-rose-300/40 text-[11px] font-bold text-white"
                        >
                          Lihat Error
                        </button>
                      </div>
                    )}
                  </>
                )}
              </motion.div>
            )}
        </AnimatePresence>

        {/* App Update Confirmation Card (GitHub Releases) */}
        <AnimatePresence>
          {!bigPictureMode &&
            updaterState &&
            (updaterState.status === 'downloading' ||
              updaterState.status === 'downloaded' ||
              (updaterState.status === 'available' &&
                dismissedUpdateVersion !== updaterState.latestVersion)) && (
              <motion.div
                initial={{ opacity: 0, y: 12, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 12, scale: 0.97 }}
                transition={{ duration: 0.18 }}
                className="fixed bottom-12 right-6 z-50 w-80 rounded-2xl bg-[#071801]/95 backdrop-blur-xl border border-[#D8FF3D]/55 p-4 shadow-2xl"
              >
                {updaterState.status === 'available' && (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-[#D8FF3D]">
                          Update Tersedia
                        </div>
                        <div className="text-sm font-bold text-white mt-0.5">
                          UNRENDERED v{updaterState.latestVersion}
                        </div>
                        <div className="text-[11px] text-[#DCEBD2]/70">
                          Versi terinstal: v{updaterState.currentVersion}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDismissedUpdateVersion(updaterState.latestVersion || '')}
                        className="p-1 rounded-lg text-[#DCEBD2]/60 hover:text-white hover:bg-white/10"
                        aria-label="Tutup notifikasi update"
                      >
                        <CloseIcon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {updaterState.releaseNotes && (
                      <p className="mt-2 text-[11px] text-[#DCEBD2]/80 whitespace-pre-line line-clamp-3">
                        {updaterState.releaseNotes}
                      </p>
                    )}
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await window.api.updaterDownload?.();
                          if (res && res.ok === false && res.error) {
                            showToast(res.error, 'error');
                          }
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] transition"
                      >
                        <DownloadIcon className="w-3.5 h-3.5" />
                        Unduh Update
                      </button>
                      <button
                        type="button"
                        onClick={() => setDismissedUpdateVersion(updaterState.latestVersion || '')}
                        className="px-3 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-[#DCEBD2]"
                      >
                        Nanti
                      </button>
                    </div>
                  </>
                )}

                {updaterState.status === 'downloading' && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-white">
                        Mengunduh v{updaterState.latestVersion}...
                      </div>
                      <div className="text-xs font-bold text-[#D8FF3D]">
                        {updaterState.progressPercent || 0}%
                      </div>
                    </div>
                    <div className="mt-2 h-2 w-full rounded-full bg-[#12340A] overflow-hidden">
                      <div
                        className="h-full bg-[#D8FF3D] transition-all duration-200"
                        style={{ width: `${updaterState.progressPercent || 0}%` }}
                      />
                    </div>
                    {updaterState.bytesPerSecond > 0 && (
                      <div className="mt-1.5 text-[11px] text-[#DCEBD2]/70">
                        {(updaterState.bytesPerSecond / (1024 * 1024)).toFixed(1)} MB/s
                      </div>
                    )}
                  </>
                )}

                {updaterState.status === 'downloaded' && (
                  <>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#D8FF3D]">
                      Siap Dipasang
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      Update v{updaterState.latestVersion} Selesai Diunduh
                    </div>
                    <p className="mt-1 text-[11px] text-[#DCEBD2]/75">
                      Launcher akan restart otomatis untuk memasang pembaruan. Data game dan tool tersimpan tetap aman.
                    </p>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => window.api.updaterInstall?.()}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] transition"
                      >
                        Restart &amp; Pasang
                      </button>
                      <button
                        type="button"
                        onClick={() => setUpdaterState((prev) => (prev ? { ...prev, status: 'idle' } : prev))}
                        className="px-3 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-[#DCEBD2]"
                      >
                        Nanti
                      </button>
                    </div>
                  </>
                )}
              </motion.div>
            )}
        </AnimatePresence>

        {/* Toast Notification */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className={`fixed top-16 right-6 z-50 px-4 py-2.5 rounded-xl backdrop-blur-xl border shadow-xl text-xs font-medium ${
                toast.type === 'error'
                  ? 'bg-[#2A0B0B]/92 border-[#FF3B3B]/60 text-[#FFB4B4]'
                  : toast.type === 'success'
                    ? 'bg-[#0D2405]/94 border-[#D8FF3D]/60 text-[#D8FF3D]'
                    : 'bg-[#071801]/94 border-white/16 text-white'
              }`}
            >
              {toast.message}
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}
