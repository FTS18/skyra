import type { AutoMaskReason, AutoMaskTileGrid } from "./types.ts";

const MAX_DOWNSAMPLE_EDGE = 512;
const MAX_BORDER_SCAN_FRAC = 0.03;
const MAX_BORDER_SCAN_PX = 28;
const MAX_MASKED_FRACTION = 0.65;
const MAX_RELAXED_MASKED_FRACTION = 0.8;
const MIN_EFFECTIVE_MASKED_FRACTION = 0.015;
const MAD_TO_SIGMA = 1.4826;
const BASE_SCORE_THRESHOLD = 5.4;
const SOLID_EDGE_MAG_THRESHOLD = 14;

interface BorderInsets {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface TileFeatures {
  readonly cols: number;
  readonly rows: number;
  readonly meanLum: Float32Array;
  readonly edgeEnergy: Float32Array;
  readonly edgePxFrac: Float32Array;
  readonly lumaStd: Float32Array;
  readonly satMean: Float32Array;
  readonly clippedRatio: Float32Array;
  readonly warmExcess: Float32Array;
  readonly validTiles: Uint8Array;
  readonly baseMeanLum: number;
  readonly baseEdge: number;
  readonly madEdge: number;
  readonly baseEdgePxFrac: number;
  readonly baseStd: number;
  readonly madStd: number;
  readonly baseSat: number;
  readonly madSat: number;
  readonly baseWarm: number;
  readonly madWarm: number;
  readonly isDeepStarfield: boolean;
  readonly borderInsets: BorderInsets;
}

function percentile(values: Float32Array, length: number, q: number): number {
  if (length <= 0) return 0;
  const copy = values.slice(0, length);
  copy.sort();
  const idx = Math.max(0, Math.min(length - 1, Math.floor((length - 1) * q)));
  return copy[idx] ?? 0;
}

function quickMedian(values: Float32Array, length = values.length): number {
  if (length <= 0) return 0;
  const copy = values.slice(0, length);
  copy.sort();
  const mid = length >> 1;
  return length % 2 === 1 ? (copy[mid] ?? 0) : ((copy[mid - 1] ?? 0) + (copy[mid] ?? 0)) * 0.5;
}

function computeMad(values: Float32Array, median: number, length = values.length): number {
  if (length <= 0) return 0;
  const devs = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    devs[i] = Math.abs((values[i] ?? 0) - median);
  }
  return quickMedian(devs, length) * MAD_TO_SIGMA;
}

/**
 * Detects uniform extreme-luma borders (> 215 white or < 5 black) and sharp 1-3px
 * artificial screenshot frame lines along all 4 edges (up to 3% inward).
 */
