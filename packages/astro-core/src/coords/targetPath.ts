import { Body, Equator } from "astronomy-engine";
import type { CartesianVec3 } from "../catalogs/spatialGrid.ts";
import { raDecToUnitCartesian } from "../catalogs/spatialGrid.ts";
import { computeSkyQuaternion, rotateVecByQuaternion, toAstroObserver, type ObserverLocation } from "./skyTransforms.ts";

export interface TargetPathPoint {
  readonly unitHorizontal: CartesianVec3;
  readonly timeMs: number;
  readonly offsetHours: number;
  readonly aboveHorizon: boolean;
}

const SOLAR_BODY_BY_ID: Readonly<Record<string, Body>> = {
  sun: Body.Sun,
  moon: Body.Moon,
  mercury: Body.Mercury,
  venus: Body.Venus,
  mars: Body.Mars,
  jupiter: Body.Jupiter,
  saturn: Body.Saturn,
  uranus: Body.Uranus,
  neptune: Body.Neptune
};

const STEP_MINUTES = 15;
const PAST_HOURS = 6;
const FUTURE_HOURS = 18;

/**
 * Samples a target's 24h horizontal sky path (-6h to +18h) in the observer's frame, recomputing solar-system ephemerides per step.
 */
export function computeTargetSkyPath(options: {
  readonly targetId: string;
  readonly unitPosition: CartesianVec3;
  readonly centerTimeMs: number;
  readonly observer: ObserverLocation;
}): readonly TargetPathPoint[] {
  const { targetId, unitPosition, centerTimeMs, observer } = options;
  const solarBody = SOLAR_BODY_BY_ID[targetId];
  const astroObs = solarBody ? toAstroObserver(observer) : null;

  const startOffsetMin = -PAST_HOURS * 60;
  const endOffsetMin = FUTURE_HOURS * 60;
  const points: TargetPathPoint[] = [];

  for (let offsetMin = startOffsetMin; offsetMin <= endOffsetMin; offsetMin += STEP_MINUTES) {
    const timeMs = centerTimeMs + offsetMin * 60_000;
    const sampleDate = new Date(timeMs);
    let unitEq = unitPosition;
    if (solarBody && astroObs) {
      const eq = Equator(solarBody, sampleDate, astroObs, false, true);
      unitEq = raDecToUnitCartesian(eq.ra, eq.dec);
    }
    const qSky = computeSkyQuaternion(sampleDate, observer);
    const unitHorizontal = rotateVecByQuaternion(qSky, unitEq);
    points.push({
      unitHorizontal,
      timeMs,
      offsetHours: offsetMin / 60,
      aboveHorizon: unitHorizontal.y >= 0
    });
  }

  return points;
}

const WEEK_MS = 7 * 86_400_000;

/**
 * Samples the 1-year Solar Analemma figure-8 curve at the reference local clock time across 52 weeks.
 */
export function computeSolarAnalemmaPath(options: {
  readonly centerTimeMs: number;
  readonly observer: ObserverLocation;
}): readonly TargetPathPoint[] {
  const { centerTimeMs, observer } = options;
  const obs = toAstroObserver(observer);
  const points: TargetPathPoint[] = [];

  for (let week = 0; week <= 52; week += 1) {
    const timeMs = centerTimeMs + week * WEEK_MS;
    const sampleDate = new Date(timeMs);
    const eq = Equator(Body.Sun, sampleDate, obs, false, true);
    const unitEq = raDecToUnitCartesian(eq.ra, eq.dec);
    const qSky = computeSkyQuaternion(sampleDate, observer);
    const unitHorizontal = rotateVecByQuaternion(qSky, unitEq);
    points.push({
      unitHorizontal,
      timeMs,
      offsetHours: week === 0 ? 0 : (week % 4 === 0 ? week : 0.1),
      aboveHorizon: unitHorizontal.y >= 0
    });
  }

  return points;
}
