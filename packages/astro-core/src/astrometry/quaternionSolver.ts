import type { CartesianVec3 } from "../catalogs/spatialGrid.ts";
import type { QuaternionTuple } from "../coords/skyTransforms.ts";
import {
  applyFisheyeForward,
  evalSipPoly,
  fitSipDistortion,
  invertFisheyeRay
} from "./projectionModels.ts";
import type { CameraProjectionModel, ProjectionKind, SipCoefficients } from "./types.ts";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const JACOBI_SWEEPS = 28;
const MIN_FORWARD_Z = 0.18;
const MAX_TANGENT_R2 = 6.0;
const MIN_RADIAL_SCALE = 0.45;
const MIN_RADIAL_DERIV = 0.15;

export interface VectorPair {
  readonly cam: CartesianVec3;
  readonly sky: CartesianVec3;
  readonly weight?: number;
}

function dotVec3(a: CartesianVec3, b: CartesianVec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function crossVec3(a: CartesianVec3, b: CartesianVec3): CartesianVec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x
  };
}

function normalizeVec3(v: CartesianVec3): CartesianVec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

/**
 * Converts a 2D image pixel to a 3D unit vector in camera coordinates (+X right, +Y down, +Z optical axis).
 */
export function imagePixelToCameraUnitRay(
  x: number,
  y: number,
  cx: number,
  cy: number,
  focalLengthPx: number,
  radialK1 = 0,
  parity: 1 | -1 = 1,
  projectionKind: ProjectionKind = "tan-sip",
  sip?: SipCoefficients
): CartesianVec3 {
  const f = Math.max(10, focalLengthPx);
  const uObs = ((x - cx) * parity) / f;
  const vObs = (y - cy) / f;

  if (projectionKind !== "tan-sip") {
    return normalizeVec3(invertFisheyeRay(projectionKind, uObs, vObs));
  }

  if (sip) {
    let u = uObs - evalSipPoly(sip.ap, uObs, vObs, sip.order);
    let v = vObs - evalSipPoly(sip.bp, uObs, vObs, sip.order);
    // Two fixed-point Newton refinements invert forward SIP A/B to sub-millipixel consistency.
    for (let iter = 0; iter < 3; iter += 1) {
      const du = u + evalSipPoly(sip.a, u, v, sip.order) - uObs;
      const dv = v + evalSipPoly(sip.b, u, v, sip.order) - vObs;
      u -= du;
      v -= dv;
    }
    return normalizeVec3({ x: u, y: v, z: 1 });
  }

  let scale = 1;
  if (Math.abs(radialK1) > 1e-6) {
    for (let iter = 0; iter < 4; iter += 1) {
      const r2 = (uObs * scale) * (uObs * scale) + (vObs * scale) * (vObs * scale);
      const denom = 1 + radialK1 * r2;
      if (denom > MIN_RADIAL_SCALE) {
        scale = 1 / denom;
      }
    }
  }

  return normalizeVec3({ x: uObs * scale, y: vObs * scale, z: 1 });
}

/**
 * Projects a celestial equatorial unit vector onto 2D image pixel coordinates using the fitted camera model.
 * Supports TAN-SIP (order 2/3), free CRPIX, Brown-Conrady k1, and widefield fisheye projections.
 */
