import { queryVisibleBucketKeys, unitCartesianToRaDec } from "../catalogs/spatialGrid.ts";
import {
  computeBayesianLogOdds,
  computeMagnitudeRankCorrelation
} from "./bayesianVerify.ts";
import { queryKdTree4DRadius } from "./kdTree4d.ts";
import {
  ensureWasmVerifierLoaded,
  queryAndVerifyQuadCandidatesAccelerated,
  queryKdTree4DAccelerated
} from "./wasmBridge.ts";
import {
  computeCelestialRollDeg,
  fitCameraModelFromMatches,
  focalPxFromFovDeg,
  fovDegFromFocalPx,
  imagePixelToCameraUnitRay,
  projectEqToImagePixel,
  type PixelSkyMatch
} from "./quaternionSolver.ts";
import {
  buildCanonicalQuad2D,
  getCandidateHashKeysForQuad,
  type IndexedStarEntry,
  type QuadFeature2D,
  type StarQuadIndex
} from "./starQuadIndex.ts";
import type {
  CameraProjectionModel,
  DetectedStarBlob,
  ExtraReferenceBody,
  MatchedStarPair,
  PlateFovHintSource,
  PlateIndexKind,
  PlateParityMode,
  PlateSolveConfidenceTier,
  PlateSolveMissDiagnostics,
  PlateSolveOutcome,
  ProjectedCatalogStar,
  ProjectedReferenceBody,
  ProjectionKind,
  UnmatchedTransient
} from "./types.ts";

export interface PlateSolveOptions {
  readonly width: number;
  readonly height: number;
  readonly hintedVerticalFovDeg?: number | null;
  readonly fovHintSource?: PlateFovHintSource;
  readonly allowMirrored?: boolean;
  readonly parityMode?: PlateParityMode;
  readonly indexSource?: PlateIndexKind;
  readonly starNamesById?: Readonly<Record<string, string>>;
  readonly extraReferenceBodies?: readonly ExtraReferenceBody[];
  readonly timeoutMs?: number;
  readonly deepSearch?: boolean;
  readonly maxImageQuadsOverride?: number;
  /** Skip uploading large KD-trees into WASM memory (useful for short probe passes). */
  readonly skipWasmLoad?: boolean;
}

const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;
const MAX_MATCH_DIST_SQ_2D = 0.0028;
const MIN_INLIER_MATCHES = 7;
const MIN_LOW_STAR_INLIERS = 5;
const MIN_LOW_STAR_LOG_ODDS = 24;
const MAX_LOW_STAR_RMS_PX = 3.0;
const MAX_LOW_STAR_FALSE_PROB = 0.03;
const MIN_LOW_STAR_SPAN_RATIO = 0.28;
const MAX_SPARSE_URBAN_DETECTIONS = 45;
const MIN_LOG_ODDS = 34;
const HIGH_CONFIDENCE_LOG_ODDS = 58;
const MAX_BLIND_VERTICAL_FOV_DEG = 96;
const MAX_FINAL_RMS_PX = 4.8;
const MAX_LOOP_RMS_PX = 5.2;
const MAX_FINAL_FALSE_PROB = 0.12;
const MIN_FINAL_SPAN_RATIO = 0.22;
const MIN_QUAD_SPREAD = 0.14;
const MAX_KD_RESULTS = 96;
const MAX_TRANSIENTS = 8;

interface TrialPassSpec {
  readonly fovDeg: number | null;
  readonly k1Guess: number;
  readonly projectionKind: ProjectionKind;
  readonly tiers: readonly number[];
  readonly maxImageQuads: number;
  readonly maxCandidatesPerQuad: number;
  readonly seedDistSq: number;
  readonly hintToleranceRatio: number | null;
}

function selectTiersForFov(index: StarQuadIndex, approxFovDeg: number | null): number[] {
  const tierMeta = index.tierMeta;
  if (!tierMeta || tierMeta.length === 0) {
    return Array.from({ length: index.tierCount }, (_, i) => i);
  }
  if (approxFovDeg === null || !Number.isFinite(approxFovDeg)) {
    return Array.from({ length: index.tierCount }, (_, i) => i);
  }
  // Quads typically span ~22% to 92% of the frame diagonal/height.
  const minQuadTarget = approxFovDeg * 0.18;
  const maxQuadTarget = approxFovDeg * 1.15;
  const matched: { readonly idx: number; readonly dist: number }[] = [];
  const logFov = Math.log(Math.max(0.1, approxFovDeg * 0.55));
  for (let i = 0; i < tierMeta.length; i += 1) {
    const t = tierMeta[i];
    if (!t || t.count <= 0) continue;
    if (t.maxDiamDeg >= minQuadTarget && t.minDiamDeg <= maxQuadTarget) {
      const mid = Math.sqrt(t.minDiamDeg * t.maxDiamDeg);
      matched.push({ idx: i, dist: Math.abs(Math.log(mid) - logFov) });
    }
  }
  matched.sort((a, b) => a.dist - b.dist);
  return matched.map((m) => m.idx);
}

function buildTrialSchedule(
  index: StarQuadIndex,
  hintedFov: number | null | undefined,
  hintSource: PlateFovHintSource
): TrialPassSpec[] {
  const allTiers = selectTiersForFov(index, null);
  if (hintedFov && Number.isFinite(hintedFov)) {
    const targetTiers = selectTiersForFov(index, hintedFov);
    const wideFisheye = hintSource === "manual" && hintedFov >= 80;
    if (hintSource === "exif") {
      return [
        {
          fovDeg: hintedFov,
          k1Guess: hintedFov >= 52 ? -0.14 : 0,
          projectionKind: "tan-sip",
          tiers: targetTiers.length > 0 ? targetTiers : allTiers,
          maxImageQuads: 560,
          maxCandidatesPerQuad: 32,
          seedDistSq: hintedFov >= 48 ? 0.0018 : 0.0011,
          hintToleranceRatio: 0.28
        },
        {
          fovDeg: hintedFov,
          k1Guess: 0,
          projectionKind: "tan-sip",
          tiers: allTiers,
          maxImageQuads: 520,
          maxCandidatesPerQuad: 28,
          seedDistSq: 0.0014,
          hintToleranceRatio: 0.58
        },
        {
          fovDeg: null,
          k1Guess: 0,
          projectionKind: "tan-sip",
          tiers: allTiers,
          maxImageQuads: 480,
          maxCandidatesPerQuad: 24,
          seedDistSq: 0.0011,
          hintToleranceRatio: null
        },
        {
          fovDeg: 74,
          k1Guess: -0.14,
          projectionKind: "tan-sip",
          tiers: selectTiersForFov(index, 74),
          maxImageQuads: 360,
          maxCandidatesPerQuad: 24,
          seedDistSq: 0.0018,
          hintToleranceRatio: null
        }
      ];
    }

    const passes: TrialPassSpec[] = [
      {
        fovDeg: hintedFov,
        k1Guess: hintedFov >= 52 ? -0.14 : 0,
        projectionKind: "tan-sip",
        tiers: targetTiers.length > 0 ? targetTiers : allTiers,
        maxImageQuads: 580,
        maxCandidatesPerQuad: 32,
        seedDistSq: hintedFov >= 48 ? 0.0018 : 0.0011,
        hintToleranceRatio: 0.55
      },
      {
        fovDeg: hintedFov,
        k1Guess: 0,
        projectionKind: "tan-sip",
        tiers: targetTiers.length > 0 ? targetTiers : allTiers,
        maxImageQuads: 520,
        maxCandidatesPerQuad: 28,
        seedDistSq: 0.0012,
        hintToleranceRatio: 0.65
      }
    ];
    if (wideFisheye) {
      for (const proj of ["equisolid", "equidistant", "stereographic"] as const) {
        passes.push({
          fovDeg: hintedFov,
          k1Guess: 0,
          projectionKind: proj,
          tiers: targetTiers.length > 0 ? targetTiers : allTiers,
          maxImageQuads: 420,
          maxCandidatesPerQuad: 24,
          seedDistSq: 0.0018,
          hintToleranceRatio: 0.65
        });
      }
    } else {
      passes.push({
        fovDeg: null,
        k1Guess: 0,
        projectionKind: "tan-sip",
        tiers: targetTiers.length > 0 ? targetTiers : allTiers,
        maxImageQuads: 480,
        maxCandidatesPerQuad: 24,
        seedDistSq: 0.0011,
        hintToleranceRatio: 0.65
      });
    }
    return passes;
  }

  return [
    {
      fovDeg: null,
      k1Guess: 0,
      projectionKind: "tan-sip",
      tiers: allTiers,
      maxImageQuads: 580,
      maxCandidatesPerQuad: 24,
      seedDistSq: 0.001,
      hintToleranceRatio: null
    },
    {
      fovDeg: 74,
      k1Guess: -0.14,
      projectionKind: "tan-sip",
      tiers: selectTiersForFov(index, 74),
      maxImageQuads: 440,
      maxCandidatesPerQuad: 24,
      seedDistSq: 0.0018,
      hintToleranceRatio: null
    },
    {
      fovDeg: 52,
      k1Guess: -0.09,
      projectionKind: "tan-sip",
      tiers: selectTiersForFov(index, 52),
      maxImageQuads: 400,
      maxCandidatesPerQuad: 24,
      seedDistSq: 0.0016,
      hintToleranceRatio: null
    }
  ];
}

function scoreQuadStars(
  stars: readonly DetectedStarBlob[],
  width: number,
  height: number,
  maxKeep = 60
): DetectedStarBlob[] {
  const cx = width * 0.5;
  const cy = height * 0.5;
  const maxR = Math.hypot(cx, cy) || 1;
  const lowBandY = height * 0.65;
  return [...stars]
    .sort((a, b) => {
      const ra = Math.hypot(a.x - cx, a.y - cy) / maxR;
      const rb = Math.hypot(b.x - cx, b.y - cy) / maxR;
      const compactA = Math.min(1, a.peak / 85) * (1 - 0.24 * a.eccentricity);
      const compactB = Math.min(1, b.peak / 85) * (1 - 0.24 * b.eccentricity);
      // Gently de-prioritize strongly warm blobs (sodium/LED lights & foliage) without dropping true red stars.
      const warm = a.warmth ?? 0;
      const warmB = b.warmth ?? 0;
      const lampA =
        (warm > 0.55 && a.eccentricity > 0.76) || (warm > 0.68 && a.peak < 160)
          ? 0.04
          : warm > 0.35 && a.y > lowBandY
            ? 0.55
            : 1;
      const lampB =
        (warmB > 0.55 && b.eccentricity > 0.76) || (warmB > 0.68 && b.peak < 160)
          ? 0.04
          : warmB > 0.35 && b.y > lowBandY
            ? 0.55
            : 1;
      const edgeA = a.x < width * 0.04 || a.x > width * 0.96 || a.y < height * 0.04 || a.y > height * 0.96 ? 0.72 : 1;
      const edgeB = b.x < width * 0.04 || b.x > width * 0.96 || b.y < height * 0.04 || b.y > height * 0.96 ? 0.72 : 1;
      // Keep SNR as a narrow tiebreaker (0.92x..1.18x) so flux dominates even when stars sit inside bright nebulae.
      const snrFactorA = Math.min(1.18, Math.max(0.92, a.snr * 0.08));
      const snrFactorB = Math.min(1.18, Math.max(0.92, b.snr * 0.08));
      const scoreA = a.flux * compactA * lampA * edgeA * (1 - 0.18 * ra) * snrFactorA;
      const scoreB = b.flux * compactB * lampB * edgeB * (1 - 0.18 * rb) * snrFactorB;
      return scoreB - scoreA;
    })
    .slice(0, maxKeep);
}

