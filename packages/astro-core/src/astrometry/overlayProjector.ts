import { raDecToUnitCartesian, unitCartesianToRaDec, type CartesianVec3 } from "../catalogs/spatialGrid.ts";
import {
  fovDegFromFocalPx,
  imagePixelToCameraUnitRay,
  projectEqToImagePixel
} from "./quaternionSolver.ts";
import type { CameraProjectionModel } from "./types.ts";

export interface OverlayConstellationInput {
  readonly id: string;
  readonly name: string;
  readonly center: CartesianVec3;
  readonly segments: readonly (readonly [CartesianVec3, CartesianVec3])[];
}

export interface OverlayDsoInput {
  readonly id: string;
  readonly name: string;
  readonly dsoType: string;
  readonly dim?: string;
  readonly magnitude: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly unitPosition: CartesianVec3;
}

export interface ProjectedLineSegment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface ProjectedConstellationLabel {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly partial: boolean;
}

export interface ProjectedDsoAnnotation {
  readonly id: string;
  readonly name: string;
  readonly dsoType: string;
  readonly magnitude: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

export interface ProjectedGridPolyline {
  readonly kind: "ra" | "dec";
  readonly label: string;
  readonly points: readonly { readonly x: number; readonly y: number }[];
}

export interface PhotoOverlayAnnotations {
  readonly constellationSegments: readonly ProjectedLineSegment[];
  readonly constellationLabels: readonly ProjectedConstellationLabel[];
  readonly dsos: readonly ProjectedDsoAnnotation[];
  readonly gridLines: readonly ProjectedGridPolyline[];
}

const COS_MAX_FRAME_MARGIN = 0.05;

function clipSegmentToRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  height: number
): ProjectedLineSegment | null {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const checks: readonly [number, number][] = [
    [-dx, x1],
    [dx, width - x1],
    [-dy, y1],
    [dy, height - y1]
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-8) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  return {
    x1: x1 + t0 * dx,
    y1: y1 + t0 * dy,
    x2: x1 + t1 * dx,
    y2: y1 + t1 * dy
  };
}

function parseMajorArcmin(dim: string | undefined): number {
  if (!dim) return 15;
  const first = Number.parseFloat(dim.split(/x|×/i)[0] ?? "");
  return Number.isFinite(first) && first > 0 ? first : 15;
}

/**
 * Projects constellations, bright deep-sky objects, and an equatorial RA/Dec grid onto solved photo coordinates.
 */
