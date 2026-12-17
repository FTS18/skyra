import { Body, Equator, Illumination, JupiterMoons } from "astronomy-engine";
import { raDecToUnitCartesian, type CartesianVec3 } from "../catalogs/spatialGrid.ts";
import {
  computeSkyQuaternion,
  rotateVecByQuaternion,
  toAstroObserver,
  unitCartesianToHorizontal,
  type HorizontalCoords,
  type ObserverLocation
} from "./skyTransforms.ts";

export interface SolarSystemTarget {
  readonly id: string;
  readonly name: string;
  readonly raHours: number;
  readonly decDeg: number;
  readonly unitPosition: CartesianVec3;
  readonly horizontal: HorizontalCoords;
  readonly magnitude: number;
  readonly colorHex: string;
  readonly phaseFraction: number;
  readonly ringTiltDeg?: number;
  readonly distanceKm?: number;
}

const AU_TO_KM = 149_597_870.7;

export interface GalileanMoonTarget {
  readonly id: string;
  readonly name: string;
  readonly jupiterRadiiOffset: CartesianVec3;
}

const JUPITER_EQUATORIAL_RADIUS_AU = 0.00047789;

interface BodyPreset {
  readonly id: string;
  readonly name: string;
  readonly body: Body;
  readonly colorHex: string;
}

const TRACKED_BODIES: readonly BodyPreset[] = [
  { id: "sun", name: "Sun", body: Body.Sun, colorHex: "#fde68a" },
  { id: "moon", name: "Moon", body: Body.Moon, colorHex: "#e2e8f0" },
  { id: "mercury", name: "Mercury", body: Body.Mercury, colorHex: "#cbd5e1" },
  { id: "venus", name: "Venus", body: Body.Venus, colorHex: "#fef08a" },
  { id: "mars", name: "Mars", body: Body.Mars, colorHex: "#f97316" },
  { id: "jupiter", name: "Jupiter", body: Body.Jupiter, colorHex: "#fed7aa" },
  { id: "saturn", name: "Saturn", body: Body.Saturn, colorHex: "#fde047" },
  { id: "uranus", name: "Uranus", body: Body.Uranus, colorHex: "#67e8f9" },
  { id: "neptune", name: "Neptune", body: Body.Neptune, colorHex: "#60a5fa" }
];

export function getGalileanMoons(date: Date): readonly GalileanMoonTarget[] {
  const moons = JupiterMoons(date);
  const entries = [
    { id: "io", name: "Io", vec: moons.io },
    { id: "europa", name: "Europa", vec: moons.europa },
    { id: "ganymede", name: "Ganymede", vec: moons.ganymede },
    { id: "callisto", name: "Callisto", vec: moons.callisto }
  ] as const;

  return entries.map((entry) => ({
    id: entry.id,
    name: entry.name,
    jupiterRadiiOffset: {
      x: entry.vec.x / JUPITER_EQUATORIAL_RADIUS_AU,
      y: entry.vec.z / JUPITER_EQUATORIAL_RADIUS_AU,
      z: -entry.vec.y / JUPITER_EQUATORIAL_RADIUS_AU
    }
  }));
}

export function getSolarSystemTargets(
  date: Date,
  location: ObserverLocation
): readonly SolarSystemTarget[] {
  const observer = toAstroObserver(location);
  const qSky = computeSkyQuaternion(date, location);

  return TRACKED_BODIES.map((preset) => {
    const eq = Equator(preset.body, date, observer, false, true);
    const illum = Illumination(preset.body, date);
    const unitPosition = raDecToUnitCartesian(eq.ra, eq.dec);
    const horVec = rotateVecByQuaternion(qSky, unitPosition);
    const horizontal = unitCartesianToHorizontal(horVec);

    return {
      id: preset.id,
      name: preset.name,
      raHours: eq.ra,
      decDeg: eq.dec,
      unitPosition,
      horizontal,
      magnitude: illum.mag,
      colorHex: preset.colorHex,
      phaseFraction: illum.phase_fraction,
      ...(typeof illum.ring_tilt === "number" ? { ringTiltDeg: illum.ring_tilt } : {}),
      ...(preset.id === "moon" ? { distanceKm: illum.geo_dist * AU_TO_KM } : {})
    };
  });
}
