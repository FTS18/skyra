export interface KdTree4D {
  readonly tierCount: number;
  readonly tierRoots: Int32Array;
  readonly nodeCount: number;
  /** Split dimension 0..3 for internal nodes, or 0xff for leaf nodes. */
  readonly splitDim: Uint8Array;
  readonly splitVal: Float32Array;
  /** Left child node index (internal) or start offset in `leafQuadIds` (leaf). */
  readonly left: Int32Array;
  /** Right child node index (internal) or item count in `leafQuadIds` (leaf). */
  readonly right: Int32Array;
  readonly leafQuadIds: Int32Array;
}

const LEAF_BUCKET_SIZE = 12;
const LEAF_MARKER = 0xff;
const MAX_STACK_DEPTH = 128;

function swapInt(arr: Int32Array, i: number, j: number): void {
  const tmp = arr[i] ?? 0;
  arr[i] = arr[j] ?? 0;
  arr[j] = tmp;
}

function quickSelectByDim(
  ids: Int32Array,
  quadCoords: Float32Array,
  lo: number,
  hi: number,
  k: number,
  dim: number
): void {
  let left = lo;
  let right = hi;
  while (left < right) {
    const mid = (left + right) >> 1;
    const pivotQuad = ids[mid] ?? 0;
    const pivotVal = quadCoords[pivotQuad * 4 + dim] ?? 0;
    swapInt(ids, mid, right);
    let store = left;
    for (let i = left; i < right; i += 1) {
      const q = ids[i] ?? 0;
      if ((quadCoords[q * 4 + dim] ?? 0) < pivotVal) {
        swapInt(ids, store, i);
        store += 1;
      }
    }
    swapInt(ids, store, right);
    if (store === k) return;
    if (store < k) left = store + 1;
    else right = store - 1;
  }
}

/**
 * Builds one balanced pointer-free 4D KD-tree per scale tier over canonical quad coordinates.
 */
export function buildKdTree4D(
  quadCoords: Float32Array,
  tierOffsets: readonly number[],
  tierCounts: readonly number[]
): KdTree4D {
  const tierCount = tierCounts.length;
  const totalQuads = tierCounts.reduce((sum, n) => sum + n, 0);

  const splitDimArr: number[] = [];
  const splitValArr: number[] = [];
  const leftArr: number[] = [];
  const rightArr: number[] = [];
  const leafQuadIds = new Int32Array(totalQuads);
  const tierRoots = new Int32Array(tierCount);
  tierRoots.fill(-1);

  let leafWrite = 0;

  const allocNode = (): number => {
    const idx = splitDimArr.length;
    splitDimArr.push(0);
    splitValArr.push(0);
    leftArr.push(-1);
    rightArr.push(-1);
    return idx;
  };

  for (let t = 0; t < tierCount; t += 1) {
    const startOff = tierOffsets[t] ?? 0;
    const count = tierCounts[t] ?? 0;
    if (count <= 0) continue;

    const workIds = new Int32Array(count);
    for (let i = 0; i < count; i += 1) {
      workIds[i] = startOff + i;
    }

    const rootIdx = allocNode();
    tierRoots[t] = rootIdx;

    // Explicit build stack avoids recursion limits on deep/skewed catalog slices.
    const stackNode = new Int32Array(Math.max(MAX_STACK_DEPTH, count));
    const stackLo = new Int32Array(stackNode.length);
    const stackHi = new Int32Array(stackNode.length);
    let sp = 0;
    stackNode[sp] = rootIdx;
    stackLo[sp] = 0;
    stackHi[sp] = count - 1;
    sp += 1;

    while (sp > 0) {
      sp -= 1;
      const nodeIdx = stackNode[sp] ?? 0;
      const lo = stackLo[sp] ?? 0;
      const hi = stackHi[sp] ?? 0;
      const span = hi - lo + 1;

      if (span <= LEAF_BUCKET_SIZE) {
        splitDimArr[nodeIdx] = LEAF_MARKER;
        splitValArr[nodeIdx] = 0;
        leftArr[nodeIdx] = leafWrite;
        rightArr[nodeIdx] = span;
        for (let i = lo; i <= hi; i += 1) {
          leafQuadIds[leafWrite] = workIds[i] ?? 0;
          leafWrite += 1;
        }
        continue;
      }

      // Split along the widest bounding dimension for tight 4D ball pruning.
      let bestDim = 0;
      let bestSpread = -1;
      for (let d = 0; d < 4; d += 1) {
        let mn = Infinity;
        let mx = -Infinity;
        const step = span > 128 ? Math.floor(span / 64) : 1;
        for (let i = lo; i <= hi; i += step) {
          const val = quadCoords[(workIds[i] ?? 0) * 4 + d] ?? 0;
          if (val < mn) mn = val;
          if (val > mx) mx = val;
        }
        const spread = mx - mn;
        if (spread > bestSpread) {
          bestSpread = spread;
          bestDim = d;
        }
      }

      const mid = (lo + hi) >> 1;
      quickSelectByDim(workIds, quadCoords, lo, hi, mid, bestDim);
      const splitQuad = workIds[mid] ?? 0;
      const splitVal = quadCoords[splitQuad * 4 + bestDim] ?? 0;

      const leftIdx = allocNode();
      const rightIdx = allocNode();
      splitDimArr[nodeIdx] = bestDim;
      splitValArr[nodeIdx] = splitVal;
      leftArr[nodeIdx] = leftIdx;
      rightArr[nodeIdx] = rightIdx;

      stackNode[sp] = rightIdx;
      stackLo[sp] = mid + 1;
      stackHi[sp] = hi;
      sp += 1;

      stackNode[sp] = leftIdx;
      stackLo[sp] = lo;
      stackHi[sp] = mid;
      sp += 1;
    }
  }

  return {
    tierCount,
    tierRoots,
    nodeCount: splitDimArr.length,
    splitDim: Uint8Array.from(splitDimArr),
    splitVal: Float32Array.from(splitValArr),
    left: Int32Array.from(leftArr),
    right: Int32Array.from(rightArr),
    leafQuadIds
  };
}