export function projectEqToImagePixel(
  eqVec: CartesianVec3,
  model: CameraProjectionModel
): { readonly x: number; readonly y: number; readonly inFront: boolean } {
  const z = dotVec3(eqVec, model.centerEq);
  const kind = model.projectionKind ?? "tan-sip";
  const cx = model.crpixX ?? model.width * 0.5;
  const cy = model.crpixY ?? model.height * 0.5;

  if (kind !== "tan-sip") {
    if (z <= -0.35) return { x: -1, y: -1, inFront: false };
    const uRaw = dotVec3(eqVec, model.rightEq);
    const vRaw = dotVec3(eqVec, model.downEq);
    const proj = applyFisheyeForward(kind, z, uRaw, vRaw);
    if (!proj) return { x: -1, y: -1, inFront: false };
    return {
      x: cx + proj[0] * model.focalLengthPx * model.parity,
      y: cy + proj[1] * model.focalLengthPx,
      inFront: true
    };
  }

  if (z <= MIN_FORWARD_Z) {
    return { x: -1, y: -1, inFront: false };
  }
  const uIdeal = dotVec3(eqVec, model.rightEq) / z;
  const vIdeal = dotVec3(eqVec, model.downEq) / z;
  const r2 = uIdeal * uIdeal + vIdeal * vIdeal;
  if (r2 > MAX_TANGENT_R2) {
    return { x: -1, y: -1, inFront: false };
  }

  if (model.sip) {
    const uDist = uIdeal + evalSipPoly(model.sip.a, uIdeal, vIdeal, model.sip.order);
    const vDist = vIdeal + evalSipPoly(model.sip.b, uIdeal, vIdeal, model.sip.order);
    if (!Number.isFinite(uDist) || !Number.isFinite(vDist)) {
      return { x: -1, y: -1, inFront: false };
    }
    return {
      x: cx + uDist * model.focalLengthPx * model.parity,
      y: cy + vDist * model.focalLengthPx,
      inFront: true
    };
  }

  const radialScale = 1 + model.radialK1 * r2;
  const radialDeriv = 1 + 3 * model.radialK1 * r2;
  if (radialScale <= MIN_RADIAL_SCALE || radialDeriv <= MIN_RADIAL_DERIV) {
    return { x: -1, y: -1, inFront: false };
  }

  return {
    x: cx + uIdeal * radialScale * model.focalLengthPx * model.parity,
    y: cy + vIdeal * radialScale * model.focalLengthPx,
    inFront: true
  };
}

function jacobiLargestEigenvector4(matrix: Float64Array): QuaternionTuple {
  const a = new Float64Array(matrix);
  const v = new Float64Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  ]);

  for (let sweep = 0; sweep < JACOBI_SWEEPS; sweep += 1) {
    let maxVal = 0;
    let p = 0;
    let q = 1;
    for (let r = 0; r < 4; r += 1) {
      for (let c = r + 1; c < 4; c += 1) {
        const val = Math.abs(a[r * 4 + c] ?? 0);
        if (val > maxVal) {
          maxVal = val;
          p = r;
          q = c;
        }
      }
    }
    if (maxVal < 1e-13) break;

    const app = a[p * 4 + p] ?? 0;
    const aqq = a[q * 4 + q] ?? 0;
    const apq = a[p * 4 + q] ?? 0;
    const tau = (aqq - app) / (2 * apq);
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau));
    const c = 1 / Math.sqrt(1 + t * t);
    const s = t * c;

    a[p * 4 + p] = app - t * apq;
    a[q * 4 + q] = aqq + t * apq;
    a[p * 4 + q] = 0;
    a[q * 4 + p] = 0;

    for (let k = 0; k < 4; k += 1) {
      if (k === p || k === q) continue;
      const akp = a[k * 4 + p] ?? 0;
      const akq = a[k * 4 + q] ?? 0;
      const nkp = c * akp - s * akq;
      const nkq = s * akp + c * akq;
      a[k * 4 + p] = nkp;
      a[p * 4 + k] = nkp;
      a[k * 4 + q] = nkq;
      a[q * 4 + k] = nkq;
    }

    for (let k = 0; k < 4; k += 1) {
      const vkp = v[k * 4 + p] ?? 0;
      const vkq = v[k * 4 + q] ?? 0;
      v[k * 4 + p] = c * vkp - s * vkq;
      v[k * 4 + q] = s * vkp + c * vkq;
    }
  }

  let bestCol = 0;
  let bestEig = a[0] ?? -Infinity;
  for (let col = 1; col < 4; col += 1) {
    const eig = a[col * 4 + col] ?? -Infinity;
    if (eig > bestEig) {
      bestEig = eig;
      bestCol = col;
    }
  }

  const w = v[bestCol] ?? 1;
  const x = v[4 + bestCol] ?? 0;
  const y = v[8 + bestCol] ?? 0;
  const z = v[12 + bestCol] ?? 0;
  const norm = Math.hypot(x, y, z, w) || 1;
  return { x: x / norm, y: y / norm, z: z / norm, w: w / norm };
}

