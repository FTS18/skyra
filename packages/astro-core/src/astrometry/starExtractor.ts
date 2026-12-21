import {
  buildInitialAutoSkyMask,
  detectAllEdgeFrameBorders,
  hasStrongMaskedEdgeBand,
  isPointInAutoMaskGrid,
  mapPointToAutoMaskTile,
  refineAutoSkyMaskWithDensity,
  type AutoSkyMaskContext
} from "./autoSkyMask.ts";
import {
  computeMatchedGaussianMap,
  deblendSaddleBlob,
  refineWindowedCentroid
} from "./extractPrimitives.ts";
import { extractSaturatedCoresFromOversized } from "./saturatedCoreExtractor.ts";
import {
  buildCanopyMaskGrid,
  detectGlareMasks,
  isInsideCanopyMask,
  isInsideGlareMask,
  type CanopyMaskGrid,
  type FrameBorderInsets
} from "./foregroundMask.ts";
import type {
  AutoMaskTileGrid,
  DetectedStarBlob,
  ExtractionChannelMode,
  GlareMaskCircle,
  NormalizedMaskRect,
  PhotoQualityMetrics,
  PhotoQualityRating,
  RejectedBlobReason,
  RejectedStarBlob,
  StarExtractionResult
} from "./types.ts";

export interface StarExtractionOptions {
  readonly maxStars?: number;
  readonly minStarSepPx?: number;
  readonly borderMarginPx?: number;
  readonly horizonMaskBottomPct?: number;
  readonly autoMaskHorizon?: boolean;
  readonly excludeRects?: readonly NormalizedMaskRect[];
  readonly channelMode?: ExtractionChannelMode;
  /** Optional linear floating-point luminance (e.g. from FITS) bypassing RGBA sRGB conversion. */
  readonly linearLum?: Float32Array;
}

const DEFAULT_MAX_STARS = 480;
const BG_CELL_TARGET_GRID = 20;
const MIN_CELL_PX = 16;
const MAX_CELL_PX = 64;
const MAD_TO_SIGMA = 1.4826;
const MAX_STACK_PIXELS = 400;
const MIN_HOT_PIXEL_NEIGHBOR_FRACTION = 0.14;
const MAX_TRAIL_AXIS_RATIO = 4.4;
const MAX_CLUSTER_NEIGHBORS = 5;
const TRAIL_ANGLE_TOL_RAD = (18 * Math.PI) / 180;
const MIN_NET_PEAK_COUNTS = 10;

const REJECT_REASON_CAP: Readonly<Record<RejectedBlobReason, number>> = {
  glare: 60,
  foliage: 80,
  warm: 80,
  cluster: 80,
  trail_angle: 60,
  artifact: 60
};

interface DensityTracker {
  readonly counts: Float32Array;
  readonly width: number;
  readonly height: number;
  readonly grid: AutoMaskTileGrid;
}

interface RejectedCollector {
  readonly items: Record<RejectedBlobReason, RejectedStarBlob[]>;
  readonly seen: Record<RejectedBlobReason, number>;
  density: DensityTracker | null;
}

function createRejectedCollector(density: DensityTracker | null = null): RejectedCollector {
  return {
    items: { glare: [], foliage: [], warm: [], cluster: [], trail_angle: [], artifact: [] },
    seen: { glare: 0, foliage: 0, warm: 0, cluster: 0, trail_angle: 0, artifact: 0 },
    density
  };
}

function clearRejectedCollector(collector: RejectedCollector): void {
  collector.items.glare.length = 0;
  collector.items.foliage.length = 0;
  collector.items.warm.length = 0;
  collector.items.cluster.length = 0;
  collector.items.trail_angle.length = 0;
  collector.items.artifact.length = 0;
  collector.seen.glare = 0;
  collector.seen.foliage = 0;
  collector.seen.warm = 0;
  collector.seen.cluster = 0;
  collector.seen.trail_angle = 0;
  collector.seen.artifact = 0;
  collector.density?.counts.fill(0);
}

function recordDensityPoint(tracker: DensityTracker | null, x: number, y: number): void {
  if (!tracker) return;
  const [r, c] = mapPointToAutoMaskTile(x, y, tracker.width, tracker.height, tracker.grid);
  const idx = r * tracker.grid.cols + c;
  tracker.counts[idx] = (tracker.counts[idx] ?? 0) + 1;
}

function flattenRejectedCollector(collector: RejectedCollector): RejectedStarBlob[] {
  return [
    ...collector.items.glare,
    ...collector.items.foliage,
    ...collector.items.warm,
    ...collector.items.cluster,
    ...collector.items.trail_angle,
    ...collector.items.artifact
  ];
}

interface BackgroundMesh {
  readonly cols: number;
  readonly rows: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly bgGrid: Float32Array;
  readonly rmsGrid: Float32Array;
  readonly warmGrid: Float32Array;
  readonly bgRGrid: Float32Array;
  readonly bgGGrid: Float32Array;
  readonly bgBGrid: Float32Array;
  readonly medianGlobalBg: number;
  readonly medianGlobalRms: number;
  readonly topBandBg: number;
  readonly bottomBandBg: number;
}

function quickMedian(values: Float32Array, length: number): number {
  if (length <= 0) return 0;
  const copy = values.subarray(0, length);
  copy.sort();
  const mid = length >> 1;
  return length % 2 === 1 ? (copy[mid] ?? 0) : ((copy[mid - 1] ?? 0) + (copy[mid] ?? 0)) * 0.5;
}

// Per-reason deterministic reservoir sampling prevents top-row noise from starving lower warm/cluster/glare diagnostics.
function pushRejected(
  collector: RejectedCollector,
  x: number,
  y: number,
  reason: RejectedBlobReason
): void {
  const seen = collector.seen[reason] + 1;
  collector.seen[reason] = seen;
  // Track uncapped spatial density for autoSkyMask refinement before reservoir capping.
  recordDensityPoint(collector.density, x, y);
  const list = collector.items[reason];
  const cap = REJECT_REASON_CAP[reason];
  if (list.length < cap) {
    list.push({ x, y, reason });
    return;
  }
  const slot = (Math.imul(seen, 2654435761) >>> 0) % seen;
  if (slot < cap) {
    list[slot] = { x, y, reason };
  }
}

function blobRankScore(b: DetectedStarBlob): number {
  // Rank primarily by integrated flux (standard astrometric photometry) with a mild shape/SNR tiebreaker
  // so bright stars embedded in nebula haze aren't demoted behind faint stars on dark corners.
  const snrTiebreak = Math.min(1.2, Math.max(0.9, b.snr / 12));
  // Demote diffuse low-SNR faint galaxy/nebula knots (e.g. M32 or Merope core) behind crisp stars,
  // never penalizing bright saturated stars (peak >= 200) whose SNR is lowered only by nebula background.
  const diffusePenalty =
    b.peak < 200 && b.snr < 16 && b.fwhmPx > 4.8
      ? 0.25
      : b.peak < 200 && b.snr < 20 && b.fwhmPx > 6.0
        ? 0.35
        : 1;
  const ridgePenalty =
    b.areaPx >= 140 && b.fwhmPx >= 10 && b.eccentricity >= 0.58 ? 0.05 : 1;
  // Demote elongated unsaturated blobs (nebula filament knots / diffraction lumps) behind crisp round stars.
  const knotPenalty =
    b.peak < 195 && b.eccentricity > 0.72 && b.areaPx >= 22 ? 0.22 : 1;
  return Math.max(1, b.flux) * snrTiebreak * (1 - 0.18 * b.eccentricity) * diffusePenalty * ridgePenalty * knotPenalty;
}

function computeQuickGlobalBgStats(
  lum: Float32Array,
  width: number,
  skyHeight: number,
  autoMaskGrid: AutoMaskTileGrid | null
): { readonly medianBg: number; readonly topBandBg: number; readonly bottomBandBg: number } {
  const stepX = Math.max(4, Math.floor(width / 64));
  const stepY = Math.max(4, Math.floor(skyHeight / 64));
  const all = new Float32Array(Math.ceil(width / stepX) * Math.ceil(skyHeight / stepY));
  const top = new Float32Array(all.length);
  const bot = new Float32Array(all.length);
  let na = 0;
  let nt = 0;
  let nb = 0;
  const topEnd = skyHeight * 0.35;
  const botStart = skyHeight * 0.7;
  for (let y = 0; y < skyHeight; y += stepY) {
    const row = y * width;
    for (let x = 0; x < width; x += stepX) {
      if (autoMaskGrid && isPointInAutoMaskGrid(x, y, width, skyHeight, autoMaskGrid)) continue;
      const v = lum[row + x] ?? 0;
      all[na] = v;
      na += 1;
      if (y < topEnd) {
        top[nt] = v;
        nt += 1;
      } else if (y >= botStart) {
        bot[nb] = v;
        nb += 1;
      }
    }
  }
  const med = na > 0 ? quickMedian(all, na) : 0;
  return {
    medianBg: med,
    topBandBg: nt > 0 ? quickMedian(top, nt) : med,
    bottomBandBg: nb > 0 ? quickMedian(bot, nb) : med
  };
}

