const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

const DATASET_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const RAW_BASE = 'https://raw.githubusercontent.com/aqiu384/megaten-fusion-tool/master/src/app';

const GAME_CONFIG = {
  p3r: {
    label: 'Persona 3 Reload',
    elements: ['Slash', 'Strike', 'Pierce', 'Fire', 'Ice', 'Elec', 'Wind', 'Light', 'Dark', 'Almighty'],
    files: {
      demons: `${RAW_BASE}/p3r/data/demon-data.json`,
      chart: `${RAW_BASE}/p3r/data/fusion-chart.json`,
      specials: `${RAW_BASE}/p3r/data/special-recipes.json`,
      enemies: `${RAW_BASE}/p3r/data/enemy-data.json`,
    },
  },
  p5r: {
    label: 'Persona 5 Royal',
    elements: ['Phys', 'Gun', 'Fire', 'Ice', 'Elec', 'Wind', 'Psy', 'Nuke', 'Bless', 'Curse'],
    files: {
      demons: `${RAW_BASE}/p5/data/roy-demon-data.json`,
      chart: `${RAW_BASE}/p5/data/roy-fusion-chart.json`,
      specials: `${RAW_BASE}/p5/data/roy-special-recipes.json`,
      enemies: `${RAW_BASE}/p5/data/roy-enemy-data.json`,
    },
  },
};

function detectPersonaGameKey(gameName = '', explicitGame = '') {
  const hint = `${explicitGame || ''} ${gameName || ''}`.toLowerCase();
  if (/\b(p3r|persona\s*3\s*reload|persona\s*3)\b/.test(hint)) return 'p3r';
  if (/\b(p5r|p5|persona\s*5\s*royal|persona\s*5)\b/.test(hint)) return 'p5r';
  return '';
}

function decodeResistString(resistStr = '', gameKey = 'p3r') {
  const elems = (GAME_CONFIG[gameKey] || GAME_CONFIG.p3r).elements;
  const out = { weak: [], resist: [], null: [], repel: [], drain: [] };
  const chars = String(resistStr || '').split('');

  for (let i = 0; i < Math.min(elems.length, chars.length); i += 1) {
    const ch = chars[i];
    const el = elems[i];
    if ('zwWx'.includes(ch)) out.weak.push(el);
    else if ('sStT'.includes(ch)) out.resist.push(el);
    else if ('nN_'.includes(ch)) out.null.push(el);
    else if ('rR'.includes(ch)) out.repel.push(el);
    else if ('dD'.includes(ch)) out.drain.push(el);
  }
  return out;
}

