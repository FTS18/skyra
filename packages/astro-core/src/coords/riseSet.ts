import { localSiderealTimeHours, type ObserverLocation } from "./skyTransforms.ts";

export type VisibilitySchedule =
  | {
      readonly status: "rises_and_sets";
      readonly riseTimeMs: number;
      readonly transitTimeMs: number;
      readonly setTimeMs: number;
    }
  | {
      readonly status: "circumpolar";
      readonly transitTimeMs: number;
    }
  | {
      readonly status: "never_rises";
    };

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_HOURS = 12 / Math.PI;
const SOLAR_TO_SIDEREAL = 1.00273790935;
const HOURS_TO_MS = 3_600_000;

function nextSolarMsFromLstDelta(
  nowMs: number,
  currentLstHours: number,
  targetLstHours: number
): number {
  const siderealDeltaHours = ((targetLstHours - currentLstHours) % 24 + 24) % 24;
  const solarHours = siderealDeltaHours / SOLAR_TO_SIDEREAL;
  return nowMs + solarHours * HOURS_TO_MS;
}

export function computeVisibilitySchedule(
  raHours: number,
  decDeg: number,
  location: ObserverLocation,
  date: Date
): VisibilitySchedule {
  const nowMs = date.getTime();
  const lstNow = localSiderealTimeHours(date, location.longitudeDeg);
  const transitTimeMs = nextSolarMsFromLstDelta(nowMs, lstNow, raHours);

  const latRad = location.latitudeDeg * DEG_TO_RAD;
  const decRad = decDeg * DEG_TO_RAD;
  const cosH0 = -Math.tan(latRad) * Math.tan(decRad);

  if (cosH0 <= -1) {
    return { status: "circumpolar", transitTimeMs };
  }
  if (cosH0 >= 1) {
    return { status: "never_rises" };
  }

  const h0Hours = Math.acos(cosH0) * RAD_TO_HOURS;
  const lstRise = ((raHours - h0Hours) % 24 + 24) % 24;
  const lstSet = (raHours + h0Hours) % 24;

  return {
    status: "rises_and_sets",
    riseTimeMs: nextSolarMsFromLstDelta(nowMs, lstNow, lstRise),
    transitTimeMs,
    setTimeMs: nextSolarMsFromLstDelta(nowMs, lstNow, lstSet)
  };
}
