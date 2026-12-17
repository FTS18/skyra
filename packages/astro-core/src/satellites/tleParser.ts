import { Body, HelioVector } from "astronomy-engine";
import {
  degreesToRadians,
  eciToEcf,
  eciToGeodetic,
  ecfToLookAngles,
  gstime,
  propagate,
  radiansToDegrees,
  twoline2satrec,
  type SatRec
} from "satellite.js";
import type { CartesianVec3 } from "../catalogs/spatialGrid.ts";
import { horizontalToUnitCartesian, type ObserverLocation } from "../coords/skyTransforms.ts";

const AU_KM = 149_597_870.7;
const EARTH_RADIUS_KM = 6371.0;

export type SatelliteCategory = "station" | "visual" | "starlink" | "other";

export interface TleRecord {
  readonly noradId: number;
  readonly name: string;
  readonly line1: string;
  readonly line2: string;
  readonly category: SatelliteCategory;
}

export interface PropagatedSatellite {
  readonly altitudeDeg: number;
  readonly azimuthDeg: number;
  readonly rangeKm: number;
  readonly orbitHeightKm: number;
  readonly speedKmS: number;
  readonly isSunlit: boolean;
  readonly unitHorizontal: CartesianVec3;
}

export interface OrbitalTrackWithShadow {
  readonly points: CartesianVec3[];
  readonly sunlitFlags: boolean[];
}

export interface SatellitePassWindow {
  readonly startTimeMs: number;
  readonly peakTimeMs: number;
  readonly endTimeMs: number;
  readonly maxAltitudeDeg: number;
}

export function classifySatelliteCategory(
  name: string,
  defaultCategory: SatelliteCategory
): SatelliteCategory {
  const upper = name.toUpperCase();
  if (upper.includes("ISS") || upper.includes("TIANHE") || upper.includes("CSS")) {
    return "station";
  }
  if (upper.includes("STARLINK")) {
    return "starlink";
  }
  return defaultCategory;
}

export function parseTleFeed(
  rawText: string,
  defaultCategory: SatelliteCategory = "visual"
): TleRecord[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);

  const records: TleRecord[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.startsWith("1 ") && i + 2 < lines.length) {
      const l1 = lines[i + 1] ?? "";
      const l2 = lines[i + 2] ?? "";
      if (l1.startsWith("1 ") && l2.startsWith("2 ")) {
        const noradId = Number(l1.slice(2, 7).trim());
        const name = line.trim() || `NORAD ${String(noradId)}`;
        if (Number.isInteger(noradId) && noradId > 0) {
          records.push({
            noradId,
            name,
            line1: l1,
            line2: l2,
            category: classifySatelliteCategory(name, defaultCategory)
          });
        }
        i += 3;
        continue;
      }
    }

    if (line.startsWith("1 ") && i + 1 < lines.length) {
      const l2 = lines[i + 1] ?? "";
      if (l2.startsWith("2 ")) {
        const noradId = Number(line.slice(2, 7).trim());
        if (Number.isInteger(noradId) && noradId > 0) {
          records.push({
            noradId,
            name: `NORAD ${String(noradId)}`,
            line1: line,
            line2: l2,
            category: defaultCategory
          });
        }
        i += 2;
        continue;
      }
    }

    i += 1;
  }

  return records;
}

export function isPositionSunlit(posEciKm: { readonly x: number; readonly y: number; readonly z: number }, date: Date): boolean {
  const earth = HelioVector(Body.Earth, date);
  const len = Math.hypot(earth.x, earth.y, earth.z) || 1;
  const sunX = -earth.x / len;
  const sunY = -earth.y / len;
  const sunZ = -earth.z / len;
  const projKm = posEciKm.x * sunX + posEciKm.y * sunY + posEciKm.z * sunZ;
  if (projKm >= 0) return true;
  const distSq = posEciKm.x * posEciKm.x + posEciKm.y * posEciKm.y + posEciKm.z * posEciKm.z;
  const perpSq = Math.max(0, distSq - projKm * projKm);
  const safeShadowKm = EARTH_RADIUS_KM - Math.abs(projKm) * (EARTH_RADIUS_KM / AU_KM);
  return perpSq > safeShadowKm * safeShadowKm;
}