function selectSpatialNmsPool(
  ranked: readonly DetectedStarBlob[],
  width: number,
  height: number,
  maxStars = 48
): DetectedStarBlob[] {
  const cols = 6;
  const rows = 4;
  const minSepPx = Math.max(18, Math.min(width, height) * 0.045);
  const minSepSq = minSepPx * minSepPx;
  const perBucketCap = Math.max(2, Math.ceil(maxStars / (cols * rows)));
  const bucketCounts = new Uint16Array(cols * rows);
  const picked: DetectedStarBlob[] = [];
  const chosen = new Uint8Array(ranked.length);

  for (let i = 0; i < ranked.length && picked.length < maxStars; i += 1) {
    const s = ranked[i];
    if (!s) continue;
    const c = Math.max(0, Math.min(cols - 1, Math.floor((s.x / Math.max(1, width)) * cols)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor((s.y / Math.max(1, height)) * rows)));
    const bIdx = r * cols + c;
    if ((bucketCounts[bIdx] ?? 0) >= perBucketCap) continue;
    let tooClose = false;
    for (const p of picked) {
      const dx = s.x - p.x;
      const dy = s.y - p.y;
      if (dx * dx + dy * dy < minSepSq) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;
    bucketCounts[bIdx] = (bucketCounts[bIdx] ?? 0) + 1;
    chosen[i] = 1;
    picked.push(s);
  }
  for (let i = 0; i < ranked.length && picked.length < maxStars; i += 1) {
    if (chosen[i] !== 0) continue;
    const s = ranked[i];
    if (!s) continue;
    let tooClose = false;
    for (const p of picked) {
      const dx = s.x - p.x;
      const dy = s.y - p.y;
      if (dx * dx + dy * dy < minSepSq * 0.65) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) picked.push(s);
  }
  return picked;
}

/**
 * Round-robin stratified sampling across a 5x4 grid so globular clusters (M13, Omega Cen)
 * or bright galaxy cores (LMC, M31) cannot crowd out outer-field catalog anchor stars.
 */
function selectUniformizedPool(
  rankedAll: readonly DetectedStarBlob[],
  width: number,
  height: number,
  maxStars = 48
): DetectedStarBlob[] {
  const cols = 5;
  const rows = 4;
  const cellLists: DetectedStarBlob[][] = Array.from({ length: cols * rows }, () => []);
  const minSepSq = Math.pow(Math.max(14, Math.min(width, height) * 0.022), 2);
  for (const s of rankedAll) {
    const c = Math.max(0, Math.min(cols - 1, Math.floor((s.x / Math.max(1, width)) * cols)));
    const r = Math.max(0, Math.min(rows - 1, Math.floor((s.y / Math.max(1, height)) * rows)));
    const bucket = cellLists[r * cols + c];
    if (!bucket || bucket.length >= 6) continue;
    let tooClose = false;
    for (const prev of bucket) {
      const dx = s.x - prev.x;
      const dy = s.y - prev.y;
      if (dx * dx + dy * dy < minSepSq) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) bucket.push(s);
  }
  const picked: DetectedStarBlob[] = [];
  for (let round = 0; round < 6 && picked.length < maxStars; round += 1) {
    const layer: DetectedStarBlob[] = [];
    for (const bucket of cellLists) {
      const item = bucket[round];
      if (item) layer.push(item);
    }
    layer.sort((a, b) => b.flux - a.flux);
    for (const item of layer) {
      if (picked.length >= maxStars) break;
      picked.push(item);
    }
  }
  return picked;
}

function buildImageQuads(
  pts: readonly { readonly x: number; readonly y: number }[],
  minDiam: number,
  maxQuads: number,
  deepSearch = false,
  preferredDiamRange?: readonly [number, number] | null
): QuadFeature2D[] {
  const quads: QuadFeature2D[] = [];
  const primaryLimit = Math.min(deepSearch ? 48 : 30, pts.length);
  const deepLimit = Math.min(deepSearch ? 82 : 48, pts.length);
  const emitted = new Set<number>();

  // Give each diameter band its own quota and per-star cap so wide 0.52..1.5 quads cannot
  // exhaust maxQuads before compact 0.16..0.52 quads (critical for narrow Tycho/Gaia packs).
  const stages: {
    readonly minD: number;
    readonly maxD: number;
    readonly capPerStar: number;
    readonly lim: number;
    readonly quota: number;
  }[] = [];

  if (preferredDiamRange) {
    const [pMin, pMax] = preferredDiamRange;
    const clampedMin = Math.max(minDiam, pMin);
    const clampedMax = Math.max(clampedMin + 0.08, Math.min(2.2, pMax));
    stages.push(
      { minD: clampedMin, maxD: clampedMax, capPerStar: deepSearch ? 96 : 64, lim: primaryLimit, quota: Math.round(maxQuads * 0.55) },
      { minD: clampedMin, maxD: clampedMax, capPerStar: deepSearch ? 180 : 120, lim: deepLimit, quota: Math.round(maxQuads * 0.3) }
    );
  }
  const remQuota = Math.max(120, maxQuads - stages.reduce((acc, s) => acc + s.quota, 0));
  const w0 = Math.max(40, Math.round(remQuota * (preferredDiamRange ? 0.28 : 0.34)));
  const w1 = Math.max(40, Math.round(remQuota * 0.26));
  const w2 = Math.max(40, Math.round(remQuota * (preferredDiamRange ? 0.26 : 0.24)));
  const w3 = Math.max(40, remQuota - w0 - w1 - w2);
  stages.push(
    { minD: 0.52, maxD: 1.5, capPerStar: deepSearch ? 36 : 28, lim: primaryLimit, quota: w0 },
    { minD: 0.3, maxD: 0.62, capPerStar: deepSearch ? 48 : 36, lim: primaryLimit, quota: w1 },
    { minD: Math.max(minDiam, 0.15), maxD: 0.38, capPerStar: deepSearch ? 64 : 48, lim: primaryLimit, quota: w2 },
    { minD: minDiam, maxD: 2.5, capPerStar: deepSearch ? 112 : 84, lim: deepLimit, quota: w3 }
  );

  const stageLists: QuadFeature2D[][] = [];
  for (const stage of stages) {
    const stageOut: QuadFeature2D[] = [];
    const stageCap = Math.min(maxQuads, Math.max(1, stage.quota));
    const stageUse = new Uint16Array(deepLimit);
    // Iterate by ascending rank sum (a+b+c+d) so bright anchor stars [0..3] stay eligible
    // to pair with mid-ranked stars [15..45] instead of exhausting capPerStar by d=12.
    const lim = stage.lim;
    const maxRankSum = 4 * lim - 6;
    for (let rankSum = 6; rankSum <= maxRankSum && stageOut.length < stageCap; rankSum += 1) {
      const dMin = Math.max(3, Math.ceil((rankSum + 6) / 4));
      const dMax = Math.min(lim - 1, rankSum - 3);
      for (let d = dMin; d <= dMax && stageOut.length < stageCap; d += 1) {
        if ((stageUse[d] ?? 0) >= stage.capPerStar) continue;
        const cMax = Math.min(d - 1, rankSum - d - 1);
        for (let c = 2; c <= cMax && stageOut.length < stageCap; c += 1) {
          if ((stageUse[c] ?? 0) >= stage.capPerStar) continue;
          const remAB = rankSum - d - c;
          const bMin = Math.max(1, Math.floor(remAB / 2) + 1);
          const bMax = Math.min(c - 1, remAB);
          for (let b = bMin; b <= bMax && stageOut.length < stageCap; b += 1) {
            const a = remAB - b;
            if (a < 0 || a >= b) continue;
            if ((stageUse[b] ?? 0) >= stage.capPerStar || (stageUse[a] ?? 0) >= stage.capPerStar) continue;
            // Base 128 supports up to 128 stars without quad-key collision (deepLimit <= 82).
            const quadKey = ((d * 128 + c) * 128 + b) * 128 + a;
            if (emitted.has(quadKey)) continue;
            const quad = buildCanonicalQuad2D(pts, a, b, c, d);
            if (!quad || quad.diam < stage.minD || quad.diam > stage.maxD) continue;
            if (Math.abs(quad.cy) + Math.abs(quad.dy) < MIN_QUAD_SPREAD) continue;
            emitted.add(quadKey);
            stageOut.push(quad);
            stageUse[a] = (stageUse[a] ?? 0) + 1;
            stageUse[b] = (stageUse[b] ?? 0) + 1;
            stageUse[c] = (stageUse[c] ?? 0) + 1;
            stageUse[d] = (stageUse[d] ?? 0) + 1;
          }
        }
      }
    }
    stageLists.push(stageOut);
  }
  // Interleave diameter-band stages round-robin so compact quads are never starved behind wide quads.
  const interleaveChunk = 16;
  const maxStageLen = stageLists.reduce((acc, list) => Math.max(acc, list.length), 0);
  for (let off = 0; off < maxStageLen && quads.length < maxQuads; off += interleaveChunk) {
    const end = off + interleaveChunk;
    for (const list of stageLists) {
      for (let i = off; i < end && i < list.length && quads.length < maxQuads; i += 1) {
        const q = list[i];
        if (q) quads.push(q);
      }
    }
  }
  return quads;
}

function computeWorkingStarPoints(
  stars: readonly DetectedStarBlob[],
  width: number,
  height: number,
  fovDeg: number | null,
  k1Guess: number,
  projectionKind: ProjectionKind = "tan-sip"
): readonly DetectedStarBlob[] {
  if (fovDeg === null) return stars;
  if (projectionKind === "tan-sip" && Math.abs(k1Guess) < 1e-4) {
    return stars;
  }
  const f = focalPxFromFovDeg(height, fovDeg, projectionKind);
  const cx = width * 0.5;
  const cy = height * 0.5;
  return stars.map((s) => {
    const ray = imagePixelToCameraUnitRay(
      s.x,
      s.y,
      cx,
      cy,
      f,
      projectionKind === "tan-sip" ? k1Guess : 0,
      1,
      projectionKind
    );
    const zSafe = Math.max(0.18, ray.z);
    return {
      ...s,
      x: cx + (ray.x / zSafe) * f,
      y: cy + (ray.y / zSafe) * f
    };
  });
}

function queryCatalogStarsInFrame(
  index: StarQuadIndex,
  model: CameraProjectionModel,
  seenStamp?: Uint32Array,
  stampVal?: number,
  maxStarsOut?: number
): IndexedStarEntry[] {
  // Scale padding proportionally so sub-degree Tycho-2 queries don't balloon to 8+ deg across 20,000+ stars.
  const rawHalfDiagDeg = fovDegFromFocalPx(Math.hypot(model.width, model.height), model.focalLengthPx) * 0.58;
  const padDeg = Math.min(4, Math.max(0.25, rawHalfDiagDeg * 0.2));
  const halfDiagDeg = Math.min(86, rawHalfDiagDeg + padDeg);
  const cosCone = Math.cos(halfDiagDeg * DEG_TO_RAD);
  const raBuckets = index.spatialGridDims?.raBuckets ?? 36;
  const decBuckets = index.spatialGridDims?.decBuckets ?? 18;
  const keys = queryVisibleBucketKeys(model.centerEq, halfDiagDeg, raBuckets, decBuckets);
  const useStamp = seenStamp !== undefined && stampVal !== undefined;
  const fallbackSeen = useStamp ? null : new Set<number>();
  const ce = model.centerEq;
  const cap = maxStarsOut ?? 0;
  const visible: IndexedStarEntry[] = [];
  for (let ki = 0; ki < keys.length; ki += 1) {
    const key = keys[ki];
    const bucket = key !== undefined ? index.spatialBuckets.get(key) : undefined;
    if (!bucket) continue;
    for (let bi = 0; bi < bucket.length; bi += 1) {
      const sIdx = bucket[bi] ?? -1;
      if (sIdx < 0) continue;
      if (useStamp) {
        if ((seenStamp[sIdx] ?? 0) === stampVal) continue;
        seenStamp[sIdx] = stampVal;
      } else if (fallbackSeen) {
        if (fallbackSeen.has(sIdx)) continue;
        fallbackSeen.add(sIdx);
      }
      const star = index.stars[sIdx];
      if (!star) continue;
      const u = star.unitEq;
      if (u.x * ce.x + u.y * ce.y + u.z * ce.z < cosCone) continue;
      visible.push(star);
      if (cap > 0 && visible.length >= cap) return visible;
    }
  }
  return visible;
}

/**
 * Zero-allocation fast hypothesis gate using spatial buckets for narrow/deep indices
 * and bright-star prefix scanning for widefields.
 */
function quickSeedFilter(
  index: StarQuadIndex,
  model: CameraProjectionModel,
  approxFovDeg: number,
  topDetected: readonly DetectedStarBlob[],
  tolPx: number,
  projX: Float32Array,
  projY: Float32Array,
  bucketCursors: Int32Array
): { readonly hits: number; readonly projCount: number } {
  const rawHalfDiagDeg = fovDegFromFocalPx(Math.hypot(model.width, model.height), model.focalLengthPx) * 0.58;
  const padDeg = Math.min(3, Math.max(0.25, rawHalfDiagDeg * 0.2));
  const halfDiagDeg = Math.min(84, rawHalfDiagDeg + padDeg);
  const cosCone = Math.cos(halfDiagDeg * DEG_TO_RAD);
  const cx = model.crpixX ?? model.width * 0.5;
  const cy = model.crpixY ?? model.height * 0.5;
  const ce = model.centerEq;
  const re = model.rightEq;
  const de = model.downEq;
  const f = model.focalLengthPx;
  const parity = model.parity;
  const isTanSip = (model.projectionKind ?? "tan-sip") === "tan-sip" && !model.sip && model.radialK1 === 0;
  const maxW = model.width + tolPx;
  const maxH = model.height + tolPx;
  let projCount = 0;

  const tryAddStar = (star: IndexedStarEntry) => {
    const u = star.unitEq;
    const zDot = u.x * ce.x + u.y * ce.y + u.z * ce.z;
    if (zDot < cosCone) return false;
    let px: number;
    let py: number;
    if (isTanSip) {
      if (zDot <= 0.18) return false;
      const uIdeal = (u.x * re.x + u.y * re.y + u.z * re.z) / zDot;
      const vIdeal = (u.x * de.x + u.y * de.y + u.z * de.z) / zDot;
      if (uIdeal * uIdeal + vIdeal * vIdeal > 6.0) return false;
      px = cx + uIdeal * f * parity;
      py = cy + vIdeal * f;
    } else {
      const p = projectEqToImagePixel(u, model);
      if (!p.inFront) return false;
      px = p.x;
      py = p.y;
    }
    if (px < -tolPx || px > maxW || py < -tolPx || py > maxH) return false;
    projX[projCount] = px;
    projY[projCount] = py;
    projCount += 1;
    return projCount >= 200;
  };

  if (approxFovDeg < 22 && index.spatialBuckets.size > 0) {
    // Two-pass balanced fill across spatial buckets so the first corner bucket cannot
    // exhaust projCount with faint stars before bright stars in other frame buckets are checked.
    const raBuckets = index.spatialGridDims?.raBuckets ?? 36;
    const decBuckets = index.spatialGridDims?.decBuckets ?? 18;
    const keys = queryVisibleBucketKeys(model.centerEq, halfDiagDeg, raBuckets, decBuckets);
    const keyCount = keys.length;
    const pass1Cap = Math.max(6, Math.floor(200 / Math.max(1, keyCount)));
    for (let ki = 0; ki < keyCount && projCount < 200; ki += 1) {
      const key = keys[ki];
      const bucket = key !== undefined ? index.spatialBuckets.get(key) : undefined;
      if (!bucket) {
        if (ki < bucketCursors.length) bucketCursors[ki] = 0;
        continue;
      }
      let added = 0;
      let bi = 0;
      for (; bi < bucket.length && added < pass1Cap && projCount < 200; bi += 1) {
        const star = index.stars[bucket[bi] ?? -1];
        if (!star) continue;
        const prev = projCount;
        const full = tryAddStar(star);
        if (projCount > prev) added += 1;
        if (full) {
          bi += 1;
          break;
        }
      }
      if (ki < bucketCursors.length) bucketCursors[ki] = bi;
    }
    for (let ki = 0; ki < keyCount && projCount < 200; ki += 1) {
      const key = keys[ki];
      const bucket = key !== undefined ? index.spatialBuckets.get(key) : undefined;
      if (!bucket) continue;
      const startBi = ki < bucketCursors.length ? (bucketCursors[ki] ?? bucket.length) : bucket.length;
      for (let bi = startBi; bi < bucket.length && projCount < 200; bi += 1) {
        const star = index.stars[bucket[bi] ?? -1];
        if (star && tryAddStar(star)) break;
      }
    }
  } else {
    const scanLimit =
      approxFovDeg >= 44
        ? Math.min(index.stars.length, 380)
        : Math.min(index.stars.length, 1800);
    for (let i = 0; i < scanLimit && projCount < 200; i += 1) {
      const star = index.stars[i];
      if (star && tryAddStar(star)) break;
    }
  }

  if (projCount < 5) return { hits: 0, projCount };
  const tolSq = tolPx * tolPx;
  const checkN = Math.min(18, topDetected.length);
  let hits = 0;
  for (let i = 0; i < checkN; i += 1) {
    const det = topDetected[i];
    if (!det) continue;
    for (let j = 0; j < projCount; j += 1) {
      const dx = det.x - (projX[j] ?? 0);
      const dy = det.y - (projY[j] ?? 0);
      if (dx * dx + dy * dy <= tolSq) {
        hits += 1;
        break;
      }
    }
  }
  return { hits, projCount };
}

function computeFieldMatchMetrics(
  model: CameraProjectionModel,
  detected: readonly DetectedStarBlob[],
  visibleCatalog: readonly IndexedStarEntry[],
  matchRadiusPx: number,
  extraBodies: readonly ExtraReferenceBody[] = [],
  deepVerification = false
): {
  readonly pairs: PixelSkyMatch[];
  readonly refPairs: PixelSkyMatch[];
  readonly matchedIndices: readonly number[];
  readonly matchedCatalog: readonly IndexedStarEntry[];
  readonly rmsPx: number;
  readonly logOdds: number;
  readonly falseProb: number;
  readonly spanRatio: number;
  readonly checkedCount: number;
  readonly magnitudeRankCorr: number | null;
} {
  const maxDistSq = matchRadiusPx * matchRadiusPx;
  const projectedCatalog: {
    readonly star: IndexedStarEntry;
    readonly px: number;
    readonly py: number;
  }[] = [];

  for (const star of visibleCatalog) {
    const proj = projectEqToImagePixel(star.unitEq, model);
    if (!proj.inFront) continue;
    if (proj.x < -16 || proj.x > model.width + 16 || proj.y < -16 || proj.y > model.height + 16) {
      continue;
    }
    projectedCatalog.push({ star, px: proj.x, py: proj.y });
  }
  // Allow deeper catalog verification after tweak2 lock while preventing wide random cloud collisions.
  const catCap = deepVerification ? 360 : 240;
  const maxVerifiableCatalog = Math.max(80, Math.min(catCap, Math.round(detected.length * (deepVerification ? 3.2 : 2.4))));
  if (projectedCatalog.length > maxVerifiableCatalog) {
    projectedCatalog.sort((a, b) => a.star.magnitude - b.star.magnitude);
    projectedCatalog.length = maxVerifiableCatalog;
  }

  const checkCount = Math.min(deepVerification ? 96 : 72, detected.length);
  const usedCat = new Set<number>();
  const pairs: PixelSkyMatch[] = [];
  const matchedIndices: number[] = [];
  const matchedDistSqPx: number[] = [];
  const matchedFluxes: number[] = [];
  const matchedMags: number[] = [];
  const matchedCatalog: IndexedStarEntry[] = [];
  let sumErrSq = 0;

  for (let i = 0; i < checkCount; i += 1) {
    const det = detected[i];
    if (!det) continue;
    let bestCatIdx = -1;
    let bestDistSq = maxDistSq;
    for (let c = 0; c < projectedCatalog.length; c += 1) {
      if (usedCat.has(c)) continue;
      const cand = projectedCatalog[c];
      if (!cand) continue;
      const dx = det.x - cand.px;
      const dy = det.y - cand.py;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestCatIdx = c;
      }
    }
    if (bestCatIdx >= 0) {
      const winner = projectedCatalog[bestCatIdx];
      if (!winner) continue;
      usedCat.add(bestCatIdx);
      sumErrSq += bestDistSq;
      pairs.push({
        px: det.x,
        py: det.y,
        sky: winner.star.unitEq,
        weight: 1 / (1 + bestDistSq * 0.12)
      });
      matchedIndices.push(i);
      matchedDistSqPx.push(bestDistSq);
      matchedFluxes.push(det.flux);
      matchedMags.push(winner.star.magnitude);
      matchedCatalog.push(winner.star);
    }
  }

  const usedDet = new Set<number>(matchedIndices);
  const refPairs: PixelSkyMatch[] = [];
  let extraHits = 0;
  for (const body of extraBodies) {
    const bp = projectEqToImagePixel(body.unitEq, model);
    if (!bp.inFront || bp.x < -16 || bp.x > model.width + 16 || bp.y < -16 || bp.y > model.height + 16) {
      continue;
    }
    let bestDetIdx = -1;
    let bestDistSq = maxDistSq * 1.44;
    for (let i = 0; i < checkCount; i += 1) {
      if (usedDet.has(i)) continue;
      const det = detected[i];
      if (!det) continue;
      const dx = det.x - bp.x;
      const dy = det.y - bp.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestDetIdx = i;
      }
    }
    if (bestDetIdx >= 0) {
      const det = detected[bestDetIdx];
      if (!det) continue;
      usedDet.add(bestDetIdx);
      extraHits += 1;
      sumErrSq += bestDistSq;
      refPairs.push({
        px: det.x,
        py: det.y,
        sky: body.unitEq,
        weight: 1.2 / (1 + bestDistSq * 0.12)
      });
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of [...pairs, ...refPairs]) {
    if (p.px < minX) minX = p.px;
    if (p.px > maxX) maxX = p.px;
    if (p.py < minY) minY = p.py;
    if (p.py > maxY) maxY = p.py;
  }
  const spanPx = pairs.length + extraHits >= 2 ? Math.hypot(maxX - minX, maxY - minY) : 0;
  const spanRatio = spanPx / Math.max(1, Math.min(model.width, model.height));
  const k = pairs.length + extraHits;
  const magnitudeRankCorr = computeMagnitudeRankCorrelation(matchedFluxes, matchedMags);
  const bayes = computeBayesianLogOdds({
    checkCount,
    catalogCountInFrame: projectedCatalog.length + extraBodies.length,
    frameAreaPx: Math.max(1, model.width * model.height),
    matchRadiusPx,
    matchedDetIndices: matchedIndices,
    matchedDistSqPx,
    extraBodyHits: extraHits,
    magnitudeRankCorr
  });

  return {
    pairs,
    refPairs,
    matchedIndices,
    matchedCatalog,
    rmsPx: k > 0 ? Math.sqrt(sumErrSq / k) : 999,
    logOdds: bayes.logOdds,
    falseProb: bayes.falseProb,
    spanRatio,
    checkedCount: bayes.checkedCount,
    magnitudeRankCorr
  };
}

