import type { GlareMaskCircle } from "./types.ts";

const MAX_AUTO_MASK_PCT = 45;
const MIN_EFFECTIVE_AUTO_MASK_PCT = 6;
const BAND_HEIGHT_FRAC = 0.03;

function sampleBandStats(
  rgba: Uint8ClampedArray | Uint8Array,
  lum: Float32Array,
  width: number,
  y0: number,
  y1: number
): {
  readonly medianLum: number;
  readonly medianWarm: number;
  readonly edgeDensity: number;
  readonly brightSpikeDensity: number;
} {
  const stepX = width > 800 ? 4 : 2;
  const stepY = Math.max(1, Math.min(2, y1 - y0));
  const lumSamples: number[] = [];
  const warmSamples: number[] = [];
  let edgeHits = 0;
  let total = 0;

  for (let y = y0; y < y1; y += stepY) {
    const rowOff = y * width;
    const prevRowOff = Math.max(0, y - 1) * width;
    for (let x = stepX; x < width - stepX; x += stepX) {
      const idx = rowOff + x;
      const cur = lum[idx] ?? 0;
      const left = lum[idx - 1] ?? cur;
      const up = lum[prevRowOff + x] ?? cur;
      const grad = Math.abs(cur - left) + Math.abs(cur - up);
      if (grad >= 22) edgeHits += 1;

      const off = idx * 4;
      lumSamples.push(cur);
      warmSamples.push((rgba[off] ?? 0) - (rgba[off + 2] ?? 0));
      total += 1;
    }
  }

  if (total === 0) {
    return { medianLum: 0, medianWarm: 0, edgeDensity: 0, brightSpikeDensity: 0 };
  }

  lumSamples.sort((a, b) => a - b);
  warmSamples.sort((a, b) => a - b);
  const mid = total >> 1;
  const medianLum = lumSamples[mid] ?? 0;
  const medianWarm = warmSamples[mid] ?? 0;

  let spikeHits = 0;
  const spikeCut = medianLum + 45;
  for (let i = 0; i < total; i += 1) {
    if ((lumSamples[i] ?? 0) >= spikeCut) spikeHits += 1;
  }

  return {
    medianLum,
    medianWarm,
    edgeDensity: edgeHits / total,
    brightSpikeDensity: spikeHits / total
  };
}

/**
 * Conservatively detects bottom urban skyline / building / foliage clutter so clean
 * all-sky astrophotos remain unmasked (0%) while campus/rooftop shots drop lit foreground.
 */
export function detectAutoHorizonMaskPct(
  rgba: Uint8ClampedArray | Uint8Array,
  lum: Float32Array,
  width: number,
  height: number
): number {
  if (width < 64 || height < 64) return 0;

  const refY0 = Math.floor(height * 0.05);
  const refY1 = Math.max(refY0 + 8, Math.floor(height * 0.28));
  const upper = sampleBandStats(rgba, lum, width, refY0, refY1);

  const bandPx = Math.max(8, Math.round(height * BAND_HEIGHT_FRAC));
  const minScanY = Math.floor(height * (1 - MAX_AUTO_MASK_PCT / 100));
  const bands: { readonly y0: number; readonly y1: number; readonly cluttered: boolean }[] = [];

  for (let y1 = height; y1 > minScanY; y1 -= bandPx) {
    const y0 = Math.max(minScanY, y1 - bandPx);
    if (y1 - y0 < 4) break;
    const stats = sampleBandStats(rgba, lum, width, y0, y1);
    const warmExcess = stats.medianWarm - upper.medianWarm;

    const strongEdges = stats.edgeDensity >= Math.max(0.11, upper.edgeDensity * 4.5 + 0.07);
    const windowSpikes =
      stats.brightSpikeDensity >= Math.max(0.02, upper.brightSpikeDensity * 5 + 0.015) &&
      stats.edgeDensity >= 0.055;
    const warmForeground = warmExcess >= 34 && stats.edgeDensity >= 0.065;
    // Dark rooftop/treeline silhouettes against bright city skyglow drop luminance sharply.
    const darkSilhouette =
      upper.medianLum >= 36 &&
      stats.medianLum <= upper.medianLum * 0.48 &&
      stats.edgeDensity >= Math.max(0.025, upper.edgeDensity * 2.8);

    bands.push({
      y0,
      y1,
      cluttered: strongEdges || windowSpikes || warmForeground || darkSilhouette
    });
  }

  // Walk bottom-up allowing one brief clear/dark strip (vignetted grass edge or sky notch between roofs).
  let maskedTopY = height;
  let consecutiveClean = 0;
  let clutteredCount = 0;
  for (let i = 0; i < bands.length; i += 1) {
    const band = bands[i];
    if (!band) continue;
    if (band.cluttered) {
      maskedTopY = band.y0;
      consecutiveClean = 0;
      clutteredCount += 1;
    } else {
      consecutiveClean += 1;
      if (consecutiveClean >= 2 || (clutteredCount === 0 && i >= 2)) break;
    }
  }

  if (clutteredCount === 0) return 0;
  const rawPct = Math.round(((height - maskedTopY) / height) * 100);
  if (rawPct < MIN_EFFECTIVE_AUTO_MASK_PCT) return 0;
  return Math.min(MAX_AUTO_MASK_PCT, rawPct + 2);
}

