import type { KdTree4D } from "./kdTree4d.ts";
import { queryKdTree4DRadius } from "./kdTree4d.ts";
import type { StarQuadIndex } from "./starQuadIndex.ts";
import type { ProjectionKind } from "./types.ts";

export interface WasmAstrometryKernel {
  readonly memory: { readonly buffer: ArrayBufferLike };
  readonly load_kd_tree: (
    slot: number,
    tierRoots: Int32Array,
    splitDim: Uint8Array,
    splitVal: Float32Array,
    left: Int32Array,
    right: Int32Array,
    leafQuadIds: Int32Array,
    quadCoords: Float32Array
  ) => void;
  readonly attach_verifier_data?: (
    slot: number,
    starsXyz: Float32Array,
    quadStarIds: Uint32Array,
    quadDiams: Float32Array
  ) => boolean;
  readonly unload_kd_tree: (slot: number) => void;
  readonly get_out_ptr: () => number;
  readonly query_loaded_kd_tree_4d_ptr: (
    slot: number,
    tierIdx: number,
    q0: number,
    q1: number,
    q2: number,
    q3: number,
    radius: number,
    maxResults: number
  ) => number;
  readonly query_and_verify_quad_candidates_ptr?: (
    slot: number,
    tierIdx: number,
    q0: number,
    q1: number,
    q2: number,
    q3: number,
    radius: number,
    maxResults: number,
    imgAx: number,
    imgAy: number,
    imgBx: number,
    imgBy: number,
    imgCx: number,
    imgCy: number,
    imgDx: number,
    imgDy: number,
    width: number,
    height: number,
    parity: number,
    projKind: number,
    passFovDeg: number,
    hintFovDeg: number,
    hintTolRatio: number,
    tierMinFov: number,
    tierMaxFov: number,
    qErrLimit: number
  ) => number;
}

export interface WasmAstrometryStatus {
  readonly kernelLoaded: boolean;
  readonly residentSlots: number;
  readonly verifierReadySlots: number;
  readonly lastError: string | null;
}

const MAX_RESIDENT_SLOTS = 2;
const LARGE_PACK_STAR_THRESHOLD = 400_000;
const WASM_NO_VERIFIER = 0xffffffff;

let activeKernel: WasmAstrometryKernel | null = null;
let lastKernelError: string | null = null;
const loadedSlots = new WeakMap<KdTree4D, number>();
const verifierAttachedTrees = new WeakSet<KdTree4D>();
const starsXyzCache = new WeakMap<StarQuadIndex, Float32Array>();
const lruOrder: { readonly tree: KdTree4D; readonly slot: number; readonly starCount: number }[] = [];
let nextSlotId = 1;

function projectionKindCode(kind: ProjectionKind): number {
  if (kind === "equidistant") return 1;
  if (kind === "equisolid") return 2;
  if (kind === "stereographic") return 3;
  return 0;
}

function getOrBuildStarsXyz(index: StarQuadIndex): Float32Array {
  const existing = starsXyzCache.get(index);
  if (existing) return existing;
  const xyz = new Float32Array(index.stars.length * 3);
  for (let i = 0; i < index.stars.length; i += 1) {
    const s = index.stars[i];
    if (!s) continue;
    const base = i * 3;
    xyz[base] = s.unitEq.x;
    xyz[base + 1] = s.unitEq.y;
    xyz[base + 2] = s.unitEq.z;
  }
  starsXyzCache.set(index, xyz);
  return xyz;
}

/**
 * Registers an initialized wasm-bindgen kernel compiled from packages/wasm-astrometry.
 * Passing null unloads cached slots and reverts cleanly to pure TypeScript typed-array search.
 */
