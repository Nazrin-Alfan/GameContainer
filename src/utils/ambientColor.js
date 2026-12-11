const MAX_CACHE_ENTRIES = 200;
const paletteCache = new Map();
const DEFAULT_PALETTE = {
  primary: '96, 165, 250',
  secondary: '167, 139, 250',
  glow: '96, 165, 250',
};

let sharedCanvas = null;
let sharedCtx = null;

function getSharedContext() {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas) {
    sharedCanvas = document.createElement('canvas');
    sharedCanvas.width = 32;
    sharedCanvas.height = 32;
    sharedCtx = sharedCanvas.getContext('2d', { willReadFrequently: true });
  }
  return sharedCtx;
}

function setCachedPalette(key, value) {
  if (paletteCache.has(key)) paletteCache.delete(key);
  paletteCache.set(key, value);
  if (paletteCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = paletteCache.keys().next().value;
    if (oldestKey !== undefined) paletteCache.delete(oldestKey);
  }
}

function boostRgb(r, g, b, minPeak = 160) {
  const peak = Math.max(r, g, b);
  if (peak > 0 && peak < minPeak) {
    const ratio = minPeak / peak;
    return [
      Math.min(255, Math.round(r * ratio)),
      Math.min(255, Math.round(g * ratio)),
      Math.min(255, Math.round(b * ratio)),
    ];
  }
  return [Math.round(r), Math.round(g), Math.round(b)];
}

export function extractAmbientPalette(imageUrl) {
  if (!imageUrl || typeof imageUrl !== 'string') {
    return Promise.resolve(DEFAULT_PALETTE);
  }
  if (paletteCache.has(imageUrl)) {
    const cached = paletteCache.get(imageUrl);
    paletteCache.delete(imageUrl);
    paletteCache.set(imageUrl, cached);
    return Promise.resolve(cached);
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const size = 32;
        const ctx = getSharedContext();
        if (!ctx) {
          setCachedPalette(imageUrl, DEFAULT_PALETTE);
          return resolve(DEFAULT_PALETTE);
        }

        ctx.clearRect(0, 0, size, size);
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Bucket into 6 hue sectors so we can pick the top 2 distinct vibrant colors
        const buckets = Array.from({ length: 6 }, () => ({ r: 0, g: 0, b: 0, w: 0 }));

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 128) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 2;
          if (lum < 24 || lum > 232) continue;

          const delta = max - min;
          const sat = max === 0 ? 0 : delta / max;
          const weight = 0.2 + sat * sat * 4.0;

          let hueIdx = 0;
          if (delta > 0) {
            let h = 0;
            if (max === r) h = ((g - b) / delta) % 6;
            else if (max === g) h = (b - r) / delta + 2;
            else h = (r - g) / delta + 4;
            if (h < 0) h += 6;
            hueIdx = Math.min(5, Math.floor(h));
          }

          buckets[hueIdx].r += r * weight;
          buckets[hueIdx].g += g * weight;
          buckets[hueIdx].b += b * weight;
          buckets[hueIdx].w += weight;
        }

        const sorted = buckets
          .filter((bk) => bk.w > 0.2)
          .sort((a, b) => b.w - a.w);

        if (sorted.length === 0) {
          setCachedPalette(imageUrl, DEFAULT_PALETTE);
          return resolve(DEFAULT_PALETTE);
        }

        const b1 = sorted[0];
        const [r1, g1, b1v] = boostRgb(b1.r / b1.w, b1.g / b1.w, b1.b / b1.w, 165);
        const primary = `${r1}, ${g1}, ${b1v}`;

        let secondary;
        if (sorted.length > 1) {
          const b2 = sorted[1];
          const [r2, g2, b2v] = boostRgb(b2.r / b2.w, b2.g / b2.w, b2.b / b2.w, 155);
          secondary = `${r2}, ${g2}, ${b2v}`;
        } else {
          // Complementary warm/cool shift from primary
          secondary = `${Math.min(255, b1v + 30)}, ${Math.min(255, g1 + 20)}, ${Math.min(255, r1 + 45)}`;
        }

        const palette = { primary, secondary, glow: primary };
        setCachedPalette(imageUrl, palette);
        resolve(palette);
      } catch {
        setCachedPalette(imageUrl, DEFAULT_PALETTE);
        resolve(DEFAULT_PALETTE);
      }
    };

    img.onerror = () => {
      setCachedPalette(imageUrl, DEFAULT_PALETTE);
      resolve(DEFAULT_PALETTE);
    };

    img.src = imageUrl;
  });
}

export async function extractAmbientRgb(imageUrl) {
  const palette = await extractAmbientPalette(imageUrl);
  return palette.primary;
}