export function detectAllEdgeFrameBorders(
  lum: Float32Array,
  width: number,
  height: number
): BorderInsets {
  const maxX = Math.min(MAX_BORDER_SCAN_PX, Math.floor(width * MAX_BORDER_SCAN_FRAC));
  const maxY = Math.min(MAX_BORDER_SCAN_PX, Math.floor(height * MAX_BORDER_SCAN_FRAC));
  const stepY = Math.max(1, Math.floor(height / 140));
  const stepX = Math.max(1, Math.floor(width / 140));
  const colScratch = new Float32Array(Math.ceil(height / stepY) + 2);
  const rowScratch = new Float32Array(Math.ceil(width / stepX) + 2);

  const sampleCol = (x: number): number => {
    let n = 0;
    for (let y = 0; y < height; y += stepY) {
      colScratch[n] = lum[y * width + x] ?? 0;
      n += 1;
    }
    return n;
  };
  const sampleRow = (y: number): number => {
    const rowOff = y * width;
    let n = 0;
    for (let x = 0; x < width; x += stepX) {
      rowScratch[n] = lum[rowOff + x] ?? 0;
      n += 1;
    }
    return n;
  };

  const lineStats = (
    buf: Float32Array,
    n: number
  ): { readonly med: number; readonly spread: number; readonly std: number } => {
    if (n < 12) return { med: 128, spread: 99, std: 99 };
    const sorted = buf.slice(0, n);
    sorted.sort();
    const med = sorted[n >> 1] ?? 0;
    const p10 = sorted[Math.floor(n * 0.1)] ?? med;
    const p90 = sorted[Math.floor(n * 0.9)] ?? med;
    let mean = 0;
    for (let i = 0; i < n; i += 1) mean += buf[i] ?? 0;
    mean /= n;
    let varSum = 0;
    for (let i = 0; i < n; i += 1) {
      const d = (buf[i] ?? 0) - mean;
      varSum += d * d;
    }
    return { med, spread: p90 - p10, std: Math.sqrt(varSum / n) };
  };

  const checkEdge = (
    count: number,
    maxLimit: number,
    sampleFn: (d: number) => { readonly buf: Float32Array; readonly n: number }
  ): number => {
    let depth = 0;
    while (depth < maxLimit) {
      const cur = sampleFn(depth);
      const s = lineStats(cur.buf, cur.n);
      const uniformWhite = s.med >= 215 && s.spread <= 38;
      const uniformBlack = s.med <= 5 && s.spread <= 8;
      if (uniformWhite || uniformBlack) {
        depth += 1;
        continue;
      }
      // Require multi-pixel interior persistence (depth + 4 and depth + 5) so single noise jumps never trim sky.
      if (depth < 3 && s.std <= 12 && s.spread <= 16 && depth + 5 < count) {
        const s4 = lineStats(sampleFn(depth + 4).buf, cur.n);
        const s5 = lineStats(sampleFn(depth + 5).buf, cur.n);
        if (Math.abs(s.med - s4.med) >= 42 && Math.abs(s.med - s5.med) >= 42) {
          depth += 1;
          continue;
        }
      }
      break;
    }
    return depth;
  };

  const left = checkEdge(width, maxX, (d) => ({ buf: colScratch, n: sampleCol(d) }));
  const right = checkEdge(width, maxX, (d) => ({ buf: colScratch, n: sampleCol(width - 1 - d) }));
  const top = checkEdge(height, maxY, (d) => ({ buf: rowScratch, n: sampleRow(d) }));
  const bottom = checkEdge(height, maxY, (d) => ({ buf: rowScratch, n: sampleRow(height - 1 - d) }));
  return { left, right, top, bottom };
}

