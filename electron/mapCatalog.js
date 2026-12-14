function isSafeMapUrl(rawUrl = '') {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return '';
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '[::1]' ||
      host.endsWith('.local') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

const MAP_PRESETS = [
  {
    match: /\b(?:breath of the wild|botw)\b/i,
    maps: [
      { id: 'botw-objmap', label: 'ZeldaMods Object Map (Live GPS + Gratis)', url: 'https://objmap.zeldamods.org/', provider: 'ZeldaMods', freeUnlimited: true, openSource: true },
      { id: 'botw-zd', label: 'ZeldaDungeon Interactive Map', url: 'https://www.zeldadungeon.net/breath-of-the-wild-interactive-map/', provider: 'ZeldaDungeon', freeUnlimited: true, openSource: true },
    ],
  },
  {
    match: /\b(?:tears of the kingdom|totk)\b/i,
    maps: [
      { id: 'totk-objmap', label: 'ZeldaMods TotK Object Map (Gratis & Lengkap)', url: 'https://objmap-totk.zeldamods.org/', provider: 'ZeldaMods', freeUnlimited: true, openSource: true },
      { id: 'totk-zd', label: 'ZeldaDungeon TotK Map', url: 'https://www.zeldadungeon.net/tears-of-the-kingdom-interactive-map/', provider: 'ZeldaDungeon', freeUnlimited: true, openSource: true },
    ],
  },
  {
    match: /\b(?:ocarina of time|oot|longshot)\b/i,
    maps: [
      { id: 'oot-zd', label: 'ZeldaDungeon OoT Map', url: 'https://www.zeldadungeon.net/ocarina-of-time-interactive-map/', provider: 'ZeldaDungeon', freeUnlimited: true, openSource: true },
    ],
  },
  {
    match: /\bmajora'?s mask\b/i,
    maps: [
      { id: 'mm-zd', label: 'ZeldaDungeon Majora\'s Mask Map', url: 'https://www.zeldadungeon.net/majoras-mask-interactive-map/', provider: 'ZeldaDungeon', freeUnlimited: true, openSource: true },
    ],
  },
  {
    match: /\btwilght princess|twilight princess\b/i,
    maps: [
      { id: 'tp-zd', label: 'ZeldaDungeon Twilight Princess Map', url: 'https://www.zeldadungeon.net/twilight-princess-interactive-map/', provider: 'ZeldaDungeon', freeUnlimited: true, openSource: true },
    ],
  },
  {
    match: /\bwind waker\b/i,
    maps: [
      { id: 'ww-zd', label: 'ZeldaDungeon Wind Waker Map', url: 'https://www.zeldadungeon.net/the-wind-waker-interactive-map/', provider: 'ZeldaDungeon', freeUnlimited: true, openSource: true },
    ],
  },
  {
    match: /\bred dead redemption\s*2|rdr2\b/i,
    maps: [
      { id: 'rdr2-jeanropke-os', label: 'JeanRopke RDO/RDR2 Map (Open-Source)', url: 'https://jeanropke.github.io/RDOMap/', provider: 'JeanRopke', freeUnlimited: true, openSource: true },
      { id: 'rdr2-jeanropke', label: 'RDR2Map Interactive (Gratis)', url: 'https://rdr2map.com/', provider: 'RDR2Map', freeUnlimited: true, openSource: true },
      { id: 'rdr2-mg', label: 'MapGenie RDR2 World', url: 'https://mapgenie.io/red-dead-redemption-2/maps/world', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bpalworld\b/i,
    maps: [
      { id: 'pal-thgl', label: 'THGL Palworld Map (Open-Source)', url: 'https://palworld.th.gl/', provider: 'THGL', freeUnlimited: true, openSource: true },
      { id: 'pal-gg', label: 'Palworld.gg Interactive Map (Gratis)', url: 'https://palworld.gg/map', provider: 'Palworld.gg', freeUnlimited: true },
      { id: 'pal-mg', label: 'MapGenie Palpagos Islands', url: 'https://mapgenie.io/palworld/maps/palpagos-islands', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bskyrim\b/i,
    maps: [
      { id: 'sr-uesp', label: 'UESP Skyrim Satellite Map (Gratis)', url: 'https://gamemap.uesp.net/sr/', provider: 'UESP', freeUnlimited: true },
      { id: 'sr-mg', label: 'MapGenie Skyrim', url: 'https://mapgenie.io/skyrim/maps/skyrim', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\boblivion\b/i,
    maps: [
      { id: 'ob-uesp', label: 'UESP Oblivion Map (Gratis)', url: 'https://gamemap.uesp.net/ob/', provider: 'UESP', freeUnlimited: true },
    ],
  },
  {
    match: /\bmorrowind\b/i,
    maps: [
      { id: 'mw-uesp', label: 'UESP Morrowind Map (Gratis)', url: 'https://gamemap.uesp.net/mw/', provider: 'UESP', freeUnlimited: true },
    ],
  },
  {
    match: /\belden ring\b/i,
    maps: [
      { id: 'er-mg', label: 'MapGenie The Lands Between', url: 'https://mapgenie.io/elden-ring/maps/the-lands-between', provider: 'MapGenie', freeUnlimited: false },
      { id: 'er-fextra', label: 'Fextralife Elden Ring Map (Gratis)', url: 'https://eldenring.wiki.fextralife.com/Interactive+Map', provider: 'Fextralife', freeUnlimited: true },
    ],
  },
  {
    match: /\bbaldur'?s gate\s*3|bg3\b/i,
    maps: [
      { id: 'bg3-mg', label: 'MapGenie BG3 Wilderness', url: 'https://mapgenie.io/baldurs-gate-3/maps/wilderness', provider: 'MapGenie', freeUnlimited: false },
      { id: 'bg3-wiki', label: 'BG3.wiki Directory', url: 'https://bg3.wiki/wiki/Maps', provider: 'BG3 Wiki', freeUnlimited: true },
    ],
  },
  {
    match: /\bcyberpunk\s*2077\b/i,
    maps: [
      { id: 'cp-mg', label: 'MapGenie Night City', url: 'https://mapgenie.io/cyberpunk-2077/maps/night-city', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bwitcher\s*3\b/i,
    maps: [
      { id: 'w3-os', label: 'Witcher 3 Interactive Map (Open-Source)', url: 'https://witcher3map.com/', provider: 'Witcher3Map', freeUnlimited: true, openSource: true },
      { id: 'w3-mg', label: 'MapGenie Velen & Novigrad', url: 'https://mapgenie.io/witcher-3/maps/velen-novigrad', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bfallout\s*4\b/i,
    maps: [
      { id: 'fo4-mg', label: 'MapGenie Fallout 4 Commonwealth', url: 'https://mapgenie.io/fallout-4/maps/commonwealth', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bfallout:\s*new vegas|new vegas\b/i,
    maps: [
      { id: 'fnv-mg', label: 'MapGenie Mojave Wasteland', url: 'https://mapgenie.io/fallout-new-vegas/maps/mojave-wasteland', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bgrand theft auto\s*v|gta\s*v|gta\s*5\b/i,
    maps: [
      { id: 'gtav-mg', label: 'MapGenie Los Santos', url: 'https://mapgenie.io/grand-theft-auto-5/maps/los-santos', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bstarfield\b/i,
    maps: [
      { id: 'sf-mg', label: 'MapGenie Starfield Galaxy', url: 'https://mapgenie.io/starfield/maps/galaxy', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bhogwarts legacy\b/i,
    maps: [
      { id: 'hl-thgl', label: 'THGL Hogwarts Legacy Map (Open-Source)', url: 'https://hogwarts-legacy.th.gl/', provider: 'THGL', freeUnlimited: true, openSource: true },
      { id: 'hl-mg', label: 'MapGenie Hogwarts World', url: 'https://mapgenie.io/hogwarts-legacy/maps/world', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bghost of tsushima\b/i,
    maps: [
      { id: 'got-mg', label: 'MapGenie Tsushima Island', url: 'https://mapgenie.io/ghost-of-tsushima/maps/tsushima', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bhorizon zero dawn\b/i,
    maps: [
      { id: 'hzd-mg', label: 'MapGenie Horizon Zero Dawn', url: 'https://mapgenie.io/horizon-zero-dawn/maps/world', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bhorizon forbidden west\b/i,
    maps: [
      { id: 'hfw-mg', label: 'MapGenie Horizon Forbidden West', url: 'https://mapgenie.io/horizon-forbidden-west/maps/world', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bassassin'?s creed valhalla\b/i,
    maps: [
      { id: 'acv-mg', label: 'MapGenie AC Valhalla England', url: 'https://mapgenie.io/assassins-creed-valhalla/maps/england', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bassassin'?s creed odyssey\b/i,
    maps: [
      { id: 'aco-mg', label: 'MapGenie AC Odyssey Greece', url: 'https://mapgenie.io/assassins-creed-odyssey/maps/greece', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bassassin'?s creed mirage\b/i,
    maps: [
      { id: 'acm-mg', label: 'MapGenie AC Mirage Baghdad', url: 'https://mapgenie.io/assassins-creed-mirage/maps/baghdad', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bgod of war ragnar[oö]k\b/i,
    maps: [
      { id: 'gowr-mg', label: 'MapGenie God of War Ragnarök', url: 'https://mapgenie.io/god-of-war-ragnarok/maps/midgard', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bmonster hunter wilds\b/i,
    maps: [
      { id: 'mhwilds-mg', label: 'MapGenie Monster Hunter Wilds', url: 'https://mapgenie.io/monster-hunter-wilds/maps/windward-plains', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bmonster hunter world\b/i,
    maps: [
      { id: 'mhw-mg', label: 'MapGenie Monster Hunter World', url: 'https://mapgenie.io/monster-hunter-world/maps/ancient-forest', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bhollow knight\b/i,
    maps: [
      { id: 'hk-map', label: 'Hallownest Interactive Map (Gratis)', url: 'https://scripterswar.com/hollowknight/map', provider: 'ScriptersWar', freeUnlimited: true },
      { id: 'hk-mg', label: 'MapGenie Hallownest', url: 'https://mapgenie.io/hollow-knight/maps/hallownest', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bstardew valley\b/i,
    maps: [
      { id: 'sdv-wiki', label: 'Stardew Valley Maps (Wiki)', url: 'https://stardewvalleywiki.com/Maps', provider: 'Stardew Wiki', freeUnlimited: true },
    ],
  },
  {
    match: /\bsubnautica\b/i,
    maps: [
      { id: 'sub-mg', label: 'MapGenie Subnautica Crater', url: 'https://mapgenie.io/subnautica/maps/world', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bkingdom come:\s*deliverance\s*(?:ii|2)\b/i,
    maps: [
      { id: 'kcd2-mg', label: 'MapGenie KCD II Trosky', url: 'https://mapgenie.io/kingdom-come-deliverance-2/maps/trosky', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bkingdom come:\s*deliverance\b/i,
    maps: [
      { id: 'kcd1-mg', label: 'MapGenie KCD Bohemia', url: 'https://mapgenie.io/kingdom-come-deliverance/maps/bohemia', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bblack myth:\s*wukong\b/i,
    maps: [
      { id: 'bmw-mg', label: 'MapGenie Black Myth: Wukong', url: 'https://mapgenie.io/black-myth-wukong/maps/black-wind-mountain', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bdragon'?s dogma\s*2\b/i,
    maps: [
      { id: 'dd2-mg', label: 'MapGenie Dragon\'s Dogma 2', url: 'https://mapgenie.io/dragons-dogma-2/maps/vermund-battahl', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bsilent hill\s*2\b/i,
    maps: [
      { id: 'sh2-mg', label: 'MapGenie Silent Hill 2 Remake', url: 'https://mapgenie.io/silent-hill-2-remake/maps/south-vale', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bresident evil\s*4\b/i,
    maps: [
      { id: 're4-mg', label: 'MapGenie Resident Evil 4 Village', url: 'https://mapgenie.io/resident-evil-4-remake/maps/village', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bsekiro\b/i,
    maps: [
      { id: 'sekiro-fextra', label: 'Fextralife Sekiro Maps (Gratis)', url: 'https://sekiroshadowsdietwice.wiki.fextralife.com/Maps', provider: 'Fextralife', freeUnlimited: true },
    ],
  },
  {
    match: /\bdark souls\s*(?:iii|3)\b/i,
    maps: [
      { id: 'ds3-mg', label: 'MapGenie Dark Souls 3', url: 'https://mapgenie.io/dark-souls-3/maps/lothric', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bs\.?t\.?a\.?l\.?k\.?e\.?r\.?\s*2\b/i,
    maps: [
      { id: 'stalker2-mg', label: 'MapGenie STALKER 2 The Zone', url: 'https://mapgenie.io/stalker-2-heart-of-chornobyl/maps/the-zone', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bgenshin impact\b/i,
    maps: [
      { id: 'gi-os', label: 'GenshinMap Teyvat (Open-Source, Tanpa Iklan)', url: 'https://genshinmap.github.io/', provider: 'GenshinMap OS', freeUnlimited: true, openSource: true },
      { id: 'gi-hoyo', label: 'Teyvat Interactive Map (Resmi HoYoLAB)', url: 'https://act.hoyolab.com/ys/app/interactive-map/index.html', provider: 'HoYoLAB', freeUnlimited: true },
    ],
  },
  {
    match: /\bwuthering waves\b/i,
    maps: [
      { id: 'wuwa-mg', label: 'MapGenie Solaris-3', url: 'https://mapgenie.io/wuthering-waves/maps/solaris-3', provider: 'MapGenie', freeUnlimited: false },
    ],
  },
  {
    match: /\bmetaphor:\s*refantazio\b/i,
    maps: [
      { id: 'meta-wiki', label: 'Megami Tensei Wiki: Metaphor Locations', url: 'https://megamitensei.fandom.com/wiki/Category:Metaphor:_ReFantazio_Locations', provider: 'Fandom Wiki', freeUnlimited: true },
    ],
  },
  {
    match: /\bpersona\s*3\s*reload\b/i,
    maps: [
      { id: 'p3r-wiki', label: 'Megami Tensei Wiki: Tatsumi Port Island', url: 'https://megamitensei.fandom.com/wiki/Tatsumi_Port_Island', provider: 'Fandom Wiki', freeUnlimited: true },
    ],
  },
  {
    match: /\bpersona\s*5\s*royal\b/i,
    maps: [
      { id: 'p5r-wiki', label: 'Megami Tensei Wiki: Palaces', url: 'https://megamitensei.fandom.com/wiki/Palace', provider: 'Fandom Wiki', freeUnlimited: true },
    ],
  },
];

const BOTW_HYRULE_TILE_PRESET = {
  id: 'botw-hyrule-gps',
  kind: 'botw-hyrule',
  label: 'Hyrule Live GPS (ZeldaMods)',
  tileBaseUrl: 'https://objmap.zeldamods.org/game_files/maptex',
  zoom: 3,
  cols: 6,
  rows: 5,
  tileSize: 256,
  bounds: {
    minX: -6000,
    maxX: 6288,
    minZ: -5000,
    maxZ: 5240,
  },
};

function resolveTilePresetForGame(game) {
  const name = typeof game === 'string' ? game : game?.name || '';
  if (/\b(?:breath of the wild|botw)\b/i.test(name)) {
    return BOTW_HYRULE_TILE_PRESET;
  }
  return null;
}

function resolvePresetMapsForGame(game) {
  const name = typeof game === 'string' ? game : game?.name || '';
  if (!name.trim()) return [];
  const results = [];
  const seen = new Set();
  for (const group of MAP_PRESETS) {
    if (!group.match.test(name)) continue;
    for (const item of group.maps) {
      if (seen.has(item.url)) continue;
      seen.add(item.url);
      results.push({ ...item, isPreset: true });
    }
  }
  return results;
}

module.exports = {
  isSafeMapUrl,
  resolvePresetMapsForGame,
  resolveTilePresetForGame,
  BOTW_HYRULE_TILE_PRESET,
  MAP_PRESETS,
};
