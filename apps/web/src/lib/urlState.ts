import type { ObserverLocation, SkyCultureMode } from "@skyra/astro-core";
import type { GridMode, GroundMode, HipsSurveyBand, HorizonProfile } from "@skyra/sky-engine";

export type DesktopHudLayout = "sidebar" | "dock";

export interface InitialViewPreferences {
  readonly observer: ObserverLocation;
  readonly locationLabel: string;
  readonly bortleClass: number;
  readonly nightMode: boolean;
  readonly desktopLayout: DesktopHudLayout;
  readonly labelsEnabled: boolean;
  readonly constellationsEnabled: boolean;
  readonly constellationArtEnabled: boolean;
  readonly atmosphereEnabled: boolean;
  readonly satellitesEnabled: boolean;
  readonly gridMode: GridMode;
  readonly skyCulture: SkyCultureMode;
  readonly horizonProfile: HorizonProfile;
  readonly groundMode: GroundMode;
  readonly hipsBand: HipsSurveyBand;
  readonly starMagOffset: number;
  readonly starBrightnessScale: number;
  readonly fovDeg?: number;
  readonly simulationTimeMs?: number;
  readonly targetName?: string;
}

export interface PersistedPreferences {
  readonly lat: number;
  readonly lon: number;
  readonly label: string;
  readonly bortle: number;
  readonly night: boolean;
  readonly desktopLayout?: DesktopHudLayout;
  readonly labels?: boolean;
  readonly constellations?: boolean;
  readonly constellationArt?: boolean;
  readonly atmosphere?: boolean;
  readonly satellites?: boolean;
  readonly gridMode?: GridMode;
  readonly skyCulture?: SkyCultureMode;
  readonly horizonProfile?: HorizonProfile;
  readonly groundMode?: GroundMode;
  readonly hipsBand?: HipsSurveyBand;
  readonly starMagOffset?: number;
  readonly starBrightnessScale?: number;
}

const VALID_GRID_MODES = new Set<GridMode>(["off", "altaz", "equatorial", "both"]);
const VALID_CULTURES = new Set<SkyCultureMode>(["western", "nakshatras", "chinese", "classical", "both"]);
const VALID_HORIZONS = new Set<HorizonProfile>(["rural", "mountain", "urban", "flat"]);
const VALID_GROUND_MODES = new Set<GroundMode>(["translucent", "solid", "off"]);
const VALID_HIPS_BANDS = new Set<HipsSurveyBand>(["dss", "halpha", "nir", "mellinger"]);
const VALID_DESKTOP_LAYOUTS = new Set<DesktopHudLayout>(["sidebar", "dock"]);

const STORAGE_KEY = "skyra.prefs.v1";
const DEFAULT_LOCATION: ObserverLocation = { latitudeDeg: 19.076, longitudeDeg: 72.8777 };

function parseFiniteInRange(raw: string | null, min: number, max: number): number | undefined {
  if (raw === null || raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

function readStoredPreferences(): PersistedPreferences | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedPreferences>;
    if (
      typeof parsed.lat !== "number" ||
      typeof parsed.lon !== "number" ||
      parsed.lat < -90 ||
      parsed.lat > 90 ||
      parsed.lon < -180 ||
      parsed.lon > 180
    ) {
      return null;
    }
    return {
      lat: parsed.lat,
      lon: parsed.lon,
      label:
        typeof parsed.label === "string" && parsed.label.trim()
          ? parsed.label.trim()
          : `${parsed.lat.toFixed(1)}°, ${parsed.lon.toFixed(1)}°`,
      bortle:
        typeof parsed.bortle === "number" && parsed.bortle >= 1 && parsed.bortle <= 9
          ? parsed.bortle
          : 2,
      night: parsed.night === true,
      ...(parsed.desktopLayout && VALID_DESKTOP_LAYOUTS.has(parsed.desktopLayout)
        ? { desktopLayout: parsed.desktopLayout }
        : {}),
      ...(typeof parsed.labels === "boolean" ? { labels: parsed.labels } : {}),
      ...(typeof parsed.constellations === "boolean" ? { constellations: parsed.constellations } : {}),
      ...(typeof parsed.constellationArt === "boolean" ? { constellationArt: parsed.constellationArt } : {}),
      ...(typeof parsed.atmosphere === "boolean" ? { atmosphere: parsed.atmosphere } : {}),
      ...(typeof parsed.satellites === "boolean" ? { satellites: parsed.satellites } : {}),
      ...(parsed.gridMode && VALID_GRID_MODES.has(parsed.gridMode) ? { gridMode: parsed.gridMode } : {}),
      ...(parsed.skyCulture && VALID_CULTURES.has(parsed.skyCulture) ? { skyCulture: parsed.skyCulture } : {}),
      ...(parsed.horizonProfile && VALID_HORIZONS.has(parsed.horizonProfile) ? { horizonProfile: parsed.horizonProfile } : {}),
      ...(parsed.groundMode && VALID_GROUND_MODES.has(parsed.groundMode) ? { groundMode: parsed.groundMode } : {}),
      ...(parsed.hipsBand && VALID_HIPS_BANDS.has(parsed.hipsBand) ? { hipsBand: parsed.hipsBand } : {}),
      ...(typeof parsed.starMagOffset === "number" &&
      parsed.starMagOffset >= -3.0 &&
      parsed.starMagOffset <= 4.0
        ? { starMagOffset: parsed.starMagOffset }
        : {}),
      ...(typeof parsed.starBrightnessScale === "number" &&
      parsed.starBrightnessScale >= 0.6 &&
      parsed.starBrightnessScale <= 1.6
        ? { starBrightnessScale: parsed.starBrightnessScale }
        : {})
    };
  } catch {
    return null;
  }
}