function computeTileFeatures(
  rgba: Uint8ClampedArray | Uint8Array,
  lum: Float32Array,
  width: number,
  height: number,
  borderInsets: BorderInsets
): TileFeatures | null {
  const innerX0 = borderInsets.left;
  const innerY0 = borderInsets.top;
  const innerX1 = width - borderInsets.right;
  const innerY1 = height - borderInsets.bottom;
  const innerW = innerX1 - innerX0;
  const innerH = innerY1 - innerY0;
  if (innerW < 64 || innerH < 64) return null;

  // Box-average the unbordered interior so thin branches/wires and bright stars do not alias away.
  const scale = Math.min(1, MAX_DOWNSAMPLE_EDGE / Math.max(innerW, innerH));
  const dw = Math.max(48, Math.round(innerW * scale));
  const dh = Math.max(48, Math.round(innerH * scale));
  const dLum = new Float32Array(dw * dh);
  const dMaxLum = new Float32Array(dw * dh);
  const dSat = new Float32Array(dw * dh);
  const dWarm = new Float32Array(dw * dh);

  for (let y = 0; y < dh; y += 1) {
    const sy0 = innerY0 + Math.floor((y * innerH) / dh);
    const sy1 = Math.min(innerY1, Math.max(sy0 + 1, innerY0 + Math.ceil(((y + 1) * innerH) / dh)));
    const dRow = y * dw;
    for (let x = 0; x < dw; x += 1) {
      const sx0 = innerX0 + Math.floor((x * innerW) / dw);
      const sx1 = Math.min(innerX1, Math.max(sx0 + 1, innerX0 + Math.ceil(((x + 1) * innerW) / dw)));
      let sumL = 0;
      let maxL = 0;
      let sumSat = 0;
      let sumWarm = 0;
      let cnt = 0;
      for (let sy = sy0; sy < sy1; sy += 1) {
        const sRow = sy * width;
        for (let sx = sx0; sx < sx1; sx += 1) {
          const sIdx = sRow + sx;
          const off = sIdx * 4;
          const r = rgba[off] ?? 0;
          const g = rgba[off + 1] ?? 0;
          const b = rgba[off + 2] ?? 0;
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);
          const lv = lum[sIdx] ?? 0;
          sumL += lv;
          if (lv > maxL) maxL = lv;
          sumSat += maxC > 0 ? (maxC - minC) / maxC : 0;
          sumWarm += (r - b) / 255;
          cnt += 1;
        }
      }
      const inv = cnt > 0 ? 1 / cnt : 0;
      dLum[dRow + x] = sumL * inv;
      dMaxLum[dRow + x] = maxL;
      dSat[dRow + x] = sumSat * inv;
      dWarm[dRow + x] = sumWarm * inv;
    }
  }

  const aspect = dw / dh;
  const cols = aspect >= 1 ? 36 : Math.max(22, Math.round(36 * aspect));
  const rows = aspect >= 1 ? Math.max(22, Math.round(36 / aspect)) : 36;
  const totalTiles = cols * rows;

  const meanLumArr = new Float32Array(totalTiles);
  const edgeEnergy = new Float32Array(totalTiles);
  const edgePxFrac = new Float32Array(totalTiles);
  const lumaStd = new Float32Array(totalTiles);
  const satMean = new Float32Array(totalTiles);
  const clippedRatio = new Float32Array(totalTiles);
  const warmExcess = new Float32Array(totalTiles);
  const validTiles = new Uint8Array(totalTiles);

  for (let tr = 0; tr < rows; tr += 1) {
    const y0 = Math.max(1, Math.floor((tr * dh) / rows));
    const y1 = Math.min(dh - 1, Math.max(y0 + 1, Math.ceil(((tr + 1) * dh) / rows)));
    for (let tc = 0; tc < cols; tc += 1) {
      const x0 = Math.max(1, Math.floor((tc * dw) / cols));
      const x1 = Math.min(dw - 1, Math.max(x0 + 1, Math.ceil(((tc + 1) * dw) / cols)));
      let count = 0;
      let sumL = 0;
      let sumL2 = 0;
      let sumEdge = 0;
      let strongEdgePx = 0;
      let sumSat = 0;
      let sumWarm = 0;
      let clipped = 0;

      for (let y = y0; y < y1; y += 1) {
        const row = y * dw;
        const rowUp = (y - 1) * dw;
        const rowDn = (y + 1) * dw;
        for (let x = x0; x < x1; x += 1) {
          const idx = row + x;
          const v = dLum[idx] ?? 0;
          const gx =
            -(dLum[rowUp + x - 1] ?? v) +
            (dLum[rowUp + x + 1] ?? v) -
            2 * (dLum[row + x - 1] ?? v) +
            2 * (dLum[row + x + 1] ?? v) -
            (dLum[rowDn + x - 1] ?? v) +
            (dLum[rowDn + x + 1] ?? v);
          const gy =
            -(dLum[rowUp + x - 1] ?? v) -
            2 * (dLum[rowUp + x] ?? v) -
            (dLum[rowUp + x + 1] ?? v) +
            (dLum[rowDn + x - 1] ?? v) +
            2 * (dLum[rowDn + x] ?? v) +
            (dLum[rowDn + x + 1] ?? v);
          const mag = (Math.abs(gx) + Math.abs(gy)) * 0.25;

          sumL += v;
          sumL2 += v * v;
          sumEdge += mag;
          if (mag >= SOLID_EDGE_MAG_THRESHOLD) strongEdgePx += 1;
          sumSat += dSat[idx] ?? 0;
          sumWarm += dWarm[idx] ?? 0;
          if ((dMaxLum[idx] ?? v) > 245) clipped += 1;
          count += 1;
        }
      }

      const tIdx = tr * cols + tc;
      if (count <= 0) continue;
      validTiles[tIdx] = 1;
      const meanL = sumL / count;
      meanLumArr[tIdx] = meanL;
      edgeEnergy[tIdx] = sumEdge / count;
      edgePxFrac[tIdx] = strongEdgePx / count;
      lumaStd[tIdx] = Math.sqrt(Math.max(0, sumL2 / count - meanL * meanL));
      satMean[tIdx] = sumSat / count;
      clippedRatio[tIdx] = clipped / count;
      warmExcess[tIdx] = sumWarm / count;
    }
  }

  // Pick dominant open-sky baseline from the smoothest 15th-42nd percentile valid tiles anywhere in frame.
  const validIndices: number[] = [];
  for (let i = 0; i < totalTiles; i += 1) {
    if (validTiles[i] !== 0) validIndices.push(i);
  }
  const nValid = validIndices.length;
  const allLums = new Float32Array(nValid);
  const allSats = new Float32Array(nValid);
  const allWarms = new Float32Array(nValid);
  let maxClip = 0;
  let solidEdgeTileCount = 0;
  for (let i = 0; i < nValid; i += 1) {
    const idx = validIndices[i] ?? 0;
    allLums[i] = meanLumArr[idx] ?? 0;
    allSats[i] = satMean[idx] ?? 0;
    allWarms[i] = warmExcess[idx] ?? 0;
    if ((clippedRatio[idx] ?? 0) > maxClip) maxClip = clippedRatio[idx] ?? 0;
    if ((edgePxFrac[idx] ?? 0) >= 0.3) solidEdgeTileCount += 1;
  }
  const p25Lum = percentile(allLums, nValid, 0.25);
  const p75Lum = percentile(allLums, nValid, 0.75);
  const p75Sat = percentile(allSats, nValid, 0.75);
  const warmSpread = percentile(allWarms, nValid, 0.9) - percentile(allWarms, nValid, 0.1);
  // Deep-sky starfields have dark uniform background, low saturation, sparse pinpoint stars, and zero solid facades.
  const isDeepStarfield =
    p25Lum <= 18 &&
    p75Lum <= 30 &&
    p75Sat <= 0.25 &&
    warmSpread <= 0.14 &&
    maxClip < 0.1 &&
    solidEdgeTileCount === 0;

  validIndices.sort(
    (a, b) =>
      ((edgePxFrac[a] ?? 0) * 40 + (edgeEnergy[a] ?? 0) + (lumaStd[a] ?? 0) * 0.85) -
      ((edgePxFrac[b] ?? 0) * 40 + (edgeEnergy[b] ?? 0) + (lumaStd[b] ?? 0) * 0.85)
  );
  const lo = Math.floor(validIndices.length * 0.15);
  const hi = Math.max(lo + 6, Math.floor(validIndices.length * 0.42));
  const skySlice = validIndices.slice(lo, Math.min(validIndices.length, hi));
  const nSky = Math.max(1, skySlice.length);

  const skyLums = new Float32Array(nSky);
  const skyEdges = new Float32Array(nSky);
  const skyEdgeFracs = new Float32Array(nSky);
  const skyStds = new Float32Array(nSky);
  const skySats = new Float32Array(nSky);
  const skyWarms = new Float32Array(nSky);
  for (let k = 0; k < skySlice.length; k += 1) {
    const idx = skySlice[k] ?? 0;
    skyLums[k] = meanLumArr[idx] ?? 0;
    skyEdges[k] = edgeEnergy[idx] ?? 0;
    skyEdgeFracs[k] = edgePxFrac[idx] ?? 0;
    skyStds[k] = lumaStd[idx] ?? 0;
    skySats[k] = satMean[idx] ?? 0;
    skyWarms[k] = warmExcess[idx] ?? 0;
  }

  const baseMeanLum = quickMedian(skyLums, nSky);
  const baseEdge = quickMedian(skyEdges, nSky);
  const madEdge = Math.max(1.2, computeMad(skyEdges, baseEdge, nSky));
  const baseEdgePxFrac = quickMedian(skyEdgeFracs, nSky);
  const baseStd = quickMedian(skyStds, nSky);
  const madStd = Math.max(1.2, computeMad(skyStds, baseStd, nSky));
  const baseSat = quickMedian(skySats, nSky);
  const madSat = Math.max(0.03, computeMad(skySats, baseSat, nSky));
  const baseWarm = quickMedian(skyWarms, nSky);
  const madWarm = Math.max(0.035, computeMad(skyWarms, baseWarm, nSky));

  return {
    cols,
    rows,
    meanLum: meanLumArr,
    edgeEnergy,
    edgePxFrac,
    lumaStd,
    satMean,
    clippedRatio,
    warmExcess,
    validTiles,
    baseMeanLum,
    baseEdge,
    madEdge,
    baseEdgePxFrac,
    baseStd,
    madStd,
    baseSat,
    madSat,
    baseWarm,
    madWarm,
    isDeepStarfield,
    borderInsets
  };
}

