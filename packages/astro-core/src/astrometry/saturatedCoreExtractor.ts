import type { GlareMaskCircle, AutoMaskTileGrid } from "./types.ts";
import { isPointInAutoMaskGrid } from "./autoSkyMask.ts";
import { isInsideCanopyMask, isInsideGlareMask, type CanopyMaskGrid } from "./foregroundMask.ts";

export interface SaturatedCoreCandidate {
  readonly xs: Int32Array;
  readonly ys: Int32Array;
  readonly vals: Float32Array;
  readonly count: number;
  readonly peakVal: number;
  readonly haloFluxBoost: number;
  readonly seedX: number;
  readonly seedY: number;
}

export interface CoreLadderParams {
  readonly lum: Float32Array;
  readonly netMap: Float32Array;
  readonly rmsMap: Float32Array;
  readonly visited: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly insets: { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };
  readonly sigma: number;
  readonly sampleBg: (x: number, y: number) => number;
  readonly glareMasks: readonly GlareMaskCircle[];
  readonly canopyGrid: CanopyMaskGrid | null;
  readonly autoMaskGrid: AutoMaskTileGrid | null;
  readonly minSepPx: number;
}

const FLOOR_LADDER = [0.54, 0.72, 0.84, 0.92, 0.96] as const;

/**
 * Recovers bright/saturated stars embedded inside oversized reflection nebulae, diffraction halos,
 * or 1px coordinate gridlines using an adaptive threshold ladder instead of dropping wide regions.
 */