function normalizePersonaToken(str = '') {
  return String(str || '')
    .toLowerCase()
    .replace(/['’`\-:.,!]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMatchingPersonaName(demons = {}, rawQuery = '') {
  const keys = Object.keys(demons || {});
  if (!rawQuery || keys.length === 0) return '';

  const target = normalizePersonaToken(rawQuery);
  if (!target) return '';

  for (const k of keys) {
    if (normalizePersonaToken(k) === target) return k;
  }
  for (const k of keys) {
    const nk = normalizePersonaToken(k);
    if (nk.startsWith(target) || target.startsWith(nk)) return k;
  }
  for (const k of keys) {
    const nk = normalizePersonaToken(k);
    if (nk.includes(target) && target.length >= 3) return k;
  }
  return '';
}

function formatPersonaSkills(skillsObj = {}) {
  return Object.entries(skillsObj || {})
    .filter(([, lv]) => Number(lv) < 1000)
    .sort((a, b) => Number(a[1]) - Number(b[1]))
    .slice(0, 6)
    .map(([name, lv]) => (Number(lv) >= 1 ? `${name} (Lv${Math.floor(Number(lv))})` : name));
}

function getNormalFusionsMap(demons = {}, specials = {}) {
  const specialSet = new Set(Object.keys(specials || {}));
  const byRace = new Map();

  for (const [name, data] of Object.entries(demons || {})) {
    if (!data || !data.race || specialSet.has(name)) continue;
    const list = byRace.get(data.race) || [];
    list.push({ name, ...data });
    byRace.set(data.race, list);
  }
  for (const list of byRace.values()) {
    list.sort((a, b) => (a.lvl || 0) - (b.lvl || 0));
  }
  return { byRace, specialSet };
}

function fusePair(nameA, nameB, demons = {}, chart = {}, byRace = new Map()) {
  const a = demons[nameA];
  const b = demons[nameB];
  if (!a || !b || !a.race || !b.race || nameA === nameB) return null;

  const races = Array.isArray(chart?.races) ? chart.races : [];
  const table = Array.isArray(chart?.table) ? chart.table : [];

  if (a.race === b.race) {
    // Same-Arcana down-fusion: highest lvl < floor((A+B)/2)
    const cap = Math.floor(((a.lvl || 0) + (b.lvl || 0)) / 2);
    const pool = byRace.get(a.race) || [];
    let best = null;
    for (const p of pool) {
      if (p.name === nameA || p.name === nameB) continue;
      if ((p.lvl || 0) < cap) best = p;
    }
    return best;
  }

  const idxA = races.indexOf(a.race);
  const idxB = races.indexOf(b.race);
  if (idxA < 0 || idxB < 0) return null;

  const rMax = Math.max(idxA, idxB);
  const rMin = Math.min(idxA, idxB);
  const resRace = table[rMax]?.[rMin];
  if (!resRace || resRace === '-') return null;

  const targetLvl = Math.floor(((a.lvl || 0) + (b.lvl || 0)) / 2) + 1;
  const pool = byRace.get(resRace) || [];
  for (const p of pool) {
    if (p.name === nameA || p.name === nameB) continue;
    if ((p.lvl || 0) >= targetLvl) return p;
  }
  return null;
}

function computePersonaFusions({
  demons = {},
  chart = {},
  specials = {},
  gameKey = 'p3r',
  ownedNames = [],
  playerLevel = 99,
  targetElement = '',
  limit = 8,
}) {
  const matchedOwned = [];
  const unmatchedOwned = [];
  const seenOwned = new Set();

  for (const raw of Array.isArray(ownedNames) ? ownedNames : []) {
    const matched = findMatchingPersonaName(demons, raw);
    if (matched) {
      if (!seenOwned.has(matched)) {
        seenOwned.add(matched);
        matchedOwned.push(matched);
      }
    } else if (String(raw || '').trim()) {
      unmatchedOwned.push(String(raw).trim());
    }
  }

  if (matchedOwned.length < 2) {
    return { matchedOwned, unmatchedOwned, totalPossible: 0, topFusions: [] };
  }

  const maxLvl = Number(playerLevel) > 0 ? Number(playerLevel) : 99;
  const elemHint = String(targetElement || '').trim().toLowerCase();
  const { byRace } = getNormalFusionsMap(demons, specials);
  const candidatesByResult = new Map();

  // 2-way normal fusions from owned Personas
  for (let i = 0; i < matchedOwned.length; i += 1) {
    for (let j = i + 1; j < matchedOwned.length; j += 1) {
      const nA = matchedOwned[i];
      const nB = matchedOwned[j];
      const res = fusePair(nA, nB, demons, chart, byRace);
      if (!res || (res.lvl || 0) > maxLvl) continue;
      if (!candidatesByResult.has(res.name)) {
        candidatesByResult.set(res.name, {
          ingredients: [nA, nB],
          result: res,
          isSpecial: false,
        });
      }
    }
  }

  // Special multi-way recipes whose ingredients are all owned
  for (const [resName, reqList] of Object.entries(specials || {})) {
    if (!Array.isArray(reqList) || reqList.length < 2) continue;
    const resData = demons[resName];
    if (!resData || (resData.lvl || 0) > maxLvl) continue;
    if (reqList.every((req) => seenOwned.has(req))) {
      candidatesByResult.set(resName, {
        ingredients: reqList,
        result: { name: resName, ...resData },
        isSpecial: true,
      });
    }
  }

  const scored = Array.from(candidatesByResult.values()).map((entry) => {
    const r = entry.result;
    const resDecoded = decodeResistString(r.resists, gameKey);
    const immunities = [
      ...resDecoded.null.map((e) => `Null ${e}`),
      ...resDecoded.repel.map((e) => `Repel ${e}`),
      ...resDecoded.drain.map((e) => `Drain ${e}`),
    ];
    const skills = formatPersonaSkills(r.skills);
    const matchesElem =
      Boolean(elemHint) &&
      (skills.some((s) => s.toLowerCase().includes(elemHint)) ||
        String(r.inherits || '').toLowerCase().includes(elemHint) ||
        immunities.some((im) => im.toLowerCase().includes(elemHint)));

    const score =
      (r.lvl || 0) * 3 +
      immunities.length * 4 +
      resDecoded.resist.length -
      resDecoded.weak.length * 3 +
      (entry.isSpecial ? 12 : 0) +
      (matchesElem ? 15 : 0);

    return {
      ingredients: entry.ingredients,
      resultName: r.name,
      resultLvl: r.lvl || 0,
      resultArcana: r.race || '',
      isSpecial: entry.isSpecial,
      weak: resDecoded.weak,
      immunities,
      skills,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score || b.resultLvl - a.resultLvl);

  return {
    matchedOwned,
    unmatchedOwned,
    totalPossible: scored.length,
    topFusions: scored.slice(0, Math.min(15, Math.max(1, Number(limit) || 8))).map(({ score, ...rest }) => rest),
  };
}

function lookupPersonaAndRecipes({ demons = {}, chart = {}, specials = {}, gameKey = 'p3r', name = '', limit = 6 }) {
  const matched = findMatchingPersonaName(demons, name);
  if (!matched) return null;

  const data = demons[matched];
  const resDecoded = decodeResistString(data.resists, gameKey);
  const specialIngredients = specials?.[matched] || null;

  let recipes = [];
  if (Array.isArray(specialIngredients)) {
    recipes = [{ ingredients: specialIngredients, isSpecial: true }];
  } else {
    const { byRace } = getNormalFusionsMap(demons, specials);
    const allNames = Object.keys(demons)
      .filter((k) => k !== matched && demons[k] && !specials?.[k])
      .sort((a, b) => (demons[a].lvl || 0) - (demons[b].lvl || 0));

    const foundPairs = [];
    for (let i = 0; i < allNames.length; i += 1) {
      for (let j = i + 1; j < allNames.length; j += 1) {
        const res = fusePair(allNames[i], allNames[j], demons, chart, byRace);
        if (res && res.name === matched) {
          const sumLvl = (demons[allNames[i]].lvl || 0) + (demons[allNames[j]].lvl || 0);
          foundPairs.push({
            ingredients: [allNames[i], allNames[j]],
            avgLvl: Math.round(sumLvl / 2),
            isSpecial: false,
          });
        }
      }
    }
    foundPairs.sort((a, b) => a.avgLvl - b.avgLvl);
    recipes = foundPairs.slice(0, limit).map(({ ingredients, isSpecial }) => ({ ingredients, isSpecial }));
  }

  return {
    name: matched,
    lvl: data.lvl || 0,
    arcana: data.race || '',
    weak: resDecoded.weak,
    resist: resDecoded.resist,
    nulls: resDecoded.null,
    repels: resDecoded.repel,
    drains: resDecoded.drain,
    skills: formatPersonaSkills(data.skills),
    recipes,
  };
}

function lookupPersonaEnemy({ enemies = {}, gameKey = 'p3r', query = '', limit = 5 }) {
  const normQ = normalizePersonaToken(query);
  if (!normQ || !enemies) return [];

  const keys = Object.keys(enemies);
  const hits = [];
  for (const k of keys) {
    const nk = normalizePersonaToken(k);
    if (nk === normQ) hits.unshift(k);
    else if (nk.includes(normQ)) hits.push(k);
  }

  return hits.slice(0, limit).map((name) => {
    const e = enemies[name] || {};
    const dec = decodeResistString(e.resists, gameKey);
    return {
      name,
      lvl: e.lvl || 0,
      hp: e.hp || 0,
      sp: e.sp || 0,
      weak: dec.weak,
      resist: dec.resist,
      nulls: dec.null,
      repels: dec.repel,
      drains: dec.drain,
      skills: Array.isArray(e.skills) ? e.skills.slice(0, 8) : [],
    };
  });
}

function getPersonaCacheDir(gameKey) {
  let userData = '';
  try {
    userData = app?.getPath?.('userData') || '';
  } catch {
    userData = '';
  }
  const base = userData || path.join(process.env.APPDATA || process.cwd(), 'game-container');
  return path.join(base, 'game-data', gameKey);
}

async function fetchOrReadCachedJson(filePath, url) {
  try {
    if (fs.existsSync(filePath)) {
      const st = fs.statSync(filePath);
      if (Date.now() - st.mtimeMs < DATASET_TTL_MS) {
        return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      }
    }
  } catch {
    // fallback to fetch
  }

  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Gagal mengunduh dataset Persona (${res.status})`);
  const json = await res.json();

  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(json), 'utf-8');
  } catch {
    // ignore cache write failure
  }
  return json;
}

const memoryDatasetCache = new Map();

async function loadPersonaDataset(gameKey = 'p3r') {
  const key = GAME_CONFIG[gameKey] ? gameKey : 'p3r';
  if (memoryDatasetCache.has(key)) {
    return memoryDatasetCache.get(key);
  }

  const cfg = GAME_CONFIG[key];
  const dir = getPersonaCacheDir(key);
  const [demons, chart, specials, enemies] = await Promise.all([
    fetchOrReadCachedJson(path.join(dir, 'demons.json'), cfg.files.demons),
    fetchOrReadCachedJson(path.join(dir, 'chart.json'), cfg.files.chart),
    fetchOrReadCachedJson(path.join(dir, 'specials.json'), cfg.files.specials),
    fetchOrReadCachedJson(path.join(dir, 'enemies.json'), cfg.files.enemies),
  ]);

  const ds = { gameKey: key, label: cfg.label, demons, chart, specials, enemies };
  memoryDatasetCache.set(key, ds);
  return ds;
}

module.exports = {
  detectPersonaGameKey,
  decodeResistString,
  computePersonaFusions,
  lookupPersonaAndRecipes,
  lookupPersonaEnemy,
  loadPersonaDataset,
};