/**
 * Finds compact near-saturated white disks (full Moon, direct lamp blooms) on a 2x grid
 * requiring solid clipping, compact shape, and steep radial drop-off so bright textured
 * Milky Way cores or nebulae are not masked as glare.
 */
export function detectGlareMasks(
  lum: Float32Array,
  width: number,
  skyHeight: number,
  medianGlobalBg: number
): GlareMaskCircle[] {
  const hw = width >> 1;
  const hh = skyHeight >> 1;
  if (hw < 16 || hh < 16) return [];

  const minDim = Math.min(width, skyHeight);
  const brightCut = Math.max(226, medianGlobalBg + 140);
  const saturatedCut = 242;
  const minPatchCells = Math.max(28, Math.round((minDim * 0.014) ** 2 * 0.78));
  const visited = new Uint8Array(hw * hh);
  const qx = new Int32Array(Math.min(hw * hh, 25_000));
  const qy = new Int32Array(qx.length);
  const masks: GlareMaskCircle[] = [];

  for (let sy = 0; sy < hh; sy += 1) {
    for (let sx = 0; sx < hw; sx += 1) {
      const sIdx = sy * hw + sx;
      if (visited[sIdx] !== 0) continue;
      if ((lum[(sy * 2) * width + sx * 2] ?? 0) < brightCut) continue;

      visited[sIdx] = 1;
      let head = 0;
      let tail = 0;
      qx[tail] = sx;
      qy[tail] = sy;
      tail += 1;

      let count = 0;
      let satCount = 0;
      let sumX = 0;
      let sumY = 0;
      let maxLum = 0;
      let minX = sx;
      let maxX = sx;
      let minY = sy;
      let maxY = sy;

      while (head < tail) {
        const px = qx[head] ?? 0;
        const py = qy[head] ?? 0;
        head += 1;
        const val = lum[(py * 2) * width + px * 2] ?? 0;
        if (val > maxLum) maxLum = val;
        if (val >= saturatedCut) satCount += 1;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        sumX += px * 2;
        sumY += py * 2;
        count += 1;

        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = py + dy;
          if (ny < 0 || ny >= hh) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = px + dx;
            if (nx < 0 || nx >= hw) continue;
            const nIdx = ny * hw + nx;
            if (visited[nIdx] !== 0) continue;
            if ((lum[(ny * 2) * width + nx * 2] ?? 0) >= brightCut - 14) {
              visited[nIdx] = 1;
              if (tail < qx.length) {
                qx[tail] = nx;
                qy[tail] = ny;
                tail += 1;
              }
            }
          }
        }
      }

      if (count < minPatchCells || maxLum < 246) continue;

      const satFraction = satCount / count;
      if (satFraction < 0.35) continue;

      const bw = Math.max(1, maxX - minX + 1);
      const bh = Math.max(1, maxY - minY + 1);
      const aspect = Math.max(bw / bh, bh / bw);
      const bboxFill = count / (bw * bh);
      // Reject elongated Milky Way cloud ribbons or horizon glow bars.
      if (aspect > 2.2 || bboxFill < 0.42) continue;

      const cx = sumX / count;
      const cy = sumY / count;
      const effRadiusPx = Math.sqrt((count * 4) / Math.PI);
      const ringDist = Math.max(14, effRadiusPx * 2.3);
      const ringSamples: number[] = [];
      for (let i = 0; i < 8; i += 1) {
        const ang = (i * Math.PI) / 4;
        const rx = Math.round(cx + Math.cos(ang) * ringDist);
        const ry = Math.round(cy + Math.sin(ang) * ringDist);
        if (rx < 0 || rx >= width || ry < 0 || ry >= skyHeight) continue;
        ringSamples.push(lum[ry * width + rx] ?? 0);
      }
      if (ringSamples.length >= 3) {
        ringSamples.sort((a, b) => a - b);
        const ringMedian = ringSamples[ringSamples.length >> 1] ?? 0;
        if (maxLum - ringMedian < 65 || ringMedian > 185) continue;
      }

      const maskRadius = Math.max(
        minDim * 0.065,
        Math.min(minDim * 0.25, effRadiusPx * 3.2)
      );
      masks.push({ x: cx, y: cy, radiusPx: maskRadius });
    }
  }

  return masks;
}

