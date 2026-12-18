import { useEffect, useRef, useState } from 'react';
import { CloseIcon, FolderIcon, PlusIcon, SearchIcon, StarIcon } from './Icons.jsx';
import { GameCover } from './GameCover.jsx';

export function EditGameModal({ game, onClose, onSave, onOpenSettings }) {
  const [activeTab, setActiveTab] = useState('details'); // 'details' | 'metadata' | 'artwork'
  const modalRef = useRef(null);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      const first = modalRef.current?.querySelector('[data-nav-item]:not([disabled]), button:not([disabled])');
      if (first && typeof first.focus === 'function') first.focus({ preventScroll: true });
    });
    const tabs = ['details', 'metadata', 'artwork'];
    const onTabSwitch = (e) => {
      if (e.detail?.modal !== 'edit-game') return;
      setActiveTab((cur) => {
        const idx = Math.max(0, tabs.indexOf(cur));
        const next = e.detail.dir === 'nextTab' ? (idx + 1) % tabs.length : (idx - 1 + tabs.length) % tabs.length;
        return tabs[next];
      });
    };
    window.addEventListener('gc-modal-tab', onTabSwitch);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('gc-modal-tab', onTabSwitch);
    };
  }, []);
  const [form, setForm] = useState({
    ...game,
    tags: [...(game.tags || [])],
    metadata: {
      genres: [...(game.metadata?.genres || [])],
      rating: game.metadata?.rating ?? '',
      released: game.metadata?.released || '',
      description: game.metadata?.description || '',
      screenshots: [...(game.metadata?.screenshots || [])],
      trailerUrl: game.metadata?.trailerUrl || '',
    },
  });
  const [genresText, setGenresText] = useState((game.metadata?.genres || []).join(', '));
  const [tagInput, setTagInput] = useState('');

  // Metadata Picker State
  const [metaSource, setMetaSource] = useState('steam'); // 'steam' | 'rawg'
  const [metaQuery, setMetaQuery] = useState(game.name || '');
  const [metaResults, setMetaResults] = useState([]);
  const [metaSearching, setMetaSearching] = useState(false);
  const [applyingCandidateId, setApplyingCandidateId] = useState('');
  const [metaNotice, setMetaNotice] = useState({ message: '', missingKey: '' });
  const [appliedMetaSummary, setAppliedMetaSummary] = useState(null);
  const [replaceArtwork, setReplaceArtwork] = useState(true);
  const [replaceTitle, setReplaceTitle] = useState(true);
  const [failedMetaThumbs, setFailedMetaThumbs] = useState(() => new Set());

  // Artwork Picker State
  const [artTarget, setArtTarget] = useState('cover'); // 'cover' | 'hero' | 'logo'
  const [artSource, setArtSource] = useState('steam'); // 'steam' | 'rawg' | 'steamgriddb' | 'google'
  const [orientation, setOrientation] = useState('portrait');
  const [searchQuery, setSearchQuery] = useState(game.name || '');
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [cachingUrl, setCachingUrl] = useState('');
  const [failedUrls, setFailedUrls] = useState(() => new Set());
  const [artNotice, setArtNotice] = useState({ message: '', missingKey: '' });

  const addTag = () => {
    const clean = tagInput.trim();
    if (!clean) return;
    if (!form.tags.includes(clean)) {
      setForm((prev) => ({ ...prev, tags: [...prev.tags, clean] }));
    }
    setTagInput('');
  };

  const removeTag = (tag) => {
    setForm((prev) => ({ ...prev, tags: prev.tags.filter((t) => t !== tag) }));
  };

  const handlePickLocal = async () => {
    const cachedUri = await window.api.pickLocalCover(artTarget);
    if (cachedUri) {
      setForm((prev) => ({ ...prev, [artTarget]: cachedUri }));
    }
  };

  const handleSearch = async (e) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    setFailedUrls(new Set());
    setArtNotice({ message: '', missingKey: '' });
    const res = await window.api.searchCovers({
      query: searchQuery.trim(),
      source: artSource,
      orientation: artTarget === 'hero' ? 'landscape' : orientation,
      target: artTarget,
    });
    setSearching(false);

    if (res?.missingKey) {
      setResults([]);
      setArtNotice({
        message: `${res.missingKey} belum diisi di Settings.`,
        missingKey: res.missingKey,
      });
      return;
    }
    if (res?.error) {
      setResults([]);
      setArtNotice({ message: res.error, missingKey: '' });
      return;
    }
    setResults(res?.items || []);
    if ((res?.items || []).length === 0) {
      setArtNotice({ message: 'Tidak ada gambar ditemukan.', missingKey: '' });
    }
  };

  const handleSelectOnlineImage = async (imgUrl) => {
    setCachingUrl(imgUrl);
    const cached = await window.api.cacheCoverUrl({ url: imgUrl, target: artTarget });
    setCachingUrl('');
    setForm((prev) => ({ ...prev, [artTarget]: cached || imgUrl }));
  };

  const handleSearchMetadata = async () => {
    const q = metaQuery.trim();
    if (!q) return;
    setMetaSearching(true);
    setFailedMetaThumbs(new Set());
    setMetaNotice({ message: '', missingKey: '' });
    try {
      const res = await window.api.searchMetadataCandidates({
        query: q,
        source: metaSource,
      });
      if (res?.missingKey) {
        setMetaResults([]);
        setMetaNotice({
          message: `${res.missingKey} belum diisi di Settings.`,
          missingKey: res.missingKey,
        });
        return;
      }
      if (res?.error) {
        setMetaResults([]);
        setMetaNotice({ message: res.error, missingKey: '' });
        return;
      }
      const items = res?.items || [];
      setMetaResults(items);
      if (items.length === 0) {
        setMetaNotice({
          message: 'Tidak ada game ditemukan. Coba ketik judul lengkap (mis. Persona 3 Reload).',
          missingKey: '',
        });
      }
    } finally {
      setMetaSearching(false);
    }
  };

  const handleApplyCandidate = async (candidate) => {
    setApplyingCandidateId(candidate.id);
    setMetaNotice({ message: '', missingKey: '' });
    try {
      const data = await window.api.fetchMetadataByCandidate({
        source: candidate.source,
        id: candidate.id,
      });
      if (data?.missingKey) {
        setMetaNotice({
          message: `${data.missingKey} belum diisi di Settings.`,
          missingKey: data.missingKey,
        });
        return;
      }
      if (!data || data.error) {
        setMetaNotice({
          message: data?.error || 'Gagal menarik metadata game tersebut.',
          missingKey: '',
        });
        return;
      }

      const fetchedMeta = data.metadata || {};
      const nextGenres = [...(fetchedMeta.genres || [])];
      const nextScreenshots =
        fetchedMeta.screenshots && fetchedMeta.screenshots.length > 0
          ? [...fetchedMeta.screenshots]
          : [...(form.metadata?.screenshots || [])];
      const nextTrailerUrl = fetchedMeta.trailerUrl || form.metadata?.trailerUrl || '';
      setForm((prev) => ({
        ...prev,
        name: replaceTitle && data.officialName ? data.officialName : prev.name,
        cover: replaceArtwork && data.cover ? data.cover : prev.cover,
        hero: replaceArtwork && data.hero ? data.hero : prev.hero,
        logo: replaceArtwork && data.logo ? data.logo : prev.logo,
        metadata: {
          genres: nextGenres,
          rating: fetchedMeta.rating ?? '',
          released: fetchedMeta.released || '',
          description: fetchedMeta.description || '',
          screenshots:
            fetchedMeta.screenshots && fetchedMeta.screenshots.length > 0
              ? [...fetchedMeta.screenshots]
              : [...(prev.metadata?.screenshots || [])],
          trailerUrl: fetchedMeta.trailerUrl || prev.metadata?.trailerUrl || '',
        },
      }));
      setGenresText(nextGenres.join(', '));
      setAppliedMetaSummary({
        officialName: data.officialName || candidate.name,
        hasCover: Boolean(data.cover),
        hasHero: Boolean(data.hero),
        hasLogo: Boolean(data.logo),
        hasTrailer: Boolean(nextTrailerUrl),
        screenshotCount: nextScreenshots.length,
      });
    } finally {
      setApplyingCandidateId('');
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const parsedGenres = genresText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const rawRating = String(form.metadata?.rating ?? '').trim();
    const numericRating = rawRating === '' ? null : Number(rawRating);
    onSave({
      ...form,
      name: (form.name || '').trim() || game.name,
      path: (form.path || '').trim(),
      launchUri: (form.launchUri || '').trim(),
      launchArgs: (form.launchArgs || '').trim(),
      installDir: (form.installDir || '').trim(),
      processName: (form.processName || '').trim(),
      logo: form.logo || '',
      metadata: {
        ...(form.metadata || {}),
        genres: parsedGenres,
        rating: Number.isFinite(numericRating) ? numericRating : null,
        released: (form.metadata?.released || '').trim(),
        description: (form.metadata?.description || '').trim(),
        screenshots: form.metadata?.screenshots || [],
        trailerUrl: (form.metadata?.trailerUrl || '').trim(),
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4">
      <div
        ref={modalRef}
        data-modal-root="edit-game"
        role="dialog"
        aria-modal="true"
        className="unr-modal-panel w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Modal Header */}
        <div className="shrink-0 unr-modal-header flex items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-4 min-w-0">
            <h2 className="unr-tech text-xs text-white tracking-wider shrink-0">EDIT GAME</h2>
            <div className="flex rounded-lg unr-modal-surface p-1 gap-1">
              {[
                { id: 'details', label: 'Detail & Launch' },
                { id: 'metadata', label: 'Metadata' },
                { id: 'artwork', label: 'Cover & Hero' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-nav-item="true"
                  onClick={() => setActiveTab(t.id)}
                  className={`gb-focus px-3 py-1 rounded-md text-xs transition ${
                    activeTab === t.id
                      ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)] font-bold'
                      : 'text-[#DCEBD2]/70 hover:text-white font-semibold'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            data-nav-item="true"
            onClick={onClose}
            className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-[var(--theme-accent)] hover:bg-white/10 transition shrink-0"
            aria-label="Tutup"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6">
          {activeTab === 'details' ? (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Nama Game</label>
                <input
                  type="text"
                  value={form.name || ''}
                  onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#041000] border border-white/12 text-sm text-white focus:outline-none focus:border-[#D8FF3D]"
                  required
                />
              </div>

              {form.launchType === 'uri' ? (
                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Launch URI</label>
                  <input
                    type="text"
                    value={form.launchUri || ''}
                    onChange={(e) => setForm((p) => ({ ...p, launchUri: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#041000] border border-white/12 text-sm font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Executable Path</label>
                  <input
                    type="text"
                    value={form.path || ''}
                    onChange={(e) => setForm((p) => ({ ...p, path: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#041000] border border-white/12 text-sm font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                  Launch Arguments (opsional, contoh: <code className="text-[#D8FF3D]">-fullscreen -dx12</code>)
                </label>
                <input
                  type="text"
                  value={form.launchArgs || ''}
                  onChange={(e) => setForm((p) => ({ ...p, launchArgs: e.target.value }))}
                  placeholder="-windowed -skipintro"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#041000] border border-white/12 text-sm font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                    Working Directory (<code className="text-[#D8FF3D]">installDir</code>)
                  </label>
                  <input
                    type="text"
                    value={form.installDir || ''}
                    onChange={(e) => setForm((p) => ({ ...p, installDir: e.target.value }))}
                    placeholder="Folder instalasi game..."
                    className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">
                    Proses Game yang Dipantau (<code className="text-[#D8FF3D]">.exe</code>)
                  </label>
                  <input
                    type="text"
                    value={form.processName || ''}
                    onChange={(e) => setForm((p) => ({ ...p, processName: e.target.value }))}
                    placeholder="Contoh: VALORANT-Win64-Shipping.exe"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                  />
                  <p className="text-[11px] text-[#DCEBD2]/65 mt-1">
                    Penting untuk game via Riot/Rockstar launcher agar playtime tetap terhitung saat launcher menutup diri.
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#DCEBD2]/80 mb-1.5">Kategori / Tag Custom</label>
                <div className="flex gap-2 mb-2.5">
                  <input
                    type="text"
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addTag();
                      }
                    }}
                    placeholder="Tambah tag (mis. RPG, Co-op, Indie)..."
                    className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-sm text-white focus:outline-none focus:border-[#D8FF3D]"
                  />
                  <button
                    type="button"
                    onClick={addTag}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-sm font-medium text-white"
                  >
                    <PlusIcon className="w-4 h-4" />
                    Tambah
                  </button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {form.tags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[#D8FF3D]/15 text-[#D8FF3D] border border-[#D8FF3D]/30"
                    >
                      #{tag}
                      <button
                        type="button"
                        onClick={() => removeTag(tag)}
                        className="hover:text-white"
                        aria-label={`Hapus tag ${tag}`}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {form.tags.length === 0 && (
                    <span className="text-xs text-[#DCEBD2]/65">Belum ada tag custom.</span>
                  )}
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, favorite: !p.favorite }))}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border transition ${
                    form.favorite
                      ? 'bg-[#FBBF24]/15 text-[#FBBF24] border-[#FBBF24]/35'
                      : 'bg-[#12340A] text-[#DCEBD2]/80 border-white/10 hover:text-white'
                  }`}
                >
                  <StarIcon filled={form.favorite} className="w-4 h-4" />
                  Tandai sebagai Favorit
                </button>
              </div>
            </div>
          ) : activeTab === 'metadata' ? (
            <div className="space-y-5">
              {/* Source & Search Controls */}
              <div className="p-4 rounded-xl bg-[#041000] border border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-white">Cari & Pilih Game Resmi</h3>
                    <p className="text-[11px] text-[#DCEBD2]/65">
                      Cocok untuk game dengan nama folder/exe singkat (mis. P3R → Persona 3 Reload).
                    </p>
                  </div>
                  <div className="flex rounded-xl bg-[#0D2405] p-1 border border-white/10">
                    {[
                      { id: 'steam', label: 'Steam (Gratis)' },
                      { id: 'igdb', label: 'IGDB (Konsol & PC)' },
                      { id: 'wikipedia', label: 'Wikipedia (Konsol)' },
                      { id: 'rawg', label: 'RAWG' },
                    ].map((src) => (
                      <button
                        key={src.id}
                        type="button"
                        onClick={() => {
                          setMetaSource(src.id);
                          setMetaNotice({ message: '', missingKey: '' });
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition ${
                          metaSource === src.id ? 'bg-[#D8FF3D] text-[#071801] text-white' : 'text-[#DCEBD2]/65 hover:text-white'
                        }`}
                      >
                        {src.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <SearchIcon className="w-4 h-4 text-[#DCEBD2]/65 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={metaQuery}
                      onChange={(e) => setMetaQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSearchMetadata();
                        }
                      }}
                      placeholder="Ketik judul resmi game (mis. Persona 3 Reload)..."
                      className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-[#0D2405] border border-white/12 text-sm text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleSearchMetadata}
                    disabled={metaSearching}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] disabled:opacity-60 text-xs font-semibold text-white transition"
                  >
                    <SearchIcon className="w-3.5 h-3.5" />
                    {metaSearching ? 'Mencari...' : 'Cari Game'}
                  </button>
                </div>

                <div className="flex flex-wrap gap-4 pt-1 text-xs text-[#DCEBD2]/80">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={replaceArtwork}
                      onChange={(e) => setReplaceArtwork(e.target.checked)}
                      className="rounded border-white/20 bg-[#0D2405] accent-[#D8FF3D] text-[#D8FF3D]"
                    />
                    Terapkan Cover, Hero &amp; Logo sekaligus
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={replaceTitle}
                      onChange={(e) => setReplaceTitle(e.target.checked)}
                      className="rounded border-white/20 bg-[#0D2405] accent-[#D8FF3D] text-[#D8FF3D]"
                    />
                    Ganti nama game dengan judul resmi
                  </label>
                </div>
              </div>

              {/* Notice Banner */}
              {metaNotice.message && (
                <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200">
                  <span>{metaNotice.message}</span>
                  {metaNotice.missingKey && onOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      className="px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-semibold text-amber-100 shrink-0"
                    >
                      Buka Settings
                    </button>
                  )}
                </div>
              )}

              {/* Applied Summary Banner */}
              {appliedMetaSummary && (
                <div className="px-4 py-3 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-emerald-100">
                      Metadata diterapkan: {appliedMetaSummary.officialName}
                    </span>
                    <span className="text-emerald-200/80 ml-2">
                      ({[
                        appliedMetaSummary.hasCover && 'Cover 2:3',
                        appliedMetaSummary.hasHero && 'Hero 16:9',
                        appliedMetaSummary.hasLogo && 'Logo PNG',
                        appliedMetaSummary.hasTrailer && 'Trailer 1080p',
                        appliedMetaSummary.screenshotCount > 0 && `${appliedMetaSummary.screenshotCount} Screenshot`,
                      ]
                        .filter(Boolean)
                        .join(' • ') || 'Metadata teks'})
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-100">
                    Klik &quot;Simpan Perubahan&quot; di bawah untuk menyimpan
                  </span>
                </div>
              )}

              {/* Candidate Results */}
              {metaResults.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-64 overflow-y-auto pr-1">
                  {metaResults.map((cand) => {
                    const isApplying = applyingCandidateId === cand.id;
                    const showThumb = cand.thumb && !failedMetaThumbs.has(cand.thumb);
                    return (
                      <div
                        key={`${cand.source}-${cand.id}`}
                        className="flex gap-3 p-2.5 rounded-xl bg-[#041000] border border-white/10 hover:border-[#D8FF3D]/60 transition"
                      >
                        <div className="w-14 aspect-[2/3] rounded-lg overflow-hidden bg-[#181E2B] shrink-0 border border-white/8">
                          {showThumb ? (
                            <img
                              src={cand.thumb}
                              alt={cand.name}
                              loading="lazy"
                              onError={() =>
                                setFailedMetaThumbs((prev) => new Set(prev).add(cand.thumb))
                              }
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-[#DCEBD2]/65">
                              No Art
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0 flex flex-col justify-between">
                          <div>
                            <div className="text-xs font-semibold text-white line-clamp-2">{cand.name}</div>
                            <div className="text-[11px] text-[#DCEBD2]/65 mt-0.5 truncate">{cand.subtitle}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleApplyCandidate(cand)}
                            disabled={Boolean(applyingCandidateId)}
                            className="mt-2 w-full px-2.5 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801]/90 hover:bg-[#D8FF3D] text-[#071801] disabled:opacity-60 text-[11px] font-semibold text-white transition"
                          >
                            {isApplying ? 'Mengambil...' : 'Pilih & Terapkan'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Manual Metadata Editor */}
              <div className="p-4 rounded-xl bg-[#041000] border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-white">Editor Metadata Manual</h3>
                  <span className="text-[11px] text-[#DCEBD2]/65">
                    {(form.metadata?.screenshots || []).length} screenshot tersimpan
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-1">
                    <label className="block text-[11px] font-medium text-[#DCEBD2]/80 mb-1">Genre (pisahkan koma)</label>
                    <input
                      type="text"
                      value={genresText}
                      onChange={(e) => setGenresText(e.target.value)}
                      placeholder="RPG, Action, Adventure"
                      className="w-full px-3 py-2 rounded-lg bg-[#0D2405] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#DCEBD2]/80 mb-1">Tanggal Rilis</label>
                    <input
                      type="text"
                      value={form.metadata?.released || ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          metadata: { ...(p.metadata || {}), released: e.target.value },
                        }))
                      }
                      placeholder="2024-02-02"
                      className="w-full px-3 py-2 rounded-lg bg-[#0D2405] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#DCEBD2]/80 mb-1">Rating / Skor (0-100)</label>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={form.metadata?.rating ?? ''}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          metadata: { ...(p.metadata || {}), rating: e.target.value },
                        }))
                      }
                      placeholder="88"
                      className="w-full px-3 py-2 rounded-lg bg-[#0D2405] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D8FF3D]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#DCEBD2]/80 mb-1">URL Trailer (.m3u8 / .mp4 / YouTube)</label>
                  <input
                    type="text"
                    value={form.metadata?.trailerUrl || ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        metadata: { ...(p.metadata || {}), trailerUrl: e.target.value },
                      }))
                    }
                    placeholder="https://video.akamai.steamstatic.com/.../hls_264_master.m3u8"
                    className="w-full px-3 py-2 rounded-lg bg-[#0D2405] border border-white/12 text-xs font-mono text-white focus:outline-none focus:border-[#D8FF3D]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-[#DCEBD2]/80 mb-1">Deskripsi Game</label>
                  <textarea
                    rows={3}
                    value={form.metadata?.description || ''}
                    onChange={(e) =>
                      setForm((p) => ({
                        ...p,
                        metadata: { ...(p.metadata || {}), description: e.target.value },
                      }))
                    }
                    placeholder="Ringkasan singkat cerita atau gameplay game..."
                    className="w-full px-3 py-2 rounded-lg bg-[#0D2405] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D8FF3D] resize-y"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Preview Row */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 p-4 rounded-xl bg-[#041000] border border-white/10">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-[#DCEBD2]/80">Cover Poster (2:3)</span>
                    <button
                      type="button"
                      onClick={() => setArtTarget('cover')}
                      className={`text-[11px] px-2 py-0.5 rounded font-semibold ${
                        artTarget === 'cover' ? 'bg-[#D8FF3D] text-[#071801] text-white' : 'bg-[#12340A] text-[#DCEBD2]/80'
                      }`}
                    >
                      {artTarget === 'cover' ? 'Target Aktif' : 'Pilih'}
                    </button>
                  </div>
                  <div className={`w-28 aspect-[2/3] rounded-lg overflow-hidden border ${artTarget === 'cover' ? 'border-[#D8FF3D]' : 'border-white/12'}`}>
                    <GameCover game={form} variant="cover" />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-[#DCEBD2]/80">Hero Banner (16:9)</span>
                    <button
                      type="button"
                      onClick={() => setArtTarget('hero')}
                      className={`text-[11px] px-2 py-0.5 rounded font-semibold ${
                        artTarget === 'hero' ? 'bg-[#D8FF3D] text-[#071801] text-white' : 'bg-[#12340A] text-[#DCEBD2]/80'
                      }`}
                    >
                      {artTarget === 'hero' ? 'Target Aktif' : 'Pilih'}
                    </button>
                  </div>
                  <div className={`w-full max-w-sm aspect-video rounded-lg overflow-hidden border ${artTarget === 'hero' ? 'border-[#D8FF3D]' : 'border-white/12'}`}>
                    <GameCover game={form} variant="hero" />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-semibold text-[#DCEBD2]/80">Logo PNG</span>
                    <button
                      type="button"
                      onClick={() => setArtTarget('logo')}
                      className={`text-[11px] px-2 py-0.5 rounded font-semibold ${
                        artTarget === 'logo' ? 'bg-[#D8FF3D] text-[#071801] text-white' : 'bg-[#12340A] text-[#DCEBD2]/80'
                      }`}
                    >
                      {artTarget === 'logo' ? 'Target Aktif' : 'Pilih'}
                    </button>
                  </div>
                  <div
                    className={`w-full aspect-video rounded-lg overflow-hidden border bg-[#141925] flex items-center justify-center p-2 ${
                      artTarget === 'logo' ? 'border-[#D8FF3D]' : 'border-white/12'
                    }`}
                  >
                    {form.logo ? (
                      <img src={form.logo} alt="Logo preview" className="max-w-full max-h-full object-contain" />
                    ) : (
                      <span className="text-[11px] text-[#DCEBD2]/65 text-center">Belum ada Logo PNG</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Controls Row */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePickLocal}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white"
                >
                  <FolderIcon className="w-4 h-4" />
                  Pilih Gambar Lokal ({artTarget === 'cover' ? 'Cover' : artTarget === 'hero' ? 'Hero' : 'Logo'})
                </button>

                <div className="flex rounded-xl bg-[#041000] p-1 border border-white/10">
                  {[
                    { id: 'steam', label: 'Steam (Gratis)' },
                    { id: 'igdb', label: 'IGDB' },
                    { id: 'rawg', label: 'RAWG' },
                    { id: 'steamgriddb', label: 'SteamGridDB' },
                    { id: 'google', label: 'Google Images' },
                  ].map((src) => (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => setArtSource(src.id)}
                      className={`px-3 py-1 rounded-lg text-xs font-medium transition ${
                        artSource === src.id ? 'bg-[#D8FF3D] text-[#071801] text-white' : 'text-[#DCEBD2]/80 hover:text-white'
                      }`}
                    >
                      {src.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Search Bar */}
              <div className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearch(e);
                  }}
                  placeholder="Cari judul game..."
                  className="flex-1 px-3.5 py-2 rounded-xl bg-[#041000] border border-white/12 text-sm text-white focus:outline-none focus:border-[#D8FF3D]"
                />
                {artSource === 'google' && (
                  <select
                    value={orientation}
                    onChange={(e) => setOrientation(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs text-white"
                  >
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                    <option value="any">Semua</option>
                  </select>
                )}
                <button
                  type="button"
                  onClick={handleSearch}
                  disabled={searching}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] disabled:opacity-60"
                >
                  <SearchIcon className="w-3.5 h-3.5" />
                  {searching ? 'Mencari...' : 'Cari'}
                </button>
              </div>

              {artNotice.message && (
                <div className="flex items-center justify-between p-3 rounded-xl bg-[#12340A] border border-[#FBBF24]/30 text-xs text-[#FBBF24]">
                  <span>{artNotice.message}</span>
                  {artNotice.missingKey && (
                    <button
                      type="button"
                      onClick={onOpenSettings}
                      className="px-3 py-1 rounded-lg bg-[#D8FF3D] text-[#071801] font-semibold"
                    >
                      Buka Settings
                    </button>
                  )}
                </div>
              )}

              {/* Results Grid */}
              {results.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-h-64 overflow-y-auto pr-1">
                  {results
                    .filter((item) => !failedUrls.has(item.thumb || item.url))
                    .map((item, idx) => (
                      <button
                        key={`${item.url}-${idx}`}
                        type="button"
                        onClick={() => handleSelectOnlineImage(item.url)}
                        disabled={Boolean(cachingUrl)}
                        className="group relative rounded-xl overflow-hidden bg-[#041000] border border-white/10 hover:border-[#D8FF3D] text-left transition"
                      >
                        <img
                          src={item.thumb}
                          alt={item.label || ''}
                          onError={() =>
                            setFailedUrls((prev) => new Set([...prev, item.thumb || item.url]))
                          }
                          className={`w-full ${artTarget === 'cover' ? 'aspect-[2/3]' : 'aspect-video'} object-cover group-hover:scale-105 transition`}
                        />
                        {cachingUrl === item.url && (
                          <div className="absolute inset-0 bg-black/70 flex items-center justify-center text-xs font-semibold text-white">
                            Menyimpan...
                          </div>
                        )}
                        {item.width && item.height && (
                          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-[#DCEBD2]/80">
                            {item.width}×{item.height}
                          </span>
                        )}
                      </button>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex justify-end gap-2.5 mt-6 pt-4 border-t border-white/10">
            <button
              type="button"
              data-nav-item="true"
              onClick={onClose}
              className="gb-focus px-4 py-2 rounded-[10px] unr-modal-surface hover:border-white/25 text-xs font-semibold text-[#DCEBD2]/85 hover:text-white transition"
            >
              Batal
            </button>
            <button
              type="submit"
              data-nav-item="true"
              className="gb-focus px-5 py-2 rounded-[10px] bg-[var(--theme-accent)] hover:brightness-110 text-xs font-extrabold text-[var(--theme-on-accent)] transition"
            >
              Simpan Perubahan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
