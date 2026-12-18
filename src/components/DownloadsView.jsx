import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  SlidersIcon,
  SparklesIcon,
  TrashIcon,
} from './Icons.jsx';
import { CatalogPosterCard } from './CatalogPosterCard.jsx';
import { CollectorCase3D } from './CollectorCase3D.jsx';
import { DecompSetupModal } from './DecompSetupModal.jsx';
import { GameCover } from './GameCover.jsx';
import { WebGLAuroraCanvas } from './WebGLAuroraCanvas.jsx';
import { playHoverTick, playStageLock } from '../utils/uiSound.js';
import logoSubHead from '../assets/unrendered/logo/logo-sub-head.png';

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b <= 0) return '0 B';
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatSpeed(bps) {
  const s = Number(bps) || 0;
  if (s <= 0) return '';
  if (s < 1024 * 1024) return `${(s / 1024).toFixed(0)} KB/s`;
  return `${(s / (1024 * 1024)).toFixed(1)} MB/s`;
}

function formatEta(sec) {
  const s = Number(sec) || 0;
  if (s <= 0) return '';
  if (s < 60) return `${s} dtk`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} mnt ${s % 60} dtk`;
  return `${Math.floor(m / 60)} jam ${m % 60} mnt`;
}

const STATUS_BADGE = {
  downloading: { label: 'Mengunduh', cls: 'bg-[rgba(var(--theme-accent-rgb),0.16)] text-[var(--theme-accent)] border-[rgba(var(--theme-accent-rgb),0.35)]' },
  extracting: { label: 'Mengekstrak .zip', cls: 'bg-[#A78BFA]/15 text-[#C4B5FD] border-[#A78BFA]/30' },
  paused: { label: 'Dijeda', cls: 'bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/30' },
  completed: { label: 'Selesai', cls: 'bg-[#34D399]/15 text-[#34D399] border-[#34D399]/30' },
  'handed-off': { label: 'Client Torrent / OS', cls: 'bg-[#66C0F4]/15 text-[#66C0F4] border-[#66C0F4]/30' },
  canceled: { label: 'Dibatalkan', cls: 'bg-white/10 text-[#DCEBD2]/65 border-white/10' },
  error: { label: 'Gagal', cls: 'bg-[#DC2626]/15 text-[#F87171] border-[#F87171]/30' },
};

function buildDefaultManifestSettingsMap(manifestSettings = []) {
  const out = {};
  for (const s of Array.isArray(manifestSettings) ? manifestSettings : []) {
    if (!s?.id || !Array.isArray(s.choices) || s.choices.length === 0) continue;
    const defEntries = Object.entries(s.defaults || {});
    let matched = null;
    if (defEntries.length > 0) {
      matched = s.choices.find((c) =>
        defEntries.every(([k, v]) => String(c.set?.[k] ?? '') === String(v))
      );
    }
    out[s.id] = matched?.label || s.choices[0].label || '';
  }
  return out;
}

export function DownloadsView({
  settings,
  downloads,
  initialTab = 'browse',
  themePreset = 'unrendered',
  ambientPalette = { primary: '216, 255, 61', secondary: '136, 76, 250', luminance: 0.48 },
  isSuspended = false,
  uiSoundsEnabled = true,
  cardAspect = '2:3',
  onChangeCardAspect,
  density = 'comfortable',
  onChangeDensity,
  onHeaderSolidChange,
  onDownloadsChange,
  onLibraryRefresh,
  onOpenGame,
  onToast,
  decompSetupModal: extDecompSetupModal,
  setDecompSetupModal: extSetDecompSetupModal,
  decompModalHidden: extDecompModalHidden,
  setDecompModalHidden: extSetDecompModalHidden,
  activeDecompJob = null,
}) {
  const resolveSourceFromInitial = (init) => {
    if (init === 'queue') return 'queue';
    if (init === 'sources') return 'custom';
    return 'freetogame';
  };

  const [activeSource, setActiveSource] = useState(() => resolveSourceFromInitial(initialTab));
  const [byosModalOpen, setByosModalOpen] = useState(() => initialTab === 'sources');
  const [repoModalOpen, setRepoModalOpen] = useState(false);
  const [filterPopoverOpen, setFilterPopoverOpen] = useState(false);
  const [popoverAbove, setPopoverAbove] = useState(false);
  const [localAspect, setLocalAspect] = useState(cardAspect || '2:3');
  const [localDensity, setLocalDensity] = useState(density || 'comfortable');

  const effectiveAspect = onChangeCardAspect ? cardAspect : localAspect;
  const effectiveDensity = onChangeDensity ? density : localDensity;
  const setEffectiveAspect = onChangeCardAspect || setLocalAspect;
  const setEffectiveDensity = onChangeDensity || setLocalDensity;

  const [ftgItems, setFtgItems] = useState([]);
  const [ftgLoading, setFtgLoading] = useState(false);
  const [ftgGenre, setFtgGenre] = useState('all');

  const [steamQuery, setSteamQuery] = useState('');
  const [steamItems, setSteamItems] = useState([]);
  const [steamLoading, setSteamLoading] = useState(false);

  const [customSources, setCustomSources] = useState([]);
  const [customItemsMap, setCustomItemsMap] = useState({});
  const [newFeedUrl, setNewFeedUrl] = useState('');
  const [addingFeed, setAddingFeed] = useState(false);

  const [browseSearch, setBrowseSearch] = useState('');

  // Decomp & Recomp Hub state
  const [decompGames, setDecompGames] = useState([]);
  const [decompGameRomMatches, setDecompGameRomMatches] = useState({});
  const [decompLoading, setDecompLoading] = useState(false);
  const [decompSourceMeta, setDecompSourceMeta] = useState({ source: '', updatedAt: '', stale: false });
  const [decompConsole, setDecompConsole] = useState('all');
  const [decompTypeFilter, setDecompTypeFilter] = useState('all');
  const [decompSort, setDecompSort] = useState('popular');
  const [decompVisibleCount, setDecompVisibleCount] = useState(48);
  const [decompPlayableOnly, setDecompPlayableOnly] = useState(false);
  const [showWipDecomp, setShowWipDecomp] = useState(false);
  const [repoPasteUrl, setRepoPasteUrl] = useState('');
  const [localDecompSetupModal, setLocalDecompSetupModal] = useState(null);
  const [localDecompModalHidden, setLocalDecompModalHidden] = useState(false);
  const [showReadmePreview, setShowReadmePreview] = useState(false);
  const [decompStableOnly, setDecompStableOnly] = useState(false);

  const decompSetupModal = extSetDecompSetupModal ? extDecompSetupModal : localDecompSetupModal;
  const setDecompSetupModal = extSetDecompSetupModal || setLocalDecompSetupModal;
  const decompModalHidden = extSetDecompModalHidden ? Boolean(extDecompModalHidden) : localDecompModalHidden;
  const setDecompModalHidden = extSetDecompModalHidden || setLocalDecompModalHidden;

  // Download Setup / Manual Modal
  const [setupModal, setSetupModal] = useState(null);
  const [metaPreview, setMetaPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Living Stage & Scroll Optimization State (matches Home)
  const [stageInView, setStageInView] = useState(true);
  const [stageItemId, setStageItemId] = useState(null);
  const [dwellingItemId, setDwellingItemId] = useState(null);
  const [stageNavDir, setStageNavDir] = useState(1);
  const [stageWipeSeq, setStageWipeSeq] = useState(0);

  const scrollRef = useRef(null);
  const topSentinelRef = useRef(null);
  const stageSentinelRef = useRef(null);
  const railRef = useRef(null);
  const commandBarRef = useRef(null);
  const scrollIdleTimerRef = useRef(null);
  const dwellTimerRef = useRef(null);
  const lastIdxRef = useRef(0);
  const onHeaderSolidRef = useRef(onHeaderSolidChange);
  onHeaderSolidRef.current = onHeaderSolidChange;

  useEffect(() => {
    setActiveSource(resolveSourceFromInitial(initialTab));
    if (initialTab === 'sources') setByosModalOpen(true);
  }, [initialTab]);

  // Zero-re-render header solid toggle + off-screen Living Stage GPU pause + passive scroll gate
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const ent of entries) {
          if (ent.target === topSentinelRef.current) {
            onHeaderSolidRef.current?.(!ent.isIntersecting);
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
      onHeaderSolidRef.current?.(false);
    };
  }, []);

  // Close active popover or Downloads sub-modal on Escape without exiting DownloadsView
  useEffect(() => {
    const anyOpen =
      filterPopoverOpen ||
      Boolean(setupModal) ||
      byosModalOpen ||
      repoModalOpen ||
      Boolean(decompSetupModal && !decompModalHidden);
    if (!anyOpen) return undefined;

    const onWinClick = () => {
      if (filterPopoverOpen) setFilterPopoverOpen(false);
    };
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      if (filterPopoverOpen) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setFilterPopoverOpen(false);
      } else if (setupModal) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setSetupModal(null);
      } else if (byosModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setByosModalOpen(false);
      } else if (repoModalOpen) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setRepoModalOpen(false);
      }
    };
    window.addEventListener('click', onWinClick);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('click', onWinClick);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [filterPopoverOpen, setupModal, byosModalOpen, repoModalOpen, decompSetupModal, decompModalHidden]);

  useEffect(() => {
    return () => {
      if (dwellTimerRef.current) clearTimeout(dwellTimerRef.current);
    };
  }, []);

  // Load FreeToGame & Custom Sources on mount
  useEffect(() => {
    let mounted = true;
    (async () => {
      setFtgLoading(true);
      const [ftgRes, srcList] = await Promise.all([
        window.api.getFreeToGameCatalog(false),
        window.api.listCustomSources(),
      ]);
      if (!mounted) return;
      setFtgLoading(false);
      if (ftgRes?.items) setFtgItems(ftgRes.items);
      if (Array.isArray(srcList)) {
        setCustomSources(srcList);
        for (const src of srcList) {
          window.api.refreshCustomSource(src.id).then((r) => {
            if (mounted && r?.items) {
              setCustomItemsMap((prev) => ({ ...prev, [src.id]: r.items }));
            }
          });
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (activeSource !== 'decomp' || decompGames.length > 0) return;
    let alive = true;
    setDecompLoading(true);
    window.api
      .getDecompCatalog?.({ forceRefresh: false })
      .then((res) => {
        if (!alive || !res) return;
        setDecompGames(Array.isArray(res.games) ? res.games : []);
        setDecompGameRomMatches(res.gameRomMatches || {});
        setDecompSourceMeta({
          source: res.source || '',
          updatedAt: res.updatedAt || '',
          stale: Boolean(res.stale),
        });
      })
      .finally(() => {
        if (alive) setDecompLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [activeSource, decompGames.length]);

  const decompConsoles = useMemo(() => {
    const set = new Set();
    for (const g of decompGames) {
      if (g.console) set.add(g.console);
    }
    return ['all', ...Array.from(set).sort()];
  }, [decompGames]);

  useEffect(() => {
    setDecompVisibleCount(48);
  }, [decompConsole, decompTypeFilter, decompSort, decompPlayableOnly, showWipDecomp, browseSearch]);

  const filteredDecompAll = useMemo(() => {
    const q = browseSearch.trim().toLowerCase();
    const filtered = decompGames
      .filter((g) => (showWipDecomp || decompTypeFilter === 'wip' ? true : Boolean(g.hasRelease)))
      .filter((g) =>
        decompConsole === 'all'
          ? true
          : g.console === decompConsole || (g.consoles || []).includes(decompConsole)
      )
      .filter((g) => {
        if (decompTypeFilter === 'all') return true;
        if (decompTypeFilter === 'released') return Boolean(g.hasRelease);
        if (decompTypeFilter === 'top') return Boolean(g.topPick > 0 || (g.score || 0) >= 4.0);
        if (decompTypeFilter === 'browser') return Boolean(g.browserPlayable);
        if (decompTypeFilter === 'wip') return !g.hasRelease;
        return (g.portTypes || []).includes(decompTypeFilter);
      })
      .filter((g) => (decompPlayableOnly ? Boolean(decompGameRomMatches[g.gameKey]?.playable) : true))
      .filter((g) =>
        !q
          ? true
          : String(g.title || '').toLowerCase().includes(q) ||
            String(g.console || '').toLowerCase().includes(q) ||
            String(g.metadata?.description || '').toLowerCase().includes(q) ||
            (g.repos || []).some(
              (r) =>
                String(r.project || '').toLowerCase().includes(q) ||
                String(r.owner || '').toLowerCase().includes(q) ||
                String(r.repo || '').toLowerCase().includes(q)
            )
      );

    if (decompSort === 'stars') {
      return [...filtered].sort((a, b) => (b.stars || 0) - (a.stars || 0));
    }
    if (decompSort === 'updated') {
      return [...filtered].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    }
    if (decompSort === 'az') {
      return [...filtered].sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    }
    return filtered;
  }, [
    decompGames,
    decompConsole,
    decompTypeFilter,
    decompSort,
    decompPlayableOnly,
    showWipDecomp,
    decompGameRomMatches,
    browseSearch,
  ]);

  const visibleDecomp = useMemo(
    () => filteredDecompAll.slice(0, decompVisibleCount),
    [filteredDecompAll, decompVisibleCount]
  );

  const selectRepoAndAnalyze = async (repoItem, modalSeed = null) => {
    const repoUrl = repoItem?.repoUrl || '';
    if (!repoUrl) return;
    setShowReadmePreview(false);
    setDecompSetupModal((prev) => ({
      ...(modalSeed || prev || {}),
      selectedRepo: repoItem,
      repoLoading: true,
      repoError: '',
      plan: null,
      snapshot: null,
      usedAi: false,
      userFiles: {},
      verifications: {},
      installedGame: null,
    }));

    const res = await window.api.analyzeDecompRepo?.({
      repoUrl,
      catalogItem: repoItem,
      useAi: false,
    });
    if (!res?.ok) {
      setDecompSetupModal((prev) =>
        prev ? { ...prev, repoLoading: false, repoError: res?.error || 'Gagal membaca repositori.' } : null
      );
      return;
    }

    const autoUserFiles = {};
    const autoVerifications = {};
    (res.plan?.requiredFiles || []).forEach((req, idx) => {
      const matched = res.autoMatchedRoms?.[idx];
      if (matched?.path) {
        autoUserFiles[idx] = matched.path;
        autoVerifications[idx] = {
          ok: true,
          header: matched,
          warnings: [],
          autoMatched: !matched.autoMatchedKey,
          autoMatchedKey: Boolean(matched.autoMatchedKey),
        };
      }
    });

    const defaultOptionMap = {};
    for (const opt of res.plan?.prepare?.options || []) {
      if (opt?.id) defaultOptionMap[opt.id] = Boolean(opt.default);
    }
    const defaultSettingsMap = buildDefaultManifestSettingsMap(res.plan?.manifestSettings || []);

    setDecompSetupModal((prev) =>
      prev && prev.selectedRepo?.repoUrl === repoUrl
        ? {
            ...prev,
            repoLoading: false,
            plan: res.plan,
            snapshot: res.snapshot || null,
            usedAi: Boolean(res.usedAi),
            userFiles: autoUserFiles,
            verifications: autoVerifications,
            selectedPrepareOptions: defaultOptionMap,
            selectedSettings: defaultSettingsMap,
            localPackagePath: '',
            missingRuntimes: [],
          }
        : prev
    );
  };

  const applyDecompMetadataResult = (gameGroup, res) => {
    if (!res?.ok) {
      setDecompSetupModal((prev) => (prev ? { ...prev, metaLoading: false } : null));
      return;
    }
    const updatedGroup = {
      ...gameGroup,
      title: res.matchedName || gameGroup.baseTitle || gameGroup.title,
      cover: res.cover || gameGroup.cover,
      hero: res.hero || gameGroup.hero,
      logo: res.logo || gameGroup.logo,
      metadata: res.metadata
        ? {
            ...(gameGroup.metadata || {}),
            ...res.metadata,
            genres: res.metadata.genres?.length ? res.metadata.genres : gameGroup.metadata?.genres || [],
            description: res.metadata.description || gameGroup.metadata?.description || '',
          }
        : gameGroup.metadata,
      apiMetaFetched: true,
    };
    setDecompGames((prev) => prev.map((g) => (g.gameKey === gameGroup.gameKey ? updatedGroup : g)));
    setDecompSetupModal((prev) =>
      prev && prev.gameGroup?.gameKey === gameGroup.gameKey
        ? { ...prev, gameGroup: updatedGroup, metaLoading: false }
        : prev
    );
  };

  const refreshDecompGameMetadata = async (gameGroup) => {
    if (!gameGroup) return;
    setDecompSetupModal((prev) => (prev ? { ...prev, metaLoading: true } : null));
    const relYear = gameGroup.metadata?.released
      ? Number(String(gameGroup.metadata.released).slice(0, 4)) || null
      : null;
    try {
      const res = await window.api.fetchDecompGameMetadata?.({
        gameKey: gameGroup.gameKey,
        title: gameGroup.baseTitle || gameGroup.title,
        consoleName: gameGroup.console,
        year: relYear,
        force: true,
      });
      applyDecompMetadataResult(gameGroup, res);
    } catch {
      setDecompSetupModal((prev) => (prev ? { ...prev, metaLoading: false } : null));
    }
  };

  const openDecompGameDetail = useCallback(
    async (gameGroup) => {
      if (!gameGroup) return;
      setDecompModalHidden(false);
      if (
        activeDecompJob?.status === 'running' &&
        decompSetupModal?.gameGroup?.gameKey &&
        decompSetupModal.gameGroup.gameKey === gameGroup.gameKey
      ) {
        return;
      }
      const defaultRepo = gameGroup.repos?.[0] || null;
      setShowReadmePreview(false);
      setDecompStableOnly(false);

      const initialModal = {
        gameGroup,
        selectedRepo: defaultRepo,
        metaLoading: !gameGroup.apiMetaFetched,
        repoLoading: Boolean(defaultRepo),
        installing: false,
        activeJobId: '',
        repoError: '',
        installError: '',
        plan: null,
        snapshot: null,
        usedAi: false,
        userFiles: {},
        verifications: {},
        selectedPrepareOptions: {},
        selectedSettings: {},
        localPackagePath: '',
        saveAsDefaultDir: !settings.decompInstallFolder,
        installedGame: null,
        installedDir: '',
        missingRuntimes: [],
        installingRuntimes: false,
        installedStrategy: '',
        targetBaseDir: settings.decompInstallFolder || settings.defaultDownloadFolder || '',
        installMode: 'manual',
        runManifestPrepare: true,
        aiPhase: 'idle',
        aiPlan: null,
        aiActionChecks: {},
        aiActionResults: {},
        aiDiagnosis: null,
        aiError: '',
        aiJobId: '',
      };
      setDecompSetupModal(initialModal);

      if (!gameGroup.apiMetaFetched) {
        const relYear = gameGroup.metadata?.released
          ? Number(String(gameGroup.metadata.released).slice(0, 4)) || null
          : null;
        window.api
          .fetchDecompGameMetadata?.({
            gameKey: gameGroup.gameKey,
            title: gameGroup.baseTitle || gameGroup.title,
            consoleName: gameGroup.console,
            year: relYear,
          })
          .then((res) => applyDecompMetadataResult(gameGroup, res))
          .catch(() => {
            setDecompSetupModal((prev) => (prev ? { ...prev, metaLoading: false } : null));
          });
      }

      if (defaultRepo) {
        selectRepoAndAnalyze(defaultRepo, initialModal);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeDecompJob, decompSetupModal?.gameGroup?.gameKey, settings.decompInstallFolder, settings.defaultDownloadFolder]
  );

  const openDecompDirectRepoUrl = async (rawUrl) => {
    const cleanUrl = String(rawUrl || '').trim();
    if (!cleanUrl) return;
    const repoSlug = cleanUrl.split('/').filter(Boolean).pop()?.replace(/\.git$/i, '') || 'Port PC';
    const syntheticGroup = {
      gameKey: cleanUrl.toLowerCase().replace(/[^a-z0-9]/g, ''),
      title: repoSlug,
      console: 'PC Port',
      cover: '',
      hero: '',
      logo: '',
      fallbackCoverUrl: '',
      metadata: { genres: ['Decomp / Recomp Port'], description: '', screenshots: [] },
      apiMetaFetched: true,
      repos: [
        {
          id: cleanUrl,
          title: repoSlug,
          project: repoSlug,
          console: 'PC Port',
          repoUrl: cleanUrl,
          latestTag: '',
          platforms: ['Windows'],
        },
      ],
    };
    setRepoModalOpen(false);
    setRepoPasteUrl('');
    openDecompGameDetail(syntheticGroup);
  };

  const ftgGenres = useMemo(() => {
    const set = new Set();
    for (const it of ftgItems) {
      if (it.genre) set.add(it.genre);
    }
    return ['all', ...Array.from(set).sort()];
  }, [ftgItems]);

  const filteredFtg = useMemo(() => {
    const q = browseSearch.trim().toLowerCase();
    return ftgItems
      .filter((it) => (ftgGenre === 'all' ? true : it.genre === ftgGenre))
      .filter((it) =>
        !q ? true : it.title.toLowerCase().includes(q) || (it.description || '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [ftgItems, ftgGenre, browseSearch]);

  const allCustomItems = useMemo(() => {
    const q = browseSearch.trim().toLowerCase();
    const list = [];
    for (const src of customSources) {
      for (const it of customItemsMap[src.id] || []) {
        if (!q || it.title.toLowerCase().includes(q)) {
          list.push(it);
        }
      }
    }
    return list;
  }, [customSources, customItemsMap, browseSearch]);

  const activeQueueCount = useMemo(
    () => downloads.filter((d) => d.status === 'downloading' || d.status === 'extracting').length,
    [downloads]
  );

  const handleSearchSteam = async (e) => {
    if (e) e.preventDefault();
    if (!steamQuery.trim()) return;
    setSteamLoading(true);
    const res = await window.api.searchSteamStoreCatalog(steamQuery.trim());
    setSteamLoading(false);
    if (res?.error) onToast(res.error, 'error');
    setSteamItems(res?.items || []);
  };

  const openSetupForItem = useCallback(
    async (item) => {
      const defaultDir = settings.defaultDownloadFolder || settings.defaultScanFolder || '';
      const initialUrl = (item?.uris && item.uris[0]) || '';
      setSetupModal({
        isManual: !item,
        item: item || null,
        title: item?.title || '',
        url: initialUrl,
        targetDir: defaultDir,
        autoExtract: true,
        autoAddToLibrary: true,
      });
      setMetaPreview(null);
      if (item?.title) {
        setPreviewLoading(true);
        const preview = await window.api.previewGameMetadata(item.title);
        setPreviewLoading(false);
        setMetaPreview(preview);
      }
    },
    [settings.defaultDownloadFolder, settings.defaultScanFolder]
  );

  const handleFetchPreview = async () => {
    if (!setupModal?.title?.trim()) return;
    setPreviewLoading(true);
    const preview = await window.api.previewGameMetadata(setupModal.title.trim());
    setPreviewLoading(false);
    setMetaPreview(preview);
    if (!preview) onToast('Metadata Steam tidak ditemukan untuk judul tersebut.', 'info');
  };

  const handlePickDownloadDir = async () => {
    const dir = await window.api.pickFolder();
    if (dir) {
      setSetupModal((prev) => (prev ? { ...prev, targetDir: dir } : prev));
    }
  };

  const handleStartDownload = async (e) => {
    e.preventDefault();
    if (!setupModal) return;
    const res = await window.api.startDownload({
      title: setupModal.title.trim() || 'Game Download',
      url: setupModal.url.trim(),
      targetDir: setupModal.targetDir.trim(),
      autoExtract: setupModal.autoExtract,
      autoAddToLibrary: setupModal.autoAddToLibrary,
      cover: metaPreview?.coverUrl || setupModal.item?.thumbnail || '',
      hero: metaPreview?.heroUrl || setupModal.item?.hero || '',
      metadata: metaPreview?.metadata || null,
    });

    if (!res?.success) {
      onToast(res?.error || 'Gagal memulai download.', 'error');
      return;
    }

    onDownloadsChange((prev) => [res.item, ...prev.filter((d) => d.id !== res.item.id)]);
    setSetupModal(null);
    setActiveSource('queue');
    if (res.handedOff) {
      onToast('Link magnet/torrent diteruskan ke aplikasi torrent default.', 'info');
    } else {
      onToast(`Download "${res.item.title}" dimulai.`, 'success');
    }
  };

  const handleAddCustomFeed = async (e) => {
    e.preventDefault();
    if (!newFeedUrl.trim()) return;
    setAddingFeed(true);
    const res = await window.api.addCustomSource(newFeedUrl.trim());
    setAddingFeed(false);
    if (res?.error) {
      onToast(res.error, 'error');
      return;
    }
    setCustomSources(res.sources || []);
    if (res.source && res.items) {
      setCustomItemsMap((prev) => ({ ...prev, [res.source.id]: res.items }));
    }
    setNewFeedUrl('');
    onToast(`Sumber "${res.source?.name}" ditambahkan (${res.items?.length || 0} item).`, 'success');
  };

  const handleScanToLibrary = async (id) => {
    const res = await window.api.scanDownloadToLibrary(id);
    if (res?.games) onLibraryRefresh(res.games);
    if (res?.error && res.addedCount === 0) {
      onToast(res.error, 'error');
    } else if (res?.addedCount > 0) {
      onToast(`${res.addedCount} game ditambahkan ke Library!`, 'success');
    } else {
      onToast('Game di folder tersebut sudah ada di Library.', 'info');
    }
  };

  // Normalize active catalog entries so Living Stage & // 01 Deck work identically across all tabs
  const normalizedCatalog = useMemo(() => {
    if (activeSource === 'decomp') {
      return visibleDecomp.map((g) => {
        const romMatch = decompGameRomMatches[g.gameKey];
        return {
          id: `decomp:${g.gameKey}`,
          kind: 'decomp',
          name: g.title,
          source: 'recomp',
          badgeLabel: g.console || 'PC Port',
          badgeClass: 'text-[var(--theme-accent)] border-[rgba(var(--theme-accent-rgb),0.45)]',
          cover: g.cover || g.fallbackCoverUrl || '',
          hero: g.hero || g.cover || g.fallbackCoverUrl || '',
          rating: g.metadata?.rating ?? null,
          genres: g.metadata?.genres?.length ? g.metadata.genres : [g.console || 'PC Port'],
          subtitle:
            g.repoCount > 1
              ? `${g.repoCount} Repo${g.bestTag ? ` · ${g.bestTag}` : ''}`
              : g.bestTag || (g.hasRelease ? 'Rilis Tersedia' : 'WIP / Source'),
          description:
            g.metadata?.description ||
            `Port PC native ${g.console || 'klasik'} dari repositori open-source (${g.repoCount || 1} repositori tersedia).`,
          romReady: Boolean(romMatch?.playable),
          repoCount: g.repoCount || 1,
          raw: g,
        };
      });
    }

    if (activeSource === 'steam') {
      return steamItems.map((it) => ({
        id: `steam:${it.id}`,
        kind: 'download',
        name: it.title,
        source: 'steam',
        badgeLabel: 'STEAM',
        badgeClass: 'text-[#66C0F4] border-[#66C0F4]/45',
        cover: it.thumbnail || '',
        hero: it.hero || it.thumbnail || '',
        rating: null,
        genres: it.genre ? [it.genre] : ['Steam Store'],
        subtitle: it.genre || 'Steam Catalog',
        description: it.description || 'Pasang atau buka halaman resmi Steam Store.',
        raw: it,
      }));
    }

    if (activeSource === 'custom') {
      return allCustomItems.map((it) => ({
        id: `custom:${it.id}`,
        kind: 'download',
        name: it.title,
        source: 'local',
        badgeLabel: it.sourceName || 'BYOS',
        badgeClass: 'text-[#D7C2FF] border-[#884CFA]/45',
        cover: it.cover || '',
        hero: it.hero || it.cover || '',
        rating: null,
        genres: [it.sourceName || 'Feed Pribadi'],
        subtitle: `${(it.uris || []).length} link${it.fileSize ? ` · ${it.fileSize}` : ''}`,
        description: it.description || 'Item dari feed JSON BYOS pribadi Anda.',
        fileSize: it.fileSize || '',
        raw: it,
      }));
    }

    // Default / FreeToGame (also provides vibrant backdrop when Queue tab is open)
    return filteredFtg.map((it) => ({
      id: `ftg:${it.id}`,
      kind: 'download',
      name: it.title,
      source: 'epic',
      badgeLabel: it.genre || 'Free to Play',
      badgeClass: 'text-[#34D399] border-[#34D399]/40',
      cover: it.thumbnail || '',
      hero: it.thumbnail || '',
      rating: null,
      genres: [it.genre || 'Free to Play', it.platform || 'PC'].filter(Boolean),
      subtitle: it.publisher || 'Gratis',
      description: it.description || `Game Free-to-Play oleh ${it.publisher || 'komunitas'}.`,
      raw: it,
    }));
  }, [activeSource, visibleDecomp, decompGameRomMatches, steamItems, allCustomItems, filteredFtg]);

  const spotlightItem = useMemo(() => {
    const matched = stageItemId ? normalizedCatalog.find((it) => it.id === stageItemId) : null;
    if (matched) return matched;
    if (normalizedCatalog.length > 0) return normalizedCatalog[0];
    if (downloads.length > 0) {
      const d = downloads[0];
      return {
        id: `dl:${d.id}`,
        kind: 'queue',
        name: d.title,
        source: 'local',
        badgeLabel: STATUS_BADGE[d.status]?.label || 'Download',
        badgeClass: 'text-[var(--theme-accent)] border-[rgba(var(--theme-accent-rgb),0.45)]',
        cover: d.cover || '',
        hero: d.cover || '',
        rating: null,
        genres: ['Antrean Aktif'],
        subtitle: `${d.percent || 0}% selesai`,
        description: d.destFolder || d.targetDir || d.url || 'Sedang mengelola transfer file game.',
        raw: d,
      };
    }
    return {
      id: 'discover-welcome',
      kind: 'welcome',
      name: 'UNRENDERED DISCOVER',
      source: 'recomp',
      badgeLabel: 'DISCOVER HUB',
      badgeClass: 'text-[var(--theme-accent)] border-[rgba(var(--theme-accent-rgb),0.45)]',
      cover: '',
      hero: '',
      rating: null,
      genres: ['FreeToGame', 'Decomp & Recomp', 'BYOS'],
      subtitle: 'Katalog Game & Port PC Terkurasi',
      description:
        'Jelajahi game gratis resmi, port native Decomp & Recomp, pencarian Steam, atau unduh langsung lewat HTTP & Magnet link.',
      raw: null,
    };
  }, [stageItemId, normalizedCatalog, downloads]);

  const stageGameObj = useMemo(
    () => ({
      id: spotlightItem.id,
      name: spotlightItem.name,
      source: spotlightItem.source || 'local',
      cover: spotlightItem.cover || '',
      hero: spotlightItem.hero || spotlightItem.cover || '',
      metadata: {
        genres: spotlightItem.genres || [],
        rating: spotlightItem.rating ?? null,
        description: spotlightItem.description || '',
      },
    }),
    [spotlightItem]
  );

  const featuredDeckItems = useMemo(() => {
    if (normalizedCatalog.length === 0) return [];
    if (activeSource === 'decomp') {
      const topFirst = [
        ...normalizedCatalog.filter((it) => it.romReady),
        ...normalizedCatalog.filter((it) => !it.romReady),
      ];
      return topFirst.slice(0, 8);
    }
    return normalizedCatalog.slice(0, 8);
  }, [normalizedCatalog, activeSource]);

  const stageItemIdRef = useRef(stageItemId);
  stageItemIdRef.current = stageItemId;

  const handleCardHoverStart = useCallback(
    (item, idx = 0) => {
      if (!item?.id) return;
      if (dwellTimerRef.current) clearTimeout(dwellTimerRef.current);
      if (stageItemIdRef.current === item.id) return;
      setDwellingItemId(item.id);
      dwellTimerRef.current = setTimeout(() => {
        setDwellingItemId(null);
        setStageNavDir(idx >= lastIdxRef.current ? 1 : -1);
        lastIdxRef.current = idx;
        setStageWipeSeq((s) => s + 1);
        setStageItemId(item.id);
        playStageLock(uiSoundsEnabled);
      }, 420);
    },
    [uiSoundsEnabled]
  );

  const handleCardHoverLeave = useCallback((id) => {
    if (dwellTimerRef.current) {
      clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
    setDwellingItemId((cur) => (cur === id ? null : cur));
  }, []);

  const handleActivateItem = useCallback(
    (item) => {
      if (!item) {
        openSetupForItem(null);
        return;
      }
      if (item.kind === 'decomp') openDecompGameDetail(item.raw);
      else if (item.kind === 'download') openSetupForItem(item.raw);
      else if (item.kind === 'queue') setActiveSource('queue');
      else openSetupForItem(null);
    },
    [openDecompGameDetail, openSetupForItem]
  );

  const gridColsClass = useMemo(() => {
    if (effectiveAspect === '16:9') {
      if (effectiveDensity === 'compact') return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5';
      if (effectiveDensity === 'large') return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
      return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
    }
    if (effectiveDensity === 'compact') return 'grid-cols-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-7';
    if (effectiveDensity === 'large') return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4';
    return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';
  }, [effectiveAspect, effectiveDensity]);

  const stagePaused = Boolean(
    isSuspended ||
      !stageInView ||
      setupModal ||
      byosModalOpen ||
      repoModalOpen ||
      (decompSetupModal && !decompModalHidden)
  );

  const hasActiveDecompFilters =
    decompConsole !== 'all' || decompTypeFilter !== 'all' || decompPlayableOnly || showWipDecomp;
  const hasAnyFilter =
    (activeSource === 'freetogame' && ftgGenre !== 'all') ||
    (activeSource === 'decomp' && hasActiveDecompFilters);

  const jumpToCommandBar = () => {
    commandBarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div ref={scrollRef} className="relative h-full overflow-y-auto overscroll-contain">
      <div ref={topSentinelRef} aria-hidden="true" className="absolute top-10 h-1 w-px pointer-events-none" />

      {/* GPU-COMPOSITED FULL-BLEED LIVING STAGE HERO (Identical Architecture to Home Page) */}
      <section className="relative w-full h-[66vh] min-h-[450px] max-h-[600px] overflow-hidden flex items-end">
        <div className="absolute inset-0">
          {(stageGameObj.hero || stageGameObj.cover) && (
            <div className="absolute inset-0 opacity-55">
              <GameCover
                game={stageGameObj}
                variant="hero"
                className="w-full h-full object-cover scale-105"
              />
            </div>
          )}

          <WebGLAuroraCanvas
            primaryRgb={ambientPalette?.primary}
            secondaryRgb={ambientPalette?.secondary}
            themePreset={themePreset}
            pulseKey={stageGameObj.id}
            paused={stagePaused}
            className="absolute inset-0"
          />
          <div className="unr-bayer-dither absolute inset-0" />
          {themePreset === 'cyber-deck' && <div className="cyber-grid-overlay absolute inset-0" />}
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

        {/* Floating Sub-Logo Watermark */}
        <div className="absolute top-[66px] right-6 z-20 flex items-center gap-2.5">
          <img
            src={logoSubHead}
            alt=""
            className="w-8 h-auto opacity-38 drop-shadow-[0_4px_10px_rgba(0,0,0,0.85)] pointer-events-none"
          />
        </div>

        {/* Stage Foreground + 3D Collector Case */}
        <div className="relative z-10 w-full px-7 pb-18 pt-20 flex items-end justify-between gap-8">
          <div key={spotlightItem.id} className="flex-1 min-w-0 max-w-2xl">
            <div className="kinetic-wave-lead">
              <div className="flex flex-wrap items-center gap-2 mb-2.5">
                <span
                  className={`px-2.5 py-0.5 rounded-[7px] unr-kicker text-[7.5px] uppercase border bg-[rgba(var(--theme-bg-rgb),0.82)] ${spotlightItem.badgeClass}`}
                >
                  {spotlightItem.badgeLabel}
                </span>
                {spotlightItem.romReady && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[7px] unr-kicker text-[7.5px] bg-[var(--theme-accent)] text-[var(--theme-on-accent)]">
                    ROM COCOK
                  </span>
                )}
                {spotlightItem.rating ? (
                  <span className="px-2.5 py-0.5 rounded-[7px] unr-kicker text-[7.5px] bg-[#12340A]/90 text-[#FFB020] border border-[#FFB020]">
                    {spotlightItem.rating} ★
                  </span>
                ) : null}
                {(spotlightItem.genres || []).slice(0, 3).map((gr) => (
                  <span key={gr} className="text-[11px] font-bold uppercase tracking-widest text-[#DCEBD2]/68">
                    · {gr}
                  </span>
                ))}
              </div>

              <h1 className="unr-hero-title text-4xl lg:text-5xl text-white uppercase leading-[1.04] mb-2.5 line-clamp-2">
                {spotlightItem.name}
              </h1>
            </div>

            <div className="kinetic-wave-support-a">
              <div className="flex items-center gap-3 unr-terminal text-[19px] leading-none text-[#DCEBD2]/85 mb-2.5">
                <span>// {spotlightItem.subtitle || 'KATALOG DISCOVER'}</span>
              </div>

              {spotlightItem.description && (
                <p className="text-xs sm:text-sm text-[#DCEBD2]/78 line-clamp-2 max-w-xl mb-5 leading-relaxed">
                  {spotlightItem.description}
                </p>
              )}
            </div>

            {/* 3 Hero Actions (matches Home Page CTA rhythm) */}
            <div className="kinetic-wave-support-b flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleActivateItem(spotlightItem)}
                className="inline-flex items-center gap-2 px-5 h-10 rounded-[10px] bg-[var(--theme-accent)] hover:brightness-110 text-[var(--theme-on-accent)] text-xs font-extrabold transition shadow-[3px_3px_0_#020800]"
              >
                <DownloadIcon className="w-4 h-4" />
                {spotlightItem.kind === 'decomp'
                  ? 'Lihat Detail & Pasang'
                  : spotlightItem.kind === 'download'
                    ? 'Unduh / Info Game'
                    : 'Download Link Manual'}
              </button>

              <button
                type="button"
                onClick={() => openSetupForItem(null)}
                className="inline-flex items-center gap-1.5 px-4 h-10 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.55)] text-xs font-semibold text-white transition"
              >
                <PlusIcon className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                Link Manual (HTTP / Magnet)
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveSource('queue');
                  jumpToCommandBar();
                }}
                className="inline-flex items-center gap-2 px-4 h-10 rounded-[10px] unr-modal-surface hover:border-white/25 text-xs font-semibold text-[#DCEBD2] transition"
              >
                {activeQueueCount > 0 && (
                  <span className="w-2 h-2 rounded-full bg-[var(--theme-accent)] animate-pulse" />
                )}
                Antrean ({downloads.length})
              </button>
            </div>
          </div>

          <div className="hidden lg:flex shrink-0 -mb-2">
            <CollectorCase3D
              game={stageGameObj}
              themePreset={themePreset}
              direction={stageNavDir}
              paused={stagePaused}
              compact
            />
          </div>
        </div>
      </section>

      {/* // 01 HORIZONTAL DECK: ANTREAN AKTIF OR FEATURED PICKS (Identical -mt-10 Home Rhythm) */}
      {(downloads.length > 0 || featuredDeckItems.length > 0) && (
        <section className="relative z-20 -mt-10 px-7 mb-7">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="unr-kicker text-[8.5px] text-[var(--theme-accent)] flex items-center gap-2">
              {downloads.length > 0 ? (
                <>
                  <span>// 01 ANTREAN &amp; TRANSFER</span>
                  <span className="font-sans text-xs font-semibold text-[#DCEBD2]/65 tracking-normal">
                    {activeQueueCount > 0
                      ? `${activeQueueCount} Berjalan · ${downloads.length} Total`
                      : `${downloads.length} Riwayat`}
                  </span>
                </>
              ) : (
                <>
                  <span>// 01 PILIHAN UNGGULAN</span>
                  <span className="font-sans text-xs font-semibold text-[#DCEBD2]/65 tracking-normal">
                    {featuredDeckItems.length} Sorotan {activeSource === 'decomp' ? 'Port PC' : 'Katalog'}
                  </span>
                </>
              )}
            </h2>

            <div className="flex items-center gap-1.5">
              {downloads.length > 0 && activeSource !== 'queue' && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSource('queue');
                    jumpToCommandBar();
                  }}
                  className="px-2.5 h-7 rounded-[7px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.55)] text-[11px] font-semibold text-[var(--theme-accent)] mr-1 transition"
                >
                  Lihat Semua →
                </button>
              )}
              <button
                type="button"
                onClick={() => railRef.current?.scrollBy({ left: -340, behavior: 'smooth' })}
                className="w-7 h-7 rounded-[7px] unr-modal-surface text-[#DCEBD2]/75 hover:text-white flex items-center justify-center transition"
                aria-label="Geser kiri"
              >
                <ChevronLeftIcon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => railRef.current?.scrollBy({ left: 340, behavior: 'smooth' })}
                className="w-7 h-7 rounded-[7px] unr-modal-surface text-[#DCEBD2]/75 hover:text-white flex items-center justify-center transition"
                aria-label="Geser kanan"
              >
                <ChevronRightIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div ref={railRef} className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
            {downloads.length > 0
              ? downloads.slice(0, 10).map((d) => {
                  const badge = STATUS_BADGE[d.status] || STATUS_BADGE.downloading;
                  return (
                    <div
                      key={d.id}
                      onClick={() => {
                        setActiveSource('queue');
                        jumpToCommandBar();
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveSource('queue');
                          jumpToCommandBar();
                        }
                      }}
                      className="group relative w-[300px] shrink-0 h-[88px] rounded-[11px] overflow-hidden bg-[rgba(var(--theme-surface-rgb),0.9)] border border-white/10 hover:border-[rgba(var(--theme-accent-rgb),0.55)] transition cursor-pointer flex items-center gap-3 p-2"
                    >
                      <div className="w-[54px] h-full rounded-[7px] overflow-hidden shrink-0 bg-[var(--theme-deep)]">
                        {d.cover ? (
                          <img src={d.cover} alt="" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[#DCEBD2]/55">
                            <DownloadIcon className="w-4 h-4" />
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className={`px-1.5 py-0.2 rounded border text-[9px] font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                          {d.status === 'downloading' && d.speedBps > 0 && (
                            <span className="text-[10px] font-mono text-[#DCEBD2]/65 truncate">
                              {formatSpeed(d.speedBps)}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-bold text-white truncate group-hover:text-[var(--theme-accent)] transition-colors">
                          {d.title}
                        </div>
                        <div className="mt-1.5 w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-[var(--theme-accent)] transition-all duration-200"
                            style={{ width: `${d.status === 'completed' ? 100 : d.percent || 0}%` }}
                          />
                        </div>
                      </div>

                      {d.status === 'downloading' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            window.api.pauseDownload(d.id);
                          }}
                          title="Pause"
                          className="shrink-0 w-8 h-8 rounded-[8px] unr-modal-surface hover:border-[var(--theme-accent)] text-white flex items-center justify-center transition"
                        >
                          <PauseIcon className="w-3.5 h-3.5" />
                        </button>
                      ) : d.status === 'paused' || d.status === 'error' ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            window.api.resumeDownload(d.id);
                          }}
                          title="Lanjutkan"
                          className="shrink-0 w-8 h-8 rounded-[8px] bg-[var(--theme-accent)] text-[var(--theme-on-accent)] flex items-center justify-center transition"
                        >
                          <PlayIcon className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleScanToLibrary(d.id);
                          }}
                          title="Scan ke Library"
                          className="shrink-0 w-8 h-8 rounded-[8px] bg-[var(--theme-accent)] text-[var(--theme-on-accent)] flex items-center justify-center transition"
                        >
                          <FolderIcon className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })
              : featuredDeckItems.map((item, idx) => (
                  <div
                    key={item.id}
                    onMouseEnter={() => handleCardHoverStart(item, idx)}
                    onMouseLeave={() => handleCardHoverLeave(item.id)}
                    onClick={() => handleActivateItem(item)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleActivateItem(item);
                      }
                    }}
                    className={`group relative w-[272px] shrink-0 h-[84px] rounded-[11px] overflow-hidden bg-[rgba(var(--theme-surface-rgb),0.9)] border transition-colors cursor-pointer flex items-center gap-3 p-2 ${
                      spotlightItem.id === item.id
                        ? 'border-[rgba(var(--theme-accent-rgb),0.65)]'
                        : 'border-white/10 hover:border-[rgba(var(--theme-accent-rgb),0.55)]'
                    }`}
                  >
                    <div className="w-[92px] h-full rounded-[7px] overflow-hidden shrink-0 bg-[var(--theme-deep)]">
                      <GameCover
                        game={{ name: item.name, cover: item.cover, hero: item.hero }}
                        variant="hero"
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--theme-accent)] truncate">
                          {item.romReady ? 'ROM COCOK' : item.badgeLabel}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-white truncate group-hover:text-[var(--theme-accent)] transition-colors">
                        {item.name}
                      </div>
                      <div className="unr-terminal text-[15px] leading-tight text-[#DCEBD2]/75 truncate">
                        {item.subtitle}
                      </div>
                    </div>
                    <span className="shrink-0 w-8 h-8 rounded-[8px] bg-[var(--theme-accent)] text-[var(--theme-on-accent)] flex items-center justify-center opacity-85 group-hover:opacity-100 shadow-[2px_2px_0_#020800] transition">
                      <DownloadIcon className="w-3.5 h-3.5" />
                    </span>
                  </div>
                ))}
          </div>
        </section>
      )}

      {/* // 02 1-LINE PROGRESSIVE COMMAND BAR + FULL CATALOG / QUEUE GRID */}
      <div ref={commandBarRef} className="relative z-20 px-7 pb-14">
        <div className="flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 mb-4 min-h-[38px]">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="unr-kicker text-[8.5px] text-[var(--theme-accent)] mr-0.5 whitespace-nowrap">
              // 02 DISCOVER
            </span>

            {/* Single Unified Source Pill Bar (Zero Duplicate Tabs) */}
            <div className="relative isolate flex items-center gap-0.5 p-1 rounded-lg unr-modal-surface">
              {[
                { id: 'freetogame', label: 'FreeToGame', count: ftgItems.length },
                { id: 'decomp', label: 'Decomp & Recomp', count: decompGames.length },
                { id: 'steam', label: 'Steam', count: steamItems.length },
                { id: 'custom', label: 'BYOS', count: allCustomItems.length },
                { id: 'queue', label: 'Antrean', count: downloads.length },
              ].map((src) => {
                const active = activeSource === src.id;
                return (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => {
                      playHoverTick(uiSoundsEnabled);
                      setActiveSource(src.id);
                      setFilterPopoverOpen(false);
                    }}
                    className={`relative inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[6px] text-xs whitespace-nowrap transition ${
                      active
                        ? 'text-[var(--theme-on-accent)] font-bold'
                        : 'text-[#DCEBD2]/75 font-semibold hover:text-white'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="downloadSourcePill"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-[6px] bg-[var(--theme-accent)] z-0"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {src.label}
                      {src.count > 0 && (
                        <span
                          className={`unr-terminal text-[14px] leading-none ${
                            active ? 'text-[var(--theme-on-accent)]/80' : 'text-[#DCEBD2]/55'
                          }`}
                        >
                          {src.count}
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-1.5 relative shrink-0">
            {activeSource === 'steam' ? (
              <form onSubmit={handleSearchSteam} className="flex items-center gap-1.5">
                <div className="relative">
                  <SearchIcon className="w-3.5 h-3.5 text-[#DCEBD2]/60 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={steamQuery}
                    onChange={(e) => setSteamQuery(e.target.value)}
                    placeholder="Cari Steam..."
                    className="w-36 sm:w-44 h-8 pl-8 pr-2.5 rounded-[8px] unr-modal-surface text-xs text-white placeholder-[#DCEBD2]/45 focus:outline-none focus:border-[var(--theme-accent)]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={steamLoading}
                  className="h-8 px-3 rounded-[8px] bg-[var(--theme-accent)] hover:brightness-110 text-[var(--theme-on-accent)] text-xs font-bold transition disabled:opacity-60"
                >
                  {steamLoading ? '...' : 'Cari'}
                </button>
              </form>
            ) : activeSource !== 'queue' ? (
              <div className="relative">
                <SearchIcon className="w-3.5 h-3.5 text-[#DCEBD2]/60 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={browseSearch}
                  onChange={(e) => setBrowseSearch(e.target.value)}
                  placeholder="Filter judul..."
                  className="w-32 sm:w-36 h-8 pl-8 pr-2.5 rounded-[8px] unr-modal-surface text-xs text-white placeholder-[#DCEBD2]/45 focus:outline-none focus:border-[var(--theme-accent)]"
                />
              </div>
            ) : null}

            {activeSource === 'decomp' && (
              <>
                <button
                  type="button"
                  onClick={() => setRepoModalOpen(true)}
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.55)] text-xs font-semibold text-white whitespace-nowrap transition"
                  title="Tempel link repo GitHub / GitLab / Codeberg"
                >
                  <PlusIcon className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                  Repo
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setDecompLoading(true);
                    const res = await window.api.refreshDecompCatalog?.();
                    setDecompLoading(false);
                    if (res?.games) {
                      setDecompGames(res.games);
                      setDecompGameRomMatches(res.gameRomMatches || {});
                      setDecompSourceMeta({
                        source: res.source || '',
                        updatedAt: res.updatedAt || '',
                        stale: Boolean(res.stale),
                      });
                      onToast(`Katalog Decomp diperbarui (${res.games.length} game).`, 'success');
                    }
                  }}
                  className="w-8 h-8 rounded-[8px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.55)] text-[#DCEBD2] hover:text-white flex items-center justify-center shrink-0 transition"
                  title="Refresh Katalog Decomp"
                >
                  <RefreshIcon className={`w-3.5 h-3.5 ${decompLoading ? 'animate-spin' : ''}`} />
                </button>
              </>
            )}

            {activeSource === 'custom' && (
              <button
                type="button"
                onClick={() => setByosModalOpen(true)}
                className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.55)] text-xs font-semibold text-white whitespace-nowrap transition"
              >
                <SlidersIcon className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                Kelola ({customSources.length})
              </button>
            )}

            {activeSource !== 'queue' && (
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    setPopoverAbove(rect.bottom + 360 > window.innerHeight);
                    setFilterPopoverOpen((o) => !o);
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] border text-xs font-semibold whitespace-nowrap transition ${
                    filterPopoverOpen || hasAnyFilter
                      ? 'bg-[rgba(var(--theme-accent-rgb),0.14)] border-[var(--theme-accent)] text-[var(--theme-accent)]'
                      : 'unr-modal-surface text-white hover:border-white/25'
                  }`}
                >
                  <SlidersIcon className="w-3.5 h-3.5" />
                  Filter &amp; Grid ▾
                </button>

                {/* Popover Menu (Matches Home Filter, Sort & Grid Popover) */}
                <AnimatePresence>
                  {filterPopoverOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: popoverAbove ? 6 : -6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: popoverAbove ? 6 : -6, scale: 0.98 }}
                      transition={{ duration: 0.14 }}
                      onClick={(e) => e.stopPropagation()}
                      className={`unr-modal-panel absolute right-0 ${
                        popoverAbove ? 'bottom-10' : 'top-10'
                      } w-[340px] max-h-[65vh] overflow-y-auto p-4 z-50 space-y-4`}
                    >
                      {/* Aspect & Grid Density */}
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <div className="unr-kicker-sm text-[#DCEBD2]/70 mb-1.5">RASIO KARTU</div>
                          <div className="flex rounded-[7px] p-0.5 bg-[rgba(var(--theme-deep-rgb),0.8)] border border-white/10">
                            {['2:3', '16:9'].map((asp) => (
                              <button
                                key={asp}
                                type="button"
                                onClick={() => setEffectiveAspect(asp)}
                                className={`flex-1 py-1 rounded-[5px] text-xs font-bold transition ${
                                  effectiveAspect === asp
                                    ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)]'
                                    : 'text-[#DCEBD2]/65 hover:text-white'
                                }`}
                              >
                                {asp}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div>
                          <div className="unr-kicker-sm text-[#DCEBD2]/70 mb-1.5">UKURAN GRID</div>
                          <div className="flex rounded-[7px] p-0.5 bg-[rgba(var(--theme-deep-rgb),0.8)] border border-white/10">
                            {[
                              { id: 'compact', label: 'S' },
                              { id: 'comfortable', label: 'M' },
                              { id: 'large', label: 'L' },
                            ].map((d) => (
                              <button
                                key={d.id}
                                type="button"
                                onClick={() => setEffectiveDensity(d.id)}
                                className={`flex-1 py-1 rounded-[5px] text-xs font-bold transition ${
                                  effectiveDensity === d.id
                                    ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)]'
                                    : 'text-[#DCEBD2]/65 hover:text-white'
                                }`}
                              >
                                {d.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {activeSource === 'freetogame' && (
                        <div>
                          <div className="unr-kicker-sm text-[var(--theme-accent)] mb-2">GENRE FREETOGAME</div>
                          <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto">
                            {ftgGenres.map((gr) => (
                              <button
                                key={gr}
                                type="button"
                                onClick={() => setFtgGenre(gr)}
                                className={`px-2.5 py-1 rounded-[6px] text-xs font-semibold border transition ${
                                  ftgGenre === gr
                                    ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)] border-[var(--theme-accent)]'
                                    : 'unr-modal-surface text-[#DCEBD2]/80 hover:border-[rgba(var(--theme-accent-rgb),0.5)]'
                                }`}
                              >
                                {gr === 'all' ? 'Semua Genre' : gr}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {activeSource === 'decomp' && (
                        <>
                          <div>
                            <div className="unr-kicker-sm text-[var(--theme-accent)] mb-2">URUTKAN</div>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                { id: 'popular', label: 'Populer' },
                                { id: 'stars', label: 'Bintang GitHub' },
                                { id: 'updated', label: 'Update Terbaru' },
                                { id: 'az', label: 'Nama A–Z' },
                              ].map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setDecompSort(opt.id)}
                                  className={`px-2.5 py-1 rounded-[6px] text-xs font-semibold border transition ${
                                    decompSort === opt.id
                                      ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)] border-[var(--theme-accent)]'
                                      : 'unr-modal-surface text-[#DCEBD2]/80 hover:border-[rgba(var(--theme-accent-rgb),0.5)]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div>
                            <div className="unr-kicker-sm text-[#DCEBD2]/70 mb-1.5">KONSOL ASAL</div>
                            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                              {decompConsoles.map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setDecompConsole(c)}
                                  className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border transition ${
                                    decompConsole === c
                                      ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)] border-[var(--theme-accent)]'
                                      : 'unr-modal-surface text-[#DCEBD2]/75 hover:text-white'
                                  }`}
                                >
                                  {c === 'all' ? 'Semua' : c}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div>
                            <div className="unr-kicker-sm text-[#DCEBD2]/70 mb-1.5">TIPE PORT</div>
                            <div className="flex flex-wrap gap-1.5">
                              {[
                                { id: 'all', label: 'Semua' },
                                { id: 'top', label: 'Terbaik' },
                                { id: 'released', label: 'Ada Rilis' },
                                { id: 'static-recomp', label: 'Recomp' },
                                { id: 'decompilation', label: 'Decomp' },
                                { id: 'source-port', label: 'Source Port' },
                                { id: 'engine-remake', label: 'Engine Remake' },
                                { id: 'browser', label: 'Browser' },
                                { id: 'wip', label: 'WIP' },
                              ].map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => setDecompTypeFilter(f.id)}
                                  className={`px-2 py-0.5 rounded-[6px] text-[11px] font-semibold border transition ${
                                    decompTypeFilter === f.id
                                      ? 'bg-[#884CFA]/35 text-white border-[#884CFA]'
                                      : 'unr-modal-surface text-[#DCEBD2]/70 hover:text-white'
                                  }`}
                                >
                                  {f.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5 pt-1 border-t border-white/10">
                            <button
                              type="button"
                              onClick={() => setDecompPlayableOnly((v) => !v)}
                              className="w-full h-9 px-3 rounded-[8px] unr-modal-surface flex items-center justify-between text-xs font-semibold text-white"
                            >
                              <span>Siap Dimainkan ({Object.keys(decompGameRomMatches).length})</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                  decompPlayableOnly
                                    ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)]'
                                    : 'bg-white/10 text-[#DCEBD2]/55'
                                }`}
                              >
                                {decompPlayableOnly ? 'ON' : 'OFF'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowWipDecomp((v) => !v)}
                              className="w-full h-9 px-3 rounded-[8px] unr-modal-surface flex items-center justify-between text-xs font-semibold text-white"
                            >
                              <span>Tampilkan WIP / Source</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                  showWipDecomp
                                    ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)]'
                                    : 'bg-white/10 text-[#DCEBD2]/55'
                                }`}
                              >
                                {showWipDecomp ? 'ON' : 'OFF'}
                              </span>
                            </button>
                          </div>
                        </>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>

        {/* Active Filter Chips Row */}
        {hasAnyFilter && (
          <div className="flex flex-wrap items-center gap-2 mb-4 text-xs">
            {activeSource === 'freetogame' && ftgGenre !== 'all' && (
              <button
                type="button"
                onClick={() => setFtgGenre('all')}
                className="px-2.5 py-1 rounded-md bg-[rgba(var(--theme-accent-rgb),0.14)] border border-[rgba(var(--theme-accent-rgb),0.4)] text-[var(--theme-accent)] font-semibold"
              >
                Genre: {ftgGenre} ×
              </button>
            )}
            {activeSource === 'decomp' && decompConsole !== 'all' && (
              <button
                type="button"
                onClick={() => setDecompConsole('all')}
                className="px-2.5 py-1 rounded-md bg-[rgba(var(--theme-accent-rgb),0.14)] border border-[rgba(var(--theme-accent-rgb),0.4)] text-[var(--theme-accent)] font-semibold"
              >
                Konsol: {decompConsole} ×
              </button>
            )}
            {activeSource === 'decomp' && decompTypeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setDecompTypeFilter('all')}
                className="px-2.5 py-1 rounded-md bg-[#884CFA]/25 border border-[#884CFA] text-[#D7C2FF] font-semibold"
              >
                Tipe: {decompTypeFilter} ×
              </button>
            )}
            {activeSource === 'decomp' && decompPlayableOnly && (
              <button
                type="button"
                onClick={() => setDecompPlayableOnly(false)}
                className="px-2.5 py-1 rounded-md bg-[rgba(var(--theme-accent-rgb),0.14)] border border-[rgba(var(--theme-accent-rgb),0.4)] text-[var(--theme-accent)] font-semibold"
              >
                ROM Cocok ×
              </button>
            )}
            {activeSource === 'decomp' && showWipDecomp && (
              <button
                type="button"
                onClick={() => setShowWipDecomp(false)}
                className="px-2.5 py-1 rounded-md unr-modal-surface text-[#DCEBD2] font-semibold"
              >
                WIP Aktif ×
              </button>
            )}
          </div>
        )}

        {/* VIEW CONTENT: QUEUE OR UNIFIED POSTER GRID */}
        {activeSource === 'queue' ? (
          <div className="space-y-3 max-w-5xl">
            {downloads.length === 0 ? (
              <div className="py-16 px-6 rounded-[14px] unr-modal-surface text-center space-y-3">
                <p className="text-sm text-[#DCEBD2]/70">
                  Belum ada riwayat atau antrean download. Mulai dari katalog Discover atau tombol Link Manual.
                </p>
                <div className="flex justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setActiveSource('freetogame')}
                    className="px-4 py-2 rounded-[10px] bg-[var(--theme-accent)] text-[var(--theme-on-accent)] text-xs font-extrabold"
                  >
                    Jelajahi FreeToGame
                  </button>
                  <button
                    type="button"
                    onClick={() => openSetupForItem(null)}
                    className="px-4 py-2 rounded-[10px] unr-modal-surface text-xs font-semibold text-white"
                  >
                    Download Link Manual
                  </button>
                </div>
              </div>
            ) : (
              downloads.map((d) => {
                const badge = STATUS_BADGE[d.status] || STATUS_BADGE.downloading;
                return (
                  <div
                    key={d.id}
                    className="p-4 rounded-[12px] unr-modal-surface flex flex-col sm:flex-row gap-4 items-start sm:items-center"
                  >
                    <div className="w-12 h-16 rounded-lg overflow-hidden bg-[var(--theme-deep)] shrink-0 border border-white/10">
                      {d.cover ? (
                        <img src={d.cover} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-[#DCEBD2]/65">
                          <DownloadIcon className="w-5 h-5" />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 w-full">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="text-sm font-bold text-white truncate">{d.title}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>

                      <div className="text-[11px] font-mono text-[#DCEBD2]/65 truncate mb-2">
                        {d.destFolder || d.targetDir || d.url}
                      </div>

                      {(d.status === 'downloading' || d.status === 'paused' || d.status === 'extracting') && (
                        <div>
                          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden mb-1.5">
                            <div
                              className={`h-full transition-all duration-200 ${
                                d.status === 'paused' ? 'bg-[#FBBF24]' : 'bg-[var(--theme-accent)]'
                              }`}
                              style={{ width: `${d.percent || 0}%` }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center justify-between text-[11px] text-[#DCEBD2]/80">
                            <span>
                              {formatBytes(d.downloadedBytes)}
                              {d.totalBytes ? ` / ${formatBytes(d.totalBytes)} (${d.percent}%)` : ''}
                            </span>
                            <span>
                              {d.status === 'downloading' && d.speedBps > 0
                                ? `${formatSpeed(d.speedBps)}${d.etaSeconds ? ` · Sisa ${formatEta(d.etaSeconds)}` : ''}`
                                : ''}
                            </span>
                          </div>
                        </div>
                      )}

                      {d.status === 'error' && d.error && (
                        <div className="text-xs text-[#F87171]">{d.error}</div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {d.status === 'downloading' && (
                        <button
                          type="button"
                          onClick={() => window.api.pauseDownload(d.id)}
                          className="gb-focus inline-flex items-center gap-1 px-3 py-1.5 rounded-lg unr-modal-surface hover:border-white/25 text-xs font-semibold text-white"
                        >
                          <PauseIcon className="w-3.5 h-3.5" />
                          Pause
                        </button>
                      )}
                      {(d.status === 'paused' || d.status === 'error') && (
                        <button
                          type="button"
                          onClick={() => window.api.resumeDownload(d.id)}
                          className="gb-focus inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--theme-accent)] hover:brightness-110 text-xs font-extrabold text-[var(--theme-on-accent)]"
                        >
                          <PlayIcon className="w-3.5 h-3.5" />
                          Lanjutkan
                        </button>
                      )}
                      {(d.status === 'downloading' || d.status === 'paused') && (
                        <button
                          type="button"
                          onClick={() => window.api.cancelDownload(d.id)}
                          className="gb-focus px-3 py-1.5 rounded-lg bg-[#DC2626]/15 hover:bg-[#DC2626]/25 border border-[#F87171]/30 text-xs font-semibold text-[#F87171]"
                        >
                          Batal
                        </button>
                      )}
                      {(d.status === 'completed' || d.status === 'handed-off') && (
                        <>
                          <button
                            type="button"
                            onClick={() => window.api.openDownloadFolder(d.id)}
                            className="gb-focus inline-flex items-center gap-1 px-3 py-1.5 rounded-lg unr-modal-surface hover:border-white/25 text-xs font-semibold text-white"
                          >
                            <FolderIcon className="w-3.5 h-3.5" />
                            Folder
                          </button>
                          <button
                            type="button"
                            onClick={() => handleScanToLibrary(d.id)}
                            className="gb-focus px-3 py-1.5 rounded-lg bg-[#34D399]/15 hover:bg-[#34D399]/25 border border-[#34D399]/35 text-xs font-semibold text-[#34D399]"
                          >
                            Scan ke Library
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await window.api.removeDownload(d.id);
                          if (res?.downloads) onDownloadsChange(res.downloads);
                        }}
                        className="gb-focus p-1.5 rounded-lg text-[#DCEBD2]/65 hover:text-[#F87171] hover:bg-white/6"
                        title="Hapus dari daftar"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : activeSource === 'freetogame' && ftgLoading ? (
          <div className="py-20 text-center text-sm text-[#DCEBD2]/65">Memuat katalog FreeToGame...</div>
        ) : activeSource === 'decomp' && decompLoading ? (
          <div className="py-20 text-center text-sm text-[#DCEBD2]/65">Memuat katalog Decomp &amp; Recomp...</div>
        ) : activeSource === 'steam' && steamItems.length === 0 ? (
          <div className="py-16 px-6 rounded-[14px] unr-modal-surface text-center space-y-2 max-w-2xl mx-auto">
            <div className="text-sm font-bold text-white">Cari Katalog Steam Store</div>
            <p className="text-xs text-[#DCEBD2]/65">
              Ketik judul game di kotak pencarian kanan atas lalu tekan Cari untuk melihat detail, metadata, atau pasang via Steam.
            </p>
          </div>
        ) : activeSource === 'custom' && customSources.length === 0 ? (
          <div className="max-w-xl mx-auto mt-4 p-7 rounded-[14px] unr-modal-surface text-center space-y-3">
            <h3 className="text-base font-bold text-white">Belum Ada Sumber BYOS</h3>
            <p className="text-xs text-[#DCEBD2]/75">
              Tambahkan URL JSON feed milik Anda sendiri (Bring Your Own Source) atau gunakan Link Manual untuk mengunduh dari HTTP/HTTPS maupun magnet.
            </p>
            <button
              type="button"
              onClick={() => setByosModalOpen(true)}
              className="px-4 py-2 rounded-[10px] bg-[var(--theme-accent)] hover:brightness-110 text-[var(--theme-on-accent)] text-xs font-extrabold transition"
            >
              Kelola Sumber BYOS
            </button>
          </div>
        ) : normalizedCatalog.length === 0 ? (
          <div className="py-16 text-center text-sm text-[#DCEBD2]/65 space-y-3">
            <p>Tidak ada game yang cocok dengan filter atau pencarian saat ini.</p>
            {activeSource === 'decomp' && (
              <button
                type="button"
                onClick={() => setRepoModalOpen(true)}
                className="px-4 py-2 rounded-[10px] unr-modal-surface hover:border-[var(--theme-accent)] text-xs font-semibold text-white"
              >
                + Tempel Link Repo GitHub Langsung
              </button>
            )}
          </div>
        ) : (
          <>
            <div className={`grid ${gridColsClass} gap-4`}>
              {normalizedCatalog.map((item, idx) => {
                const rightPillText = item.romReady
                  ? 'ROM COCOK'
                  : item.kind === 'decomp' && item.repoCount > 1
                    ? `${item.repoCount} REPO`
                    : item.fileSize || '';
                const rightPillTone = item.romReady ? 'accent' : 'muted';

                return (
                  <CatalogPosterCard
                    key={item.id}
                    item={item}
                    index={idx}
                    title={item.name}
                    cover={item.cover}
                    hero={item.hero}
                    badgeLabel={item.badgeLabel}
                    badgeClass={item.badgeClass}
                    rightPillText={rightPillText}
                    rightPillTone={rightPillTone}
                    subtitle={item.subtitle}
                    aspect={effectiveAspect}
                    isDwelling={dwellingItemId === item.id}
                    isStageLocked={spotlightItem.id === item.id}
                    onHover={handleCardHoverStart}
                    onHoverLeave={handleCardHoverLeave}
                    onClick={handleActivateItem}
                  />
                );
              })}
            </div>

            {activeSource === 'decomp' && visibleDecomp.length < filteredDecompAll.length && (
              <div className="flex items-center justify-center gap-3 pt-6">
                <button
                  type="button"
                  onClick={() => setDecompVisibleCount((n) => n + 48)}
                  className="px-5 py-2.5 rounded-[10px] unr-modal-surface hover:border-[var(--theme-accent)] text-xs font-bold text-[var(--theme-accent)] transition"
                >
                  Muat 48 Game Lainnya ({filteredDecompAll.length - visibleDecomp.length} tersisa)
                </button>
                {decompSourceMeta.source && (
                  <span className="text-[11px] font-mono text-[#DCEBD2]/50">
                    {decompSourceMeta.source}
                    {decompSourceMeta.stale ? ' (offline)' : ''}
                  </span>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Unified Modal: Kelola Sumber BYOS */}
      {byosModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4"
          onClick={() => setByosModalOpen(false)}
        >
          <div
            data-modal-root="byos-sources"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="unr-modal-panel w-full max-w-2xl max-h-[85vh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 unr-modal-header px-6 py-3.5 flex items-center justify-between">
              <h2 className="unr-tech text-xs text-white tracking-wider">KELOLA SUMBER BYOS</h2>
              <button
                type="button"
                data-nav-item="true"
                autoFocus
                onClick={() => setByosModalOpen(false)}
                className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-[var(--theme-accent)] hover:bg-white/10 transition"
                aria-label="Tutup Kelola BYOS"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <form onSubmit={handleAddCustomFeed} className="p-4 rounded-[12px] unr-modal-surface space-y-3">
                <label className="block text-xs font-semibold text-[#DCEBD2]/85">
                  Tambah URL JSON Feed Sendiri (Server Pribadi / Katalog Indie)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={newFeedUrl}
                    onChange={(e) => setNewFeedUrl(e.target.value)}
                    placeholder="https://example.com/my-games-feed.json"
                    className="flex-1 px-3.5 py-2 rounded-[10px] bg-[rgba(var(--theme-deep-rgb),0.8)] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[var(--theme-accent)]"
                    required
                  />
                  <button
                    type="submit"
                    data-nav-item="true"
                    disabled={addingFeed}
                    className="gb-focus px-4 py-2 rounded-[10px] bg-[var(--theme-accent)] hover:brightness-110 text-xs font-extrabold text-[var(--theme-on-accent)] disabled:opacity-60 transition"
                  >
                    {addingFeed ? 'Memeriksa...' : 'Tambah'}
                  </button>
                </div>
                <p className="text-[11px] text-[#DCEBD2]/60">
                  Format: <code className="text-[#DCEBD2]/85">&#123; &quot;name&quot;: &quot;...&quot;, &quot;downloads&quot;: [&#123; &quot;title&quot;: &quot;...&quot;, &quot;uris&quot;: [&quot;https://...&quot;, &quot;magnet:?...&quot;], &quot;fileSize&quot;: &quot;...&quot; &#125;] &#125;</code>
                </p>
              </form>

              <div className="space-y-2.5">
                {customSources.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[#DCEBD2]/55">Belum ada sumber BYOS tersimpan.</div>
                ) : (
                  customSources.map((src) => (
                    <div
                      key={src.id}
                      className="p-3.5 rounded-[12px] unr-modal-surface flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white">{src.name}</div>
                        <div className="text-xs font-mono text-[#DCEBD2]/65 truncate">{src.url}</div>
                        <div className="text-[11px] text-[#DCEBD2]/80 mt-0.5">{src.itemCount} item tersedia</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          data-nav-item="true"
                          onClick={async () => {
                            const res = await window.api.refreshCustomSource(src.id);
                            if (res?.error) onToast(res.error, 'error');
                            else {
                              setCustomSources(res.sources || []);
                              setCustomItemsMap((p) => ({ ...p, [src.id]: res.items || [] }));
                              onToast(`Sumber "${src.name}" diperbarui.`, 'success');
                            }
                          }}
                          className="gb-focus p-2 rounded-lg unr-modal-surface hover:border-white/25 text-white"
                          title="Refresh feed"
                        >
                          <RefreshIcon className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          data-nav-item="true"
                          onClick={async () => {
                            const res = await window.api.removeCustomSource(src.id);
                            if (res?.sources) setCustomSources(res.sources);
                          }}
                          className="gb-focus p-2 rounded-lg bg-[#DC2626]/15 hover:bg-[#DC2626]/25 border border-[#F87171]/30 text-[#F87171]"
                          title="Hapus sumber"
                        >
                          <TrashIcon className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Unified Modal: Analisis Repo Decomp Langsung */}
      {repoModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4"
          onClick={() => setRepoModalOpen(false)}
        >
          <div
            data-modal-root="decomp-repo-paste"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="unr-modal-panel w-full max-w-lg overflow-hidden"
          >
            <div className="unr-modal-header px-5 py-3.5 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SparklesIcon className="w-4 h-4 text-[var(--theme-accent)]" />
                <h2 className="unr-tech text-xs text-white tracking-wider">ANALISIS REPOSITORI PORT</h2>
              </div>
              <button
                type="button"
                data-nav-item="true"
                onClick={() => setRepoModalOpen(false)}
                className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-[var(--theme-accent)] hover:bg-white/10 transition"
                aria-label="Tutup Analisis Repo"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (repoPasteUrl.trim()) openDecompDirectRepoUrl(repoPasteUrl.trim());
              }}
              className="p-5 space-y-4"
            >
              <p className="text-xs text-[#DCEBD2]/75 leading-relaxed">
                Tempel URL repositori GitHub, GitLab, atau Codeberg dari port PC Decomp/Recomp mana pun untuk dianalisis otomatis.
              </p>
              <input
                type="url"
                autoFocus
                value={repoPasteUrl}
                onChange={(e) => setRepoPasteUrl(e.target.value)}
                placeholder="https://github.com/HarbourMasters/2ship2harkinian"
                className="w-full px-3.5 py-2.5 rounded-[10px] unr-modal-surface text-xs font-mono text-white focus:outline-none focus:border-[var(--theme-accent)]"
                required
              />
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  data-nav-item="true"
                  onClick={() => setRepoModalOpen(false)}
                  className="gb-focus px-4 py-2 rounded-[10px] unr-modal-surface text-xs font-semibold text-[#DCEBD2]/85 hover:text-white"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  data-nav-item="true"
                  className="gb-focus px-5 py-2 rounded-[10px] bg-[var(--theme-accent)] hover:brightness-110 text-xs font-extrabold text-[var(--theme-on-accent)]"
                >
                  Analisis &amp; Pasang
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Download Setup & Metadata Preview Modal (Unified Simplified Theme Panel) */}
      {setupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4">
          <div
            data-modal-root="download-setup"
            role="dialog"
            aria-modal="true"
            className="unr-modal-panel w-full max-w-2xl max-h-[88vh] flex flex-col overflow-hidden"
          >
            <div className="shrink-0 unr-modal-header flex items-center justify-between px-6 py-3.5">
              <h2 className="unr-tech text-xs text-white tracking-wider truncate">
                {setupModal.isManual ? 'DOWNLOAD LINK MANUAL' : setupModal.title.toUpperCase()}
              </h2>
              <button
                type="button"
                data-nav-item="true"
                onClick={() => setSetupModal(null)}
                className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-[var(--theme-accent)] hover:bg-white/10 transition shrink-0"
                aria-label="Tutup Setup Download"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleStartDownload} className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
                {/* Metadata Preview Card */}
                <div className="flex gap-4 p-4 rounded-[12px] unr-modal-surface">
                  <div className="w-20 aspect-[2/3] rounded-lg overflow-hidden bg-[var(--theme-deep)] shrink-0">
                    {(metaPreview?.coverUrl || setupModal.item?.thumbnail) && (
                      <img
                        src={metaPreview?.coverUrl || setupModal.item?.thumbnail}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-xs font-bold text-[var(--theme-accent)]">
                        {previewLoading ? 'Mengambil metadata...' : 'Preview Metadata Otomatis'}
                      </span>
                      {metaPreview?.metadata?.rating && (
                        <span className="text-xs text-[#FBBF24]">★ {metaPreview.metadata.rating}</span>
                      )}
                    </div>
                    <div className="text-sm font-bold text-white truncate">
                      {metaPreview?.matchedName || setupModal.title || 'Game Baru'}
                    </div>
                    <div className="text-[11px] text-[#DCEBD2]/65 mt-0.5">
                      {(metaPreview?.metadata?.genres || []).join(', ') || setupModal.item?.genre || 'PC Game'}
                      {metaPreview?.metadata?.released ? ` · ${metaPreview.metadata.released}` : ''}
                    </div>
                    <p className="text-xs text-[#DCEBD2]/80 line-clamp-2 mt-1.5">
                      {metaPreview?.metadata?.description ||
                        setupModal.item?.description ||
                        'Klik "Cek Metadata" untuk mengambil poster & info game otomatis.'}
                    </p>
                  </div>
                </div>

                {/* Title + Metadata Fetch */}
                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Judul Game</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={setupModal.title}
                      onChange={(e) => setSetupModal((p) => ({ ...p, title: e.target.value }))}
                      placeholder="Contoh: Celeste"
                      className="flex-1 px-3.5 py-2 rounded-[10px] unr-modal-surface text-sm text-white focus:outline-none focus:border-[var(--theme-accent)]"
                      required
                    />
                    <button
                      type="button"
                      data-nav-item="true"
                      onClick={handleFetchPreview}
                      disabled={previewLoading}
                      className="gb-focus px-3.5 py-2 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.5)] text-xs font-semibold text-white transition"
                    >
                      Cek Metadata
                    </button>
                  </div>
                </div>

                {/* Quick actions for FreeToGame / Steam Store items without direct file URL */}
                {setupModal.item && (!setupModal.item.uris || setupModal.item.uris.length === 0) && (
                  <div className="p-3.5 rounded-[12px] unr-modal-surface flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-[#DCEBD2]/80">
                      Item katalog resmi ini tidak menyediakan file zip langsung — install lewat Steam atau buka halaman resmi:
                    </span>
                    <div className="flex gap-2">
                      {setupModal.item.steamInstallUri && (
                        <button
                          type="button"
                          data-nav-item="true"
                          onClick={() => window.api.openExternalUrl(setupModal.item.steamInstallUri)}
                          className="gb-focus inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#66C0F4] text-[#0B0D12] text-xs font-bold"
                        >
                          <DownloadIcon className="w-3.5 h-3.5" />
                          Install via Steam
                        </button>
                      )}
                      {setupModal.item.officialUrl && (
                        <button
                          type="button"
                          data-nav-item="true"
                          onClick={() => window.api.openExternalUrl(setupModal.item.officialUrl)}
                          className="gb-focus inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg unr-modal-surface text-xs font-semibold text-white"
                        >
                          <ExternalLinkIcon className="w-3.5 h-3.5" />
                          Halaman Resmi
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {setupModal.item?.uris?.length > 1 && (
                  <div>
                    <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Pilih Mirror / Link</label>
                    <select
                      value={setupModal.url}
                      onChange={(e) => setSetupModal((p) => ({ ...p, url: e.target.value }))}
                      className="w-full px-3.5 py-2 rounded-[10px] unr-modal-surface text-xs font-mono text-white"
                    >
                      {setupModal.item.uris.map((u) => (
                        <option key={u} value={u}>
                          {u.startsWith('magnet:') ? `[Magnet] ${u.slice(0, 72)}...` : u}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                    URL Download (Direct HTTPS .zip/.exe atau Magnet)
                  </label>
                  <input
                    type="text"
                    value={setupModal.url}
                    onChange={(e) => setSetupModal((p) => ({ ...p, url: e.target.value }))}
                    placeholder="https://... atau magnet:?xt=urn:btih:..."
                    className="w-full px-3.5 py-2 rounded-[10px] unr-modal-surface text-xs font-mono text-white focus:outline-none focus:border-[var(--theme-accent)]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Direktori Tujuan Download</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={setupModal.targetDir}
                      onChange={(e) => setSetupModal((p) => ({ ...p, targetDir: e.target.value }))}
                      placeholder="Contoh: D:\Games"
                      className="flex-1 px-3.5 py-2 rounded-[10px] unr-modal-surface text-xs font-mono text-white focus:outline-none focus:border-[var(--theme-accent)]"
                      required={!setupModal.url.trim().toLowerCase().startsWith('magnet:')}
                    />
                    <button
                      type="button"
                      data-nav-item="true"
                      onClick={handlePickDownloadDir}
                      className="gb-focus inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.5)] text-xs font-semibold text-white transition"
                    >
                      <FolderIcon className="w-4 h-4" />
                      Pilih Folder
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-5 pt-1">
                  <label className="flex items-center gap-2 text-xs text-[#DCEBD2]/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={setupModal.autoExtract}
                      onChange={(e) => setSetupModal((p) => ({ ...p, autoExtract: e.target.checked }))}
                      className="accent-[var(--theme-accent)]"
                    />
                    Auto-extract jika file `.zip`
                  </label>
                  <label className="flex items-center gap-2 text-xs text-[#DCEBD2]/80 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={setupModal.autoAddToLibrary}
                      onChange={(e) => setSetupModal((p) => ({ ...p, autoAddToLibrary: e.target.checked }))}
                      className="accent-[var(--theme-accent)]"
                    />
                    Otomatis masukkan ke Library setelah selesai
                  </label>
                </div>
              </div>

              <div className="shrink-0 unr-modal-footer flex justify-end gap-2.5 px-6 py-3.5">
                <button
                  type="button"
                  data-nav-item="true"
                  onClick={() => setSetupModal(null)}
                  className="gb-focus px-4 py-2 rounded-[10px] unr-modal-surface text-xs font-semibold text-[#DCEBD2]/85 hover:text-white transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  data-nav-item="true"
                  className="gb-focus inline-flex items-center gap-2 px-5 py-2 rounded-[10px] bg-[var(--theme-accent)] hover:brightness-110 text-xs font-extrabold text-[var(--theme-on-accent)] transition"
                >
                  <DownloadIcon className="w-4 h-4" />
                  {setupModal.url.trim().toLowerCase().startsWith('magnet:')
                    ? 'Buka di Client Torrent'
                    : 'Mulai Download'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <DecompSetupModal
        modal={decompSetupModal}
        setModal={setDecompSetupModal}
        hidden={decompModalHidden}
        onMinimizeToBackground={() => setDecompModalHidden(true)}
        activeDecompJob={activeDecompJob}
        settings={settings}
        decompStableOnly={decompStableOnly}
        setDecompStableOnly={setDecompStableOnly}
        showReadmePreview={showReadmePreview}
        setShowReadmePreview={setShowReadmePreview}
        romMatch={decompSetupModal ? decompGameRomMatches[decompSetupModal.gameGroup?.gameKey] : null}
        onSelectRepo={selectRepoAndAnalyze}
        onRefreshMetadata={refreshDecompGameMetadata}
        onLibraryRefresh={onLibraryRefresh}
        onOpenGame={onOpenGame}
        onToast={onToast}
      />
    </div>
  );
}
