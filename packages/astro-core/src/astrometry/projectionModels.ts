import type { CartesianVec3 } from "../catalogs/spatialGrid.ts";
import type { CameraProjectionModel, ProjectionKind, SipCoefficients, SipPolyTerms } from "./types.ts";

const ZERO_TERMS: SipPolyTerms = [0, 0, 0, 0, 0, 0, 0];

export function evalSipPoly(terms: SipPolyTerms, u: number, v: number, order: 2 | 3): number {
  const u2 = u * u;
  const uv = u * v;
  const v2 = v * v;
  let val = terms[0] * u2 + terms[1] * uv + terms[2] * v2;
  if (order === 3) {
    val += terms[3] * u2 * u + terms[4] * u2 * v + terms[5] * u * v2 + terms[6] * v2 * v;
  }
  return val;
}

function solveLinearSystem(matrix: Float64Array, rhs: Float64Array, n: number): number[] | null {
  const a = new Float64Array(matrix);
  const b = new Float64Array(rhs);

  for (let col = 0; col < n; col += 1) {
    let pivotRow = col;
    let pivotAbs = Math.abs(a[col * n + col] ?? 0);
    for (let row = col + 1; row < n; row += 1) {
      const cand = Math.abs(a[row * n + col] ?? 0);
      if (cand > pivotAbs) {
        pivotAbs = cand;
        pivotRow = row;
      }
    }
    if (pivotAbs < 1e-12) return null;

    if (pivotRow !== col) {
      for (let k = col; k < n; k += 1) {
        const tmp = a[col * n + k] ?? 0;
        a[col * n + k] = a[pivotRow * n + k] ?? 0;
        a[pivotRow * n + k] = tmp;
      }
      const tb = b[col] ?? 0;
      b[col] = b[pivotRow] ?? 0;
      b[pivotRow] = tb;
    }

    const diag = a[col * n + col] ?? 1;
    for (let row = col + 1; row < n; row += 1) {
      const factor = (a[row * n + col] ?? 0) / diag;
      a[row * n + col] = 0;
      for (let k = col + 1; k < n; k += 1) {
        a[row * n + k] = (a[row * n + k] ?? 0) - factor * (a[col * n + k] ?? 0);
      }
      b[row] = (b[row] ?? 0) - factor * (b[col] ?? 0);
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    let sum = b[row] ?? 0;
    for (let k = row + 1; k < n; k += 1) {
      sum -= (a[row * n + k] ?? 0) * (x[k] ?? 0);
    }
    x[row] = sum / (a[row * n + row] ?? 1);
    if (!Number.isFinite(x[row])) return null;
  }
  return x;
}

function fitPolyTerms(
  xs: readonly number[],
  ys: readonly number[],
  targets: readonly number[],
  weights: readonly number[],
  order: 2 | 3,
  ridgeLambda: number
): SipPolyTerms | null {
  const n = order === 3 ? 7 : 3;
  const ata = new Float64Array(n * n);
  const atb = new Float64Array(n);
  const phi = new Float64Array(n);

  for (let i = 0; i < xs.length; i += 1) {
    const u = xs[i] ?? 0;
    const v = ys[i] ?? 0;
    const w = weights[i] ?? 1;
    const y = targets[i] ?? 0;
    const u2 = u * u;
    const v2 = v * v;
    phi[0] = u2;
    phi[1] = u * v;
    phi[2] = v2;
    if (order === 3) {
      phi[3] = u2 * u;
      phi[4] = u2 * v;
      phi[5] = u * v2;
      phi[6] = v2 * v;
    }

    for (let r = 0; r < n; r += 1) {
      const pr = w * (phi[r] ?? 0);
      atb[r] = (atb[r] ?? 0) + pr * y;
      for (let c = r; c < n; c += 1) {
        ata[r * n + c] = (ata[r * n + c] ?? 0) + pr * (phi[c] ?? 0);
      }
    }
  }

  for (let r = 0; r < n; r += 1) {
    ata[r * n + r] = (ata[r * n + r] ?? 0) + ridgeLambda;
    for (let c = 0; c < r; c += 1) {
      ata[r * n + c] = ata[c * n + r] ?? 0;
    }
  }

  const solved = solveLinearSystem(ata, atb, n);
  if (!solved) return null;
  if (order === 2) {
    return [solved[0] ?? 0, solved[1] ?? 0, solved[2] ?? 0, 0, 0, 0, 0];
  }
  return [
    solved[0] ?? 0,
    solved[1] ?? 0,
    solved[2] ?? 0,
    solved[3] ?? 0,
    solved[4] ?? 0,
    solved[5] ?? 0,
    solved[6] ?? 0
  ];
}

export function applyFisheyeForward(
  kind: ProjectionKind,
  cosTheta: number,
  uPlane: number,
  vPlane: number
): readonly [number, number] | null {
  if (kind === "tan-sip") return [uPlane, vPlane];
  const rTan = Math.hypot(uPlane, vPlane);
  const clamped = Math.max(-1, Math.min(1, cosTheta));
  const theta = Math.acos(clamped);
  if (theta > (kind === "equidistant" ? 2.15 : 2.35)) return null;
  if (rTan < 1e-7) return [0, 0];

  const rProj =
    kind === "equidistant"
      ? theta
      : kind === "equisolid"
        ? 2 * Math.sin(theta * 0.5)
        : 2 * Math.tan(theta * 0.5);
  const scale = rProj / rTan;
  return [uPlane * scale, vPlane * scale];
}

export function invertFisheyeRay(
  kind: ProjectionKind,
  uObs: number,
  vObs: number
): CartesianVec3 {
  const r = Math.hypot(uObs, vObs);
  if (r < 1e-7) return { x: 0, y: 0, z: 1 };

  let theta = r;
  if (kind === "equisolid") {
    theta = 2 * Math.asin(Math.min(1, r * 0.5));
  } else if (kind === "stereographic") {
    theta = 2 * Math.atan(r * 0.5);
  }
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  return {
    x: (uObs / r) * sinT,
    y: (vObs / r) * sinT,
    z: cosT
  };
}

/**
 * Fits ridge-regularized TAN-SIP order-2 or order-3 polynomials (forward A/B and inverse AP/BP)
 * in tangent-plane coordinates around CRPIX, rejecting unstable corner divergence.
 */
export function fitSipDistortion(
  uIdeal: readonly number[],
  vIdeal: readonly number[],
  uObs: readonly number[],
  vObs: readonly number[],
  weights: readonly number[],
  order: 2 | 3
): SipCoefficients | null {
  const minMatches = order === 3 ? 28 : 16;
  if (uIdeal.length < minMatches) return null;

  const duFwd = uIdeal.map((u, i) => (uObs[i] ?? 0) - u);
  const dvFwd = vIdeal.map((v, i) => (vObs[i] ?? 0) - v);
  const duInv = uIdeal.map((u, i) => u - (uObs[i] ?? 0));
  const dvInv = vIdeal.map((v, i) => v - (vObs[i] ?? 0));

  const ridge = order === 3 ? 8e-4 : 2e-4;
  const a = fitPolyTerms(uIdeal, vIdeal, duFwd, weights, order, ridge);
  const b = fitPolyTerms(uIdeal, vIdeal, dvFwd, weights, order, ridge);
  const ap = fitPolyTerms(uObs, vObs, duInv, weights, order, ridge);
  const bp = fitPolyTerms(uObs, vObs, dvInv, weights, order, ridge);
  if (!a || !b || !ap || !bp) return null;

  // Reject wild cubic/quadratic overshoot that would fold corners or explode outside the matched field.
  for (let i = 0; i < 7; i += 1) {
    if (
      Math.abs(a[i] ?? 0) > 1.2 ||
      Math.abs(b[i] ?? 0) > 1.2 ||
      Math.abs(ap[i] ?? 0) > 1.2 ||
      Math.abs(bp[i] ?? 0) > 1.2
    ) {
      return null;
    }
  }

  return { order, a, b, ap, bp };
}

/**
 * Estimates standard FITS TAN-SIP pixel-offset polynomials (relative to CRPIX) from Skyra's
 * dimensionless tangent-plane SIP coefficients.
 */
export function convertTangentSipToPixelSip(
  model: CameraProjectionModel
): SipCoefficients | null {
  const sip = model.sip;
  if (!sip) return null;
  const f = Math.max(10, model.focalLengthPx);
  const scaleTerms = (terms: SipPolyTerms, inv: boolean): SipPolyTerms => {
    const s2 = inv ? 1 / (f * f) : f * f;
    const s3 = inv ? 1 / (f * f * f) : f * f * f;
    // Forward tangent (u, v) -> pixel delta (px): coeff scales by 1/f^(p+q-1).
    const factor2 = inv ? s2 * f : 1 / f;
    const factor3 = inv ? s3 * f : 1 / (f * f);
    return [
      terms[0] * factor2,
      terms[1] * factor2,
      terms[2] * factor2,
      terms[3] * factor3,
      terms[4] * factor3,
      terms[5] * factor3,
      terms[6] * factor3
    ];
  };
  return {
    order: sip.order,
    a: scaleTerms(sip.a, false),
    b: scaleTerms(sip.b, false),
    ap: scaleTerms(sip.ap, true),
    bp: scaleTerms(sip.bp, true)
  };
}

export { ZERO_TERMS };