function floodFillAndDilate(
  scores: Float32Array,
  cols: number,
  rows: number,
  threshold: number
): { readonly mask: Uint8Array; readonly maskedCount: number } {
  const total = cols * rows;
  const candidate = new Uint8Array(total);
  for (let i = 0; i < total; i += 1) {
    if ((scores[i] ?? 0) >= threshold) candidate[i] = 1;
  }

  // Close 1-tile smooth gaps (e.g. dark flat facade between lit windows and border) before seeding flood-fill.
  const bridged = new Uint8Array(candidate);
  for (let r = 1; r < rows - 1; r += 1) {
    for (let c = 1; c < cols - 1; c += 1) {
      const idx = r * cols + c;
      if (candidate[idx] !== 0) continue;
      const nCount =
        (candidate[(r - 1) * cols + c] ?? 0) +
        (candidate[(r + 1) * cols + c] ?? 0) +
        (candidate[r * cols + c - 1] ?? 0) +
        (candidate[r * cols + c + 1] ?? 0);
      if (nCount >= 3) bridged[idx] = 1;
    }
  }

  // Seed flood-fill per component from ALL 4 borders; drop tiny-stem interior blobs (< 3 border tiles)
  // so interior emission nebulae brushing 1-2 edge tiles never swallow the center of the frame.
  const visited = new Uint8Array(total);
  const kept = new Uint8Array(total);
  const queue = new Int32Array(total);

  const floodComponent = (startIdx: number) => {
    if (visited[startIdx] !== 0 || bridged[startIdx] === 0) return;
    let head = 0;
    let tail = 0;
    let borderTouches = 0;
    visited[startIdx] = 1;
    queue[tail] = startIdx;
    tail += 1;

    while (head < tail) {
      const idx = queue[head] ?? 0;
      head += 1;
      const r = Math.floor(idx / cols);
      const c = idx - r * cols;
      if (r === 0 || r === rows - 1 || c === 0 || c === cols - 1) borderTouches += 1;
      if (r > 0) {
        const n = idx - cols;
        if (visited[n] === 0 && bridged[n] !== 0) {
          visited[n] = 1;
          queue[tail] = n;
          tail += 1;
        }
      }
      if (r < rows - 1) {
        const n = idx + cols;
        if (visited[n] === 0 && bridged[n] !== 0) {
          visited[n] = 1;
          queue[tail] = n;
          tail += 1;
        }
      }
      if (c > 0) {
        const n = idx - 1;
        if (visited[n] === 0 && bridged[n] !== 0) {
          visited[n] = 1;
          queue[tail] = n;
          tail += 1;
        }
      }
      if (c < cols - 1) {
        const n = idx + 1;
        if (visited[n] === 0 && bridged[n] !== 0) {
          visited[n] = 1;
          queue[tail] = n;
          tail += 1;
        }
      }
    }

    if (borderTouches >= 3) {
      for (let i = 0; i < tail; i += 1) {
        const idx = queue[i] ?? 0;
        kept[idx] = 1;
      }
    }
  };

  for (let c = 0; c < cols; c += 1) {
    floodComponent(c);
    floodComponent((rows - 1) * cols + c);
  }
  for (let r = 1; r < rows - 1; r += 1) {
    floodComponent(r * cols);
    floodComponent(r * cols + cols - 1);
  }

  // Dilate connected foreground by 1 tile (4-neighbor) to suppress rooftop/branch halo leakage.
  const dilated = new Uint8Array(kept);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      if (kept[idx] !== 0) continue;
      const touchCardinal =
        (r > 0 && kept[(r - 1) * cols + c] !== 0) ||
        (r < rows - 1 && kept[(r + 1) * cols + c] !== 0) ||
        (c > 0 && kept[r * cols + c - 1] !== 0) ||
        (c < cols - 1 && kept[r * cols + c + 1] !== 0);
      if (touchCardinal) dilated[idx] = 1;
    }
  }

  let maskedCount = 0;
  for (let i = 0; i < total; i += 1) maskedCount += dilated[i] ?? 0;
  return { mask: dilated, maskedCount };
}

