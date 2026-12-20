import { Body, Equator, Illumination, Observer, SiderealTime } from "astronomy-engine";
import { raDecToUnitCartesian, unitCartesianToRaDec, type CartesianVec3 } from "../catalogs/spatialGrid.ts";
import {
  computeSkyQuaternion,
  rotateVecByQuaternion,
  unitCartesianToHorizontal,
  type ObserverLocation
} from "../coords/skyTransforms.ts";
import { imagePixelToCameraUnitRay } from "./quaternionSolver.ts";
import type { CameraProjectionModel, ExtraReferenceBody } from "./types.ts";

export interface HorizonLineSpec {
  /** Normalized Y position (0 = top, 1 = bottom) of the horizon line at the horizontal center of the image. */
  readonly yCenterNorm: number;
  /** Tilt of the horizon line in degrees (positive = right side lower). */
  readonly tiltDeg: number;
}

export interface EstimatedSiteResult {
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  readonly lstHours: number;
  readonly gmstHours: number;
  readonly cameraAltDeg: number;
  readonly cameraAzDeg: number;
  readonly uncertaintyNote: string;
}

export interface EstimatedNightTimeResult {
  readonly matchedTimeMs: number;
  readonly lstHours: number;
  readonly cameraAltDeg: number;
  readonly cameraAzDeg: number;
  readonly sunAltDeg: number;
  readonly isDarkNight: boolean;
  readonly latMismatchDeg: number;
  readonly uncertaintyNote: string;
}

export interface MoonDateEstimateResult {
  readonly estimatedTimeMs: number;
  readonly separationDeg: number;
  readonly moonRaHours: number;
  readonly moonDecDeg: number;
  readonly matchesWithinWindow: boolean;
  readonly note: string;
}

export interface ObservingWindowResult {
  readonly startMs: number | null;
  readonly endMs: number | null;
  readonly maxAltDeg: number;
  readonly durationHours: number;
  readonly bestMonthLabel: string;
  readonly status: "window" | "below_threshold" | "no_dark_night";
}

const SIDEREAL_TO_SOLAR_HOURS = 23.9344696 / 24;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const EARTH_CENTER = new Observer(0, 0, 0);

function wrapLon180(lonDeg: number): number {
  let out = ((lonDeg + 180) % 360 + 360) % 360 - 180;
  if (out === -180) out = 180;
  return out;
}

