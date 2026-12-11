export function buildSmartCollections(games = []) {
  if (!Array.isArray(games) || games.length === 0) return [];

  const collections = [];
  const jumpBackCount = games.filter((g) => Boolean(g.lastPlayedAt) || (g.playtimeMinutes || 0) > 0).length;
  if (jumpBackCount > 0) {
    collections.push({ id: 'jump-back', label: 'Lanjutkan Main', count: jumpBackCount });
  }

  const topRatedCount = games.filter((g) => (g.metadata?.rating || 0) >= 80 || (g.metadata?.rating || 0) >= 4.2 && (g.metadata?.rating || 0) <= 5).length;
  if (topRatedCount > 0) {
    collections.push({ id: 'top-rated', label: 'Rating Tinggi', count: topRatedCount });
  }

  const consoleRetroCount = games.filter((g) => g.source === 'recomp' || g.source === 'emulator').length;
  if (consoleRetroCount > 0) {
    collections.push({ id: 'recomp-retro', label: 'Recomp & Retro', count: consoleRetroCount });
  }

  const genreCounts = new Map();
  for (const g of games) {
    for (const rawGenre of g.metadata?.genres || []) {
      const clean = String(rawGenre || '').trim();
      if (!clean) continue;
      genreCounts.set(clean, (genreCounts.get(clean) || 0) + 1);
    }
  }

  const topGenres = Array.from(genreCounts.entries())
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2);

  for (const [genre, count] of topGenres) {
    collections.push({ id: `genre:${genre}`, label: genre, count });
  }

  return collections;
}

export function filterByCollection(games = [], collectionId = '') {
  if (!collectionId || !Array.isArray(games)) return games;

  if (collectionId === 'jump-back') {
    return games.filter((g) => Boolean(g.lastPlayedAt) || (g.playtimeMinutes || 0) > 0);
  }
  if (collectionId === 'top-rated') {
    return games.filter((g) => (g.metadata?.rating || 0) >= 80 || ((g.metadata?.rating || 0) >= 4.2 && (g.metadata?.rating || 0) <= 5));
  }
  if (collectionId === 'recomp-retro') {
    return games.filter((g) => g.source === 'recomp' || g.source === 'emulator');
  }
  if (collectionId.startsWith('genre:')) {
    const targetGenre = collectionId.slice(6).toLowerCase();
    return games.filter((g) =>
      (g.metadata?.genres || []).some((gr) => String(gr || '').trim().toLowerCase() === targetGenre)
    );
  }

  return games;
}