/**
 * Exact zero-allocation 4D k-nearest ball query returning up to `maxResults` closest quad
 * indices within `radius` (sorted closest-first), shrinking the search ball as tighter matches arrive.
 */
export function queryKdTree4DRadius(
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
  if (tierIdx < 0 || tierIdx >= tree.tierCount || maxResults <= 0) return 0;
  const root = tree.tierRoots[tierIdx] ?? -1;
  if (root < 0) return 0;

  const limit = Math.min(maxResults, outIndices.length);
  const bestDistSq = new Float32Array(limit);
  let rSq = radius * radius;
  let worstIdx = 0;
  let worstDistSq = -1;
  let sp = 0;
  let found = 0;
  stackScratch[sp] = root;
  sp += 1;

  const splitDim = tree.splitDim;
  const splitVal = tree.splitVal;
  const left = tree.left;
  const right = tree.right;
  const leafIds = tree.leafQuadIds;

  while (sp > 0) {
    sp -= 1;
    const node = stackScratch[sp] ?? -1;
    if (node < 0) continue;

    const dim = splitDim[node] ?? LEAF_MARKER;
    if (dim === LEAF_MARKER) {
      const start = left[node] ?? 0;
      const count = right[node] ?? 0;
      const end = start + count;
      for (let i = start; i < end; i += 1) {
        const qIdx = leafIds[i] ?? 0;
        const base = qIdx * 4;
        const d0 = q0 - (quadCoords[base] ?? 0);
        const d1 = q1 - (quadCoords[base + 1] ?? 0);
        const d2 = q2 - (quadCoords[base + 2] ?? 0);
        const d3 = q3 - (quadCoords[base + 3] ?? 0);
        const dSq = d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
        if (dSq > rSq) continue;
        if (found < limit) {
          outIndices[found] = qIdx;
          bestDistSq[found] = dSq;
          if (dSq > worstDistSq) {
            worstDistSq = dSq;
            worstIdx = found;
          }
          found += 1;
          if (found === limit) rSq = worstDistSq;
        } else if (dSq < worstDistSq) {
          outIndices[worstIdx] = qIdx;
          bestDistSq[worstIdx] = dSq;
          let nextWorst = 0;
          let nextMax = bestDistSq[0] ?? 0;
          for (let k = 1; k < limit; k += 1) {
            const dk = bestDistSq[k] ?? 0;
            if (dk > nextMax) {
              nextMax = dk;
              nextWorst = k;
            }
          }
          worstIdx = nextWorst;
          worstDistSq = nextMax;
          rSq = nextMax;
        }
      }
      continue;
    }

    const qVal = dim === 0 ? q0 : dim === 1 ? q1 : dim === 2 ? q2 : q3;
    const diff = qVal - (splitVal[node] ?? 0);
    const nearChild = diff <= 0 ? (left[node] ?? -1) : (right[node] ?? -1);
    const farChild = diff <= 0 ? (right[node] ?? -1) : (left[node] ?? -1);

    if (diff * diff <= rSq && farChild >= 0 && sp < stackScratch.length) {
      stackScratch[sp] = farChild;
      sp += 1;
    }
    if (nearChild >= 0 && sp < stackScratch.length) {
      stackScratch[sp] = nearChild;
      sp += 1;
    }
  }

  // Sort surviving k-nearest candidates closest-first (insertion sort; found <= 96).
  for (let i = 1; i < found; i += 1) {
    const keyDist = bestDistSq[i] ?? 0;
    const keyIdx = outIndices[i] ?? 0;
    let j = i - 1;
    while (j >= 0 && (bestDistSq[j] ?? 0) > keyDist) {
      bestDistSq[j + 1] = bestDistSq[j] ?? 0;
      outIndices[j + 1] = outIndices[j] ?? 0;
      j -= 1;
    }
    bestDistSq[j + 1] = keyDist;
    outIndices[j + 1] = keyIdx;
  }

  return found;
}