export function projectOverlayAnnotations(
  model: CameraProjectionModel,
  constellations: readonly OverlayConstellationInput[],
  dsos: readonly OverlayDsoInput[],
  maxDsos = 24
): PhotoOverlayAnnotations {
  const constellationSegments: ProjectedLineSegment[] = [];
  const constellationLabels: ProjectedConstellationLabel[] = [];
  const maxSegJumpSq = Math.pow(Math.max(model.width, model.height) * 0.72, 2);

  for (const c of constellations) {
    let segInFrame = 0;
    let partial = false;
    for (const seg of c.segments) {
      const [a, b] = seg;
      const pa = projectEqToImagePixel(a, model);
      const pb = projectEqToImagePixel(b, model);
      if (!pa.inFront || !pb.inFront) {
        partial = true;
        continue;
      }
      if (
        pa.x < 0 ||
        pa.x > model.width ||
        pa.y < 0 ||
        pa.y > model.height ||
        pb.x < 0 ||
        pb.x > model.width ||
        pb.y < 0 ||
        pb.y > model.height
      ) {
        partial = true;
      }
      if ((pa.x - pb.x) * (pa.x - pb.x) + (pa.y - pb.y) * (pa.y - pb.y) > maxSegJumpSq) {
        continue;
      }
      const clipped = clipSegmentToRect(pa.x, pa.y, pb.x, pb.y, model.width, model.height);
      if (clipped) {
        constellationSegments.push(clipped);
        segInFrame += 1;
      }
    }
    const pc = projectEqToImagePixel(c.center, model);
    if (
      pc.inFront &&
      pc.x >= 20 &&
      pc.x <= model.width - 20 &&
      pc.y >= 16 &&
      pc.y <= model.height - 16 &&
      segInFrame >= 1
    ) {
      constellationLabels.push({
        id: c.id,
        name: c.name,
        x: pc.x,
        y: pc.y,
        partial
      });
    }
  }

  const fovHeightDeg = fovDegFromFocalPx(model.height, model.focalLengthPx);
  const pxPerDeg = model.height / Math.max(1, fovHeightDeg);
  const maxDsoMag = fovHeightDeg >= 50 ? 6.8 : fovHeightDeg >= 20 ? 8.6 : 11.2;

  const dsoCandidates: ProjectedDsoAnnotation[] = [];
  for (const dso of dsos) {
    if (dso.magnitude > maxDsoMag) continue;
    const p = projectEqToImagePixel(dso.unitPosition, model);
    if (!p.inFront) continue;
    if (p.x < -12 || p.x > model.width + 12 || p.y < -12 || p.y > model.height + 12) continue;
    const majArcmin = parseMajorArcmin(dso.dim);
    const radiusPx = Math.max(6, Math.min(48, (majArcmin / 60) * 0.5 * pxPerDeg));
    dsoCandidates.push({
      id: dso.id,
      name: dso.name,
      dsoType: dso.dsoType,
      magnitude: dso.magnitude,
      raHours: dso.raHours,
      decDeg: dso.decDeg,
      x: p.x,
      y: p.y,
      radiusPx
    });
  }
  dsoCandidates.sort((a, b) => a.magnitude - b.magnitude);
  const projectedDsos = dsoCandidates.slice(0, maxDsos);

  const gridLines: ProjectedGridPolyline[] = [];
  const centerEq = unitCartesianToRaDec(model.centerEq);
  const decStepDeg = fovHeightDeg >= 45 ? 15 : fovHeightDeg >= 16 ? 10 : 5;
  const raStepHours = fovHeightDeg >= 45 ? 2 : fovHeightDeg >= 16 ? 1 : 0.5;
  const halfDiag = Math.min(82, fovDegFromFocalPx(Math.hypot(model.width, model.height), model.focalLengthPx) * 0.58 + 6);

  const minDec = Math.max(-85, Math.floor((centerEq.decDeg - halfDiag) / decStepDeg) * decStepDeg);
  const maxDec = Math.min(85, Math.ceil((centerEq.decDeg + halfDiag) / decStepDeg) * decStepDeg);

  for (let dec = minDec; dec <= maxDec; dec += decStepDeg) {
    const pts: { readonly x: number; readonly y: number }[] = [];
    for (let h = 0; h < 24; h += 0.25) {
      const u = raDecToUnitCartesian(h, dec);
      if (u.x * model.centerEq.x + u.y * model.centerEq.y + u.z * model.centerEq.z < COS_MAX_FRAME_MARGIN) {
        if (pts.length >= 2) gridLines.push({ kind: "dec", label: `${dec >= 0 ? "+" : ""}${String(dec)}°`, points: [...pts] });
        pts.length = 0;
        continue;
      }
      const p = projectEqToImagePixel(u, model);
      if (p.inFront && p.x >= -40 && p.x <= model.width + 40 && p.y >= -40 && p.y <= model.height + 40) {
        pts.push({ x: p.x, y: p.y });
      } else if (pts.length >= 2) {
        gridLines.push({ kind: "dec", label: `${dec >= 0 ? "+" : ""}${String(dec)}°`, points: [...pts] });
        pts.length = 0;
      } else {
        pts.length = 0;
      }
    }
    if (pts.length >= 2) {
      gridLines.push({ kind: "dec", label: `${dec >= 0 ? "+" : ""}${String(dec)}°`, points: pts });
    }
  }

  for (let ra = 0; ra < 24; ra += raStepHours) {
    const pts: { readonly x: number; readonly y: number }[] = [];
    for (let dec = -84; dec <= 84; dec += 2) {
      const u = raDecToUnitCartesian(ra, dec);
      if (u.x * model.centerEq.x + u.y * model.centerEq.y + u.z * model.centerEq.z < COS_MAX_FRAME_MARGIN) {
        if (pts.length >= 2) gridLines.push({ kind: "ra", label: `${String(ra)}h`, points: [...pts] });
        pts.length = 0;
        continue;
      }
      const p = projectEqToImagePixel(u, model);
      if (p.inFront && p.x >= -40 && p.x <= model.width + 40 && p.y >= -40 && p.y <= model.height + 40) {
        pts.push({ x: p.x, y: p.y });
      } else if (pts.length >= 2) {
        gridLines.push({ kind: "ra", label: `${String(ra)}h`, points: [...pts] });
        pts.length = 0;
      } else {
        pts.length = 0;
      }
    }
    if (pts.length >= 2) {
      gridLines.push({ kind: "ra", label: `${String(ra)}h`, points: pts });
    }
  }

  return {
    constellationSegments,
    constellationLabels,
    dsos: projectedDsos,
    gridLines
  };
}

