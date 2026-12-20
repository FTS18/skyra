const GAUSS_5 = [0.06136, 0.24477, 0.38774, 0.24477, 0.06136] as const;

/**
 * Separable 5-tap Gaussian matched filter (dpsmooth, sigma ~= 1.05 px) boosting faint
 * point-source SNR against uncorrelated pixel/JPEG noise prior to thresholding.
 */
export function computeMatchedGaussianMap(
  src: Float32Array,
  width: number,
  height: number
): Float32Array {
  const temp = new Float32Array(width * height);
  const out = new Float32Array(width * height);

  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      const xm2 = x >= 2 ? x - 2 : 0;
      const xm1 = x >= 1 ? x - 1 : 0;
      const xp1 = x + 1 < width ? x + 1 : width - 1;
      const xp2 = x + 2 < width ? x + 2 : width - 1;
      temp[row + x] =
        (src[row + xm2] ?? 0) * GAUSS_5[0] +
        (src[row + xm1] ?? 0) * GAUSS_5[1] +
        (src[row + x] ?? 0) * GAUSS_5[2] +
        (src[row + xp1] ?? 0) * GAUSS_5[3] +
        (src[row + xp2] ?? 0) * GAUSS_5[4];
    }
  }

  for (let y = 0; y < height; y += 1) {
    const ym2 = (y >= 2 ? y - 2 : 0) * width;
    const ym1 = (y >= 1 ? y - 1 : 0) * width;
    const y0 = y * width;
    const yp1 = (y + 1 < height ? y + 1 : height - 1) * width;
    const yp2 = (y + 2 < height ? y + 2 : height - 1) * width;
    for (let x = 0; x < width; x += 1) {
      out[y0 + x] =
        (temp[ym2 + x] ?? 0) * GAUSS_5[0] +
        (temp[ym1 + x] ?? 0) * GAUSS_5[1] +
        (temp[y0 + x] ?? 0) * GAUSS_5[2] +
        (temp[yp1 + x] ?? 0) * GAUSS_5[3] +
        (temp[yp2 + x] ?? 0) * GAUSS_5[4];
    }
  }

  return out;
}

export interface DeblendedComponent {
  readonly xs: Int32Array;
  readonly ys: Int32Array;
  readonly vals: Float32Array;
  readonly count: number;
}

/**
 * Splits overlapping double/cluster blobs at clear intensity saddles (simplexy/SExtractor style).
 * Returns null when the blob represents a single unblended peak.
 */