export interface CanopyMaskGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly masked: Uint8Array;
}

/**
 * Flags 2D coarse cells occupied by overhanging tree canopy or textured foreground
 * (top, sides, or bottom) by comparing each cell against the smoothest 35% of cells.
 */
export function buildCanopyMaskGrid(
  rgba: Uint8ClampedArray | Uint8Array,
  lum: Float32Array,
  width: number,
  skyHeight: number
): CanopyMaskGrid | null {
  const minDim = Math.min(width, skyHeight);
  if (minDim < 96) return null;

  const cellSize = Math.max(24, Math.min(56, Math.round(minDim / 18)));
  const cols = Math.max(3, Math.ceil(width / cellSize));
  const rows = Math.max(3, Math.ceil(skyHeight / cellSize));
  const cellW = width / cols;
  const cellH = skyHeight / rows;
  const totalCells = cols * rows;

  const edgeDensities = new Float32Array(totalCells);
  const medLums = new Float32Array(totalCells);
  const medWarms = new Float32Array(totalCells);
  const lumScratch: number[] = [];
  const warmScratch: number[] = [];

  for (let r = 0; r < rows; r += 1) {
    const y0 = Math.floor(r * cellH);
    const y1 = Math.min(skyHeight, Math.ceil((r + 1) * cellH));
    for (let c = 0; c < cols; c += 1) {
      const x0 = Math.floor(c * cellW);
      const x1 = Math.min(width, Math.ceil((c + 1) * cellW));
      lumScratch.length = 0;
      warmScratch.length = 0;
      let edgeHits = 0;
      let samples = 0;

      for (let y = y0; y < y1; y += 2) {
        const rowOff = y * width;
        const prevRowOff = Math.max(0, y - 1) * width;
        for (let x = x0; x < x1; x += 2) {
          const idx = rowOff + x;
          const cur = lum[idx] ?? 0;
          const left = lum[Math.max(rowOff, idx - 1)] ?? cur;
          const up = lum[prevRowOff + x] ?? cur;
          if (Math.abs(cur - left) + Math.abs(cur - up) >= 22) edgeHits += 1;
          const off = idx * 4;
          lumScratch.push(cur);
          warmScratch.push((rgba[off] ?? 0) - (rgba[off + 2] ?? 0));
          samples += 1;
        }
      }

      const cellIdx = r * cols + c;
      if (samples === 0) continue;
      lumScratch.sort((a, b) => a - b);
      warmScratch.sort((a, b) => a - b);
      const mid = samples >> 1;
      edgeDensities[cellIdx] = edgeHits / samples;
      medLums[cellIdx] = lumScratch[mid] ?? 0;
      medWarms[cellIdx] = warmScratch[mid] ?? 0;
    }
  }

  // Reference the smoothest 35% of cells so overhanging top/side trees cannot pollute sky baseline.
  const order = Array.from({ length: totalCells }, (_, i) => i).sort(
    (a, b) => (edgeDensities[a] ?? 0) - (edgeDensities[b] ?? 0)
  );
  const refCount = Math.max(3, Math.floor(totalCells * 0.35));
  const refEdges = order.slice(0, refCount).map((i) => edgeDensities[i] ?? 0);
  const refLums = order
    .slice(0, refCount)
    .map((i) => medLums[i] ?? 0)
    .sort((a, b) => a - b);
  const refWarms = order
    .slice(0, refCount)
    .map((i) => medWarms[i] ?? 0)
    .sort((a, b) => a - b);

  const skyEdgeRef = refEdges[Math.min(refEdges.length - 1, Math.floor(refEdges.length * 0.7))] ?? 0;
  const skyLumRef = refLums[refLums.length >> 1] ?? 0;
  const skyWarmRef = refWarms[refWarms.length >> 1] ?? 0;

  const masked = new Uint8Array(totalCells);
  let flaggedCount = 0;

  for (let i = 0; i < totalCells; i += 1) {
    const edge = edgeDensities[i] ?? 0;
    const medLum = medLums[i] ?? 0;
    const warmExcess = (medWarms[i] ?? 0) - skyWarmRef;

    // Require dense multi-edge texture so grainy skyglow or tight asterisms are not masked as canopy.
    const heavyTexture = edge >= Math.max(0.28, skyEdgeRef * 6.0 + 0.18);
    const darkLeafEdge =
      skyLumRef >= 36 &&
      medLum <= skyLumRef * 0.50 &&
      edge >= Math.max(0.075, skyEdgeRef * 3.8 + 0.055);
    const warmFoliage = warmExcess >= 42 && edge >= Math.max(0.09, skyEdgeRef * 4.0 + 0.06);

    if (heavyTexture || darkLeafEdge || warmFoliage) {
      masked[i] = 1;
      flaggedCount += 1;
    }
  }

  // Avoid blanking an entire unusually textured frame (e.g. dense star cloud or extreme noise).
  if (flaggedCount === 0 || flaggedCount > totalCells * 0.78) return null;
  return { cols, rows, cellW, cellH, masked };
}