function computeBackgroundMesh(
  lum: Float32Array,
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  skyHeight: number,
  autoMaskGrid: AutoMaskTileGrid | null = null
): BackgroundMesh {
  const minDim = Math.min(width, skyHeight);
  // Use fine 20x20 cells on bright/gradient urban skyglow so steep gradients track cleanly;
  // use coarser 12x12 cells on flat dark deep-sky frames so wide star halos don't inflate local medians.
  const preBg = minDim >= 360 ? computeQuickGlobalBgStats(lum, width, skyHeight, autoMaskGrid) : null;
  const isFlatDarkSky =
    preBg !== null && preBg.medianBg < 26 && Math.abs(preBg.bottomBandBg - preBg.topBandBg) < 14;
  const cellSize = isFlatDarkSky
    ? Math.max(40, Math.min(120, Math.round(minDim / 12)))
    : Math.max(MIN_CELL_PX, Math.min(MAX_CELL_PX, Math.round(minDim / BG_CELL_TARGET_GRID)));
  const cols = Math.max(2, Math.ceil(width / cellSize));
  const rows = Math.max(2, Math.ceil(skyHeight / cellSize));
  const cellW = width / cols;
  const cellH = skyHeight / rows;

  const bgGrid = new Float32Array(cols * rows);
  const rmsGrid = new Float32Array(cols * rows);
  const warmGrid = new Float32Array(cols * rows);
  const bgRGrid = new Float32Array(cols * rows);
  const bgGGrid = new Float32Array(cols * rows);
  const bgBGrid = new Float32Array(cols * rows);
  const populated = new Uint8Array(cols * rows);
  const scratch = new Float32Array(Math.ceil(cellW + 2) * Math.ceil(cellH + 2));
  const warmScratch = new Float32Array(scratch.length);
  const rScratch = new Float32Array(scratch.length);
  const gScratch = new Float32Array(scratch.length);
  const bScratch = new Float32Array(scratch.length);
  const devs = new Float32Array(scratch.length);

  for (let r = 0; r < rows; r += 1) {
    const y0 = Math.floor(r * cellH);
    const y1 = Math.min(skyHeight, Math.ceil((r + 1) * cellH));
    for (let c = 0; c < cols; c += 1) {
      const x0 = Math.floor(c * cellW);
      const x1 = Math.min(width, Math.ceil((c + 1) * cellW));
      let n = 0;
      for (let y = y0; y < y1; y += 2) {
        const rowOff = y * width;
        for (let x = x0; x < x1; x += 2) {
          if (autoMaskGrid && isPointInAutoMaskGrid(x, y, width, skyHeight, autoMaskGrid)) continue;
          const pIdx = rowOff + x;
          const off = pIdx * 4;
          const rv = rgba[off] ?? 0;
          const gv = rgba[off + 1] ?? 0;
          const bv = rgba[off + 2] ?? 0;
          scratch[n] = lum[pIdx] ?? 0;
          warmScratch[n] = (rv - bv) / 255;
          rScratch[n] = rv;
          gScratch[n] = gv;
          bScratch[n] = bv;
          n += 1;
        }
      }
      if (n < 4) continue;
      const med = quickMedian(scratch, n);
      for (let i = 0; i < n; i += 1) {
        devs[i] = Math.abs((scratch[i] ?? 0) - med);
      }
      const mad = quickMedian(devs, n);
      const rms = Math.max(0.85, mad * MAD_TO_SIGMA);

      // One 2.8-sigma clip pass prevents bright nebula/stars from pulling background up.
      const clipHigh = med + 2.8 * rms;
      let cn = 0;
      for (let i = 0; i < n; i += 1) {
        const v = scratch[i] ?? 0;
        if (v <= clipHigh) {
          scratch[cn] = v;
          cn += 1;
        }
      }
      const clippedMed = cn >= 4 ? quickMedian(scratch, cn) : med;
      for (let i = 0; i < cn; i += 1) {
        devs[i] = Math.abs((scratch[i] ?? 0) - clippedMed);
      }
      const clippedRms = cn >= 4 ? Math.max(0.75, quickMedian(devs, cn) * MAD_TO_SIGMA) : rms;

      const idx = r * cols + c;
      bgGrid[idx] = clippedMed;
      rmsGrid[idx] = clippedRms;
      warmGrid[idx] = quickMedian(warmScratch, n);
      bgRGrid[idx] = quickMedian(rScratch, n);
      bgGGrid[idx] = quickMedian(gScratch, n);
      bgBGrid[idx] = quickMedian(bScratch, n);
      populated[idx] = 1;
    }
  }

  const validBg = new Float32Array(cols * rows);
  const validRms = new Float32Array(cols * rows);
  const validWarm = new Float32Array(cols * rows);
  const validR = new Float32Array(cols * rows);
  const validG = new Float32Array(cols * rows);
  const validB = new Float32Array(cols * rows);
  let validCount = 0;
  for (let i = 0; i < cols * rows; i += 1) {
    if (populated[i] === 0) continue;
    validBg[validCount] = bgGrid[i] ?? 0;
    validRms[validCount] = rmsGrid[i] ?? 1;
    validWarm[validCount] = warmGrid[i] ?? 0;
    validR[validCount] = bgRGrid[i] ?? 0;
    validG[validCount] = bgGGrid[i] ?? 0;
    validB[validCount] = bgBGrid[i] ?? 0;
    validCount += 1;
  }
  const medianGlobalBg = validCount > 0 ? quickMedian(validBg, validCount) : 0;
  const medianGlobalRms = validCount > 0 ? quickMedian(validRms, validCount) : 1;
  const medianGlobalWarm = validCount > 0 ? quickMedian(validWarm, validCount) : 0;
  const medianGlobalR = validCount > 0 ? quickMedian(validR, validCount) : 0;
  const medianGlobalG = validCount > 0 ? quickMedian(validG, validCount) : 0;
  const medianGlobalB = validCount > 0 ? quickMedian(validB, validCount) : 0;

  // Fill fully masked foreground cells with unmasked sky medians so bilinear edges never bleed zeros or facades.
  for (let i = 0; i < cols * rows; i += 1) {
    if (populated[i] !== 0) continue;
    bgGrid[i] = medianGlobalBg;
    rmsGrid[i] = medianGlobalRms;
    warmGrid[i] = medianGlobalWarm;
    bgRGrid[i] = medianGlobalR;
    bgGGrid[i] = medianGlobalG;
    bgBGrid[i] = medianGlobalB;
  }

  const topRowsEnd = Math.max(1, Math.floor(rows * 0.35));
  const bottomRowsStart = Math.min(rows - 1, Math.floor(rows * 0.7));
  const topSamples = new Float32Array(topRowsEnd * cols);
  let topCount = 0;
  for (let i = 0; i < topRowsEnd * cols; i += 1) {
    if (populated[i] !== 0) {
      topSamples[topCount] = bgGrid[i] ?? 0;
      topCount += 1;
    }
  }
  const botSamples = new Float32Array((rows - bottomRowsStart) * cols);
  let botCount = 0;
  for (let i = bottomRowsStart * cols; i < rows * cols; i += 1) {
    if (populated[i] !== 0) {
      botSamples[botCount] = bgGrid[i] ?? 0;
      botCount += 1;
    }
  }
  return {
    cols,
    rows,
    cellW,
    cellH,
    bgGrid,
    rmsGrid,
    warmGrid,
    bgRGrid,
    bgGGrid,
    bgBGrid,
    medianGlobalBg,
    medianGlobalRms,
    topBandBg: topCount > 0 ? quickMedian(topSamples, topCount) : medianGlobalBg,
    bottomBandBg: botCount > 0 ? quickMedian(botSamples, botCount) : medianGlobalBg
  };
}

