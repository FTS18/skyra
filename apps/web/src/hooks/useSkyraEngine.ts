import {
  ABHIJIT_NAKSHATRA,
  applyAtmosphericRefractionDeg,
  buildAstroSummary,
  computeMeridianCountdown,
  computeMoonSeparationDeg,
  computeNightAltitudeCurve,
  computeNightDarknessSummary,
  computePolarScopeAlignment,
  computeSkyQuaternion,
  computeTargetImagingWindow,
  computeVisibilitySchedule,
  decodeStarCatalog,
  expandConstellationCode,
  findNextPass,
  formatDsoType,
  getDsoFilterRecommendation,
  getUpcomingAstroEvents,
  INDIAN_NAKSHATRAS,
  isIndianSpacecraft,
  isMeteorShowerActive,
  localSiderealTimeHours,
  METEOR_SHOWERS,
  rotateVecByQuaternion,
  spectralColorHex,
  unitCartesianToHorizontal,
  unitCartesianToRaDec,
  type CameraProjectionModel,
  type CartesianVec3,
  type CustomTargetEntry,
  type DecodedStarCatalog,
  type FramingConfig,
  type MeridianCountdown,
  type NightAltitudeSample,
  type NightDarknessSummary,
  type ObserverLocation,
  type OverlayConstellationInput,
  type OverlayDsoInput,
  type PolarScopeAlignment,
  type QuaternionTuple,
  type SkyCultureMode,
  type StarMetadataEntry,
  type TargetImagingWindow,
  type TleRecord,
  type UpcomingAstroEvent,
  type VisibilitySchedule
} from "@skyra/astro-core";
import {
  SkyraEngine,
  type AtlasPlateFootprint,
  type ConstellationCatalogItem,
  type DsoCatalogItem,
  type EngineTelemetry,
  type GridMode,
  type GroundMode,
  type HipsSurveyBand,
  type HorizonProfile,
  type NamedStarEntry,
  type OffscreenTargetGuide,
  type PhotoOverlayRenderOptions,
  type SelectedSkyObject,
  type SkyViewMode
} from "@skyra/sky-engine";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  CONSTELLATION_ALIASES,
  findDsoAlias,
  PLANET_ALIASES,
  STAR_ALIASES
} from "../features/sky-hud/searchAliases.ts";
import {
  customEntriesToDsoItems,
  importAndMergeCustomCatalog,
  loadStoredCustomCatalog,
  saveStoredCustomCatalog
} from "../lib/customCatalogStorage.ts";
import {
  fetchLatestComets,
  fetchLatestTles,
  getInitialCachedComets,
  getInitialCachedTlesWithMeta,
  type EphemerisSourceKind
} from "../lib/ephemerisSync.ts";

export type EngineLoadState =
  | { readonly status: "loading" }
  | { readonly status: "ready" }
  | { readonly status: "error"; readonly message: string };

export interface TleSyncStatus {
  readonly updatedAtMs: number | null;
  readonly source: EphemerisSourceKind;
  readonly count: number;
}

export interface UpcomingStationPass {
  readonly noradId: number;
  readonly name: string;
  readonly peakTimeMs: number;
  readonly maxAltitudeDeg: number;
  readonly isIsro?: boolean;
}

export interface SearchableTarget {
  readonly id: string;
  readonly rawNumericId?: number;
  readonly noradId?: number;
  readonly name: string;
  readonly subtitle?: string;
  readonly searchHint?: string;
  readonly kind: "planet" | "dso" | "star" | "constellation" | "comet" | "meteor" | "satellite";
  readonly magnitude: number;
  readonly unitPosition: { readonly x: number; readonly y: number; readonly z: number };
  readonly altitudeDeg?: number;
  readonly dsoType?: string;
  readonly dim?: string;
  readonly cometDistanceAu?: number;
  readonly cometPeriodYears?: number;
  readonly meteorZhr?: number;
  readonly meteorPeak?: string;
  readonly meteorVelocityKmS?: number;
}

export interface EnrichedSelection {
  readonly target: SelectedSkyObject;
  readonly summary: string;
  readonly colorHex: string;
  readonly constellationName?: string;
  readonly spectralType?: string;
  readonly distanceLy?: number;
  readonly absMag?: number;
  readonly luminositySolar?: number;
  readonly hdId?: number;
  readonly variableDesignation?: string;
  readonly dsoTypeLabel?: string;
  readonly filterRecommendation?: string;
  readonly angularSize?: string;
  readonly imagingWindow?: TargetImagingWindow | null;
  readonly cometDistanceAu?: number;
  readonly cometPeriodYears?: number;
  readonly meteorZhr?: number;
  readonly meteorPeak?: string;
  readonly meteorVelocityKmS?: number;
  readonly noradId?: number;
  readonly orbitHeightKm?: number;
  readonly speedKmS?: number;
  readonly rangeKm?: number;
  readonly isSunlit?: boolean;
  readonly satelliteCategory?: string;
  readonly moonSeparationDeg?: number;
  readonly meridian: MeridianCountdown;
  readonly nightCurve: readonly NightAltitudeSample[];
  readonly schedule: VisibilitySchedule;
}

const BASE_CATALOG_URL = "./data/stars_base.bin";
const NAMES_URL = "./data/stars_names.json";
const META_URL = "./data/stars_meta.json";
const CONSTELLATIONS_URL = "./data/constellations.json";
const DSOS_URL = "./data/dsos.json";
const DEFAULT_OBSERVER: ObserverLocation = { latitudeDeg: 19.076, longitudeDeg: 72.8777 };

function buildSatelliteSearchables(records: readonly TleRecord[]): SearchableTarget[] {
  return records
    .filter((r) => r.category === "station" || r.category === "visual" || isIndianSpacecraft(r.name))
    .slice(0, 75)
    .map((r) => {
      const isro = isIndianSpacecraft(r.name);
      return {
        id: `sat-${String(r.noradId)}`,
        noradId: r.noradId,
        name: r.name,
        subtitle: isro
          ? "ISRO Spacecraft"
          : r.category === "station"
            ? "Space Station"
            : "Artificial Satellite",
        searchHint: `NORAD ${String(r.noradId)} Satellite ${isro ? "ISRO India Indian" : ""}`.trim(),
        kind: "satellite" as const,
        magnitude: r.category === "station" ? -1.8 : 2.5,
        unitPosition: { x: 0, y: 1, z: 0 }
      };
    });
}

