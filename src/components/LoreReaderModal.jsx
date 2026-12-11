import { useEffect, useState } from 'react';
import { CloseIcon, NoteIcon } from './Icons.jsx';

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

function LoreFormattedContent({ content = '' }) {
  const lines = String(content || '').split(/\r?\n/);
  const blocks = [];
  let inSummaryBox = false;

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
          className={`flex items-start gap-2 text-[13.5px] leading-relaxed ${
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
        className={`text-[14px] leading-[1.75] ${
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

  useEffect(() => {
    if (!entry) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [entry, onClose]);

  if (!entry) return null;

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
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[86vh] rounded-[12px] bg-[#061402] border border-[#D8FF3D]/45 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 bg-[#0D2405]/85 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#884CFA]/20 border border-[#884CFA]/55 flex items-center justify-center text-[#C7A6FF] shrink-0">
              <NoteIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="unr-kicker text-[7px] text-[#C7A6FF]">
                // MODE BACA ARSIP LORE {entry.gameName ? `· ${entry.gameName.toUpperCase()}` : ''}
              </div>
              <h2 className="text-sm font-bold text-white truncate">{entry.title}</h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="px-2.5 py-1 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 text-[11px] font-semibold text-[#DCEBD2] transition"
            >
              {copied ? 'Disalin ✓' : 'Salin'}
            </button>
            {entry.sourceUrl && (
              <button
                type="button"
                onClick={() => window.api?.openExternalUrl?.(entry.sourceUrl)}
                className="px-2.5 py-1 rounded-lg bg-[#884CFA]/20 hover:bg-[#884CFA]/35 border border-[#884CFA]/50 text-[11px] font-semibold text-[#E8DCFF] transition"
                title={entry.sourceUrl}
              >
                Sumber Wiki
              </button>
            )}
            {onDelete && (
              <button
                type="button"
                onClick={() => onDelete(entry)}
                className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-400/40 text-[11px] font-semibold text-rose-200 transition"
              >
                Hapus
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup pembaca lore"
              className="p-1.5 rounded-lg text-[#DCEBD2]/70 hover:text-white hover:bg-white/10 transition"
            >
              <CloseIcon className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 bg-[#071801]/95">
          <LoreFormattedContent content={entry.content} />
        </div>
      </div>
    </div>
  );
}