function projectReferenceBodies(
  model: CameraProjectionModel,
  extraBodies: readonly ExtraReferenceBody[],
  detected: readonly DetectedStarBlob[],
  matchRadiusPx: number
): ProjectedReferenceBody[] {
  const maxDistSq = matchRadiusPx * matchRadiusPx * 1.6;
  const projected: ProjectedReferenceBody[] = [];
  for (const body of extraBodies) {
    const p = projectEqToImagePixel(body.unitEq, model);
    if (!p.inFront || p.x < -12 || p.x > model.width + 12 || p.y < -12 || p.y > model.height + 12) {
      continue;
    }
    let matchedIdx: number | null = null;
    let bestD2 = maxDistSq;
    for (let i = 0; i < detected.length; i += 1) {
      const det = detected[i];
      if (!det) continue;
      const d2 = (det.x - p.x) * (det.x - p.x) + (det.y - p.y) * (det.y - p.y);
      if (d2 < bestD2) {
        bestD2 = d2;
        matchedIdx = i;
      }
    }
    const eq = unitCartesianToRaDec(body.unitEq);
    projected.push({
      id: body.id,
      name: body.name,
      kind: body.kind,
      magnitude: body.magnitude,
      raHours: eq.raHours,
      decDeg: eq.decDeg,
      x: p.x,
      y: p.y,
      matchedDetectedIndex: matchedIdx
    });
  }
  return projected;
}

