import { computeSpatialBucketKey } from "../catalogs/spatialGrid.ts";
import type { KdTree4D } from "./kdTree4d.ts";
import type { IndexedStarEntry, StarQuadIndex } from "./starQuadIndex.ts";

export const QUAD_INDEX_MAGIC = 0x534b5149; // "SKQI"
export const QUAD_INDEX_VERSION = 1;
export const QUAD_INDEX_COMPACT_VERSION = 2;
const HEADER_BYTES = 32;
const TIER_META_BYTES = 20; // offset u32, count u32, root i32, minDeg f32, maxDeg f32
const STAR_STRIDE_BYTES = 24; // v1: id u32, x f32, y f32, z f32, mag f32, bv f32
const COMPACT_STAR_STRIDE_BYTES = 12; // v2: octX i32, octY i32, magU16 u16, bvI8 i8, flags u8
const INT32_SCALE = 2147483647;
const MAG_MIN = -2;
const MAG_MAX = 22;

function align4(n: number): number {
  return (n + 3) & ~3;
}

/**
 * Encodes a unit Cartesian vector into octahedral [-1, 1]^2 coordinates (< 0.0003" error at int32).
 */
function octEncode(x: number, y: number, z: number): readonly [number, number] {
  const invL1 = 1 / (Math.abs(x) + Math.abs(y) + Math.abs(z) || 1);
  let ox = x * invL1;
  let oy = y * invL1;
  if (z < 0) {
    const nx = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1);
    const ny = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1);
    ox = nx;
    oy = ny;
  }
  return [Math.max(-1, Math.min(1, ox)), Math.max(-1, Math.min(1, oy))];
}

function octDecode(ox: number, oy: number): { readonly x: number; readonly y: number; readonly z: number } {
  let x = ox;
  let y = oy;
  const z = 1 - Math.abs(ox) - Math.abs(oy);
  if (z < 0) {
    const nx = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1);
    const ny = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1);
    x = nx;
    y = ny;
  }
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

/**
 * Serializes a pre-built StarQuadIndex (stars, quads, and flat 4D KD-tree) into an
 * aligned zero-parse binary buffer suitable for static hosting and Worker transfer.
 */
