import { useEffect, useRef, useState } from 'react';
import { CloseIcon, CpuIcon, RotateCcwIcon, SparklesIcon } from './Icons.jsx';

export function GameOptimizerModal({
  game,
  aiEnabled = false,
  onClose,
  onAskAiOptimize,
  onToast,
}) {
  const [scanData, setScanData] = useState(null);
  const [backups, setBackups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rollingBackId, setRollingBackId] = useState('');
  const modalRef = useRef(null);

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      const first = modalRef.current?.querySelector('[data-nav-item]:not([disabled]), button:not([disabled])');
      if (first && typeof first.focus === 'function') first.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [loading]);

  useEffect(() => {
    if (!game?.id) return undefined;
    let alive = true;
    setLoading(true);
    Promise.all([
      window.api.optimizerScanGame(game.id),
      window.api.optimizerListBackups(game.id),
    ])
      .then(([scan, baks]) => {
        if (!alive) return;
        setScanData(scan || null);
        setBackups(Array.isArray(baks) ? baks : []);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [game?.id]);

  if (!game) return null;

  const handleRollback = async (backupId) => {
    setRollingBackId(backupId);
    try {
      const res = await window.api.optimizerRollback(backupId);
      if (res?.ok) {
        if (Array.isArray(res.backups)) setBackups(res.backups);
        onToast?.(res.message || 'Konfigurasi dikembalikan.', 'success');
      } else {
        onToast?.(res?.error || 'Gagal rollback backup.', 'error');
      }
    } finally {
      setRollingBackId('');
    }
  };

  const presets = [
    {
      id: 'quality',
      title: '60 FPS Quality',
      desc: 'Resolusi penuh monitor, DLSS/FSR/XeSS Quality, bayangan & efek seimbang untuk visual tajam.',
      prompt: `Buat profil optimasi "60 FPS Quality" untuk "${game.name}" sesuai spesifikasi PC saya. Jika ada file .ini/.json terdeteksi, usulkan patch aman; jika tidak, sebutkan setting menu grafis in-game + launch arguments terbaik.`,
    },
    {
      id: 'competitive',
      title: 'Competitive FPS Maksimal',
      desc: `Target refresh rate ${scanData?.pcSummary?.displayHz || 144}Hz, input lag rendah, tanpa bottleneck GPU/CPU.`,
      prompt: `Buat profil optimasi "Competitive / FPS Maksimal (${scanData?.pcSummary?.displayHz || 144}Hz)" untuk "${game.name}" sesuai PC saya. Prioritaskan frame-time stabil dan latency rendah.`,
    },
    {
      id: 'battery',
      title: 'Silent / Hemat Daya',
      desc: 'Temperatur dingin, kipas tenang, cocok untuk laptop atau handheld (cap FPS & batas VRAM).',
      prompt: `Buat profil optimasi "Silent / Hemat Daya" untuk "${game.name}" sesuai PC saya agar GPU/CPU tetap adem dan frame rate tetap mulus.`,
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/72 backdrop-blur-sm p-4">
      <div
        ref={modalRef}
        data-modal-root="optimizer"
        role="dialog"
        aria-modal="true"
        className="unr-modal-panel w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 unr-modal-header flex items-center justify-between px-6 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg unr-modal-surface flex items-center justify-center text-[var(--theme-accent)] shrink-0">
              <CpuIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="unr-tech text-xs text-white truncate tracking-wider">OPTIMASI PC · {game.name.toUpperCase()}</h2>
              <p className="text-[11px] text-[#DCEBD2]/65">
                {aiEnabled
                  ? 'Profil PC, scanner config game, preset AI, & rollback backup.'
                  : 'Profil PC, scanner config game, & rollback backup.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            data-nav-item="true"
            onClick={onClose}
            className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-[var(--theme-accent)] hover:bg-white/10 transition"
            aria-label="Tutup Optimasi"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#DCEBD2]/70 animate-pulse">
              Memindai spesifikasi PC &amp; file konfigurasi game...
            </div>
          ) : (
            <>
              {/* PC & Game Match Card */}
              {scanData && (
                <div className="p-4 rounded-[10px] unr-modal-surface space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="unr-kicker text-[7px] text-[var(--theme-accent)]">PROFIL PC &amp; ENGINE GAME</span>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded bg-[#12340A] border border-[#D8FF3D]/45 text-[10px] font-semibold text-[#D8FF3D]">
                        {scanData.detectedEngine}
                      </span>
                      {scanData.antiCheatProtected && (
                        <span className="px-2.5 py-0.5 rounded bg-[#FFB020]/15 border border-[#FFB020]/45 text-[10px] font-semibold text-[#FFE1A6]">
                          Anti-Cheat Aktif (Folder Game Dilindungi)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-[#0D2405] border border-white/8">
                      <div className="text-[#DCEBD2]/60 text-[10px]">GPU</div>
                      <div className="font-semibold text-white truncate" title={scanData.pcSummary.gpuName}>
                        {scanData.pcSummary.gpuName}
                      </div>
                      <div className="text-[#D8FF3D] text-[10px]">
                        {scanData.pcSummary.vramGb ? `${scanData.pcSummary.vramGb} GB VRAM` : 'VRAM terdeteksi OS'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0D2405] border border-white/8">
                      <div className="text-[#DCEBD2]/60 text-[10px]">CPU &amp; RAM</div>
                      <div className="font-semibold text-white truncate" title={scanData.pcSummary.cpuName}>
                        {scanData.pcSummary.cpuName}
                      </div>
                      <div className="text-[#DCEBD2]/75 text-[10px]">{scanData.pcSummary.ramTotalGb} GB RAM</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0D2405] border border-white/8">
                      <div className="text-[#DCEBD2]/60 text-[10px]">Layar Utama</div>
                      <div className="font-semibold text-white">{scanData.pcSummary.displayRes}</div>
                      <div className="text-[#D8FF3D] text-[10px]">{scanData.pcSummary.displayHz} Hz</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0D2405] border border-white/8">
                      <div className="text-[#DCEBD2]/60 text-[10px]">Drive Game</div>
                      <div className="font-semibold text-white">
                        {scanData.driveMedia ? `${scanData.driveMedia.drive} (${scanData.driveMedia.mediaType})` : 'Terdeteksi'}
                      </div>
                      <div className="text-[#DCEBD2]/75 text-[10px]">
                        {scanData.driveMedia ? `${scanData.driveMedia.freeGb} GB bebas` : 'Siap dijalankan'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 1-Click Target Presets with AI */}
              {aiEnabled && onAskAiOptimize && (
              <div className="space-y-2.5">
                <div className="unr-kicker text-[7px] text-[#C7A6FF]">
                  TARGET OPTIMASI (AI COMPANION)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      data-nav-item="true"
                      onClick={() => {
                        onClose();
                        onAskAiOptimize?.(game, p.prompt);
                      }}
                      className="gb-focus p-3.5 rounded-[10px] unr-modal-surface hover:border-[rgba(var(--theme-accent-rgb),0.55)] text-left transition group"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-xs font-bold text-white group-hover:text-[var(--theme-accent)]">{p.title}</span>
                        <SparklesIcon className="w-3.5 h-3.5 text-[#884CFA]" />
                      </div>
                      <p className="text-[11px] text-[#DCEBD2]/70 leading-relaxed">{p.desc}</p>
                    </button>
                  ))}
                </div>
              </div>
              )}

              {/* Discovered Config Files */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="unr-kicker text-[7px] text-[#DCEBD2]/65">
                    FILE KONFIGURASI TERDETEKSI ({scanData?.configFiles?.length || 0})
                  </span>
                </div>
                {scanData?.configFiles?.length > 0 ? (
                  <div className="space-y-1.5">
                    {scanData.configFiles.map((cf) => (
                      <div
                        key={cf.path}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-[10px] unr-modal-surface text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{cf.name}</div>
                          <div className="text-[10px] font-mono text-[#DCEBD2]/60 truncate">{cf.path}</div>
                        </div>
                        <span className="text-[10px] text-[var(--theme-accent)] shrink-0">{cf.sizeKb} KB</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 rounded-[10px] unr-modal-surface border-dashed text-[11px] text-[#DCEBD2]/70">
                    {aiEnabled
                      ? 'Belum ada file `.ini`/`.json` terdeteksi sebelum game pertama kali dijalankan, atau game menyimpan konfigurasi di registry/menu in-game. Klik salah satu target di atas agar AI tetap memberi panduan setting menu grafis in-game & launch arguments.'
                      : 'Belum ada file `.ini`/`.json` terdeteksi sebelum game pertama kali dijalankan, atau game menyimpan konfigurasi di registry/menu in-game.'}
                  </div>
                )}
              </div>

              {/* Backups & Rollback */}
              {backups.length > 0 && (
                <div className="space-y-2">
                  <div className="unr-kicker text-[7px] text-[#DCEBD2]/65">
                    RIWAYAT PATCH &amp; ROLLBACK
                  </div>
                  <div className="space-y-2">
                    {backups.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-[10px] unr-modal-surface text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{b.reason}</div>
                          <div className="text-[10px] font-mono text-[#DCEBD2]/60 truncate">{b.filePath}</div>
                        </div>
                        <button
                          type="button"
                          data-nav-item="true"
                          disabled={b.restored || rollingBackId === b.id}
                          onClick={() => handleRollback(b.id)}
                          className="gb-focus inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg unr-modal-surface hover:border-[var(--theme-accent)] disabled:opacity-50 text-[11px] font-semibold text-white shrink-0"
                        >
                          <RotateCcwIcon className="w-3.5 h-3.5 text-[var(--theme-accent)]" />
                          {b.restored ? 'Sudah Rollback' : rollingBackId === b.id ? 'Mengembalikan...' : 'Rollback'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
