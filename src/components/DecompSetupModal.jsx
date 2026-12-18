import { useEffect, useState } from 'react';
import {
  CloseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderIcon,
  PlayIcon,
  RefreshIcon,
  StarIcon,
} from './Icons.jsx';
import { GameCover } from './GameCover.jsx';

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b <= 0) return '0 B';
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatElapsed(ms) {
  const sec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function DecompSetupModal({
  modal,
  setModal,
  hidden = false,
  onMinimizeToBackground,
  activeDecompJob = null,
  settings,
  decompStableOnly,
  setDecompStableOnly,
  showReadmePreview,
  setShowReadmePreview,
  romMatch,
  onSelectRepo,
  onRefreshMetadata,
  onLibraryRefresh,
  onOpenGame,
  onToast,
}) {
  const [elapsedTick, setElapsedTick] = useState(0);

  const installMode = modal?.installMode || 'manual';
  const runManifestPrepare = modal?.runManifestPrepare !== false;
  const aiPhase = modal?.aiPhase || 'idle';
  const aiPlan = modal?.aiPlan || null;
  const aiActionChecks = modal?.aiActionChecks || {};
  const aiActionResults = modal?.aiActionResults || {};
  const aiDiagnosis = modal?.aiDiagnosis || null;
  const aiDiagnosing = Boolean(modal?.aiDiagnosing);
  const aiError = modal?.aiError || '';
  const isBusy = Boolean(modal?.installing || aiPhase === 'executing');

  useEffect(() => {
    if (!isBusy || hidden) return undefined;
    const id = setInterval(() => setElapsedTick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [isBusy, hidden]);

  if (!modal || hidden) return null;

  const updateModal = (patch) =>
    setModal((prev) => (prev ? { ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) } : null));

  const activeJobId =
    modal.activeJobId ||
    modal.aiJobId ||
    (activeDecompJob?.status === 'running' ? activeDecompJob.jobId : '');
  const liveProgress =
    activeDecompJob && activeJobId && activeDecompJob.jobId === activeJobId
      ? activeDecompJob
      : isBusy && activeDecompJob?.status === 'running'
        ? activeDecompJob
        : null;
  const elapsedLabel =
    liveProgress?.startedAt && elapsedTick >= 0
      ? formatElapsed(Date.now() - liveProgress.startedAt)
      : '';

  const gGroup = modal.gameGroup || {};
  const selRepo = modal.selectedRepo || gGroup.repos?.[0] || {};
  const gMeta = gGroup.metadata || {};
  const displayCover = gGroup.cover || gGroup.fallbackCoverUrl || '';
  const displayHero = gGroup.hero || displayCover;
  const shots = Array.isArray(gMeta.screenshots) ? gMeta.screenshots : [];

  const hasAiConfigured = Boolean(
    settings?.aiEnabled &&
      (settings?.aiApiKey || settings?.aiProtocol === 'ollama' || settings?.aiProtocol === 'acp')
  );
  const hasManifestPrepare = Boolean(modal.plan?.prepare);
  const matchedRomsList = Array.isArray(romMatch?.matchedRoms) ? romMatch.matchedRoms : [];

  const buildUserFilesPayload = () => {
    const list = (modal.plan?.requiredFiles || [])
      .map((req, idx) =>
        modal.userFiles[idx]
          ? {
              inputId: req.id || '',
              shared: req.shared || '',
              inputType: req.inputType || 'file',
              acceptedFormats: req.acceptedFormats || [],
              howProvided: req.howProvided || 'folder',
              destination: req.destination || '',
              filePath: modal.userFiles[idx],
              dropInto: req.dropInto || 'Game Files',
            }
          : null
      )
      .filter(Boolean);

    if (modal.aiExtraUpdatePath) {
      list.push({
        inputId: 'update',
        filePath: modal.aiExtraUpdatePath,
        inputType: 'file',
        acceptedFormats: ['.nsp', '.nsz', '.xci', '.zip', '.7z', '.rar'],
      });
    }
    const effectiveKeys = modal.aiExtraKeysPath || settings?.sharedKeys?.['switch.prod-keys'] || '';
    if (effectiveKeys && !list.some((x) => x.inputId === 'keys' || /\.keys$/i.test(x.filePath || ''))) {
      list.push({ inputId: 'keys', shared: 'switch.prod-keys', filePath: effectiveKeys, inputType: 'file', acceptedFormats: ['.keys'] });
    }
    return list;
  };

  const runInstall = async ({ skipPrepare = false } = {}) => {
    const jobId = `decomp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    updateModal({ installing: true, activeJobId: jobId, installError: '' });

    const selectedOptionIds = Object.entries(modal.selectedPrepareOptions || {})
      .filter(([, checked]) => Boolean(checked))
      .map(([id]) => id);

    const res = await window.api.installDecompPort?.({
      jobId,
      gameKey: gGroup.gameKey || '',
      plan: {
        ...modal.plan,
        title: gGroup.title || modal.plan?.title,
      },
      targetBaseDir: modal.targetBaseDir,
      userFiles: buildUserFilesPayload(),
      localPackagePath: modal.localPackagePath || '',
      saveAsDefaultDir: Boolean(modal.saveAsDefaultDir),
      selectedPrepareOptions: modal.plan?.prepare?.options?.length > 0 ? selectedOptionIds : null,
      selectedSettings: modal.selectedSettings || {},
      skipPrepare,
      cover: displayCover,
      hero: displayHero,
      logo: gGroup.logo || '',
      metadata: gMeta,
    });

    if (!res?.ok) {
      updateModal({
        installing: false,
        activeJobId: '',
        installError: res?.error || 'Instalasi gagal.',
      });
      return res;
    }

    if (res.games) onLibraryRefresh?.(res.games);
    updateModal({
      installing: false,
      activeJobId: '',
      installedGame: res.installedGame || null,
      installedDir: res.installDir || res.installedGame?.installDir || '',
      missingRuntimes: Array.isArray(res.missingRuntimes) ? res.missingRuntimes : [],
      installedStrategy: res.installStrategy || modal.plan?.installStrategy || '',
    });
    return res;
  };

  const handleStartAiSetup = async () => {
    if (!hasAiConfigured) {
      onToast('Aktifkan & atur AI provider di Pengaturan → AI Companion terlebih dahulu.', 'info');
      return;
    }
    updateModal({
      aiError: '',
      aiDiagnosis: null,
      aiActionResults: {},
      aiPhase: 'extracting',
    });

    // Step 1: Extract deterministically first so AI inspects real extracted files
    let installDir = modal.installedDir || modal.installedGame?.installDir || '';
    if (!installDir) {
      const res = await runInstall({ skipPrepare: true });
      if (!res?.ok) {
        updateModal({
          aiPhase: 'error',
          aiError: res?.error || 'Ekstraksi paket gagal.',
        });
        return;
      }
      installDir = res.installDir || res.installedGame?.installDir || '';
    }

    // Step 2: AI inspects real folder + README + ROM index + hardware profile + toolbelt
    updateModal({ aiPhase: 'planning' });
    const planRes = await window.api.aiPlanDecompSetup?.({
      installDir,
      plan: modal.plan,
      userFiles: buildUserFilesPayload(),
    });
    if (!planRes?.ok) {
      updateModal({
        aiPhase: 'error',
        aiError: planRes?.error || 'AI gagal menyusun rencana setup.',
      });
      return;
    }

    const checks = {};
    for (const act of planRes.actions || []) {
      checks[act.id] = true;
    }
    updateModal({
      aiPlan: { ...planRes, installDir },
      aiActionChecks: checks,
      aiPhase: 'ready',
    });
  };

  const executeAiBatchInternal = async (actionsToRun, { fromDiagnosis = false } = {}) => {
    const jobId = `decomp-ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const ufPayload = buildUserFilesPayload();
    const checks = {};
    for (const a of actionsToRun) checks[a.id] = true;
    const installDirTarget = aiPlan?.installDir || modal.installedDir || modal.installedGame?.installDir || '';

    updateModal((prev) => ({
      installMode: 'ai',
      installError: '',
      aiError: '',
      aiDiagnosis: fromDiagnosis ? prev.aiDiagnosis : null,
      aiActionResults: {},
      aiPhase: 'executing',
      aiJobId: jobId,
      aiPlan:
        fromDiagnosis || !prev.aiPlan
          ? {
              ok: true,
              installDir: installDirTarget,
              summary: prev.aiDiagnosis?.diagnosis || 'Menjalankan aksi perbaikan AI...',
              guidanceSteps: prev.aiDiagnosis?.steps || [],
              optimizationNotes: [],
              actions: actionsToRun,
            }
          : prev.aiPlan,
      aiActionChecks: fromDiagnosis ? checks : prev.aiActionChecks,
    }));

    const batchRes = await window.api.aiExecuteDecompBatch?.({
      jobId,
      installDir: installDirTarget,
      title: gGroup.title || modal.plan?.title || 'Port PC',
      gameKey: gGroup.gameKey || '',
      repoUrl: selRepo?.repoUrl || '',
      installedGameId: modal.installedGame?.id || '',
      actions: actionsToRun,
      userFiles: ufPayload,
    });

    if (!batchRes?.ok) {
      const errMsg = batchRes?.error || 'Aksi AI gagal dijalankan.';
      const canceled = /dibatalkan/i.test(errMsg);
      updateModal((prev) => ({
        aiPhase: canceled ? 'ready' : 'error',
        aiJobId: '',
        aiError: errMsg,
        aiActionResults: batchRes?.actionResults || prev.aiActionResults || {},
      }));
      return;
    }

    onToast(`${gGroup.title} selesai di-setup & dioptimasi oleh AI!`, 'success');
    updateModal((prev) => ({
      aiPhase: 'done',
      aiJobId: '',
      aiActionResults: batchRes?.results || prev.aiActionResults || {},
    }));
  };

  const handleExecuteAiActions = async () => {
    if (!aiPlan?.installDir) return;
    const chosen = (aiPlan.actions || []).filter((a) => aiActionChecks[a.id]);
    if (chosen.length === 0) {
      onToast('Tidak ada aksi AI yang dipilih. Anda bisa langsung menjalankan port.', 'info');
      updateModal({ aiPhase: 'done' });
      return;
    }
    await executeAiBatchInternal(chosen);
  };

  const handleDiagnoseAiError = async () => {
    const dir = aiPlan?.installDir || modal.installedDir || modal.installedGame?.installDir || '';
    if (!dir || aiDiagnosing) return;
    updateModal({ aiDiagnosing: true, aiDiagnosis: null });
    try {
      const diag = await window.api.aiDiagnoseDecompError?.({
        installDir: dir,
        errorMessage: aiError || modal.installError || 'Setup gagal',
        plan: modal.plan,
        userFiles: buildUserFilesPayload(),
      });
      if (diag?.ok) {
        updateModal({ aiDiagnosing: false, aiDiagnosis: diag });
      } else {
        updateModal({ aiDiagnosing: false });
        onToast(diag?.error || 'AI tidak bisa mendiagnosa error ini.', 'error');
      }
    } catch {
      updateModal({ aiDiagnosing: false });
      onToast('Gagal menghubungi AI untuk diagnosa error.', 'error');
    }
  };

  const pickRomInput = async (req, idx, mode, { flexible = false } = {}) => {
    const picked = await window.api.pickRomFile?.({
      title: `Pilih ${req.label}`,
      inputType: mode,
      acceptedFormats: flexible ? [] : req.acceptedFormats,
      requirement: req,
    });
    if (picked && !picked.canceled && picked.filePath) {
      setModal((prev) =>
        prev
          ? {
              ...prev,
              userFiles: { ...prev.userFiles, [idx]: picked.filePath },
              verifications: { ...prev.verifications, [idx]: picked.verification },
            }
          : null
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div
        data-modal-root="decomp-setup"
        role="dialog"
        aria-modal="true"
        className="unr-modal-panel w-full max-w-4xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* Hero Banner Header */}
        <div className="relative shrink-0 border-b border-white/10 overflow-hidden bg-[rgba(var(--theme-surface-rgb),0.75)]">
          {displayHero && (
            <img
              src={displayHero}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-25 blur-[2px] scale-105"
            />
          )}
          <div className="relative px-6 py-4 bg-gradient-to-r from-[rgba(var(--theme-bg-rgb),0.96)] via-[rgba(var(--theme-bg-rgb),0.86)] to-[rgba(var(--theme-bg-rgb),0.72)] flex items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-20 aspect-[2/3] rounded-xl overflow-hidden bg-[#12340A] border border-white/15 shrink-0 shadow-lg">
                <GameCover
                  game={{ name: gGroup.title, cover: displayCover, hero: displayHero }}
                  variant="cover"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#D8FF3D]/15 border border-[#D8FF3D]/45 text-[10px] font-extrabold text-[#D8FF3D] uppercase">
                    {gGroup.console || 'PC Port'}
                  </span>
                  {gMeta.released && <span className="text-[11px] font-mono text-[#DCEBD2]/75">{gMeta.released}</span>}
                  {gMeta.rating != null && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#FFB020]">
                      <StarIcon filled className="w-3 h-3" />
                      {gMeta.rating}
                    </span>
                  )}
                  {modal.metaLoading && (
                    <span className="text-[10.5px] text-[#D8FF3D]/80 animate-pulse">Memuat metadata...</span>
                  )}
                </div>
                <h2 className="text-lg font-extrabold text-white leading-tight">{gGroup.title}</h2>
                {gMeta.genres?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {gMeta.genres.slice(0, 5).map((gr) => (
                      <span
                        key={gr}
                        className="px-2 py-0.5 rounded bg-white/8 border border-white/10 text-[10px] text-[#DCEBD2]/85"
                      >
                        {gr}
                      </span>
                    ))}
                  </div>
                )}
                {gMeta.description && (
                  <p className="text-xs text-[#DCEBD2]/80 line-clamp-3 leading-relaxed">{gMeta.description}</p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={modal.metaLoading || isBusy}
                onClick={() => onRefreshMetadata(gGroup)}
                title="Refresh Metadata"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0D2405]/90 hover:bg-[#173B0D] border border-white/15 text-[11px] font-semibold text-[#DCEBD2] hover:text-white disabled:opacity-40"
              >
                <RefreshIcon className={`w-3.5 h-3.5 ${modal.metaLoading ? 'animate-spin' : ''}`} />
                Refresh Metadata
              </button>
              <button
                type="button"
                data-nav-item="true"
                onClick={() => (isBusy && onMinimizeToBackground ? onMinimizeToBackground() : setModal(null))}
                title={isBusy ? 'Sembunyikan ke Latar Belakang' : 'Tutup'}
                className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-white hover:bg-white/10 shrink-0 transition"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {/* Official Screenshots & Trailer */}
          {(shots.length > 0 || gMeta.trailerUrl) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#DCEBD2]/70">
                  Media &amp; Galeri Resmi
                </span>
                {gMeta.trailerUrl && (
                  <button
                    type="button"
                    onClick={() => window.api.openExternalUrl?.(gMeta.trailerUrl)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D8FF3D] hover:underline"
                  >
                    <PlayIcon className="w-3 h-3" />
                    Tonton Trailer Resmi
                  </button>
                )}
              </div>
              {shots.length > 0 && (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {shots.slice(0, 4).map((shot, i) => (
                    <img
                      key={`${shot}-${i}`}
                      src={shot}
                      alt=""
                      loading="lazy"
                      className="aspect-video w-full rounded-lg object-cover border border-white/10 bg-[#0D2405]"
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Step 1: Choose Repository */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#D8FF3D]">
              1. Pilih Repositori Port ({(gGroup.repos || []).length} tersedia)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-52 overflow-y-auto pr-1">
              {(gGroup.repos || []).map((repo) => {
                const active = selRepo?.repoUrl === repo.repoUrl;
                const isRecommended = Boolean(gGroup.recommendedRepoId && repo.id === gGroup.recommendedRepoId);
                return (
                  <div
                    key={repo.id || repo.repoUrl}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (!isBusy && !active) {
                        updateModal({ aiPlan: null, aiPhase: 'idle', aiError: '', aiActionResults: {} });
                        onSelectRepo(repo);
                      }
                    }}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !isBusy && !active) {
                        e.preventDefault();
                        updateModal({ aiPlan: null, aiPhase: 'idle', aiError: '', aiActionResults: {} });
                        onSelectRepo(repo);
                      }
                    }}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer space-y-1.5 ${
                      active
                        ? 'bg-[#12340A] border-[#D8FF3D] shadow-[0_0_0_1px_rgba(216,255,61,0.3)]'
                        : 'bg-[#0D2405] border-white/10 hover:border-white/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-xs font-bold text-white truncate">{repo.project || repo.repo}</span>
                        {isRecommended && (
                          <span className="px-1.5 py-0.5 rounded bg-[#D8FF3D] text-[#051000] text-[9px] font-extrabold uppercase shrink-0">
                            ★ Rekomendasi
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {repo.stars > 0 && <span className="text-[10px] font-mono text-[#FFB020]">★ {repo.stars}</span>}
                        {repo.latestTag && (
                          <span className="px-1.5 py-0.5 rounded bg-black/40 font-mono text-[10px] text-[#D8FF3D]">
                            {repo.latestTag}
                          </span>
                        )}
                      </div>
                    </div>
                    {isRecommended && gGroup.pickSummary && (
                      <div className="text-[10px] font-medium text-[#D8FF3D]/85 truncate">{gGroup.pickSummary}</div>
                    )}
                    <div className="text-[10.5px] font-mono text-[#DCEBD2]/65 truncate">
                      {repo.owner ? `${repo.owner}/${repo.repo}` : repo.repoUrl}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                      <div className="flex flex-wrap gap-1">
                        {repo.portType && (
                          <span className="px-1.5 py-0.5 rounded bg-white/8 text-[9.5px] text-[#DCEBD2]">
                            {repo.portType}
                          </span>
                        )}
                        {repo.toolchain && (
                          <span className="px-1.5 py-0.5 rounded bg-white/8 text-[9.5px] text-[#D8FF3D]/85">
                            {repo.toolchain}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          window.api.openExternalUrl?.(repo.repoUrl);
                        }}
                        className="inline-flex items-center gap-1 text-[10px] text-[#DCEBD2]/75 hover:text-[#D8FF3D]"
                      >
                        <ExternalLinkIcon className="w-3 h-3" />
                        Repo
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Step 2: Asset Picker + 2-Mode Installer */}
          <div className="space-y-3 pt-3 border-t border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#D8FF3D]">
                2. Pilih Mode &amp; Pasang Port
              </h3>
              <div className="flex items-center gap-2">
                {selRepo?.playUrl && (
                  <button
                    type="button"
                    onClick={() => window.api.openExternalUrl?.(selRepo.playUrl)}
                    className="px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-400/40 text-[11px] font-semibold text-sky-200"
                  >
                    Main di Browser
                  </button>
                )}
                {modal.snapshot?.readme && (
                  <button
                    type="button"
                    onClick={() => setShowReadmePreview((v) => !v)}
                    className="px-2.5 py-1 rounded-lg bg-[#12340A] border border-white/12 text-[11px] font-semibold text-white"
                  >
                    {showReadmePreview ? 'Tutup README' : 'Baca README'}
                  </button>
                )}
              </div>
            </div>

            {modal.repoLoading ? (
              <div className="py-6 text-center text-xs text-[#DCEBD2]/75 bg-[#0D2405] rounded-xl border border-white/10">
                Memeriksa rilis Windows dari {selRepo?.project || selRepo?.repo}...
              </div>
            ) : modal.repoError ? (
              <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
                {modal.repoError}
              </div>
            ) : (
              <>
                {/* 2-Mode Switch */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => updateModal({ installMode: 'manual' })}
                    className={`p-3 rounded-xl border text-left transition ${
                      installMode === 'manual'
                        ? 'bg-[#12340A] border-[#D8FF3D] text-white'
                        : 'bg-[#0D2405] border-white/10 text-[#DCEBD2]/75 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold">Mode 1: Manual / Standar</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                        0 AI Key
                      </span>
                    </div>
                    <p className="text-[10.5px] text-[#DCEBD2]/70 mt-1">
                      Unduh, ekstrak rapi ke Library, cek runtime, lalu Anda selesaikan setup di launcher bawaan port (atau jalankan manifest resmi jika ada).
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => updateModal({ installMode: 'ai' })}
                    className={`p-3 rounded-xl border text-left transition ${
                      installMode === 'ai'
                        ? 'bg-[#12340A] border-[#D8FF3D] text-white'
                        : 'bg-[#0D2405] border-white/10 text-[#DCEBD2]/75 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold">Mode 2: AI Guided Setup &amp; Optimize</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#D8FF3D]/20 text-[#D8FF3D] font-bold">
                        Interaktif
                      </span>
                    </div>
                    <p className="text-[10.5px] text-[#DCEBD2]/70 mt-1">
                      Ekstrak dulu → AI periksa isi folder nyata → bantu setup ROM/config, diagnosa error, &amp; optimasi GPU/CPU sampai siap main.
                    </p>
                  </button>
                </div>

                {/* Release Asset & Local Package Box */}
                <div className="p-3 rounded-xl bg-[#0D2405] border border-white/10 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#DCEBD2]/85">
                    <span>
                      Asset Windows:{' '}
                      <span className="font-mono text-white">
                        {modal.plan?.releaseAsset || 'Belum ada rilis binary Windows'}
                      </span>
                      {modal.plan?.downloadSize > 0 && (
                        <span className="ml-2 text-[#DCEBD2]/60">({formatBytes(modal.plan.downloadSize)})</span>
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      {modal.snapshot?.releases?.length > 0 && (
                        <div className="inline-flex rounded-lg bg-[#041000] border border-white/12 p-0.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() => {
                              setDecompStableOnly(false);
                              const firstAsset = (modal.snapshot?.releases || [])
                                .flatMap((r) => (r.assets || []).map((a) => ({ rel: r, asset: a })))
                                .find((x) => /\.(zip|7z|rar|exe|msi)$/i.test(x.asset.name));
                              if (firstAsset) {
                                setModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        plan: {
                                          ...prev.plan,
                                          releaseTag: firstAsset.rel.tag,
                                          releaseAsset: firstAsset.asset.name,
                                          downloadUrl: firstAsset.asset.url,
                                          downloadDigest: firstAsset.asset.digest || '',
                                          downloadSize: Number(firstAsset.asset.size) || 0,
                                        },
                                      }
                                    : null
                                );
                              }
                            }}
                            className={`px-2 py-0.5 rounded font-semibold transition ${
                              !decompStableOnly ? 'bg-[#D8FF3D] text-[#051000]' : 'text-[#DCEBD2]/70 hover:text-white'
                            }`}
                          >
                            Semua Versi
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDecompStableOnly(true);
                              const firstStable = (modal.snapshot?.releases || [])
                                .filter((r) => !r.isPrerelease && !r.prerelease)
                                .flatMap((r) => (r.assets || []).map((a) => ({ rel: r, asset: a })))
                                .find((x) => /\.(zip|7z|rar|exe|msi)$/i.test(x.asset.name));
                              if (firstStable) {
                                setModal((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        plan: {
                                          ...prev.plan,
                                          releaseTag: firstStable.rel.tag,
                                          releaseAsset: firstStable.asset.name,
                                          downloadUrl: firstStable.asset.url,
                                          downloadDigest: firstStable.asset.digest || '',
                                          downloadSize: Number(firstStable.asset.size) || 0,
                                        },
                                      }
                                    : null
                                );
                              }
                            }}
                            className={`px-2 py-0.5 rounded font-semibold transition ${
                              decompStableOnly ? 'bg-[#D8FF3D] text-[#051000]' : 'text-[#DCEBD2]/70 hover:text-white'
                            }`}
                          >
                            Stable Only
                          </button>
                        </div>
                      )}
                      <span className="text-[10.5px] text-[#DCEBD2]/65">
                        {modal.plan?.source === 'manifest'
                          ? 'Manifest Resmi'
                          : modal.plan?.recipeLabel || 'Standar'}
                      </span>
                    </div>
                  </div>

                  {modal.snapshot?.releases?.length > 0 && (() => {
                    const filteredRels = decompStableOnly
                      ? modal.snapshot.releases.filter((r) => !r.isPrerelease && !r.prerelease)
                      : modal.snapshot.releases;
                    if (decompStableOnly && filteredRels.length === 0) {
                      return (
                        <div className="px-2.5 py-1.5 rounded-lg bg-[#041000] border border-white/12 text-[11px] text-amber-200/85">
                          Repositori ini belum memiliki rilis Stable (hanya Nightly / Prerelease).
                        </div>
                      );
                    }
                    return (
                      <select
                        value={modal.plan?.downloadUrl || ''}
                        onChange={(e) => {
                          const url = e.target.value;
                          for (const rel of modal.snapshot.releases) {
                            const found = (rel.assets || []).find((a) => a.url === url);
                            if (found) {
                              setModal((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      plan: {
                                        ...prev.plan,
                                        releaseTag: rel.tag,
                                        releaseAsset: found.name,
                                        downloadUrl: found.url,
                                        downloadDigest: found.digest || '',
                                        downloadSize: Number(found.size) || 0,
                                      },
                                    }
                                  : null
                              );
                              break;
                            }
                          }
                        }}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#041000] border border-white/12 text-[11px] font-mono text-white"
                      >
                        {filteredRels.flatMap((rel) =>
                          (rel.assets || []).map((a) => (
                            <option key={`${rel.tag}-${a.url}`} value={a.url}>
                              [{rel.tag}]{rel.isPrerelease || rel.prerelease ? ' [Nightly/Pre]' : ''} {a.name} (
                              {formatBytes(a.size)})
                            </option>
                          ))
                        )}
                      </select>
                    );
                  })()}

                  {!modal.plan?.downloadUrl && !modal.localPackagePath && (
                    <div className="px-2.5 py-2 rounded-lg bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-200 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Belum ada aset Windows otomatis. Anda bisa mengunduh dari halaman rilis lalu memilih paket lokal.
                      </span>
                      {selRepo?.repoUrl && (
                        <button
                          type="button"
                          onClick={() => window.api.openExternalUrl?.(`${selRepo.repoUrl}/releases`)}
                          className="px-2.5 py-1 rounded bg-amber-400/20 border border-amber-300/40 font-semibold text-amber-100 shrink-0"
                        >
                          Buka Halaman Rilis
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/8">
                    <div className="text-[11px] text-[#DCEBD2]/75 min-w-0 truncate">
                      {modal.localPackagePath ? (
                        <span className="text-[#D8FF3D] font-mono">Paket Lokal: {modal.localPackagePath}</span>
                      ) : (
                        <span>Sudah punya file rilis (.zip / .7z / .exe / .msi) di PC?</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {modal.localPackagePath && (
                        <button
                          type="button"
                          disabled={modal.installing}
                          onClick={() => setModal((prev) => (prev ? { ...prev, localPackagePath: '' } : null))}
                          className="px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-400/30 text-[10.5px] font-semibold text-rose-200"
                        >
                          Hapus
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={modal.installing}
                        onClick={async () => {
                          const picked = await window.api.pickLocalDecompPackage?.();
                          if (picked && !picked.canceled && picked.filePath) {
                            setModal((prev) => (prev ? { ...prev, localPackagePath: picked.filePath } : null));
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/15 text-[11px] font-semibold text-white"
                      >
                        Pilih Paket Lokal...
                      </button>
                    </div>
                  </div>

                  {showReadmePreview && modal.snapshot?.readme && (
                    <pre className="p-2.5 rounded-lg bg-[#041000] border border-white/10 text-[10.5px] font-mono text-[#DCEBD2]/80 max-h-40 overflow-y-auto whitespace-pre-wrap break-words">
                      {modal.snapshot.readme.slice(0, 4000)}
                    </pre>
                  )}
                </div>

                {/* Port Requirements & Matched Local ROM Hints */}
                {(selRepo?.requires || matchedRomsList.length > 0) && (
                  <div className="p-3 rounded-xl bg-[#0D2405] border border-white/10 space-y-2 text-[11px]">
                    {selRepo?.requires && (
                      <div className="text-amber-200/90">
                        <span className="font-bold">Kebutuhan Port:</span> {selRepo.requires}
                      </div>
                    )}
                    {matchedRomsList.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/8">
                        <span className="font-mono text-[#D8FF3D] truncate">
                          ROM Cocok di Koleksi: {matchedRomsList[0].path}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(matchedRomsList[0].path);
                            onToast('Path ROM disalin ke clipboard.', 'success');
                          }}
                          className="px-2 py-0.5 rounded bg-[#12340A] border border-white/15 text-[10.5px] font-semibold text-white shrink-0"
                        >
                          Salin Path ROM
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Install Folder */}
                <div>
                  <label className="block text-xs font-semibold text-[#DCEBD2]/80 mb-1">Folder Instalasi Port</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={modal.targetBaseDir}
                      onChange={(e) =>
                        setModal((prev) => (prev ? { ...prev, targetBaseDir: e.target.value } : null))
                      }
                      placeholder="Default: Documents\UNRENDERED Ports"
                      className="flex-1 px-3 py-2 rounded-xl bg-[#041000] border border-white/12 text-xs font-mono text-white"
                    />
                    <button
                      type="button"
                      disabled={modal.installing}
                      onClick={async () => {
                        const p = await window.api.pickFolder();
                        if (p) setModal((prev) => (prev ? { ...prev, targetBaseDir: p } : null));
                      }}
                      className="px-3 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-medium text-white"
                    >
                      Pilih Folder
                    </button>
                  </div>
                  <label className="inline-flex items-center gap-2 mt-1.5 text-[11px] text-[#DCEBD2]/75 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={modal.installing}
                      checked={Boolean(modal.saveAsDefaultDir)}
                      onChange={(e) =>
                        setModal((prev) => (prev ? { ...prev, saveAsDefaultDir: e.target.checked } : null))
                      }
                      className="accent-[#D8FF3D]"
                    />
                    <span>Simpan sebagai folder instalasi global default</span>
                  </label>
                </div>

                {/* MODE 1: MANUAL / STANDARD */}
                {installMode === 'manual' && (
                  <div className="space-y-3">
                    {hasManifestPrepare && (
                      <div className="p-3 rounded-xl bg-[#D8FF3D]/10 border border-[#D8FF3D]/30 space-y-2">
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-[#E9FFB0] cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={modal.installing}
                            checked={runManifestPrepare}
                            onChange={(e) => updateModal({ runManifestPrepare: e.target.checked })}
                            className="accent-[#D8FF3D]"
                          />
                          <span>Jalankan Setup Otomatis Manifest Resmi (recomplauncher.json)</span>
                        </label>
                        <p className="text-[11px] text-[#DCEBD2]/80">
                          Matikan centang ini jika ingin melewatkan build otomatis dan menjalankan setup manual di launcher bawaan port.
                        </p>
                      </div>
                    )}

                    {/* Show manifest options & settings when prepare enabled, OR explicit place_files inputs */}
                    {((hasManifestPrepare && runManifestPrepare) ||
                      (modal.plan?.installStrategy === 'place_files' && (modal.plan?.requiredFiles || []).length > 0)) && (
                      <>
                        {hasManifestPrepare && modal.plan?.prepare?.options?.length > 0 && (
                          <div className="p-3 rounded-xl bg-[#0D2405] border border-white/10 space-y-1.5">
                            <div className="text-xs font-semibold text-white">Opsi Build Port</div>
                            <div className="flex flex-wrap gap-3">
                              {modal.plan.prepare.options.map((opt) => (
                                <label
                                  key={opt.id || opt.label}
                                  className="inline-flex items-center gap-2 text-xs text-[#DCEBD2] cursor-pointer"
                                >
                                  <input
                                    type="checkbox"
                                    disabled={modal.installing}
                                    checked={Boolean(modal.selectedPrepareOptions?.[opt.id])}
                                    onChange={(e) =>
                                      setModal((prev) =>
                                        prev
                                          ? {
                                              ...prev,
                                              selectedPrepareOptions: {
                                                ...(prev.selectedPrepareOptions || {}),
                                                [opt.id]: e.target.checked,
                                              },
                                            }
                                          : null
                                      )
                                    }
                                    className="accent-[#D8FF3D]"
                                  />
                                  <span>{opt.label || opt.id}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        )}

                        {hasManifestPrepare &&
                          (modal.plan?.manifestSettings || []).some((s) => (s.choices || []).length > 0) && (
                            <div className="p-3 rounded-xl bg-[#0D2405] border border-white/10 space-y-2">
                              <div className="text-xs font-semibold text-white">Pengaturan Awal Port</div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                {modal.plan.manifestSettings
                                  .filter((s) => Array.isArray(s.choices) && s.choices.length > 0)
                                  .slice(0, 6)
                                  .map((s) => (
                                    <label key={s.id} className="block space-y-1">
                                      <span className="block text-[11px] font-medium text-[#DCEBD2]/85">
                                        {s.label || s.id}
                                      </span>
                                      <select
                                        disabled={modal.installing}
                                        value={modal.selectedSettings?.[s.id] || s.choices[0]?.label || ''}
                                        onChange={(e) =>
                                          setModal((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  selectedSettings: {
                                                    ...(prev.selectedSettings || {}),
                                                    [s.id]: e.target.value,
                                                  },
                                                }
                                              : null
                                          )
                                        }
                                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#041000] border border-white/12 text-[11px] text-white"
                                      >
                                        {s.choices.map((c) => (
                                          <option key={c.label} value={c.label}>
                                            {c.label}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  ))}
                              </div>
                            </div>
                          )}

                        {(modal.plan?.requiredFiles || []).length > 0 && (
                          <div className="space-y-2">
                            <div className="text-xs font-semibold text-white">File / Folder Game Legal</div>
                            {modal.plan.requiredFiles.map((req, idx) => {
                              const chosenPath = modal.userFiles[idx] || '';
                              const ver = modal.verifications[idx];
                              return (
                                <div key={idx} className="p-3 rounded-xl bg-[#0D2405] border border-white/10 space-y-1.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                      <div className="text-xs font-semibold text-white">
                                        {req.label}
                                        {req.optional && (
                                          <span className="ml-1.5 text-[10px] font-normal text-[#DCEBD2]/55">
                                            (Opsional)
                                          </span>
                                        )}
                                      </div>
                                      <div className="text-[11px] text-[#DCEBD2]/65">
                                        {req.inputType === 'folder'
                                          ? 'Tipe: Folder'
                                          : `Format: ${(req.acceptedFormats || []).join(', ') || 'bebas'}`}
                                      </div>
                                      {req.help && (
                                        <div className="text-[10.5px] text-[#DCEBD2]/60 mt-0.5">{req.help}</div>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {req.inputType !== 'folder' && (
                                        <button
                                          type="button"
                                          disabled={modal.installing}
                                          onClick={() => pickRomInput(req, idx, 'file')}
                                          className="px-3 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white"
                                        >
                                          Pilih File...
                                        </button>
                                      )}
                                      {(req.inputType === 'folder' || req.inputType === 'file_or_folder') && (
                                        <button
                                          type="button"
                                          disabled={modal.installing}
                                          onClick={() => pickRomInput(req, idx, 'folder')}
                                          className="px-3 py-1.5 rounded-lg bg-[#12340A] hover:bg-[#173B0D] border border-white/12 text-xs font-semibold text-white"
                                        >
                                          Pilih Folder...
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {chosenPath && (
                                    <div className="text-[11px] font-mono text-[#D8FF3D] break-all">
                                      {chosenPath}
                                      {ver?.autoMatchedKey && ' (Kunci Tersimpan)'}
                                      {ver?.autoMatched && ' (Koleksi ROM)'}
                                    </div>
                                  )}
                                  {ver?.warnings?.length > 0 && (
                                    <div className="text-[11px] text-amber-300">{ver.warnings.join(' • ')}</div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* MODE 2: AI GUIDED SETUP & OPTIMIZE */}
                {installMode === 'ai' && (
                  <div className="p-3.5 rounded-xl bg-[#0D2405] border border-[#D8FF3D]/35 space-y-3">
                    {!hasAiConfigured ? (
                      <div className="text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                        <span>AI belum dikonfigurasi. Atur Gemini/OpenAI/Ollama/ACP di Pengaturan atau gunakan Mode Manual.</span>
                        <button
                          type="button"
                          onClick={() => updateModal({ installMode: 'manual' })}
                          className="px-3 py-1 rounded-lg bg-amber-400 text-[#071801] font-bold text-[11px]"
                        >
                          Pindah ke Mode Manual
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#DCEBD2]/80 pb-2 border-b border-white/10">
                          <span>
                            <b className="text-[#D8FF3D]">Bekal Tools AI:</b> Switch XCI/NSP/NSZ ↔ Folder/NUP • N64 Swap • 7z/ISO • CHD • Config
                          </span>
                          {(aiPhase === 'ready' || aiPhase === 'error') && !isBusy && (
                            <button
                              type="button"
                              onClick={handleStartAiSetup}
                              className="px-2.5 py-0.5 rounded bg-[#12340A] hover:bg-[#173B0D] border border-[#D8FF3D]/40 text-[#D8FF3D] font-bold"
                            >
                              Analisis Ulang AI
                            </button>
                          )}
                        </div>

                        {/* Flexible ROM / dump pickers for Mode AI */}
                        {!isBusy && aiPhase !== 'done' && (
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold text-[#DCEBD2]/85">
                              File / Folder Game Sumber (bebas format — AI akan konversi/ekstrak otomatis bila perlu):
                            </div>
                            {(modal.plan?.requiredFiles || []).map((req, idx) => (
                              <div key={idx} className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-[#041000] px-2.5 py-1.5 rounded-lg border border-white/10">
                                <span className="truncate flex-1 min-w-[200px] text-[#DCEBD2]">
                                  {req.label}: <code className="text-[#D8FF3D]">{modal.userFiles[idx] || '(belum dipilih)'}</code>
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => pickRomInput(req, idx, 'file', { flexible: true })}
                                    className="px-2 py-0.5 rounded bg-[#12340A] border border-white/15 text-white"
                                  >
                                    Pilih File...
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => pickRomInput(req, idx, 'folder', { flexible: true })}
                                    className="px-2 py-0.5 rounded bg-[#12340A] border border-white/15 text-white"
                                  >
                                    Pilih Folder...
                                  </button>
                                </div>
                              </div>
                            ))}

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              <div className="flex items-center justify-between gap-2 text-[11px] bg-[#041000] px-2.5 py-1.5 rounded-lg border border-white/10">
                                <span className="truncate text-[#DCEBD2]">
                                  Update ROM (opsional):{' '}
                                  <code className="text-[#D8FF3D]">
                                    {modal.aiExtraUpdatePath ? modal.aiExtraUpdatePath.split(/[\\/]/).pop() : '(tidak ada)'}
                                  </code>
                                </span>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    const picked = await window.api.pickRomFile?.({
                                      title: 'Pilih Update ROM (opsional)',
                                      inputType: 'file',
                                      acceptedFormats: ['.nsp', '.nsz', '.xci', '.zip', '.7z', '.rar'],
                                    });
                                    if (picked && !picked.canceled && picked.filePath) {
                                      updateModal({ aiExtraUpdatePath: picked.filePath });
                                    }
                                  }}
                                  className="px-2 py-0.5 rounded bg-[#12340A] border border-white/15 text-white shrink-0"
                                >
                                  Pilih...
                                </button>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] bg-[#041000] px-2.5 py-1.5 rounded-lg border border-white/10">
                                <span className="truncate text-[#DCEBD2]">
                                  prod.keys:{' '}
                                  <code className="text-[#D8FF3D]">
                                    {(modal.aiExtraKeysPath || settings?.sharedKeys?.['switch.prod-keys'])
                                      ? 'Tersedia'
                                      : '(belum dipilih)'}
                                  </code>
                                </span>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={async () => {
                                    const picked = await window.api.pickRomFile?.({
                                      title: 'Pilih File prod.keys',
                                      inputType: 'file',
                                      acceptedFormats: ['.keys'],
                                    });
                                    if (picked && !picked.canceled && picked.filePath) {
                                      updateModal({ aiExtraKeysPath: picked.filePath });
                                    }
                                  }}
                                  className="px-2 py-0.5 rounded bg-[#12340A] border border-white/15 text-white shrink-0"
                                >
                                  Pilih...
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {aiPhase === 'planning' && (
                          <div className="text-xs text-[#D8FF3D] animate-pulse">
                            AI sedang menginspeksi folder port, README, ROM, dan profil hardware PC Anda...
                          </div>
                        )}

                        {aiPlan && (
                          <div className="space-y-2.5 text-xs">
                            {aiPlan.summary && <p className="text-white font-medium">{aiPlan.summary}</p>}
                            {aiPlan.guidanceSteps?.length > 0 && (
                              <ul className="list-disc list-inside text-[11px] text-[#DCEBD2]/85 space-y-0.5">
                                {aiPlan.guidanceSteps.map((s, i) => (
                                  <li key={i}>{s}</li>
                                ))}
                              </ul>
                            )}
                            {aiPlan.optimizationNotes?.length > 0 && (
                              <div className="p-2 rounded-lg bg-[#D8FF3D]/10 border border-[#D8FF3D]/25 text-[11px] text-[#E9FFB0]">
                                <span className="font-bold">Optimasi Hardware:</span> {aiPlan.optimizationNotes.join(' • ')}
                              </div>
                            )}
                            {(aiPlan.actions || []).length > 0 && (
                              <div className="space-y-1.5">
                                <div className="font-bold text-[#D8FF3D] text-[11px]">
                                  Aksi Tervalidasi AI (Setujui sebelum dijalankan):
                                </div>
                                {aiPlan.actions.map((act) => {
                                  const res = aiActionResults[act.id];
                                  return (
                                    <div
                                      key={act.id}
                                      className="p-2 rounded-lg bg-[#041000] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                                    >
                                      <label className="inline-flex items-center gap-2 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          disabled={aiPhase === 'executing'}
                                          checked={Boolean(aiActionChecks[act.id])}
                                          onChange={(e) =>
                                            updateModal((prev) => ({
                                              aiActionChecks: { ...(prev.aiActionChecks || {}), [act.id]: e.target.checked },
                                            }))
                                          }
                                          className="accent-[#D8FF3D]"
                                        />
                                        <span className="text-white font-semibold">{act.label}</span>
                                        <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9.5px] font-mono text-[#DCEBD2]">
                                          {act.type}
                                        </span>
                                      </label>
                                      {res && (
                                        <span
                                          className={`text-[10.5px] ${
                                            res.status === 'done'
                                              ? 'text-emerald-300'
                                              : res.status === 'error'
                                                ? 'text-rose-300'
                                                : 'text-[#D8FF3D]'
                                          }`}
                                        >
                                          {res.detail}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {aiError && (
                          <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 space-y-2">
                            <div>{aiError}</div>
                            <button
                              type="button"
                              disabled={aiDiagnosing || isBusy}
                              onClick={handleDiagnoseAiError}
                              className="px-2.5 py-1 rounded bg-rose-400/25 border border-rose-300/40 text-[11px] font-bold text-white disabled:opacity-50"
                            >
                              {aiDiagnosing ? 'AI sedang menganalisa error...' : 'Diagnosa Error dengan AI'}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}

            {modal.installError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200 space-y-2">
                <div>{modal.installError}</div>
                {hasAiConfigured && (modal.installedDir || modal.targetBaseDir) && (
                  <button
                    type="button"
                    disabled={aiDiagnosing || isBusy}
                    onClick={handleDiagnoseAiError}
                    className="px-2.5 py-1 rounded bg-rose-400/25 border border-rose-300/40 text-[11px] font-bold text-white disabled:opacity-50"
                  >
                    {aiDiagnosing ? 'AI sedang menganalisa error...' : 'Diagnosa Error dengan AI'}
                  </button>
                )}
              </div>
            )}

            {aiDiagnosing && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/35 text-xs text-[#D8FF3D] animate-pulse">
                AI sedang menganalisa log error, struktur folder targets/, file ROM di sekitar, dan Build ID...
              </div>
            )}

            {aiDiagnosis && (
              <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/35 text-[11px] text-amber-100 space-y-2">
                <div className="font-bold text-xs">Diagnosa AI:</div>
                <div>{aiDiagnosis.diagnosis}</div>
                {aiDiagnosis.steps?.length > 0 && (
                  <ul className="list-disc list-inside text-amber-200/90">
                    {aiDiagnosis.steps.map((st, i) => (
                      <li key={i}>{st}</li>
                    ))}
                  </ul>
                )}
                {aiDiagnosis.suggestedActions?.length > 0 && (
                  <div className="pt-2 border-t border-amber-300/20 space-y-1.5">
                    <div className="font-bold text-[#D8FF3D]">
                      Aksi Perbaikan Otomatis ({aiDiagnosis.suggestedActions.length}):
                    </div>
                    {aiDiagnosis.suggestedActions.map((act, idx) => {
                      const actRes = aiActionResults[act.id];
                      return (
                        <div key={act.id || idx} className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-white font-mono">
                          <span>
                            • {act.label} ({act.type})
                          </span>
                          {actRes && (
                            <span className={actRes.status === 'done' ? 'text-emerald-300' : actRes.status === 'error' ? 'text-rose-300' : 'text-[#D8FF3D]'}>
                              {actRes.detail}
                            </span>
                          )}
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => executeAiBatchInternal(aiDiagnosis.suggestedActions, { fromDiagnosis: true })}
                      className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] font-extrabold text-[11px] disabled:opacity-40"
                    >
                      Terapkan &amp; Jalankan Perbaikan AI
                    </button>
                  </div>
                )}
              </div>
            )}

            {isBusy && (
              <div className="p-3 rounded-xl bg-[#0D2405] border border-[#D8FF3D]/35 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs text-white">
                  <span className="truncate">
                    {liveProgress?.stepCount > 1
                      ? `[${liveProgress.stepIndex}/${liveProgress.stepCount}] `
                      : ''}
                    {liveProgress?.detail || liveProgress?.phase || 'Memproses setup port...'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0 font-mono">
                    {elapsedLabel && <span className="text-[11px] text-[#DCEBD2]/70">{elapsedLabel}</span>}
                    <span className="text-[#D8FF3D] font-bold">{liveProgress?.percent ?? 0}%</span>
                  </div>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full bg-[#D8FF3D] transition-all duration-300"
                    style={{ width: `${liveProgress?.percent ?? 0}%` }}
                  />
                </div>
              </div>
            )}

            {/* Post-install & Runtime Actions */}
            {modal.installedGame && (installMode === 'manual' || aiPhase === 'done' || aiPhase === 'idle') ? (
              <div className="space-y-2.5">
                {modal.missingRuntimes?.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-100">
                    <div>
                      <div className="font-bold">Runtime Windows Tambahan Diperlukan:</div>
                      <div className="text-[11px] text-amber-200/85">
                        {modal.missingRuntimes.map((r) => r.label).join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={modal.installingRuntimes}
                      onClick={async () => {
                        const ids = modal.missingRuntimes.map((r) => r.id);
                        setModal((prev) => (prev ? { ...prev, installingRuntimes: true } : null));
                        const res = await window.api.installWindowsRuntimes?.(ids);
                        const failed = Array.isArray(res) ? res.filter((x) => !x.ok) : [];
                        setModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                installingRuntimes: false,
                                missingRuntimes:
                                  failed.length > 0
                                    ? prev.missingRuntimes.filter((r) => failed.some((f) => f.id === r.id))
                                    : [],
                              }
                            : null
                        );
                        if (failed.length === 0) onToast('Runtime Windows berhasil dipasang!', 'success');
                        else onToast(`Sebagian runtime gagal dipasang: ${failed[0].error || 'coba manual'}`, 'error');
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 text-[#071801] font-extrabold text-[11px] disabled:opacity-40"
                    >
                      {modal.installingRuntimes ? 'Memasang Runtime...' : 'Pasang Runtime Windows'}
                    </button>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs text-emerald-200 font-semibold">
                      Berhasil dipasang dan ditambahkan ke Daftar Game!
                    </div>
                    <div className="text-[11px] text-[#DCEBD2]/80">
                      Jika port memiliki setup bawaan, klik <b>Jalankan Port</b> untuk menyelesaikan setup pertama kali.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => window.api.openGameFolder?.(modal.installedGame.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#12340A] border border-white/15 text-xs font-semibold text-white"
                    >
                      <FolderIcon className="w-3.5 h-3.5" />
                      Buka Folder
                    </button>
                    <button
                      type="button"
                      onClick={() => window.api.launchGame?.(modal.installedGame.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#173B0D] border border-[#D8FF3D]/40 text-xs font-bold text-[#D8FF3D]"
                    >
                      <PlayIcon className="w-3.5 h-3.5" />
                      Jalankan Port
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const id = modal.installedGame?.id;
                        setModal(null);
                        onOpenGame?.(id);
                      }}
                      className="px-4 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801] text-xs font-extrabold"
                    >
                      Buka di Daftar Game
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap justify-end gap-3 pt-3 border-t border-white/10">
                {isBusy && onMinimizeToBackground ? (
                  <button
                    type="button"
                    onClick={onMinimizeToBackground}
                    className="px-4 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/15 text-xs font-semibold text-white"
                  >
                    Jalankan di Latar Belakang
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => setModal(null)}
                    className="px-4 py-2 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-white/10 text-xs font-medium text-[#DCEBD2]/80 disabled:opacity-40"
                  >
                    Tutup
                  </button>
                )}
                {isBusy && activeJobId && (
                  <button
                    type="button"
                    onClick={async () => {
                      await window.api.cancelDecompInstall?.(activeJobId);
                      onToast('Membatalkan proses setup...', 'info');
                    }}
                    className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-xs font-bold text-rose-200"
                  >
                    Batalkan
                  </button>
                )}

                {installMode === 'manual' ? (
                  <button
                    type="button"
                    disabled={modal.repoLoading || modal.installing || (!modal.plan?.downloadUrl && !modal.localPackagePath)}
                    onClick={async () => {
                      const res = await runInstall({ skipPrepare: hasManifestPrepare ? !runManifestPrepare : false });
                      if (res?.ok) onToast(`${gGroup.title} berhasil dipasang ke Daftar Game!`, 'success');
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] disabled:opacity-40"
                  >
                    <DownloadIcon className="w-4 h-4" />
                    {modal.installing
                      ? liveProgress?.phase === 'preparing'
                        ? 'Membangun Port...'
                        : 'Memasang...'
                      : modal.localPackagePath
                        ? 'Pasang Paket Lokal (Mode Manual)'
                        : 'Download & Pasang ke Daftar Game'}
                  </button>
                ) : aiPhase === 'executing' ? (
                  <button
                    type="button"
                    disabled
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#D8FF3D]/60 text-xs font-extrabold text-[#071801] disabled:opacity-70"
                  >
                    Menjalankan Setup &amp; Optimasi AI...
                  </button>
                ) : aiPhase === 'ready' ? (
                  <button
                    type="button"
                    onClick={handleExecuteAiActions}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801]"
                  >
                    <PlayIcon className="w-4 h-4" />
                    2. Setujui &amp; Jalankan Aksi Terpilih
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={
                      !hasAiConfigured ||
                      modal.repoLoading ||
                      modal.installing ||
                      aiPhase === 'planning' ||
                      aiPhase === 'executing' ||
                      (!modal.plan?.downloadUrl && !modal.localPackagePath && !modal.installedDir)
                    }
                    onClick={handleStartAiSetup}
                    className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#D8FF3D] hover:bg-[#E4FF75] text-xs font-extrabold text-[#071801] disabled:opacity-40"
                  >
                    <DownloadIcon className="w-4 h-4" />
                    1. Unduh, Ekstrak &amp; Analisis dengan AI
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