export function registerWasmAstrometryKernel(kernel: WasmAstrometryKernel | null): void {
  if (activeKernel && !kernel) {
    for (const entry of lruOrder) {
      try {
        activeKernel.unload_kd_tree(entry.slot);
      } catch (err: unknown) {
        console.warn("[wasm-astrometry] Failed unloading slot during reset:", err);
      }
      loadedSlots.delete(entry.tree);
      verifierAttachedTrees.delete(entry.tree);
    }
    lruOrder.length = 0;
  }
  activeKernel = kernel;
  if (kernel) lastKernelError = null;
}

export function getWasmAstrometryStatus(): WasmAstrometryStatus {
  let verifierReadySlots = 0;
  for (const entry of lruOrder) {
    if (verifierAttachedTrees.has(entry.tree)) verifierReadySlots += 1;
  }
  return {
    kernelLoaded: activeKernel !== null,
    residentSlots: lruOrder.length,
    verifierReadySlots,
    lastError: lastKernelError
  };
}

export function isWasmAstrometryActive(tree?: KdTree4D): boolean {
  if (!activeKernel) return false;
  if (!tree) return true;
  return loadedSlots.has(tree);
}

/**
 * Uploads a KD-tree once into WASM linear memory with LRU slot eviction (max 2 small packs,
 * or 1 pack when stars exceed 400k) so memory stays bounded across Wide, Mid, Deep, Tycho-2, and Gaia.
 */
export function ensureWasmKdTreeLoaded(
  tree: KdTree4D,
  quadCoords: Float32Array,
  starCount = 0
): number | null {
  if (!activeKernel) return null;
  const existing = loadedSlots.get(tree);
  if (existing !== undefined) {
    const pos = lruOrder.findIndex((e) => e.slot === existing);
    if (pos >= 0 && pos < lruOrder.length - 1) {
      const [item] = lruOrder.splice(pos, 1);
      if (item) lruOrder.push(item);
    }
    return existing;
  }

  const incomingLarge = starCount > LARGE_PACK_STAR_THRESHOLD;
  while (
    lruOrder.length >= MAX_RESIDENT_SLOTS ||
    (incomingLarge && lruOrder.length > 0) ||
    lruOrder.some((e) => e.starCount > LARGE_PACK_STAR_THRESHOLD)
  ) {
    const oldest = lruOrder.shift();
    if (!oldest) break;
    try {
      activeKernel.unload_kd_tree(oldest.slot);
    } catch (err: unknown) {
      console.warn("[wasm-astrometry] Slot eviction failed:", err);
    }
    loadedSlots.delete(oldest.tree);
    verifierAttachedTrees.delete(oldest.tree);
  }

  const slot = nextSlotId;
  nextSlotId += 1;
  try {
    activeKernel.load_kd_tree(
      slot,
      tree.tierRoots,
      tree.splitDim,
      tree.splitVal,
      tree.left,
      tree.right,
      tree.leafQuadIds,
      quadCoords
    );
    loadedSlots.set(tree, slot);
    lruOrder.push({ tree, slot, starCount });
    lastKernelError = null;
    return slot;
  } catch (err: unknown) {
    lastKernelError = err instanceof Error ? err.message : String(err);
    console.warn("[wasm-astrometry] load_kd_tree failed, falling back to JS KD-tree:", err);
    try {
      activeKernel.unload_kd_tree(slot);
    } catch {
      // Ignore cleanup failure after OOM.
    }
    return null;
  }
}

/**
 * Ensures catalog star unit vectors and quad topology are uploaded to WASM so 4-star Horn
 * quaternion fitting and reprojection gating run natively without JS object allocation churn.
 */
export function ensureWasmVerifierLoaded(index: StarQuadIndex): number | null {
  if (!activeKernel || !index.kdTree) return null;
  const slot = ensureWasmKdTreeLoaded(index.kdTree, index.quadCoords, index.stars.length);
  if (slot === null) return null;
  if (verifierAttachedTrees.has(index.kdTree)) return slot;
  if (
    !activeKernel.attach_verifier_data ||
    !activeKernel.query_and_verify_quad_candidates_ptr
  ) {
    return null;
  }
  try {
    const xyz = getOrBuildStarsXyz(index);
    const ok = activeKernel.attach_verifier_data(
      slot,
      xyz,
      index.quadStarIds,
      index.quadDiamsRad
    );
    if (ok) {
      verifierAttachedTrees.add(index.kdTree);
      return slot;
    }
    return null;
  } catch (err: unknown) {
    lastKernelError = err instanceof Error ? err.message : String(err);
    console.warn("[wasm-astrometry] attach_verifier_data failed, using JS verifier:", err);
    return null;
  }
}

