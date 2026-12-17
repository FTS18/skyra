import { Body, Equator, Illumination } from "astronomy-engine";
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
}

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
  { id: "saturn", name: "Saturn", body: Body.Saturn, colorHex: "#fde047" }
];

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
      phaseFraction: illum.phase_fraction
    };
  });
}