export function extractSaturatedCoresFromOversized(params: CoreLadderParams): SaturatedCoreCandidate[] {
  const {
    lum,
    netMap,
    rmsMap,
    visited,
    width,
    height,
    insets,
    sigma,
    sampleBg,
    glareMasks,
    canopyGrid,
    autoMaskGrid,
    minSepPx
  } = params;
  const minDim = Math.min(width, height);
  const coreVisited = new Uint8Array(width * height);
  const localMaxPeaks: {
    readonly idx: number;
    readonly x: number;
    readonly y: number;
    readonly val: number;
    readonly rawLum: number;
    readonly rank: number;
  }[] = [];

  for (let y = insets.top; y < height - insets.bottom; y += 1) {
    const row = y * width;
    for (let x = insets.left; x < width - insets.right; x += 1) {
      const idx = row + x;
      const val = netMap[idx] ?? 0;
      const rawL = lum[idx] ?? 0;
      const isSaturatedPlateau = rawL >= 242 && val >= 24;
      // Allow saturated stars inside giant nebulae even if primary BFS hit queueCap before reaching them.
      if (visited[idx] === 0 && !isSaturatedPlateau) continue;
      const localRms = rmsMap[idx] ?? 1;
      const localBg = sampleBg(x, y);
      const headroomFloor = Math.max(22, Math.min(72, (255 - localBg) * 0.34));
      const localMinVal = Math.max(headroomFloor, sigma * localRms * 2.2);
      if (val < localMinVal && !isSaturatedPlateau) continue;
      if (glareMasks.length > 0 && isInsideGlareMask(x, y, glareMasks)) continue;
      if (autoMaskGrid && isPointInAutoMaskGrid(x, y, width, height, autoMaskGrid)) continue;
      if (canopyGrid && isInsideCanopyMask(x, y, canopyGrid)) continue;

      const isNetMax =
        val >= (netMap[idx - width - 1] ?? 0) &&
        val >= (netMap[idx - width] ?? 0) &&
        val >= (netMap[idx - width + 1] ?? 0) &&
        val >= (netMap[idx - 1] ?? 0) &&
        val >= (netMap[idx + 1] ?? 0) &&
        val >= (netMap[idx + width - 1] ?? 0) &&
        val >= (netMap[idx + width] ?? 0) &&
        val >= (netMap[idx + width + 1] ?? 0);
      const isRawSatMax =
        rawL >= 244 &&
        rawL >= (lum[idx - width - 1] ?? 0) &&
        rawL >= (lum[idx - width] ?? 0) &&
        rawL >= (lum[idx - width + 1] ?? 0) &&
        rawL >= (lum[idx - 1] ?? 0) &&
        rawL >= (lum[idx + 1] ?? 0) &&
        rawL >= (lum[idx + width - 1] ?? 0) &&
        rawL >= (lum[idx + width] ?? 0) &&
        rawL >= (lum[idx + width + 1] ?? 0);
      if (isNetMax || isRawSatMax) {
        // Break ties on clipped white plateaus using local 5x5 integrated raw luminance so center pixels win.
        let sum5 = 0;
        for (let dy = -2; dy <= 2; dy += 2) {
          const sy = Math.max(0, Math.min(height - 1, y + dy)) * width;
          for (let dx = -2; dx <= 2; dx += 2) {
            const sx = Math.max(0, Math.min(width - 1, x + dx));
            sum5 += lum[sy + sx] ?? 0;
          }
        }
        const rank = (isSaturatedPlateau ? 40 : 0) + val + sum5 * 0.015;
        localMaxPeaks.push({ idx, x, y, val: Math.max(val, isSaturatedPlateau ? rawL * 0.7 : 0), rawLum: rawL, rank });
      }
    }
  }

  if (localMaxPeaks.length === 0) return [];
  localMaxPeaks.sort((a, b) => b.rank - a.rank);

  // Deduplicate plateau corners before BFS so each bright star runs the ladder once.
  const dedupSep = Math.max(7, minSepPx * 0.9);
  const dedupSepSq = dedupSep * dedupSep;
  const seeds: typeof localMaxPeaks = [];
  for (const cand of localMaxPeaks) {
    if (seeds.length >= 240) break;
    let tooClose = false;
    for (const prev of seeds) {
      const dx = cand.x - prev.x;
      const dy = cand.y - prev.y;
      if (dx * dx + dy * dy < dedupSepSq) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) seeds.push(cand);
  }

  const maxCoreR = Math.max(26, Math.round(minDim * 0.048));
  const maxCoreRSq = maxCoreR * maxCoreR;
  const maxArea = Math.min(2000, Math.max(400, Math.round(minDim * 2.2)));
  const queueX = new Int32Array(maxArea + 16);
  const queueY = new Int32Array(maxArea + 16);
  const out: SaturatedCoreCandidate[] = [];

  for (const seed of seeds) {
    if (coreVisited[seed.idx] !== 0) continue;
    const baseNet = netMap[seed.idx] ?? seed.val;
    const useRawMode = seed.rawLum >= 242 && baseNet < seed.rawLum * 0.72;
    const refField = useRawMode ? lum : netMap;
    const refVal = useRawMode ? seed.rawLum : baseNet;

    let chosenXs: Int32Array | null = null;
    let chosenYs: Int32Array | null = null;
    let chosenVals: Float32Array | null = null;
    let chosenCount = 0;

    for (let li = 0; li < FLOOR_LADDER.length; li += 1) {
      const frac = FLOOR_LADDER[li] ?? 0.54;
      const floor = Math.max(20, refVal * frac);
      const localStamp = new Int32Array(maxArea + 16);
      const seenSet = new Set<number>();
      let qHead = 0;
      let qTail = 0;
      queueX[qTail] = seed.x;
      queueY[qTail] = seed.y;
      seenSet.add(seed.idx);
      qTail += 1;

      let count = 0;
      let tooWide = false;
      const xsBuf = new Int32Array(maxArea);
      const ysBuf = new Int32Array(maxArea);
      const vsBuf = new Float32Array(maxArea);

      while (qHead < qTail) {
        const px = queueX[qHead] ?? 0;
        const py = queueY[qHead] ?? 0;
        qHead += 1;
        const pIdx = py * width + px;
        const pVal = refField[pIdx] ?? 0;
        if (count >= maxArea) {
          tooWide = true;
          break;
        }
        xsBuf[count] = px;
        ysBuf[count] = py;
        vsBuf[count] = Math.max(1, useRawMode ? pVal - Math.min(40, sampleBg(px, py) * 0.3) : pVal);
        localStamp[count] = pIdx;
        count += 1;

        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = py + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = px + dx;
            if (nx < 0 || nx >= width) continue;
            const rx = nx - seed.x;
            const ry = ny - seed.y;
            if (rx * rx + ry * ry > maxCoreRSq) continue;
            const nIdx = ny * width + nx;
            if (seenSet.has(nIdx)) continue;
            const nVal = refField[nIdx] ?? 0;
            if (nVal >= floor && nVal <= pVal * 1.12) {
              seenSet.add(nIdx);
              if (qTail < queueX.length) {
                queueX[qTail] = nx;
                queueY[qTail] = ny;
                qTail += 1;
              } else {
                tooWide = true;
                break;
              }
            }
          }
          if (tooWide) break;
        }
        if (tooWide) break;
      }

      if (!tooWide && count >= 3) {
        for (let i = 0; i < count; i += 1) {
          coreVisited[localStamp[i] ?? 0] = 1;
        }
        chosenXs = xsBuf.subarray(0, count);
        chosenYs = ysBuf.subarray(0, count);
        chosenVals = vsBuf.subarray(0, count);
        chosenCount = count;
        break;
      }
    }

    if (!chosenXs || !chosenYs || !chosenVals || chosenCount < 3) continue;

    // Estimate halo flux for clipped flat-top stars while skipping broad diffuse galaxy/nebula aprons.
    let haloFluxBoost = 1;
    if (seed.rawLum >= 242) {
      let satCount = 0;
      let ringSum = 0;
      let ringCnt = 0;
      const haloR = Math.min(18, Math.max(8, Math.round(Math.sqrt(chosenCount / Math.PI) * 1.5)));
      const haloRSq = haloR * haloR;
      const ringR = Math.min(26, haloR + 6);
      const y0 = Math.max(0, seed.y - ringR);
      const y1 = Math.min(height - 1, seed.y + ringR);
      const x0 = Math.max(0, seed.x - ringR);
      const x1 = Math.min(width - 1, seed.x + ringR);
      for (let y = y0; y <= y1; y += 1) {
        const dy = y - seed.y;
        const row = y * width;
        for (let x = x0; x <= x1; x += 1) {
          const dx = x - seed.x;
          const d2 = dx * dx + dy * dy;
          const lv = lum[row + x] ?? 0;
          if (d2 <= haloRSq && lv >= 210) satCount += 1;
          else if (d2 >= haloRSq * 1.15 && d2 <= ringR * ringR) {
            ringSum += lv;
            ringCnt += 1;
          }
        }
      }
      const ringMean = ringCnt > 0 ? ringSum / ringCnt : 0;
      // Only boost sharp saturated stars (not bright elliptical galaxy cores sitting inside broad halos).
      if (satCount > chosenCount * 0.5 && seed.rawLum >= ringMean * 1.9) {
        haloFluxBoost = Math.min(2.2, 1 + Math.sqrt(satCount / Math.max(12, chosenCount)) * 0.65);
      }
    }

    out.push({
      xs: chosenXs,
      ys: chosenYs,
      vals: chosenVals,
      count: chosenCount,
      peakVal: refVal,
      haloFluxBoost,
      seedX: seed.x,
      seedY: seed.y
    });
  }

  return out;
}
