import type { DecodedStarCatalog } from "../catalogs/binaryFormat.ts";
import { vecToHealpixNest } from "../catalogs/healpix.ts";
import { computeSpatialBucketKey, type CartesianVec3 } from "../catalogs/spatialGrid.ts";
import { buildKdTree4D, type KdTree4D } from "./kdTree4d.ts";

export interface IndexedStarEntry {
  readonly index: number;
  readonly id: number;
  readonly unitEq: CartesianVec3;
  readonly magnitude: number;
  readonly bvColor: number;
}

export interface QuadScaleTierConfig {
  readonly name: string;
  readonly healpixOrder: number;
  readonly maxPerCell: number;
  readonly maxMagnitude: number;
  readonly minDiamDeg: number;
  readonly maxDiamDeg: number;
  readonly maxQuadsPerStar: number;
  readonly passes?: number;
}

export interface QuadTierMeta {
  readonly offset: number;
  readonly count: number;
  readonly minDiamDeg: number;
  readonly maxDiamDeg: number;
}

export interface StarQuadIndex {
  readonly stars: readonly IndexedStarEntry[];
  readonly spatialBuckets: ReadonlyMap<string, readonly number[]>;
  readonly spatialGridDims?: { readonly raBuckets: number; readonly decBuckets: number };
  readonly quadCount: number;
  readonly quadStarIds: Uint32Array;
  readonly quadCoords: Float32Array;
  readonly quadDiamsRad: Float32Array;
  readonly hashTable: ReadonlyMap<number, readonly number[]>;
  readonly tierCount: number;
  readonly tierMeta?: readonly QuadTierMeta[];
  readonly kdTree?: KdTree4D;
}

export interface QuadFeature2D {
  readonly cx: number;
  readonly cy: number;
  readonly dx: number;
  readonly dy: number;
  readonly diam: number;
  readonly idxA: number;
  readonly idxB: number;
  readonly idxC: number;
  readonly idxD: number;
}

const DEG_TO_RAD = Math.PI / 180;
const HASH_BINS = 22;
const Y_SHIFT = 0.55;
const Y_RANGE = 1.1;
const MIN_SUB_SEP_RATIO = 0.08;
const MAX_CIRCLE_RADIUS_SQ = 0.53 * 0.53;

export const DEFAULT_QUAD_TIERS: readonly QuadScaleTierConfig[] = [
  {
    name: "wide",
    healpixOrder: 2,
    maxPerCell: 5,
    maxMagnitude: 5.4,
    minDiamDeg: 11,
    maxDiamDeg: 64,
    maxQuadsPerStar: 16
  },
  {
    name: "medium",
    healpixOrder: 3,
    maxPerCell: 5,
    maxMagnitude: 6.0,
    minDiamDeg: 3.8,
    maxDiamDeg: 18,
    maxQuadsPerStar: 12
  },
  {
    name: "narrow",
    healpixOrder: 4,
    maxPerCell: 5,
    maxMagnitude: 6.5,
    minDiamDeg: 0.85,
    maxDiamDeg: 6.6,
    maxQuadsPerStar: 10
  },
  {
    name: "telephoto",
    healpixOrder: 5,
    maxPerCell: 6,
    maxMagnitude: 6.5,
    minDiamDeg: 0.32,
    maxDiamDeg: 1.9,
    maxQuadsPerStar: 12
  }
] as const;

export function quantizeQuadCoordX(val: number): number {
  return Math.max(0, Math.min(HASH_BINS - 1, Math.floor(val * HASH_BINS)));
}

export function quantizeQuadCoordY(val: number): number {
  const norm = (val + Y_SHIFT) / Y_RANGE;
  return Math.max(0, Math.min(HASH_BINS - 1, Math.floor(norm * HASH_BINS)));
}

export function packQuadHashKey(
  tierIdx: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number
): number {
  return (((((tierIdx * HASH_BINS + bx0) * HASH_BINS + by0) * HASH_BINS + bx1) * HASH_BINS) + by1) | 0;
}

