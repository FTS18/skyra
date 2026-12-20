import { raDecToUnitCartesian, type CartesianVec3 } from "../catalogs/spatialGrid.ts";
import { focalPxFromFovDeg, fovDegFromFocalPx } from "./quaternionSolver.ts";
import type {
  CameraProjectionModel,
  PlateIndexKind,
  PlateSolveConfidenceTier,
  PlateSolveSolution,
  UnmatchedTransient
} from "./types.ts";

export interface PlateSummaryReconstructionInput {
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovWidthDeg: number;
  readonly fovHeightDeg: number;
  readonly rollDeg: number;
  readonly parity: 1 | -1;
  readonly width: number;
  readonly height: number;
  readonly matchedInliers: number;
  readonly logOddsScore: number;
  readonly residualRmsPx: number;
  readonly indexSource?: PlateIndexKind;
  readonly unmatchedTransients?: readonly UnmatchedTransient[];
}

export function buildTangentBasisFromRoll(
  raHours: number,
  decDeg: number,
  rollDeg: number,
  parity: 1 | -1
): {
  readonly centerEq: CartesianVec3;
  readonly rightEq: CartesianVec3;
  readonly downEq: CartesianVec3;
} {
  const c = raDecToUnitCartesian(raHours, decDeg);
  const zDot = c.y;
  const nx = -zDot * c.x;
  const ny = 1 - zDot * c.y;
  const nz = -zDot * c.z;
  const nLen = Math.hypot(nx, ny, nz);
  const north =
    nLen > 1e-4 ? { x: nx / nLen, y: ny / nLen, z: nz / nLen } : { x: 1, y: 0, z: 0 };

  const wx = c.y * north.z - c.z * north.y;
  const wy = c.z * north.x - c.x * north.z;
  const wz = c.x * north.y - c.y * north.x;
  const wLen = Math.hypot(wx, wy, wz) || 1;
  const west = { x: wx / wLen, y: wy / wLen, z: wz / wLen };

  const rad = (rollDeg * Math.PI) / 180;
  const sinR = Math.sin(rad);
  const cosR = Math.cos(rad);
  const upEq = {
    x: cosR * north.x - parity * sinR * west.x,
    y: cosR * north.y - parity * sinR * west.y,
    z: cosR * north.z - parity * sinR * west.z
  };
  const rightEq = {
    x: parity * (sinR * north.x + cosR * west.x),
    y: parity * (sinR * north.y + cosR * west.y),
    z: parity * (sinR * north.z + cosR * west.z)
  };
  return {
    centerEq: c,
    rightEq,
    downEq: { x: -upEq.x, y: -upEq.y, z: -upEq.z }
  };
}

export function reconstructCameraProjectionModel(params: {
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovHeightDeg: number;
  readonly rollDeg: number;
  readonly parity: 1 | -1;
  readonly width: number;
  readonly height: number;
}): CameraProjectionModel {
  const width = Math.max(64, Math.round(params.width));
  const height = Math.max(64, Math.round(params.height));
  const safeFovH = Math.max(0.1, Math.min(160, params.fovHeightDeg));
  const focalLengthPx = focalPxFromFovDeg(height, safeFovH, "tan-sip");
  const basis = buildTangentBasisFromRoll(
    params.centerRaHours,
    params.centerDecDeg,
    params.rollDeg,
    params.parity
  );
  return {
    width,
    height,
    focalLengthPx,
    radialK1: 0,
    parity: params.parity,
    centerEq: basis.centerEq,
    rightEq: basis.rightEq,
    downEq: basis.downEq,
    projectionKind: "tan-sip",
    crpixX: (width - 1) * 0.5,
    crpixY: (height - 1) * 0.5
  };
}

/**
 * Reconstructs a full PlateSolveSolution from persisted summary metadata
 * (used when restoring legacy local history or inspecting Cloud Gallery/Vault plates).
 */
export function reconstructPlateSolution(
  input: PlateSummaryReconstructionInput
): PlateSolveSolution {
  const projection = reconstructCameraProjectionModel(input);
  const safeFovH = Math.max(0.1, Math.min(160, input.fovHeightDeg));
  const computedFovW = fovDegFromFocalPx(projection.width, projection.focalLengthPx, "tan-sip");
  const confidenceTier: PlateSolveConfidenceTier =
    input.logOddsScore >= 60 && input.matchedInliers >= 14 && input.residualRmsPx <= 3.6
      ? "high"
      : input.matchedInliers >= 10
        ? "standard"
        : "low-star";
  return {
    centerRaHours: input.centerRaHours,
    centerDecDeg: input.centerDecDeg,
    fovHeightDeg: safeFovH,
    fovWidthDeg:
      Number.isFinite(input.fovWidthDeg) && input.fovWidthDeg > 0 ? input.fovWidthDeg : computedFovW,
    rollDeg: input.rollDeg,
    parity: input.parity,
    focalLengthPx: projection.focalLengthPx,
    radialK1: 0,
    matchedInliers: input.matchedInliers,
    checkedDetectedStars: input.matchedInliers,
    residualRmsPx: input.residualRmsPx,
    logOddsScore: input.logOddsScore,
    solveTimeMs: 0,
    confidenceTier,
    fovHintSourceUsed: "manual",
    ...(input.indexSource ? { indexSource: input.indexSource } : {}),
    projection,
    matchedPairs: [],
    visibleCatalogStars: [],
    referenceBodies: [],
    ...(input.unmatchedTransients ? { unmatchedTransients: input.unmatchedTransients } : {})
  };
}
