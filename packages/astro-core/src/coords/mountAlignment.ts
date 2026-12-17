import { Body, GeoVector, HelioVector } from "astronomy-engine";
import type { CartesianVec3 } from "../catalogs/spatialGrid.ts";
import { equatorialToHorizontal, type ObserverLocation } from "./skyTransforms.ts";
import {
  FALLBACK_COMET_SEEDS,
  getCometHeliocentricEcliptic,
  type CometSeed
} from "../catalogs/transientPhenomena.ts";

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const OBLIQUITY_J2000_RAD = 23.4392911 * DEG_TO_RAD;
const COS_OBL = Math.cos(OBLIQUITY_J2000_RAD);
const SIN_OBL = Math.sin(OBLIQUITY_J2000_RAD);
const SIDEREAL_DAY_SCALE = 1.002737909;

// Polaris J2000 (HIP 11767) and Sigma Octantis J2000 (HIP 104382)
const POLARIS_J2000 = { raDeg: 37.95456, decDeg: 89.264109 };
const SIGMA_OCTANTIS_J2000 = { raDeg: 317.19518, decDeg: -88.95649 };
const KOCHAB_J2000 = { raDeg: 222.67636, decDeg: 74.1555 };

export interface MeridianCountdown {
  readonly side: "east" | "west";
  readonly hourAngleHours: number;
  readonly minutesToTransit: number;
  readonly nextTransitMinutes: number;
  readonly isTransitImminent: boolean;
}

export interface PolarScopeAlignment {
  readonly hemisphere: "north" | "south";
  readonly poleName: string;
  readonly starHourAngleHours: number;
  readonly clockHours: number;
  readonly clockAngleDeg: number;
  readonly kochabAngleDeg: number;
  readonly poleAltitudeDeg: number;
  readonly angularOffsetArcmin: number;
}

export interface OrreryOrbitPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface OrreryBodyState {
  readonly id: string;
  readonly name: string;
  readonly colorHex: string;
  readonly radiusScale: number;
  readonly position: OrreryOrbitPoint;
  readonly orbitPoints: readonly OrreryOrbitPoint[];
  readonly distanceAu: number;
}

export interface OrreryCometState {
  readonly id: string;
  readonly name: string;
  readonly position: OrreryOrbitPoint;
  readonly sunDistanceAu: number;
}

export interface OrreryState {
  readonly bodies: readonly OrreryBodyState[];
  readonly moonPosition: OrreryOrbitPoint;
  readonly comets: readonly OrreryCometState[];
}

function equatorialJ2000ToEclipticThree(x: number, y: number, z: number): OrreryOrbitPoint {
  const xEcl = x;
  const yEcl = y * COS_OBL + z * SIN_OBL;
  const zEcl = -y * SIN_OBL + z * COS_OBL;
  return { x: xEcl, y: zEcl, z: -yEcl };
}

function precessEquatorialRaDec(
  raDeg: number,
  decDeg: number,
  date: Date
): { readonly raHours: number; readonly decDeg: number } {
  const jd = date.getTime() / 86_400_000 + 2440587.5;
  const t = (jd - 2451545.0) / 36525;
  const arcsecToRad = Math.PI / (180 * 3600);

  const zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t * t * t) * arcsecToRad;
  const z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t * t * t) * arcsecToRad;
  const theta = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t * t * t) * arcsecToRad;

  const ra0 = raDeg * DEG_TO_RAD;
  const dec0 = decDeg * DEG_TO_RAD;

  const a = Math.cos(dec0) * Math.sin(ra0 + zeta);
  const b = Math.cos(theta) * Math.cos(dec0) * Math.cos(ra0 + zeta) - Math.sin(theta) * Math.sin(dec0);
  const c = Math.sin(theta) * Math.cos(dec0) * Math.cos(ra0 + zeta) + Math.cos(theta) * Math.sin(dec0);

  const raOut = ((Math.atan2(a, b) + z) * RAD_TO_DEG / 15 + 24) % 24;
  const decOut = Math.asin(Math.max(-1, Math.min(1, c))) * RAD_TO_DEG;
  return { raHours: raOut, decDeg: decOut };
}