function wrapHoursSigned12(deltaHours: number): number {
  return ((deltaHours + 12) % 24 + 24) % 24 - 12;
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
 * Projects an image pixel through the full solved camera model (free CRPIX, TAN-SIP,
 * radial k1, fisheye projection, and parity) into a unit J2000 equatorial vector.
 */
export function cameraPixelToEqUnit(
  model: CameraProjectionModel,
  px: number,
  py: number
): CartesianVec3 {
  const cx = model.crpixX ?? model.width * 0.5;
  const cy = model.crpixY ?? model.height * 0.5;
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
  return normalizeVec3({
    x: model.rightEq.x * camRay.x + model.downEq.x * camRay.y + model.centerEq.x * camRay.z,
    y: model.rightEq.y * camRay.x + model.downEq.y * camRay.y + model.centerEq.y * camRay.z,
    z: model.rightEq.z * camRay.x + model.downEq.z * camRay.y + model.centerEq.z * camRay.z
  });
}

/**
 * Recovers the observer's J2000 zenith unit vector from a user-aligned astronomical horizon line.
 * Because the horizon great circle is perpendicular to local zenith, two points on it uniquely fix zenith.
 */
export function estimateZenithFromHorizonLine(
  model: CameraProjectionModel,
  horizon: HorizonLineSpec
): CartesianVec3 {
  const midX = model.width * 0.5;
  const midY = horizon.yCenterNorm * model.height;
  const dxHalf = model.width * 0.36;
  const dyHalf = Math.tan(horizon.tiltDeg * DEG_TO_RAD) * dxHalf;

  const leftX = midX - dxHalf;
  const leftY = midY - dyHalf;
  const rightX = midX + dxHalf;
  const rightY = midY + dyHalf;

  const rLeft = cameraPixelToEqUnit(model, leftX, leftY);
  const rRight = cameraPixelToEqUnit(model, rightX, rightY);
  const skyAbove = cameraPixelToEqUnit(
    model,
    midX - Math.sin(horizon.tiltDeg * DEG_TO_RAD) * model.height * 0.14,
    midY - Math.cos(horizon.tiltDeg * DEG_TO_RAD) * model.height * 0.14
  );

  // Under right-handed sky coordinates, flip the great-circle normal so it points toward the upper sky half.
  let zenith = normalizeVec3(crossVec3(rLeft, rRight));
  if (dotVec3(zenith, skyAbove) < 0) {
    zenith = { x: -zenith.x, y: -zenith.y, z: -zenith.z };
  }
  return zenith;
}

function cameraAltAzFromZenith(model: CameraProjectionModel, zenithEq: CartesianVec3): {
  readonly altDeg: number;
  readonly azDeg: number;
} {
  const altDeg = Math.asin(Math.max(-1, Math.min(1, dotVec3(model.centerEq, zenithEq)))) * RAD_TO_DEG;
  const northEq = normalizeVec3({
    x: -zenithEq.x * zenithEq.y,
    y: 1 - zenithEq.y * zenithEq.y,
    z: -zenithEq.z * zenithEq.y
  });
  const eastEq = normalizeVec3(crossVec3(northEq, zenithEq));
  const azRad = Math.atan2(dotVec3(model.centerEq, eastEq), dotVec3(model.centerEq, northEq));
  return {
    altDeg,
    azDeg: ((azRad * RAD_TO_DEG) % 360 + 360) % 360
  };
}

/**
 * Given a solved frame, a marked true horizon line, and a known UTC timestamp (e.g. from EXIF),
 * computes observer latitude & longitude directly from spherical astronomy.
 */
export function solveSiteFromHorizonAndTime(
  model: CameraProjectionModel,
  horizon: HorizonLineSpec,
  utcTimestampMs: number
): EstimatedSiteResult {
  const zenithEq = estimateZenithFromHorizonLine(model, horizon);
  const { raHours: lstHours, decDeg: latitudeDeg } = unitCartesianToRaDec(zenithEq);
  const gmstHours = SiderealTime(new Date(utcTimestampMs));
  const longitudeDeg = wrapLon180((lstHours - gmstHours) * 15);
  const { altDeg, azDeg } = cameraAltAzFromZenith(model, zenithEq);

  return {
    latitudeDeg,
    longitudeDeg,
    lstHours,
    gmstHours,
    cameraAltDeg: altDeg,
    cameraAzDeg: azDeg,
    uncertaintyNote: "Derived from horizon line + UTC timestamp (~1-3° typical precision depending on horizon flatness)."
  };
}

/**
 * Given a solved frame, a marked true horizon line, and a known observer city (lat/lon),
 * finds the closest clock time on the sidereal cycle matching that sky orientation.
 */
export function solveNightTimeForLocation(
  model: CameraProjectionModel,
  horizon: HorizonLineSpec,
  observer: ObserverLocation,
  referenceDateMs: number
): EstimatedNightTimeResult {
  const zenithEq = estimateZenithFromHorizonLine(model, horizon);
  const { raHours: targetLstHours, decDeg: inferredLatDeg } = unitCartesianToRaDec(zenithEq);
  const refGmst = SiderealTime(new Date(referenceDateMs));
  const refLst = ((refGmst + observer.longitudeDeg / 15) % 24 + 24) % 24;
  const deltaLstHours = wrapHoursSigned12(targetLstHours - refLst);
  const matchedTimeMs =
    referenceDateMs + Math.round(deltaLstHours * SIDEREAL_TO_SOLAR_HOURS * 3_600_000);

  const matchedDate = new Date(matchedTimeMs);
  const qSky = computeSkyQuaternion(matchedDate, observer);
  const centerHor = unitCartesianToHorizontal(rotateVecByQuaternion(qSky, model.centerEq));
  const obs = new Observer(observer.latitudeDeg, observer.longitudeDeg, observer.elevationMeters ?? 0);
  const sunEq = Equator(Body.Sun, matchedDate, obs, false, true);
  const sunHor = unitCartesianToHorizontal(
    rotateVecByQuaternion(qSky, raDecToUnitCartesian(sunEq.ra, sunEq.dec))
  );

  return {
    matchedTimeMs,
    lstHours: targetLstHours,
    cameraAltDeg: centerHor.altitudeDeg,
    cameraAzDeg: centerHor.azimuthDeg,
    sunAltDeg: sunHor.altitudeDeg,
    isDarkNight: sunHor.altitudeDeg < -6,
    latMismatchDeg: Math.abs(inferredLatDeg - observer.latitudeDeg),
    uncertaintyNote:
      "Sidereal sky repeats every 23h 56m 04s (~4 min earlier per day). Adjust date if photo was taken in another month."
  };
}

/**
 * Computes the nearest UTC instant when the solved photo center crosses the observer's meridian
 * (highest elevation in the sky), requiring no horizon-line assumption.
 */
export function solveMeridianTransitTime(
  model: CameraProjectionModel,
  observer: ObserverLocation,
  referenceDateMs: number
): EstimatedNightTimeResult {
  const { raHours } = unitCartesianToRaDec(model.centerEq);
  const refGmst = SiderealTime(new Date(referenceDateMs));
  const refLst = ((refGmst + observer.longitudeDeg / 15) % 24 + 24) % 24;
  const deltaLstHours = wrapHoursSigned12(raHours - refLst);
  const matchedTimeMs =
    referenceDateMs + Math.round(deltaLstHours * SIDEREAL_TO_SOLAR_HOURS * 3_600_000);

  const matchedDate = new Date(matchedTimeMs);
  const qSky = computeSkyQuaternion(matchedDate, observer);
  const centerHor = unitCartesianToHorizontal(rotateVecByQuaternion(qSky, model.centerEq));
  const obs = new Observer(observer.latitudeDeg, observer.longitudeDeg, observer.elevationMeters ?? 0);
  const sunEq = Equator(Body.Sun, matchedDate, obs, false, true);
  const sunHor = unitCartesianToHorizontal(
    rotateVecByQuaternion(qSky, raDecToUnitCartesian(sunEq.ra, sunEq.dec))
  );

  return {
    matchedTimeMs,
    lstHours: raHours,
    cameraAltDeg: centerHor.altitudeDeg,
    cameraAzDeg: centerHor.azimuthDeg,
    sunAltDeg: sunHor.altitudeDeg,
    isDarkNight: sunHor.altitudeDeg < -6,
    latMismatchDeg: 0,
    uncertaintyNote: "Meridian transit (highest point) for this sky region; no horizon line required."
  };
}

/**
 * Uses the Moon's ~13.2 deg/day orbital motion against fixed stars to estimate the exact photo date/time
 * within +/- windowDays around centerDateMs from a user-marked Moon center pixel.
 */
export function estimateDateFromMoonPixel(
  model: CameraProjectionModel,
  moonPixel: { readonly x: number; readonly y: number },
  centerDateMs: number,
  windowDays = 16
): MoonDateEstimateResult {
  const targetEq = cameraPixelToEqUnit(model, moonPixel.x, moonPixel.y);
  const { raHours: moonRaHours, decDeg: moonDecDeg } = unitCartesianToRaDec(targetEq);

  const evalSepDeg = (timeMs: number): number => {
    const eq = Equator(Body.Moon, new Date(timeMs), EARTH_CENTER, false, true);
    const vec = raDecToUnitCartesian(eq.ra, eq.dec);
    const d = Math.max(-1, Math.min(1, dotVec3(vec, targetEq)));
    return Math.acos(d) * RAD_TO_DEG;
  };

  const coarseStepMs = 2 * 3_600_000;
  const startMs = centerDateMs - windowDays * 86_400_000;
  const endMs = centerDateMs + windowDays * 86_400_000;
  let bestTimeMs = centerDateMs;
  let bestSep = Infinity;
  for (let t = startMs; t <= endMs; t += coarseStepMs) {
    const sep = evalSepDeg(t);
    if (sep < bestSep) {
      bestSep = sep;
      bestTimeMs = t;
    }
  }

  let lo = bestTimeMs - coarseStepMs;
  let hi = bestTimeMs + coarseStepMs;
  for (let iter = 0; iter < 12; iter += 1) {
    const mid1 = lo + (hi - lo) / 3;
    const mid2 = hi - (hi - lo) / 3;
    if (evalSepDeg(mid1) < evalSepDeg(mid2)) {
      hi = mid2;
    } else {
      lo = mid1;
    }
  }
  const refinedMs = Math.round((lo + hi) * 0.5);
  const refinedSep = evalSepDeg(refinedMs);
  const matchesWithinWindow = refinedSep <= 2.6;

  return {
    estimatedTimeMs: refinedMs,
    separationDeg: refinedSep,
    moonRaHours,
    moonDecDeg,
    matchesWithinWindow,
    note: matchesWithinWindow
      ? `Moon crossed within ${refinedSep.toFixed(2)}° of this position (geocentric lunar cycle match; repeats every ~27.3 days).`
      : `Closest approach in ±${String(windowDays)}d was ${refinedSep.toFixed(1)}° away — adjust the reference month or confirm the Moon pin.`
  };
}

const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"
] as const;