export function propagateSatelliteAt(
  satrec: SatRec,
  date: Date,
  observer: ObserverLocation
): PropagatedSatellite | null {
  const pv = propagate(satrec, date);
  if (!pv) return null;

  const gmst = gstime(date);
  const ecf = eciToEcf(pv.position, gmst);
  const geodeticSat = eciToGeodetic(pv.position, gmst);
  const observerGd = {
    latitude: degreesToRadians(observer.latitudeDeg),
    longitude: degreesToRadians(observer.longitudeDeg),
    height: (observer.elevationMeters ?? 0) / 1000
  };
  const look = ecfToLookAngles(observerGd, ecf);

  const altitudeDeg = radiansToDegrees(look.elevation);
  const azimuthDeg = ((radiansToDegrees(look.azimuth) % 360) + 360) % 360;
  const speedKmS = Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z);

  if (!Number.isFinite(altitudeDeg) || !Number.isFinite(azimuthDeg)) {
    return null;
  }

  return {
    altitudeDeg,
    azimuthDeg,
    rangeKm: look.rangeSat,
    orbitHeightKm: geodeticSat.height,
    speedKmS,
    isSunlit: isPositionSunlit(pv.position, date),
    unitHorizontal: horizontalToUnitCartesian(altitudeDeg, azimuthDeg)
  };
}

export function computeOrbitalTrackWithShadow(
  tle: TleRecord,
  centerDate: Date,
  observer: ObserverLocation,
  halfSpanMinutes = 15,
  stepSeconds = 10,
  minAltitudeDeg = -8
): OrbitalTrackWithShadow {
  const satrec = twoline2satrec(tle.line1, tle.line2);
  const centerMs = centerDate.getTime();
  const halfSpanMs = halfSpanMinutes * 60_000;
  const stepMs = stepSeconds * 1000;
  const points: CartesianVec3[] = [];
  const sunlitFlags: boolean[] = [];

  for (let t = centerMs - halfSpanMs; t <= centerMs + halfSpanMs; t += stepMs) {
    const state = propagateSatelliteAt(satrec, new Date(t), observer);
    if (!state || state.altitudeDeg < minAltitudeDeg) continue;
    points.push(state.unitHorizontal);
    sunlitFlags.push(state.isSunlit);
  }

  return { points, sunlitFlags };
}

export function computeOrbitalTrack(
  tle: TleRecord,
  centerDate: Date,
  observer: ObserverLocation,
  halfSpanMinutes = 15,
  stepSeconds = 10,
  minAltitudeDeg = -8
): CartesianVec3[] {
  return computeOrbitalTrackWithShadow(
    tle,
    centerDate,
    observer,
    halfSpanMinutes,
    stepSeconds,
    minAltitudeDeg
  ).points;
}

export function findNextPass(
  tle: TleRecord,
  fromDate: Date,
  observer: ObserverLocation,
  hoursAhead = 48,
  minPeakAltDeg = 10
): SatellitePassWindow | null {
  const satrec = twoline2satrec(tle.line1, tle.line2);
  const startMs = fromDate.getTime();
  const endMs = startMs + hoursAhead * 3_600_000;
  const stepMs = 30_000;

  let inPass = false;
  let passStartMs = 0;
  let peakTimeMs = 0;
  let maxAlt = -90;

  for (let t = startMs; t <= endMs; t += stepMs) {
    const state = propagateSatelliteAt(satrec, new Date(t), observer);
    const alt = state ? state.altitudeDeg : -90;

    if (alt >= 0) {
      if (!inPass) {
        inPass = true;
        passStartMs = t;
        peakTimeMs = t;
        maxAlt = alt;
      } else if (alt > maxAlt) {
        maxAlt = alt;
        peakTimeMs = t;
      }
    } else if (inPass) {
      if (maxAlt >= minPeakAltDeg) {
        return {
          startTimeMs: passStartMs,
          peakTimeMs,
          endTimeMs: t,
          maxAltitudeDeg: maxAlt
        };
      }
      inPass = false;
      maxAlt = -90;
    }
  }

  return null;
}