export function getCandidateHashKeysForQuad(
  tierIdx: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  tol = 0.032
): number[] {
  const x0a = quantizeQuadCoordX(cx - tol);
  const x0b = quantizeQuadCoordX(cx + tol);
  const y0a = quantizeQuadCoordY(cy - tol);
  const y0b = quantizeQuadCoordY(cy + tol);
  const x1a = quantizeQuadCoordX(dx - tol);
  const x1b = quantizeQuadCoordX(dx + tol);
  const y1a = quantizeQuadCoordY(dy - tol);
  const y1b = quantizeQuadCoordY(dy + tol);

  const keys: number[] = [];
  for (let bx0 = x0a; bx0 <= x0b; bx0 += 1) {
    for (let by0 = y0a; by0 <= y0b; by0 += 1) {
      for (let bx1 = x1a; bx1 <= x1b; bx1 += 1) {
        for (let by1 = y1a; by1 <= y1b; by1 += 1) {
          keys.push(packQuadHashKey(tierIdx, bx0, by0, bx1, by1));
        }
      }
    }
  }
  return keys;
}

/**
 * Computes canonical 4-star quad feature from 2D tangent/pixel points.
 */
export function buildCanonicalQuad2D(
  pts: readonly { readonly x: number; readonly y: number }[],
  i0: number,
  i1: number,
  i2: number,
  i3: number
): QuadFeature2D | null {
  const indices = [i0, i1, i2, i3] as const;
  let bestA = -1;
  let bestB = -1;
  let bestDistSq = 0;

  for (let a = 0; a < 4; a += 1) {
    const pa = pts[indices[a] ?? 0];
    if (!pa) continue;
    for (let b = a + 1; b < 4; b += 1) {
      const pb = pts[indices[b] ?? 0];
      if (!pb) continue;
      const dx = pb.x - pa.x;
      const dy = pb.y - pa.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > bestDistSq) {
        bestDistSq = d2;
        bestA = a;
        bestB = b;
      }
    }
  }
  if (bestA < 0 || bestDistSq < 1e-8) return null;

  const diam = Math.sqrt(bestDistSq);
  const rem: number[] = [];
  for (let k = 0; k < 4; k += 1) {
    if (k !== bestA && k !== bestB) rem.push(k);
  }
  if (rem.length !== 2) return null;

  let idxA = indices[bestA] ?? 0;
  let idxB = indices[bestB] ?? 0;
  let idxC = indices[rem[0] ?? 0] ?? 0;
  let idxD = indices[rem[1] ?? 0] ?? 0;

  const pA = pts[idxA];
  const pB = pts[idxB];
  const pC = pts[idxC];
  const pD = pts[idxD];
  if (!pA || !pB || !pC || !pD) return null;

  const ux = (pB.x - pA.x) / diam;
  const uy = (pB.y - pA.y) / diam;
  const vx = -uy;
  const vy = ux;

  let cx = ((pC.x - pA.x) * ux + (pC.y - pA.y) * uy) / diam;
  let cy = ((pC.x - pA.x) * vx + (pC.y - pA.y) * vy) / diam;
  let dx = ((pD.x - pA.x) * ux + (pD.y - pA.y) * uy) / diam;
  let dy = ((pD.x - pA.x) * vx + (pD.y - pA.y) * vy) / diam;

  if (
    (cx - 0.5) * (cx - 0.5) + cy * cy > MAX_CIRCLE_RADIUS_SQ ||
    (dx - 0.5) * (dx - 0.5) + dy * dy > MAX_CIRCLE_RADIUS_SQ
  ) {
    return null;
  }

  if (Math.hypot(cx - dx, cy - dy) < MIN_SUB_SEP_RATIO) return null;
  if (Math.hypot(cx, cy) < MIN_SUB_SEP_RATIO || Math.hypot(cx - 1, cy) < MIN_SUB_SEP_RATIO) return null;
  if (Math.hypot(dx, dy) < MIN_SUB_SEP_RATIO || Math.hypot(dx - 1, dy) < MIN_SUB_SEP_RATIO) return null;

  if (cx + dx > 1) {
    const tmp = idxA;
    idxA = idxB;
    idxB = tmp;
    cx = 1 - cx;
    cy = -cy;
    dx = 1 - dx;
    dy = -dy;
  }

  if (cx > dx || (cx === dx && cy > dy)) {
    const tmp = idxC;
    idxC = idxD;
    idxD = tmp;
    const tcx = cx;
    const tcy = cy;
    cx = dx;
    cy = dy;
    dx = tcx;
    dy = tcy;
  }

  return { cx, cy, dx, dy, diam, idxA, idxB, idxC, idxD };
}