/**
 * Scans +/-12h around referenceDateMs in 15-minute steps to find when the solved field center
 * sits above minAltDeg during astronomical night (Sun < -12 deg), plus its peak midnight-transit month.
 */
export function estimateObservingWindow(
  model: CameraProjectionModel,
  observer: ObserverLocation,
  referenceDateMs: number,
  minAltDeg = 20
): ObservingWindowResult {
  const { raHours } = unitCartesianToRaDec(model.centerEq);
  const bestMonthIdx = (2 + Math.round((((raHours + 12) % 24) + 24) % 24 / 2)) % 12;
  const bestMonthLabel = MONTH_LABELS[bestMonthIdx] ?? "Jan";
  const obs = new Observer(observer.latitudeDeg, observer.longitudeDeg, observer.elevationMeters ?? 0);

  const stepMs = 15 * 60_000;
  const startScan = referenceDateMs - 12 * 3_600_000;
  const endScan = referenceDateMs + 12 * 3_600_000;
  let sawDarkNight = false;
  let maxAltDeg = -90;
  let winStart: number | null = null;
  let winEnd: number | null = null;
  let bestRunStart: number | null = null;
  let bestRunEnd: number | null = null;

  for (let t = startScan; t <= endScan; t += stepMs) {
    const dt = new Date(t);
    const qSky = computeSkyQuaternion(dt, observer);
    const sunEq = Equator(Body.Sun, dt, obs, false, true);
    const sunAlt = unitCartesianToHorizontal(
      rotateVecByQuaternion(qSky, raDecToUnitCartesian(sunEq.ra, sunEq.dec))
    ).altitudeDeg;
    if (sunAlt >= -12) {
      if (winStart !== null && winEnd !== null) {
        if (bestRunStart === null || bestRunEnd === null || winEnd - winStart > bestRunEnd - bestRunStart) {
          bestRunStart = winStart;
          bestRunEnd = winEnd;
        }
        winStart = null;
        winEnd = null;
      }
      continue;
    }
    sawDarkNight = true;
    const alt = unitCartesianToHorizontal(rotateVecByQuaternion(qSky, model.centerEq)).altitudeDeg;
    if (alt > maxAltDeg) maxAltDeg = alt;
    if (alt >= minAltDeg) {
      if (winStart === null) winStart = t;
      winEnd = t;
    } else if (winStart !== null && winEnd !== null) {
      if (bestRunStart === null || bestRunEnd === null || winEnd - winStart > bestRunEnd - bestRunStart) {
        bestRunStart = winStart;
        bestRunEnd = winEnd;
      }
      winStart = null;
      winEnd = null;
    }
  }
  if (winStart !== null && winEnd !== null) {
    if (bestRunStart === null || bestRunEnd === null || winEnd - winStart > bestRunEnd - bestRunStart) {
      bestRunStart = winStart;
      bestRunEnd = winEnd;
    }
  }

  if (!sawDarkNight) {
    return { startMs: null, endMs: null, maxAltDeg, durationHours: 0, bestMonthLabel, status: "no_dark_night" };
  }
  if (bestRunStart === null || bestRunEnd === null) {
    return { startMs: null, endMs: null, maxAltDeg, durationHours: 0, bestMonthLabel, status: "below_threshold" };
  }
  return {
    startMs: bestRunStart,
    endMs: bestRunEnd,
    maxAltDeg,
    durationHours: Math.max(0.25, (bestRunEnd - bestRunStart) / 3_600_000),
    bestMonthLabel,
    status: "window"
  };
}

