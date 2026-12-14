import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CameraIcon,
  CloseIcon,
  CpuIcon,
  FolderIcon,
  MicIcon,
  PlayIcon,
  SendIcon,
  SettingsIcon,
  SmartphoneIcon,
  SparklesIcon,
  TrashIcon,
} from './Icons.jsx';
import logoSubHead from '../assets/unrendered/logo/logo-sub-head.png';

function renderInlineFormatted(text) {
  const parts = String(text || '').split(/(\[[^\]]+\]\([^)]+\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('[') && part.includes('](') && part.endsWith(')')) {
      const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (m) {
        return (
          <span
            key={idx}
            title={m[2]}
            className="underline decoration-[#60A5FA]/50 text-[#93C5FD] break-words [overflow-wrap:anywhere]"
          >
            {m[1]}
          </span>
        );
      }
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#F3F5F9]">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <em key={idx} className="italic text-[#E2E8F0]">
          {part.slice(1, -1)}
        </em>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-white/10 font-mono text-[11px] text-[#7AB0FF] break-all [overflow-wrap:anywhere]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedAiText({ text }) {
  const lines = String(text || '').split(/\r?\n/);
  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-[#D8E0EE] min-w-0 max-w-full break-words [overflow-wrap:anywhere]">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (/^#{1,3}\s+/.test(trimmed)) {
          return (
            <div key={idx} className="text-xs font-bold text-[#F3F5F9] pt-1 min-w-0 break-words [overflow-wrap:anywhere]">
              {renderInlineFormatted(trimmed.replace(/^#{1,3}\s+/, ''))}
            </div>
          );
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex gap-2 pl-1 min-w-0">
              <span className="text-[#60A5FA] shrink-0">•</span>
              <span className="flex-1 min-w-0 break-words [overflow-wrap:anywhere]">
                {renderInlineFormatted(trimmed.replace(/^[-*•]\s+/, ''))}
              </span>
            </div>
          );
        }
        if (/^\d+[.)]\s+/.test(trimmed)) {
          const m = trimmed.match(/^(\d+[.)])\s+(.*)$/);
          return (
            <div key={idx} className="flex gap-2 pl-1 min-w-0">
              <span className="text-[#7AB0FF] font-semibold shrink-0">{m?.[1]}</span>
              <span className="flex-1 min-w-0 break-words [overflow-wrap:anywhere]">
                {renderInlineFormatted(m?.[2] || trimmed)}
              </span>
            </div>
          );
        }
        return (
          <p key={idx} className="min-w-0 break-words [overflow-wrap:anywhere]">
            {renderInlineFormatted(line)}
          </p>
        );
      })}
    </div>
  );
}

