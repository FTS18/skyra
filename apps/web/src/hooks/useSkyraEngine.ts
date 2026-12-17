import {
  buildAstroSummary,
  computeSkyQuaternion,
  computeVisibilitySchedule,
  decodeStarCatalog,
  expandConstellationCode,
  FALLBACK_TLE_RECORDS,
  findNextPass,
  formatDsoType,
  isMeteorShowerActive,
  METEOR_SHOWERS,
  rotateVecByQuaternion,
  spectralColorHex,
  unitCartesianToHorizontal,
  unitCartesianToRaDec,
  type DecodedStarCatalog,
  type FramingConfig,
  type ObserverLocation,
  type QuaternionTuple,
  type StarMetadataEntry,
  type TleRecord,
  type VisibilitySchedule
} from "@skyra/astro-core";
import {
  SkyraEngine,
  type ConstellationCatalogItem,
  type DsoCatalogItem,
  type EngineTelemetry,
  type NamedStarEntry,
  type SelectedSkyObject
} from "@skyra/sky-engine";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { CONSTELLATION_ALIASES, findDsoAlias } from "../features/sky-hud/searchAliases.ts";
import { apiUrl } from "../lib/apiClient.ts";

export type EngineLoadState =
  | { readonly status: "loading" }
  | { readonly status: "ready" }
  | { readonly status: "error"; readonly message: string };

export interface UpcomingStationPass {
  readonly noradId: number;
  readonly name: string;
  readonly peakTimeMs: number;
  readonly maxAltitudeDeg: number;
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
  readonly angularSize?: string;
  readonly cometDistanceAu?: number;
  readonly cometPeriodYears?: number;
  readonly meteorZhr?: number;
  readonly meteorPeak?: string;
  readonly meteorVelocityKmS?: number;
  readonly noradId?: number;
  readonly orbitHeightKm?: number;
  readonly speedKmS?: number;
  readonly rangeKm?: number;
  readonly satelliteCategory?: string;
  readonly schedule: VisibilitySchedule;
}

const BASE_CATALOG_URL = "/data/stars_base.bin";
const NAMES_URL = "/data/stars_names.json";
const META_URL = "/data/stars_meta.json";
const CONSTELLATIONS_URL = "/data/constellations.json";
const DSOS_URL = "/data/dsos.json";
const TLE_FEED_URL = apiUrl("/api/tle?group=all");
const DEFAULT_OBSERVER: ObserverLocation = { latitudeDeg: 19.076, longitudeDeg: 72.8777 };

const INITIAL_TELEMETRY: EngineTelemetry = {
  fps: 0,
  starCount: 0,
  altitudeDeg: 20,
  azimuthDeg: 0,
  fovDeg: 70,
  simulationTimeMs: Date.now(),
  lstHours: 0
};

