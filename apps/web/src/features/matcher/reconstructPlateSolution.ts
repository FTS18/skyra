import {
  focalPxFromFovDeg,
  fovDegFromFocalPx,
  raDecToUnitCartesian,
  type CameraProjectionModel,
  type PlateIndexKind,
  type PlateSolveConfidenceTier,
  type PlateSolveSolution,
  type UnmatchedTransient
} from "@skyra/astro-core";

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
  readonly centerEq: { readonly x: number; readonly y: number; readonly z: number };
  readonly rightEq: { readonly x: number; readonly y: number; readonly z: number };
  readonly downEq: { readonly x: number; readonly y: number; readonly z: number };
} {
  const c = raDecToUnitCartesian(raHours, decDeg);
  const poleX = 0;
  const poleY = 1;
  const poleZ = 0;
  const zDot = c.y;
  const nx = poleX - zDot * c.x;
  const ny = poleY - zDot * c.y;
  const nz = poleZ - zDot * c.z;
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

/**
 * Reconstructs a full PlateSolveSolution from persisted summary metadata
 * (used when restoring legacy local history or inspecting Cloud Gallery/Vault plates).
 */
export function reconstructPlateSolution(
  input: PlateSummaryReconstructionInput
): PlateSolveSolution {
  const width = Math.max(64, Math.round(input.width));
  const height = Math.max(64, Math.round(input.height));
  const safeFovH = Math.max(0.1, Math.min(160, input.fovHeightDeg));
  const focalLengthPx = focalPxFromFovDeg(height, safeFovH, "tan-sip");
  const computedFovW = fovDegFromFocalPx(width, focalLengthPx, "tan-sip");
  const basis = buildTangentBasisFromRoll(
    input.centerRaHours,
    input.centerDecDeg,
    input.rollDeg,
    input.parity
  );
  const projection: CameraProjectionModel = {
    width,
    height,
    focalLengthPx,
    radialK1: 0,
    parity: input.parity,
    centerEq: basis.centerEq,
    rightEq: basis.rightEq,
    downEq: basis.downEq,
    projectionKind: "tan-sip",
    crpixX: (width - 1) * 0.5,
    crpixY: (height - 1) * 0.5
  };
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
    fovWidthDeg: Number.isFinite(input.fovWidthDeg) && input.fovWidthDeg > 0 ? input.fovWidthDeg : computedFovW,
    rollDeg: input.rollDeg,
    parity: input.parity,
    focalLengthPx,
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

export function renderFallbackPlateCanvasUrl(width: number, height: number): string {
  const safeW = Math.max(320, Math.min(1280, Math.round(width)));
  const safeH = Math.max(240, Math.min(960, Math.round(height)));
  const canvas = document.createElement("canvas");
  canvas.width = safeW;
  canvas.height = safeH;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#060b16";
    ctx.fillRect(0, 0, safeW, safeH);
  }
  return canvas.toDataURL("image/png");
}
