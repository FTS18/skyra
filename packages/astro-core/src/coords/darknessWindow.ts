import { Body, Equator, Horizon, SearchAltitude } from "astronomy-engine";
import { toAstroObserver, type ObserverLocation } from "./skyTransforms.ts";
import type { NightAltitudeSample } from "./mountAlignment.ts";

export interface NightDarknessWindow {
  readonly startMs: number;
  readonly endMs: number;
}

export interface NightDarknessSummary {
  readonly windowStartMs: number;
  readonly windowEndMs: number;
  readonly sunsetMs: number | null;
  readonly civilDuskMs: number | null;
  readonly nauticalDuskMs: number | null;
  readonly astroDarkStartMs: number | null;
  readonly astroDarkEndMs: number | null;
  readonly nauticalDawnMs: number | null;
  readonly civilDawnMs: number | null;
  readonly sunriseMs: number | null;
  readonly astroDarkMinutes: number;
  readonly moonlessDarkMinutes: number;
  readonly moonlessWindows: readonly NightDarknessWindow[];
  readonly isPolarDay: boolean;
  readonly isPolarNight: boolean;
}

export interface TargetImagingWindow {
  readonly startMs: number;
  readonly endMs: number;
  readonly durationMinutes: number;
  readonly thresholdDeg: number;
  readonly peakAltDeg: number;
  readonly activeNow: boolean;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function searchSunAlt(
  obs: ReturnType<typeof toAstroObserver>,
  altitudeDeg: number,
  direction: 1 | -1,
  startMs: number,
  limitDays: number
): number | null {
  const res = SearchAltitude(Body.Sun, obs, direction, new Date(startMs), limitDays, altitudeDeg);
  return res ? res.date.getTime() : null;
}

/**
 * Computes sunset/twilight/sunrise milestones and moonless astronomical dark windows for the active observing night.
 */
export function computeNightDarknessSummary(
  observer: ObserverLocation,
  referenceTimeMs: number
): NightDarknessSummary {
  const obs = toAstroObserver(observer);

  // Determine whether referenceTimeMs is currently nighttime or daytime:
  // If the next sunrise (-0.833°) comes before the next sunset (-0.833°), we are inside tonight's session already.
  const nextSunrise = searchSunAlt(obs, -0.833, 1, referenceTimeMs, 1.5);
  const nextSunset = searchSunAlt(obs, -0.833, -1, referenceTimeMs, 1.5);

  let windowStartMs: number | null = null;
  let windowEndMs: number | null = null;

  if (nextSunrise !== null && (nextSunset === null || nextSunrise < nextSunset)) {
    windowStartMs = searchSunAlt(obs, -0.833, -1, nextSunrise - DAY_MS, 1.1);
    windowEndMs = nextSunrise;
  } else if (nextSunset !== null) {
    windowStartMs = nextSunset;
    windowEndMs = searchSunAlt(obs, -0.833, 1, nextSunset + 600_000, 1.2);
  }

  if (windowStartMs === null || windowEndMs === null || windowEndMs <= windowStartMs) {
    const startFallback = referenceTimeMs - 4 * HOUR_MS;
    const endFallback = referenceTimeMs + 8 * HOUR_MS;
    const sunEq = Equator(Body.Sun, new Date(referenceTimeMs), obs, true, true);
    const sunHor = Horizon(new Date(referenceTimeMs), obs, sunEq.ra, sunEq.dec, "normal");
    const isPolarNight = sunHor.altitude < -0.833;
    return {
      windowStartMs: startFallback,
      windowEndMs: endFallback,
      sunsetMs: null,
      civilDuskMs: null,
      nauticalDuskMs: null,
      astroDarkStartMs: isPolarNight ? startFallback : null,
      astroDarkEndMs: isPolarNight ? endFallback : null,
      nauticalDawnMs: null,
      civilDawnMs: null,
      sunriseMs: null,
      astroDarkMinutes: isPolarNight ? 720 : 0,
      moonlessDarkMinutes: 0,
      moonlessWindows: [],
      isPolarDay: !isPolarNight,
      isPolarNight
    };
  }

  const spanDays = Math.max(0.6, (windowEndMs - windowStartMs) / DAY_MS + 0.08);
  const searchBegin = windowStartMs - 1_800_000;

  const civilDuskMs = searchSunAlt(obs, -6, -1, searchBegin, spanDays);
  const nauticalDuskMs = searchSunAlt(obs, -12, -1, searchBegin, spanDays);
  const astroDarkStartMs = searchSunAlt(obs, -18, -1, searchBegin, spanDays);

  const astroDarkEndMs = searchSunAlt(obs, -18, 1, searchBegin, spanDays);
  const nauticalDawnMs = searchSunAlt(obs, -12, 1, searchBegin, spanDays);
  const civilDawnMs = searchSunAlt(obs, -6, 1, searchBegin, spanDays);

  const astroDarkMinutes =
    astroDarkStartMs !== null && astroDarkEndMs !== null && astroDarkEndMs > astroDarkStartMs
      ? Math.round((astroDarkEndMs - astroDarkStartMs) / 60_000)
      : 0;

  const moonlessWindows: NightDarknessWindow[] = [];
  let moonlessDarkMinutes = 0;

  if (astroDarkStartMs !== null && astroDarkEndMs !== null && astroDarkEndMs > astroDarkStartMs) {
    const stepMs = 10 * 60_000;
    let activeStart: number | null = null;
    for (let t = astroDarkStartMs; t <= astroDarkEndMs; t += stepMs) {
      const sampleDate = new Date(t);
      const moonEq = Equator(Body.Moon, sampleDate, obs, true, true);
      const moonHor = Horizon(sampleDate, obs, moonEq.ra, moonEq.dec, "normal");
      const moonBelow = moonHor.altitude <= 0;
      if (moonBelow) {
        if (activeStart === null) {
          activeStart = t;
        }
      } else if (activeStart !== null) {
        const endT = Math.min(t, astroDarkEndMs);
        moonlessWindows.push({ startMs: activeStart, endMs: endT });
        moonlessDarkMinutes += Math.round((endT - activeStart) / 60_000);
        activeStart = null;
      }
    }
    if (activeStart !== null) {
      moonlessWindows.push({ startMs: activeStart, endMs: astroDarkEndMs });
      moonlessDarkMinutes += Math.round((astroDarkEndMs - activeStart) / 60_000);
    }
  }

  return {
    windowStartMs,
    windowEndMs,
    sunsetMs: windowStartMs,
    civilDuskMs,
    nauticalDuskMs,
    astroDarkStartMs,
    astroDarkEndMs,
    nauticalDawnMs,
    civilDawnMs,
    sunriseMs: windowEndMs,
    astroDarkMinutes,
    moonlessDarkMinutes,
    moonlessWindows,
    isPolarDay: false,
    isPolarNight: false
  };
}

/**
 * Estimates optimal target imaging window (above thresholdDeg, intersected with astronomical darkness when available).
 */
export function computeTargetImagingWindow(
  nightCurve: readonly NightAltitudeSample[],
  darkness: NightDarknessSummary | null,
  thresholdDeg = 30
): TargetImagingWindow | null {
  if (nightCurve.length < 2) return null;
  const peakAltDeg = Math.max(...nightCurve.map((p) => p.altitudeDeg));
  if (peakAltDeg < 0) return null;

  const effectiveThreshold = peakAltDeg >= thresholdDeg ? thresholdDeg : 10;
  const darkStart = darkness?.astroDarkStartMs ?? -Infinity;
  const darkEnd = darkness?.astroDarkEndMs ?? Infinity;

  let bestStart: number | null = null;
  let bestEnd: number | null = null;
  let bestDuration = 0;

  let curStart: number | null = null;
  let prevTime = nightCurve[0]?.timeMs ?? 0;

  for (const pt of nightCurve) {
    const inDark = !darkness || darkness.astroDarkMinutes === 0 || (pt.timeMs >= darkStart && pt.timeMs <= darkEnd);
    const eligible = pt.altitudeDeg >= effectiveThreshold && inDark;
    if (eligible) {
      if (curStart === null) {
        curStart = pt.timeMs;
      }
      prevTime = pt.timeMs;
    } else if (curStart !== null) {
      const dur = prevTime - curStart;
      if (dur >= bestDuration) {
        bestDuration = dur;
        bestStart = curStart;
        bestEnd = prevTime;
      }
      curStart = null;
    }
  }

  if (curStart !== null) {
    const dur = prevTime - curStart;
    if (dur >= bestDuration) {
      bestDuration = dur;
      bestStart = curStart;
      bestEnd = prevTime;
    }
  }

  if (bestStart === null || bestEnd === null || bestDuration <= 0) return null;

  const nowMs = nightCurve[0]?.timeMs ?? 0;
  return {
    startMs: bestStart,
    endMs: bestEnd,
    durationMinutes: Math.round(bestDuration / 60_000),
    thresholdDeg: effectiveThreshold,
    peakAltDeg,
    activeNow: nowMs >= bestStart && nowMs <= bestEnd
  };
}