/**
 * Generates subdivided spherical-tangent vertices & UVs so a distorted wide-angle photo maps
 * faithfully onto the 3D celestial sphere inside SkyraEngine.skyGroup.
 */
export function buildSphericalPhotoMeshGrid(
  model: CameraProjectionModel,
  radius = 96.2,
  cols = 18,
  rows = 14
): {
  readonly positions: Float32Array;
  readonly uvs: Float32Array;
  readonly indices: Uint16Array;
} {
  const vCount = (cols + 1) * (rows + 1);
  const positions = new Float32Array(vCount * 3);
  const uvs = new Float32Array(vCount * 2);
  const cx = model.crpixX ?? model.width * 0.5;
  const cy = model.crpixY ?? model.height * 0.5;

  let ptr = 0;
  let uvPtr = 0;
  for (let r = 0; r <= rows; r += 1) {
    const vNorm = r / rows;
    const py = vNorm * model.height;
    for (let c = 0; c <= cols; c += 1) {
      const uNorm = c / cols;
      const px = uNorm * model.width;
      const camRay = imagePixelToCameraUnitRay(
        px,
        py,
        cx,
        cy,
        model.focalLengthPx,
        model.radialK1,
        model.parity,
        model.projectionKind ?? "tan-sip",
        model.sip
      );
      const wx =
        model.rightEq.x * camRay.x +
        model.downEq.x * camRay.y +
        model.centerEq.x * camRay.z;
      const wy =
        model.rightEq.y * camRay.x +
        model.downEq.y * camRay.y +
        model.centerEq.y * camRay.z;
      const wz =
        model.rightEq.z * camRay.x +
        model.downEq.z * camRay.y +
        model.centerEq.z * camRay.z;
      const len = Math.hypot(wx, wy, wz) || 1;
      positions[ptr] = (wx / len) * radius;
      positions[ptr + 1] = (wy / len) * radius;
      positions[ptr + 2] = (wz / len) * radius;
      ptr += 3;

      uvs[uvPtr] = uNorm;
      uvs[uvPtr + 1] = 1 - vNorm;
      uvPtr += 2;
    }
  }

  const indices = new Uint16Array(cols * rows * 6);
  let iPtr = 0;
  const stride = cols + 1;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const i00 = r * stride + c;
      const i10 = i00 + 1;
      const i01 = i00 + stride;
      const i11 = i01 + 1;
      indices[iPtr] = i00;
      indices[iPtr + 1] = i01;
      indices[iPtr + 2] = i10;
      indices[iPtr + 3] = i10;
      indices[iPtr + 4] = i01;
      indices[iPtr + 5] = i11;
      iPtr += 6;
    }
  }

  return { positions, uvs, indices };
}