function buildScores(f: TileFeatures, blobCounts?: Float32Array): Float32Array {
  const total = f.cols * f.rows;
  const scores = new Float32Array(total);
  let medianBlob = 0;
  let madBlob = 1;
  if (blobCounts && blobCounts.length === total) {
    const nonZero = new Float32Array(total);
    let nzCount = 0;
    for (let i = 0; i < total; i += 1) {
      const c = blobCounts[i] ?? 0;
      if (c > 0) {
        nonZero[nzCount] = c;
        nzCount += 1;
      }
    }
    medianBlob = nzCount > 0 ? quickMedian(nonZero, nzCount) : 0;
    madBlob = Math.max(1, nzCount > 0 ? computeMad(nonZero, medianBlob, nzCount) : 1);
  }

  for (let i = 0; i < total; i += 1) {
    if (f.validTiles[i] === 0) continue;
    const meanL = f.meanLum[i] ?? 0;
    const edgeFrac = f.edgePxFrac[i] ?? 0;
    const edgeDelta = (f.edgeEnergy[i] ?? 0) - f.baseEdge;
    const stdDelta = (f.lumaStd[i] ?? 0) - f.baseStd;
    const satDelta = (f.satMean[i] ?? 0) - f.baseSat;
    const warmDelta = (f.warmExcess[i] ?? 0) - f.baseWarm;
    const clip = f.clippedRatio[i] ?? 0;

    // Detect pitch-black solid silhouettes (e.g. observatory dome, mountains, unlit trees) against
    // a brighter starry sky before dark-starfield protection skips them. Skip cool-blue dark panels
    // contrasted against warm skyglow comparisons and tiles that actually hold detected point sources.
    const notCoolStarPanel = !(f.baseWarm >= 0.12 && (f.warmExcess[i] ?? 0) <= -0.02);
    const tileBlobs = blobCounts ? (blobCounts[i] ?? 0) : 0;
    const isBrightSkyDome =
      tileBlobs === 0 &&
      f.baseMeanLum >= 40 &&
      meanL <= Math.min(26, f.baseMeanLum * 0.4) &&
      (f.lumaStd[i] ?? 0) <= Math.max(9, f.baseStd * 0.72);
    // Catch pitch-black silhouettes (observatory domes, dark trees) even against dark rural skies (baseMeanLum 16..39).
    const isDarkSkyDome =
      tileBlobs <= 1 &&
      f.baseMeanLum >= 16 &&
      meanL <= Math.min(12, f.baseMeanLum * 0.5) &&
      (f.lumaStd[i] ?? 0) <= Math.max(5.5, f.baseStd * 0.55);
    const isDarkHorizonSilhouette =
      notCoolStarPanel &&
      edgeFrac < 0.25 &&
      clip < 0.02 &&
      (isBrightSkyDome || isDarkSkyDome);
    if (isDarkHorizonSilhouette) {
      scores[i] = BASE_SCORE_THRESHOLD + 1.8;
      continue;
    }

    // Protect dark low-saturation starry sky patches (including dark blue halves of split comparison photos
    // where the washed-out skyglow side became the baseline) where pinpoint stars lift edge/std without facades.
    const darkerThanSkyglow = f.baseMeanLum >= 48 && meanL <= f.baseMeanLum * 0.82;
    const coolStarfieldHalf =
      f.baseMeanLum >= 48 &&
      meanL >= f.baseMeanLum * 0.52 &&
      meanL <= f.baseMeanLum * 0.9 &&
      (f.warmExcess[i] ?? 0) <= 0.08 &&
      clip < 0.035;
    const isDarkStarPatch =
      coolStarfieldHalf ||
      ((meanL <= 28 || darkerThanSkyglow) &&
        edgeFrac < 0.28 &&
        clip < 0.06 &&
        satDelta <= 0.16 &&
        warmDelta <= 0.14);
    if (isDarkStarPatch) continue;

    // Require sustained structural edge coverage AND meaningful relative contrast above the sky baseline
    // so globally textured/dense starfields (high baseEdge) and grainy sodium skyglow are not masked.
    const hasStructuralEdges = edgeFrac >= Math.max(0.14, f.baseEdgePxFrac + 0.09);
    const minEdgeDelta = Math.max(3.8, f.baseEdge * 0.95);
    const edgeTerm = edgeDelta > minEdgeDelta && hasStructuralEdges ? edgeDelta / f.madEdge : 0;
    const minStdDelta = Math.max(4.2, f.baseStd * 0.9);
    const stdTerm = stdDelta > minStdDelta && (hasStructuralEdges || clip >= 0.04) ? stdDelta / f.madStd : 0;
    const satTerm = satDelta > 0.16 && (edgeFrac >= 0.1 || clip >= 0.04) ? satDelta / f.madSat : 0;
    const minWarmDelta = Math.max(0.18, f.baseWarm * 0.45);
    const warmTerm =
      warmDelta > minWarmDelta && edgeDelta > minEdgeDelta && edgeFrac >= Math.max(0.18, f.baseEdgePxFrac + 0.12)
        ? warmDelta / f.madWarm
        : 0;
    // Tie moderate clipping to texture/edge context so a single bright star does not trip the mask.
    const clipTerm =
      clip >= 0.14
        ? 4.0 + Math.min(8, clip * 20)
        : clip >= 0.04 && (edgeDelta > 2.8 && hasStructuralEdges || stdDelta > 4.2 && edgeFrac >= 0.12)
          ? 2.2 + clip * 18
          : 0;

    let blobTerm = 0;
    if (blobCounts && blobCounts.length === total) {
      const count = blobCounts[i] ?? 0;
      const structuralSupport = hasStructuralEdges || clip >= 0.04 || warmDelta > 0.14 || satDelta > 0.16;
      if (count >= 4 && count > medianBlob + madBlob * 1.5 && structuralSupport) {
        blobTerm = Math.min(10, ((count - medianBlob) / madBlob) * 0.9);
      }
    }

    scores[i] =
      Math.max(0, edgeTerm) * 0.95 +
      Math.max(0, stdTerm) * 0.85 +
      Math.max(0, satTerm) * 0.35 +
      Math.max(0, warmTerm) * 0.4 +
      clipTerm +
      blobTerm;
  }

  return scores;
}

