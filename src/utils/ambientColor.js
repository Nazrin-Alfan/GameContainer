const MAX_CACHE_ENTRIES = 200;
const paletteCache = new Map();
const DEFAULT_PALETTE = {
  primary: '216, 255, 61',
  secondary: '136, 76, 250',
  glow: '216, 255, 61',
  luminance: 0.48,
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

function rgbToHsl(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

function hslToRgb(h, s, l) {
  const hn = ((h % 360) + 360) % 360 / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p, q, t) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, hn) * 255),
    Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  ];
}

/**
 * Perceptually color-grade extracted cover RGB so muddy browns/greys harmonize
 * with UNRENDERED phosphor-green (#071801), volt-lime (#D8FF3D), & purple (#884CFA).
 */
export function harmonizeUnrenderedRgb(r, g, b, role = 'primary') {
  const clampByte = (v) => Math.max(0, Math.min(255, Math.round(Number(v) || 0)));
  let [h, s, l] = rgbToHsl(clampByte(r), clampByte(g), clampByte(b));
  const origSat = s;

  // Shift muddy low-saturation brown/olive hues toward clean amber gold or phosphor lime
  if (h >= 22 && h <= 52 && origSat < 0.55) {
    if (h >= 38) {
      h = 74;
      s = 0.88;
    } else {
      h = 42;
      s = 0.85;
    }
  } else {
    s = Math.max(s, 0.44);
  }

  l = Math.max(0.42, Math.min(0.68, l));
  const [gr, gg, gb] = hslToRgb(h, s, l);
  const sig = role === 'secondary' ? [136, 76, 250] : [216, 255, 61];

  return [
    clampByte(gr * 0.78 + sig[0] * 0.22),
    clampByte(gg * 0.78 + sig[1] * 0.22),
    clampByte(gb * 0.78 + sig[2] * 0.22),
  ];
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
        let lumSum = 0;
        let lumCount = 0;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 128) continue;

          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const lum = (max + min) / 2;
          lumSum += lum / 255;
          lumCount += 1;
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

        const avgLuminance = lumCount > 0 ? Math.max(0.1, Math.min(0.95, lumSum / lumCount)) : 0.48;
        const sorted = buckets
          .filter((bk) => bk.w > 0.2)
          .sort((a, b) => b.w - a.w);

        if (sorted.length === 0) {
          const fallback = { ...DEFAULT_PALETTE, luminance: avgLuminance };
          setCachedPalette(imageUrl, fallback);
          return resolve(fallback);
        }

        const b1 = sorted[0];
        const [r1, g1, b1v] = harmonizeUnrenderedRgb(b1.r / b1.w, b1.g / b1.w, b1.b / b1.w, 'primary');
        const primary = `${r1}, ${g1}, ${b1v}`;

        let secondary;
        if (sorted.length > 1) {
          const b2 = sorted[1];
          const [r2, g2, b2v] = harmonizeUnrenderedRgb(b2.r / b2.w, b2.g / b2.w, b2.b / b2.w, 'secondary');
          secondary = `${r2}, ${g2}, ${b2v}`;
        } else {
          const [r2, g2, b2v] = harmonizeUnrenderedRgb(b1v + 30, g1 + 10, r1 + 45, 'secondary');
          secondary = `${r2}, ${g2}, ${b2v}`;
        }

        const palette = {
          primary,
          secondary,
          glow: primary,
          luminance: Number(avgLuminance.toFixed(3)),
        };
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