function rotateUnitByQuaternion(q: QuaternionTuple, v: CartesianVec3): CartesianVec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
  };
}

/**
 * Solves Wahba's 3D rotation problem via Horn's quaternion eigenvector method.
 */
export function solveWahbaRotationBasis(pairs: readonly VectorPair[]): {
  readonly rightEq: CartesianVec3;
  readonly downEq: CartesianVec3;
  readonly centerEq: CartesianVec3;
} {
  let sxx = 0;
  let sxy = 0;
  let sxz = 0;
  let syx = 0;
  let syy = 0;
  let syz = 0;
  let szx = 0;
  let szy = 0;
  let szz = 0;

  for (const pair of pairs) {
    const w = pair.weight ?? 1;
    const u = pair.sky;
    const v = pair.cam;
    sxx += w * u.x * v.x;
    sxy += w * u.x * v.y;
    sxz += w * u.x * v.z;
    syx += w * u.y * v.x;
    syy += w * u.y * v.y;
    syz += w * u.y * v.z;
    szx += w * u.z * v.x;
    szy += w * u.z * v.y;
    szz += w * u.z * v.z;
  }

  const kMat = new Float64Array([
    sxx + syy + szz, szy - syz, sxz - szx, syx - sxy,
    szy - syz, sxx - syy - szz, sxy + syx, szx + sxz,
    sxz - szx, sxy + syx, -sxx + syy - szz, syz + szy,
    syx - sxy, szx + sxz, syz + szy, -sxx - syy + szz
  ]);

  const q = jacobiLargestEigenvector4(kMat);
  const rightEq = normalizeVec3(rotateUnitByQuaternion(q, { x: 1, y: 0, z: 0 }));
  const centerEq = normalizeVec3(rotateUnitByQuaternion(q, { x: 0, y: 0, z: 1 }));
  const orthRight = normalizeVec3({
    x: rightEq.x - dotVec3(rightEq, centerEq) * centerEq.x,
    y: rightEq.y - dotVec3(rightEq, centerEq) * centerEq.y,
    z: rightEq.z - dotVec3(rightEq, centerEq) * centerEq.z
  });
  const downEq = normalizeVec3(crossVec3(centerEq, orthRight));
  return { rightEq: orthRight, downEq, centerEq };
}

export interface PixelSkyMatch {
  readonly px: number;
  readonly py: number;
  readonly sky: CartesianVec3;
  readonly weight?: number;
}

function computeRobustCrpixRms(
  matches: readonly PixelSkyMatch[],
  model: CameraProjectionModel,
  weights: readonly number[],
  capPx = 18
): number {
  const capSq = capPx * capPx;
  let sumW = 0;
  let sumWErr2 = 0;
  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    if (!m) continue;
    const p = projectEqToImagePixel(m.sky, model);
    if (!p.inFront) return 999;
    const w = weights[i] ?? 1;
    const dx = m.px - p.x;
    const dy = m.py - p.y;
    sumW += w;
    sumWErr2 += w * Math.min(capSq, dx * dx + dy * dy);
  }
  return sumW > 0 ? Math.sqrt(sumWErr2 / sumW) : 999;
}

function computeWeightedRms(
  matches: readonly PixelSkyMatch[],
  model: CameraProjectionModel,
  weights: readonly number[]
): number {
  let sumW = 0;
  let sumWErr2 = 0;
  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    if (!m) continue;
    const p = projectEqToImagePixel(m.sky, model);
    if (!p.inFront) return 999;
    const w = weights[i] ?? 1;
    const dx = m.px - p.x;
    const dy = m.py - p.y;
    sumW += w;
    sumWErr2 += w * (dx * dx + dy * dy);
  }
  return sumW > 0 ? Math.sqrt(sumWErr2 / sumW) : 999;
}

/**
 * Estimates focal length in pixels from matched pairs and iteratively refines 3D orientation,
 * focal length, damped radial distortion k1, optional CRPIX optical center, and TAN-SIP order 2/3.
 */
