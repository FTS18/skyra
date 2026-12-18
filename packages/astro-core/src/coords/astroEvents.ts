import {
  Body,
  EclipseKind,
  Equator,
  GeoVector,
  Horizon,
  Observer,
  SearchGlobalSolarEclipse,
  SearchLocalSolarEclipse,
  SearchLunarEclipse,
  SearchMoonQuarter,
  SearchRelativeLongitude
} from "astronomy-engine";
import { twoline2satrec } from "satellite.js";
import { findNextPass, propagateSatelliteAt, type TleRecord } from "../satellites/tleParser.ts";
import type { ObserverLocation } from "./skyTransforms.ts";

export interface UpcomingAstroEvent {
  readonly id: string;
  readonly title: string;
  readonly category: "eclipse" | "moon" | "planet" | "conjunction" | "flare";
  readonly detail: string;
  readonly peakTimeMs: number;
  readonly focusTargetId: string;
  readonly contactTimeline?: string;
  readonly visibleLocally?: boolean;
}

const QUARTER_LABELS = ["New Moon", "First Quarter", "Full Moon", "Last Quarter"] as const;

const OPPOSITION_BODIES: readonly { readonly id: string; readonly name: string; readonly body: Body }[] = [
  { id: "mars", name: "Mars", body: Body.Mars },
  { id: "jupiter", name: "Jupiter", body: Body.Jupiter },
  { id: "saturn", name: "Saturn", body: Body.Saturn }
];

const CONJUNCTION_PLANETS: readonly { readonly id: string; readonly name: string; readonly body: Body }[] = [
  { id: "venus", name: "Venus", body: Body.Venus },
  { id: "mars", name: "Mars", body: Body.Mars },
  { id: "jupiter", name: "Jupiter", body: Body.Jupiter },
  { id: "saturn", name: "Saturn", body: Body.Saturn }
];