function meetsLowStarMatchGuard(
  totalInliers: number,
  rmsPx: number,
  falseProb: number,
  spanRatio: number,
  logOdds: number
): boolean {
  return (
    totalInliers >= MIN_LOW_STAR_INLIERS &&
    rmsPx <= MAX_LOW_STAR_RMS_PX &&
    falseProb <= MAX_LOW_STAR_FALSE_PROB &&
    spanRatio >= MIN_LOW_STAR_SPAN_RATIO &&
    logOdds >= MIN_LOW_STAR_LOG_ODDS
  );
}

/**
 * Blindly or with an optional FOV hint solves the celestial orientation, plate scale, and radial distortion
 * of an astronomical photo against a StarQuadIndex.
 */
export function solveSkyPhotoFromDetections(
  detectedStars: readonly DetectedStarBlob[],
  index: StarQuadIndex,
  options: PlateSolveOptions
): PlateSolveOutcome {
  const startMs = performance.now();
  const { width, height, hintedVerticalFovDeg, starNamesById } = options;
  const extraBodies = options.extraReferenceBodies ?? [];
  const hintSource: PlateFovHintSource =
    options.fovHintSource ??
    (hintedVerticalFovDeg && Number.isFinite(hintedVerticalFovDeg) ? "manual" : "none");
  const isNarrowTelescopeHint =
    hintSource === "manual" &&
    hintedVerticalFovDeg !== null &&
    hintedVerticalFovDeg !== undefined &&
    hintedVerticalFovDeg <= 4.5;
  const resolvedParityMode: PlateParityMode =
    options.parityMode ?? (options.allowMirrored === true || isNarrowTelescopeHint ? "both" : "normal");
  const parities: readonly (1 | -1)[] =
    resolvedParityMode === "both" ? [1, -1] : resolvedParityMode === "mirrored" ? [-1] : [1];
  const maxVerticalFovDeg =
    hintSource === "manual" && hintedVerticalFovDeg && hintedVerticalFovDeg >= 80
      ? 130
      : MAX_BLIND_VERTICAL_FOV_DEG;
  const maxAnyDimFovDeg = Math.max(maxVerticalFovDeg + 8, 104);
  const allowLowStarUrban =
    hintSource !== "none" && detectedStars.length <= MAX_SPARSE_URBAN_DETECTIONS;
  const minAcceptedInliers = allowLowStarUrban ? MIN_LOW_STAR_INLIERS : MIN_INLIER_MATCHES;
  const deepSearch = options.deepSearch === true;
  const skipWasmLoad = options.skipWasmLoad === true;
  const maxImageQuadsOverride = options.maxImageQuadsOverride;
  const isProbePass = maxImageQuadsOverride !== undefined && maxImageQuadsOverride > 0;
  const timeoutMs = options.timeoutMs ?? (deepSearch ? 35_000 : 3600);

  if (detectedStars.length < minAcceptedInliers) {
    return {
      ok: false,
      reason: "too_few_stars",
      message: `Only ${String(detectedStars.length)} stars detected; need at least ${String(minAcceptedInliers)} clean stars.`
    };
  }

  const rankedAll = scoreQuadStars(detectedStars, width, height, Math.min(240, detectedStars.length));
  const rawPool = rankedAll.slice(0, deepSearch ? 96 : 60);
  const minDim = Math.min(width, height);
  const baseSchedule = buildTrialSchedule(index, hintedVerticalFovDeg, hintSource);
  const isDenseSubDegPack = index.stars.length >= 400_000;
  const schedule: TrialPassSpec[] = isProbePass
    ? baseSchedule.slice(0, 1).map((p) => ({
        ...p,
        maxImageQuads: Math.min(p.maxImageQuads, maxImageQuadsOverride),
        maxCandidatesPerQuad: Math.min(p.maxCandidatesPerQuad, 18)
      }))
    : deepSearch
      ? baseSchedule.map((p) => ({
          ...p,
          maxImageQuads: Math.max(p.maxImageQuads * 3, 1800),
          // Keep candidate cap tight so dense packs scan more uniformized sky quads instead of 50k junk candidates.
          maxCandidatesPerQuad: isDenseSubDegPack
            ? Math.min(p.maxCandidatesPerQuad, 20)
            : Math.min(MAX_KD_RESULTS, Math.min(32, Math.max(p.maxCandidatesPerQuad, 24))),
          seedDistSq: isDenseSubDegPack ? p.seedDistSq * 0.9 : p.seedDistSq * 1.25
        }))
      : baseSchedule;
  const testedQuadKeys = new Set<number>();
  const kdOut = new Int32Array(MAX_KD_RESULTS);
  const kdStack = new Int32Array(256);
  const seedProjX = new Float32Array(200);
  const seedProjY = new Float32Array(200);
  const bucketCursors = new Int32Array(512);
  const seenStarStamp = new Uint32Array(index.stars.length);
  let stampSeq = 0;
  const nextStamp = (): number => {
    stampSeq += 1;
    if (stampSeq >= 0xffff_fffe) {
      seenStarStamp.fill(0);
      stampSeq = 1;
    }
    return stampSeq;
  };
  if (index.kdTree && !isProbePass && !skipWasmLoad) {
    ensureWasmVerifierLoaded(index);
  }
  const searchStartMs = performance.now();
  const safetyLimitMs = timeoutMs;
  const maxCrpixAttempts = deepSearch ? 12 : 4;
  let crpixLoopAttempts = 0;
  let bestSeenScore: number | null = null;
  let bestSeenInliers = 0;
  let bestSeenRmsPx: number | null = null;
  let bestSeenFovDeg: number | null = null;
  const runStats = {
    testedImageQuads: 0,
    testedCandidates: 0,
    timedOut: false,
    usedNmsFallback: false
  };

  const recordCandidateSeen = (logOdds: number, inliers: number, rmsPx: number, fovDeg: number) => {
    if (bestSeenScore === null || logOdds > bestSeenScore) {
      bestSeenScore = logOdds;
      bestSeenInliers = inliers;
      bestSeenRmsPx = rmsPx;
      bestSeenFovDeg = fovDeg;
    }
  };

  const buildMissDiagnostics = (): PlateSolveMissDiagnostics => ({
    bestScore: bestSeenScore,
    bestInliers: bestSeenInliers,
    bestRmsPx: bestSeenRmsPx,
    bestFovDeg: bestSeenFovDeg,
    scaleRatio:
      bestSeenFovDeg !== null && hintedVerticalFovDeg && hintedVerticalFovDeg > 0
        ? bestSeenFovDeg / hintedVerticalFovDeg
        : null,
    testedImageQuads: runStats.testedImageQuads,
    testedCandidates: runStats.testedCandidates,
    timedOut: runStats.timedOut,
    usedNmsFallback: runStats.usedNmsFallback
  });

  const bestState: {
    current: {
      model: CameraProjectionModel;
      logOdds: number;
      inliers: number;
      rmsPx: number;
      seedQuad?: readonly { readonly x: number; readonly y: number; readonly catalogId: number }[];
      seedQuadTier?: number;
    } | null;
  } = { current: null };

  const isConfidentEnough = () =>
    bestState.current !== null &&
    bestState.current.logOdds > HIGH_CONFIDENCE_LOG_ODDS &&
    bestState.current.inliers >= Math.min(18, Math.max(10, Math.floor(detectedStars.length * 0.4)));
  const hasBestHypothesis = () => bestState.current !== null;

  const runPoolSchedule = (pool: readonly DetectedStarBlob[], passesToRun: readonly TrialPassSpec[], deadlineMs: number) => {
  for (let passIdx = 0; passIdx < passesToRun.length; passIdx += 1) {
    const pass = passesToRun[passIdx];
    if (!pass) continue;
    if (isConfidentEnough()) break;
    if (performance.now() > deadlineMs) {
      runStats.timedOut = true;
      break;
    }
    // Only slice remaining time across multi-projection fisheye passes so standard pass 0 keeps full budget.
    const isFisheyePass = pass.projectionKind !== "tan-sip";
    const remainingFisheye = isFisheyePass
      ? passesToRun.slice(passIdx).filter((p) => p.projectionKind !== "tan-sip").length
      : 1;
    const remainingMs = Math.max(0, deadlineMs - performance.now());
    const passDeadlineMs =
      isFisheyePass && remainingFisheye > 1
        ? performance.now() + Math.max(900, remainingMs / remainingFisheye)
        : deadlineMs;
    const workingPool = computeWorkingStarPoints(
      pool,
      width,
      height,
      pass.fovDeg,
      pass.k1Guess,
      pass.projectionKind
    );
    // Keep fisheye seed/verification on original sensor pixels so workingPool rectification is not double-applied.
    const matchPool = isFisheyePass ? pool : workingPool;
    const matchAllDetected =
      !isFisheyePass && pass.fovDeg !== null && Math.abs(pass.k1Guess) > 1e-4
        ? computeWorkingStarPoints(
            detectedStars,
            width,
            height,
            pass.fovDeg,
            pass.k1Guess,
            pass.projectionKind
          )
        : detectedStars;

    const pts2d = workingPool.map((s) => ({ x: s.x / height, y: s.y / height }));
    let preferredDiamRange: readonly [number, number] | null = null;
    if (pass.fovDeg !== null && index.tierMeta && index.tierMeta.length > 0 && pass.tiers.length > 0) {
      let minTierDeg = Infinity;
      let maxTierDeg = 0;
      for (const ti of pass.tiers) {
        const tm = index.tierMeta[ti];
        if (!tm || tm.count <= 0) continue;
        if (tm.minDiamDeg < minTierDeg) minTierDeg = tm.minDiamDeg;
        if (tm.maxDiamDeg > maxTierDeg) maxTierDeg = tm.maxDiamDeg;
      }
      if (Number.isFinite(minTierDeg) && maxTierDeg > minTierDeg && maxTierDeg < pass.fovDeg * 0.65) {
        preferredDiamRange = [minTierDeg / (pass.fovDeg * 1.45), maxTierDeg / (pass.fovDeg * 0.65)];
      }
    }
    const imgQuads = buildImageQuads(pts2d, 0.068, pass.maxImageQuads, deepSearch, preferredDiamRange);
    const seedRadius = Math.sqrt(pass.seedDistSq);
    const keyTol = Math.min(0.026, seedRadius * 0.52);

    const batchSize = pass.tiers.length > 1 ? 80 : Math.max(1, imgQuads.length);
    for (let qStart = 0; qStart < imgQuads.length; qStart += batchSize) {
      if (isConfidentEnough()) break;
      if (performance.now() > passDeadlineMs || performance.now() > deadlineMs) {
        runStats.timedOut = true;
        break;
      }
      const qEnd = Math.min(imgQuads.length, qStart + batchSize);

      // Interleave quad batches across scale tiers so bright wide quads test every scale before timeout.
      for (const tierIdx of pass.tiers) {
        if (isConfidentEnough()) break;
        if (performance.now() > passDeadlineMs || performance.now() > deadlineMs) {
          runStats.timedOut = true;
          break;
        }

        for (let qi = qStart; qi < qEnd; qi += 1) {
          const iq = imgQuads[qi];
          if (!iq) continue;
          if (isConfidentEnough()) break;
          if (performance.now() > passDeadlineMs || performance.now() > deadlineMs) {
            runStats.timedOut = true;
            break;
          }
          runStats.testedImageQuads += 1;

        const imgStarA = matchPool[iq.idxA];
        const imgStarB = matchPool[iq.idxB];
        const imgStarC = matchPool[iq.idxC];
        const imgStarD = matchPool[iq.idxD];
        if (!imgStarA || !imgStarB || !imgStarC || !imgStarD) continue;

        for (const parity of parities) {
          const qcx = iq.cx;
          const qcy = parity === 1 ? iq.cy : -iq.cy;
          const qdx = iq.dx;
          const qdy = parity === 1 ? iq.dy : -iq.dy;

          const activeTierMeta = index.tierMeta?.[tierIdx];
          // Bound proposed FOV by the active catalog tier's physical quad scale so narrow packs never propose wide ~79° guesses.
          const tierMinFov = activeTierMeta ? Math.max(0.16, activeTierMeta.minDiamDeg * 0.65) : 0.16;
          const tierMaxFov = activeTierMeta
            ? Math.min(maxVerticalFovDeg, Math.max(activeTierMeta.maxDiamDeg * 4.8, activeTierMeta.maxDiamDeg + 1.5))
            : maxVerticalFovDeg;
          // Tighter 4-corner gate for high-density sub-degree packs (Gaia/Tycho) kills random quad coincidences early.
          const qErrLimit =
            index.stars.length >= 400_000 && pass.projectionKind === "tan-sip"
              ? Math.max(4.5, Math.min(7.5, minDim * 0.01))
              : Math.max(6.5, minDim * 0.018);

          let candCount = 0;
          let wasmVerified = false;
          if (index.kdTree) {
            const verifiedCount = skipWasmLoad
              ? null
              : queryAndVerifyQuadCandidatesAccelerated(
                  index.kdTree,
                  tierIdx,
                  qcx,
                  qcy,
                  qdx,
                  qdy,
                  seedRadius,
                  Math.min(MAX_KD_RESULTS, pass.maxCandidatesPerQuad),
                  imgStarA.x,
                  imgStarA.y,
                  imgStarB.x,
                  imgStarB.y,
                  imgStarC.x,
                  imgStarC.y,
                  imgStarD.x,
                  imgStarD.y,
                  width,
                  height,
                  parity,
                  pass.projectionKind,
                  pass.fovDeg,
                  hintedVerticalFovDeg,
                  pass.hintToleranceRatio,
                  tierMinFov,
                  tierMaxFov,
                  qErrLimit,
                  kdOut
                );
            if (verifiedCount !== null) {
              candCount = verifiedCount;
              wasmVerified = true;
            } else {
              candCount = skipWasmLoad
                ? queryKdTree4DRadius(
                    index.kdTree,
                    index.quadCoords,
                    tierIdx,
                    qcx,
                    qcy,
                    qdx,
                    qdy,
                    seedRadius,
                    kdOut,
                    Math.min(MAX_KD_RESULTS, pass.maxCandidatesPerQuad),
                    kdStack
                  )
                : queryKdTree4DAccelerated(
                    index.kdTree,
                    index.quadCoords,
                    tierIdx,
                    qcx,
                    qcy,
                    qdx,
                    qdy,
                    seedRadius,
                    kdOut,
                    Math.min(MAX_KD_RESULTS, pass.maxCandidatesPerQuad),
                    kdStack
                  );
            }
          } else {
            const keys = getCandidateHashKeysForQuad(tierIdx, qcx, qcy, qdx, qdy, keyTol);
            testedQuadKeys.clear();
            for (const key of keys) {
              const bucket = index.hashTable.get(key);
              if (!bucket) continue;
              for (const qIdx of bucket) {
                if (testedQuadKeys.has(qIdx)) continue;
                testedQuadKeys.add(qIdx);
                const qBase = qIdx * 4;
                const dc = qcx - (index.quadCoords[qBase] ?? 0);
                const dcy = qcy - (index.quadCoords[qBase + 1] ?? 0);
                const dd = qdx - (index.quadCoords[qBase + 2] ?? 0);
                const ddy = qdy - (index.quadCoords[qBase + 3] ?? 0);
                if (dc * dc + dcy * dcy + dd * dd + ddy * ddy > pass.seedDistSq) continue;
                if (candCount < Math.min(MAX_KD_RESULTS, pass.maxCandidatesPerQuad)) {
                  kdOut[candCount] = qIdx;
                  candCount += 1;
                }
              }
            }
          }

          for (let ci = 0; ci < candCount; ci += 1) {
            runStats.testedCandidates += 1;
            const qIdx = kdOut[ci] ?? 0;
            const qBase = qIdx * 4;
            const catA = index.stars[index.quadStarIds[qBase] ?? 0];
            const catB = index.stars[index.quadStarIds[qBase + 1] ?? 0];
            const catC = index.stars[index.quadStarIds[qBase + 2] ?? 0];
            const catD = index.stars[index.quadStarIds[qBase + 3] ?? 0];
            if (!catA || !catB || !catC || !catD) continue;

            const angDiamRad = index.quadDiamsRad[qIdx] ?? 0.2;
            const pixAB = Math.hypot(imgStarA.x - imgStarB.x, imgStarA.y - imgStarB.y);
            if (!wasmVerified && pass.fovDeg !== null) {
              const fPass = focalPxFromFovDeg(height, pass.fovDeg, pass.projectionKind);
              const expectedDiamRad =
                pass.projectionKind === "equidistant"
                  ? pixAB / fPass
                  : pass.projectionKind === "equisolid"
                    ? 2 * Math.asin(Math.min(1, pixAB / (2 * fPass)))
                    : pass.projectionKind === "stereographic"
                      ? 4 * Math.atan(pixAB / (4 * fPass))
                      : 2 * Math.atan(pixAB / (2 * fPass));
              if (Math.abs(angDiamRad - expectedDiamRad) > Math.max(0.05, expectedDiamRad * 0.42)) {
                continue;
              }
            }

            const initialFocal =
              pass.projectionKind === "equidistant"
                ? pixAB / Math.max(0.002, angDiamRad)
                : pass.projectionKind === "equisolid"
                  ? pixAB / Math.max(0.002, 2 * Math.sin(angDiamRad * 0.5))
                  : pass.projectionKind === "stereographic"
                    ? pixAB / Math.max(0.002, 4 * Math.tan(angDiamRad * 0.25))
                    : pixAB / Math.max(0.002, 2 * Math.tan(angDiamRad * 0.5));
            const approxFovDeg = fovDegFromFocalPx(height, initialFocal, pass.projectionKind);
            if (!wasmVerified) {
              if (approxFovDeg < tierMinFov || approxFovDeg > tierMaxFov) continue;
              if (
                pass.hintToleranceRatio !== null &&
                hintedVerticalFovDeg &&
                Math.abs(approxFovDeg - hintedVerticalFovDeg) >
                  hintedVerticalFovDeg * pass.hintToleranceRatio
              ) {
                continue;
              }
            }

            const seedModel = fitCameraModelFromMatches(
              [
                { px: imgStarA.x, py: imgStarA.y, sky: catA.unitEq },
                { px: imgStarB.x, py: imgStarB.y, sky: catB.unitEq },
                { px: imgStarC.x, py: imgStarC.y, sky: catC.unitEq },
                { px: imgStarD.x, py: imgStarD.y, sky: catD.unitEq }
              ],
              width,
              height,
              parity,
              initialFocal,
              false,
              pass.projectionKind,
              false
            );

            if (!wasmVerified) {
              const pA = projectEqToImagePixel(catA.unitEq, seedModel);
              const pB = projectEqToImagePixel(catB.unitEq, seedModel);
              const pC = projectEqToImagePixel(catC.unitEq, seedModel);
              const pD = projectEqToImagePixel(catD.unitEq, seedModel);
              if (!pA.inFront || !pB.inFront || !pC.inFront || !pD.inFront) continue;
              if (
                Math.hypot(pA.x - imgStarA.x, pA.y - imgStarA.y) > qErrLimit ||
                Math.hypot(pB.x - imgStarB.x, pB.y - imgStarB.y) > qErrLimit ||
                Math.hypot(pC.x - imgStarC.x, pC.y - imgStarC.y) > qErrLimit ||
                Math.hypot(pD.x - imgStarD.x, pD.y - imgStarD.y) > qErrLimit
              ) {
                continue;
              }
            }

            const seedTolPx =
              approxFovDeg >= 44
                ? Math.max(14, minDim * 0.036)
                : Math.max(9, Math.min(20, minDim * 0.02));

            const quick = quickSeedFilter(
              index,
              seedModel,
              approxFovDeg,
              matchPool,
              seedTolPx,
              seedProjX,
              seedProjY,
              bucketCursors
            );
            const expectedRandomQuick =
              Math.max(0, Math.min(18, matchPool.length) - 4) *
              Math.min(0.65, (quick.projCount * Math.PI * seedTolPx * seedTolPx) / Math.max(1, width * height));
            const minQuickHits = allowLowStarUrban
              ? 4
              : quick.projCount >= 70
                ? Math.max(5, 4 + Math.ceil(expectedRandomQuick + 1.15))
                : 5;
            if (quick.hits < minQuickHits) continue;

            const visCatalog = queryCatalogStarsInFrame(index, seedModel, seenStarStamp, nextStamp());
            const check = computeFieldMatchMetrics(
              seedModel,
              matchAllDetected,
              visCatalog,
              seedTolPx,
              extraBodies,
              false
            );
            const seedInliers = check.pairs.length + check.refPairs.length;
            if (seedInliers >= minAcceptedInliers) {
              const rawPairs: PixelSkyMatch[] = check.matchedIndices
                .map((detIdx, k) => {
                  const rawStar = detectedStars[detIdx];
                  const pair = check.pairs[k];
                  return rawStar && pair
                    ? {
                        px: rawStar.x,
                        py: rawStar.y,
                        sky: pair.sky,
                        ...(pair.weight !== undefined ? { weight: pair.weight } : {})
                      }
                    : null;
                })
                .filter((p): p is PixelSkyMatch => p !== null);

              const refined = fitCameraModelFromMatches(
                [...rawPairs, ...check.refPairs],
                width,
                height,
                parity,
                seedModel.focalLengthPx,
                true,
                pass.projectionKind,
                false
              );
              const strictTol = Math.max(4.5, Math.min(16, minDim * 0.015));
              const recheck = computeFieldMatchMetrics(
                refined,
                detectedStars,
                queryCatalogStarsInFrame(index, refined, seenStarStamp, nextStamp()),
                strictTol,
                extraBodies,
                false
              );
              const recheckInliers = recheck.pairs.length + recheck.refPairs.length;
              const maxLoopRms = Math.min(MAX_LOOP_RMS_PX, strictTol * 0.44);
              let acceptedModel = refined;
              let acceptedCheck = recheck;
              // Off-center crops and wide warped lenses exceed locked-CRPIX RMS; run one fast tweak2 pass when inlier count is high.
              if (
                pass.projectionKind === "tan-sip" &&
                crpixLoopAttempts < maxCrpixAttempts &&
                recheckInliers >= 16 &&
                recheck.rmsPx > maxLoopRms &&
                recheck.rmsPx <= 13.5 &&
                recheck.spanRatio >= 0.25
              ) {
                crpixLoopAttempts += 1;
                const tweakPairs: PixelSkyMatch[] = recheck.matchedIndices
                  .map((detIdx, k) => {
                    const rawStar = detectedStars[detIdx];
                    const pair = recheck.pairs[k];
                    return rawStar && pair
                      ? {
                          px: rawStar.x,
                          py: rawStar.y,
                          sky: pair.sky,
                          ...(pair.weight !== undefined ? { weight: pair.weight } : {})
                        }
                      : null;
                  })
                  .filter((p): p is PixelSkyMatch => p !== null);
                const crpixRefined = fitCameraModelFromMatches(
                  [...tweakPairs, ...recheck.refPairs],
                  width,
                  height,
                  parity,
                  refined.focalLengthPx,
                  true,
                  "tan-sip",
                  true
                );
                const crpixCheck = computeFieldMatchMetrics(
                  crpixRefined,
                  detectedStars,
                  queryCatalogStarsInFrame(index, crpixRefined, seenStarStamp, nextStamp()),
                  strictTol,
                  extraBodies,
                  false
                );
                if (crpixCheck.pairs.length + crpixCheck.refPairs.length >= MIN_INLIER_MATCHES && crpixCheck.rmsPx < acceptedCheck.rmsPx) {
                  acceptedModel = crpixRefined;
                  acceptedCheck = crpixCheck;
                }
              }
              const acceptedInliers = acceptedCheck.pairs.length + acceptedCheck.refPairs.length;
              recordCandidateSeen(
                acceptedCheck.logOdds,
                acceptedInliers,
                acceptedCheck.rmsPx,
                fovDegFromFocalPx(height, acceptedModel.focalLengthPx, pass.projectionKind)
              );
              // Allow strongly-supported widefield crops (AP/BP distortion before final tweak2) to reach final SIP-o3 verification.
              const effectiveMaxLoopRms =
                acceptedInliers >= 32 && acceptedCheck.logOdds >= 46 && acceptedCheck.spanRatio >= 0.45
                  ? Math.max(maxLoopRms, 7.8)
                  : acceptedInliers >= 24 && acceptedCheck.logOdds >= 38 && acceptedCheck.spanRatio >= 0.35
                    ? Math.max(maxLoopRms, 6.8)
                    : maxLoopRms;
              const denseLoopOk =
                acceptedCheck.falseProb <= 0.14 ||
                (acceptedCheck.logOdds >= 140 &&
                  acceptedInliers >= 24 &&
                  acceptedCheck.rmsPx <= 4.0 &&
                  acceptedCheck.falseProb <= 0.28);
              const tightSeedMaxRms = Math.min(3.5, Math.max(2.2, minDim * 0.0014));
              const tightSeedBoostOk =
                acceptedInliers >= 10 &&
                acceptedCheck.rmsPx <= tightSeedMaxRms &&
                acceptedCheck.falseProb <= 0.015 &&
                acceptedCheck.spanRatio >= 0.25 &&
                (acceptedCheck.magnitudeRankCorr ?? 0) >= 0.55 &&
                acceptedCheck.logOdds >= 28;
              const passesStandard =
                acceptedInliers >= MIN_INLIER_MATCHES &&
                acceptedCheck.rmsPx <= effectiveMaxLoopRms &&
                denseLoopOk &&
                acceptedCheck.spanRatio >= 0.2 &&
                (acceptedCheck.logOdds > (bestState.current?.logOdds ?? MIN_LOG_ODDS) ||
                  (bestState.current === null && tightSeedBoostOk));
              const passesLowStar =
                allowLowStarUrban &&
                parity === 1 &&
                acceptedInliers < MIN_INLIER_MATCHES &&
                meetsLowStarMatchGuard(
                  acceptedInliers,
                  acceptedCheck.rmsPx,
                  acceptedCheck.falseProb,
                  acceptedCheck.spanRatio,
                  acceptedCheck.logOdds
                ) &&
                acceptedCheck.logOdds > (bestState.current?.logOdds ?? MIN_LOW_STAR_LOG_ODDS);
              if (passesStandard || passesLowStar) {
                bestState.current = {
                  model: acceptedModel,
                  logOdds: acceptedCheck.logOdds,
                  inliers: acceptedInliers,
                  rmsPx: acceptedCheck.rmsPx,
                  seedQuad: [
                    { x: imgStarA.x, y: imgStarA.y, catalogId: catA.id },
                    { x: imgStarB.x, y: imgStarB.y, catalogId: catB.id },
                    { x: imgStarC.x, y: imgStarC.y, catalogId: catC.id },
                    { x: imgStarD.x, y: imgStarD.y, catalogId: catD.id }
                  ],
                  seedQuadTier: tierIdx
                };
                if (isConfidentEnough()) break;
              }
            }
          }
          if (isConfidentEnough()) break;
        }
      }
      }
    }
  }
  };

  // Reserve part of the budget for stratified uniformPool/nmsPool when dense/globular fields have >=60 detections,
  // while keeping total runtime bounded by safetyLimitMs.
  const hasFallbackRetry =
    !isProbePass && (detectedStars.length >= 60);
  const rawBudgetMs = hasFallbackRetry
    ? Math.round(safetyLimitMs * 0.58)
    : safetyLimitMs;
  if (!isProbePass && !hintedVerticalFovDeg && index.stars.length < 40_000 && schedule.length >= 2) {
    // Share blind widefield budget across every scale/distortion pass so k1=-0.09 (52°) is never starved by 74°.
    const passCount = schedule.length;
    for (let pi = 0; pi < passCount; pi += 1) {
      if (hasBestHypothesis()) break;
      const share = pi === 0 ? 0.4 : 0.6 / Math.max(1, passCount - 1);
      const cumShare = pi === 0 ? 0.4 : 0.4 + share * pi;
      runPoolSchedule(rawPool, schedule.slice(pi, pi + 1), searchStartMs + Math.round(rawBudgetMs * cumShare));
    }
  } else {
    runPoolSchedule(rawPool, schedule, searchStartMs + rawBudgetMs);
  }

  // Fallback/retry: run stratified uniformized pool spanning outer field (critical for globular clusters
  // like M13/Omega Cen and bright cores like LMC), falling back to spatial NMS if needed.
  if (
    !isProbePass &&
    !bestState.current &&
    (runStats.timedOut || runStats.testedCandidates >= 1200 || detectedStars.length >= 60)
  ) {
    const basePass = schedule[0];
    if (basePass) {
      const uniformPool = selectUniformizedPool(rankedAll, width, height, deepSearch ? 64 : 44);
      if (uniformPool.length >= minAcceptedInliers) {
        const uniformPass: TrialPassSpec = {
          ...basePass,
          fovDeg: basePass.k1Guess !== 0 ? basePass.fovDeg : null,
          hintToleranceRatio:
            basePass.hintToleranceRatio !== null
              ? Math.max(0.55, basePass.hintToleranceRatio)
              : null,
          maxImageQuads: Math.min(deepSearch ? 960 : 380, basePass.maxImageQuads),
          maxCandidatesPerQuad: Math.min(deepSearch ? 22 : 18, basePass.maxCandidatesPerQuad)
        };
        const totalEnd = searchStartMs + safetyLimitMs;
        const uniformDeadline = Math.min(totalEnd, Math.max(performance.now() + 250, searchStartMs + Math.round(safetyLimitMs * 0.79)));
        runPoolSchedule(uniformPool, [uniformPass], uniformDeadline);
      }
      if (!hasBestHypothesis()) {
        const nmsPool = selectSpatialNmsPool(rankedAll, width, height, deepSearch ? 64 : 48);
        if (nmsPool.length >= minAcceptedInliers) {
          runStats.usedNmsFallback = true;
          const nmsPass: TrialPassSpec = {
            ...basePass,
            // Widen nms-retry scale tolerance across ~0.45x-1.55x (covers 0.65x-1.5x cleanly).
            fovDeg: basePass.k1Guess !== 0 ? basePass.fovDeg : null,
            hintToleranceRatio:
              basePass.hintToleranceRatio !== null
                ? Math.max(0.55, basePass.hintToleranceRatio)
                : null,
            maxImageQuads: Math.min(deepSearch ? 960 : 420, basePass.maxImageQuads),
            maxCandidatesPerQuad: Math.min(deepSearch ? 24 : 20, basePass.maxCandidatesPerQuad)
          };
          const nmsDeadline = searchStartMs + safetyLimitMs;
          runPoolSchedule(nmsPool, [nmsPass], nmsDeadline);
        }
      }
    }
  }

  const bestHypothesis = bestState.current;
  if (!bestHypothesis) {
    const diagnostics = buildMissDiagnostics();
    const parts: string[] = [];
    if (diagnostics.bestScore !== null) {
      parts.push(`bestScore=${diagnostics.bestScore.toFixed(1)}`);
      parts.push(`inl=${String(diagnostics.bestInliers)}`);
    } else {
      parts.push("bestScore=none");
    }
    if (diagnostics.scaleRatio !== null) {
      parts.push(`scaleRatio=${diagnostics.scaleRatio.toFixed(2)}x`);
    } else if (diagnostics.bestFovDeg !== null) {
      parts.push(`fov≈${diagnostics.bestFovDeg.toFixed(1)}°`);
    }
    parts.push(diagnostics.timedOut ? "timeout" : "exhausted");
    if (diagnostics.usedNmsFallback) parts.push("nms-retry");
    return {
      ok: false,
      reason: "no_pattern_match",
      message: `No catalog star pattern matched. Try entering an approximate FOV or capturing clearer stars. (${parts.join(", ")})`,
      diagnostics
    };
  }

  // Final iterative tweak2 pass: expand catalog verification, fit CRPIX + TAN-SIP order 2/3, then re-verify.
  const finalTol = Math.max(4.2, Math.min(14, minDim * 0.013));
  const finalVis = queryCatalogStarsInFrame(index, bestHypothesis.model);
  const finalMetrics = computeFieldMatchMetrics(
    bestHypothesis.model,
    detectedStars,
    finalVis,
    finalTol,
    extraBodies,
    true
  );
  const finalMatchPairs = [...finalMetrics.pairs, ...finalMetrics.refPairs];
  const projKind = bestHypothesis.model.projectionKind ?? "tan-sip";
  let finalModel =
    finalMatchPairs.length >= minAcceptedInliers
      ? fitCameraModelFromMatches(
          finalMatchPairs,
          width,
          height,
          bestHypothesis.model.parity,
          bestHypothesis.model.focalLengthPx,
          true,
          projKind,
          projKind === "tan-sip" && finalMatchPairs.length >= 16
        )
      : bestHypothesis.model;

  // One extra tweak2 iteration on expanded inlier sets tightens wide cropped lenses (e.g. high AP/BP distortion).
  if (projKind === "tan-sip" && finalMatchPairs.length >= 24) {
    const iterMetrics = computeFieldMatchMetrics(
      finalModel,
      detectedStars,
      queryCatalogStarsInFrame(index, finalModel),
      finalTol,
      extraBodies,
      true
    );
    const iterPairs = [...iterMetrics.pairs, ...iterMetrics.refPairs];
    if (iterPairs.length > finalMatchPairs.length && iterMetrics.rmsPx > 1.8) {
      const iterModel = fitCameraModelFromMatches(
        iterPairs,
        width,
        height,
        finalModel.parity,
        finalModel.focalLengthPx,
        true,
        projKind,
        true
      );
      const iterCheck = computeFieldMatchMetrics(
        iterModel,
        detectedStars,
        queryCatalogStarsInFrame(index, iterModel),
        finalTol,
        extraBodies,
        true
      );
      if (iterCheck.logOdds >= iterMetrics.logOdds && iterCheck.rmsPx <= iterMetrics.rmsPx + 0.15) {
        finalModel = iterModel;
      }
    }
  }

  // Tighten final match radius when initial tweak2 alignment is already sub-2px so dense starfields stay crisp.
  const postVerifyTol =
    finalMetrics.rmsPx < 2.2
      ? Math.max(4.5, Math.min(finalTol, Math.max(5.0, finalMetrics.rmsPx * 3.5)))
      : finalTol;
  const postMetrics = computeFieldMatchMetrics(
    finalModel,
    detectedStars,
    queryCatalogStarsInFrame(index, finalModel),
    postVerifyTol,
    extraBodies,
    true
  );
  const fovHeightDeg = fovDegFromFocalPx(height, finalModel.focalLengthPx, projKind);
  const fovWidthDeg = fovDegFromFocalPx(width, finalModel.focalLengthPx, projKind);
  const fovBoundsOk = fovHeightDeg <= maxVerticalFovDeg && fovWidthDeg <= maxAnyDimFovDeg;
  const maxFinalRms = Math.min(MAX_FINAL_RMS_PX, postVerifyTol * 0.46);
  const totalInliers = postMetrics.pairs.length + postMetrics.refPairs.length;
  // Wide cropped or slightly trailed frames with massive verified support (50+ stars, logOdds >= 120,
  // strong mag rank & span) carry ~4.8-6.2px residual distortion even after SIP-o3 refinement.
  const strongWideCropSupport =
    postMetrics.logOdds >= 80 &&
    totalInliers >= 40 &&
    postMetrics.rmsPx <= 5.6 &&
    postMetrics.falseProb <= 0.16 &&
    postMetrics.spanRatio >= 0.6 &&
    (postMetrics.magnitudeRankCorr ?? 0) >= 0.35;
  const massiveTrailedWideSupport =
    postMetrics.logOdds >= 120 &&
    totalInliers >= 50 &&
    postMetrics.rmsPx <= 6.3 &&
    postMetrics.falseProb <= 0.18 &&
    postMetrics.spanRatio >= 0.6 &&
    (postMetrics.magnitudeRankCorr ?? 0) >= 0.45;
  const effectiveMaxFinalRms = massiveTrailedWideSupport
    ? Math.max(maxFinalRms, 6.3)
    : strongWideCropSupport
      ? Math.max(maxFinalRms, 5.6)
      : maxFinalRms;
  const densityOk =
    postMetrics.falseProb <= MAX_FINAL_FALSE_PROB ||
    (postMetrics.logOdds >= 95 && totalInliers >= 14 && postMetrics.rmsPx <= 2.4 && postMetrics.falseProb <= 0.28) ||
    strongWideCropSupport ||
    massiveTrailedWideSupport ||
    (postMetrics.logOdds >= 140 && totalInliers >= 24 && postMetrics.rmsPx <= 4.0 && postMetrics.falseProb <= 0.28);
  const razorTightMatch =
    totalInliers >= 12 &&
    postMetrics.rmsPx <= Math.min(3.0, Math.max(2.0, minDim * 0.0012)) &&
    postMetrics.falseProb <= 0.01 &&
    postMetrics.spanRatio >= 0.3 &&
    (postMetrics.magnitudeRankCorr ?? 0) >= 0.55 &&
    postMetrics.logOdds >= 30;
  const standardOk =
    fovBoundsOk &&
    totalInliers >= MIN_INLIER_MATCHES &&
    postMetrics.rmsPx <= effectiveMaxFinalRms &&
    densityOk &&
    postMetrics.spanRatio >= MIN_FINAL_SPAN_RATIO &&
    (postMetrics.logOdds >= MIN_LOG_ODDS || razorTightMatch);
  const lowStarOk =
    fovBoundsOk &&
    (finalModel.parity === 1 || resolvedParityMode === "mirrored") &&
    allowLowStarUrban &&
    meetsLowStarMatchGuard(
      totalInliers,
      postMetrics.rmsPx,
      postMetrics.falseProb,
      postMetrics.spanRatio,
      postMetrics.logOdds
    );

  if (!standardOk && !lowStarOk) {
    recordCandidateSeen(postMetrics.logOdds, totalInliers, postMetrics.rmsPx, fovHeightDeg);
    const diagnostics = buildMissDiagnostics();
    const ratioNote =
      diagnostics.scaleRatio !== null ? `, scaleRatio=${diagnostics.scaleRatio.toFixed(2)}x` : "";
    return {
      ok: false,
      reason: "low_confidence",
      message: `Low confidence — candidate alignment lacked tight verified inliers. (bestScore=${postMetrics.logOdds.toFixed(1)}, inl=${String(totalInliers)}, rms=${postMetrics.rmsPx.toFixed(1)}px${ratioNote})`,
      diagnostics
    };
  }

  const confidenceTier: PlateSolveConfidenceTier =
    totalInliers < MIN_INLIER_MATCHES
      ? "low-star"
      : postMetrics.logOdds >= HIGH_CONFIDENCE_LOG_ODDS &&
          totalInliers >= 14 &&
          postMetrics.rmsPx <= 3.6
        ? "high"
        : "standard";

  const referenceBodies = projectReferenceBodies(finalModel, extraBodies, detectedStars, finalTol);
  const centerEqRad = unitCartesianToRaDec(finalModel.centerEq);
  const rollDeg = computeCelestialRollDeg(finalModel);

  const matchedPairs: MatchedStarPair[] = [];
  const zpSamples: number[] = [];
  for (let i = 0; i < postMetrics.matchedIndices.length; i += 1) {
    const detIdx = postMetrics.matchedIndices[i];
    const cat = postMetrics.matchedCatalog[i];
    const det = detIdx !== undefined ? detectedStars[detIdx] : undefined;
    if (detIdx === undefined || !cat || !det) continue;
    if (det.flux > 0 && Number.isFinite(cat.magnitude)) {
      zpSamples.push(cat.magnitude + 2.5 * Math.log10(det.flux));
    }
    const proj = projectEqToImagePixel(cat.unitEq, finalModel);
    const eq = unitCartesianToRaDec(cat.unitEq);
    matchedPairs.push({
      detectedIndex: detIdx,
      catalogId: cat.id,
      name: starNamesById?.[String(cat.id)] ?? null,
      raHours: eq.raHours,
      decDeg: eq.decDeg,
      magnitude: cat.magnitude,
      bvColor: cat.bvColor,
      catalogX: proj.x,
      catalogY: proj.y,
      errorPx: Math.hypot(det.x - proj.x, det.y - proj.y),
      inFrame: proj.x >= 0 && proj.x <= width && proj.y >= 0 && proj.y <= height
    });
  }

  let photometricZeropoint: number | undefined;
  let photometricZeropointErr: number | undefined;
  if (zpSamples.length >= 4) {
    zpSamples.sort((a, b) => a - b);
    const zpMed = zpSamples[zpSamples.length >> 1] ?? 0;
    const absDevs = zpSamples.map((z) => Math.abs(z - zpMed)).sort((a, b) => a - b);
    const mad = absDevs[absDevs.length >> 1] ?? 0.2;
    photometricZeropoint = Number(zpMed.toFixed(3));
    photometricZeropointErr = Number(Math.max(0.08, Math.min(1.5, 1.4826 * mad)).toFixed(2));
  }

  const allFrameStars = queryCatalogStarsInFrame(index, finalModel);
  const visibleCatalogStars: ProjectedCatalogStar[] = [];
  for (const star of allFrameStars) {
    const proj = projectEqToImagePixel(star.unitEq, finalModel);
    if (!proj.inFront) continue;
    if (proj.x < 0 || proj.x > width || proj.y < 0 || proj.y > height) continue;
    const eq = unitCartesianToRaDec(star.unitEq);
    visibleCatalogStars.push({
      catalogId: star.id,
      name: starNamesById?.[String(star.id)] ?? null,
      raHours: eq.raHours,
      decDeg: eq.decDeg,
      magnitude: star.magnitude,
      bvColor: star.bvColor,
      x: proj.x,
      y: proj.y
    });
  }
  visibleCatalogStars.sort((a, b) => a.magnitude - b.magnitude);

  // Flag bright compact unmatched detections well away from catalog stars and known bodies as potential transients.
  const unmatchedTransients: UnmatchedTransient[] = [];
  if (totalInliers >= 10) {
    const matchedDetSet = new Set<number>(postMetrics.matchedIndices);
    for (const body of referenceBodies) {
      if (body.matchedDetectedIndex !== null) matchedDetSet.add(body.matchedDetectedIndex);
    }
    const minSepSq = Math.pow(finalTol * 2.0, 2);
    const minEdgePx = minDim * 0.04;
    const fwhmSample = detectedStars
      .slice(0, Math.min(40, detectedStars.length))
      .map((s) => s.fwhmPx)
      .sort((a, b) => a - b);
    const medFwhm = fwhmSample.length > 0 ? (fwhmSample[fwhmSample.length >> 1] ?? 3.0) : 3.0;
    const maxTransientFwhm = Math.min(6.8, Math.max(4.6, medFwhm * 1.65));
    // Require transient candidates to stand above the solving catalog's faint completeness floor
    // so unindexed deeper stars (e.g. G 13.1+ on Gaia DR3 frames) aren't flagged as transients.
    const matchedFluxes = postMetrics.matchedIndices
      .map((idx) => detectedStars[idx]?.flux ?? 0)
      .filter((f) => f > 0)
      .sort((a, b) => a - b);
    const minTransientFlux =
      matchedFluxes.length >= 8
        ? Math.max(
            (matchedFluxes[matchedFluxes.length >> 1] ?? 0) * 1.08,
            (matchedFluxes[matchedFluxes.length >> 2] ?? 0) * 1.25
          )
        : 0;
    const crx = finalModel.crpixX ?? width * 0.5;
    const cry = finalModel.crpixY ?? height * 0.5;
    for (let i = 0; i < Math.min(36, detectedStars.length) && unmatchedTransients.length < MAX_TRANSIENTS; i += 1) {
      if (matchedDetSet.has(i)) continue;
      const det = detectedStars[i];
      if (
        !det ||
        det.snr < 18 ||
        det.flux < minTransientFlux ||
        det.eccentricity > 0.65 ||
        det.areaPx < 4 ||
        det.fwhmPx > maxTransientFwhm ||
        det.x < minEdgePx ||
        det.x > width - minEdgePx ||
        det.y < minEdgePx ||
        det.y > height - minEdgePx
      ) {
        continue;
      }
      let nearKnown = false;
      for (const s of visibleCatalogStars) {
        const dx = det.x - s.x;
        const dy = det.y - s.y;
        if (dx * dx + dy * dy < minSepSq) {
          nearKnown = true;
          break;
        }
      }
      if (nearKnown) continue;
      for (const b of referenceBodies) {
        const dx = det.x - b.x;
        const dy = det.y - b.y;
        if (dx * dx + dy * dy < minSepSq * 1.6) {
          nearKnown = true;
          break;
        }
      }
      if (nearKnown) continue;
      const camRay = imagePixelToCameraUnitRay(
        det.x,
        det.y,
        crx,
        cry,
        finalModel.focalLengthPx,
        finalModel.radialK1,
        finalModel.parity,
        finalModel.projectionKind ?? "tan-sip",
        finalModel.sip
      );
      const eqVec = {
        x: finalModel.rightEq.x * camRay.x + finalModel.downEq.x * camRay.y + finalModel.centerEq.x * camRay.z,
        y: finalModel.rightEq.y * camRay.x + finalModel.downEq.y * camRay.y + finalModel.centerEq.y * camRay.z,
        z: finalModel.rightEq.z * camRay.x + finalModel.downEq.z * camRay.y + finalModel.centerEq.z * camRay.z
      };
      const eq = unitCartesianToRaDec(eqVec);
      const estMag =
        photometricZeropoint !== undefined && det.flux > 0
          ? Number((photometricZeropoint - 2.5 * Math.log10(det.flux)).toFixed(2))
          : undefined;
      unmatchedTransients.push({
        x: det.x,
        y: det.y,
        snr: det.snr,
        flux: det.flux,
        raHours: eq.raHours,
        decDeg: eq.decDeg,
        ...(estMag !== undefined ? { estimatedMag: estMag } : {}),
        ...(estMag !== undefined && photometricZeropointErr !== undefined
          ? { estimatedMagErr: photometricZeropointErr }
          : {})
      });
    }
  }

  return {
    ok: true,
    solution: {
      centerRaHours: centerEqRad.raHours,
      centerDecDeg: centerEqRad.decDeg,
      fovHeightDeg,
      fovWidthDeg,
      rollDeg,
      parity: finalModel.parity,
      focalLengthPx: finalModel.focalLengthPx,
      radialK1: finalModel.radialK1,
      matchedInliers: totalInliers,
      checkedDetectedStars: Math.max(totalInliers, postMetrics.checkedCount),
      residualRmsPx: postMetrics.rmsPx,
      logOddsScore: postMetrics.logOdds,
      solveTimeMs: performance.now() - startMs,
      confidenceTier,
      fovHintSourceUsed: hintSource,
      ...(postMetrics.magnitudeRankCorr !== null ? { magnitudeRankCorr: postMetrics.magnitudeRankCorr } : {}),
      ...(photometricZeropoint !== undefined ? { photometricZeropoint } : {}),
      ...(photometricZeropointErr !== undefined ? { photometricZeropointErr } : {}),
      indexSource: options.indexSource ?? "runtime",
      projection: finalModel,
      matchedPairs,
      visibleCatalogStars,
      referenceBodies,
      unmatchedTransients,
      ...(bestHypothesis.seedQuad ? { seedQuad: bestHypothesis.seedQuad } : {}),
      ...(bestHypothesis.seedQuadTier !== undefined ? { seedQuadTier: bestHypothesis.seedQuadTier } : {})
    }
  };
}

export { MAX_MATCH_DIST_SQ_2D, RAD_TO_DEG };
