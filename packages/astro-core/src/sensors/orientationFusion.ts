import type { HorizontalCoords, QuaternionTuple } from "../coords/skyTransforms.ts";
import { unitCartesianToHorizontal } from "../coords/skyTransforms.ts";

export interface DeviceOrientationSample {
  readonly alphaDeg: number;
  readonly betaDeg: number;
  readonly gammaDeg: number;
  readonly screenAngleDeg?: number;
  readonly compassHeadingDeg?: number;
}

const DEG_TO_RAD = Math.PI / 180;

export function multiplyQuaternions(a: QuaternionTuple, b: QuaternionTuple): QuaternionTuple {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
  };
}

export function normalizeQuaternion(q: QuaternionTuple): QuaternionTuple {
  const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
}

function quatFromAxisAngle(ax: number, ay: number, az: number, angleRad: number): QuaternionTuple {
  const half = angleRad * 0.5;
  const s = Math.sin(half);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) };
}

/**
 * Converts intrinsic Z-X'-Y'' DeviceOrientation Euler angles into Skyra's
 * right-handed horizontal world frame (+X East, +Y Zenith, +Z South).
 */
export function deviceOrientationToWorldQuaternion(
  sample: DeviceOrientationSample,
  azimuthOffsetDeg = 0
): QuaternionTuple {
  const alphaRad =
    sample.compassHeadingDeg !== undefined && Number.isFinite(sample.compassHeadingDeg)
      ? (360 - sample.compassHeadingDeg) * DEG_TO_RAD
      : sample.alphaDeg * DEG_TO_RAD;
  const betaRad = sample.betaDeg * DEG_TO_RAD;
  const gammaRad = sample.gammaDeg * DEG_TO_RAD;
  const screenRad = (sample.screenAngleDeg ?? 0) * DEG_TO_RAD;

  // W3C ENU to Skyra Horizontal World requires -90 deg about X (+Y North -> -Z North).
  const qWorldAlign = quatFromAxisAngle(1, 0, 0, -Math.PI * 0.5);
  const qAzOffset = quatFromAxisAngle(0, 1, 0, -azimuthOffsetDeg * DEG_TO_RAD);

  const qZ = quatFromAxisAngle(0, 0, 1, alphaRad);
  const qX = quatFromAxisAngle(1, 0, 0, betaRad);
  const qY = quatFromAxisAngle(0, 1, 0, gammaRad);
  const qScreen = quatFromAxisAngle(0, 0, 1, -screenRad);

  const qDeviceEnu = multiplyQuaternions(multiplyQuaternions(qZ, qX), qY);
  const qWorld = multiplyQuaternions(
    qAzOffset,
    multiplyQuaternions(qWorldAlign, multiplyQuaternions(qDeviceEnu, qScreen))
  );
  return normalizeQuaternion(qWorld);
}

/**
 * Shortest-arc spherical linear interpolation for smooth compass/gyro filtering.
 */
export function slerpQuaternion(
  from: QuaternionTuple,
  to: QuaternionTuple,
  alpha: number
): QuaternionTuple {
  const t = Math.max(0, Math.min(1, alpha));
  let bx = to.x;
  let by = to.y;
  let bz = to.z;
  let bw = to.w;

  let dot = from.x * bx + from.y * by + from.z * bz + from.w * bw;
  if (dot < 0) {
    dot = -dot;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }

  if (dot > 0.9995) {
    return normalizeQuaternion({
      x: from.x + (bx - from.x) * t,
      y: from.y + (by - from.y) * t,
      z: from.z + (bz - from.z) * t,
      w: from.w + (bw - from.w) * t
    });
  }

  const theta0 = Math.acos(Math.min(1, dot));
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.sin((1 - t) * theta0) / sinTheta0;
  const s1 = Math.sin(t * theta0) / sinTheta0;

  return normalizeQuaternion({
    x: from.x * s0 + bx * s1,
    y: from.y * s0 + by * s1,
    z: from.z * s0 + bz * s1,
    w: from.w * s0 + bw * s1
  });
}

/**
 * Extracts camera look direction (altitude & azimuth) from a world camera quaternion
 * assuming Three.js camera forward vector is local (0, 0, -1).
 */
export function cameraQuaternionToHorizontal(q: QuaternionTuple): HorizontalCoords {
  const x = 0;
  const y = 0;
  const z = -1;

  const ix = q.w * x + q.y * z - q.z * y;
  const iy = q.w * y + q.z * x - q.x * z;
  const iz = q.w * z + q.x * y - q.y * x;
  const iw = -q.x * x - q.y * y - q.z * z;

  const forward = {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
  };

  return unitCartesianToHorizontal(forward);
}

/**
 * Blends angular velocity integration (rad/s) with an absolute orientation sample.
 */
export function complementaryFilterStep(
  prev: QuaternionTuple,
  absoluteTarget: QuaternionTuple,
  gyroRateRadSec: { readonly x: number; readonly y: number; readonly z: number } | null,
  dtSeconds: number,
  correctionWeight = 0.14
): QuaternionTuple {
  let predicted = prev;
  if (gyroRateRadSec && dtSeconds > 0 && dtSeconds < 0.2) {
    const step = {
      x: gyroRateRadSec.x * dtSeconds * 0.5,
      y: gyroRateRadSec.y * dtSeconds * 0.5,
      z: gyroRateRadSec.z * dtSeconds * 0.5,
      w: 1
    };
    predicted = normalizeQuaternion(multiplyQuaternions(prev, step));
  }
  return slerpQuaternion(predicted, absoluteTarget, correctionWeight);
}