function sampleMesh(mesh: BackgroundMesh, x: number, y: number): readonly [number, number, number] {
  const gx = Math.max(0, Math.min(mesh.cols - 1.0001, x / mesh.cellW - 0.5));
  const gy = Math.max(0, Math.min(mesh.rows - 1.0001, y / mesh.cellH - 0.5));
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gy);
  const c1 = Math.min(mesh.cols - 1, c0 + 1);
  const r1 = Math.min(mesh.rows - 1, r0 + 1);
  const tx = gx - c0;
  const ty = gy - r0;

  const i00 = r0 * mesh.cols + c0;
  const i10 = r0 * mesh.cols + c1;
  const i01 = r1 * mesh.cols + c0;
  const i11 = r1 * mesh.cols + c1;

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  const bg =
    (mesh.bgGrid[i00] ?? 0) * w00 +
    (mesh.bgGrid[i10] ?? 0) * w10 +
    (mesh.bgGrid[i01] ?? 0) * w01 +
    (mesh.bgGrid[i11] ?? 0) * w11;
  const rms =
    (mesh.rmsGrid[i00] ?? 1) * w00 +
    (mesh.rmsGrid[i10] ?? 1) * w10 +
    (mesh.rmsGrid[i01] ?? 1) * w01 +
    (mesh.rmsGrid[i11] ?? 1) * w11;
  const warm =
    (mesh.warmGrid[i00] ?? 0) * w00 +
    (mesh.warmGrid[i10] ?? 0) * w10 +
    (mesh.warmGrid[i01] ?? 0) * w01 +
    (mesh.warmGrid[i11] ?? 0) * w11;
  return [bg, rms, warm];
}

// Rejects bright sky specks peeking through dark textured tree leaves by checking surrounding ring smoothness.
function hasRoughFoliageSurround(
  lum: Float32Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  fwhmPx: number,
  localBg: number
): boolean {
  const ringR = Math.max(7, Math.min(14, Math.round(fwhmPx * 2.8)));
  let sampled = 0;
  let roughEdges = 0;
  let darkSamples = 0;
  let brightSamples = 0;

  for (let i = 0; i < 16; i += 1) {
    const ang = (i * Math.PI) / 8;
    const sx = Math.round(cx + Math.cos(ang) * ringR);
    const sy = Math.round(cy + Math.sin(ang) * ringR);
    if (sx < 1 || sx >= width - 1 || sy < 1 || sy >= height - 1) continue;
    const idx = sy * width + sx;
    const cur = lum[idx] ?? 0;
    const left = lum[idx - 1] ?? cur;
    const up = lum[idx - width] ?? cur;
    const grad = Math.abs(cur - left) + Math.abs(cur - up);
    if (grad >= 18) roughEdges += 1;
    if (cur <= localBg - 18) darkSamples += 1;
    if (cur >= localBg + 35) brightSamples += 1;
    sampled += 1;
  }

  if (sampled < 8) return false;
  // Salt-and-pepper / stretched monochrome DSS noise mixes extreme bright and dark specks;
  // contiguous tree foliage stays predominantly dark without bright background spikes.
  if (brightSamples / sampled >= 0.25) return false;
  const edgeFrac = roughEdges / sampled;
  const darkFrac = darkSamples / sampled;
  // Require real dark silhouettes below sky background (tree leaves/branches) so crowded Milky Way
  // starfields and reflection nebulae don't get falsely dropped as foliage.
  return (edgeFrac >= 0.54 && darkFrac >= 0.32) || (localBg >= 36 && darkFrac >= 0.45 && edgeFrac >= 0.38);
}

// Rejects unsaturated emission-nebula knots, shock-ridge lumps, or gridline intersections where a continuous
// bright band slices across the surrounding annulus (3+ contiguous/repeated elevated samples, never a single neighbor star).
function hasFilamentRidgeSurround(
  lum: Float32Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  fwhmPx: number,
  localBg: number,
  peak: number
): boolean {
  const ringR = Math.max(7, Math.min(22, Math.round(fwhmPx * 2.6)));
  const vals = new Float32Array(16);
  let sampled = 0;
  for (let i = 0; i < 16; i += 1) {
    const ang = (i * Math.PI) / 8;
    const sx = Math.round(cx + Math.cos(ang) * ringR);
    const sy = Math.round(cy + Math.sin(ang) * ringR);
    if (sx < 0 || sx >= width || sy < 0 || sy >= height) continue;
    vals[sampled] = lum[sy * width + sx] ?? 0;
    sampled += 1;
  }
  if (sampled < 10) return false;
  const sorted = vals.subarray(0, sampled).slice().sort();
  const ringMed = sorted[sampled >> 1] ?? 0;
  const p80Idx = Math.min(sampled - 1, Math.floor(sampled * 0.78));
  const ringP80 = sorted[p80Idx] ?? 0;
  const elevFloor = Math.max(localBg + 40, ringMed + 36);
  let elevatedCount = 0;
  for (let i = 0; i < sampled; i += 1) {
    if ((vals[i] ?? 0) >= elevFloor) elevatedCount += 1;
  }
  return (
    elevatedCount >= 3 &&
    ringP80 > localBg + 42 &&
    ringP80 - ringMed > 36 &&
    peak < (ringP80 - localBg) + 95
  );
}

function sampleMeshRgb(mesh: BackgroundMesh, x: number, y: number): readonly [number, number, number] {
  const gx = Math.max(0, Math.min(mesh.cols - 1.0001, x / mesh.cellW - 0.5));
  const gy = Math.max(0, Math.min(mesh.rows - 1.0001, y / mesh.cellH - 0.5));
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gy);
  const c1 = Math.min(mesh.cols - 1, c0 + 1);
  const r1 = Math.min(mesh.rows - 1, r0 + 1);
  const tx = gx - c0;
  const ty = gy - r0;
  const i00 = r0 * mesh.cols + c0;
  const i10 = r0 * mesh.cols + c1;
  const i01 = r1 * mesh.cols + c0;
  const i11 = r1 * mesh.cols + c1;
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;
  return [
    (mesh.bgRGrid[i00] ?? 0) * w00 + (mesh.bgRGrid[i10] ?? 0) * w10 + (mesh.bgRGrid[i01] ?? 0) * w01 + (mesh.bgRGrid[i11] ?? 0) * w11,
    (mesh.bgGGrid[i00] ?? 0) * w00 + (mesh.bgGGrid[i10] ?? 0) * w10 + (mesh.bgGGrid[i01] ?? 0) * w01 + (mesh.bgGGrid[i11] ?? 0) * w11,
    (mesh.bgBGrid[i00] ?? 0) * w00 + (mesh.bgBGrid[i10] ?? 0) * w10 + (mesh.bgBGrid[i01] ?? 0) * w01 + (mesh.bgBGrid[i11] ?? 0) * w11
  ];
}

// Rejects unsaturated narrowband emission knots (H-alpha crimson, OIII cyan/teal, SII magenta/green)
// using background-subtracted net RGB excess so white stars on blue twilight or sodium skyglow stay intact.
function isNarrowbandEmissionKnot(
  dr: number,
  dg: number,
  db: number,
  maxRaw: number,
  peak: number,
  eccentricity: number,
  areaPx: number
): boolean {
  if (maxRaw >= 235 || peak >= 225) return false;
  const nr = Math.max(0, dr);
  const ng = Math.max(0, dg);
  const nb = Math.max(0, db);
  const maxN = Math.max(nr, ng, nb);
  if (maxN < 24) return false;
  const minN = Math.min(nr, ng, nb);
  const netSat = (maxN - minN) / maxN;
  if (netSat < 0.45) return false;
  // Non-blackbody green/teal/OIII knots have virtually no real-star equivalent.
  if (ng >= nr && (ng >= nb || nb >= nr) && netSat > 0.56) return true;
  if (ng > nr && ng > nb && netSat > 0.46) return true;
  // Pure narrowband blue/violet/magenta emission knots or elongated H-alpha clumps.
  if (nb > nr && netSat > 0.62 && (eccentricity > 0.52 || areaPx >= 22)) return true;
  if (nr > ng && nr > nb && netSat > 0.72 && peak < 210) return true;
  if (nr > ng && nr > nb && netSat > 0.58 && (eccentricity > 0.60 || areaPx >= 30)) return true;
  return false;
}

function isInsideExcludeRects(
  cx: number,
  cy: number,
  width: number,
  height: number,
  rects: readonly NormalizedMaskRect[]
): boolean {
  if (rects.length === 0) return false;
  const nx = cx / Math.max(1, width);
  const ny = cy / Math.max(1, height);
  for (const r of rects) {
    if (nx >= r.x && nx <= r.x + r.w && ny >= r.y && ny <= r.y + r.h) return true;
  }
  return false;
}