function emptyMask(f: TileFeatures, reason: AutoMaskReason): AutoMaskTileGrid {
  return {
    cols: f.cols,
    rows: f.rows,
    maskedTiles: new Uint8Array(f.cols * f.rows),
    maskedFraction: 0,
    maskedPct: 0,
    reason,
    borderInsets: f.borderInsets
  };
}

function finalizeMaskWithGuardrail(f: TileFeatures, scores: Float32Array): AutoMaskTileGrid {
  if (f.isDeepStarfield) {
    return emptyMask(f, "starfield_guard");
  }
  const total = f.cols * f.rows;
  let threshold = BASE_SCORE_THRESHOLD;
  let chosenMask: Uint8Array | null = null;
  let chosenCount = 0;
  let chosenReason: AutoMaskReason = "active";
  let bestRelaxedMask: Uint8Array | null = null;
  let bestRelaxedCount = total + 1;

  // Progressively relax threshold and retain the best bounded fallback instead of dropping to 0%.
  for (let attempt = 0; attempt < 14; attempt += 1) {
    const res = floodFillAndDilate(scores, f.cols, f.rows, threshold);
    const frac = res.maskedCount / total;
    if (frac <= MAX_MASKED_FRACTION) {
      chosenMask = res.mask;
      chosenCount = res.maskedCount;
      chosenReason = attempt === 0 ? "active" : "guardrail_relaxed";
      break;
    }
    if (frac <= MAX_RELAXED_MASKED_FRACTION && res.maskedCount < bestRelaxedCount) {
      bestRelaxedMask = res.mask;
      bestRelaxedCount = res.maskedCount;
    }
    threshold *= 1.28;
  }

  if (!chosenMask && bestRelaxedMask) {
    chosenMask = bestRelaxedMask;
    chosenCount = bestRelaxedCount;
    chosenReason = "guardrail_relaxed";
  }

  if (!chosenMask) {
    return emptyMask(f, "guardrail_exceeded");
  }
  if (chosenCount / total < MIN_EFFECTIVE_MASKED_FRACTION) {
    return emptyMask(f, "clean_sky");
  }

  const maskedFraction = chosenCount / total;
  return {
    cols: f.cols,
    rows: f.rows,
    maskedTiles: chosenMask,
    maskedFraction,
    maskedPct: Math.round(maskedFraction * 100),
    reason: chosenReason,
    borderInsets: f.borderInsets
  };
}