function projectToLocalTangent2D(
  center: CartesianVec3,
  target: CartesianVec3,
  eastAxis: CartesianVec3,
  northAxis: CartesianVec3
): { readonly x: number; readonly y: number } | null {
  const z = target.x * center.x + target.y * center.y + target.z * center.z;
  if (z <= 0.1) return null;
  return {
    x: (target.x * eastAxis.x + target.y * eastAxis.y + target.z * eastAxis.z) / z,
    y: (target.x * northAxis.x + target.y * northAxis.y + target.z * northAxis.z) / z
  };
}

function buildTangentAxes(center: CartesianVec3): {
  readonly eastAxis: CartesianVec3;
  readonly northAxis: CartesianVec3;
} {
  const upRef: CartesianVec3 = Math.abs(center.y) < 0.92 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const ex = upRef.y * center.z - upRef.z * center.y;
  const ey = upRef.z * center.x - upRef.x * center.z;
  const ez = upRef.x * center.y - upRef.y * center.x;
  const eLen = Math.hypot(ex, ey, ez) || 1;
  const eastAxis: CartesianVec3 = { x: ex / eLen, y: ey / eLen, z: ez / eLen };
  const nx = center.y * eastAxis.z - center.z * eastAxis.y;
  const ny = center.z * eastAxis.x - center.x * eastAxis.z;
  const nz = center.x * eastAxis.y - center.y * eastAxis.x;
  const nLen = Math.hypot(nx, ny, nz) || 1;
  return {
    eastAxis,
    northAxis: { x: nx / nLen, y: ny / nLen, z: nz / nLen }
  };
}

function buildTierCellMap(
  stars: readonly IndexedStarEntry[],
  cfg: QuadScaleTierConfig
): Map<number, IndexedStarEntry[]> {
  const byCell = new Map<number, IndexedStarEntry[]>();
  for (const star of stars) {
    if (star.magnitude > cfg.maxMagnitude) break;
    const cell = vecToHealpixNest(cfg.healpixOrder, star.unitEq);
    let bucket = byCell.get(cell);
    if (!bucket) {
      bucket = [];
      byCell.set(cell, bucket);
    }
    bucket.push(star);
  }
  return byCell;
}

function selectUniformFromCellMap(
  byCell: ReadonlyMap<number, readonly IndexedStarEntry[]>,
  cfg: QuadScaleTierConfig,
  passOffset = 0
): IndexedStarEntry[] {
  const picked: IndexedStarEntry[] = [];
  const step = Math.max(1, Math.floor(cfg.maxPerCell * 0.5));
  const rawSkip = passOffset * step;
  for (const list of byCell.values()) {
    const count = Math.min(cfg.maxPerCell, list.length);
    const start = rawSkip < list.length ? rawSkip : rawSkip % list.length;
    for (let k = 0; k < count; k += 1) {
      const s = list[(start + k) % list.length];
      if (s) picked.push(s);
    }
  }
  return picked;
}

function hasAndMarkQuad(
  seenPairs: Map<number, Set<number>>,
  s0: number,
  s1: number,
  s2: number,
  s3: number
): boolean {
  let a = s0;
  let b = s1;
  let c = s2;
  let d = s3;
  if (a > b) { const t = a; a = b; b = t; }
  if (c > d) { const t = c; c = d; d = t; }
  if (a > c) { const t = a; a = c; c = t; }
  if (b > d) { const t = b; b = d; d = t; }
  if (b > c) { const t = b; b = c; c = t; }

  // Safe numeric packing for up to 4,194,303 catalog stars (2^44 < Number.MAX_SAFE_INTEGER).
  const loKey = a * 4_194_304 + b;
  const hiVal = c * 4_194_304 + d;
  let bucket = seenPairs.get(loKey);
  if (bucket) {
    if (bucket.has(hiVal)) return true;
    bucket.add(hiVal);
    return false;
  }
  bucket = new Set<number>([hiVal]);
  seenPairs.set(loKey, bucket);
  return false;
}

/**
 * Builds a multi-scale, multi-pass HEALPix-uniformized 4-star quad index with a flat 4D KD-tree.
 */