function buildStarBlobFromPixels(
  blobPixX: Int32Array,
  blobPixY: Int32Array,
  blobNet: Float32Array,
  count: number,
  lum: Float32Array,
  rmsMap: Float32Array,
  netMap: Float32Array,
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  mesh: BackgroundMesh,
  strictUrbanArtifacts: boolean,
  glareMasks: readonly GlareMaskCircle[],
  canopyGrid: CanopyMaskGrid | null,
  autoMaskGrid: AutoMaskTileGrid | null,
  rejected: RejectedCollector,
  bypassFoliage = false,
  fluxMultiplier = 1,
  checkRgbChroma = false
): DetectedStarBlob | null {
  let flux = 0;
  let sumX = 0;
  let sumY = 0;
  let peak = 0;
  let peakX = blobPixX[0] ?? 0;
  let peakY = blobPixY[0] ?? 0;
  let localRmsSum = 0;
  let warmthSum = 0;

  for (let i = 0; i < count; i += 1) {
    const w = Math.max(0, blobNet[i] ?? 0);
    const px = blobPixX[i] ?? 0;
    const py = blobPixY[i] ?? 0;
    const pIdx = py * width + px;
    const off = pIdx * 4;
    flux += w;
    sumX += px * w;
    sumY += py * w;
    warmthSum += ((rgba[off] ?? 0) - (rgba[off + 2] ?? 0)) * w;
    localRmsSum += rmsMap[pIdx] ?? 1;
    if (w > peak) {
      peak = w;
      peakX = px;
      peakY = py;
    }
  }
  if (flux <= 0) return null;

  let cx = sumX / flux;
  let cy = sumY / flux;
  if (glareMasks.length > 0 && isInsideGlareMask(cx, cy, glareMasks)) {
    pushRejected(rejected, cx, cy, "glare");
    return null;
  }
  if (autoMaskGrid && isPointInAutoMaskGrid(cx, cy, width, height, autoMaskGrid)) {
    pushRejected(rejected, cx, cy, "foliage");
    return null;
  }
  if (canopyGrid && isInsideCanopyMask(cx, cy, canopyGrid)) {
    pushRejected(rejected, cx, cy, "foliage");
    return null;
  }

  const meanRms = localRmsSum / count;
  const snr = peak / Math.max(0.5, meanRms);
  if (peak < MIN_NET_PEAK_COUNTS) {
    pushRejected(rejected, cx, cy, "artifact");
    return null;
  }

  // Reject 1px CMOS hot pixels: real stars deposit measurable energy into 3x3 neighbors.
  let ring3x3 = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    const ny = peakY + dy;
    if (ny < 0 || ny >= height) continue;
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const nx = peakX + dx;
      if (nx < 0 || nx >= width) continue;
      ring3x3 += Math.max(0, netMap[ny * width + nx] ?? 0);
    }
  }
  const neighborFraction = ring3x3 / Math.max(1e-3, ring3x3 + peak);
  if (count === 1 && neighborFraction < MIN_HOT_PIXEL_NEIGHBOR_FRACTION) {
    pushRejected(rejected, cx, cy, "artifact");
    return null;
  }

  let mxx = 0;
  let myy = 0;
  let mxy = 0;
  for (let i = 0; i < count; i += 1) {
    const w = Math.max(0, blobNet[i] ?? 0);
    const dx = (blobPixX[i] ?? 0) - cx;
    const dy = (blobPixY[i] ?? 0) - cy;
    mxx += w * dx * dx;
    myy += w * dy * dy;
    mxy += w * dx * dy;
  }
  mxx /= flux;
  myy /= flux;
  mxy /= flux;

  const trace = mxx + myy;
  const disc = Math.sqrt(Math.max(0, (mxx - myy) * (mxx - myy) + 4 * mxy * mxy));
  const lambdaMax = Math.max(0.18, (trace + disc) * 0.5);
  const lambdaMin = Math.max(0.18, (trace - disc) * 0.5);
  const axisRatio = Math.sqrt(lambdaMax / lambdaMin);
  if (axisRatio > MAX_TRAIL_AXIS_RATIO) {
    pushRejected(rejected, cx, cy, "artifact");
    return null;
  }

  const fwhmPx = 2.355 * Math.sqrt((lambdaMax + lambdaMin) * 0.5);
  if (strictUrbanArtifacts && (count < 3 || fwhmPx < 1.35)) {
    pushRejected(rejected, cx, cy, "artifact");
    return null;
  }

  // Refine sub-pixel centroid with iterative Gaussian windowing (WIN_X/Y) for ~0.05-0.15 px accuracy.
  if (count >= 4) {
    const [wx, wy] = refineWindowedCentroid(netMap, width, height, cx, cy, fwhmPx);
    cx = wx;
    cy = wy;
  }

  const eccentricity = Math.sqrt(Math.max(0, 1 - lambdaMin / lambdaMax));
  // Reject extended elongated nebula shock filaments/knots masquerading as giant saturated stars.
  if (count >= 140 && fwhmPx >= 10 && eccentricity >= 0.58 && peak < 238) {
    pushRejected(rejected, cx, cy, "artifact");
    return null;
  }
  const trailAngleRad = 0.5 * Math.atan2(2 * mxy, mxx - myy);

  const warmth = Math.max(-1, Math.min(1, warmthSum / Math.max(1, flux * 255)));
  const [localBg, , localBgWarm] = sampleMesh(mesh, cx, cy);
  if (checkRgbChroma) {
    const rx = Math.max(0, Math.min(width - 1, Math.round(cx)));
    const ry = Math.max(0, Math.min(height - 1, Math.round(cy)));
    const pOff = (ry * width + rx) * 4;
    const rawR = rgba[pOff] ?? 0;
    const rawG = rgba[pOff + 1] ?? 0;
    const rawB = rgba[pOff + 2] ?? 0;
    const [bgR, bgG, bgB] = sampleMeshRgb(mesh, cx, cy);
    if (
      isNarrowbandEmissionKnot(
        rawR - bgR,
        rawG - bgG,
        rawB - bgB,
        Math.max(rawR, rawG, rawB),
        peak,
        eccentricity,
        count
      )
    ) {
      pushRejected(rejected, cx, cy, "artifact");
      return null;
    }
  }
  if (peak < 215 && snr < 90 && hasFilamentRidgeSurround(lum, width, height, cx, cy, fwhmPx, localBg, peak)) {
    pushRejected(rejected, cx, cy, "artifact");
    return null;
  }
  const isCleanBrightAnchor = (snr >= 8.5 && eccentricity < 0.65 && count >= 3) || (peak >= 140 && eccentricity < 0.72 && count >= 4);
  // Dark low-background frames (e.g. telescope plates) do not have illuminated tree canopies.
  const checkFoliage = !bypassFoliage && (strictUrbanArtifacts || localBg >= 24) && !isCleanBrightAnchor;
  if (checkFoliage && hasRoughFoliageSurround(lum, width, height, cx, cy, fwhmPx, localBg)) {
    pushRejected(rejected, cx, cy, "foliage");
    return null;
  }
  const relativeWarmth = warmth - localBgWarm;

  // Reject sodium-lit tree twigs, cables, and warm roof edges relative to local sky cast while keeping compact red stars.
  if (
    (relativeWarmth > 0.34 && eccentricity > 0.78 && count >= 14) ||
    (relativeWarmth > 0.42 && count >= 24 && peak < 185) ||
    (warmth > 0.58 && eccentricity > 0.85 && count >= 24) ||
    (warmth > 0.72 && count >= 42 && peak < 155)
  ) {
    pushRejected(rejected, cx, cy, "warm");
    return null;
  }

  return {
    x: cx,
    y: cy,
    peak,
    flux: flux * fluxMultiplier,
    fwhmPx,
    eccentricity,
    snr,
    trailAngleRad,
    areaPx: count,
    warmth
  };
}