async function fetchJsonSafe<T>(url: string, signal: AbortSignal, fallback: T): Promise<T> {
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return fallback;
    const data: unknown = await res.json();
    return data as T;
  } catch {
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
      searchable.push({
        id: `star-${String(id)}`,
        rawNumericId: id,
        name,
        subtitle: "Star",
        searchHint: id < 2_000_000 ? `HIP ${String(id)}` : "",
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
  const tleRecordsRef = useRef<readonly TleRecord[]>(FALLBACK_TLE_RECORDS);
  const simTimeRef = useRef<number>(initialConfig?.initialTimeMs ?? Date.now());
  const calibrateHandlerRef = useRef<((deltaAzDeg: number) => void) | null>(null);
  const initialFovRef = useRef<number | undefined>(initialConfig?.initialFovDeg);
  const initialTimeRef = useRef<number | undefined>(initialConfig?.initialTimeMs);
  const [loadState, setLoadState] = useState<EngineLoadState>({ status: "loading" });
  const [telemetry, setTelemetry] = useState<EngineTelemetry>(INITIAL_TELEMETRY);
  const [catalogSearchables, setCatalogSearchables] = useState<readonly SearchableTarget[]>([]);
  const [satelliteSearchables, setSatelliteSearchables] = useState<readonly SearchableTarget[]>([]);
  const [starMetaMap, setStarMetaMap] = useState<Record<string, StarMetadataEntry>>({});
  const [selectedObject, setSelectedObject] = useState<SelectedSkyObject | null>(null);
  const [isTracking, setIsTracking] = useState(false);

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
      onCompassCalibrateDelta: (deltaAzDeg) => {
        calibrateHandlerRef.current?.(deltaAzDeg);
      }
    });
    engineRef.current = engine;
    engine.setTleRecords(FALLBACK_TLE_RECORDS);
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

    void Promise.all([
      fetch(BASE_CATALOG_URL, { signal: controller.signal }).then(async (res) => {
        if (!res.ok) throw new Error(`Catalog fetch failed (${String(res.status)})`);
        return res.arrayBuffer();
      }),
      fetchJsonSafe<Record<string, string>>(NAMES_URL, controller.signal, {}),
      fetchJsonSafe<ConstellationCatalogItem[]>(CONSTELLATIONS_URL, controller.signal, []),
      fetchJsonSafe<DsoCatalogItem[]>(DSOS_URL, controller.signal, [])
    ])
      .then(([buffer, rawNames, constellations, dsos]) => {
        if (controller.signal.aborted) return;
        const catalog = decodeStarCatalog(buffer);
        const namesMap = typeof rawNames === "object" && !Array.isArray(rawNames) ? rawNames : {};
        const { searchable, entries } = buildNamedStars(catalog, namesMap);

        engine.setStarCatalog(catalog, entries);
        if (Array.isArray(constellations)) engine.setConstellations(constellations);
        if (Array.isArray(dsos)) engine.setDsos(dsos);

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
          ? constellations.map((c) => {
              const alias = CONSTELLATION_ALIASES[c.name] ?? "";
              return {
                id: `const-${c.id}`,
                name: c.name,
                subtitle: "Constellation",
                searchHint: ["Constellation", alias].filter(Boolean).join(" "),
                kind: "constellation",
                magnitude: 1.5,
                unitPosition: c.center
              };
            })
          : [];

        setCatalogSearchables([...searchable, ...dsoTargets, ...constellationTargets]);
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

        void fetchJsonSafe<{ readonly records?: TleRecord[] }>(
          TLE_FEED_URL,
          controller.signal,
          {}
        ).then((payload) => {
          if (controller.signal.aborted) return;
          const records =
            Array.isArray(payload.records) && payload.records.length > 0
              ? payload.records
              : FALLBACK_TLE_RECORDS;
          tleRecordsRef.current = records;
          engine.setTleRecords(records);

          const satTargets: SearchableTarget[] = records
            .filter((r) => r.category === "station" || r.category === "visual")
            .slice(0, 60)
            .map((r) => ({
              id: `sat-${String(r.noradId)}`,
              noradId: r.noradId,
              name: r.name,
              subtitle: r.category === "station" ? "Space Station" : "Artificial Satellite",
              searchHint: `NORAD ${String(r.noradId)} Satellite`,
              kind: "satellite" as const,
              magnitude: r.category === "station" ? -1.8 : 2.5,
              unitPosition: { x: 0, y: 1, z: 0 }
            }));
          setSatelliteSearchables(satTargets);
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

    const schedule = computeVisibilitySchedule(
      selectedObject.raHours,
      selectedObject.decDeg,
      observerRef.current,
      new Date(telemetry.simulationTimeMs)
    );

    return {
      target: selectedObject,
      summary,
      colorHex,
      ...(constellationName ? { constellationName } : {}),
      ...(meta?.s ? { spectralType: meta.s } : {}),
      ...(meta?.d !== undefined ? { distanceLy: meta.d } : {}),
      ...(meta?.a !== undefined ? { absMag: meta.a } : {}),
      ...(meta?.l !== undefined ? { luminositySolar: meta.l } : {}),
      ...(meta?.hd !== undefined ? { hdId: meta.hd } : {}),
      ...(meta?.v ? { variableDesignation: meta.v } : {}),
      ...(dsoTypeLabel ? { dsoTypeLabel } : {}),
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
      ...(selectedObject.satelliteCategory
        ? { satelliteCategory: selectedObject.satelliteCategory }
        : {}),
      schedule
    };
  }, [selectedObject, starMetaMap, telemetry.simulationTimeMs]);

  const setObserver = useCallback((location: ObserverLocation) => {
    observerRef.current = location;
    engineRef.current?.setObserver(location);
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

  const setLabelsVisible = useCallback((visible: boolean) => {
    engineRef.current?.setLabelsVisible(visible);
  }, []);

  const setConstellationsVisible = useCallback((visible: boolean) => {
    engineRef.current?.setConstellationsVisible(visible);
  }, []);

  const setAtmosphereVisible = useCallback((visible: boolean) => {
    engineRef.current?.setAtmosphereVisible(visible);
  }, []);

  const setBortleClass = useCallback((bortle: number) => {
    engineRef.current?.setBortleClass(bortle);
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

  const getUpcomingStationPasses = useCallback((): readonly UpcomingStationPass[] => {
    const stations = tleRecordsRef.current.filter((r) => r.category === "station").slice(0, 6);
    const passes: UpcomingStationPass[] = [];
    const from = new Date(simTimeRef.current);
    for (const tle of stations) {
      const win = findNextPass(tle, from, observerRef.current, 72, 10);
      if (win) {
        passes.push({
          noradId: tle.noradId,
          name: tle.name,
          peakTimeMs: win.peakTimeMs,
          maxAltitudeDeg: win.maxAltitudeDeg
        });
      }
    }
    passes.sort((a, b) => a.peakTimeMs - b.peakTimeMs);
    return passes;
  }, []);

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
      engineRef.current?.selectTarget(null);
      engineRef.current?.selectConstellation(target.name);
      engineRef.current?.flyToUnitEquatorial(target.unitPosition, 54);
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
    setSelectedObject({
      id: target.id,
      ...(target.rawNumericId !== undefined ? { rawNumericId: target.rawNumericId } : {}),
      name: target.name,
      kind: target.kind,
      magnitude: target.magnitude,
      raHours,
      decDeg,
      horizontal: unitCartesianToHorizontal(horVec),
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
    const fov =
      selectedObject.kind === "planet"
        ? 4
        : selectedObject.kind === "constellation"
          ? 38
          : selectedObject.kind === "comet" || selectedObject.kind === "meteor"
            ? 16
            : 10;
    engineRef.current?.flyToUnitEquatorial(selectedObject.unitPosition, fov);
  }, [selectedObject]);

  const toggleTrackSelected = useCallback(() => {
    if (!selectedObject) return;
    if (selectedObject.kind === "satellite" && selectedObject.noradId !== undefined) {
      engineRef.current?.setTrackedSatellite(isTracking ? null : selectedObject.noradId);
      return;
    }
    engineRef.current?.setTrackedTarget(isTracking ? null : selectedObject.unitPosition);
  }, [isTracking, selectedObject]);

  const jumpToNextPass = useCallback((noradId: number): boolean => {
    const tle = tleRecordsRef.current.find((r) => r.noradId === noradId);
    if (!tle) return false;
    const pass = findNextPass(tle, new Date(simTimeRef.current), observerRef.current, 72, 10);
    if (!pass) return false;
    engineRef.current?.setSatellitesVisible(true);
    engineRef.current?.setTimeConfig({ simulationTimeMs: pass.peakTimeMs, paused: false });
    engineRef.current?.selectSatelliteByNoradId(tle.noradId, 46);
    engineRef.current?.setTrackedSatellite(tle.noradId);
    return true;
  }, []);

  const clearSelection = useCallback(() => {
    engineRef.current?.setTrackedTarget(null);
    engineRef.current?.setTrackedSatellite(null);
    engineRef.current?.selectTarget(null);
    engineRef.current?.selectConstellation(null);
    setSelectedObject(null);
  }, []);

  const getAllTargets = useCallback((): readonly SearchableTarget[] => {
    const simDate = new Date(simTimeRef.current);
    const planets = (engineRef.current?.getSolarSystemTargets() ?? []).map((body) => ({
      id: body.id,
      name: body.name,
      subtitle:
        body.id === "sun"
          ? "Solar System Star"
          : body.id === "moon"
            ? "Natural Satellite"
            : "Solar System Planet",
      searchHint: "Solar System Planet",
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
        meteorZhr: shower.zhr,
        meteorPeak: shower.peakLabel,
        meteorVelocityKmS: shower.velocityKmS
      };
    });
    return [...planets, ...comets, ...showers, ...satelliteSearchables, ...catalogSearchables];
  }, [catalogSearchables, satelliteSearchables]);

  return {
    loadState,
    telemetry,
    selectedObject,
    enrichedSelection,
    isTracking,
    setObserver,
    setTimeConfig,
    setGridVisible,
    setLabelsVisible,
    setConstellationsVisible,
    setAtmosphereVisible,
    setBortleClass,
    setNightMode,
    setSatellitesVisible,
    setFovDeg,
    setSensorQuaternion,
    setArMode,
    setFramingConfig,
    registerCompassCalibrator,
    flyToTarget,
    zoomToSelected,
    toggleTrackSelected,
    jumpToNextPass,
    clearSelection,
    getAllTargets,
    getMoonConditions,
    getUpcomingStationPasses,
    hasSatellitesLoaded: satelliteSearchables.length > 0
  };
}