export function buildMultiPassQuadIndex(
  sortedStarsInput: readonly IndexedStarEntry[],
  tiers: readonly QuadScaleTierConfig[] = DEFAULT_QUAD_TIERS,
  includeHashTable = true
): StarQuadIndex {
  const stars: IndexedStarEntry[] = sortedStarsInput.map((s, idx) => ({ ...s, index: idx }));
  const spatialBuckets = new Map<string, number[]>();
  const radToHours = 12 / Math.PI;
  const radToDeg = 180 / Math.PI;
  for (const star of stars) {
    const raHours = ((Math.atan2(-star.unitEq.z, star.unitEq.x) * radToHours) % 24 + 24) % 24;
    const decDeg = Math.asin(Math.max(-1, Math.min(1, star.unitEq.y))) * radToDeg;
    const key = computeSpatialBucketKey(raHours, decDeg);
    const list = spatialBuckets.get(key) ?? [];
    list.push(star.index);
    spatialBuckets.set(key, list);
  }

  const quadIdsList: number[] = [];
  const quadCoordsList: number[] = [];
  const quadDiamsList: number[] = [];
  const hashTable = new Map<number, number[]>();
  const tierMeta: QuadTierMeta[] = [];
  const tierOffsets: number[] = [];
  const tierCounts: number[] = [];

  for (let tierIdx = 0; tierIdx < tiers.length; tierIdx += 1) {
    const tier = tiers[tierIdx];
    if (!tier) continue;
    const tierStartOff = quadDiamsList.length;
    const minChordRad = tier.minDiamDeg * DEG_TO_RAD;
    const maxChordRad = tier.maxDiamDeg * DEG_TO_RAD;
    const cosMaxChord = Math.cos(maxChordRad);
    const radiusQueryDeg = Math.min(68, tier.maxDiamDeg * 1.02);
    const seenPairs = new Map<number, Set<number>>();
    const seenAnchors = new Set<number>();
    const byCell = buildTierCellMap(stars, tier);
    const passCount = Math.max(1, tier.passes ?? 1);

    for (let passIdx = 0; passIdx < passCount; passIdx += 1) {
      const tierStars = selectUniformFromCellMap(byCell, tier, passIdx);
      if (tierStars.length < 4) continue;
      // Scale neighbor grid resolution to tier diameter so narrow Tycho-2 tiers stay fast.
      const decBuckets =
        tier.maxDiamDeg <= 6
          ? Math.min(360, Math.max(18, Math.ceil(180 / Math.max(0.5, tier.maxDiamDeg * 1.1))))
          : 18;
      const raBuckets = decBuckets * 2;
      const tierBuckets = new Map<number, IndexedStarEntry[]>();
      const starDecRad = new Float64Array(tierStars.length);
      const starRaIdx = new Int32Array(tierStars.length);
      const starDecIdx = new Int32Array(tierStars.length);
      for (let i = 0; i < tierStars.length; i += 1) {
        const s = tierStars[i];
        if (!s) continue;
        const raHours = ((Math.atan2(-s.unitEq.z, s.unitEq.x) * radToHours) % 24 + 24) % 24;
        const decDeg = Math.max(-90, Math.min(89.999999, Math.asin(Math.max(-1, Math.min(1, s.unitEq.y))) * radToDeg));
        const rIdx = Math.floor((raHours / 24) * raBuckets);
        const dIdx = Math.floor(((decDeg + 90) / 180) * decBuckets);
        starDecRad[i] = decDeg * DEG_TO_RAD;
        starRaIdx[i] = rIdx;
        starDecIdx[i] = dIdx;
        const key = dIdx * raBuckets + rIdx;
        let bucket = tierBuckets.get(key);
        if (!bucket) {
          bucket = [];
          tierBuckets.set(key, bucket);
        }
        bucket.push(s);
      }
      const decSpan = Math.ceil((radiusQueryDeg / 180) * decBuckets);

      for (let i = 0; i < tierStars.length; i += 1) {
        const starA = tierStars[i];
        if (!starA || seenAnchors.has(starA.index)) continue;
        seenAnchors.add(starA.index);
        const centerDecIdx = starDecIdx[i] ?? 0;
        const centerRaIdx = starRaIdx[i] ?? 0;
        const minDecIdx = Math.max(0, centerDecIdx - decSpan);
        const maxDecIdx = Math.min(decBuckets - 1, centerDecIdx + decSpan);
        const maxAbsDecDeg = Math.min(90, Math.abs((starDecRad[i] ?? 0) * radToDeg) + radiusQueryDeg);
        const cosMaxDec = Math.cos(maxAbsDecDeg * DEG_TO_RAD);
        const raSpan =
          cosMaxDec < 0.08
            ? Math.ceil(raBuckets / 2)
            : Math.min(Math.ceil(raBuckets / 2), Math.ceil(((radiusQueryDeg / cosMaxDec) / 360) * raBuckets) + 1);
        const neighbors: { readonly star: IndexedStarEntry; readonly dot: number }[] = [];
        for (let d = minDecIdx; d <= maxDecIdx; d += 1) {
          const rowOff = d * raBuckets;
          if (raSpan * 2 + 1 >= raBuckets) {
            for (let r = 0; r < raBuckets; r += 1) {
              const list = tierBuckets.get(rowOff + r);
              if (!list) continue;
              for (const cand of list) {
                if (cand.index === starA.index) continue;
                const dot =
                  starA.unitEq.x * cand.unitEq.x +
                  starA.unitEq.y * cand.unitEq.y +
                  starA.unitEq.z * cand.unitEq.z;
                // Only bound by maxChordRad: interior stars C and D legitimately sit closer than
                // minDiamDeg from A/B, while final diameter angDiam is gated below.
                if (dot >= cosMaxChord && dot < 0.9999999999) {
                  neighbors.push({ star: cand, dot });
                }
              }
            }
          } else {
            for (let dr = -raSpan; dr <= raSpan; dr += 1) {
              const r = ((centerRaIdx + dr) % raBuckets + raBuckets) % raBuckets;
              const list = tierBuckets.get(rowOff + r);
              if (!list) continue;
              for (const cand of list) {
                if (cand.index === starA.index) continue;
                const dot =
                  starA.unitEq.x * cand.unitEq.x +
                  starA.unitEq.y * cand.unitEq.y +
                  starA.unitEq.z * cand.unitEq.z;
                // Only bound by maxChordRad: interior stars C and D legitimately sit closer than
                // minDiamDeg from A/B, while final diameter angDiam is gated below.
                if (dot >= cosMaxChord && dot < 0.9999999999) {
                  neighbors.push({ star: cand, dot });
                }
              }
            }
          }
        }
        if (neighbors.length < 3) continue;
        // Include both brightest anchors across the full tier circle and spaced near/mid stars
        // so compact interior quads and wide-baseline quads are both represented.
        const byBright = [...neighbors].sort((a, b) => a.star.magnitude - b.star.magnitude).slice(0, 8);
        const byNear = [...neighbors].sort((a, b) => b.dot - a.dot).slice(0, 4);
        const poolMap = new Map<number, IndexedStarEntry>();
        for (const n of byBright) poolMap.set(n.star.index, n.star);
        for (const n of byNear) poolMap.set(n.star.index, n.star);
        const localPool = Array.from(poolMap.values());

        const { eastAxis, northAxis } = buildTangentAxes(starA.unitEq);
        const localPts = [
          { x: 0, y: 0 },
          ...localPool
            .map((n) => projectToLocalTangent2D(starA.unitEq, n.unitEq, eastAxis, northAxis))
            .filter((p): p is { readonly x: number; readonly y: number } => p !== null)
        ];
        if (localPts.length < 4) continue;

        let quadsForStar = 0;
        const tripleCounts = new Map<number, number>();
        for (let sumRank = 3; sumRank < localPts.length * 3 && quadsForStar < tier.maxQuadsPerStar; sumRank += 1) {
          for (let b = 1; b < localPts.length && quadsForStar < tier.maxQuadsPerStar; b += 1) {
            for (let c = b + 1; c < localPts.length && quadsForStar < tier.maxQuadsPerStar; c += 1) {
              const d = sumRank - b - c;
              if (d <= c || d >= localPts.length) continue;
              const tripleKey = (b << 5) | c;
              if ((tripleCounts.get(tripleKey) ?? 0) >= 2) continue;

              const rawQuad = buildCanonicalQuad2D(localPts, 0, b, c, d);
              if (!rawQuad) continue;

              const lookupStar = (localIdx: number): IndexedStarEntry | undefined =>
                localIdx === 0 ? starA : localPool[localIdx - 1];
              const sA = lookupStar(rawQuad.idxA);
              const sB = lookupStar(rawQuad.idxB);
              const sC = lookupStar(rawQuad.idxC);
              const sD = lookupStar(rawQuad.idxD);
              if (!sA || !sB || !sC || !sD) continue;

              const sumX = sA.unitEq.x + sB.unitEq.x + sC.unitEq.x + sD.unitEq.x;
              const sumY = sA.unitEq.y + sB.unitEq.y + sC.unitEq.y + sD.unitEq.y;
              const sumZ = sA.unitEq.z + sB.unitEq.z + sC.unitEq.z + sD.unitEq.z;
              const len = Math.hypot(sumX, sumY, sumZ) || 1;
              const meanCenter: CartesianVec3 = { x: sumX / len, y: sumY / len, z: sumZ / len };
              const meanAxes = buildTangentAxes(meanCenter);
              const pA = projectToLocalTangent2D(meanCenter, sA.unitEq, meanAxes.eastAxis, meanAxes.northAxis);
              const pB = projectToLocalTangent2D(meanCenter, sB.unitEq, meanAxes.eastAxis, meanAxes.northAxis);
              const pC = projectToLocalTangent2D(meanCenter, sC.unitEq, meanAxes.eastAxis, meanAxes.northAxis);
              const pD = projectToLocalTangent2D(meanCenter, sD.unitEq, meanAxes.eastAxis, meanAxes.northAxis);
              if (!pA || !pB || !pC || !pD) continue;

              const centered = buildCanonicalQuad2D([pA, pB, pC, pD], 0, 1, 2, 3);
              if (!centered) continue;
              const mapped = [sA, sB, sC, sD];
              const fA = mapped[centered.idxA];
              const fB = mapped[centered.idxB];
              const fC = mapped[centered.idxC];
              const fD = mapped[centered.idxD];
              if (!fA || !fB || !fC || !fD) continue;

              const dotAB = Math.max(
                -1,
                Math.min(1, fA.unitEq.x * fB.unitEq.x + fA.unitEq.y * fB.unitEq.y + fA.unitEq.z * fB.unitEq.z)
              );
              const angDiam = Math.acos(dotAB);
              if (angDiam < minChordRad || angDiam > maxChordRad) continue;
              if (hasAndMarkQuad(seenPairs, fA.index, fB.index, fC.index, fD.index)) continue;

              const qIndex = quadDiamsList.length;
              quadIdsList.push(fA.index, fB.index, fC.index, fD.index);
              quadCoordsList.push(centered.cx, centered.cy, centered.dx, centered.dy);
              quadDiamsList.push(angDiam);

              if (includeHashTable) {
                const hashKey = packQuadHashKey(
                  tierIdx,
                  quantizeQuadCoordX(centered.cx),
                  quantizeQuadCoordY(centered.cy),
                  quantizeQuadCoordX(centered.dx),
                  quantizeQuadCoordY(centered.dy)
                );
                const bucket = hashTable.get(hashKey) ?? [];
                bucket.push(qIndex);
                hashTable.set(hashKey, bucket);
              }
              tripleCounts.set(tripleKey, (tripleCounts.get(tripleKey) ?? 0) + 1);
              quadsForStar += 1;
            }
          }
        }
      }
    }

    const tierLen = quadDiamsList.length - tierStartOff;
    tierOffsets.push(tierStartOff);
    tierCounts.push(tierLen);
    tierMeta.push({
      offset: tierStartOff,
      count: tierLen,
      minDiamDeg: tier.minDiamDeg,
      maxDiamDeg: tier.maxDiamDeg
    });
  }

  const quadCoords = Float32Array.from(quadCoordsList);
  const kdTree = buildKdTree4D(quadCoords, tierOffsets, tierCounts);

  return {
    stars,
    spatialBuckets,
    quadCount: quadDiamsList.length,
    quadStarIds: Uint32Array.from(quadIdsList),
    quadCoords,
    quadDiamsRad: Float32Array.from(quadDiamsList),
    hashTable,
    tierCount: tiers.length,
    tierMeta,
    kdTree
  };
}

/**
 * Builds a multi-scale 4-star geometric quad hash + KD-tree index directly from a decoded star catalog.
 */
export function buildStarQuadIndex(
  catalog: DecodedStarCatalog,
  tiers: readonly QuadScaleTierConfig[] = DEFAULT_QUAD_TIERS
): StarQuadIndex {
  const rawStars: IndexedStarEntry[] = [];
  for (let i = 0; i < catalog.count; i += 1) {
    const base = i * 3;
    const x = catalog.positions[base] ?? 0;
    const y = catalog.positions[base + 1] ?? 0;
    const z = catalog.positions[base + 2] ?? 0;
    const len = Math.hypot(x, y, z) || 1;
    rawStars.push({
      index: 0,
      id: catalog.ids[i] ?? 0,
      unitEq: { x: x / len, y: y / len, z: z / len },
      magnitude: catalog.magnitudes[i] ?? 6.5,
      bvColor: catalog.bvColors[i] ?? 0.5
    });
  }
  rawStars.sort((a, b) => a.magnitude - b.magnitude);
  return buildMultiPassQuadIndex(rawStars, tiers, true);
}
