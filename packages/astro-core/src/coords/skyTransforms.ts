import {
  Horizon,
  Observer,
  Rotation_EQJ_HOR,
  SiderealTime
} from "astronomy-engine";
import type { CartesianVec3 } from "../catalogs/spatialGrid.ts";

export interface ObserverLocation {
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  readonly elevationMeters?: number;
}

export interface HorizontalCoords {
  readonly altitudeDeg: number;
  readonly azimuthDeg: number;
}

export interface QuaternionTuple {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function toAstroObserver(location: ObserverLocation): Observer {
  return new Observer(
    location.latitudeDeg,
    location.longitudeDeg,
    location.elevationMeters ?? 0
  );
}

export function localSiderealTimeHours(date: Date, longitudeDeg: number): number {
  const gmst = SiderealTime(date);
  const lst = gmst + longitudeDeg / 15;
  return ((lst % 24) + 24) % 24;
}

export function horizontalToUnitCartesian(
  altitudeDeg: number,
  azimuthDeg: number
): CartesianVec3 {
  const alt = altitudeDeg * DEG_TO_RAD;
  const az = azimuthDeg * DEG_TO_RAD;
  const cosAlt = Math.cos(alt);
  return {
    x: cosAlt * Math.sin(az),
    y: Math.sin(alt),
    z: -cosAlt * Math.cos(az)
  };
}

export function unitCartesianToHorizontal(vec: CartesianVec3): HorizontalCoords {
  const len = Math.hypot(vec.x, vec.y, vec.z) || 1;
  const nx = vec.x / len;
  const ny = Math.max(-1, Math.min(1, vec.y / len));
  const nz = vec.z / len;

  const altitudeDeg = Math.asin(ny) * RAD_TO_DEG;
  const rawAz = Math.atan2(nx, -nz) * RAD_TO_DEG;
  const azimuthDeg = ((rawAz % 360) + 360) % 360;
  return { altitudeDeg, azimuthDeg };
}

export function equatorialToHorizontal(
  raHours: number,
  decDeg: number,
  location: ObserverLocation,
  date: Date,
  refraction = false
): HorizontalCoords {
  const obs = toAstroObserver(location);
  const hor = Horizon(date, obs, raHours, decDeg, refraction ? "normal" : undefined);
  return {
    altitudeDeg: hor.altitude,
    azimuthDeg: hor.azimuth
  };
}

function matrix3ToQuaternion(
  m00: number,
  m01: number,
  m02: number,
  m10: number,
  m11: number,
  m12: number,
  m20: number,
  m21: number,
  m22: number
): QuaternionTuple {
  const trace = m00 + m11 + m22;
  let x = 0;
  let y = 0;
  let z = 0;
  let w = 1;

  if (trace > 0) {
    const s = 0.5 / Math.sqrt(trace + 1);
    w = 0.25 / s;
    x = (m21 - m12) * s;
    y = (m02 - m20) * s;
    z = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / s;
    x = 0.25 * s;
    y = (m01 + m10) / s;
    z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / s;
    x = (m01 + m10) / s;
    y = 0.25 * s;
    z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / s;
    x = (m02 + m20) / s;
    y = (m12 + m21) / s;
    z = 0.25 * s;
  }

  const norm = Math.hypot(x, y, z, w) || 1;
  return { x: x / norm, y: y / norm, z: z / norm, w: w / norm };
}

export function computeSkyQuaternion(
  date: Date,
  location: ObserverLocation
): QuaternionTuple {
  const obs = toAstroObserver(location);
  const r = Rotation_EQJ_HOR(date, obs).rot;
  const c0 = r[0] ?? [1, 0, 0];
  const c1 = r[1] ?? [0, 1, 0];
  const c2 = r[2] ?? [0, 0, 1];

  return matrix3ToQuaternion(
    -(c0[1] ?? 0),
    -(c2[1] ?? 0),
    c1[1] ?? 0,
    c0[2] ?? 0,
    c2[2] ?? 0,
    -(c1[2] ?? 0),
    -(c0[0] ?? 0),
    -(c2[0] ?? 0),
    c1[0] ?? 0
  );
}

export function applyAtmosphericRefractionDeg(trueAltitudeDeg: number): number {
  if (trueAltitudeDeg < -1.5) return trueAltitudeDeg;
  const h = Math.max(-0.5, trueAltitudeDeg);
  const argDeg = h + 7.31 / (h + 4.4);
  const rArcmin = 1.0 / Math.tan(argDeg * DEG_TO_RAD);
  const fade = trueAltitudeDeg < 0 ? (trueAltitudeDeg + 1.5) / 1.5 : 1;
  return trueAltitudeDeg + (rArcmin / 60) * fade;
}

export function rotateVecByQuaternion(
  q: QuaternionTuple,
  v: CartesianVec3
): CartesianVec3 {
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