export function encodeBinaryQuadIndex(
  index: StarQuadIndex,
  options: { readonly compact?: boolean } = {}
): ArrayBuffer {
  const tree = index.kdTree;
  if (!tree) {
    throw new Error("Cannot encode StarQuadIndex without a built 4D KD-tree.");
  }

  const compact = options.compact === true;
  const version = compact ? QUAD_INDEX_COMPACT_VERSION : QUAD_INDEX_VERSION;
  const starStride = compact ? COMPACT_STAR_STRIDE_BYTES : STAR_STRIDE_BYTES;

  const starCount = index.stars.length;
  const quadCount = index.quadCount;
  const tierCount = index.tierCount;
  const nodeCount = tree.nodeCount;
  const leafCount = tree.leafQuadIds.length;

  const tierMetaOffset = HEADER_BYTES;
  const starsOffset = align4(tierMetaOffset + tierCount * TIER_META_BYTES);
  const quadStarIdsOffset = align4(starsOffset + starCount * starStride);
  const quadCoordsOffset = align4(quadStarIdsOffset + quadCount * 4 * 4);
  const quadDiamsOffset = align4(quadCoordsOffset + quadCount * 4 * 4);
  const splitDimOffset = align4(quadDiamsOffset + quadCount * 4);
  const splitValOffset = align4(splitDimOffset + nodeCount);
  const leftOffset = align4(splitValOffset + nodeCount * 4);
  const rightOffset = align4(leftOffset + nodeCount * 4);
  const leafIdsOffset = align4(rightOffset + nodeCount * 4);
  const totalBytes = align4(leafIdsOffset + leafCount * 4);

  const buffer = new ArrayBuffer(totalBytes);
  const view = new DataView(buffer);

  view.setUint32(0, QUAD_INDEX_MAGIC, true);
  view.setUint32(4, version, true);
  view.setUint32(8, starCount, true);
  view.setUint32(12, quadCount, true);
  view.setUint32(16, tierCount, true);
  view.setUint32(20, nodeCount, true);
  view.setUint32(24, leafCount, true);
  view.setUint32(28, 0, true);

  let off = tierMetaOffset;
  for (let t = 0; t < tierCount; t += 1) {
    const meta = index.tierMeta?.[t];
    view.setUint32(off, meta?.offset ?? 0, true);
    view.setUint32(off + 4, meta?.count ?? 0, true);
    view.setInt32(off + 8, tree.tierRoots[t] ?? -1, true);
    view.setFloat32(off + 12, meta?.minDiamDeg ?? 0.25, true);
    view.setFloat32(off + 16, meta?.maxDiamDeg ?? 65, true);
    off += TIER_META_BYTES;
  }

  off = starsOffset;
  if (compact) {
    for (let i = 0; i < starCount; i += 1) {
      const s = index.stars[i];
      if (!s) continue;
      const [ox, oy] = octEncode(s.unitEq.x, s.unitEq.y, s.unitEq.z);
      const magNorm = Math.max(0, Math.min(1, (s.magnitude - MAG_MIN) / (MAG_MAX - MAG_MIN)));
      const bvQ = Math.max(-127, Math.min(127, Math.round(s.bvColor * 50)));
      view.setInt32(off, Math.round(ox * INT32_SCALE), true);
      view.setInt32(off + 4, Math.round(oy * INT32_SCALE), true);
      view.setUint16(off + 8, Math.round(magNorm * 65535), true);
      view.setInt8(off + 10, bvQ);
      view.setUint8(off + 11, 0);
      off += COMPACT_STAR_STRIDE_BYTES;
    }
  } else {
    for (let i = 0; i < starCount; i += 1) {
      const s = index.stars[i];
      if (!s) continue;
      view.setUint32(off, s.id, true);
      view.setFloat32(off + 4, s.unitEq.x, true);
      view.setFloat32(off + 8, s.unitEq.y, true);
      view.setFloat32(off + 12, s.unitEq.z, true);
      view.setFloat32(off + 16, s.magnitude, true);
      view.setFloat32(off + 20, s.bvColor, true);
      off += STAR_STRIDE_BYTES;
    }
  }

  new Uint32Array(buffer, quadStarIdsOffset, quadCount * 4).set(index.quadStarIds);
  new Float32Array(buffer, quadCoordsOffset, quadCount * 4).set(index.quadCoords);
  new Float32Array(buffer, quadDiamsOffset, quadCount).set(index.quadDiamsRad);
  new Uint8Array(buffer, splitDimOffset, nodeCount).set(tree.splitDim);
  new Float32Array(buffer, splitValOffset, nodeCount).set(tree.splitVal);
  new Int32Array(buffer, leftOffset, nodeCount).set(tree.left);
  new Int32Array(buffer, rightOffset, nodeCount).set(tree.right);
  new Int32Array(buffer, leafIdsOffset, leafCount).set(tree.leafQuadIds);

  return buffer;
}

/**
 * Decodes an aligned SKQI binary quad index directly into typed arrays with zero runtime tree rebuild.
 */
