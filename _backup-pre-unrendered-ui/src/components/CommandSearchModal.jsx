import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { GameCover } from './GameCover.jsx';
import { PlayIcon, SearchIcon } from './Icons.jsx';
import { formatPlaytime, sourceBadgeClasses, sourceDisplayName } from '../utils/format.js';

export function CommandSearchModal({ open, games, runningMap, onClose, onSelectDetail, onLaunch }) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return [...games]
        .sort((a, b) => {
          const ta = a.lastPlayedAt ? new Date(a.lastPlayedAt).getTime() : 0;
          const tb = b.lastPlayedAt ? new Date(b.lastPlayedAt).getTime() : 0;
          return tb - ta;
        })
        .slice(0, 8);
    }
    return games
      .filter((g) => {
        const inName = (g.name || '').toLowerCase().includes(q);
        const inGenre = (g.metadata?.genres || []).some((gr) => gr.toLowerCase().includes(q));
        const inTags = (g.tags || []).some((t) => t.toLowerCase().includes(q));
        const inSource = sourceDisplayName(g.source).toLowerCase().includes(q);
        return inName || inGenre || inTags || inSource;
      })
      .slice(0, 10);
  }, [games, query]);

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
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-start justify-center pt-[12vh] px-4"
        >
          <motion.div
            initial={{ y: -16, scale: 0.97, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: -12, scale: 0.97, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 28 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-2xl bg-[#10141E]/95 backdrop-blur-2xl border border-white/15 shadow-[0_32px_80px_rgba(0,0,0,0.9)] overflow-hidden"
          >
            {/* Input Row */}
            <div className="flex items-center gap-3 px-5 py-4 border-b border-white/10">
              <SearchIcon className="w-4 h-4 text-[#60A5FA] shrink-0" />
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
                className="flex-1 bg-transparent text-sm text-[#F3F5F9] placeholder-[#8B98B0] focus:outline-none"
              />
              <kbd className="px-2 py-0.5 rounded bg-white/8 border border-white/10 text-[10px] font-mono text-[#A6B0C3]">
                ESC
              </kbd>
            </div>

            {/* Results */}
            <div className="max-h-[54vh] overflow-y-auto p-2 space-y-1">
              {results.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#8B98B0]">
                  Tidak ada game yang cocok dengan &ldquo;{query}&rdquo;.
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
                      className={`flex items-center gap-3.5 px-3 py-2.5 rounded-xl cursor-pointer transition ${
                        selected ? 'bg-white/10 border border-white/15' : 'border border-transparent hover:bg-white/6'
                      }`}
                    >
                      <div className="w-10 h-14 rounded-lg overflow-hidden shrink-0 bg-[#171D2B] border border-white/10">
                        <GameCover game={game} variant="cover" />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[#F3F5F9] truncate">{game.name}</span>
                          {running && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#34D399]/20 text-[#34D399]">
                              Playing
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-[#8B98B0] mt-0.5">
                          <span className={`px-1.5 py-0.2 rounded text-[10px] border ${sourceBadgeClasses(game.source)}`}>
                            {sourceDisplayName(game.source)}
                          </span>
                          <span>{formatPlaytime(game.playtimeMinutes)}</span>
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
                        className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#F3F5F9] hover:bg-white text-[#080A0F] text-xs font-bold shadow"
                      >
                        <PlayIcon className="w-3 h-3" />
                        Main
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2.5 border-t border-white/8 flex items-center justify-between text-[11px] text-[#8B98B0]">
              <span>↑↓ Navigasi • Enter Buka Detail</span>
              <span>{results.length} hasil ditampilkan</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
