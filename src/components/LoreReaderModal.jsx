import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { CloseIcon, NoteIcon, SmartphoneIcon } from './Icons.jsx';

function renderInlineText(text = '') {
  const parts = String(text || '').split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-black/50 text-[#D8FF3D] font-mono text-[0.9em]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length >= 4) {
      return (
        <strong key={idx} className="font-bold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return part;
  });
}

function LoreFormattedContent({ content = '', size = 'base', mono = false }) {
  const lines = String(content || '').split(/\r?\n/);
  const blocks = [];
  let inSummaryBox = false;
  const textSizeClass =
    size === 'sm' ? 'text-[12.5px] leading-[1.65]' : size === 'lg' ? 'text-[16px] leading-[1.82]' : 'text-[14px] leading-[1.75]';
  const fontClass = mono ? 'unr-terminal text-[18px] leading-[1.45]' : textSizeClass;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      blocks.push(<div key={`sp-${i}`} className="h-2.5" />);
      continue;
    }

    if (/^##\s*Inti\s*&?\s*Petunjuk\s*Penting/i.test(trimmed)) {
      inSummaryBox = true;
      blocks.push(
        <div
          key={`sum-hdr-${i}`}
          className="mt-5 mb-2 pt-3 border-t border-[#D8FF3D]/30 unr-kicker text-[8.5px] text-[#D8FF3D]"
        >
          // INTI &amp; PETUNJUK PENTING (ANTI-SPOILER)
        </div>
      );
      continue;
    }

    const h1 = trimmed.match(/^#\s+(.+)$/);
    if (h1) {
      blocks.push(
        <h3 key={`h1-${i}`} className="text-lg font-extrabold text-[#D8FF3D] mt-2 mb-1">
          {h1[1].replace(/\*\*/g, '')}
        </h3>
      );
      continue;
    }

    const h2 = trimmed.match(/^#{2,4}\s+(.+)$/);
    if (h2) {
      blocks.push(
        <h4 key={`h2-${i}`} className="text-sm font-bold text-[#C7A6FF] mt-4 mb-1">
          {h2[1].replace(/\*\*/g, '')}
        </h4>
      );
      continue;
    }

    const bullet = trimmed.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
    if (bullet) {
      blocks.push(
        <div
          key={`li-${i}`}
          className={`flex items-start gap-2 ${fontClass} ${
            inSummaryBox ? 'text-[#F1FFE0]' : 'text-[#DCEBD2]'
          }`}
        >
          <span className="text-[#D8FF3D] font-bold shrink-0">›</span>
          <span>{renderInlineText(bullet[1])}</span>
        </div>
      );
      continue;
    }

    blocks.push(
      <p
        key={`p-${i}`}
        className={`${fontClass} ${
          inSummaryBox ? 'text-[#F1FFE0] font-medium' : 'text-[#DCEBD2]'
        }`}
      >
        {renderInlineText(line)}
      </p>
    );
  }

  return <div className="space-y-1">{blocks}</div>;
}