const INITIAL_TELEMETRY: EngineTelemetry = {
  fps: 0,
  starCount: 0,
  altitudeDeg: 20,
  azimuthDeg: 0,
  centerRaHours: 0,
  centerDecDeg: 0,
  fovDeg: 70,
  simulationTimeMs: Date.now(),
  lstHours: 0,
  isDaylight: false
};

async function fetchJsonSafe<T>(
  url: string,
  signal: AbortSignal,
  fallback: T,
  onFailure?: () => void
): Promise<T> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) {
      onFailure?.();
      return fallback;
    }
    const data: unknown = await res.json();
    return data as T;
  } catch {
    if (!signal.aborted) onFailure?.();
    return fallback;
  }
}

function buildNamedStars(
  catalog: DecodedStarCatalog,
  namesMap: Record<string, string>
): { readonly searchable: SearchableTarget[]; readonly entries: NamedStarEntry[] } {
  const searchable: SearchableTarget[] = [];
  const entries: NamedStarEntry[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < catalog.count; i += 1) {
    const id = catalog.ids[i];
    if (id === undefined) continue;
    const name = namesMap[String(id)];
    if (!name) continue;
    const base = i * 3;
    const unitPosition = {
      x: catalog.positions[base] ?? 0,
      y: catalog.positions[base + 1] ?? 0,
      z: catalog.positions[base + 2] ?? 0
    };
    const magnitude = catalog.magnitudes[i] ?? 0;

    if (!seen.has(name)) {
      seen.add(name);
      const starAlias = STAR_ALIASES[name] ?? "";
      searchable.push({
        id: `star-${String(id)}`,
        rawNumericId: id,
        name,
        subtitle: "Star",
        searchHint: [id < 2_000_000 ? `HIP ${String(id)}` : "", starAlias].filter(Boolean).join(" "),
        kind: "star",
        magnitude,
        unitPosition
      });
    }
    entries.push({ id, name, magnitude, unitPosition });
  }

  searchable.sort((a, b) => a.magnitude - b.magnitude);
  return { searchable, entries };
}

export interface UseSkyraEngineInitialConfig {
  readonly initialObserver?: ObserverLocation;
  readonly initialFovDeg?: number;
  readonly initialTimeMs?: number;
}