function extractCandidatesAtSigma(
  lum: Float32Array,
  netMap: Float32Array,
  detectMap: Float32Array,
  rmsMap: Float32Array,
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  sigma: number,
  insets: FrameBorderInsets,
  mesh: BackgroundMesh,
  strictUrbanArtifacts: boolean,
  glareMasks: readonly GlareMaskCircle[],
  canopyGrid: CanopyMaskGrid | null,
  autoMaskGrid: AutoMaskTileGrid | null,
  minSepPx: number,
  rejected: RejectedCollector,
  checkRgbChroma = false
): DetectedStarBlob[] {
  const minDim = Math.min(width, height);
  const maxBlobArea = Math.max(90, Math.round(minDim * 0.22));
  const visited = new Uint8Array(width * height);
  // Larger BFS queue prevents giant saturated halos / gridlines from fracturing into low-peak edge slivers.
  const queueCap = Math.min(8192, Math.max(MAX_STACK_PIXELS + 16, width * 2));
  const queueX = new Int32Array(queueCap);
  const queueY = new Int32Array(queueCap);
  const blobPixX = new Int32Array(MAX_STACK_PIXELS);
  const blobPixY = new Int32Array(MAX_STACK_PIXELS);
  const blobNet = new Float32Array(MAX_STACK_PIXELS);
  const results: DetectedStarBlob[] = [];
  const brightNebulaSeeds: { readonly x: number; readonly y: number; readonly peakVal: number }[] = [];

  for (let sy = insets.top; sy < height - insets.bottom; sy += 1) {
    for (let sx = insets.left; sx < width - insets.right; sx += 1) {
      const startIdx = sy * width + sx;
      if (visited[startIdx] !== 0) continue;
      const threshold = sigma * (rmsMap[startIdx] ?? 1);
      if ((detectMap[startIdx] ?? 0) < threshold) continue;

      visited[startIdx] = 1;
      let qHead = 0;
      let qTail = 0;
      queueX[qTail] = sx;
      queueY[qTail] = sy;
      qTail += 1;

      let count = 0;
      let oversized = false;
      let regionMax = 0;
      let regionMaxX = sx;
      let regionMaxY = sy;

      while (qHead < qTail) {
        const px = queueX[qHead] ?? 0;
        const py = queueY[qHead] ?? 0;
        qHead += 1;
        const rawVal = netMap[py * width + px] ?? 0;
        if (rawVal > regionMax) {
          regionMax = rawVal;
          regionMaxX = px;
          regionMaxY = py;
        }

        if (count < MAX_STACK_PIXELS) {
          blobPixX[count] = px;
          blobPixY[count] = py;
          blobNet[count] = rawVal;
          count += 1;
        }
        if (count > maxBlobArea) {
          oversized = true;
        }

        for (let dy = -1; dy <= 1; dy += 1) {
          const ny = py + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx += 1) {
            if (dx === 0 && dy === 0) continue;
            const nx = px + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (visited[nIdx] !== 0) continue;
            if ((detectMap[nIdx] ?? 0) >= threshold * 0.68) {
              visited[nIdx] = 1;
              if (qTail < queueX.length) {
                queueX[qTail] = nx;
                queueY[qTail] = ny;
                qTail += 1;
              }
            }
          }
        }
      }

      if (oversized) {
        if (
          regionMax >= Math.max(28, threshold * 2.1) &&
          !isInsideGlareMask(regionMaxX, regionMaxY, glareMasks) &&
          !(autoMaskGrid && isPointInAutoMaskGrid(regionMaxX, regionMaxY, width, height, autoMaskGrid)) &&
          !(canopyGrid && isInsideCanopyMask(regionMaxX, regionMaxY, canopyGrid))
        ) {
          brightNebulaSeeds.push({ x: regionMaxX, y: regionMaxY, peakVal: regionMax });
        }
        continue;
      }
      if (count === 0) continue;

      // Deblend overlapping doubles / tight clusters at clear intensity saddles before centroiding.
      const splitParts = deblendSaddleBlob(blobPixX, blobPixY, blobNet, count, threshold);
      if (splitParts) {
        for (const part of splitParts) {
          const blob = buildStarBlobFromPixels(
            part.xs,
            part.ys,
            part.vals,
            part.count,
            lum,
            rmsMap,
            netMap,
            rgba,
            width,
            height,
            mesh,
            strictUrbanArtifacts,
            glareMasks,
            canopyGrid,
            autoMaskGrid,
            rejected,
            false,
            1,
            checkRgbChroma
          );
          if (blob) results.push(blob);
        }
        continue;
      }

      const blob = buildStarBlobFromPixels(
        blobPixX,
        blobPixY,
        blobNet,
        count,
        lum,
        rmsMap,
        netMap,
        rgba,
        width,
        height,
        mesh,
        strictUrbanArtifacts,
        glareMasks,
        canopyGrid,
        autoMaskGrid,
        rejected,
        false,
        1,
        checkRgbChroma
      );
      if (blob) results.push(blob);
    }
  }

  // Extract bright star cores sitting inside extended reflection nebulae, halos, or 1px gridlines.
  if (brightNebulaSeeds.length > 0) {
    const recoveredCores = extractSaturatedCoresFromOversized({
      lum,
      netMap,
      rmsMap,
      visited,
      width,
      height,
      insets,
      sigma,
      sampleBg: (x, y) => sampleMesh(mesh, x, y)[0],
      glareMasks,
      canopyGrid,
      autoMaskGrid,
      minSepPx
    });
    for (const core of recoveredCores) {
      const blob = buildStarBlobFromPixels(
        core.xs,
        core.ys,
        core.vals,
        core.count,
        lum,
        rmsMap,
        netMap,
        rgba,
        width,
        height,
        mesh,
        strictUrbanArtifacts,
        glareMasks,
        canopyGrid,
        autoMaskGrid,
        rejected,
        core.peakVal >= 135,
        core.haloFluxBoost,
        checkRgbChroma
      );
      if (!blob || blob.eccentricity >= 0.78) continue;
      let existingIdx = -1;
      for (let ri = 0; ri < results.length; ri += 1) {
        const r = results[ri];
        if (r && Math.hypot(r.x - core.seedX, r.y - core.seedY) < 14) {
          existingIdx = ri;
          break;
        }
      }
      if (existingIdx < 0) {
        results.push(blob);
      } else {
        const prev = results[existingIdx];
        // Replace weaker halo/diffraction slivers with the recovered saturated core.
        if (prev && (prev.peak < blob.peak * 0.72 || (prev.eccentricity > 0.72 && blob.eccentricity < 0.65))) {
          results[existingIdx] = blob;
        }
      }
    }
  }

  return results;
}

function suppressCollinearStreaks(stars: readonly DetectedStarBlob[]): DetectedStarBlob[] {
  if (stars.length < 6) return [...stars];
  const drop = new Uint8Array(stars.length);
  const maxStepSq = 46 * 46;

  for (let i = 0; i < stars.length; i += 1) {
    if (drop[i]) continue;
    const anchor = stars[i];
    if (!anchor) continue;

    // Look for small compact neighbors within step distance to detect dashed/pixelated trails.
    const near: number[] = [];
    for (let j = 0; j < stars.length; j += 1) {
      if (i === j) continue;
      const other = stars[j];
      if (!other) continue;
      const dx = other.x - anchor.x;
      const dy = other.y - anchor.y;
      if (dx * dx + dy * dy <= maxStepSq * 9) {
        near.push(j);
      }
    }
    if (near.length < 4) continue;

    for (const j of near) {
      const b = stars[j];
      if (!b) continue;
      const vx = b.x - anchor.x;
      const vy = b.y - anchor.y;
      const segLen = Math.hypot(vx, vy);
      if (segLen < 4 || segLen > 46) continue;
      const ux = vx / segLen;
      const uy = vy / segLen;

      const lineMembers: { readonly idx: number; readonly t: number }[] = [
        { idx: i, t: 0 },
        { idx: j, t: segLen }
      ];
      for (const k of near) {
        if (k === j) continue;
        const c = stars[k];
        if (!c) continue;
        const dx = c.x - anchor.x;
        const dy = c.y - anchor.y;
        const perp = Math.abs(dx * uy - dy * ux);
        if (perp <= 2.4 && c.areaPx <= 16) {
          lineMembers.push({ idx: k, t: dx * ux + dy * uy });
        }
      }
      if (lineMembers.length < 5) continue;

      lineMembers.sort((p, q) => p.t - q.t);
      // Verify tightly packed trail spacing (max gap <= 42px) so genuine constellations aren't flagged.
      let runStart = 0;
      for (let m = 1; m <= lineMembers.length; m += 1) {
        const prevT = lineMembers[m - 1]?.t ?? 0;
        const currT = lineMembers[m]?.t ?? Infinity;
        if (currT - prevT > 42 || m === lineMembers.length) {
          const runLen = m - runStart;
          if (runLen >= 5) {
            for (let r = runStart; r < m; r += 1) {
              const memberIdx = lineMembers[r]?.idx;
              if (memberIdx !== undefined && (stars[memberIdx]?.areaPx ?? 0) <= 18) {
                drop[memberIdx] = 1;
              }
            }
          }
          runStart = m;
        }
      }
    }
  }

  return stars.filter((_, idx) => drop[idx] === 0);
}