export function fitCameraModelFromMatches(
  matches: readonly PixelSkyMatch[],
  width: number,
  height: number,
  parity: 1 | -1,
  initialFocalPx?: number,
  fitRadialDistortion = true,
  projectionKind: ProjectionKind = "tan-sip",
  fitSipAndCrpix = false
): CameraProjectionModel {
  let cx = width * 0.5;
  let cy = height * 0.5;

  let focal = initialFocalPx ?? 0;
  if (!focal || !Number.isFinite(focal)) {
    const estimates: number[] = [];
    for (let i = 0; i < matches.length; i += 1) {
      const a = matches[i];
      if (!a) continue;
      for (let j = i + 1; j < matches.length; j += 1) {
        const b = matches[j];
        if (!b) continue;
        const pixDist = Math.hypot(a.px - b.px, a.py - b.py);
        const dot = Math.max(-1, Math.min(1, dotVec3(a.sky, b.sky)));
        const angle = Math.acos(dot);
        if (pixDist > 8 && angle > 0.004 && angle < 2.2) {
          estimates.push(
            projectionKind === "equidistant"
              ? pixDist / angle
              : projectionKind === "equisolid"
                ? pixDist / (2 * Math.sin(angle * 0.5))
                : pixDist / (2 * Math.tan(angle * 0.5))
          );
        }
      }
    }
    estimates.sort((lhs, rhs) => lhs - rhs);
    focal = estimates.length > 0 ? (estimates[estimates.length >> 1] ?? height) : height * 0.8;
  }

  let k1 = 0;
  const minF = Math.max(height * 0.15, focal * 0.45);
  const maxF = Math.min(height * 45, focal * 2.2);

  const weights = matches.map((m) => m.weight ?? 1);
  let basis = solveWahbaRotationBasis(
    matches.map((m, idx) => ({
      cam: imagePixelToCameraUnitRay(m.px, m.py, cx, cy, focal, 0, parity, projectionKind),
      sky: m.sky,
      weight: weights[idx] ?? 1
    }))
  );

  const iterations = fitRadialDistortion && matches.length >= 10 ? 7 : 4;
  for (let iter = 0; iter < iterations; iter += 1) {
    let sumR2 = 0;
    let sumRObs = 0;
    let sumR4 = 0;
    let sumR6 = 0;
    let sumRObsR2 = 0;
    let maxRIdeal = 0;

    for (let idx = 0; idx < matches.length; idx += 1) {
      const m = matches[idx];
      if (!m) continue;
      const z = dotVec3(m.sky, basis.centerEq);
      if (projectionKind !== "tan-sip") {
        if (z <= -0.35) continue;
        const uRaw = dotVec3(m.sky, basis.rightEq);
        const vRaw = dotVec3(m.sky, basis.downEq);
        const fp = applyFisheyeForward(projectionKind, z, uRaw, vRaw);
        if (!fp) continue;
        const rIdeal = Math.hypot(fp[0], fp[1]);
        if (rIdeal < 1e-4) continue;
        const uObs = (m.px - cx) * parity;
        const vObs = m.py - cy;
        const rObsAlong = (uObs * fp[0] + vObs * fp[1]) / rIdeal;
        const w = weights[idx] ?? 1;
        sumR2 += w * rIdeal * rIdeal;
        sumRObs += w * rIdeal * rObsAlong;
        continue;
      }

      if (z <= MIN_FORWARD_Z) continue;
      const u = dotVec3(m.sky, basis.rightEq) / z;
      const v = dotVec3(m.sky, basis.downEq) / z;
      const rIdeal = Math.hypot(u, v);
      if (rIdeal < 1e-4 || rIdeal > 2.2) continue;
      if (rIdeal > maxRIdeal) maxRIdeal = rIdeal;

      const uObs = (m.px - cx) * parity;
      const vObs = m.py - cy;
      const rObsAlong = (uObs * u + vObs * v) / rIdeal;
      const rIdeal2 = rIdeal * rIdeal;
      const w = weights[idx] ?? 1;

      sumR2 += w * rIdeal2;
      sumRObs += w * rIdeal * rObsAlong;
      sumR4 += w * rIdeal2 * rIdeal2;
      sumR6 += w * rIdeal2 * rIdeal2 * rIdeal2;
      sumRObsR2 += w * rIdeal * rIdeal2 * rObsAlong;
    }

    if (sumR2 > 1e-7) {
      if (
        projectionKind === "tan-sip" &&
        fitRadialDistortion &&
        matches.length >= 10 &&
        maxRIdeal >= 0.34 &&
        iter >= 2
      ) {
        const regR6 = sumR6 + 1e-4 * sumR2;
        const det = sumR2 * regR6 - sumR4 * sumR4;
        if (Math.abs(det) > 1e-10) {
          const nextF = (sumRObs * regR6 - sumRObsR2 * sumR4) / det;
          const beta = (sumR2 * sumRObsR2 - sumR4 * sumRObs) / det;
          if (Number.isFinite(nextF) && nextF >= minF && nextF <= maxF) {
            focal = nextF;
            const rawK1 = beta / focal;
            k1 = Math.max(-0.34, Math.min(0.34, rawK1));
          }
        }
      } else {
        const nextF = sumRObs / sumR2;
        if (Number.isFinite(nextF) && nextF >= minF && nextF <= maxF) {
          focal = nextF;
        }
      }
    }

    basis = solveWahbaRotationBasis(
      matches.map((m, idx) => ({
        cam: imagePixelToCameraUnitRay(m.px, m.py, cx, cy, focal, k1, parity, projectionKind),
        sky: m.sky,
        weight: weights[idx] ?? 1
      }))
    );

    if (matches.length >= 8 && iter >= 3) {
      const currentModel: CameraProjectionModel = {
        width,
        height,
        focalLengthPx: focal,
        radialK1: k1,
        parity,
        projectionKind,
        crpixX: cx,
        crpixY: cy,
        centerEq: basis.centerEq,
        rightEq: basis.rightEq,
        downEq: basis.downEq
      };
      const errs = matches.map((m) => {
        const p = projectEqToImagePixel(m.sky, currentModel);
        return p.inFront ? Math.hypot(m.px - p.x, m.py - p.y) : 999;
      });
      const sortedErrs = [...errs].sort((a, b) => a - b);
      const medErr = Math.max(1.5, sortedErrs[sortedErrs.length >> 1] ?? 2);
      for (let idx = 0; idx < matches.length; idx += 1) {
        const baseW = matches[idx]?.weight ?? 1;
        const e = errs[idx] ?? 999;
        // IRLS Tukey-style downweighting keeps outlier detections from skewing distortion fit.
        weights[idx] = e <= medErr * 2.8 ? baseW : baseW * 0.05;
      }
    }
  }

  let finalModel: CameraProjectionModel = {
    width,
    height,
    focalLengthPx: focal,
    radialK1: k1,
    parity,
    projectionKind,
    crpixX: cx,
    crpixY: cy,
    centerEq: basis.centerEq,
    rightEq: basis.rightEq,
    downEq: basis.downEq
  };

  // Optional free CRPIX + TAN-SIP order 2/3 tweak2 pass (kept strictly when it improves weighted RMS).
  if (projectionKind === "tan-sip" && fitSipAndCrpix && matches.length >= 16) {
    const baseRms = computeWeightedRms(matches, finalModel, weights);
    const maxShiftX = width * 0.25;
    const maxShiftY = height * 0.25;
    if (matches.length >= 16 && baseRms > 0.35) {
      // Use uniform weights + capped squared error so corner matches pull CRPIX without outlier blowup.
      const crpixWeights = matches.map(() => 1);
      const baseCrpixRms = computeRobustCrpixRms(matches, finalModel, crpixWeights);
      // Wahba rotation absorbs mean shift and k1 masks asymmetric crops, so jointly solve (CRPIX, focal) with k1 = 0.
      const evalCrpix = (tcx: number, tcy: number): { readonly model: CameraProjectionModel; readonly rms: number } => {
        let trialFocal = focal;
        let trialBasis = solveWahbaRotationBasis(
          matches.map((m, idx) => ({
            cam: imagePixelToCameraUnitRay(m.px, m.py, tcx, tcy, trialFocal, 0, parity, "tan-sip"),
            sky: m.sky,
            weight: crpixWeights[idx] ?? 1
          }))
        );
        for (let fIter = 0; fIter < 2; fIter += 1) {
          let sR2 = 0;
          let sRObs = 0;
          for (let idx = 0; idx < matches.length; idx += 1) {
            const m = matches[idx];
            if (!m) continue;
            const z = dotVec3(m.sky, trialBasis.centerEq);
            if (z <= MIN_FORWARD_Z) continue;
            const u = dotVec3(m.sky, trialBasis.rightEq) / z;
            const v = dotVec3(m.sky, trialBasis.downEq) / z;
            const rIdeal = Math.hypot(u, v);
            if (rIdeal < 1e-4 || rIdeal > 2.2) continue;
            const uObs = (m.px - tcx) * parity;
            const vObs = m.py - tcy;
            const rObsAlong = (uObs * u + vObs * v) / rIdeal;
            const w = crpixWeights[idx] ?? 1;
            sR2 += w * rIdeal * rIdeal;
            sRObs += w * rIdeal * rObsAlong;
          }
          if (sR2 > 1e-7) {
            const nextF = sRObs / sR2;
            if (Number.isFinite(nextF) && nextF >= minF && nextF <= maxF) {
              trialFocal = nextF;
            }
          }
          trialBasis = solveWahbaRotationBasis(
            matches.map((m, idx) => ({
              cam: imagePixelToCameraUnitRay(m.px, m.py, tcx, tcy, trialFocal, 0, parity, "tan-sip"),
              sky: m.sky,
              weight: crpixWeights[idx] ?? 1
            }))
          );
        }
        const trialModel: CameraProjectionModel = {
          ...finalModel,
          focalLengthPx: trialFocal,
          radialK1: 0,
          crpixX: tcx,
          crpixY: tcy,
          centerEq: trialBasis.centerEq,
          rightEq: trialBasis.rightEq,
          downEq: trialBasis.downEq
        };
        return { model: trialModel, rms: computeRobustCrpixRms(matches, trialModel, crpixWeights) };
      };

      const zeroK1Base = evalCrpix(cx, cy);
      // Compare coordinate-descent steps against zero-k1 baseline so locked-center k1 cannot block the first step.
      let bestCx = cx;
      let bestCy = cy;
      let bestRms = zeroK1Base.rms;
      let bestModel = zeroK1Base.model;
      const minCx = width * 0.5 - maxShiftX;
      const maxCx = width * 0.5 + maxShiftX;
      const minCy = height * 0.5 - maxShiftY;
      const maxCy = height * 0.5 + maxShiftY;

      for (const stepFrac of [0.12, 0.06, 0.03, 0.015]) {
        const stepX = width * stepFrac;
        const stepY = height * stepFrac;
        let improved = true;
        for (let iter = 0; iter < 3 && improved; iter += 1) {
          improved = false;
          for (const [dx, dy] of [
            [stepX, 0],
            [-stepX, 0],
            [0, stepY],
            [0, -stepY]
          ] as const) {
            const tx = Math.max(minCx, Math.min(maxCx, bestCx + dx));
            const ty = Math.max(minCy, Math.min(maxCy, bestCy + dy));
            if (Math.abs(tx - bestCx) < 0.5 && Math.abs(ty - bestCy) < 0.5) continue;
            const res = evalCrpix(tx, ty);
            if (res.rms < bestRms * 0.99) {
              bestCx = tx;
              bestCy = ty;
              bestRms = res.rms;
              bestModel = res.model;
              improved = true;
            }
          }
        }
      }

      if (bestRms < zeroK1Base.rms * 0.96 && bestRms < baseCrpixRms * 0.985) {
        cx = bestCx;
        cy = bestCy;
        focal = bestModel.focalLengthPx;
        k1 = bestModel.radialK1;
        basis = {
          centerEq: bestModel.centerEq,
          rightEq: bestModel.rightEq,
          downEq: bestModel.downEq
        };
        finalModel = bestModel;
      }
    }

    const uIdeal: number[] = [];
    const vIdeal: number[] = [];
    const uObs: number[] = [];
    const vObs: number[] = [];
    const sipW: number[] = [];
    for (let i = 0; i < matches.length; i += 1) {
      const m = matches[i];
      if (!m) continue;
      const z = dotVec3(m.sky, basis.centerEq);
      if (z <= MIN_FORWARD_Z) continue;
      uIdeal.push(dotVec3(m.sky, basis.rightEq) / z);
      vIdeal.push(dotVec3(m.sky, basis.downEq) / z);
      uObs.push(((m.px - cx) * parity) / focal);
      vObs.push((m.py - cy) / focal);
      sipW.push(weights[i] ?? 1);
    }

    const order: 2 | 3 = uIdeal.length >= 28 ? 3 : 2;
    const fittedSip = fitSipDistortion(uIdeal, vIdeal, uObs, vObs, sipW, order);
    if (fittedSip) {
      const sipModel: CameraProjectionModel = {
        ...finalModel,
        radialK1: 0,
        sip: fittedSip
      };
      const curRms = computeWeightedRms(matches, finalModel, weights);
      const sipRms = computeWeightedRms(matches, sipModel, weights);
      if (sipRms < curRms * 0.92 && sipRms < 4.5) {
        finalModel = sipModel;
      }
    }
  }

  return finalModel;
}