export function saveViewPreferences(prefs: PersistedPreferences): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private browsing errors cleanly.
  }
}

export function loadInitialViewPreferences(): InitialViewPreferences {
  const stored = typeof window !== "undefined" ? readStoredPreferences() : null;
  const params =
    typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();

  const urlLat = parseFiniteInRange(params.get("lat"), -90, 90);
  const urlLon = parseFiniteInRange(params.get("lon"), -180, 180);
  const observer: ObserverLocation =
    urlLat !== undefined && urlLon !== undefined
      ? { latitudeDeg: urlLat, longitudeDeg: urlLon }
      : stored
        ? { latitudeDeg: stored.lat, longitudeDeg: stored.lon }
        : DEFAULT_LOCATION;

  const urlLabel = params.get("label")?.trim();
  const locationLabel =
    urlLabel && urlLabel.length > 0
      ? urlLabel
      : urlLat !== undefined && urlLon !== undefined
        ? `${urlLat.toFixed(1)}°, ${urlLon.toFixed(1)}°`
        : stored
          ? stored.label
          : "Mumbai";

  const urlBortle = parseFiniteInRange(params.get("bortle"), 1, 9);
  const bortleClass = urlBortle ?? stored?.bortle ?? 8;

  const urlNight = params.get("night");
  const nightMode =
    urlNight !== null ? urlNight === "1" || urlNight === "true" : (stored?.night ?? false);

  const fovDeg = parseFiniteInRange(params.get("fov"), 0.05, 110);
  const rawTime = params.get("time")?.trim();
  let simulationTimeMs: number | undefined;
  if (rawTime) {
    const asNumber = Number(rawTime);
    const parsedTime = Number.isFinite(asNumber) ? asNumber : Date.parse(rawTime);
    if (Number.isFinite(parsedTime)) simulationTimeMs = parsedTime;
  }

  const targetName = params.get("target")?.trim() || undefined;

  return {
    observer,
    locationLabel,
    bortleClass,
    nightMode,
    desktopLayout: stored?.desktopLayout ?? "sidebar",
    labelsEnabled: stored?.labels ?? true,
    constellationsEnabled: stored?.constellations ?? true,
    constellationArtEnabled: stored?.constellationArt ?? false,
    atmosphereEnabled: stored?.atmosphere ?? true,
    satellitesEnabled: stored?.satellites ?? true,
    gridMode: stored?.gridMode ?? "off",
    skyCulture: stored?.skyCulture ?? "western",
    horizonProfile: stored?.horizonProfile ?? "rural",
    groundMode: stored?.groundMode ?? "translucent",
    hipsBand: stored?.hipsBand ?? "dss",
    starMagOffset: stored?.starMagOffset ?? 0,
    starBrightnessScale: stored?.starBrightnessScale ?? 1,
    ...(fovDeg !== undefined ? { fovDeg } : {}),
    ...(simulationTimeMs !== undefined ? { simulationTimeMs } : {}),
    ...(targetName ? { targetName } : {})
  };
}

export function buildShareUrl(state: {
  readonly observer: ObserverLocation;
  readonly locationLabel: string;
  readonly bortleClass: number;
  readonly fovDeg: number;
  readonly nightMode: boolean;
  readonly targetName?: string;
}): string {
  const params = new URLSearchParams();
  params.set("lat", state.observer.latitudeDeg.toFixed(4));
  params.set("lon", state.observer.longitudeDeg.toFixed(4));
  params.set("label", state.locationLabel);
  params.set("bortle", String(state.bortleClass));
  params.set("fov", state.fovDeg.toFixed(1));
  if (state.nightMode) params.set("night", "1");
  if (state.targetName) params.set("target", state.targetName);
  return `${window.location.origin}${window.location.pathname}?${params.toString()}`;
}
