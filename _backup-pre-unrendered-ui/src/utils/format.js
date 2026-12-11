export function formatPlaytime(minutes) {
  const mins = Number(minutes) || 0;
  if (mins <= 0) return 'Belum dimainkan';
  if (mins < 60) return `${mins} menit`;
  const hours = mins / 60;
  return `${hours >= 10 ? Math.round(hours) : hours.toFixed(1)} jam`;
}

export function formatLastPlayed(iso) {
  if (!iso) return 'Belum pernah';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Belum pernah';
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 2) return 'Baru saja';
  if (diffMin < 60) return `${diffMin} mnt lalu`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} jam lalu`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} hari lalu`;
  return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function sourceDisplayName(source) {
  if (source === 'steam') return 'Steam';
  if (source === 'epic') return 'Epic';
  if (source === 'riot') return 'Riot';
  if (source === 'rockstar') return 'Rockstar';
  if (source === 'ubisoft') return 'Ubisoft';
  if (source === 'gog') return 'GOG';
  if (source === 'emulator') return 'Emulator';
  if (source === 'recomp') return 'Recomp';
  return 'Lokal';
}

export function sourceBadgeClasses(source) {
  if (source === 'steam') return 'text-[#66C0F4] bg-[#66C0F4]/12 border-[#66C0F4]/25';
  if (source === 'epic') return 'text-[#E2E8F0] bg-[#E2E8F0]/12 border-[#E2E8F0]/25';
  if (source === 'riot') return 'text-[#F87171] bg-[#F87171]/12 border-[#F87171]/25';
  if (source === 'rockstar') return 'text-[#FBBF24] bg-[#FBBF24]/12 border-[#FBBF24]/25';
  if (source === 'ubisoft') return 'text-[#38BDF8] bg-[#38BDF8]/12 border-[#38BDF8]/25';
  if (source === 'gog') return 'text-[#C084FC] bg-[#C084FC]/12 border-[#C084FC]/25';
  if (source === 'emulator') return 'text-[#34D399] bg-[#34D399]/12 border-[#34D399]/25';
  if (source === 'recomp') return 'text-[#F472B6] bg-[#F472B6]/12 border-[#F472B6]/25';
  return 'text-[#A78BFA] bg-[#A78BFA]/12 border-[#A78BFA]/25';
}

const POSTER_PALETTES = [
  ['#1B243B', '#0E131F'],
  ['#2A1B3D', '#120E1D'],
  ['#162D38', '#0D171E'],
  ['#331E2A', '#160E15'],
  ['#1E2D24', '#0E1712'],
  ['#2C251B', '#14110D'],
];

export function getDeterministicGradient(name = '') {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  const [from, to] = POSTER_PALETTES[hash % POSTER_PALETTES.length];
  return `linear-gradient(155deg, ${from} 0%, ${to} 100%)`;
}

export function filterAndSortGames(games, { viewFilter, sourceFilter, tagFilter, searchQuery, sortBy }) {
  const q = (searchQuery || '').trim().toLowerCase();

  let list = games.filter((g) => {
    if (viewFilter === 'favorites' && !g.favorite) return false;
    if (viewFilter === 'recent' && !g.lastPlayedAt) return false;

    if (sourceFilter === 'steam' && g.source !== 'steam') return false;
    if (sourceFilter === 'epic' && g.source !== 'epic') return false;
    if (sourceFilter === 'local' && !['manual', 'scan', 'recomp'].includes(g.source)) return false;
    if (
      ['riot', 'rockstar', 'ubisoft', 'gog', 'emulator', 'recomp'].includes(sourceFilter) &&
      g.source !== sourceFilter
    ) {
      return false;
    }

    if (tagFilter && !(g.tags || []).includes(tagFilter)) return false;

    if (q) {
      const inName = (g.name || '').toLowerCase().includes(q);
      const inTags = (g.tags || []).some((t) => t.toLowerCase().includes(q));
      const inGenres = (g.metadata?.genres || []).some((gr) => gr.toLowerCase().includes(q));
      if (!inName && !inTags && !inGenres) return false;
    }

    return true;
  });

  const effectiveSort = viewFilter === 'recent' && sortBy === 'name' ? 'lastPlayed' : sortBy;

  list = [...list].sort((a, b) => {
    if (effectiveSort === 'lastPlayed') {
      const ta = a.lastPlayedAt ? new Date(a.lastPlayedAt).getTime() : 0;
      const tb = b.lastPlayedAt ? new Date(b.lastPlayedAt).getTime() : 0;
      if (tb !== ta) return tb - ta;
    } else if (effectiveSort === 'playtime') {
      const pa = a.playtimeMinutes || 0;
      const pb = b.playtimeMinutes || 0;
      if (pb !== pa) return pb - pa;
    } else if (effectiveSort === 'rating') {
      const ra = a.metadata?.rating ?? -1;
      const rb = b.metadata?.rating ?? -1;
      if (rb !== ra) return rb - ra;
    } else if (effectiveSort === 'addedAt') {
      const aa = a.addedAt ? new Date(a.addedAt).getTime() : 0;
      const ab = b.addedAt ? new Date(b.addedAt).getTime() : 0;
      if (ab !== aa) return ab - aa;
    }
    return (a.name || '').localeCompare(b.name || '', 'id');
  });

  return list;
}

const ONLINE_TITLE_RE =
  /\b(valorant|league of legends|teamfight tactics|2xko|counter-strike|cs2|cs:go|apex legends|fortnite|dota 2|overwatch|pubg|destiny 2|warframe|genshin impact|honkai|wuthering waves|zenless zone zero|helldivers 2|dead by daylight|rainbow six siege|call of duty|warzone|rocket league|ea sports fc|fifa \d+|fall guys|roblox|final fantasy xiv|world of warcraft|lost ark|naraka|marvel rivals|the finals|escape from tarkov|rust|dayz|sea of thieves|world of tanks|world of warships|throne and liberty|black desert)\b/i;

const ONLINE_GENRE_RE = /\b(mmo|massively multiplayer|moba|battle royale|mmorpg)\b/i;

export function isLikelyOnlineGame(game) {
  if (!game) return false;
  if (game.source === 'riot') return true;
  if (ONLINE_TITLE_RE.test(String(game.name || ''))) return true;
  const genres = Array.isArray(game.metadata?.genres) ? game.metadata.genres : [];
  if (genres.some((g) => ONLINE_GENRE_RE.test(String(g || '')))) return true;
  const tags = Array.isArray(game.tags) ? game.tags : [];
  if (tags.some((t) => /\b(online|mmo|multiplayer|pvp|competitive)\b/i.test(String(t || '')))) {
    return true;
  }
  return false;
}
