import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { GameCover } from './GameCover.jsx';
import { PlayIcon, SearchIcon } from './Icons.jsx';
import { formatPlaytime, sourceBadgeClasses, sourceDisplayName } from '../utils/format.js';

const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];

function matchQuickLetter(name = '', letter = '') {
  if (!letter) return true;
  const ch = String(name || '').trim().charAt(0).toUpperCase();
  if (letter === '#') return !/[A-Z]/.test(ch);
  return ch === letter;
}

export function CommandSearchModal({
  open,
  games,
  runningMap,
  initialLetter = '',
  onClose,
  onSelectDetail,
  onLaunch,
}) {
  const [query, setQuery] = useState('');
  const [activeLetter, setActiveLetter] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveLetter(initialLetter || '');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open, initialLetter]);

  const availableLetters = useMemo(() => {
    const set = new Set();
    for (const g of games) {
      const ch = String(g.name || '').trim().charAt(0).toUpperCase();
      set.add(/[A-Z]/.test(ch) ? ch : '#');
    }
    return set;
  }, [games]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = activeLetter
      ? games.filter((g) => matchQuickLetter(g.name, activeLetter))
      : games;

    if (!q && !activeLetter) {
      return [...base]
        .sort((a, b) => {
          const ta = a.lastPlayedAt ? new Date(a.lastPlayedAt).getTime() : 0;
          const tb = b.lastPlayedAt ? new Date(b.lastPlayedAt).getTime() : 0;
          return tb - ta;
        })
        .slice(0, 8);
    }

    if (!q && activeLetter) {
      return [...base]
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .slice(0, 14);
    }

    return base
      .filter((g) => {
        const inName = (g.name || '').toLowerCase().includes(q);
        const inGenre = (g.metadata?.genres || []).some((gr) => gr.toLowerCase().includes(q));
        const inTags = (g.tags || []).some((t) => t.toLowerCase().includes(q));
        const inSource = sourceDisplayName(g.source).toLowerCase().includes(q);
        return inName || inGenre || inTags || inSource;
      })
      .slice(0, 12);
  }, [games, query, activeLetter]);

  useEffect(() => {
    if (activeIdx >= results.length) {
      setActiveIdx(Math.max(0, results.length - 1));
    }
  }, [results.length, activeIdx]);

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && results[activeIdx]) {
      e.preventDefault();
      onSelectDetail(results[activeIdx].id);
      onClose();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-start justify-center pt-[10vh] px-4"
        >
          <motion.div
            initial={{ y: -16, scale: 0.97, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: -12, scale: 0.97, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="unr-modal-panel w-full max-w-2xl overflow-hidden"
          >
            <span className="unr-corner unr-corner--tl" />
            <span className="unr-corner unr-corner--tr" />
            <span className="unr-corner unr-corner--bl" />
            <span className="unr-corner unr-corner--br" />

            {/* Input Row */}
            <div className="flex items-center gap-3 px-5 py-3.5 border-b border-[#D8FF3D]/16 bg-[#041000]/75">
              <SearchIcon className="w-4 h-4 text-[#D8FF3D] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIdx(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Cari game, genre, sumber, atau #tag..."
                className="flex-1 bg-transparent text-sm text-white placeholder-[#DCEBD2]/45 focus:outline-none"
              />
              {activeLetter && (
                <button
                  type="button"
                  onClick={() => setActiveLetter('')}
                  className="px-2 py-0.5 rounded bg-[#884CFA]/25 border border-[#884CFA] text-[10px] font-bold text-[#D7C2FF]"
                >
                  Huruf: {activeLetter} ×
                </button>
              )}
              <kbd className="px-2 py-0.5 rounded bg-[#12340A] border border-[#D8FF3D]/45 unr-kicker text-[6.5px] text-[#D8FF3D]">
                ESC
              </kbd>
            </div>

            {/* A-Z Quick-Jump Letter Scrubber */}
            <div className="px-4 py-2 border-b border-white/10 bg-[#041000]/55 flex items-center gap-1 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => {
                  setActiveLetter('');
                  setActiveIdx(0);
                }}
                className={`px-2 h-6 rounded-[5px] unr-tech text-[10px] shrink-0 transition ${
                  !activeLetter
                    ? 'bg-[#D8FF3D] text-[#071801] font-bold'
                    : 'text-[#DCEBD2]/70 hover:text-white hover:bg-white/10'
                }`}
              >
                SEMUA
              </button>
              {LETTERS.map((ch) => {
                const has = availableLetters.has(ch);
                const active = activeLetter === ch;
                return (
                  <button
                    key={ch}
                    type="button"
                    disabled={!has}
                    onClick={() => {
                      setActiveLetter(active ? '' : ch);
                      setActiveIdx(0);
                    }}
                    className={`min-w-[22px] h-6 px-1 rounded-[5px] unr-tech text-[11px] shrink-0 transition ${
                      active
                        ? 'bg-[#D8FF3D] text-[#071801] shadow-[0_0_10px_rgba(216,255,61,0.45)]'
                        : has
                          ? 'text-[#DCEBD2]/85 hover:bg-[#12340A] hover:text-[#D8FF3D]'
                          : 'text-[#DCEBD2]/20 cursor-default'
                    }`}
                  >
                    {ch}
                  </button>
                );
              })}
            </div>

            {/* Results */}
            <div className="max-h-[50vh] overflow-y-auto p-2 space-y-1">
              {results.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#DCEBD2]/65">
                  Tidak ada game yang cocok dengan pencarian saat ini.
                </div>
              ) : (
                results.map((game, idx) => {
                  const selected = idx === activeIdx;
                  const running = Boolean(runningMap[game.id]);
                  return (
                    <div
                      key={game.id}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => {
                        onSelectDetail(game.id);
                        onClose();
                      }}
                      className={`flex items-center gap-3.5 px-3 py-2.5 rounded-[9px] cursor-pointer transition border ${
                        selected
                          ? 'bg-[#12340A] border-[#D8FF3D]/60 shadow-[2px_2px_0_rgba(216,255,61,0.35)]'
                          : 'border-transparent hover:bg-[#0D2405]/80'
                      }`}
                    >
                      <div className="w-10 h-14 rounded-lg overflow-hidden shrink-0 bg-[#0D2405] border border-white/15">
                        <GameCover game={game} variant="cover" />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className={`text-sm font-bold truncate ${selected ? 'text-[#D8FF3D]' : 'text-white'}`}>
                            {game.name}
                          </span>
                          {running && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] unr-kicker text-[6px] bg-[#071801] border border-[#D8FF3D] text-[#D8FF3D]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] animate-pulse" />
                              PLAYING
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-[#DCEBD2]/70 mt-0.5">
                          <span className={`px-1.5 py-0.5 rounded text-[9px] border ${sourceBadgeClasses(game.source)}`}>
                            {sourceDisplayName(game.source)}
                          </span>
                          <span className="unr-terminal text-[15px] leading-none">
                            {formatPlaytime(game.playtimeMinutes)}
                          </span>
                          {(game.metadata?.genres || []).slice(0, 2).map((gr) => (
                            <span key={gr}>• {gr}</span>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClose();
                          onLaunch(game.id);
                        }}
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#D8FF3D] hover:bg-[#E4FF75] text-[#071801] text-xs font-extrabold shadow-[2px_2px_0_#020800]"
                      >
                        <PlayIcon className="w-3 h-3" />
                        Main
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-[#D8FF3D]/14 bg-[#041000]/75 flex items-center justify-between text-[11px] text-[#DCEBD2]/70">
              <span>↑↓ Navigasi • Enter Buka Detail • Klik huruf A–Z untuk lompat cepat</span>
              <span className="unr-terminal text-[15px] text-[#D8FF3D]">{results.length} hasil</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