/**
 * Dispatches 4D KD-tree ball query + scale bounds + Horn 4-star quaternion fit + 4-corner
 * reprojection entirely inside WASM. Returns null when the native verifier is unavailable.
 */
export function queryAndVerifyQuadCandidatesAccelerated(
  tree: KdTree4D,
  tierIdx: number,
  q0: number,
  q1: number,
  q2: number,
  q3: number,
  radius: number,
  maxResults: number,
  imgAx: number,
  imgAy: number,
  imgBx: number,
  imgBy: number,
  imgCx: number,
  imgCy: number,
  imgDx: number,
  imgDy: number,
  width: number,
  height: number,
  parity: 1 | -1,
  projectionKind: ProjectionKind,
  passFovDeg: number | null,
  hintFovDeg: number | null | undefined,
  hintTolRatio: number | null,
  tierMinFov: number,
  tierMaxFov: number,
  qErrLimit: number,
  outIndices: Int32Array
): number | null {
  if (!activeKernel || !activeKernel.query_and_verify_quad_candidates_ptr) return null;
  if (!verifierAttachedTrees.has(tree)) return null;
  const slot = loadedSlots.get(tree);
  if (slot === undefined) return null;

  const count = activeKernel.query_and_verify_quad_candidates_ptr(
    slot,
    tierIdx,
    q0,
    q1,
    q2,
    q3,
    radius,
    Math.min(maxResults, outIndices.length),
    imgAx,
    imgAy,
    imgBx,
    imgBy,
    imgCx,
    imgCy,
    imgDx,
    imgDy,
    width,
    height,
    parity,
    projectionKindCode(projectionKind),
    passFovDeg ?? -1,
    hintFovDeg ?? -1,
    hintTolRatio ?? -1,
    tierMinFov,
    tierMaxFov,
    qErrLimit
  );
  if (count === WASM_NO_VERIFIER) {
    verifierAttachedTrees.delete(tree);
    return null;
  }
  if (count > 0) {
    const ptr = activeKernel.get_out_ptr();
    const view = new Int32Array(activeKernel.memory.buffer, ptr, count);
    outIndices.set(view, 0);
  }
  return count;
}

/**
 * Dispatches 4D KD-tree ball queries to the zero-copy WASM scratch output buffer when resident,
 * falling back seamlessly to the zero-allocation JS typed-array kernel.
 */
export function queryKdTree4DAccelerated(
  tree: KdTree4D,
  quadCoords: Float32Array,
  tierIdx: number,
  q0: number,
  q1: number,
  q2: number,
  q3: number,
  radius: number,
  outIndices: Int32Array,
  maxResults: number,
  stackScratch: Int32Array
): number {
  if (activeKernel) {
    const slot = loadedSlots.get(tree);
    if (slot !== undefined) {
      const count = activeKernel.query_loaded_kd_tree_4d_ptr(
        slot,
        tierIdx,
        q0,
        q1,
        q2,
        q3,
        radius,
        Math.min(maxResults, outIndices.length)
      );
      if (count > 0) {
        const ptr = activeKernel.get_out_ptr();
        const view = new Int32Array(activeKernel.memory.buffer, ptr, count);
        outIndices.set(view, 0);
      }
      return count;
    }
  }
  return queryKdTree4DRadius(
    tree,
    quadCoords,
    tierIdx,
    q0,
    q1,
    q2,
    q3,
    radius,
    outIndices,
    maxResults,
    stackScratch
  );
}