export function decodeBinaryQuadIndex(buffer: ArrayBuffer): StarQuadIndex {
  if (buffer.byteLength < HEADER_BYTES) {
    throw new Error("Invalid binary quad index: smaller than header.");
  }
  const view = new DataView(buffer);
  const magic = view.getUint32(0, true);
  if (magic !== QUAD_INDEX_MAGIC) {
    throw new Error(`Invalid binary quad index magic: 0x${magic.toString(16)}`);
  }
  const version = view.getUint32(4, true);
  if (version !== QUAD_INDEX_VERSION && version !== QUAD_INDEX_COMPACT_VERSION) {
    throw new Error(`Unsupported binary quad index version: ${String(version)}`);
  }
  const compact = version === QUAD_INDEX_COMPACT_VERSION;
  const starStride = compact ? COMPACT_STAR_STRIDE_BYTES : STAR_STRIDE_BYTES;

  const starCount = view.getUint32(8, true);
  const quadCount = view.getUint32(12, true);
  const tierCount = view.getUint32(16, true);
  const nodeCount = view.getUint32(20, true);
  const leafCount = view.getUint32(24, true);

  const tierMetaOffset = HEADER_BYTES;
  const starsOffset = align4(tierMetaOffset + tierCount * TIER_META_BYTES);
  const quadStarIdsOffset = align4(starsOffset + starCount * starStride);
  const quadCoordsOffset = align4(quadStarIdsOffset + quadCount * 4 * 4);
  const quadDiamsOffset = align4(quadCoordsOffset + quadCount * 4 * 4);
  const splitDimOffset = align4(quadDiamsOffset + quadCount * 4);
  const splitValOffset = align4(splitDimOffset + nodeCount);
  const leftOffset = align4(splitValOffset + nodeCount * 4);
  const rightOffset = align4(leftOffset + nodeCount * 4);
  const leafIdsOffset = align4(rightOffset + nodeCount * 4);
  const requiredBytes = align4(leafIdsOffset + leafCount * 4);
  if (buffer.byteLength < requiredBytes) {
    throw new Error("Corrupted binary quad index: truncated payload.");
  }

  const tierRoots = new Int32Array(tierCount);
  const tierMeta: {
    readonly offset: number;
    readonly count: number;
    readonly minDiamDeg: number;
    readonly maxDiamDeg: number;
  }[] = [];
  let off = tierMetaOffset;
  for (let t = 0; t < tierCount; t += 1) {
    const offset = view.getUint32(off, true);
    const count = view.getUint32(off + 4, true);
    tierRoots[t] = view.getInt32(off + 8, true);
    const minDiamDeg = view.getFloat32(off + 12, true);
    const maxDiamDeg = view.getFloat32(off + 16, true);
    tierMeta.push({ offset, count, minDiamDeg, maxDiamDeg });
    off += TIER_META_BYTES;
  }

  const stars: IndexedStarEntry[] = new Array<IndexedStarEntry>(starCount);
  const spatialBuckets = new Map<string, number[]>();
  // Use finer 2° or 1° buckets for dense Tycho-2 packs so frame queries don't scan 20,000+ stars per call.
  const raBuckets = starCount >= 500_000 ? 360 : starCount >= 150_000 ? 180 : 36;
  const decBuckets = raBuckets >> 1;
  off = starsOffset;
  const radToHours = 12 / Math.PI;
  const radToDeg = 180 / Math.PI;

  for (let i = 0; i < starCount; i += 1) {
    let id: number;
    let x: number;
    let y: number;
    let z: number;
    let magnitude: number;
    let bvColor: number;
    if (compact) {
      const ox = view.getInt32(off, true) / INT32_SCALE;
      const oy = view.getInt32(off + 4, true) / INT32_SCALE;
      const magU16 = view.getUint16(off + 8, true);
      const bvQ = view.getInt8(off + 10);
      const vec = octDecode(ox, oy);
      id = (0xc0000000 | i) >>> 0;
      x = vec.x;
      y = vec.y;
      z = vec.z;
      magnitude = MAG_MIN + (magU16 / 65535) * (MAG_MAX - MAG_MIN);
      bvColor = bvQ / 50;
      off += COMPACT_STAR_STRIDE_BYTES;
    } else {
      id = view.getUint32(off, true);
      x = view.getFloat32(off + 4, true);
      y = view.getFloat32(off + 8, true);
      z = view.getFloat32(off + 12, true);
      magnitude = view.getFloat32(off + 16, true);
      bvColor = view.getFloat32(off + 20, true);
      off += STAR_STRIDE_BYTES;
    }
    stars[i] = { index: i, id, unitEq: { x, y, z }, magnitude, bvColor };
    const raHours = ((Math.atan2(-z, x) * radToHours) % 24 + 24) % 24;
    const decDeg = Math.asin(Math.max(-1, Math.min(1, y))) * radToDeg;
    const key = computeSpatialBucketKey(raHours, decDeg, raBuckets, decBuckets);
    const bucket = spatialBuckets.get(key);
    if (bucket) bucket.push(i);
    else spatialBuckets.set(key, [i]);
  }

  const kdTree: KdTree4D = {
    tierCount,
    tierRoots,
    nodeCount,
    splitDim: new Uint8Array(buffer, splitDimOffset, nodeCount),
    splitVal: new Float32Array(buffer, splitValOffset, nodeCount),
    left: new Int32Array(buffer, leftOffset, nodeCount),
    right: new Int32Array(buffer, rightOffset, nodeCount),
    leafQuadIds: new Int32Array(buffer, leafIdsOffset, leafCount)
  };

  return {
    stars,
    spatialBuckets,
    spatialGridDims: { raBuckets, decBuckets },
    quadCount,
    quadStarIds: new Uint32Array(buffer, quadStarIdsOffset, quadCount * 4),
    quadCoords: new Float32Array(buffer, quadCoordsOffset, quadCount * 4),
    quadDiamsRad: new Float32Array(buffer, quadDiamsOffset, quadCount),
    hashTable: new Map(),
    tierCount,
    tierMeta,
    kdTree
  };
}