export function computeMeridianCountdown(raHours: number, lstHours: number): MeridianCountdown {
  let ha = (lstHours - raHours) % 24;
  if (ha < -12) ha += 24;
  if (ha > 12) ha -= 24;

  const side: "east" | "west" = ha < 0 ? "east" : "west";
  const minutesToTransit = Math.round((-ha * 60) / SIDEREAL_DAY_SCALE);
  const nextHaWait = ha <= 0 ? -ha : 24 - ha;
  const nextTransitMinutes = Math.round((nextHaWait * 60) / SIDEREAL_DAY_SCALE);
  const isTransitImminent = Math.abs(minutesToTransit) <= 25;

  return {
    side,
    hourAngleHours: ha,
    minutesToTransit,
    nextTransitMinutes,
    isTransitImminent
  };
}

export function computeMoonSeparationDeg(targetUnitEq: CartesianVec3, moonUnitEq: CartesianVec3): number {
  const dot =
    targetUnitEq.x * moonUnitEq.x +
    targetUnitEq.y * moonUnitEq.y +
    targetUnitEq.z * moonUnitEq.z;
  return Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
}

export function computePolarScopeAlignment(
  lstHours: number,
  date: Date,
  observerLatitudeDeg: number
): PolarScopeAlignment {
  const isNorth = observerLatitudeDeg >= 0;
  const base = isNorth ? POLARIS_J2000 : SIGMA_OCTANTIS_J2000;
  const precessed = precessEquatorialRaDec(base.raDeg, base.decDeg, date);
  const kochab = precessEquatorialRaDec(KOCHAB_J2000.raDeg, KOCHAB_J2000.decDeg, date);

  const starHa = (((lstHours - precessed.raHours) % 24) + 24) % 24;
  const clockAngleDeg = (((-starHa * 15) % 360) + 360) % 360;
  const rawClockHours = (clockAngleDeg / 30) % 12;
  const clockHours = rawClockHours < 0.05 ? 12 : rawClockHours;

  const kochabHa = (((lstHours - kochab.raHours) % 24) + 24) % 24;
  const kochabAngleDeg = (((-kochabHa * 15) % 360) + 360) % 360;

  return {
    hemisphere: isNorth ? "north" : "south",
    poleName: isNorth ? "Polaris" : "Sigma Octantis",
    starHourAngleHours: starHa,
    clockHours,
    clockAngleDeg,
    kochabAngleDeg,
    poleAltitudeDeg: Math.abs(observerLatitudeDeg),
    angularOffsetArcmin: Math.round((90 - Math.abs(precessed.decDeg)) * 60 * 10) / 10
  };
}

const ORRERY_PLANETS: readonly {
  readonly id: string;
  readonly name: string;
  readonly body: Body;
  readonly periodDays: number;
  readonly segments: number;
  readonly colorHex: string;
  readonly radiusScale: number;
}[] = [
  { id: "mercury", name: "Mercury", body: Body.Mercury, periodDays: 87.97, segments: 48, colorHex: "#94a3b8", radiusScale: 0.32 },
  { id: "venus", name: "Venus", body: Body.Venus, periodDays: 224.7, segments: 56, colorHex: "#fde68a", radiusScale: 0.45 },
  { id: "earth", name: "Earth", body: Body.Earth, periodDays: 365.25, segments: 64, colorHex: "#38bdf8", radiusScale: 0.48 },
  { id: "mars", name: "Mars", body: Body.Mars, periodDays: 686.98, segments: 64, colorHex: "#f97316", radiusScale: 0.38 },
  { id: "jupiter", name: "Jupiter", body: Body.Jupiter, periodDays: 4332.59, segments: 72, colorHex: "#fbbf24", radiusScale: 0.96 },
  { id: "saturn", name: "Saturn", body: Body.Saturn, periodDays: 10759.22, segments: 72, colorHex: "#fcd34d", radiusScale: 0.84 },
  { id: "uranus", name: "Uranus", body: Body.Uranus, periodDays: 30685.4, segments: 72, colorHex: "#67e8f9", radiusScale: 0.64 },
  { id: "neptune", name: "Neptune", body: Body.Neptune, periodDays: 60189.0, segments: 72, colorHex: "#60a5fa", radiusScale: 0.62 }
];