export interface AutoSkyMaskContext {
  readonly features: TileFeatures;
  readonly width: number;
  readonly height: number;
  readonly initialGrid: AutoMaskTileGrid;
}

/**
 * Builds an orientation-agnostic multi-feature non-sky tile mask seeded from all 4 image edges.
 * Pure starfields stay unmasked (0%) because baseline smoothness is estimated globally.
 */
export function buildInitialAutoSkyMask(
  rgba: Uint8ClampedArray | Uint8Array,
  lum: Float32Array,
  width: number,
  height: number
): AutoSkyMaskContext | null {
  const borderInsets = detectAllEdgeFrameBorders(lum, width, height);
  const features = computeTileFeatures(rgba, lum, width, height, borderInsets);
  if (!features) return null;
  const scores = buildScores(features);
  const initialGrid = finalizeMaskWithGuardrail(features, scores);
  return { features, width, height, initialGrid };
}

/**
 * Refines an auto sky mask using uncapped per-tile blob + rejection density counts so dense
 * facade/window/branch clusters connected to any border get sealed cleanly.
 */
export function refineAutoSkyMaskWithDensity(
  ctx: AutoSkyMaskContext,
  tileBlobCounts: Float32Array
): AutoMaskTileGrid {
  const { features } = ctx;
  let totalCount = 0;
  for (let i = 0; i < tileBlobCounts.length; i += 1) totalCount += tileBlobCounts[i] ?? 0;
  if (totalCount < 18) return ctx.initialGrid;
  const scores = buildScores(features, tileBlobCounts);
  return finalizeMaskWithGuardrail(features, scores);
}