export function useSkyraEngine(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  labelCanvasRef: RefObject<HTMLCanvasElement | null>,
  initialConfig?: UseSkyraEngineInitialConfig
) {
  const engineRef = useRef<SkyraEngine | null>(null);
  const observerRef = useRef<ObserverLocation>(initialConfig?.initialObserver ?? DEFAULT_OBSERVER);
  const tleRecordsRef = useRef<readonly TleRecord[]>([]);
  const baseDsosRef = useRef<readonly DsoCatalogItem[]>([]);
  const simTimeRef = useRef<number>(initialConfig?.initialTimeMs ?? Date.now());
  const calibrateHandlerRef = useRef<((deltaAzDeg: number) => void) | null>(null);
  const atmosphereActiveRef = useRef(true);
  const initialFovRef = useRef<number | undefined>(initialConfig?.initialFovDeg);
  const initialTimeRef = useRef<number | undefined>(initialConfig?.initialTimeMs);
  const [loadState, setLoadState] = useState<EngineLoadState>({ status: "loading" });
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null);
  const [tleStatus, setTleStatus] = useState<TleSyncStatus>(() => {
    const initial = getInitialCachedTlesWithMeta();
    return {
      updatedAtMs: initial.updatedAtMs,
      source: initial.source,
      count: initial.data.length
    };
  });
  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);
  const [catalogSearchables, setCatalogSearchables] = useState<readonly SearchableTarget[]>([]);
  const [customCatalogEntries, setCustomCatalogEntries] = useState<readonly CustomTargetEntry[]>(() =>
    loadStoredCustomCatalog()
  );
  const customCatalogRef = useRef<readonly CustomTargetEntry[]>(customCatalogEntries);
  customCatalogRef.current = customCatalogEntries;
  const [satelliteSearchables, setSatelliteSearchables] = useState<readonly SearchableTarget[]>([]);
  const [starMetaMap, setStarMetaMap] = useState<Record<string, StarMetadataEntry>>({});
  const [selectedObject, setSelectedObject] = useState<SelectedSkyObject | null>(null);
  const [offscreenGuide, setOffscreenGuide] = useState<OffscreenTargetGuide | null>(null);
  const [isTracking, setIsTracking] = useState(false);
  const [pathMode, setPathMode] = useState<"24h" | "analemma" | null>(null);
  const pathVisible = pathMode !== null;
  const [observerVersion, setObserverVersion] = useState(0);
  const [atmosphereVersion, setAtmosphereVersion] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const controller = new AbortController();
    const engine = new SkyraEngine({
      canvas,
      initialObserver: observerRef.current,
      ...(labelCanvasRef.current ? { labelCanvas: labelCanvasRef.current } : {}),
      onTelemetry: (next) => {
        simTimeRef.current = next.simulationTimeMs;
        setTelemetry(next);
      },
      onSelectObject: (hit) => {
        setSelectedObject(hit);
        if (!hit) {
          engine.setTrackedTarget(null);
          engine.setTrackedSatellite(null);
        }
      },
      onTrackingChange: setIsTracking,
      onOffscreenGuide: setOffscreenGuide,
      onCompassCalibrateDelta: (deltaAzDeg) => {
        calibrateHandlerRef.current?.(deltaAzDeg);
      }
    });
    engineRef.current = engine;
    const initialTles = getInitialCachedTlesWithMeta();
    tleRecordsRef.current = initialTles.data;
    engine.setTleRecords(initialTles.data);
    engine.setCometSeeds(getInitialCachedComets());
    setSatelliteSearchables(buildSatelliteSearchables(initialTles.data));
    setTleStatus({
      updatedAtMs: initialTles.updatedAtMs,
      source: initialTles.source,
      count: initialTles.data.length
    });
    if (initialTimeRef.current !== undefined) {
      engine.setTimeConfig({ simulationTimeMs: initialTimeRef.current });
    }
    if (initialFovRef.current !== undefined) {
      engine.setFovDeg(initialFovRef.current);
    }
    engine.start();

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      engine.resize(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(canvas);

    let failedCatalog = false;
    const markCatalogFailure = () => {
      failedCatalog = true;
    };

    void Promise.all([
      fetch(BASE_CATALOG_URL, { signal: controller.signal }).then(async (res) => {
        if (!res.ok) throw new Error(`Catalog fetch failed (${String(res.status)})`);
        return res.arrayBuffer();
      }),
      fetchJsonSafe<Record<string, string>>(NAMES_URL, controller.signal, {}),
      fetchJsonSafe<ConstellationCatalogItem[]>(CONSTELLATIONS_URL, controller.signal, [], markCatalogFailure),
      fetchJsonSafe<DsoCatalogItem[]>(DSOS_URL, controller.signal, [], markCatalogFailure)
    ])
      .then(([buffer, rawNames, constellations, dsos]) => {
        if (controller.signal.aborted) return;
        setCatalogWarning(
          failedCatalog
            ? "Constellation or deep-sky catalog failed to load — showing base stars only."
            : null
        );
        const catalog = decodeStarCatalog(buffer);
        const namesMap = typeof rawNames === "object" && !Array.isArray(rawNames) ? rawNames : {};
        const { searchable, entries } = buildNamedStars(catalog, namesMap);

        engine.setStarCatalog(catalog, entries);
        if (Array.isArray(constellations)) engine.setConstellations(constellations);
        if (Array.isArray(dsos)) {
          baseDsosRef.current = dsos;
          engine.setDsos([...dsos, ...customEntriesToDsoItems(customCatalogRef.current)]);
        }

        const dsoTargets: SearchableTarget[] = Array.isArray(dsos)
          ? dsos.map((d) => {
              const typeLabel = formatDsoType(d.dsoType);
              const alias = findDsoAlias(d.id, d.name);
              return {
                id: `dso-${d.id}`,
                name: d.name,
                subtitle: typeLabel,
                searchHint: [d.id, typeLabel, alias].filter(Boolean).join(" "),
                kind: "dso",
                magnitude: d.magnitude,
                unitPosition: d.unitPosition,
                dsoType: d.dsoType,
                ...(d.dim ? { dim: d.dim } : {})
              };
            })
          : [];

        const constellationTargets: SearchableTarget[] = Array.isArray(constellations)
          ? constellations.map((c, idx) => {
              const alias = CONSTELLATION_ALIASES[c.name] ?? "";
              return {
                id: `const-${c.id}-${String(idx)}`,
                name: c.name,
                subtitle: "Constellation",
                searchHint: ["Constellation", alias].filter(Boolean).join(" "),
                kind: "constellation",
                magnitude: 1.5,
                unitPosition: c.center
              };
            })
          : [];

        const nakshatraTargets: SearchableTarget[] = [...INDIAN_NAKSHATRAS, ABHIJIT_NAKSHATRA].map(
          (nak) => ({
            id: `nak-${nak.id}`,
            name: `${nak.name} (${nak.sanskrit})`,
            subtitle: `Nakshatra · ${nak.rashi}`,
            searchHint: `Nakshatra Vedic Indian ${nak.sanskrit} ${nak.groupLabel} ${nak.deity} ${nak.ruler}`,
            kind: "constellation",
            magnitude: 2.0,
            unitPosition: nak.center
          })
        );

        setCatalogSearchables([...searchable, ...dsoTargets, ...constellationTargets, ...nakshatraTargets]);
        setLoadState({ status: "ready" });

        void fetchJsonSafe<Record<string, StarMetadataEntry>>(META_URL, controller.signal, {}).then(
          (meta) => {
            if (!controller.signal.aborted && typeof meta === "object" && !Array.isArray(meta)) {
              setStarMetaMap(meta);
              setCatalogSearchables((prev) =>
                prev.map((item) => {
                  if (item.kind !== "star" || item.rawNumericId === undefined) return item;
                  const entry = meta[String(item.rawNumericId)];
                  if (!entry) return item;
                  const constName = expandConstellationCode(entry.c);
                  const subtitle = [
                    entry.v ? "Variable Star" : "Star",
                    constName,
                    entry.s ? `Type ${entry.s}` : undefined
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const searchHint = [
                    item.searchHint,
                    constName,
                    entry.v,
                    entry.hd !== undefined ? `HD ${String(entry.hd)}` : undefined
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return { ...item, subtitle, searchHint };
                })
              );
            }
          }
        );

        void fetchLatestTles(controller.signal, {
          onSeed: (seed) => {
            if (controller.signal.aborted || seed.data.length === 0) return;
            tleRecordsRef.current = seed.data;
            engine.setTleRecords(seed.data);
            setSatelliteSearchables(buildSatelliteSearchables(seed.data));
            setTleStatus({
              updatedAtMs: seed.updatedAtMs,
              source: seed.source,
              count: seed.data.length
            });
          }
        }).then((result) => {
          if (controller.signal.aborted || !result || result.data.length === 0) return;
          tleRecordsRef.current = result.data;
          engine.setTleRecords(result.data);
          setSatelliteSearchables(buildSatelliteSearchables(result.data));
          setTleStatus({
            updatedAtMs: result.updatedAtMs,
            source: result.source,
            count: result.data.length
          });
        });

        void fetchLatestComets(controller.signal).then((seeds) => {
          if (controller.signal.aborted || !seeds || seeds.length === 0) return;
          engine.setCometSeeds(seeds);
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : "Failed to initialize sky catalog";
        setLoadState({ status: "error", message });
      });

    return () => {
      controller.abort();
      observer.disconnect();
      engine.dispose();
      engineRef.current = null;
    };
  }, [canvasRef, labelCanvasRef]);

  const ephemerisMinuteBucket = Math.floor(telemetry.simulationTimeMs / 60_000);
  const ephemerisHourBucket = Math.floor(telemetry.simulationTimeMs / 3_600_000);
  const darknessSummary = useMemo<NightDarknessSummary>(
    () =>
      computeNightDarknessSummary(
        observerRef.current,
        ephemerisHourBucket * 3_600_000 + 1_800_000
      ),
    [ephemerisHourBucket, observerVersion]
  );

  const enrichedSelection = useMemo<EnrichedSelection | null>(() => {
    if (!selectedObject) return null;
    const rawNum =
      selectedObject.rawNumericId ??
      (selectedObject.id.startsWith("star-") ? Number(selectedObject.id.slice(5)) : undefined);
    const meta = rawNum !== undefined ? starMetaMap[String(rawNum)] : undefined;
    const constellationName = expandConstellationCode(meta?.c);
    const dsoTypeLabel =
      selectedObject.kind === "dso" ? formatDsoType(selectedObject.dsoType) : undefined;
    const colorHex =
      selectedObject.kind === "satellite"
        ? "#34d399"
        : selectedObject.kind === "planet"
          ? "#fde68a"
          : selectedObject.kind === "comet"
            ? "#67e8f9"
            : selectedObject.kind === "meteor"
              ? "#fcd34d"
              : selectedObject.kind === "dso" || selectedObject.kind === "constellation"
                ? "#7dd3fc"
                : spectralColorHex(meta?.s);

    const summary = buildAstroSummary({
      name: selectedObject.name,
      kind: selectedObject.kind,
      magnitude: selectedObject.magnitude,
      ...(meta?.c ? { constellation: meta.c } : {}),
      ...(meta?.s ? { spectralType: meta.s } : {}),
      ...(meta?.d !== undefined ? { distanceLy: meta.d } : {}),
      ...(dsoTypeLabel ? { dsoTypeLabel } : {}),
      ...(selectedObject.orbitHeightKm !== undefined
        ? { orbitHeightKm: selectedObject.orbitHeightKm }
        : {}),
      ...(selectedObject.speedKmS !== undefined ? { speedKmS: selectedObject.speedKmS } : {})
    });

    const simDate = new Date(ephemerisMinuteBucket * 60_000 + 30_000);
    const livePlanet =
      selectedObject.kind === "planet"
        ? engineRef.current?.getSolarSystemTargets().find((t) => t.id === selectedObject.id)
        : undefined;
    const liveComet =
      selectedObject.kind === "comet"
        ? engineRef.current?.getComets().find((c) => c.id === selectedObject.id)
        : undefined;

    const liveUnitPos = livePlanet?.unitPosition ?? liveComet?.unitPosition ?? selectedObject.unitPosition;
    const liveRaDec = livePlanet || liveComet ? unitCartesianToRaDec(liveUnitPos) : null;
    const liveRaHours = liveRaDec?.raHours ?? selectedObject.raHours;
    const liveDecDeg = liveRaDec?.decDeg ?? selectedObject.decDeg;

    let liveHorizontal = selectedObject.horizontal;
    if (selectedObject.kind !== "satellite") {
      const qSky = computeSkyQuaternion(simDate, observerRef.current);
      const rawHor = unitCartesianToHorizontal(rotateVecByQuaternion(qSky, liveUnitPos));
      liveHorizontal = atmosphereActiveRef.current
        ? { ...rawHor, altitudeDeg: applyAtmosphericRefractionDeg(rawHor.altitudeDeg) }
        : rawHor;
    }

    const updatedTarget: SelectedSkyObject = {
      ...selectedObject,
      raHours: liveRaHours,
      decDeg: liveDecDeg,
      horizontal: liveHorizontal,
      unitPosition: liveUnitPos,
      ...(livePlanet?.magnitude !== undefined ? { magnitude: livePlanet.magnitude } : liveComet?.magnitude !== undefined ? { magnitude: liveComet.magnitude } : {}),
      ...(livePlanet?.phaseFraction !== undefined ? { phaseFraction: livePlanet.phaseFraction } : {})
    };

    const lst = localSiderealTimeHours(simDate, observerRef.current.longitudeDeg);
    const meridian = computeMeridianCountdown(liveRaHours, lst);
    const nightCurve =
      selectedObject.kind !== "satellite"
        ? computeNightAltitudeCurve(
            liveRaHours,
            liveDecDeg,
            observerRef.current,
            simDate,
            20
          )
        : [];
    const moonTarget = engineRef.current?.getSolarSystemTargets().find((t) => t.id === "moon");
    const moonSeparationDeg =
      moonTarget && selectedObject.id !== "moon" && selectedObject.kind !== "satellite"
        ? computeMoonSeparationDeg(liveUnitPos, moonTarget.unitPosition)
        : undefined;

    const schedule = computeVisibilitySchedule(
      liveRaHours,
      liveDecDeg,
      observerRef.current,
      simDate
    );
    const filterRecommendation =
      selectedObject.kind === "dso" ? (getDsoFilterRecommendation(selectedObject.dsoType) ?? undefined) : undefined;
    const imagingWindow =
      selectedObject.kind !== "satellite" && selectedObject.id !== "sun"
        ? computeTargetImagingWindow(nightCurve, darknessSummary, 30)
        : null;

    return {
      target: updatedTarget,
      summary,
      colorHex,
      meridian,
      nightCurve,
      ...(imagingWindow ? { imagingWindow } : {}),
      ...(moonSeparationDeg !== undefined ? { moonSeparationDeg } : {}),
      ...(constellationName ? { constellationName } : {}),
      ...(meta?.s ? { spectralType: meta.s } : {}),
      ...(meta?.d !== undefined ? { distanceLy: meta.d } : {}),
      ...(meta?.a !== undefined ? { absMag: meta.a } : {}),
      ...(meta?.l !== undefined ? { luminositySolar: meta.l } : {}),
      ...(meta?.hd !== undefined ? { hdId: meta.hd } : {}),
      ...(meta?.v ? { variableDesignation: meta.v } : {}),
      ...(dsoTypeLabel ? { dsoTypeLabel } : {}),
      ...(filterRecommendation ? { filterRecommendation } : {}),
      ...(selectedObject.dim ? { angularSize: selectedObject.dim } : {}),
      ...(selectedObject.cometDistanceAu !== undefined
        ? { cometDistanceAu: selectedObject.cometDistanceAu }
        : {}),
      ...(selectedObject.cometPeriodYears !== undefined
        ? { cometPeriodYears: selectedObject.cometPeriodYears }
        : {}),
      ...(selectedObject.meteorZhr !== undefined ? { meteorZhr: selectedObject.meteorZhr } : {}),
      ...(selectedObject.meteorPeak ? { meteorPeak: selectedObject.meteorPeak } : {}),
      ...(selectedObject.meteorVelocityKmS !== undefined
        ? { meteorVelocityKmS: selectedObject.meteorVelocityKmS }
        : {}),
      ...(selectedObject.noradId !== undefined ? { noradId: selectedObject.noradId } : {}),
      ...(selectedObject.orbitHeightKm !== undefined
        ? { orbitHeightKm: selectedObject.orbitHeightKm }
        : {}),
      ...(selectedObject.speedKmS !== undefined ? { speedKmS: selectedObject.speedKmS } : {}),
      ...(selectedObject.rangeKm !== undefined ? { rangeKm: selectedObject.rangeKm } : {}),
      ...(selectedObject.isSunlit !== undefined ? { isSunlit: selectedObject.isSunlit } : {}),
      ...(selectedObject.satelliteCategory
        ? { satelliteCategory: selectedObject.satelliteCategory }
        : {}),
      schedule
    };
  }, [selectedObject, starMetaMap, ephemerisMinuteBucket, observerVersion, atmosphereVersion, darknessSummary]);

  const setObserver = useCallback((location: ObserverLocation) => {
    observerRef.current = location;
    engineRef.current?.setObserver(location);
    setObserverVersion((v) => v + 1);
  }, []);

  const setTimeConfig = useCallback(
    (config: { readonly simulationTimeMs?: number; readonly timeScale?: number; readonly paused?: boolean }) => {
      engineRef.current?.setTimeConfig(config);
    },
    []
  );

  const setGridVisible = useCallback((visible: boolean) => {
    engineRef.current?.setGridVisible(visible);
  }, []);

  const setGridMode = useCallback((mode: GridMode) => {
    engineRef.current?.setGridMode(mode);
  }, []);

  const setViewMode = useCallback((mode: SkyViewMode) => {
    engineRef.current?.setViewMode(mode);
  }, []);

  const setHipsSurveyBand = useCallback((band: HipsSurveyBand) => {
    engineRef.current?.setHipsSurveyBand(band);
  }, []);

  const setMountCoordinates = useCallback((raHours: number | null, decDeg: number | null) => {
    engineRef.current?.setMountCoordinates(raHours, decDeg);
  }, []);

  const aimAtCelestialPole = useCallback(() => {
    engineRef.current?.aimAtCelestialPole();
  }, []);

  const flyToUnitEquatorial = useCallback(
    (unitPosition: { readonly x: number; readonly y: number; readonly z: number }, fovDeg = 12) => {
      engineRef.current?.flyToUnitEquatorial(unitPosition, fovDeg);
    },
    []
  );

  const getPolarAlignment = useCallback((): PolarScopeAlignment => {
    const simDate = new Date(ephemerisMinuteBucket * 60_000 + 30_000);
    const lstHours = localSiderealTimeHours(simDate, observerRef.current.longitudeDeg);
    return computePolarScopeAlignment(lstHours, simDate, observerRef.current.latitudeDeg);
  }, [ephemerisMinuteBucket, observerVersion]);

  const setLabelsVisible = useCallback((visible: boolean) => {
    engineRef.current?.setLabelsVisible(visible);
  }, []);

  const setConstellationsVisible = useCallback((visible: boolean) => {
    engineRef.current?.setConstellationsVisible(visible);
  }, []);

  const setConstellationArtVisible = useCallback((visible: boolean) => {
    engineRef.current?.setConstellationArtVisible(visible);
  }, []);

  const setAtmosphereVisible = useCallback((visible: boolean) => {
    atmosphereActiveRef.current = visible;
    engineRef.current?.setAtmosphereVisible(visible);
    setAtmosphereVersion((v) => v + 1);
  }, []);

  const setBortleClass = useCallback((bortle: number) => {
    engineRef.current?.setBortleClass(bortle);
  }, []);

  const setStarMagOffset = useCallback((offset: number) => {
    engineRef.current?.setStarMagOffset(offset);
  }, []);

  const setStarBrightnessScale = useCallback((scale: number) => {
    engineRef.current?.setStarBrightnessScale(scale);
  }, []);

  const setNightMode = useCallback((enabled: boolean) => {
    engineRef.current?.setNightMode(enabled);
  }, []);

  const setSatellitesVisible = useCallback((visible: boolean) => {
    engineRef.current?.setSatellitesVisible(visible);
  }, []);

  const setFovDeg = useCallback((fovDeg: number) => {
    engineRef.current?.setFovDeg(fovDeg);
  }, []);

  const setSensorQuaternion = useCallback((quat: QuaternionTuple | null) => {
    engineRef.current?.setSensorQuaternion(quat);
  }, []);

  const setArMode = useCallback((enabled: boolean) => {
    engineRef.current?.setArMode(enabled);
  }, []);

  const setFramingConfig = useCallback((config: FramingConfig | null) => {
    engineRef.current?.setFramingConfig(config);
  }, []);

  const setRightInsetPx = useCallback((px: number) => {
    engineRef.current?.setRightInsetPx(px);
  }, []);

  const setBottomLeftCardReserved = useCallback((reserved: boolean) => {
    engineRef.current?.setBottomLeftCardReserved(reserved);
  }, []);

  const setSkyCulture = useCallback((culture: SkyCultureMode) => {
    engineRef.current?.setSkyCulture(culture);
  }, []);

  const setHorizonProfile = useCallback((profile: HorizonProfile) => {
    engineRef.current?.setHorizonProfile(profile);
  }, []);

  const setGroundMode = useCallback((mode: GroundMode) => {
    engineRef.current?.setGroundMode(mode);
  }, []);

  const setSolvedPhotoOverlay = useCallback(
    (
      image: CanvasImageSource | null,
      model: CameraProjectionModel | null,
      options: Partial<PhotoOverlayRenderOptions> | number = 0.6
    ) => {
      engineRef.current?.setSolvedPhotoOverlay(image, model, options);
    },
    []
  );

  const setSolvedPhotoOverlayOptions = useCallback((options: Partial<PhotoOverlayRenderOptions>) => {
    engineRef.current?.setSolvedPhotoOverlayOptions(options);
  }, []);

  const setSolvedPhotoOverlayOpacity = useCallback((opacity: number) => {
    engineRef.current?.setSolvedPhotoOverlayOpacity(opacity);
  }, []);

  const setSolvedPhotoFootprint = useCallback((model: CameraProjectionModel | null) => {
    engineRef.current?.setSolvedPhotoFootprint(model);
  }, []);

  const setCommunityAtlasFootprints = useCallback(
    (plates: readonly AtlasPlateFootprint[], highlightedId: string | null = null) => {
      engineRef.current?.setCommunityAtlasFootprints(plates, highlightedId);
    },
    []
  );

  const unprojectClientPointToEq = useCallback(
    (clientX: number, clientY: number): CartesianVec3 | null => {
      return engineRef.current?.unprojectClientPointToEq(clientX, clientY) ?? null;
    },
    []
  );

  const captureSkySnapshotDataUrl = useCallback((): string | null => {
    return engineRef.current?.captureSkySnapshotDataUrl() ?? null;
  }, []);

  const getPlateSolverConstellations = useCallback((): readonly OverlayConstellationInput[] => {
    return (engineRef.current?.getConstellations() ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      center: item.center,
      segments: item.segments
    }));
  }, []);

  const getPlateSolverDsos = useCallback((): readonly OverlayDsoInput[] => {
    return (engineRef.current?.getDsos() ?? []).map((item) => ({
      id: item.id,
      name: item.name,
      dsoType: item.dsoType,
      ...(item.dim ? { dim: item.dim } : {}),
      magnitude: item.magnitude,
      raHours: item.raHours,
      decDeg: item.decDeg,
      unitPosition: item.unitPosition
    }));
  }, []);

  const getUpcomingEvents = useCallback((): readonly UpcomingAstroEvent[] => {
    return getUpcomingAstroEvents(
      new Date(simTimeRef.current),
      observerRef.current,
      tleRecordsRef.current
    );
  }, []);

  const jumpToAstroEvent = useCallback((event: UpcomingAstroEvent) => {
    const engine = engineRef.current;
    if (!engine) return;
    if (event.focusTargetId.startsWith("sat-")) {
      const norad = Number(event.focusTargetId.slice(4));
      if (Number.isInteger(norad) && norad > 0) {
        engine.setSatellitesVisible(true);
        engine.setTimeConfig({ simulationTimeMs: event.peakTimeMs, paused: false });
        engine.selectSatelliteByNoradId(norad, 42);
        engine.setTrackedSatellite(norad);
      }
      return;
    }
    engine.setTimeConfig({ simulationTimeMs: event.peakTimeMs, paused: false });
    const target = engine.getSolarSystemTargets().find((t) => t.id === event.focusTargetId);
    if (!target) return;
    engine.setTrackedTarget(null);
    engine.setTrackedSatellite(null);
    engine.selectTarget(target.unitPosition, target.name);
    const fov = event.focusTargetId === "moon" || event.focusTargetId === "sun" ? 2.8 : 10;
    engine.flyToUnitEquatorial(target.unitPosition, fov);
    const { raHours, decDeg } = unitCartesianToRaDec(target.unitPosition);
    const horizontal =
      atmosphereActiveRef.current
        ? {
            ...target.horizontal,
            altitudeDeg: applyAtmosphericRefractionDeg(target.horizontal.altitudeDeg)
          }
        : target.horizontal;
    setSelectedObject({
      id: target.id,
      name: target.name,
      kind: "planet",
      magnitude: target.magnitude,
      raHours,
      decDeg,
      horizontal,
      unitPosition: target.unitPosition
    });
  }, []);

  const getMoonConditions = useCallback((): {
    readonly phaseFraction: number | null;
    readonly altitudeDeg: number | null;
  } => {
    const moon = engineRef.current?.getSolarSystemTargets().find((t) => t.id === "moon");
    return {
      phaseFraction: moon?.phaseFraction ?? null,
      altitudeDeg: moon?.horizontal.altitudeDeg ?? null
    };
  }, []);

  const getUpcomingStationPasses = useCallback(
    (includeIsro = false): readonly UpcomingStationPass[] => {
      const stations = tleRecordsRef.current.filter((r) => r.category === "station").slice(0, 10);
      const isroSats = includeIsro
        ? tleRecordsRef.current.filter((r) => r.category !== "station" && isIndianSpacecraft(r.name)).slice(0, 16)
        : [];
      const passes: UpcomingStationPass[] = [];
      const from = new Date(simTimeRef.current);
      const seenClusters = new Set<string>();
      for (const tle of [...stations, ...isroSats]) {
        const isro = isIndianSpacecraft(tle.name);
        const minAlt = isro ? 20 : 10;
        const win = findNextPass(tle, from, observerRef.current, 72, minAlt);
        if (!win) continue;
        // Collapse docked station modules (e.g. ISS/POISK/NAUKA or CSS Tianhe/Wentian/Mengtian) sharing a pass window.
        const clusterKey = `${isro ? `isro-${String(tle.noradId)}` : "stn"}-${String(Math.round(win.peakTimeMs / 300_000))}-${String(Math.round(win.maxAltitudeDeg / 4))}`;
        if (seenClusters.has(clusterKey)) continue;
        seenClusters.add(clusterKey);
        passes.push({
          noradId: tle.noradId,
          name: tle.name,
          peakTimeMs: win.peakTimeMs,
          maxAltitudeDeg: win.maxAltitudeDeg,
          ...(isro ? { isIsro: true } : {})
        });
      }
      passes.sort((a, b) => a.peakTimeMs - b.peakTimeMs);
      return passes.slice(0, 6);
    },
    []
  );

  const registerCompassCalibrator = useCallback((handler: ((deltaAzDeg: number) => void) | null) => {
    calibrateHandlerRef.current = handler;
  }, []);

  const flyToTarget = useCallback((target: SearchableTarget) => {
    if (target.kind === "satellite" && target.noradId !== undefined) {
      engineRef.current?.selectConstellation(null);
      engineRef.current?.setTrackedTarget(null);
      engineRef.current?.setTrackedSatellite(null);
      engineRef.current?.setSatellitesVisible(true);
      engineRef.current?.selectSatelliteByNoradId(target.noradId, 38);
      return;
    }

    if (target.kind === "constellation") {
      engineRef.current?.setTrackedTarget(null);
      engineRef.current?.setTrackedSatellite(null);
      if (target.id.startsWith("nak-") || target.id.startsWith("node-")) {
        engineRef.current?.selectConstellation(null);
        engineRef.current?.selectTarget(target.unitPosition, target.name);
        engineRef.current?.flyToUnitEquatorial(
          target.unitPosition,
          target.id.startsWith("node-") ? 22 : 34
        );
      } else {
        engineRef.current?.selectTarget(null);
        engineRef.current?.selectConstellation(target.name);
        engineRef.current?.flyToUnitEquatorial(target.unitPosition, 54);
      }
      const { raHours, decDeg } = unitCartesianToRaDec(target.unitPosition);
      const qSky = computeSkyQuaternion(new Date(simTimeRef.current), observerRef.current);
      const horVec = rotateVecByQuaternion(qSky, target.unitPosition);
      setSelectedObject({
        id: target.id,
        name: target.name,
        kind: "constellation",
        magnitude: target.magnitude,
        raHours,
        decDeg,
        horizontal: unitCartesianToHorizontal(horVec),
        unitPosition: target.unitPosition
      });
      return;
    }

    const fov =
      target.kind === "planet"
        ? 14
        : target.kind === "dso"
          ? 12
          : target.kind === "comet" || target.kind === "meteor"
            ? 18
            : 22;
    engineRef.current?.setTrackedTarget(null);
    engineRef.current?.setTrackedSatellite(null);
    engineRef.current?.selectTarget(target.unitPosition, target.name);
    engineRef.current?.flyToUnitEquatorial(target.unitPosition, fov);
    const { raHours, decDeg } = unitCartesianToRaDec(target.unitPosition);
    const qSky = computeSkyQuaternion(new Date(simTimeRef.current), observerRef.current);
    const horVec = rotateVecByQuaternion(qSky, target.unitPosition);
    const rawHorizontal = unitCartesianToHorizontal(horVec);
    const horizontal =
      atmosphereActiveRef.current && target.kind !== "satellite"
        ? { ...rawHorizontal, altitudeDeg: applyAtmosphericRefractionDeg(rawHorizontal.altitudeDeg) }
        : rawHorizontal;
    setSelectedObject({
      id: target.id,
      ...(target.rawNumericId !== undefined ? { rawNumericId: target.rawNumericId } : {}),
      name: target.name,
      kind: target.kind,
      magnitude: target.magnitude,
      raHours,
      decDeg,
      horizontal,
      unitPosition: target.unitPosition,
      ...(target.dsoType ? { dsoType: target.dsoType } : {}),
      ...(target.dim ? { dim: target.dim } : {}),
      ...(target.cometDistanceAu !== undefined ? { cometDistanceAu: target.cometDistanceAu } : {}),
      ...(target.cometPeriodYears !== undefined
        ? { cometPeriodYears: target.cometPeriodYears }
        : {}),
      ...(target.meteorZhr !== undefined ? { meteorZhr: target.meteorZhr } : {}),
      ...(target.meteorPeak ? { meteorPeak: target.meteorPeak } : {}),
      ...(target.meteorVelocityKmS !== undefined
        ? { meteorVelocityKmS: target.meteorVelocityKmS }
        : {})
    });
  }, []);

  const zoomToSelected = useCallback(() => {
    if (!selectedObject) return;
    if (selectedObject.kind === "satellite" && selectedObject.noradId !== undefined) {
      engineRef.current?.selectSatelliteByNoradId(selectedObject.noradId, 18);
      return;
    }
    const liveUnitPos =
      selectedObject.kind === "planet"
        ? engineRef.current?.getSolarSystemTargets().find((t) => t.id === selectedObject.id)?.unitPosition ?? selectedObject.unitPosition
        : selectedObject.kind === "comet"
          ? engineRef.current?.getComets().find((c) => c.id === selectedObject.id)?.unitPosition ?? selectedObject.unitPosition
          : selectedObject.unitPosition;
    const fov =
      selectedObject.kind === "planet"
        ? 4
        : selectedObject.kind === "constellation"
          ? 38
          : selectedObject.kind === "comet" || selectedObject.kind === "meteor"
            ? 16
            : 10;
    engineRef.current?.selectTarget(liveUnitPos, selectedObject.name);
    engineRef.current?.flyToUnitEquatorial(liveUnitPos, fov);
  }, [selectedObject]);

  const toggleTrackSelected = useCallback(() => {
    if (!selectedObject) return;
    if (selectedObject.kind === "satellite" && selectedObject.noradId !== undefined) {
      engineRef.current?.setTrackedSatellite(isTracking ? null : selectedObject.noradId);
      return;
    }
    const liveUnitPos =
      selectedObject.kind === "planet"
        ? engineRef.current?.getSolarSystemTargets().find((t) => t.id === selectedObject.id)?.unitPosition ?? selectedObject.unitPosition
        : selectedObject.unitPosition;
    engineRef.current?.setTrackedTarget(isTracking ? null : liveUnitPos);
  }, [isTracking, selectedObject]);

  const jumpToNextPass = useCallback(
    (noradId: number, options?: { readonly onPassFound?: () => void }): boolean => {
      const tle = tleRecordsRef.current.find((r) => r.noradId === noradId);
      if (!tle) return false;
      const pass = findNextPass(tle, new Date(simTimeRef.current), observerRef.current, 72, 10);
      if (!pass) return false;
      options?.onPassFound?.();
      engineRef.current?.setSatellitesVisible(true);
      engineRef.current?.setTimeConfig({ simulationTimeMs: pass.peakTimeMs, paused: false });
      engineRef.current?.selectSatelliteByNoradId(tle.noradId, 46);
      engineRef.current?.setTrackedSatellite(tle.noradId);
      return true;
    },
    []
  );

  const clearSelection = useCallback(() => {
    engineRef.current?.setTrackedTarget(null);
    engineRef.current?.setTrackedSatellite(null);
    engineRef.current?.selectTarget(null);
    engineRef.current?.selectConstellation(null);
    engineRef.current?.setTargetPath(null);
    setPathMode(null);
    setSelectedObject(null);
  }, []);

  const selectedId = selectedObject?.id ?? null;
  const selectedKind = selectedObject?.kind ?? null;

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!selectedId || !selectedKind) {
      engine.setTargetPath(null);
      setPathMode(null);
      return;
    }
    if (selectedKind === "satellite") {
      engine.setTargetPath(null);
      engine.setSatelliteTrackVisible(true);
      setPathMode("24h");
      return;
    }
    engine.setTargetPath(null);
    setPathMode(null);
  }, [selectedId, selectedKind]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !selectedObject || !pathMode) return;
    if (selectedObject.kind === "satellite") return;
    engine.setTargetPath({
      targetId: selectedObject.id,
      unitPosition: selectedObject.unitPosition,
      accent: selectedObject.kind === "planet" ? "solar" : "deep",
      kind: pathMode === "analemma" ? "analemma" : "diurnal"
    });
  }, [observerVersion, pathMode, selectedObject]);

  const toggleTargetPath = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !selectedObject) return;
    const nextMode = pathMode === "24h" ? null : "24h";
    setPathMode(nextMode);
    if (selectedObject.kind === "satellite") {
      engine.setTargetPath(null);
      engine.setSatelliteTrackVisible(nextMode !== null);
      return;
    }
    if (nextMode === "24h") {
      engine.setTargetPath({
        targetId: selectedObject.id,
        unitPosition: selectedObject.unitPosition,
        accent: selectedObject.kind === "planet" ? "solar" : "deep",
        kind: "diurnal"
      });
    } else {
      engine.setTargetPath(null);
    }
  }, [pathMode, selectedObject]);

  const toggleSolarAnalemma = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || !selectedObject || selectedObject.id !== "sun") return;
    const nextMode = pathMode === "analemma" ? null : "analemma";
    setPathMode(nextMode);
    if (nextMode === "analemma") {
      engine.setTargetPath({
        targetId: "sun",
        unitPosition: selectedObject.unitPosition,
        accent: "solar",
        kind: "analemma"
      });
    } else {
      engine.setTargetPath(null);
    }
  }, [pathMode, selectedObject]);

  const customSearchables = useMemo<readonly SearchableTarget[]>(
    () =>
      customCatalogEntries.map((entry) => ({
        id: entry.id,
        name: entry.name,
        subtitle: `Custom · ${entry.type}`,
        searchHint: `Custom Import ${entry.type}`,
        kind: "dso" as const,
        magnitude: entry.mag,
        unitPosition: entry.unitPosition,
        dsoType: entry.type
      })),
    [customCatalogEntries]
  );

  const importCustomCatalog = useCallback((rawText: string) => {
    const { merged, addedCount, skippedLines } = importAndMergeCustomCatalog(rawText, customCatalogRef.current);
    setCustomCatalogEntries(merged);
    engineRef.current?.setDsos([...baseDsosRef.current, ...customEntriesToDsoItems(merged)]);
    return { totalCount: merged.length, addedCount, skippedLines };
  }, []);

  const clearCustomCatalog = useCallback(() => {
    saveStoredCustomCatalog([]);
    setCustomCatalogEntries([]);
    engineRef.current?.setDsos([...baseDsosRef.current]);
  }, []);

  const getAllTargets = useCallback((): readonly SearchableTarget[] => {
    const simDate = new Date(simTimeRef.current);
    const qSky = computeSkyQuaternion(simDate, observerRef.current);
    const planets = (engineRef.current?.getSolarSystemTargets() ?? []).map((body) => ({
      id: body.id,
      name: body.name,
      subtitle:
        body.id === "sun"
          ? "Solar System Star"
          : body.id === "moon"
            ? "Natural Satellite"
            : "Solar System Planet",
      searchHint: ["Solar System Planet", PLANET_ALIASES[body.id] ?? ""].filter(Boolean).join(" "),
      kind: "planet" as const,
      magnitude: body.magnitude,
      unitPosition: body.unitPosition,
      altitudeDeg: body.horizontal.altitudeDeg
    }));
    const comets = (engineRef.current?.getComets() ?? []).map((comet) => ({
      id: comet.id,
      name: comet.name,
      subtitle: `Comet · ${comet.distanceAu.toFixed(2)} AU`,
      searchHint: "Comet Solar System",
      kind: "comet" as const,
      magnitude: comet.magnitude,
      unitPosition: comet.unitPosition,
      altitudeDeg: unitCartesianToHorizontal(rotateVecByQuaternion(qSky, comet.unitPosition))
        .altitudeDeg,
      cometDistanceAu: comet.distanceAu,
      cometPeriodYears: comet.orbitPeriodYears
    }));
    const showers = METEOR_SHOWERS.map((shower) => {
      const active = isMeteorShowerActive(shower, simDate);
      return {
        id: shower.id,
        name: shower.name,
        subtitle: `Meteor Shower · Peak ${shower.peakLabel} · ZHR ${String(shower.zhr)}`,
        searchHint: `Meteor Shower Radiant ${shower.parentBody} ${active ? "Active" : ""}`,
        kind: "meteor" as const,
        magnitude: active ? 0.5 : 3.0,
        unitPosition: shower.unitPosition,
        altitudeDeg: unitCartesianToHorizontal(rotateVecByQuaternion(qSky, shower.unitPosition))
          .altitudeDeg,
        meteorZhr: shower.zhr,
        meteorPeak: shower.peakLabel,
        meteorVelocityKmS: shower.velocityKmS
      };
    });
    return [...planets, ...comets, ...showers, ...customSearchables, ...satelliteSearchables, ...catalogSearchables];
  }, [catalogSearchables, customSearchables, satelliteSearchables]);

  const refreshTles = useCallback(async (): Promise<EphemerisSourceKind | null> => {
    const engine = engineRef.current;
    if (!engine) return null;
    const controller = new AbortController();
    const result = await fetchLatestTles(controller.signal, { forceRefresh: true });
    if (!result || result.data.length === 0) return null;
    tleRecordsRef.current = result.data;
    engine.setTleRecords(result.data);
    setSatelliteSearchables(buildSatelliteSearchables(result.data));
    setTleStatus({
      updatedAtMs: result.updatedAtMs,
      source: result.source,
      count: result.data.length
    });
    return result.source;
  }, []);

  return {
    loadState,
    catalogWarning,
    tleStatus,
    refreshTles,
    telemetry,
    selectedObject,
    offscreenGuide,
    enrichedSelection,
    darknessSummary,
    isTracking,
    pathVisible,
    pathMode,
    customCatalogCount: customCatalogEntries.length,
    importCustomCatalog,
    clearCustomCatalog,
    setObserver,
    setTimeConfig,
    setGridVisible,
    setGridMode,
    setViewMode,
    setHipsSurveyBand,
    setMountCoordinates,
    aimAtCelestialPole,
    flyToUnitEquatorial,
    getPolarAlignment,
    setLabelsVisible,
    setConstellationsVisible,
    setConstellationArtVisible,
    setAtmosphereVisible,
    setBortleClass,
    setStarMagOffset,
    setStarBrightnessScale,
    setNightMode,
    setSatellitesVisible,
    setFovDeg,
    setSensorQuaternion,
    setArMode,
    setFramingConfig,
    setRightInsetPx,
    setBottomLeftCardReserved,
    setSkyCulture,
    setHorizonProfile,
    setGroundMode,
    registerCompassCalibrator,
    flyToTarget,
    zoomToSelected,
    toggleTrackSelected,
    toggleTargetPath,
    toggleSolarAnalemma,
    jumpToNextPass,
    jumpToAstroEvent,
    clearSelection,
    getAllTargets,
    getMoonConditions,
    getUpcomingStationPasses,
    getUpcomingEvents,
    setSolvedPhotoOverlay,
    setSolvedPhotoOverlayOptions,
    setSolvedPhotoOverlayOpacity,
    setSolvedPhotoFootprint,
    setCommunityAtlasFootprints,
    unprojectClientPointToEq,
    captureSkySnapshotDataUrl,
    getPlateSolverConstellations,
    getPlateSolverDsos,
    hasSatellitesLoaded: satelliteSearchables.length > 0
  };
}