export function LoreReaderModal({ entry, onClose, onDelete }) {
  const [copied, setCopied] = useState(false);
  const [fontScale, setFontScale] = useState('base'); // 'sm' | 'base' | 'lg'
  const [monoFont, setMonoFont] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [mobileStatus, setMobileStatus] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [enablingMobile, setEnablingMobile] = useState(false);

  const loadQrState = useCallback(async () => {
    if (!entry || !window.api?.mobileGetStatus) return;
    try {
      const st = await window.api.mobileGetStatus();
      setMobileStatus(st || null);
      if (st?.running && st?.recommendedUrl) {
        const targetUrl = `${st.recommendedUrl}&tab=lore&gameId=${encodeURIComponent(
          entry.gameId || 'global'
        )}&loreId=${encodeURIComponent(entry.id || '')}`;
        const url = await QRCode.toDataURL(targetUrl, {
          width: 176,
          margin: 1,
          color: { dark: '#071801', light: '#D8FF3D' },
        });
        setQrDataUrl(url);
      } else {
        setQrDataUrl('');
      }
    } catch {
      setQrDataUrl('');
    }
  }, [entry]);

  useEffect(() => {
    setQrOpen(false);
    setQrDataUrl('');
  }, [entry?.id]);

  useEffect(() => {
    if (!qrOpen) return;
    loadQrState();
  }, [qrOpen, loadQrState]);

  useEffect(() => {
    if (!entry) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (qrOpen) setQrOpen(false);
        else onClose?.();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [entry, qrOpen, onClose]);

  if (!entry) return null;

  const captureSrc = entry.imageDataUrl || entry.captureUrl || entry.screenshotUrl || '';

  const handleCopy = async () => {
    try {
      await window.navigator?.clipboard?.writeText(entry.content || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/72 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        data-modal-root="lore-reader"
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`unr-modal-panel relative w-full ${
          captureSrc ? 'max-w-5xl' : 'max-w-2xl'
        } max-h-[86vh] flex flex-col overflow-hidden`}
      >
        {/* Header */}
        <div className="unr-modal-header px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#884CFA]/20 border border-[#884CFA]/55 flex items-center justify-center text-[#C7A6FF] shrink-0">
              <NoteIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="unr-kicker text-[7px] text-[#C7A6FF]">
                ARSIP LORE {entry.gameName ? `· ${entry.gameName.toUpperCase()}` : ''}
              </div>
              <h2 className="text-sm font-bold text-white truncate">{entry.title}</h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0 relative">
            {/* Reader Typography Controls */}
            <div className="flex items-center rounded-lg unr-modal-surface p-0.5">
              <button
                type="button"
                data-nav-item="true"
                onClick={() => setFontScale((s) => (s === 'lg' ? 'base' : 'sm'))}
                className="gb-focus px-2 py-0.5 rounded text-[11px] font-bold text-[#DCEBD2] hover:text-[var(--theme-accent)]"
                title="Perkecil Teks"
              >
                A-
              </button>
              <button
                type="button"
                data-nav-item="true"
                onClick={() => setFontScale((s) => (s === 'sm' ? 'base' : 'lg'))}
                className="gb-focus px-2 py-0.5 rounded text-[11px] font-bold text-[#DCEBD2] hover:text-[var(--theme-accent)]"
                title="Perbesar Teks"
              >
                A+
              </button>
              <button
                type="button"
                data-nav-item="true"
                onClick={() => setMonoFont((m) => !m)}
                className={`gb-focus px-2 py-0.5 rounded text-[10px] font-bold ${
                  monoFont ? 'bg-[var(--theme-accent)] text-[var(--theme-on-accent)]' : 'text-[#DCEBD2]/75 hover:text-white'
                }`}
                title="Ganti Sans / Terminal"
              >
                {monoFont ? 'TERM' : 'SANS'}
              </button>
            </div>

            {window.api?.mobileGetStatus && (
              <button
                type="button"
                data-nav-item="true"
                onClick={() => setQrOpen((o) => !o)}
                className={`gb-focus inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${
                  qrOpen
                    ? 'bg-[var(--theme-accent)] border-[var(--theme-accent)] text-[var(--theme-on-accent)]'
                    : 'unr-modal-surface text-[var(--theme-accent)] hover:border-[var(--theme-accent)]'
                }`}
              >
                <SmartphoneIcon className="w-3.5 h-3.5" />
                Baca di HP
              </button>
            )}

            <button
              type="button"
              data-nav-item="true"
              onClick={handleCopy}
              className="gb-focus px-2.5 py-1 rounded-lg unr-modal-surface hover:border-white/25 text-[11px] font-semibold text-[#DCEBD2] transition"
            >
              {copied ? 'Disalin ✓' : 'Salin'}
            </button>
            {entry.sourceUrl && (
              <button
                type="button"
                data-nav-item="true"
                onClick={() => window.api?.openExternalUrl?.(entry.sourceUrl)}
                className="gb-focus px-2.5 py-1 rounded-lg bg-[#884CFA]/20 hover:bg-[#884CFA]/35 border border-[#884CFA]/50 text-[11px] font-semibold text-[#E8DCFF] transition"
                title={entry.sourceUrl}
              >
                Sumber Wiki
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                data-nav-item="true"
                onClick={() => onDelete(entry)}
                className="gb-focus px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-400/40 text-[11px] font-semibold text-rose-200 transition"
              >
                Hapus
              </button>
            )}
            <button
              type="button"
              data-nav-item="true"
              onClick={onClose}
              aria-label="Tutup pembaca lore"
              className="gb-focus w-8 h-8 rounded-lg flex items-center justify-center text-[#DCEBD2]/70 hover:text-[var(--theme-accent)] hover:bg-white/10 transition"
            >
              <CloseIcon className="w-4 h-4" />
            </button>

            {qrOpen && (
              <div className="unr-modal-panel absolute right-0 top-10 w-72 p-4 z-50 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="unr-kicker text-[7.5px] text-[#D8FF3D]">HANDOFF KE HP</span>
                  {mobileStatus?.pin && (
                    <span className="unr-terminal text-sm text-[#D8FF3D]">PIN: {mobileStatus.pin}</span>
                  )}
                </div>
                {mobileStatus?.running && qrDataUrl ? (
                  <>
                    <img src={qrDataUrl} alt="QR Baca di HP" className="w-40 h-40 mx-auto rounded-lg border border-[#D8FF3D]" />
                    <p className="text-[11px] text-[#DCEBD2]/75 text-center">
                      Scan QR dengan kamera HP untuk langsung membaca lore ini.
                    </p>
                  </>
                ) : (
                  <div className="space-y-2 text-center">
                    <p className="text-[11px] text-[#DCEBD2]/70">
                      Server Wi-Fi Companion belum menyala.
                    </p>
                    <button
                      type="button"
                      disabled={enablingMobile}
                      onClick={async () => {
                        if (!window.api?.mobileSetConfig) return;
                        setEnablingMobile(true);
                        try {
                          await window.api.mobileSetConfig({ enabled: true });
                          await loadQrState();
                        } finally {
                          setEnablingMobile(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#D8FF3D] text-[#071801] text-xs font-extrabold"
                    >
                      {enablingMobile ? 'Menyalakan...' : 'Aktifkan Server Wi-Fi'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Dual-Pane Body when original capture exists, otherwise Editorial Single-Pane */}
        <div className={`flex-1 min-h-0 ${captureSrc ? 'grid grid-cols-1 md:grid-cols-2' : 'flex flex-col'}`}>
          {captureSrc && (
            <div className="bg-[rgba(var(--theme-deep-rgb),0.75)] border-b md:border-b-0 md:border-r border-white/10 p-4 flex items-center justify-center overflow-auto">
              <img
                src={captureSrc}
                alt={`Cuplikan asli ${entry.title}`}
                className="max-w-full max-h-[64vh] rounded-lg object-contain border border-white/15"
              />
            </div>
          )}
          <div className="flex-1 overflow-y-auto px-6 py-5 bg-[rgba(var(--theme-bg-rgb),0.96)]">
            <LoreFormattedContent content={entry.content} size={fontScale} mono={monoFont} />
          </div>
        </div>
      </div>
    </div>
  );
}