function suppressCloseDuplicates(
  stars: readonly DetectedStarBlob[],
  minSepPx: number
): DetectedStarBlob[] {
  const sorted = [...stars].sort((a, b) => blobRankScore(b) - blobRankScore(a));
  const kept: DetectedStarBlob[] = [];
  for (const cand of sorted) {
    let tooClose = false;
    for (const existing of kept) {
      const dx = cand.x - existing.x;
      const dy = cand.y - existing.y;
      const distSq = dx * dx + dy * dy;
      const hardNmsSep = Math.max(minSepPx, Math.min(14, existing.fwhmPx * 1.4));
      const haloSep = Math.max(
        hardNmsSep,
        Math.min(20, Math.max(cand.fwhmPx, existing.fwhmPx) * 1.8),
        Math.sqrt(existing.areaPx / Math.PI) * 2.1
      );
      if (
        distSq < hardNmsSep * hardNmsSep ||
        (distSq < haloSep * haloSep &&
          cand.snr < existing.snr * 0.78 &&
          cand.flux < existing.flux * 0.6)
      ) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) kept.push(cand);
  }
  return kept;
}

function filterDenseClusters(
  stars: readonly DetectedStarBlob[],
  minDim: number,
  urbanGlowDetected: boolean,
  rejected: RejectedCollector
): DetectedStarBlob[] {
  const neighborLimit = urbanGlowDetected ? MAX_CLUSTER_NEIGHBORS : 10;
  if (stars.length < neighborLimit + 2) return [...stars];
  const radius = urbanGlowDetected
    ? Math.max(26, Math.min(34, Math.round(minDim * 0.03)))
    : Math.max(16, Math.min(24, Math.round(minDim * 0.022)));
  const radiusSq = radius * radius;
  const kept: DetectedStarBlob[] = [];

  for (let i = 0; i < stars.length; i += 1) {
    const a = stars[i];
    if (!a) continue;
    let neighbors = 0;
    for (let j = 0; j < stars.length; j += 1) {
      if (i === j) continue;
      const b = stars[j];
      if (!b) continue;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      if (dx * dx + dy * dy <= radiusSq) {
        neighbors += 1;
        if (neighbors > neighborLimit) break;
      }
    }
    if (neighbors > neighborLimit) {
      pushRejected(rejected, a.x, a.y, "cluster");
    } else {
      kept.push(a);
    }
  }
  return kept;
}

function filterInconsistentTrailAngles(
  stars: readonly DetectedStarBlob[],
  rejected: RejectedCollector
): DetectedStarBlob[] {
  const sample = stars.slice(0, Math.min(30, stars.length)).filter((b) => b.areaPx >= 4);
  if (sample.length < 6) return [...stars];

  const fwhms = new Float32Array(sample.length);
  const eccs = new Float32Array(sample.length);
  let sumCos2 = 0;
  let sumSin2 = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const b = sample[i];
    fwhms[i] = b?.fwhmPx ?? 0;
    eccs[i] = b?.eccentricity ?? 0;
    const angle = b?.trailAngleRad ?? 0;
    sumCos2 += Math.cos(2 * angle);
    sumSin2 += Math.sin(2 * angle);
  }
  const coherence = Math.hypot(sumCos2, sumSin2) / sample.length;
  const medianFwhm = quickMedian(fwhms, fwhms.length);
  const medianEcc = quickMedian(eccs, eccs.length);
  if (!(medianEcc > 0.68 && medianFwhm >= 2.8 && coherence > 0.45)) {
    return [...stars];
  }

  const domAngle = 0.5 * Math.atan2(sumSin2, sumCos2);
  const kept: DetectedStarBlob[] = [];
  for (const b of stars) {
    if (b.eccentricity > 0.68 && b.areaPx >= 5) {
      let diff = Math.abs(b.trailAngleRad - domAngle) % Math.PI;
      if (diff > Math.PI * 0.5) diff = Math.PI - diff;
      if (diff > TRAIL_ANGLE_TOL_RAD) {
        pushRejected(rejected, b.x, b.y, "trail_angle");
        continue;
      }
    }
    kept.push(b);
  }
  return kept;
}

function evaluatePhotoQuality(
  stars: readonly DetectedStarBlob[],
  bgLevel: number,
  bgNoise: number,
  urbanGlowDetected: boolean,
  maskedBottomPct: number
): PhotoQualityMetrics {
  const count = stars.length;
  if (count === 0) {
    return {
      starCount: 0,
      medianFwhmPx: 0,
      medianEccentricity: 0,
      backgroundLevel: bgLevel,
      backgroundNoise: bgNoise,
      trailingDetected: false,
      urbanGlowDetected,
      maskedBottomPct,
      rating: "cloudy",
      summary: urbanGlowDetected
        ? "Heavy skyglow or haze hid all point-source stars in the sky region."
        : "No point-source stars detected above sky background."
    };
  }

  const sample = stars.slice(0, Math.min(40, count));
  const resolvedSample = sample.filter((b) => b.areaPx >= 4);
  const eccSource = resolvedSample.length >= 5 ? resolvedSample : sample;
  const fwhms = new Float32Array(sample.length);
  const eccs = new Float32Array(eccSource.length);
  for (let i = 0; i < sample.length; i += 1) {
    fwhms[i] = sample[i]?.fwhmPx ?? 0;
  }
  let sumCos2 = 0;
  let sumSin2 = 0;
  for (let i = 0; i < eccSource.length; i += 1) {
    const b = eccSource[i];
    eccs[i] = b?.eccentricity ?? 0;
    const angle = b?.trailAngleRad ?? 0;
    sumCos2 += Math.cos(2 * angle);
    sumSin2 += Math.sin(2 * angle);
  }
  const trailCoherence = eccSource.length > 0 ? Math.hypot(sumCos2, sumSin2) / eccSource.length : 0;
  const medianFwhmPx = quickMedian(fwhms, fwhms.length);
  const medianEccentricity = quickMedian(eccs, eccs.length);
  // Real camera trailing elongates stars along a coherent parallel arc rather than random subpixel rounding.
  const trailingDetected =
    medianEccentricity > 0.68 &&
    medianFwhmPx >= 2.8 &&
    (trailCoherence > 0.45 || medianEccentricity > 0.8);

  let rating: PhotoQualityRating = "sharp";
  let summary = `Sharp pinpoint stars (${String(count)} detected, ${medianFwhmPx.toFixed(1)} px FWHM).`;
  if (count < 10) {
    rating = "sparse";
    summary = urbanGlowDetected
      ? `Sparse urban sky (${String(count)} stars, strong skyglow) — mask bottom lights or pick FOV hint.`
      : `Sparse field (${String(count)} stars detected) — try manual FOV hint if match fails.`;
  } else if (trailingDetected) {
    rating = "trailed";
    summary = `Slight star trailing detected (${String(count)} stars, ecc ${medianEccentricity.toFixed(2)}).`;
  } else if (medianFwhmPx > 4.8) {
    rating = "soft";
    summary = urbanGlowDetected
      ? `Hazy skyglow / soft focus (${String(count)} stars, ${medianFwhmPx.toFixed(1)} px FWHM).`
      : `Soft focus or haze (${String(count)} stars, ${medianFwhmPx.toFixed(1)} px FWHM).`;
  } else if (urbanGlowDetected) {
    summary = `Bright skyglow detected (${String(count)} stars extracted above background).`;
  }

  return {
    starCount: count,
    medianFwhmPx,
    medianEccentricity,
    backgroundLevel: bgLevel,
    backgroundNoise: bgNoise,
    trailingDetected,
    urbanGlowDetected,
    maskedBottomPct,
    rating,
    summary
  };
}

/**
 * Extracts sub-pixel astronomical star centroids from raw RGBA image pixels using adaptive 2D background subtraction.
 */
