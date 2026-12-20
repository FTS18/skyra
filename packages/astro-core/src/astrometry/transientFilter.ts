import { queryVisibleBucketKeys, raDecToUnitCartesian } from "../catalogs/spatialGrid.ts";
import type { OverlayDsoInput } from "./overlayProjector.ts";
import { projectEqToImagePixel } from "./quaternionSolver.ts";
import type { StarQuadIndex } from "./starQuadIndex.ts";
import type { PlateSolveSolution, UnmatchedTransient } from "./types.ts";

const DEG_TO_RAD = Math.PI / 180;

export interface TransientCrossCheckResult {
  readonly kept: UnmatchedTransient[];
  readonly suppressedByCatalog: number;
  readonly suppressedByDso: number;
}

/**
 * Cross-checks candidate unmatched detections against deeper star indices (via spatial buckets)
 * and known DSOs so faint unindexed catalog stars and galaxy/nebula cores are not flagged as transients.
 */
export function filterTransientsAgainstCatalogs(
  solution: PlateSolveSolution,
  extraIndices: readonly StarQuadIndex[],
  dsos: readonly OverlayDsoInput[] = [],
  matchTolPx?: number
): TransientCrossCheckResult {
  const candidates = solution.unmatchedTransients ?? [];
  if (candidates.length === 0) {
    return { kept: [], suppressedByCatalog: 0, suppressedByDso: 0 };
  }

  const model = solution.projection;
  const minDim = Math.min(model.width, model.height);
  const baseTol = matchTolPx ?? Math.max(10, Math.min(18, minDim * 0.014));
  const starTolSq = baseTol * baseTol;
  const dsoTolBase = Math.max(14, baseTol * 1.4);
  const fovMaxDeg = Math.max(solution.fovWidthDeg, solution.fovHeightDeg);
  const searchRadiusDeg = Math.max(0.18, Math.min(2.2, (baseTol / Math.max(40, model.focalLengthPx)) * (180 / Math.PI) * 2.2));
  const pxPerDeg = model.height / Math.max(0.05, solution.fovHeightDeg);

  // Project known DSOs inside the solved frame once using true equatorial RA/Dec.
  const projectedDsos: { readonly x: number; readonly y: number; readonly rPx: number }[] = [];
  if (dsos.length > 0) {
    const halfDiagCos = Math.cos(Math.min(88, fovMaxDeg * 0.72) * DEG_TO_RAD);
    for (const dso of dsos) {
      const unitEq = raDecToUnitCartesian(dso.raHours, dso.decDeg);
      if (
        unitEq.x * model.centerEq.x +
          unitEq.y * model.centerEq.y +
          unitEq.z * model.centerEq.z <
        halfDiagCos
      ) {
        continue;
      }
      const p = projectEqToImagePixel(unitEq, model);
      if (!p.inFront) continue;
      if (p.x < -40 || p.x > model.width + 40 || p.y < -40 || p.y > model.height + 40) continue;
      // Parse angular extent (arcmin) when available so galaxy/nebula knots inside the core suppress cleanly.
      const majArcmin = dso.dim ? Number.parseFloat(dso.dim) : NaN;
      const extentPx = Number.isFinite(majArcmin) ? Math.min(80, (majArcmin / 60) * pxPerDeg * 0.4) : 0;
      projectedDsos.push({ x: p.x, y: p.y, rPx: Math.max(dsoTolBase, extentPx) });
    }
  }

  const kept: UnmatchedTransient[] = [];
  let suppressedByCatalog = 0;
  let suppressedByDso = 0;

  for (const tr of candidates) {
    let isDso = false;
    for (const d of projectedDsos) {
      const dx = tr.x - d.x;
      const dy = tr.y - d.y;
      if (dx * dx + dy * dy <= d.rPx * d.rPx) {
        isDso = true;
        break;
      }
    }
    if (isDso) {
      suppressedByDso += 1;
      continue;
    }

    const trUnit = raDecToUnitCartesian(tr.raHours, tr.decDeg);
    let matchedStar = false;
    for (const idx of extraIndices) {
      const raBuckets = idx.spatialGridDims?.raBuckets ?? 36;
      const decBuckets = idx.spatialGridDims?.decBuckets ?? 18;
      const keys = queryVisibleBucketKeys(trUnit, searchRadiusDeg, raBuckets, decBuckets);
      for (const key of keys) {
        const bucket = idx.spatialBuckets.get(key);
        if (!bucket) continue;
        for (const sIdx of bucket) {
          const star = idx.stars[sIdx];
          if (!star) continue;
          const p = projectEqToImagePixel(star.unitEq, model);
          if (!p.inFront) continue;
          const dx = tr.x - p.x;
          const dy = tr.y - p.y;
          if (dx * dx + dy * dy <= starTolSq) {
            matchedStar = true;
            break;
          }
        }
        if (matchedStar) break;
      }
      if (matchedStar) break;
    }
    if (matchedStar) {
      suppressedByCatalog += 1;
      continue;
    }
    kept.push(tr);
  }

  return { kept, suppressedByCatalog, suppressedByDso };
}