export function deblendSaddleBlob(
  blobPixX: Int32Array,
  blobPixY: Int32Array,
  blobNet: Float32Array,
  count: number,
  threshold: number
): DeblendedComponent[] | null {
  if (count < 8 || count > 360) return null;

  const valMap = new Map<number, number>();
  for (let i = 0; i < count; i += 1) {
    valMap.set((blobPixY[i] ?? 0) * 65_536 + (blobPixX[i] ?? 0), blobNet[i] ?? 0);
  }

  const peaks: { readonly x: number; readonly y: number; readonly val: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const px = blobPixX[i] ?? 0;
    const py = blobPixY[i] ?? 0;
    const v = blobNet[i] ?? 0;
    if (v < threshold * 1.45) continue;

    let isMax = true;
    for (let dy = -1; dy <= 1 && isMax; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        const nv = valMap.get((py + dy) * 65_536 + (px + dx));
        if (nv !== undefined && nv > v) {
          isMax = false;
          break;
        }
      }
    }
    if (isMax) peaks.push({ x: px, y: py, val: v });
  }

  if (peaks.length < 2) return null;
  peaks.sort((a, b) => b.val - a.val);

  // Keep only peaks separated by at least 3px AND a genuine saddle dip <= 0.78 * min(peak1, peak2).
  const distinct: { readonly x: number; readonly y: number; readonly val: number }[] = [];
  for (const cand of peaks) {
    if (distinct.length >= 6) break;
    let separate = true;
    for (const prev of distinct) {
      const dist = Math.hypot(cand.x - prev.x, cand.y - prev.y);
      if (dist < 2.8) {
        separate = false;
        break;
      }
      const steps = Math.max(2, Math.ceil(dist * 1.5));
      let minLineVal = Infinity;
      for (let s = 1; s < steps; s += 1) {
        const t = s / steps;
        const lx = Math.round(prev.x + (cand.x - prev.x) * t);
        const ly = Math.round(prev.y + (cand.y - prev.y) * t);
        const lv = valMap.get(ly * 65_536 + lx) ?? 0;
        if (lv < minLineVal) minLineVal = lv;
      }
      const saddleLimit = Math.min(prev.val, cand.val) * 0.78;
      if (minLineVal > saddleLimit) {
        separate = false;
        break;
      }
    }
    if (separate) distinct.push(cand);
  }

  if (distinct.length < 2) return null;

  const bucketsX: number[][] = distinct.map(() => []);
  const bucketsY: number[][] = distinct.map(() => []);
  const bucketsV: number[][] = distinct.map(() => []);

  for (let i = 0; i < count; i += 1) {
    const px = blobPixX[i] ?? 0;
    const py = blobPixY[i] ?? 0;
    const v = blobNet[i] ?? 0;
    let bestP = 0;
    let bestD2 = Infinity;
    for (let p = 0; p < distinct.length; p += 1) {
      const pk = distinct[p];
      if (!pk) continue;
      const dx = px - pk.x;
      const dy = py - pk.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestP = p;
      }
    }
    bucketsX[bestP]?.push(px);
    bucketsY[bestP]?.push(py);
    bucketsV[bestP]?.push(v);
  }

  const out: DeblendedComponent[] = [];
  for (let p = 0; p < distinct.length; p += 1) {
    const bx = bucketsX[p] ?? [];
    if (bx.length < 2) continue;
    out.push({
      xs: Int32Array.from(bx),
      ys: Int32Array.from(bucketsY[p] ?? []),
      vals: Float32Array.from(bucketsV[p] ?? []),
      count: bx.length
    });
  }
  return out.length >= 2 ? out : null;
}

/**
 * Iterative Gaussian-windowed sub-pixel centroiding (SExtractor WIN_X/Y style)
 * minimizing halo asymmetry and neighbor wing pull.
 */
export function refineWindowedCentroid(
  netMap: Float32Array,
  width: number,
  height: number,
  initX: number,
  initY: number,
  fwhmPx: number
): readonly [number, number] {
  const sigmaW = Math.max(1.2, Math.min(4.5, fwhmPx * 0.85));
  const invTwoSigmaSq = 1 / (2 * sigmaW * sigmaW);
  const winR = Math.ceil(sigmaW * 2.4);

  let cx = initX;
  let cy = initY;
  for (let iter = 0; iter < 4; iter += 1) {
    let sumW = 0;
    let sumX = 0;
    let sumY = 0;
    const x0 = Math.max(0, Math.floor(cx - winR));
    const x1 = Math.min(width - 1, Math.ceil(cx + winR));
    const y0 = Math.max(0, Math.floor(cy - winR));
    const y1 = Math.min(height - 1, Math.ceil(cy + winR));

    for (let y = y0; y <= y1; y += 1) {
      const dy = y - cy;
      const row = y * width;
      for (let x = x0; x <= x1; x += 1) {
        const val = netMap[row + x] ?? 0;
        if (val <= 0) continue;
        const dx = x - cx;
        const r2 = dx * dx + dy * dy;
        const w = val * Math.exp(-r2 * invTwoSigmaSq);
        sumW += w;
        sumX += x * w;
        sumY += y * w;
      }
    }
    if (sumW <= 1e-6) break;
    const nx = sumX / sumW;
    const ny = sumY / sumW;
    if (Math.hypot(nx - cx, ny - cy) > 2.2) break;
    const step = Math.hypot(nx - cx, ny - cy);
    cx = nx;
    cy = ny;
    if (step < 0.008) break;
  }

  return [cx, cy];
}