function ProposalCard({
  proposal,
  proposalKey,
  appliedKeys,
  applyingKey,
  games = [],
  embedded = false,
  onApply,
  onLaunchGame,
  onSelectDetail,
}) {
  const isApplied = appliedKeys.has(proposalKey);
  const isApplying = applyingKey === proposalKey;
  const [overrideFields, setOverrideFields] = useState(null);
  const effectiveProposal = overrideFields ? { ...proposal, ...overrideFields } : proposal;

  if (proposal.type === 'recommend_games') {
    const recGames = (Array.isArray(proposal.gameIds) ? proposal.gameIds : [])
      .map((id) => games.find((g) => g.id === id))
      .filter(Boolean);
    if (recGames.length === 0) return null;
    return (
      <div className="mt-2.5 p-3 rounded-xl bg-white/5 border border-white/12 space-y-2">
        <div className="text-[11px] font-bold text-[#93C5FD]">
          Rekomendasi dari Library {proposal.reason ? `• ${proposal.reason}` : ''}
        </div>
        <div className="space-y-1.5">
          {recGames.map((g) => (
            <div
              key={g.id}
              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0B0D12]/80 border border-white/10"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#F3F5F9] truncate">{g.name}</div>
                <div className="text-[10px] text-[#8B98B0] truncate">
                  {(g.metadata?.genres || []).slice(0, 2).join(', ') || g.source}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onSelectDetail?.(g.id)}
                  className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/18 text-[10px] font-semibold text-[#F3F5F9]"
                >
                  Detail
                </button>
                <button
                  type="button"
                  onClick={() => onLaunchGame?.(g.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F3F5F9] hover:bg-white text-[10px] font-bold text-[#080A0F]"
                >
                  <PlayIcon className="w-2.5 h-2.5" />
                  Mainkan
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (
    proposal.type === 'configure_game' ||
    proposal.type === 'add_game' ||
    proposal.type === 'update_launch_args' ||
    proposal.type === 'update_process_name' ||
    proposal.type === 'update_game_path' ||
    proposal.type === 'patch_config'
  ) {
    const isFullConfig = proposal.type === 'configure_game' || proposal.type === 'add_game';
    const title =
      proposal.type === 'configure_game'
        ? 'Usulan Konfigurasi Penuh Game'
        : proposal.type === 'add_game'
          ? 'Usulan Tambah & Konfigurasi Game Baru'
          : proposal.type === 'update_launch_args'
            ? 'Usulan Launch Arguments'
            : proposal.type === 'update_process_name'
              ? 'Usulan Target Proses Playtime'
              : proposal.type === 'update_game_path'
                ? 'Usulan Perbaikan Path Game (.exe)'
                : 'Usulan Patch File Config (.bak Auto-Backup)';

    const handleOverrideExe = async () => {
      const exe = await window.api.pickExecutable();
      if (!exe) return;
      const dir = exe.replace(/[\\/][^\\/]+$/, '');
      const baseName = exe.split(/[\\/]/).pop() || '';
      setOverrideFields({
        path: exe,
        ...(dir ? { installDir: dir } : {}),
        ...(!effectiveProposal.romPath && /\.exe$/i.test(baseName) ? { processName: baseName } : {}),
      });
    };

    const actionBtnLabel = isApplied
      ? proposal.type === 'add_game'
        ? 'Ditambahkan ✓'
        : 'Diterapkan ✓'
      : isApplying
        ? 'Menerapkan...'
        : proposal.type === 'add_game'
          ? 'Tambahkan'
          : 'Terapkan';

    return (
      <div className="mt-2.5 p-3 rounded-[10px] bg-[#D8FF3D]/[0.06] border border-[#D8FF3D]/70 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="unr-kicker text-[7.5px] text-[#D8FF3D]">{title}</div>
            {effectiveProposal.reason && (
              <div className="text-[11px] text-[#DCEBD2]/75 mt-1">{effectiveProposal.reason}</div>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {isFullConfig && !embedded && !isApplied && (
              <button
                type="button"
                onClick={handleOverrideExe}
                className="px-2 py-1 rounded-md bg-white/10 hover:bg-white/18 text-[10px] font-semibold text-[#DCEBD2] transition"
                title="Pilih file .exe lain sebelum menerapkan"
              >
                Ganti .exe
              </button>
            )}
            <button
              type="button"
              disabled={isApplied || isApplying}
              onClick={() => onApply(effectiveProposal, proposalKey)}
              className={`px-3 py-1 rounded-lg text-[11px] font-extrabold shrink-0 transition ${
                isApplied
                  ? 'bg-[#D8FF3D]/20 text-[#D8FF3D] border border-[#D8FF3D]/55'
                  : 'bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] disabled:opacity-60'
              }`}
            >
              {actionBtnLabel}
            </button>
          </div>
        </div>

        {isFullConfig && (
          <div className="space-y-1 text-[10px] font-mono">
            {effectiveProposal.name && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#F3F5F9]">
                Nama: <span className="font-sans font-semibold">{effectiveProposal.name}</span>
              </div>
            )}
            {effectiveProposal.launchType && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#93C5FD]">
                Mode Launch: {effectiveProposal.launchType}
              </div>
            )}
            {effectiveProposal.path && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-emerald-300 break-all">
                EXE: {effectiveProposal.path}
              </div>
            )}
            {effectiveProposal.romPath && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-emerald-300 break-all">
                ROM: {effectiveProposal.romPath}
              </div>
            )}
            {effectiveProposal.installDir && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#A6B0C3] break-all">
                DIR: {effectiveProposal.installDir}
              </div>
            )}
            {effectiveProposal.launchUri && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#7AB0FF] break-all">
                URI: {effectiveProposal.launchUri}
              </div>
            )}
            {effectiveProposal.launchArgs !== undefined && effectiveProposal.launchArgs !== '' && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#7AB0FF] break-all">
                Args: {effectiveProposal.launchArgs}
              </div>
            )}
            {effectiveProposal.processName && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#CBD5E1] break-all">
                Proses: {effectiveProposal.processName}
              </div>
            )}
            {Array.isArray(effectiveProposal.tags) && effectiveProposal.tags.length > 0 && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#A6B0C3]">
                Tags: {effectiveProposal.tags.join(', ')}
              </div>
            )}
            {typeof effectiveProposal.disableAiOverlay === 'boolean' && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#A6B0C3]">
                Overlay AI: {effectiveProposal.disableAiOverlay ? 'Nonaktif' : 'Aktif'}
              </div>
            )}
          </div>
        )}

        {proposal.type === 'update_launch_args' && (
          <code className="block px-2.5 py-1.5 rounded-lg bg-[#0B0D12] border border-white/10 font-mono text-[11px] text-[#7AB0FF] break-all">
            {proposal.launchArgs || '(kosong)'}
          </code>
        )}

        {proposal.type === 'update_process_name' && (
          <code className="block px-2.5 py-1.5 rounded-lg bg-[#0B0D12] border border-white/10 font-mono text-[11px] text-[#7AB0FF] break-all">
            {proposal.processName}
          </code>
        )}

        {proposal.type === 'update_game_path' && (
          <div className="space-y-1 text-[10px] font-mono">
            <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-emerald-300 break-all">
              EXE: {proposal.path}
            </div>
            {proposal.installDir && (
              <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 text-[#A6B0C3] break-all">
                DIR: {proposal.installDir}
              </div>
            )}
          </div>
        )}

        {proposal.type === 'patch_config' && (
          <div className="space-y-1 text-[11px]">
            <div className="font-mono text-[10px] text-[#8B98B0] truncate" title={proposal.filePath}>
              {proposal.filePath}
            </div>
            {(proposal.changes || []).slice(0, 6).map((c, idx) => (
              <div key={idx} className="px-2 py-1 rounded bg-[#0B0D12]/90 font-mono text-[10px] text-[#D8E0EE]">
                {c.section ? `[${c.section}] ` : ''}
                {c.key} = <span className="text-emerald-300">{String(c.value)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (proposal.type === 'add_checklist_items') {
    const items = Array.isArray(proposal.items) ? proposal.items : [];
    if (items.length === 0) return null;
    return (
      <div className="mt-2.5 p-3 rounded-[10px] bg-emerald-500/10 border border-emerald-400/55 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="unr-kicker text-[7.5px] text-emerald-300">
              USULAN CHECKLIST HUD {proposal.pinHud !== false ? '· AUTO-PIN' : ''}
            </div>
            {proposal.title && (
              <div className="text-xs font-bold text-white mt-0.5">{proposal.title}</div>
            )}
            {proposal.reason && (
              <div className="text-[11px] text-[#DCEBD2]/75 mt-0.5">{proposal.reason}</div>
            )}
          </div>
          <button
            type="button"
            disabled={isApplied || isApplying}
            onClick={() => onApply(effectiveProposal, proposalKey)}
            className={`px-3 py-1 rounded-lg text-[11px] font-extrabold shrink-0 transition ${
              isApplied
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                : 'bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] disabled:opacity-60'
            }`}
          >
            {isApplied ? 'Terkirim ✓' : isApplying ? 'Menyimpan...' : '+ Kirim ke HUD'}
          </button>
        </div>
        <ul className="space-y-1 text-[11px] text-[#DCEBD2]">
          {items.slice(0, 8).map((item, idx) => (
            <li
              key={`${idx}-${item}`}
              className="flex items-start gap-2 px-2 py-1 rounded bg-[#041000]/70 border border-white/8"
            >
              <span className="text-[#D8FF3D] font-bold shrink-0">□</span>
              <span className="min-w-0 break-words">{item}</span>
            </li>
          ))}
          {items.length > 8 && (
            <li className="text-[10px] text-[#8B98B0] px-1">+{items.length - 8} item lainnya...</li>
          )}
        </ul>
      </div>
    );
  }

  if (proposal.type === 'set_game_map') {
    if (!proposal.url) return null;
    return (
      <div className="mt-2.5 p-3 rounded-[10px] bg-[#2FA8FF]/10 border border-[#2FA8FF]/55 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="unr-kicker text-[7.5px] text-[#8FD2FF]">USULAN PETA INTERAKTIF</div>
            {proposal.label && (
              <div className="text-xs font-bold text-white mt-0.5 truncate">{proposal.label}</div>
            )}
            {proposal.reason && (
              <div className="text-[11px] text-[#DCEBD2]/75 mt-0.5">{proposal.reason}</div>
            )}
          </div>
          <button
            type="button"
            disabled={isApplied || isApplying}
            onClick={() => onApply(effectiveProposal, proposalKey)}
            className={`px-3 py-1 rounded-lg text-[11px] font-extrabold shrink-0 transition ${
              isApplied
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                : 'bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] disabled:opacity-60'
            }`}
          >
            {isApplied ? 'Tersimpan ✓' : isApplying ? 'Menyimpan...' : 'Simpan Peta'}
          </button>
        </div>
        <div className="px-2 py-1 rounded bg-[#0B0D12] border border-white/10 font-mono text-[10px] text-[#8FD2FF] break-all">
          {proposal.url}
        </div>
      </div>
    );
  }

  if (proposal.type === 'save_native_map_pack') {
    const count = Array.isArray(proposal.markers) ? proposal.markers.length : 0;
    if (!count) return null;
    return (
      <div className="mt-2.5 p-3 rounded-[10px] bg-[#D8FF3D]/10 border border-[#D8FF3D]/45 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="unr-kicker text-[7.5px] text-[#D8FF3D]">RAKITAN PETA NATIVE</div>
            <div className="text-xs font-bold text-white mt-0.5 truncate">
              {proposal.label || 'Peta Native'} ({count} marker)
            </div>
            {proposal.reason && (
              <div className="text-[11px] text-[#DCEBD2]/75 mt-0.5">{proposal.reason}</div>
            )}
          </div>
          <button
            type="button"
            disabled={isApplied || isApplying}
            onClick={() => onApply(effectiveProposal, proposalKey)}
            className={`px-3 py-1 rounded-lg text-[11px] font-extrabold shrink-0 transition ${
              isApplied
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                : 'bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] disabled:opacity-60'
            }`}
          >
            {isApplied ? 'Terpasang ✓' : isApplying ? 'Memasang...' : 'Rakit Peta'}
          </button>
        </div>
      </div>
    );
  }

  return null;
}

import { LoreReaderModal } from './LoreReaderModal.jsx';

export const TRANSLATE_SCREEN_PROMPT =
  'Terjemahkan seluruh teks penting, dialog, menu, nama item, efek skill, atau status pada tangkapan layar ini ke Bahasa Indonesia yang natural. Jika ada istilah mekanik game, efek buff/debuff, atau stat, jelaskan maknanya secara ringkas dan anti-spoiler.';

export const BOOK_TRANSLATE_PROMPT =
  'Identifikasi surat, buku, catatan, koran, atau dokumen pada tangkapan layar ini, cari teks lengkap aslinya di internet (dari awal sampai akhir halaman), lalu terjemahkan seluruh isinya secara UTUH ke Bahasa Indonesia tanpa diringkas, diikuti kotak ringkas Inti & Petunjuk Penting (anti-spoiler).';

export function AiCompanionDrawer({
  open,
  embedded = false,
  isMobileRemote = false,
  activeGame = null,
  selectedGame = null,
  games = [],
  settings = {},
  initialCapture = null,
  initialPrompt = '',
  initialDocumentMode = '',
  onConsumeInitial,
  onClose,
  onOpenSettingsAi,
  onOpenSettingsMobile,
  onOpenOptimizer,
  onGamesUpdated,
  onSettingsUpdated,
  onLaunchGame,
  onSelectDetail,
  onToast,
}) {
  const focusGame = activeGame || selectedGame;
  const chatKey = focusGame?.id || 'global';

  const [messages, setMessages] = useState([]);
  const [streamingText, setStreamingText] = useState('');
  const [toolSteps, setToolSteps] = useState([]);
  const [pendingPermissions, setPendingPermissions] = useState([]);
  const [activeRequestId, setActiveRequestId] = useState('');
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [attachedPath, setAttachedPath] = useState('');
  const [spoilerFree, setSpoilerFree] = useState(settings?.aiSpoilerFree !== false);
  const [hintLevel, setHintLevel] = useState(1);
  const [acpPermMode, setAcpPermMode] = useState(settings?.aiAcpPermissionMode || 'ask');
  const [listening, setListening] = useState(false);
  const [appliedKeys, setAppliedKeys] = useState(() => new Set());
  const [applyingKey, setApplyingKey] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [readerLoreEntry, setReaderLoreEntry] = useState(null);

  const listEndRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    setSpoilerFree(settings?.aiSpoilerFree !== false);
  }, [settings?.aiSpoilerFree]);

  useEffect(() => {
    setAcpPermMode(settings?.aiAcpPermissionMode || 'ask');
  }, [settings?.aiAcpPermissionMode]);

  const handleChangeAcpPermMode = useCallback(
    async (nextMode) => {
      setAcpPermMode(nextMode);
      try {
        const saved = await window.api.saveSettings({ aiAcpPermissionMode: nextMode });
        if (saved) onSettingsUpdated?.(saved);
        const labelMap = {
          'auto-allow': 'Izin ACP: Auto-Izinkan Semua Tool aktif.',
          'read-only': 'Izin ACP: Auto-Izinkan Baca/Cari aktif.',
          ask: 'Izin ACP: Tanya setiap tool aktif.',
          'reject-all': 'Izin ACP: Tolak semua tool eksternal aktif.',
        };
        onToast?.(labelMap[nextMode] || 'Kebijakan izin ACP diperbarui.', 'success');
      } catch {
        // ignore saveSettings UI error
      }
    },
    [onSettingsUpdated, onToast]
  );

  const acpPermCycleOrder = ['auto-allow', 'read-only', 'ask', 'reject-all'];
  const acpPermMeta = {
    'auto-allow': {
      label: 'Izin: Auto Semua',
      className: 'bg-emerald-500/18 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/28',
      title: 'Semua tool Antigravity ACP otomatis diizinkan tanpa popup Allow (klik untuk ganti mode).',
    },
    'read-only': {
      label: 'Izin: Auto Baca',
      className: 'bg-sky-500/18 border-sky-500/40 text-sky-300 hover:bg-sky-500/28',
      title: 'Baca/cari otomatis diizinkan, eksekusi tetap bertanya (klik untuk ganti mode).',
    },
    ask: {
      label: 'Izin: Tanya',
      className: 'bg-amber-500/18 border-amber-500/40 text-amber-300 hover:bg-amber-500/28',
      title: 'Selalu meminta izin di chat (klik untuk ganti ke Auto Semua).',
    },
    'reject-all': {
      label: 'Izin: Tolak',
      className: 'bg-rose-500/18 border-rose-500/40 text-rose-300 hover:bg-rose-500/28',
      title: 'Semua tool eksternal ACP ditolak otomatis (klik untuk ganti mode).',
    },
  };
  const currentAcpPermMeta = acpPermMeta[acpPermMode] || acpPermMeta.ask;

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setErrorMsg('');
    setPendingPermissions([]);
    window.api.aiLoadChat(chatKey).then((hist) => {
      if (alive) setMessages(Array.isArray(hist) ? hist : []);
    });
    return () => {
      alive = false;
    };
  }, [open, chatKey]);

  useEffect(() => {
    const unsub = window.api.onAiStreamEvent((ev) => {
      if (!ev || ev.chatKey !== chatKey) return;
      if (ev.type === 'user_message' && ev.message) {
        setMessages((prev) => {
          if (
            prev.some(
              (m) =>
                m.id === ev.message.id ||
                (ev.requestId && m.requestId === ev.requestId && m.role === 'user')
            )
          ) {
            return prev;
          }
          return [...prev, { ...ev.message, requestId: ev.requestId }];
        });
        if (ev.requestId) {
          setActiveRequestId((cur) => cur || ev.requestId);
        }
      } else if (ev.type === 'tool') {
        setToolSteps((prev) => {
          if (ev.id) {
            const idx = prev.findIndex((item) => item.id && item.id === ev.id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = {
                ...next[idx],
                label: ev.label || next[idx].label,
                status: ev.status || next[idx].status,
              };
              return next;
            }
          }
          return [...prev.slice(-5), { id: ev.id || '', label: ev.label, status: ev.status }];
        });
      } else if (ev.type === 'permission_request' && ev.permissionId) {
        setPendingPermissions((prev) => {
          if (prev.some((p) => p.permissionId === ev.permissionId)) return prev;
          return [
            ...prev,
            {
              permissionId: ev.permissionId,
              toolCall: ev.toolCall || {},
              options: Array.isArray(ev.options) ? ev.options : [],
            },
          ];
        });
      } else if (ev.type === 'permission_resolved' && ev.permissionId) {
        setPendingPermissions((prev) => prev.filter((p) => p.permissionId !== ev.permissionId));
      } else if (ev.type === 'reset_stream') {
        setStreamingText('');
      } else if (ev.type === 'delta') {
        setStreamingText((prev) => prev + (ev.chunk || ''));
      } else if (ev.type === 'done') {
        setStreamingText('');
        setToolSteps([]);
        setPendingPermissions([]);
        setActiveRequestId('');
        if (ev.message) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === ev.message.id)) return prev;
            return [...prev, ev.message];
          });
        }
      } else if (ev.type === 'error') {
        setStreamingText('');
        setToolSteps([]);
        setPendingPermissions([]);
        setActiveRequestId('');
        setErrorMsg(ev.error || 'Gagal menghubungi AI.');
      }
    });
    return unsub;
  }, [chatKey]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText, toolSteps, pendingPermissions, open]);

  const sendPrompt = useCallback(
    async (
      customText,
      { captureOverride = null, attachedPathOverride = '', includeOptimizer = false, overrideHintLevel = null, documentMode = '' } = {}
    ) => {
      const promptText = String(customText ?? input).trim();
      const activeAttachment = captureOverride || attachment;
      const activeAttachedPath = String(attachedPathOverride || attachedPath || '').trim();
      if (!promptText && !activeAttachment && !activeAttachedPath) return;
      if (activeRequestId) return;

      const reqId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const optimisticUser = {
        id: `user-${Date.now()}`,
        requestId: reqId,
        role: 'user',
        content:
          promptText ||
          (activeAttachedPath
            ? `Pindai dan konfigurasikan game dari: ${activeAttachedPath}`
            : 'Analisis tangkapan layar ini dan bantu saya.'),
        proposals: [],
        hasScreenCapture: Boolean(activeAttachment?.base64),
        createdAt: new Date().toISOString(),
      };

      setErrorMsg('');
      setMessages((prev) => [...prev, optimisticUser]);
      setStreamingText('');
      setToolSteps([]);
      setActiveRequestId(reqId);
      if (customText === undefined) setInput('');
      setAttachment(null);
      setAttachedPath('');

      try {
        const res = await window.api.aiSendMessage({
          requestId: reqId,
          gameId: focusGame?.id || '',
          prompt: optimisticUser.content,
          imageBase64: activeAttachment?.base64 || '',
          attachedPath: activeAttachedPath,
          spoilerFree,
          hintLevel: overrideHintLevel ?? hintLevel,
          includeOptimizer,
          documentMode,
        });

        if (res && !res.ok && res.error) {
          setStreamingText('');
          setToolSteps([]);
          setActiveRequestId('');
          setErrorMsg(res.error);
        } else if (res?.ok && Array.isArray(res.messages)) {
          setStreamingText('');
          setToolSteps([]);
          setActiveRequestId('');
          setMessages(res.messages);
        }
      } catch (err) {
        setStreamingText('');
        setToolSteps([]);
        setActiveRequestId('');
        setErrorMsg(err?.message || 'Gagal menghubungi AI.');
      }
    },
    [input, attachment, attachedPath, activeRequestId, focusGame?.id, spoilerFree, hintLevel]
  );

  useEffect(() => {
    if (!open) return;
    if (initialCapture?.base64 && initialPrompt) {
      const cap = initialCapture;
      const p = initialPrompt;
      const docMode = initialDocumentMode || '';
      onConsumeInitial?.();
      sendPrompt(p, { captureOverride: cap, includeOptimizer: false, documentMode: docMode });
    } else if (initialCapture?.base64) {
      setAttachment(initialCapture);
      onConsumeInitial?.();
    } else if (initialPrompt) {
      const p = initialPrompt;
      const docMode = initialDocumentMode || '';
      onConsumeInitial?.();
      sendPrompt(p, { includeOptimizer: !docMode, documentMode: docMode });
    }
  }, [open, initialCapture, initialPrompt, initialDocumentMode, onConsumeInitial, sendPrompt]);

  const handleCaptureScreen = async () => {
    const cap = await window.api.aiCaptureScreen();
    if (cap?.ok) {
      setAttachment(cap);
    } else {
      onToast?.(cap?.error || 'Gagal menangkap layar.', 'error');
    }
  };

  const handlePickGameFolder = async () => {
    const folder = await window.api.pickFolder();
    if (folder) {
      setAttachedPath(folder);
    }
  };

  const handlePickGameFile = async () => {
    const exe = await window.api.pickExecutable();
    if (exe) {
      setAttachedPath(exe);
    }
  };

  const handleToggleMic = () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      onToast?.('Input suara belum didukung di environment ini.', 'error');
      return;
    }
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'id-ID';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleApplyProposal = async (proposal, proposalKey) => {
    setApplyingKey(proposalKey);
    try {
      const res = await window.api.aiApplyAction({
        ...proposal,
        gameId: proposal.gameId || focusGame?.id || '',
      });
      if (res?.ok) {
        setAppliedKeys((prev) => new Set(prev).add(proposalKey));
        if (Array.isArray(res.games)) onGamesUpdated?.(res.games);
        onToast?.(res.message || 'Perubahan diterapkan.', 'success');
      } else {
        onToast?.(res?.error || 'Gagal menerapkan perubahan.', 'error');
      }
    } finally {
      setApplyingKey('');
    }
  };

  const quickChips = useMemo(() => {
    if (focusGame) {
      const isPersonaGame = /\bpersona\s*(?:3|5)\b/i.test(focusGame.name || '');
      const personaChips = isPersonaGame
        ? [
            {
              label: 'Fusion Terbaik (Dari Layar)',
              action: async () => {
                const cap = await window.api.aiCaptureScreen();
                if (!cap?.ok) {
                  onToast?.(cap?.error || 'Gagal menangkap layar.', 'error');
                  return;
                }
                sendPrompt(
                  `Baca daftar Persona yang saya miliki dan level saya dari layar ini, lalu WAJIB hitung memakai tool persona_best_fusions untuk memberi rekomendasi fusion terbaik secara singkat & tepat.`,
                  { captureOverride: cap }
                );
              },
            },
            {
              label: 'Cek Weakness Boss',
              action: async () => {
                const cap = await window.api.aiCaptureScreen();
                sendPrompt(
                  `Cek nama boss atau Shadow di layar ini (atau yang saya hadapi di "${focusGame.name}"), panggil tool persona_enemy_lookup, dan sebutkan weakness + tips singkatnya.`,
                  { captureOverride: cap?.ok ? cap : null }
                );
              },
            },
          ]
        : [];

      return [
        ...personaChips,
        {
          label: 'Atur File & Config',
          action: () =>
            sendPrompt(
              `Pindai folder "${focusGame.name}" memakai tool scan_game_files, verifikasi apakah file executable (.exe), installDir, processName, launchArgs, dan file config (.ini/.json) sudah tepat, lalu usulkan configure_game dan patch_config jika perlu.`,
              { includeOptimizer: true }
            ),
        },
        {
          label: 'Optimasi PC-ku',
          action: () =>
            sendPrompt(
              `Analisa kecocokan PC saya untuk "${focusGame.name}", berikan target resolusi/FPS terbaik dan usulkan setting grafis + launch arguments jika perlu.`,
              { includeOptimizer: true }
            ),
        },
        {
          label: 'Terjemahkan Layar',
          action: async () => {
            const cap = await window.api.aiCaptureScreen();
            if (!cap?.ok) {
              onToast?.(cap?.error || 'Gagal menangkap layar.', 'error');
              return;
            }
            sendPrompt(TRANSLATE_SCREEN_PROMPT, { captureOverride: cap, includeOptimizer: false });
          },
        },
        {
          label: 'Baca Buku/Surat Lengkap',
          action: async () => {
            const cap = await window.api.aiCaptureScreen();
            if (!cap?.ok) {
              onToast?.(cap?.error || 'Gagal menangkap layar.', 'error');
              return;
            }
            sendPrompt(BOOK_TRANSLATE_PROMPT, {
              captureOverride: cap,
              includeOptimizer: false,
              documentMode: 'full_document',
            });
          },
        },
        {
          label: 'Checklist HUD',
          action: () =>
            sendPrompt(
              `Buatkan checklist ringkas (maksimal 6 langkah praktis) untuk tujuan atau persiapan boss/quest saya saat ini di "${focusGame.name}", dan sertakan blok gc-action add_checklist_items agar saya bisa langsung pin ke Pinned HUD.`,
              { includeOptimizer: false }
            ),
        },
        {
          label: 'Lihat Layar & Bantu',
          action: async () => {
            const cap = await window.api.aiCaptureScreen();
            if (!cap?.ok) {
              onToast?.(cap?.error || 'Gagal menangkap layar.', 'error');
              return;
            }
            sendPrompt(
              `Lihat tangkapan layar "${focusGame.name}" ini. Jika sedang di menu setting grafis, bantu atur sesuai PC saya. Jika sedang gameplay/puzzle/boss, beri petunjuk.`,
              { captureOverride: cap, includeOptimizer: true }
            );
          },
        },
        {
          label: 'Bisa Jalan di PC?',
          action: () =>
            sendPrompt(`Estimasi performa "${focusGame.name}" di PC saya dan apa bottleneck utamanya.`, {
              includeOptimizer: true,
            }),
        },
        {
          label: 'Atasi Stutter / Crash',
          action: () =>
            sendPrompt(
              `Bantu diagnosa penyebab stutter, FPS drop, crash, atau tracking playtime untuk "${focusGame.name}" di PC saya.`,
              { includeOptimizer: true }
            ),
        },
      ];
    }
    return [
      ...(!embedded && !isMobileRemote
        ? [
            {
              label: 'Konfigurasi dari Folder',
              action: async () => {
                const folder = await window.api.pickFolder();
                if (!folder) return;
                sendPrompt(
                  `Pindai semua kandidat file game (.exe, ROM, dan config) di folder "${folder}" dengan scan_game_files, lalu pilihkan file game utama yang tepat dan usulkan add_game (atau configure_game jika sudah ada di library).`,
                  { attachedPathOverride: folder }
                );
              },
            },
          ]
        : []),
      {
        label: 'Terjemahkan Layar',
        action: async () => {
          const cap = await window.api.aiCaptureScreen();
          if (!cap?.ok) {
            onToast?.(cap?.error || 'Gagal menangkap layar.', 'error');
            return;
          }
          sendPrompt(TRANSLATE_SCREEN_PROMPT, { captureOverride: cap, includeOptimizer: false });
        },
      },
      {
        label: 'Baca Buku/Surat Lengkap',
        action: async () => {
          const cap = await window.api.aiCaptureScreen();
          if (!cap?.ok) {
            onToast?.(cap?.error || 'Gagal menangkap layar.', 'error');
            return;
          }
          sendPrompt(BOOK_TRANSLATE_PROMPT, {
            captureOverride: cap,
            includeOptimizer: false,
            documentMode: 'full_document',
          });
        },
      },
      {
        label: 'Pilihkan Game 30 Menit',
        action: () => sendPrompt('Pilihkan 3 game dari library saya yang seru dan santai dimainkan 30 menit.'),
      },
      {
        label: 'Cek Kemampuan PC',
        action: () => sendPrompt('Ringkas kemampuan gaming PC saya sekarang beserta game terberat apa yang cocok.'),
      },
      {
        label: 'Backlog Belum Dimainkan',
        action: () => sendPrompt('Lihat backlog game saya yang playtimenya masih 0 menit dan pilihkan mana yang terbaik untuk dimulai.'),
      },
    ];
  }, [focusGame, embedded, isMobileRemote, sendPrompt, onToast]);

  const showSpeechButton =
    !isMobileRemote || Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const panelContent = (
    <aside
      style={{
        backgroundImage:
          'radial-gradient(circle at 90% 8%, rgba(136, 76, 250, 0.18), transparent 48%), radial-gradient(rgba(136, 76, 250, 0.11) 1.1px, transparent 1.1px)',
        backgroundSize: '100% 100%, 16px 16px',
      }}
      className={
        embedded
          ? 'w-full h-full min-w-0 overflow-hidden bg-[#061402]/96 backdrop-blur-2xl flex flex-col'
          : 'relative z-10 w-full max-w-md h-full border-l border-[#884CFA]/55 bg-[#061402]/96 backdrop-blur-2xl flex flex-col shadow-2xl'
      }
    >
            {/* Header */}
            <div className="px-4 py-3.5 border-b border-white/10 bg-[#071801]/75 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={logoSubHead}
                    alt="AI"
                    className="w-7 h-7 object-contain shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.65)]"
                  />
                  <div className="min-w-0">
                    <h2 className="unr-tech text-[13px] text-white truncate">AI COMPANION // BEDAH</h2>
                    <div className="text-[11px] text-[#DCEBD2]/65 truncate">
                      {activeGame
                        ? `Aktif: ${activeGame.name}`
                        : selectedGame
                          ? `Fokus: ${selectedGame.name}`
                          : 'Mode Library & Hardware PC'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {focusGame && onOpenOptimizer && !isMobileRemote && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenOptimizer(focusGame);
                      }}
                      className="p-1.5 rounded-lg text-[#D8FF3D] hover:bg-white/10 transition"
                      title="Optimasi PC & File Config"
                    >
                      <CpuIcon className="w-4 h-4" />
                    </button>
                  )}
                  {!embedded && !isMobileRemote && onOpenSettingsMobile && (
                    <button
                      type="button"
                      onClick={() => onOpenSettingsMobile()}
                      className="p-1.5 rounded-lg text-[#D8FF3D]/85 hover:text-[#D8FF3D] hover:bg-white/10 transition"
                      title="Mobile Companion (Wi-Fi)"
                    >
                      <SmartphoneIcon className="w-4 h-4" />
                    </button>
                  )}
                  {!isMobileRemote && (
                    <button
                      type="button"
                      onClick={() => onOpenSettingsAi?.()}
                      className="p-1.5 rounded-lg text-[#DCEBD2]/75 hover:text-white hover:bg-white/10 transition"
                      title="Pengaturan Provider & Model AI"
                    >
                      <SettingsIcon className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      await window.api.aiClearChat(chatKey);
                      setMessages([]);
                      setPendingPermissions([]);
                      setErrorMsg('');
                    }}
                    className="p-1.5 rounded-lg text-[#DCEBD2]/75 hover:text-[#FF3B3B] hover:bg-white/10 transition"
                    title="Bersihkan Riwayat Chat"
                  >
                    <TrashIcon className="w-4 h-4" />
                  </button>
                  {!isMobileRemote && onClose && (
                    <button
                      type="button"
                      onClick={onClose}
                      className="p-1.5 rounded-lg text-[#DCEBD2]/75 hover:text-white hover:bg-white/10 transition"
                      aria-label="Tutup AI Companion"
                    >
                      <CloseIcon className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Anti-Spoiler & Hint Level Bar */}
              <div className="flex items-center justify-between gap-2 text-[11px] flex-wrap">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#DCEBD2]/80">
                  <input
                    type="checkbox"
                    checked={spoilerFree}
                    onChange={(e) => setSpoilerFree(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#D8FF3D]"
                  />
                  Anti-Spoiler
                </label>

                {spoilerFree && (
                  <div className="flex rounded-lg bg-[#041000]/80 p-0.5 border border-[#FFB020]/40">
                    {[
                      { id: 1, label: 'Hint 1' },
                      { id: 2, label: 'Hint 2' },
                      { id: 3, label: 'Full' },
                    ].map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() => setHintLevel(lvl.id)}
                        className={`px-2 py-0.5 rounded-md font-semibold transition ${
                          hintLevel === lvl.id ? 'bg-[#FFB020] text-[#071801]' : 'text-[#DCEBD2]/65 hover:text-white'
                        }`}
                      >
                        {lvl.label}
                      </button>
                    ))}
                  </div>
                )}

                {settings?.aiProtocol === 'acp' && (
                  <button
                    type="button"
                    onClick={() => {
                      const idx = acpPermCycleOrder.indexOf(acpPermMode);
                      const nextMode = acpPermCycleOrder[(idx + 1) % acpPermCycleOrder.length];
                      handleChangeAcpPermMode(nextMode);
                    }}
                    title={currentAcpPermMeta.title}
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold transition ${currentAcpPermMeta.className}`}
                  >
                    {currentAcpPermMeta.label}
                  </button>
                )}

                <span className="px-2 py-0.5 rounded-[5px] bg-[#12340A] border border-[#884CFA]/75 unr-kicker text-[6.5px] text-[#D7C2FF] truncate max-w-32" title={settings?.aiModel || (settings?.aiProtocol === 'acp' ? 'Antigravity ACP' : '')}>
                  {settings?.aiModel || (settings?.aiProtocol === 'acp' ? 'ACP' : 'BELUM DISET')}
                </span>
              </div>
            </div>

            {/* Quick Prompt Chips */}
            <div className="px-4 py-2.5 border-b border-white/8 bg-[#0D2405]/45 flex gap-1.5 overflow-x-auto no-scrollbar">
              {quickChips.map((chip, idx) => (
                <button
                  key={chip.label}
                  type="button"
                  disabled={Boolean(activeRequestId)}
                  onClick={chip.action}
                  className={`px-2.5 py-1 rounded-[7px] border text-[11px] font-semibold whitespace-nowrap shrink-0 transition disabled:opacity-50 ${
                    idx === 0
                      ? 'bg-[#12340A]/85 border-[#D8FF3D]/65 text-[#D8FF3D] hover:bg-[#173B0D]'
                      : 'bg-[#12340A]/75 border-white/10 text-[#DCEBD2] hover:border-[#D8FF3D]/50'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-3">
              {messages.length === 0 && !streamingText && (
                <div className="p-4 rounded-[10px] bg-[#0D2405]/75 border border-white/10 border-l-[3px] border-l-[#884CFA] text-xs text-[#DCEBD2] space-y-2">
                  <div className="unr-kicker text-[7.5px] text-[#C7A6FF]">
                    // SIAP MEMBEDAH GAME &amp; PC
                  </div>
                  <p className="text-[12px] text-[#DCEBD2]/80 leading-relaxed">
                    Tekan pintasan <code className="text-[#D8FF3D] font-bold">Ctrl+Shift+A</code> kapan saja saat bermain untuk menangkap layar dan bertanya langsung tanpa spoiler.
                  </p>
                  {!(settings?.aiApiKey || settings?.hasAiApiKey) && settings?.aiProtocol !== 'ollama' && settings?.aiProvider !== 'lmstudio' && settings?.aiProtocol !== 'acp' && !isMobileRemote && (
                    <button
                      type="button"
                      onClick={() => onOpenSettingsAi?.()}
                      className="mt-1 px-3 py-1.5 rounded-lg bg-[#D8FF3D] hover:bg-[#E4FF75] text-[11px] font-extrabold text-[#071801]"
                    >
                      Atur API Key / URL Provider AI
                    </button>
                  )}
                </div>
              )}

              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={msg.id} className={`flex flex-col min-w-0 ${isUser ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[92%] min-w-0 overflow-hidden break-words [overflow-wrap:anywhere] px-3.5 py-2.5 ${
                        isUser
                          ? 'rounded-xl rounded-br-sm bg-[#12340A]/90 border border-white/12 text-white text-xs'
                          : 'rounded-r-[10px] border-l-[3px] border-l-[#884CFA] bg-[#0D2405]/78 text-[#DCEBD2] w-full'
                      }`}
                    >
                      {isUser ? (
                        <div className="space-y-1 min-w-0">
                          {msg.hasScreenCapture && (
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#071801]/70 text-[#D8FF3D] text-[10px]">
                              <CameraIcon className="w-3 h-3" />
                              Layar Dilampirkan
                            </div>
                          )}
                          <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{msg.content}</p>
                        </div>
                      ) : (
                        <>
                          <FormattedAiText text={msg.content} />
                          {(msg.proposals || []).map((prop, pIdx) => (
                            <ProposalCard
                              key={`${msg.id}-${pIdx}`}
                              proposal={prop}
                              proposalKey={`${msg.id}-${pIdx}`}
                              appliedKeys={appliedKeys}
                              applyingKey={applyingKey}
                              games={games}
                              embedded={embedded}
                              onApply={handleApplyProposal}
                              onLaunchGame={onLaunchGame}
                              onSelectDetail={onSelectDetail}
                            />
                          ))}
                          {msg.loreEntry && (
                            <div className="mt-2.5 pt-2 border-t border-white/10 flex items-center justify-between gap-2 flex-wrap">
                              <span className="text-[10.5px] font-semibold text-emerald-300">
                                Tersimpan di Arsip Bacaan ✓
                              </span>
                              <button
                                type="button"
                                onClick={() => setReaderLoreEntry(msg.loreEntry)}
                                className="px-2.5 py-1 rounded-lg bg-[#884CFA]/25 hover:bg-[#884CFA]/40 border border-[#884CFA]/55 text-[10.5px] font-bold text-[#E8DCFF] transition"
                              >
                                Buka Mode Baca
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {toolSteps.length > 0 && (
                <div className="space-y-1 border-l-[3px] border-[#D8FF3D] bg-[#071801]/82 rounded-r-md px-2.5 py-1.5">
                  {toolSteps.map((st, idx) => (
                    <div key={st.id || idx} className="unr-terminal text-[17px] leading-tight text-[#D8FF3D] flex items-center gap-1.5">
                      <span className={st.status === 'running' ? 'animate-spin' : ''}>
                        {st.status === 'done' ? '✓' : st.status === 'error' ? '!' : '◌'}
                      </span>
                      <span className="truncate">{st.label}</span>
                    </div>
                  ))}
                </div>
              )}

              {pendingPermissions.map((perm) => (
                <div
                  key={perm.permissionId}
                  className="p-3 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/35 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-[#FCD34D]">
                        Izin Eksekusi Tool Antigravity (ACP)
                      </div>
                      <div className="text-xs text-[#F3F5F9] font-medium mt-0.5 break-words">
                        {perm.toolCall?.title || 'Agent meminta izin menjalankan tool.'}
                      </div>
                      {perm.toolCall?.kind && (
                        <div className="text-[10px] font-mono text-[#CBD5E1] mt-0.5">
                          Jenis: {perm.toolCall.kind}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(() => {
                      const autoAllowOpt =
                        (perm.options || []).find((o) => o && o.kind === 'allow_always') ||
                        (perm.options || []).find((o) => o && !String(o.kind || '').startsWith('reject'));
                      if (!autoAllowOpt) return null;
                      return (
                        <button
                          type="button"
                          onClick={async () => {
                            setPendingPermissions([]);
                            setAcpPermMode('auto-allow');
                            const res = await window.api.aiRespondPermission({
                              permissionId: perm.permissionId,
                              optionId: autoAllowOpt.optionId,
                              rememberMode: 'auto-allow',
                            });
                            if (res?.settings) {
                              onSettingsUpdated?.(res.settings);
                            }
                            onToast?.('Mode Auto-Izinkan Semua aktif — tidak perlu klik Allow lagi.', 'success');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition"
                        >
                          Izinkan &amp; Jangan Tanya Lagi
                        </button>
                      );
                    })()}
                    {(perm.options || []).map((opt) => {
                      const isReject = opt.kind === 'reject_once' || opt.kind === 'reject_always';
                      return (
                        <button
                          key={opt.optionId}
                          type="button"
                          onClick={() => {
                            setPendingPermissions((prev) =>
                              prev.filter((p) => p.permissionId !== perm.permissionId)
                            );
                            window.api.aiRespondPermission({
                              permissionId: perm.permissionId,
                              optionId: opt.optionId,
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition ${
                            isReject
                              ? 'bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/35 text-rose-200'
                              : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                          }`}
                        >
                          {opt.name || opt.optionId}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingPermissions((prev) =>
                          prev.filter((p) => p.permissionId !== perm.permissionId)
                        );
                        window.api.aiRespondPermission({
                          permissionId: perm.permissionId,
                          cancelled: true,
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-[11px] font-semibold text-[#E2E8F0] transition"
                    >
                      Batalkan
                    </button>
                  </div>
                </div>
              ))}

              {streamingText && (
                <div className="max-w-[92%] w-full min-w-0 overflow-hidden break-words [overflow-wrap:anywhere] rounded-2xl px-3.5 py-2.5 bg-white/6 border border-[#60A5FA]/35">
                  <FormattedAiText text={streamingText} />
                </div>
              )}

              {activeRequestId && !streamingText && toolSteps.length === 0 && (
                <div className="text-[11px] text-[#8B98B0] animate-pulse px-1">AI sedang berpikir...</div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2 min-w-0">
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">{errorMsg}</span>
                  <button
                    type="button"
                    onClick={() => onOpenSettingsAi?.()}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 text-[11px] font-semibold shrink-0"
                  >
                    Cek AI
                  </button>
                </div>
              )}

              <div ref={listEndRef} />
            </div>

            {/* Composer */}
            <div className="p-3.5 border-t border-white/10 bg-[#041000]/90 space-y-2.5">
              {attachment?.dataUrl && (
                <div className="flex items-center gap-2.5 p-2 rounded-xl bg-white/5 border border-white/12">
                  <img
                    src={attachment.dataUrl}
                    alt="Tangkapan layar"
                    className="w-16 h-10 object-cover rounded-lg border border-white/10"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-semibold text-[#F3F5F9]">Tangkapan Layar Siap</div>
                    <div className="text-[10px] text-[#8B98B0]">
                      {attachment.width}×{attachment.height}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    className="p-1 rounded-lg text-[#8B98B0] hover:text-white hover:bg-white/10"
                    aria-label="Hapus lampiran"
                  >
                    <CloseIcon className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {attachedPath && (
                <div className="flex items-center gap-2 p-2 rounded-xl bg-white/5 border border-white/12">
                  <FolderIcon className="w-4 h-4 text-[#93C5FD] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-semibold text-[#F3F5F9]">Folder / File Game Terlampir</div>
                    <div className="text-[10px] font-mono text-[#8B98B0] truncate" title={attachedPath}>
                      {attachedPath}
                    </div>
                  </div>
                  {!embedded && !isMobileRemote && (
                    <button
                      type="button"
                      onClick={handlePickGameFile}
                      className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/18 text-[10px] font-semibold text-[#E2E8F0] shrink-0"
                      title="Pilih file .exe langsung"
                    >
                      Pilih .exe
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAttachedPath('')}
                    className="p-1 rounded-lg text-[#8B98B0] hover:text-white hover:bg-white/10 shrink-0"
                    aria-label="Hapus path terlampir"
                  >
                    <CloseIcon className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-end gap-2">
                {!embedded && !isMobileRemote && (
                  <button
                    type="button"
                    onClick={handlePickGameFolder}
                    title="Lampirkan Folder Game untuk dikonfigurasi AI"
                    className="p-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-[#93C5FD] transition shrink-0"
                  >
                    <FolderIcon className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCaptureScreen}
                  title="Lihat Layar PC"
                  className={
                    isMobileRemote
                      ? 'inline-flex items-center gap-1.5 px-2.5 py-2.5 rounded-xl bg-[#12340A] hover:bg-[#173B0D] border border-[#D8FF3D]/40 text-[#D8FF3D] text-[11px] font-semibold transition shrink-0'
                      : 'p-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-[#93C5FD] transition shrink-0'
                  }
                >
                  <CameraIcon className="w-4 h-4" />
                  {isMobileRemote && <span>Layar PC</span>}
                </button>
                {showSpeechButton && (
                  <button
                    type="button"
                    onClick={handleToggleMic}
                    title="Input Suara Bahasa Indonesia"
                    className={`p-2.5 rounded-xl border transition shrink-0 ${
                      listening
                        ? 'bg-rose-500/25 border-rose-500/50 text-rose-200 animate-pulse'
                        : 'bg-white/8 hover:bg-white/14 border-white/12 text-[#A6B0C3]'
                    }`}
                  >
                    <MicIcon className="w-4 h-4" />
                  </button>
                )}
                <textarea
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendPrompt();
                    }
                  }}
                  placeholder={focusGame ? `Tanya soal ${focusGame.name}...` : 'Tanya soal game atau PC Anda...'}
                  className="flex-1 px-3 py-2 rounded-[9px] bg-[#0D2405]/80 border border-white/12 text-xs text-white placeholder-[#DCEBD2]/45 focus:outline-none focus:border-[#D8FF3D] resize-none"
                />
                {activeRequestId ? (
                  <button
                    type="button"
                    onClick={() => window.api.aiAbort(activeRequestId)}
                    className="px-3 py-2.5 rounded-[9px] bg-[#FF3B3B] hover:bg-[#DC2626] text-xs font-bold text-white shrink-0"
                  >
                    Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => sendPrompt()}
                    disabled={!input.trim() && !attachment && !attachedPath}
                    className="p-2.5 rounded-[9px] bg-[#D8FF3D] hover:bg-[#E4FF75] disabled:opacity-45 text-[#071801] transition shrink-0"
                    aria-label="Kirim"
                  >
                    <SendIcon className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
    </aside>
  );

  if (embedded) {
    return open ? (
      <>
        {panelContent}
        <LoreReaderModal entry={readerLoreEntry} onClose={() => setReaderLoreEntry(null)} />
      </>
    ) : null;
  }

  return (
    <>
      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-[80] flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={onClose}
              className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            />

            <motion.div
              initial={{ x: '100%', opacity: 0.7 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: '100%', opacity: 0.7 }}
              transition={{ type: 'spring', stiffness: 320, damping: 32 }}
              className="relative z-10 w-full max-w-md h-full flex"
            >
              {panelContent}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      <LoreReaderModal entry={readerLoreEntry} onClose={() => setReaderLoreEntry(null)} />
    </>
  );
}