const cachedOrbitKeyByDate = new Map<string, OrreryOrbitPoint[]>();

function computeOrbitCurve(
  spec: (typeof ORRERY_PLANETS)[number],
  centerDate: Date
): readonly OrreryOrbitPoint[] {
  const epochBucket = Math.floor(centerDate.getTime() / (86_400_000 * 30));
  const key = `${spec.id}:${String(epochBucket)}`;
  const hit = cachedOrbitKeyByDate.get(key);
  if (hit) return hit;

  const points: OrreryOrbitPoint[] = [];
  const startMs = centerDate.getTime();
  for (let i = 0; i <= spec.segments; i += 1) {
    const sampleDate = new Date(startMs + (i / spec.segments) * spec.periodDays * 86_400_000);
    const v = HelioVector(spec.body, sampleDate);
    points.push(equatorialJ2000ToEclipticThree(v.x, v.y, v.z));
  }
  if (cachedOrbitKeyByDate.size > 32) cachedOrbitKeyByDate.clear();
  cachedOrbitKeyByDate.set(key, points);
  return points;
}

export interface NightAltitudeSample {
  readonly timeMs: number;
  readonly altitudeDeg: number;
  readonly airmass: number | null;
}

export function computeAirmass(altitudeDeg: number): number | null {
  if (altitudeDeg <= 0.5) return null;
  const h = altitudeDeg;
  const denom = Math.sin(h * DEG_TO_RAD) + 0.50572 * Math.pow(h + 6.07995, -1.6364);
  if (denom <= 0) return null;
  return Math.round((1 / denom) * 100) / 100;
}

export function computeNightAltitudeCurve(
  raHours: number,
  decDeg: number,
  observer: ObserverLocation,
  referenceDate: Date,
  steps = 24
): readonly NightAltitudeSample[] {
  const startMs = referenceDate.getTime() - 2 * 3_600_000;
  const spanMs = 12 * 3_600_000;
  const samples: NightAltitudeSample[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const timeMs = startMs + (i / steps) * spanMs;
    const hor = equatorialToHorizontal(raHours, decDeg, observer, new Date(timeMs), true);
    samples.push({
      timeMs,
      altitudeDeg: Math.round(hor.altitudeDeg * 10) / 10,
      airmass: computeAirmass(hor.altitudeDeg)
    });
  }
  return samples;
}

export function getOrreryState(
  date: Date,
  cometSeeds: readonly CometSeed[] = FALLBACK_COMET_SEEDS
): OrreryState {
  const bodies: OrreryBodyState[] = ORRERY_PLANETS.map((spec) => {
    const v = HelioVector(spec.body, date);
    const position = equatorialJ2000ToEclipticThree(v.x, v.y, v.z);
    const distanceAu = Math.hypot(v.x, v.y, v.z);
    return {
      id: spec.id,
      name: spec.name,
      colorHex: spec.colorHex,
      radiusScale: spec.radiusScale,
      position,
      orbitPoints: computeOrbitCurve(spec, date),
      distanceAu
    };
  });

  const earth = bodies.find((b) => b.id === "earth");
  const moonGeo = GeoVector(Body.Moon, date, false);
  const moonEcl = equatorialJ2000ToEclipticThree(moonGeo.x, moonGeo.y, moonGeo.z);
  const moonPosition = earth
    ? {
        x: earth.position.x + moonEcl.x * 45,
        y: earth.position.y + moonEcl.y * 45,
        z: earth.position.z + moonEcl.z * 45
      }
    : { x: 1.08, y: 0, z: 0 };

  const comets: OrreryCometState[] = cometSeeds.slice(0, 8).map((seed) => {
    const ecl = getCometHeliocentricEcliptic(seed, date);
    const sunDistanceAu = Math.hypot(ecl.x, ecl.y, ecl.z);
    return {
      id: seed.id,
      name: seed.name,
      position: { x: ecl.x, y: ecl.z, z: -ecl.y },
      sunDistanceAu
    };
  });

  return { bodies, moonPosition, comets };
}