const REFERENCE_PLANET_SPECS: readonly {
  readonly id: string;
  readonly name: string;
  readonly kind: "planet" | "moon";
  readonly body: Body;
  readonly bvColor: number;
}[] = [
  { id: "moon", name: "Moon", kind: "moon", body: Body.Moon, bvColor: 0.7 },
  { id: "venus", name: "Venus", kind: "planet", body: Body.Venus, bvColor: 0.65 },
  { id: "jupiter", name: "Jupiter", kind: "planet", body: Body.Jupiter, bvColor: 0.8 },
  { id: "mars", name: "Mars", kind: "planet", body: Body.Mars, bvColor: 1.35 },
  { id: "saturn", name: "Saturn", kind: "planet", body: Body.Saturn, bvColor: 1.05 },
  { id: "mercury", name: "Mercury", kind: "planet", body: Body.Mercury, bvColor: 0.9 }
];

/**
 * Computes J2000 equatorial vectors for bright Solar System bodies at a verified UTC timestamp
 * (such as EXIF DateTimeOriginal) so urban light-polluted shots can leverage Jupiter/Venus/Mars/Saturn/Moon.
 */
export function buildReferenceBodiesForTimestamp(
  utcTimestampMs: number,
  observer?: ObserverLocation | null
): ExtraReferenceBody[] {
  const date = new Date(utcTimestampMs);
  const obs = observer
    ? new Observer(observer.latitudeDeg, observer.longitudeDeg, observer.elevationMeters ?? 0)
    : EARTH_CENTER;

  return REFERENCE_PLANET_SPECS.map((spec) => {
    const eq = Equator(spec.body, date, obs, false, true);
    const illum = Illumination(spec.body, date);
    return {
      id: spec.id,
      name: spec.name,
      kind: spec.kind,
      magnitude: illum.mag,
      unitEq: raDecToUnitCartesian(eq.ra, eq.dec),
      bvColor: spec.bvColor
    };
  });
}