/**
 * Convenience wrapper accepting point lists (e.g. external callers/tests).
 */
export function refineAutoSkyMaskWithBlobs(
  ctx: AutoSkyMaskContext,
  width: number,
  height: number,
  points: readonly { readonly x: number; readonly y: number }[]
): AutoMaskTileGrid {
  const { features } = ctx;
  const counts = new Float32Array(features.cols * features.rows);
  const { left, right, top, bottom } = features.borderInsets;
  const innerW = Math.max(1, width - left - right);
  const innerH = Math.max(1, height - top - bottom);
  for (const pt of points) {
    const c = Math.max(0, Math.min(features.cols - 1, Math.floor(((pt.x - left) / innerW) * features.cols)));
    const r = Math.max(0, Math.min(features.rows - 1, Math.floor(((pt.y - top) / innerH) * features.rows)));
    counts[r * features.cols + c] = (counts[r * features.cols + c] ?? 0) + 1;
  }
  return refineAutoSkyMaskWithDensity(ctx, counts);
}

export function mapPointToAutoMaskTile(
  x: number,
  y: number,
  width: number,
  height: number,
  grid: AutoMaskTileGrid
): readonly [number, number] {
  const { left, right, top, bottom } = grid.borderInsets;
  const innerW = Math.max(1, width - left - right);
  const innerH = Math.max(1, height - top - bottom);
  const c = Math.max(0, Math.min(grid.cols - 1, Math.floor(((x - left) / innerW) * grid.cols)));
  const r = Math.max(0, Math.min(grid.rows - 1, Math.floor(((y - top) / innerH) * grid.rows)));
  return [r, c];
}

export function hasStrongMaskedEdgeBand(grid: AutoMaskTileGrid, minFrac = 0.5): boolean {
  const { rows, cols, maskedTiles } = grid;
  if (rows <= 0 || cols <= 0 || grid.maskedFraction <= 0) return false;
  const bandR = Math.max(1, Math.floor(rows * 0.15));
  const bandC = Math.max(1, Math.floor(cols * 0.15));
  let top = 0;
  let bot = 0;
  let left = 0;
  let right = 0;
  for (let r = 0; r < bandR; r += 1) {
    for (let c = 0; c < cols; c += 1) if ((maskedTiles[r * cols + c] ?? 0) !== 0) top += 1;
  }
  for (let r = rows - bandR; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) if ((maskedTiles[r * cols + c] ?? 0) !== 0) bot += 1;
  }
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < bandC; c += 1) if ((maskedTiles[r * cols + c] ?? 0) !== 0) left += 1;
    for (let c = cols - bandC; c < cols; c += 1) if ((maskedTiles[r * cols + c] ?? 0) !== 0) right += 1;
  }
  const hTotal = bandR * cols;
  const vTotal = rows * bandC;
  return (
    top / hTotal >= minFrac ||
    bot / hTotal >= minFrac ||
    left / vTotal >= minFrac ||
    right / vTotal >= minFrac
  );
}

export function isPointInAutoMaskGrid(
  x: number,
  y: number,
  width: number,
  height: number,
  grid: AutoMaskTileGrid | null | undefined
): boolean {
  if (!grid || grid.maskedFraction <= 0) return false;
  const [r, c] = mapPointToAutoMaskTile(x, y, width, height, grid);
  return (grid.maskedTiles[r * grid.cols + c] ?? 0) !== 0;
}