function formatUtcHm(date: Date): string {
  return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function angularSeparationDeg(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): number {
  const la = Math.hypot(a.x, a.y, a.z) || 1;
  const lb = Math.hypot(b.x, b.y, b.z) || 1;
  const dot = (a.x * b.x + a.y * b.y + a.z * b.z) / (la * lb);
  return (Math.acos(Math.max(-1, Math.min(1, dot))) * 180) / Math.PI;
}

export function getUpcomingConjunctions(fromDate: Date, daysAhead = 30): readonly UpcomingAstroEvent[] {
  const results: UpcomingAstroEvent[] = [];
  const startMs = fromDate.getTime();
  const stepMs = 6 * 3_600_000;
  const steps = Math.floor((daysAhead * 86_400_000) / stepMs);

  for (const planet of CONJUNCTION_PLANETS) {
    let bestSep = 999;
    let bestMs = 0;
    for (let i = 0; i <= steps; i += 1) {
      const tMs = startMs + i * stepMs;
      const d = new Date(tMs);
      const sep = angularSeparationDeg(GeoVector(Body.Moon, d, false), GeoVector(planet.body, d, false));
      if (sep < bestSep) {
        bestSep = sep;
        bestMs = tMs;
      }
    }
    if (bestSep <= 7.5 && bestMs > startMs) {
      results.push({
        id: `conj-moon-${planet.id}-${String(Math.round(bestMs / 3_600_000))}`,
        title: `Moon - ${planet.name} Conjunction`,
        category: "conjunction",
        detail: `Closest separation ${bestSep.toFixed(1)}°`,
        peakTimeMs: bestMs,
        focusTargetId: planet.id
      });
    }
  }
  return results;
}

export function getUpcomingSunlitFlares(
  tles: readonly TleRecord[],
  fromDate: Date,
  observer: ObserverLocation
): readonly UpcomingAstroEvent[] {
  const flares: UpcomingAstroEvent[] = [];
  const astroObs = new Observer(
    observer.latitudeDeg,
    observer.longitudeDeg,
    observer.elevationMeters ?? 0
  );
  const seenKeys = new Set<string>();
  for (const tle of tles.filter((t) => t.category === "station" || t.category === "visual").slice(0, 12)) {
    const pass = findNextPass(tle, fromDate, observer, 48, 22);
    if (!pass) continue;
    const peakDate = new Date(pass.peakTimeMs);
    const sunEq = Equator(Body.Sun, peakDate, astroObs, true, true);
    const sunHor = Horizon(peakDate, astroObs, sunEq.ra, sunEq.dec, "normal");
    if (sunHor.altitude > -6) continue;
    const satrec = twoline2satrec(tle.line1, tle.line2);
    const state = propagateSatelliteAt(satrec, peakDate, observer);
    if (!state || !state.isSunlit) continue;
    const clusterKey = `${String(Math.round(pass.peakTimeMs / 300_000))}-${String(Math.round(pass.maxAltitudeDeg / 4))}`;
    if (seenKeys.has(clusterKey)) continue;
    seenKeys.add(clusterKey);
    flares.push({
      id: `flare-${String(tle.noradId)}-${String(pass.peakTimeMs)}`,
      title: `Sunlit Pass: ${tle.name}`,
      category: "flare",
      detail: `Max ${pass.maxAltitudeDeg.toFixed(0)}° alt · Dark-sky sunlit pass`,
      contactTimeline: `Peak ${formatUtcHm(peakDate)}`,
      peakTimeMs: pass.peakTimeMs,
      focusTargetId: `sat-${String(tle.noradId)}`
    });
  }
  return flares.slice(0, 3);
}

export function getUpcomingAstroEvents(
  fromDate: Date,
  observer?: ObserverLocation,
  tleRecords: readonly TleRecord[] = []
): readonly UpcomingAstroEvent[] {
  const events: UpcomingAstroEvent[] = [];

  try {
    const mq1 = SearchMoonQuarter(fromDate);
    events.push({
      id: `mq-${String(mq1.quarter)}-${String(mq1.time.date.getTime())}`,
      title: QUARTER_LABELS[mq1.quarter] ?? "Moon Phase",
      category: "moon",
      detail: "Exact lunar illumination phase",
      peakTimeMs: mq1.time.date.getTime(),
      focusTargetId: "moon"
    });
  } catch {
    // Skip unavailable moon quarter search.
  }

  try {
    const lunar = SearchLunarEclipse(fromDate);
    const isPenumbral = lunar.kind === EclipseKind.Penumbral;
    const semiMin = Math.round(isPenumbral ? lunar.sd_penum : lunar.sd_partial);
    let visibleLocally: boolean | undefined;
    let visPrefix = "";
    if (observer) {
      const astroObs = new Observer(
        observer.latitudeDeg,
        observer.longitudeDeg,
        observer.elevationMeters ?? 0
      );
      const peakMoonEq = Equator(Body.Moon, lunar.peak.date, astroObs, true, true);
      const peakMoonHor = Horizon(lunar.peak.date, astroObs, peakMoonEq.ra, peakMoonEq.dec, "normal");
      visibleLocally = peakMoonHor.altitude > -0.5;
      visPrefix = visibleLocally ? "Visible here · " : "Not visible here · ";
    }
    const detail = isPenumbral
      ? `${visPrefix}Penumbral · Semi-duration ${String(semiMin)} min`
      : `${visPrefix}Obscuration ${String(Math.round(lunar.obscuration * 100))}% · ${String(semiMin)} min`;
    events.push({
      id: `le-${String(lunar.peak.date.getTime())}`,
      title: `${lunar.kind.charAt(0).toUpperCase()}${lunar.kind.slice(1)} Lunar Eclipse`,
      category: "eclipse",
      detail,
      peakTimeMs: lunar.peak.date.getTime(),
      focusTargetId: "moon",
      ...(visibleLocally !== undefined ? { visibleLocally } : {})
    });
  } catch {
    // Skip unavailable lunar eclipse search.
  }

  if (observer) {
    try {
      const astroObs = new Observer(
        observer.latitudeDeg,
        observer.longitudeDeg,
        observer.elevationMeters ?? 0
      );
      const localSolar = SearchLocalSolarEclipse(fromDate, astroObs);
      const c1 = formatUtcHm(localSolar.partial_begin.time.date);
      const maxHm = formatUtcHm(localSolar.peak.time.date);
      const c4 = formatUtcHm(localSolar.partial_end.time.date);
      const maxAlt = Math.round(localSolar.peak.altitude);
      const obscPct = Math.round(localSolar.obscuration * 100);
      events.push({
        id: `se-local-${String(localSolar.peak.time.date.getTime())}`,
        title: `${localSolar.kind.charAt(0).toUpperCase()}${localSolar.kind.slice(1)} Solar Eclipse`,
        category: "eclipse",
        detail: `Visible here · ${String(obscPct)}% covered · Alt ${String(maxAlt)}°`,
        contactTimeline: `C1 ${c1} · Max ${maxHm} · C4 ${c4}`,
        peakTimeMs: localSolar.peak.time.date.getTime(),
        focusTargetId: "sun",
        visibleLocally: maxAlt > 0
      });
    } catch {
      // Skip unavailable local solar eclipse.
    }

    events.push(...getUpcomingConjunctions(fromDate, 28));
    if (tleRecords.length > 0) {
      events.push(...getUpcomingSunlitFlares(tleRecords, fromDate, observer));
    }
  } else {
    try {
      const solar = SearchGlobalSolarEclipse(fromDate);
      const lat = solar.latitude !== undefined ? solar.latitude.toFixed(1) : "0.0";
      const lon = solar.longitude !== undefined ? solar.longitude.toFixed(1) : "0.0";
      events.push({
        id: `se-${String(solar.peak.date.getTime())}`,
        title: `${solar.kind.charAt(0).toUpperCase()}${solar.kind.slice(1)} Solar Eclipse`,
        category: "eclipse",
        detail: `Peak near ${lat}°, ${lon}°`,
        peakTimeMs: solar.peak.date.getTime(),
        focusTargetId: "sun"
      });
    } catch {
      // Skip unavailable solar eclipse search.
    }
    events.push(...getUpcomingConjunctions(fromDate, 28));
  }

  for (const item of OPPOSITION_BODIES) {
    try {
      const opp = SearchRelativeLongitude(item.body, 0, fromDate);
      events.push({
        id: `opp-${item.id}`,
        title: `${item.name} Opposition`,
        category: "planet",
        detail: "Peak annual brightness & all-night visibility",
        peakTimeMs: opp.date.getTime(),
        focusTargetId: item.id
      });
    } catch {
      // Skip unavailable opposition search.
    }
  }

  events.sort((a, b) => a.peakTimeMs - b.peakTimeMs);
  return events.slice(0, 8);
}
