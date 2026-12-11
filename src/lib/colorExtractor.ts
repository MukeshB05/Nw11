export interface CoverRgbPalette {
  primary: [number, number, number];
  secondary: [number, number, number];
  glow: [number, number, number];
}

const DEFAULT_PALETTE: CoverRgbPalette = {
  primary: [24, 92, 74],
  secondary: [28, 36, 62],
  glow: [16, 185, 129],
};

const paletteCache = new Map<string, CoverRgbPalette>();

function boostVibrant(r: number, g: number, b: number, targetMinLum = 65, targetMaxLum = 175): [number, number, number] {
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  let nr = r;
  let ng = g;
  let nb = b;

  if (lum > 0 && lum < targetMinLum) {
    const scale = targetMinLum / Math.max(lum, 12);
    nr = Math.min(255, Math.round(r * scale));
    ng = Math.min(255, Math.round(g * scale));
    nb = Math.min(255, Math.round(b * scale));
  } else if (lum > targetMaxLum) {
    const scale = targetMaxLum / lum;
    nr = Math.round(r * scale);
    ng = Math.round(g * scale);
    nb = Math.round(b * scale);
  }

  return [
    Math.max(0, Math.min(255, nr)),
    Math.max(0, Math.min(255, ng)),
    Math.max(0, Math.min(255, nb)),
  ];
}

export async function extractCoverRgbPalette(imageUrl?: string): Promise<CoverRgbPalette> {
  if (!imageUrl) return DEFAULT_PALETTE;
  const cached = paletteCache.get(imageUrl);
  if (cached) return cached;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.referrerPolicy = 'no-referrer';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = imageUrl;
    });

    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return DEFAULT_PALETTE;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    interface Bucket {
      rSum: number;
      gSum: number;
      bSum: number;
      weight: number;
    }

    const buckets = new Map<string, Bucket>();
    let fallbackR = 0;
    let fallbackG = 0;
    let fallbackB = 0;
    let fallbackCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 128) continue;

      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      fallbackR += r;
      fallbackG += g;
      fallbackB += b;
      fallbackCount++;

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < 16 || lum > 240) continue;

      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      const sat = maxC - minC;

      // Quantize into 32-step RGB grid to group visually similar colors
      const qr = Math.floor(r / 32);
      const qg = Math.floor(g / 32);
      const qb = Math.floor(b / 32);
      const key = `${qr}-${qg}-${qb}`;

      const weight = 1 + (sat / 255) * 3.5;
      const existing = buckets.get(key);
      if (existing) {
        existing.rSum += r * weight;
        existing.gSum += g * weight;
        existing.bSum += b * weight;
        existing.weight += weight;
      } else {
        buckets.set(key, {
          rSum: r * weight,
          gSum: g * weight,
          bSum: b * weight,
          weight,
        });
      }
    }

    const sorted = Array.from(buckets.values())
      .map((b) => ({
        r: Math.round(b.rSum / b.weight),
        g: Math.round(b.gSum / b.weight),
        b: Math.round(b.bSum / b.weight),
        weight: b.weight,
      }))
      .sort((a, b) => b.weight - a.weight);

    if (sorted.length === 0) {
      if (fallbackCount > 0) {
        const avg = boostVibrant(
          Math.round(fallbackR / fallbackCount),
          Math.round(fallbackG / fallbackCount),
          Math.round(fallbackB / fallbackCount)
        );
        const mono: CoverRgbPalette = {
          primary: avg,
          secondary: [Math.round(avg[0] * 0.55), Math.round(avg[1] * 0.55), Math.round(avg[2] * 0.55)],
          glow: boostVibrant(avg[0], avg[1], avg[2], 125, 225),
        };
        paletteCache.set(imageUrl, mono);
        return mono;
      }
      return DEFAULT_PALETTE;
    }

    const p0 = sorted[0];
    const primary = boostVibrant(p0.r, p0.g, p0.b, 65, 175);

    const distinct = sorted.find(
      (c) => Math.abs(c.r - p0.r) + Math.abs(c.g - p0.g) + Math.abs(c.b - p0.b) > 75
    );
    const secondary = distinct
      ? boostVibrant(distinct.r, distinct.g, distinct.b, 48, 150)
      : [
          Math.max(18, Math.round(primary[0] * 0.45)),
          Math.max(18, Math.round(primary[1] * 0.45)),
          Math.max(24, Math.round(primary[2] * 0.55)),
        ] as [number, number, number];

    const glow = boostVibrant(p0.r, p0.g, p0.b, 130, 230);

    const result: CoverRgbPalette = { primary, secondary, glow };
    paletteCache.set(imageUrl, result);
    return result;
  } catch {
    return DEFAULT_PALETTE;
  }
}