export function extractStarsFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: StarExtractionOptions = {}
): StarExtractionResult {
  const maxStars = options.maxStars ?? DEFAULT_MAX_STARS;
  const minDim = Math.min(width, height);
  const minSepPx = options.minStarSepPx ?? Math.max(4, Math.min(14, Math.round(minDim * 0.011)));
  const excludeRects = options.excludeRects ?? [];

  const fullPixelCount = width * height;
  const rgbLum = new Float32Array(fullPixelCount);
  const fullLum = new Float32Array(fullPixelCount);
  const useGreenOnly = options.channelMode === "green";
  const hasLinearLum = Boolean(options.linearLum && options.linearLum.length === fullPixelCount);
  for (let i = 0; i < fullPixelCount; i += 1) {
    const off = i * 4;
    rgbLum[i] =
      0.2126 * (rgba[off] ?? 0) +
      0.7152 * (rgba[off + 1] ?? 0) +
      0.0722 * (rgba[off + 2] ?? 0);
  }
  if (hasLinearLum && options.linearLum) {
    fullLum.set(options.linearLum);
  } else if (useGreenOnly) {
    for (let i = 0; i < fullPixelCount; i += 1) {
      fullLum[i] = rgba[i * 4 + 1] ?? 0;
    }
  } else {
    fullLum.set(rgbLum);
  }

  // Always run foreground/skyline/urban masks on true RGB luminance so Green mode retains sodium-glow cues.
  const maskSourceLum = hasLinearLum ? fullLum : rgbLum;
  let autoMaskCtx: AutoSkyMaskContext | null = null;
  let activeAutoMaskGrid: AutoMaskTileGrid | null = null;
  let autoMaskedBottomPct: number | undefined;
  let effectiveMaskPct = Math.max(0, Math.min(55, options.horizonMaskBottomPct ?? 0));
  if (options.autoMaskHorizon && !hasLinearLum) {
    // Orientation-agnostic tile mask works across all 4 borders without hard-slicing bottom rows.
    autoMaskCtx = buildInitialAutoSkyMask(rgba, maskSourceLum, width, height);
    if (autoMaskCtx) {
      activeAutoMaskGrid = autoMaskCtx.initialGrid;
      effectiveMaskPct = 0;
      autoMaskedBottomPct = autoMaskCtx.initialGrid.maskedPct;
    }
  } else if (options.autoMaskHorizon && hasLinearLum) {
    effectiveMaskPct = 0;
    autoMaskedBottomPct = 0;
  }

  const skyHeight = Math.max(
    Math.min(height, 24),
    Math.round(height * (1 - effectiveMaskPct / 100))
  );
  const skyPixelCount = width * skyHeight;
  const lum = skyHeight === height ? fullLum : fullLum.subarray(0, skyPixelCount);
  const maskLum = skyHeight === height ? maskSourceLum : maskSourceLum.subarray(0, skyPixelCount);

  const borderInsets = autoMaskCtx
    ? autoMaskCtx.features.borderInsets
    : detectAllEdgeFrameBorders(maskLum, width, skyHeight);
  // Compute background mesh and urban glow strictly on unmasked sky pixels.
  const mesh = computeBackgroundMesh(lum, rgba, width, skyHeight, activeAutoMaskGrid);
  const maskBgStats = useGreenOnly && !hasLinearLum
    ? computeQuickGlobalBgStats(maskLum, width, skyHeight, activeAutoMaskGrid)
    : { medianBg: mesh.medianGlobalBg, topBandBg: mesh.topBandBg, bottomBandBg: mesh.bottomBandBg };
  const urbanGlowDetected =
    maskBgStats.medianBg >= 32 ||
    Math.abs(maskBgStats.bottomBandBg - maskBgStats.topBandBg) >= 16 ||
    mesh.medianGlobalBg >= 32 ||
    Math.abs(mesh.bottomBandBg - mesh.topBandBg) >= 16;
  const borderFrac = urbanGlowDetected ? 0.03 : 0.024;
  const edgeX = !hasLinearLum && minDim >= 360 ? Math.min(48, Math.max(12, Math.round(width * borderFrac))) : 4;
  const edgeY = !hasLinearLum && minDim >= 360 ? Math.min(48, Math.max(12, Math.round(height * borderFrac))) : 4;
  const marginX = options.borderMarginPx ?? edgeX;
  const marginY = options.borderMarginPx ?? edgeY;
  const effectiveInsets: FrameBorderInsets = {
    left: Math.max(marginX, borderInsets.left > 0 ? borderInsets.left + 4 : 0),
    right: Math.max(marginX, borderInsets.right > 0 ? borderInsets.right + 4 : 0),
    top: Math.max(marginY, borderInsets.top > 0 ? borderInsets.top + 4 : 0),
    bottom: Math.max(marginY, borderInsets.bottom > 0 ? borderInsets.bottom + 4 : 0)
  };
  const glareMasks = detectGlareMasks(maskLum, width, skyHeight, maskBgStats.medianBg).filter(
    (g) => !activeAutoMaskGrid || !isPointInAutoMaskGrid(g.x, g.y, width, skyHeight, activeAutoMaskGrid)
  );
  // Disable legacy invisible canopy grid whenever orientation-agnostic auto mask is active so every cut is visible.
  const canopyGrid = activeAutoMaskGrid ? null : buildCanopyMaskGrid(rgba, maskLum, width, skyHeight);

  const netMap = new Float32Array(skyPixelCount);
  const rmsMap = new Float32Array(skyPixelCount);
  for (let y = 0; y < skyHeight; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const idx = y * width + x;
      const [bg, rms] = sampleMesh(mesh, x, y);
      netMap[idx] = Math.max(0, (lum[idx] ?? 0) - bg);
      rmsMap[idx] = rms;
    }
  }

  // Use raw netMap for primary high-sigma detection (keeps pinpoint stars exact) and Gaussian dpsmooth for faint pass.
  let smoothedMap: Float32Array | null = null;
  const densityTracker: DensityTracker | null =
    autoMaskCtx && activeAutoMaskGrid
      ? {
          counts: new Float32Array(autoMaskCtx.features.cols * autoMaskCtx.features.rows),
          width,
          height,
          grid: activeAutoMaskGrid
        }
      : null;
  const rejectedCollector = createRejectedCollector(densityTracker);
  const runPass = (
    sigma: number,
    strictUrban: boolean,
    useSmoothed: boolean,
    maskGrid: AutoMaskTileGrid | null
  ) => {
    const detectMap = useSmoothed
      ? (smoothedMap ?? (smoothedMap = computeMatchedGaussianMap(netMap, width, skyHeight)))
      : netMap;
    const candidates = extractCandidatesAtSigma(
      lum,
      netMap,
      detectMap,
      rmsMap,
      rgba,
      width,
      skyHeight,
      sigma,
      effectiveInsets,
      mesh,
      strictUrban,
      glareMasks,
      canopyGrid,
      maskGrid,
      minSepPx,
      rejectedCollector,
      !useGreenOnly && !hasLinearLum
    );
    // Do NOT feed crisp accepted star candidates into densityTracker — only uncapped rejected blobs refine non-sky tiles.
    const deduped = suppressCollinearStreaks(suppressCloseDuplicates(candidates, minSepPx));
    const isolated = filterDenseClusters(deduped, minDim, strictUrban, rejectedCollector);
    const inBounds = isolated.filter(
      (s) =>
        s.x >= effectiveInsets.left &&
        s.x <= width - effectiveInsets.right &&
        s.y >= effectiveInsets.top &&
        s.y <= skyHeight - effectiveInsets.bottom
    );
    const maskedOut =
      excludeRects.length > 0
        ? inBounds.filter((s) => !isInsideExcludeRects(s.x, s.y, width, height, excludeRects))
        : inBounds;
    return filterInconsistentTrailAngles(maskedOut, rejectedCollector);
  };

  let thresholdSigmaUsed = 4.6;
  let filtered = runPass(thresholdSigmaUsed, urbanGlowDetected, false, activeAutoMaskGrid);

  const tryRefineMask = () => {
    if (!autoMaskCtx || !densityTracker) return;
    const refinedGrid = refineAutoSkyMaskWithDensity(autoMaskCtx, densityTracker.counts);
    if (refinedGrid.maskedFraction > (activeAutoMaskGrid?.maskedFraction ?? 0) + 0.01) {
      activeAutoMaskGrid = refinedGrid;
      autoMaskedBottomPct = refinedGrid.maskedPct;
      filtered = filtered.filter((s) => !isPointInAutoMaskGrid(s.x, s.y, width, height, refinedGrid));
    }
  };

  tryRefineMask();

  if (filtered.length < 18) {
    clearRejectedCollector(rejectedCollector);
    thresholdSigmaUsed = urbanGlowDetected ? 3.2 : 3.4;
    filtered = runPass(thresholdSigmaUsed, true, true, activeAutoMaskGrid);
    tryRefineMask();
  }

  // Fallback for severely noisy/stretched monochrome plates (e.g. scanned DSS plates with RMS >= 14)
  // where sigma*RMS exceeds 150-255 counts and hides crisp saturated white stars.
  if (filtered.length < 40 && !hasLinearLum && mesh.medianGlobalRms >= 14) {
    const visitedW = new Uint8Array(skyPixelCount);
    const maxW = Math.min(width, Math.round(width * 0.92));
    const q = new Int32Array(512);
    const recovered: DetectedStarBlob[] = [];
    for (let y = effectiveInsets.top; y < skyHeight - effectiveInsets.bottom; y += 1) {
      const rowOff = y * width;
      for (let x = effectiveInsets.left; x < maxW; x += 1) {
        const start = rowOff + x;
        if (visitedW[start] !== 0 || (lum[start] ?? 0) < 232) continue;
        if (activeAutoMaskGrid && isPointInAutoMaskGrid(x, y, width, height, activeAutoMaskGrid)) continue;
        visitedW[start] = 1;
        let head = 0;
        let tail = 0;
        q[tail] = start;
        tail += 1;
        let sx = 0;
        let sy = 0;
        let cnt = 0;
        let minX = x;
        let maxX = x;
        let minY = y;
        let maxY = y;
        while (head < tail) {
          const idx = q[head] ?? 0;
          head += 1;
          const py = Math.floor(idx / width);
          const px = idx - py * width;
          sx += px;
          sy += py;
          cnt += 1;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
          for (let dy = -1; dy <= 1; dy += 1) {
            const ny = py + dy;
            if (ny < 0 || ny >= skyHeight) continue;
            for (let dx = -1; dx <= 1; dx += 1) {
              const nx = px + dx;
              if (nx < 0 || nx >= width) continue;
              const ni = ny * width + nx;
              if (visitedW[ni] === 0 && (lum[ni] ?? 0) >= 220 && tail < q.length) {
                visitedW[ni] = 1;
                q[tail] = ni;
                tail += 1;
              }
            }
          }
        }
        if (cnt >= 5 && cnt <= 160 && maxX - minX < 35 && maxY - minY < 35) {
          const cx = sx / cnt;
          const cy = sy / cnt;
          recovered.push({
            x: cx,
            y: cy,
            peak: 250,
            flux: cnt * 200,
            fwhmPx: Math.max(2, Math.sqrt(cnt)),
            eccentricity: 0.3,
            snr: 25,
            trailAngleRad: 0,
            areaPx: cnt
          });
        }
      }
    }
    if (recovered.length >= filtered.length + 12) {
      recovered.sort((a, b) => b.flux - a.flux);
      filtered = recovered;
    }
  }

  // Deep-sky emission-nebula guard: unmask when there is no solid edge band, OR when the frame
  // contains >= 260 crisp pinpoint stars with zero glare disks and near-zero warm foreground blobs.
  const noEdgeBand = !activeAutoMaskGrid || activeAutoMaskGrid.maskedFraction <= 0 || !hasStrongMaskedEdgeBand(activeAutoMaskGrid, 0.5);
  const massiveCoolStarfield =
    glareMasks.length === 0 &&
    rejectedCollector.seen.warm <= 6 &&
    filtered.length >= 260;
  const compactCoolNebula =
    glareMasks.length === 0 &&
    rejectedCollector.seen.warm <= 1 &&
    filtered.length >= 75 &&
    Math.abs(maskBgStats.bottomBandBg - maskBgStats.topBandBg) < 12 &&
    (noEdgeBand || (filtered.length >= 90 && maskBgStats.medianBg <= 28));
  const likelyDeepNebula =
    urbanGlowDetected &&
    glareMasks.length === 0 &&
    filtered.length >= 120 &&
    (noEdgeBand || massiveCoolStarfield) &&
    Math.abs(maskBgStats.bottomBandBg - maskBgStats.topBandBg) < 28;
  if (
    ((activeAutoMaskGrid && activeAutoMaskGrid.maskedFraction > 0) || likelyDeepNebula) &&
    glareMasks.length === 0 &&
    (filtered.length >= 120 || compactCoolNebula) &&
    (noEdgeBand || massiveCoolStarfield || compactCoolNebula)
  ) {
    const preQuality = evaluatePhotoQuality(filtered, mesh.medianGlobalBg, mesh.medianGlobalRms, urbanGlowDetected, 0);
    const maxNebulaGuardFwhm = massiveCoolStarfield
      ? Math.min(7.5, Math.max(4.6, minDim * 0.0038))
      : filtered.length >= 240
        ? Math.min(5.2, Math.max(3.5, minDim * 0.0022))
        : 2.8;
    if (preQuality.medianFwhmPx <= maxNebulaGuardFwhm) {
      if (activeAutoMaskGrid && activeAutoMaskGrid.maskedFraction > 0) {
        // Re-extract once with the mask disabled so background mesh, glare, and SNR aren't biased by the dropped mask.
        const unmasked = extractStarsFromRgba(rgba, width, height, {
          ...options,
          autoMaskHorizon: false,
          horizonMaskBottomPct: 0
        });
        return {
          ...unmasked,
          autoMaskedBottomPct: 0,
          autoMaskGrid: {
            ...activeAutoMaskGrid,
            maskedTiles: new Uint8Array(activeAutoMaskGrid.cols * activeAutoMaskGrid.rows),
            maskedFraction: 0,
            maskedPct: 0,
            reason: "nebula_guard"
          }
        };
      }
      if (activeAutoMaskGrid) {
        activeAutoMaskGrid = { ...activeAutoMaskGrid, reason: "nebula_guard" };
      }
      // Only relax strictUrban on genuinely flat, cool deep-sky frames so urban glow photos retain artifact rejection.
      const flatCoolSky =
        Math.abs(maskBgStats.bottomBandBg - maskBgStats.topBandBg) < 12 &&
        rejectedCollector.seen.warm === 0 &&
        maskBgStats.medianBg < 45;
      if (flatCoolSky) {
        clearRejectedCollector(rejectedCollector);
        const relaxed = runPass(thresholdSigmaUsed, false, false, null);
        if (relaxed.length >= filtered.length) {
          filtered = relaxed;
        } else {
          clearRejectedCollector(rejectedCollector);
          filtered = runPass(thresholdSigmaUsed, urbanGlowDetected, false, null);
        }
      }
    }
  }

  // Reserve spatial coverage when capping dense nebula/Milky Way frames so bright dark-corner stars don't starve center cores.
  const selectBalancedStars = (list: readonly DetectedStarBlob[], limit: number): DetectedStarBlob[] => {
    if (list.length <= limit) return [...list].sort((a, b) => blobRankScore(b) - blobRankScore(a));
    const ranked = [...list].sort((a, b) => blobRankScore(b) - blobRankScore(a));
    const cols = 6;
    const rows = 4;
    const perCellQuota = Math.max(4, Math.floor((limit * 0.35) / (cols * rows)));
    const cellCounts = new Uint16Array(cols * rows);
    const chosen = new Uint8Array(ranked.length);
    const out: DetectedStarBlob[] = [];
    for (let i = 0; i < ranked.length && out.length < limit; i += 1) {
      const s = ranked[i];
      if (!s) continue;
      const c = Math.max(0, Math.min(cols - 1, Math.floor((s.x / Math.max(1, width)) * cols)));
      const r = Math.max(0, Math.min(rows - 1, Math.floor((s.y / Math.max(1, height)) * rows)));
      const cellIdx = r * cols + c;
      if ((cellCounts[cellIdx] ?? 0) < perCellQuota) {
        cellCounts[cellIdx] = (cellCounts[cellIdx] ?? 0) + 1;
        chosen[i] = 1;
        out.push(s);
      }
    }
    for (let i = 0; i < ranked.length && out.length < limit; i += 1) {
      if (chosen[i] !== 0) continue;
      const s = ranked[i];
      if (s) out.push(s);
    }
    out.sort((a, b) => blobRankScore(b) - blobRankScore(a));
    return out;
  };

  const stars = selectBalancedStars(filtered, maxStars);
  const rawRejectedBlobs = flattenRejectedCollector(rejectedCollector);
  const rejectedBlobs: RejectedStarBlob[] = [];
  const rejectedCounts: Record<RejectedBlobReason, number> = { ...rejectedCollector.seen };
  for (const blob of rawRejectedBlobs) {
    if (activeAutoMaskGrid && isPointInAutoMaskGrid(blob.x, blob.y, width, height, activeAutoMaskGrid)) {
      rejectedCounts[blob.reason] = Math.max(0, rejectedCounts[blob.reason] - 1);
      continue;
    }
    rejectedBlobs.push(blob);
  }
  const reportedMaskPct = activeAutoMaskGrid ? activeAutoMaskGrid.maskedPct : effectiveMaskPct;
  const quality = evaluatePhotoQuality(
    stars,
    mesh.medianGlobalBg,
    mesh.medianGlobalRms,
    urbanGlowDetected,
    reportedMaskPct
  );

  return {
    width,
    height,
    stars,
    quality,
    thresholdSigmaUsed,
    horizonMaskBottomPct: effectiveMaskPct,
    ...(autoMaskedBottomPct !== undefined ? { autoMaskedBottomPct } : {}),
    ...(activeAutoMaskGrid ? { autoMaskGrid: activeAutoMaskGrid } : {}),
    glareMasks,
    rejectedBlobs,
    rejectedCounts
  };
}