/**
 * Computes image camera roll angle (degrees clockwise relative to Celestial North Up).
 */
export function computeCelestialRollDeg(model: CameraProjectionModel): number {
  const eqPole: CartesianVec3 = { x: 0, y: 1, z: 0 };
  const zDot = dotVec3(eqPole, model.centerEq);
  const projNorthX = eqPole.x - zDot * model.centerEq.x;
  const projNorthY = eqPole.y - zDot * model.centerEq.y;
  const projNorthZ = eqPole.z - zDot * model.centerEq.z;
  const projNorthLen = Math.hypot(projNorthX, projNorthY, projNorthZ);
  if (projNorthLen < 1e-4) return 0;

  const northUnit: CartesianVec3 = {
    x: projNorthX / projNorthLen,
    y: projNorthY / projNorthLen,
    z: projNorthZ / projNorthLen
  };
  const upEq: CartesianVec3 = { x: -model.downEq.x, y: -model.downEq.y, z: -model.downEq.z };
  const nx = dotVec3(northUnit, model.rightEq) * model.parity;
  const ny = dotVec3(northUnit, upEq);
  return ((Math.atan2(nx, ny) * RAD_TO_DEG) % 360 + 360) % 360;
}

export function focalPxFromFovDeg(
  spanPx: number,
  fovDeg: number,
  projectionKind: ProjectionKind = "tan-sip"
): number {
  const rad = Math.max(0.2, Math.min(160, fovDeg)) * DEG_TO_RAD;
  if (projectionKind === "equidistant") return spanPx / rad;
  if (projectionKind === "equisolid") return spanPx / (2 * Math.sin(rad * 0.5));
  if (projectionKind === "stereographic") return spanPx / (4 * Math.tan(rad * 0.25));
  return spanPx / (2 * Math.tan(Math.min(140 * DEG_TO_RAD, rad) * 0.5));
}

export function fovDegFromFocalPx(
  spanPx: number,
  focalPx: number,
  projectionKind: ProjectionKind = "tan-sip"
): number {
  const f = Math.max(10, focalPx);
  if (projectionKind === "equidistant") return (spanPx / f) * RAD_TO_DEG;
  if (projectionKind === "equisolid") {
    return 2 * Math.asin(Math.min(1, spanPx / (2 * f))) * RAD_TO_DEG;
  }
  if (projectionKind === "stereographic") {
    return 4 * Math.atan(spanPx / (4 * f)) * RAD_TO_DEG;
  }
  return 2 * Math.atan(spanPx / (2 * f)) * RAD_TO_DEG;
}
