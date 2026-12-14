import { useEffect, useMemo, useState } from 'react';
import {
  CloseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SearchIcon,
  TrashIcon,
} from './Icons.jsx';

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
  downloading: { label: 'Mengunduh', cls: 'bg-[#D8FF3D]/15 text-[#D8FF3D] border-[#D8FF3D]/30' },
  extracting: { label: 'Mengekstrak .zip', cls: 'bg-[#A78BFA]/15 text-[#C4B5FD] border-[#A78BFA]/30' },
  paused: { label: 'Dijeda', cls: 'bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/30' },
  completed: { label: 'Selesai', cls: 'bg-[#34D399]/15 text-[#34D399] border-[#34D399]/30' },
  'handed-off': { label: 'Client Torrent / OS', cls: 'bg-[#66C0F4]/15 text-[#66C0F4] border-[#66C0F4]/30' },
  canceled: { label: 'Dibatalkan', cls: 'bg-white/10 text-[#DCEBD2]/65 border-white/10' },
  error: { label: 'Gagal', cls: 'bg-[#DC2626]/15 text-[#F87171] border-[#F87171]/30' },
};

export function DownloadsView({
  settings,
  downloads,
  initialTab = 'browse',
  onDownloadsChange,
  onLibraryRefresh,
  onToast,
}) {
  const [tab, setTab] = useState(initialTab); // 'browse' | 'queue' | 'sources'
  const [catalogSource, setCatalogSource] = useState('freetogame'); // 'freetogame' | 'steam' | 'custom'
  const [ftgItems, setFtgItems] = useState([]);
  const [ftgLoading, setFtgLoading] = useState(false);
  const [ftgGenre, setFtgGenre] = useState('all');

  const [steamQuery, setSteamQuery] = useState('');
  const [steamItems, setSteamItems] = useState([]);
  const [steamLoading, setSteamLoading] = useState(false);

  const [customSources, setCustomSources] = useState([]);
  const [customItemsMap, setCustomItemsMap] = useState({}); // sourceId -> items[]
  const [newFeedUrl, setNewFeedUrl] = useState('');
  const [addingFeed, setAddingFeed] = useState(false);

  const [browseSearch, setBrowseSearch] = useState('');

  // Download Setup / Manual Modal
  const [setupModal, setSetupModal] = useState(null);
  const [metaPreview, setMetaPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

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
        // Load items for saved custom feeds in background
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
      .filter((it) => (!q ? true : it.title.toLowerCase().includes(q) || (it.description || '').toLowerCase().includes(q)))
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

  const openSetupForItem = async (item) => {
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
  };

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
    setTab('queue');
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

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Header Bar */}
      <div className="shrink-0 px-6 pt-5 pb-3 border-b border-white/8 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <h1 className="text-xl font-bold text-white">Download & Discover</h1>
          <div className="flex rounded-xl bg-[#0D2405] p-1 border border-white/10">
            <button
              onClick={() => setTab('browse')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === 'browse' ? 'bg-[#12340A] text-white' : 'text-[#DCEBD2]/65 hover:text-white'
              }`}
            >
              Jelajah Katalog
            </button>
            <button
              onClick={() => setTab('queue')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === 'queue' ? 'bg-[#12340A] text-white' : 'text-[#DCEBD2]/65 hover:text-white'
              }`}
            >
              Antrean
              {activeQueueCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#D8FF3D] text-[#071801] text-white text-[10px]">
                  {activeQueueCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setTab('sources')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                tab === 'sources' ? 'bg-[#12340A] text-white' : 'text-[#DCEBD2]/65 hover:text-white'
              }`}
            >
              Sumber BYOS ({customSources.length})
            </button>
          </div>
        </div>

        <button
          onClick={() => openSetupForItem(null)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] text-xs font-extrabold shadow-[2px_2px_0_#020800]"
        >
          <PlusIcon className="w-4 h-4" />
          Download Link Manual (HTTP / Magnet)
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {tab === 'browse' && (
          <div className="space-y-5">
            {/* Source Switch & Search */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex rounded-xl bg-[#0D2405] p-1 border border-white/10">
                {[
                  { id: 'freetogame', label: `FreeToGame (${ftgItems.length})` },
                  { id: 'steam', label: 'Steam Store' },
                  { id: 'custom', label: `Sumber BYOS (${allCustomItems.length})` },
                ].map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setCatalogSource(s.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                      catalogSource === s.id ? 'bg-[#D8FF3D] text-[#071801] text-white' : 'text-[#DCEBD2]/80 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {catalogSource === 'steam' ? (
                <form onSubmit={handleSearchSteam} className="flex gap-2 flex-1 max-w-md">
                  <div className="relative flex-1">
                    <SearchIcon className="w-3.5 h-3.5 text-[#DCEBD2]/65 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={steamQuery}
                      onChange={(e) => setSteamQuery(e.target.value)}
                      placeholder="Cari game di Steam Store..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#0D2405] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={steamLoading}
                    className="px-4 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801]"
                  >
                    {steamLoading ? 'Mencari...' : 'Cari'}
                  </button>
                </form>
              ) : (
                <div className="flex items-center gap-2 flex-1 max-w-md">
                  <div className="relative flex-1">
                    <SearchIcon className="w-3.5 h-3.5 text-[#DCEBD2]/65 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={browseSearch}
                      onChange={(e) => setBrowseSearch(e.target.value)}
                      placeholder="Filter judul katalog..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-[#0D2405] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                  {catalogSource === 'freetogame' && (
                    <select
                      value={ftgGenre}
                      onChange={(e) => setFtgGenre(e.target.value)}
                      className="px-3 py-2 rounded-xl bg-[#0D2405] border border-white/12 text-xs text-white"
                    >
                      {ftgGenres.map((gr) => (
                        <option key={gr} value={gr}>
                          {gr === 'all' ? 'Semua Genre' : gr}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>

            {/* Catalog Grid */}
            {catalogSource === 'freetogame' && (
              ftgLoading ? (
                <div className="py-16 text-center text-sm text-[#DCEBD2]/65">Memuat katalog FreeToGame...</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {filteredFtg.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => openSetupForItem(item)}
                      className="group text-left rounded-xl overflow-hidden bg-[#0D2405] border border-white/8 hover:border-[#D8FF3D] transition flex flex-col"
                    >
                      <div className="aspect-video w-full overflow-hidden bg-[#12340A]">
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      </div>
                      <div className="p-3.5 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-sm font-bold text-white truncate">{item.title}</span>
                            <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#34D399]/12 text-[#34D399] border border-[#34D399]/25">
                              Gratis
                            </span>
                          </div>
                          <p className="text-xs text-[#DCEBD2]/65 line-clamp-2">{item.description}</p>
                        </div>
                        <div className="mt-3 pt-2 border-t border-white/6 flex items-center justify-between text-[11px] text-[#DCEBD2]/80">
                          <span>{item.genre}</span>
                          <span>{item.publisher}</span>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )
            )}

            {catalogSource === 'steam' && (
              steamItems.length === 0 ? (
                <div className="py-16 text-center text-sm text-[#DCEBD2]/65">
                  Ketik judul game di kotak pencarian Steam Store di atas untuk melihat detail, metadata, atau tombol Install Steam.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                  {steamItems.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => openSetupForItem(item)}
                      className="group text-left rounded-xl overflow-hidden bg-[#0D2405] border border-white/8 hover:border-[#D8FF3D] transition flex flex-col"
                    >
                      <div className="aspect-[2/3] w-full overflow-hidden bg-[#12340A]">
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                      </div>
                      <div className="p-2.5">
                        <div className="text-xs font-semibold text-white truncate">{item.title}</div>
                        <div className="text-[11px] text-[#66C0F4] mt-0.5">{item.genre}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )
            )}

            {catalogSource === 'custom' && (
              customSources.length === 0 ? (
                <div className="max-w-xl mx-auto mt-8 p-7 rounded-2xl bg-[#0D2405] border border-white/10 text-center">
                  <h3 className="text-base font-bold text-white mb-2">Belum Ada Sumber BYOS</h3>
                  <p className="text-xs text-[#DCEBD2]/80 mb-4">
                    Tambahkan URL JSON feed milik Anda sendiri di tab &ldquo;Sumber BYOS&rdquo;, atau gunakan tombol &ldquo;Download Link Manual&rdquo; untuk langsung mengunduh dari URL HTTP/HTTPS atau magnet.
                  </p>
                  <button
                    onClick={() => setTab('sources')}
                    className="px-4 py-2 rounded-xl bg-[#D8FF3D] text-[#071801] text-xs font-semibold text-white"
                  >
                    Kelola Sumber BYOS
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {allCustomItems.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => openSetupForItem(item)}
                      className="text-left p-4 rounded-xl bg-[#0D2405] border border-white/10 hover:border-[#D8FF3D] transition"
                    >
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <span className="text-sm font-bold text-white line-clamp-1">{item.title}</span>
                        {item.fileSize && (
                          <span className="shrink-0 px-2 py-0.5 rounded bg-[#12340A] text-[10px] text-[#DCEBD2]/80">
                            {item.fileSize}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#DCEBD2]/65 mb-2">
                        {item.sourceName} • {item.uris.length} link tersedia
                      </div>
                      {item.description && (
                        <p className="text-xs text-[#DCEBD2]/80 line-clamp-2">{item.description}</p>
                      )}
                    </button>
                  ))}
                </div>
              )
            )}
          </div>
        )}

        {tab === 'queue' && (
          <div className="space-y-3 max-w-4xl">
            {downloads.length === 0 ? (
              <div className="py-16 text-center text-sm text-[#DCEBD2]/65">
                Belum ada riwayat atau antrean download. Mulai dari tab &ldquo;Jelajah Katalog&rdquo; atau tombol &ldquo;Download Link Manual&rdquo;.
              </div>
            ) : (
              downloads.map((d) => {
                const badge = STATUS_BADGE[d.status] || STATUS_BADGE.downloading;
                return (
                  <div
                    key={d.id}
                    className="p-4 rounded-2xl bg-[#0D2405] border border-white/10 flex flex-col sm:flex-row gap-4 items-start sm:items-center"
                  >
                    <div className="w-12 h-16 rounded-lg overflow-hidden bg-[#12340A] shrink-0 border border-white/10">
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
                          <div className="w-full h-2 rounded-full bg-[#041000] overflow-hidden mb-1.5">
                            <div
                              className={`h-full transition-all duration-200 ${
                                d.status === 'paused' ? 'bg-[#FBBF24]' : 'bg-[#D8FF3D]'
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
                                ? `${formatSpeed(d.speedBps)}${d.etaSeconds ? ` • Sisa ${formatEta(d.etaSeconds)}` : ''}`
                                : ''}
                            </span>
                          </div>
                        </div>
                      )}

                      {d.status === 'error' && d.error && (
                        <div className="text-xs text-[#F87171]">{d.error}</div>
                      )}
                    </div>

                    {/* Queue Item Actions */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {d.status === 'downloading' && (
                        <button
                          onClick={() => window.api.pauseDownload(d.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/10 text-xs font-medium text-white"
                        >
                          <PauseIcon className="w-3.5 h-3.5" />
                          Pause
                        </button>
                      )}
                      {(d.status === 'paused' || d.status === 'error') && (
                        <button
                          onClick={() => window.api.resumeDownload(d.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801]"
                        >
                          <PlayIcon className="w-3.5 h-3.5" />
                          Lanjutkan
                        </button>
                      )}
                      {(d.status === 'downloading' || d.status === 'paused') && (
                        <button
                          onClick={() => window.api.cancelDownload(d.id)}
                          className="px-3 py-1.5 rounded-lg bg-[#DC2626]/15 hover:bg-[#DC2626]/25 border border-[#F87171]/30 text-xs font-medium text-[#F87171]"
                        >
                          Batal
                        </button>
                      )}
                      {(d.status === 'completed' || d.status === 'handed-off') && (
                        <>
                          <button
                            onClick={() => window.api.openDownloadFolder(d.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/10 text-xs font-medium text-white"
                          >
                            <FolderIcon className="w-3.5 h-3.5" />
                            Folder
                          </button>
                          <button
                            onClick={() => handleScanToLibrary(d.id)}
                            className="px-3 py-1.5 rounded-lg bg-[#34D399]/15 hover:bg-[#34D399]/25 border border-[#34D399]/35 text-xs font-semibold text-[#34D399]"
                          >
                            Scan ke Library
                          </button>
                        </>
                      )}
                      <button
                        onClick={async () => {
                          const res = await window.api.removeDownload(d.id);
                          if (res?.downloads) onDownloadsChange(res.downloads);
                        }}
                        className="p-1.5 rounded-lg text-[#DCEBD2]/65 hover:text-[#F87171] hover:bg-white/6"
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
        )}

        {tab === 'sources' && (
          <div className="max-w-3xl space-y-5">
            <form onSubmit={handleAddCustomFeed} className="p-5 rounded-2xl bg-[#0D2405] border border-white/10 space-y-3">
              <label className="block text-xs font-semibold text-[#DCEBD2]/80">
                Tambah URL JSON Feed Sendiri (BYOS — Server Pribadi / Katalog Indie)
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={newFeedUrl}
                  onChange={(e) => setNewFeedUrl(e.target.value)}
                  placeholder="https://example.com/my-games-feed.json"
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#041000] border border-white/12 text-sm font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                  required
                />
                <button
                  type="submit"
                  disabled={addingFeed}
                  className="px-4 py-2.5 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] disabled:opacity-60"
                >
                  {addingFeed ? 'Memeriksa...' : 'Tambah Sumber'}
                </button>
              </div>
              <p className="text-[11px] text-[#DCEBD2]/65">
                Mendukung format standar <code className="text-[#DCEBD2]/80">&#123; &quot;name&quot;: &quot;...&quot;, &quot;downloads&quot;: [&#123; &quot;title&quot;: &quot;...&quot;, &quot;uris&quot;: [&quot;https://...&quot;, &quot;magnet:?...&quot;], &quot;fileSize&quot;: &quot;...&quot; &#125;] &#125;</code>.
              </p>
            </form>

            <div className="space-y-2.5">
              {customSources.map((src) => (
                <div
                  key={src.id}
                  className="p-4 rounded-xl bg-[#0D2405] border border-white/10 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white">{src.name}</div>
                    <div className="text-xs font-mono text-[#DCEBD2]/65 truncate">{src.url}</div>
                    <div className="text-[11px] text-[#DCEBD2]/80 mt-0.5">{src.itemCount} item tersedia</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={async () => {
                        const res = await window.api.refreshCustomSource(src.id);
                        if (res?.error) onToast(res.error, 'error');
                        else {
                          setCustomSources(res.sources || []);
                          setCustomItemsMap((p) => ({ ...p, [src.id]: res.items || [] }));
                          onToast(`Sumber "${src.name}" diperbarui.`, 'success');
                        }
                      }}
                      className="p-2 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/10 text-white"
                      title="Refresh feed"
                    >
                      <RefreshIcon className="w-4 h-4" />
                    </button>
                    <button
                      onClick={async () => {
                        const res = await window.api.removeCustomSource(src.id);
                        if (res?.sources) setCustomSources(res.sources);
                      }}
                      className="p-2 rounded-lg bg-[#DC2626]/15 hover:bg-[#DC2626]/25 border border-[#F87171]/30 text-[#F87171]"
                      title="Hapus sumber"
                    >
                      <TrashIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Download Setup & Metadata Preview Modal */}
      {setupModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl bg-[#0D2405] border border-white/14 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
              <h2 className="text-base font-bold text-white">
                {setupModal.isManual ? 'Download dari Link Manual' : setupModal.title}
              </h2>
              <button
                onClick={() => setSetupModal(null)}
                className="p-1.5 rounded-lg text-[#DCEBD2]/65 hover:text-white hover:bg-white/8"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleStartDownload} className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* Metadata Preview Card */}
              <div className="flex gap-4 p-4 rounded-xl bg-[#041000] border border-white/10">
                <div className="w-20 aspect-[2/3] rounded-lg overflow-hidden bg-[#12340A] shrink-0">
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
                    <span className="text-xs font-bold text-[#D8FF3D]">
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
                    {metaPreview?.metadata?.released ? ` • ${metaPreview.metadata.released}` : ''}
                  </div>
                  <p className="text-xs text-[#DCEBD2]/80 line-clamp-2 mt-1.5">
                    {metaPreview?.metadata?.description || setupModal.item?.description || 'Klik "Cek Metadata" untuk mengambil poster & info game otomatis.'}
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
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-sm text-white focus:outline-none focus:border-[#D8FF3D]"
                    required
                  />
                  <button
                    type="button"
                    onClick={handleFetchPreview}
                    disabled={previewLoading}
                    className="px-3.5 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white"
                  >
                    Cek Metadata
                  </button>
                </div>
              </div>

              {/* Quick actions for FreeToGame / Steam Store items without direct file URL */}
              {setupModal.item && (!setupModal.item.uris || setupModal.item.uris.length === 0) && (
                <div className="p-3.5 rounded-xl bg-[#12340A] border border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[#DCEBD2]/80">
                    Item katalog resmi ini tidak menyediakan file zip langsung — install lewat Steam atau buka halaman resmi:
                  </span>
                  <div className="flex gap-2">
                    {setupModal.item.steamInstallUri && (
                      <button
                        type="button"
                        onClick={() => window.api.openExternalUrl(setupModal.item.steamInstallUri)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#66C0F4] text-[#0B0D12] text-xs font-bold"
                      >
                        <DownloadIcon className="w-3.5 h-3.5" />
                        Install via Steam
                      </button>
                    )}
                    {setupModal.item.officialUrl && (
                      <button
                        type="button"
                        onClick={() => window.api.openExternalUrl(setupModal.item.officialUrl)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#041000] border border-white/14 text-xs font-semibold text-white"
                      >
                        <ExternalLinkIcon className="w-3.5 h-3.5" />
                        Halaman Resmi
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Choose among multiple URIs if BYOS item has several */}
              {setupModal.item?.uris?.length > 1 && (
                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Pilih Mirror / Link</label>
                  <select
                    value={setupModal.url}
                    onChange={(e) => setSetupModal((p) => ({ ...p, url: e.target.value }))}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white"
                  >
                    {setupModal.item.uris.map((u) => (
                      <option key={u} value={u}>
                        {u.startsWith('magnet:') ? `[Magnet] ${u.slice(0, 72)}...` : u}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Direct URL / Magnet Input */}
              <div>
                <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                  URL Download (Direct HTTPS .zip/.exe atau Magnet)
                </label>
                <input
                  type="text"
                  value={setupModal.url}
                  onChange={(e) => setSetupModal((p) => ({ ...p, url: e.target.value }))}
                  placeholder="https://... atau magnet:?xt=urn:btih:..."
                  className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                  required
                />
              </div>

              {/* Target Directory */}
              <div>
                <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Direktori Tujuan Download</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={setupModal.targetDir}
                    onChange={(e) => setSetupModal((p) => ({ ...p, targetDir: e.target.value }))}
                    placeholder="Contoh: D:\Games"
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white"
                    required={!setupModal.url.trim().toLowerCase().startsWith('magnet:')}
                  />
                  <button
                    type="button"
                    onClick={handlePickDownloadDir}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-medium text-white"
                  >
                    <FolderIcon className="w-4 h-4" />
                    Pilih Folder
                  </button>
                </div>
              </div>

              {/* Options */}
              <div className="flex flex-wrap gap-5 pt-1">
                <label className="flex items-center gap-2 text-xs text-[#DCEBD2]/80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setupModal.autoExtract}
                    onChange={(e) => setSetupModal((p) => ({ ...p, autoExtract: e.target.checked }))}
                    className="accent-[#D8FF3D]"
                  />
                  Auto-extract jika file `.zip`
                </label>
                <label className="flex items-center gap-2 text-xs text-[#DCEBD2]/80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setupModal.autoAddToLibrary}
                    onChange={(e) => setSetupModal((p) => ({ ...p, autoAddToLibrary: e.target.checked }))}
                    className="accent-[#D8FF3D]"
                  />
                  Otomatis masukkan ke Library setelah selesai
                </label>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setSetupModal(null)}
                  className="px-4 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/10 text-xs font-medium text-[#DCEBD2]/80"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] shadow-[2px_2px_0_#020800]"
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
    </div>
  );
}