export function isInsideCanopyMask(x: number, y: number, grid: CanopyMaskGrid): boolean {
  const c = Math.max(0, Math.min(grid.cols - 1, Math.floor(x / grid.cellW)));
  const r = Math.max(0, Math.min(grid.rows - 1, Math.floor(y / grid.cellH)));
  return grid.masked[r * grid.cols + c] !== 0;
}

export interface FrameBorderInsets {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Detects uniform bright white or dead-black screenshot/letterbox borders (up to 3% per side)
 * so frame lines never skew background estimation or spawn false edge detections.
 */
export function detectFrameBorderInsets(
  lum: Float32Array,
  width: number,
  height: number
): FrameBorderInsets {
  const maxX = Math.min(28, Math.floor(width * 0.03));
  const maxY = Math.min(28, Math.floor(height * 0.03));
  const isUniformBar = (values: number[]): boolean => {
    if (values.length < 16) return false;
    values.sort((a, b) => a - b);
    const mid = values[values.length >> 1] ?? 0;
    const p10 = values[Math.floor(values.length * 0.1)] ?? mid;
    const p90 = values[Math.floor(values.length * 0.9)] ?? mid;
    const spread = p90 - p10;
    return (mid >= 215 && spread <= 40) || (mid <= 2.5 && spread <= 4);
  };
  const stepY = Math.max(1, Math.floor(height / 120));
  const stepX = Math.max(1, Math.floor(width / 120));
  const colStats = (x: number): number[] => {
    const out: number[] = [];
    for (let y = 0; y < height; y += stepY) out.push(lum[y * width + x] ?? 0);
    return out;
  };
  const rowStats = (y: number): number[] => {
    const out: number[] = [];
    const rowOff = y * width;
    for (let x = 0; x < width; x += stepX) out.push(lum[rowOff + x] ?? 0);
    return out;
  };

  let left = 0;
  while (left < maxX && isUniformBar(colStats(left))) left += 1;
  let right = 0;
  while (right < maxX && isUniformBar(colStats(width - 1 - right))) right += 1;
  let top = 0;
  while (top < maxY && isUniformBar(rowStats(top))) top += 1;
  let bottom = 0;
  while (bottom < maxY && isUniformBar(rowStats(height - 1 - bottom))) bottom += 1;

  return { left, right, top, bottom };
}

export function isInsideGlareMask(
  x: number,
  y: number,
  masks: readonly GlareMaskCircle[]
): boolean {
  for (const m of masks) {
    const dx = x - m.x;
    const dy = y - m.y;
    if (dx * dx + dy * dy <= m.radiusPx * m.radiusPx) {
      return true;
    }
  }
  return false;
}
