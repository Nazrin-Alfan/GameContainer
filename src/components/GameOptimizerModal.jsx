import { useEffect, useState } from 'react';
import { CloseIcon, CpuIcon, RotateCcwIcon, SparklesIcon } from './Icons.jsx';

export function GameOptimizerModal({
  game,
  onClose,
  onAskAiOptimize,
  onToast,
}) {
  const [scanData, setScanData] = useState(null);
  const [backups, setBackups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [rollingBackId, setRollingBackId] = useState('');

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-[#121620] border border-white/14 shadow-[0_24px_64px_-12px_rgba(0,0,0,0.85)] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#2563EB]/20 border border-[#60A5FA]/40 flex items-center justify-center text-[#7AB0FF] shrink-0">
              <CpuIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[#F3F5F9] truncate">Optimasi PC: {game.name}</h2>
              <p className="text-[11px] text-[#8B98B0]">
                Profil spesifikasi PC, scanner file config game, preset AI, &amp; rollback backup otomatis.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#8B98B0] hover:text-[#F3F5F9] hover:bg-white/8"
            aria-label="Tutup Optimasi"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-[#8B98B0] animate-pulse">
              Memindai spesifikasi PC &amp; file konfigurasi game...
            </div>
          ) : (
            <>
              {/* PC & Game Match Card */}
              {scanData && (
                <div className="p-4 rounded-xl bg-[#0B0D12] border border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F3F5F9]">Profil PC &amp; Engine Game</span>
                    <div className="flex items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-full bg-white/8 border border-white/12 text-[10px] font-semibold text-[#93C5FD]">
                        {scanData.detectedEngine}
                      </span>
                      {scanData.antiCheatProtected && (
                        <span className="px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-[10px] font-semibold text-amber-200">
                          Anti-Cheat Aktif (Folder Game Dilindungi)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-[#121620] border border-white/8">
                      <div className="text-[#8B98B0] text-[10px]">GPU</div>
                      <div className="font-semibold text-[#F3F5F9] truncate" title={scanData.pcSummary.gpuName}>
                        {scanData.pcSummary.gpuName}
                      </div>
                      <div className="text-[#7AB0FF] text-[10px]">
                        {scanData.pcSummary.vramGb ? `${scanData.pcSummary.vramGb} GB VRAM` : 'VRAM terdeteksi OS'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#121620] border border-white/8">
                      <div className="text-[#8B98B0] text-[10px]">CPU &amp; RAM</div>
                      <div className="font-semibold text-[#F3F5F9] truncate" title={scanData.pcSummary.cpuName}>
                        {scanData.pcSummary.cpuName}
                      </div>
                      <div className="text-[#A6B0C3] text-[10px]">{scanData.pcSummary.ramTotalGb} GB RAM</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#121620] border border-white/8">
                      <div className="text-[#8B98B0] text-[10px]">Layar Utama</div>
                      <div className="font-semibold text-[#F3F5F9]">{scanData.pcSummary.displayRes}</div>
                      <div className="text-[#34D399] text-[10px]">{scanData.pcSummary.displayHz} Hz</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#121620] border border-white/8">
                      <div className="text-[#8B98B0] text-[10px]">Drive Game</div>
                      <div className="font-semibold text-[#F3F5F9]">
                        {scanData.driveMedia ? `${scanData.driveMedia.drive} (${scanData.driveMedia.mediaType})` : 'Terdeteksi'}
                      </div>
                      <div className="text-[#A6B0C3] text-[10px]">
                        {scanData.driveMedia ? `${scanData.driveMedia.freeGb} GB bebas` : 'Siap dijalankan'}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 1-Click Target Presets with AI */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold uppercase tracking-wider text-[#A6B0C3]">
                  Pilih Target Optimasi (Diproses AI Companion)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {presets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onClose();
                        onAskAiOptimize?.(game, p.prompt);
                      }}
                      className="p-3.5 rounded-xl bg-[#0B0D12] hover:bg-[#161C29] border border-white/12 hover:border-[#60A5FA]/55 text-left transition group"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-xs font-bold text-[#F3F5F9] group-hover:text-[#93C5FD]">{p.title}</span>
                        <SparklesIcon className="w-3.5 h-3.5 text-[#60A5FA]" />
                      </div>
                      <p className="text-[11px] text-[#8B98B0] leading-relaxed">{p.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Discovered Config Files */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#A6B0C3]">
                    File Konfigurasi Terdeteksi ({scanData?.configFiles?.length || 0})
                  </span>
                </div>
                {scanData?.configFiles?.length > 0 ? (
                  <div className="space-y-1.5">
                    {scanData.configFiles.map((cf) => (
                      <div
                        key={cf.path}
                        className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#0B0D12] border border-white/10 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#F3F5F9] truncate">{cf.name}</div>
                          <div className="text-[10px] font-mono text-[#8B98B0] truncate">{cf.path}</div>
                        </div>
                        <span className="text-[10px] text-[#8B98B0] shrink-0">{cf.sizeKb} KB</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-[#0B0D12]/60 border border-dashed border-white/12 text-[11px] text-[#8B98B0]">
                    Belum ada file `.ini`/`.json` terdeteksi sebelum game pertama kali dijalankan, atau game menyimpan konfigurasi di registry/menu in-game. Klik salah satu target di atas agar AI tetap memberi panduan setting menu grafis in-game &amp; launch arguments.
                  </div>
                )}
              </div>

              {/* Backups & Rollback */}
              {backups.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-[#A6B0C3]">
                    Riwayat Patch &amp; Rollback
                  </div>
                  <div className="space-y-2">
                    {backups.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0B0D12] border border-white/10 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#F3F5F9] truncate">{b.reason}</div>
                          <div className="text-[10px] font-mono text-[#8B98B0] truncate">{b.filePath}</div>
                        </div>
                        <button
                          type="button"
                          disabled={b.restored || rollingBackId === b.id}
                          onClick={() => handleRollback(b.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 disabled:opacity-50 text-[11px] font-semibold text-[#F3F5F9] shrink-0"
                        >
                          <RotateCcwIcon className="w-3.5 h-3.5" />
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
