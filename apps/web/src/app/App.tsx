import {
  CAMERA_SENSOR_PRESETS,
  computeSkyQuaternion,
  computeVedicPanchang,
  isIndiaLocation,
  raDecToUnitCartesian,
  rotateVecByQuaternion,
  unitCartesianToHorizontal,
  type FramingConfig,
  type NormalizedMaskRect,
  type ObserverLocation,
  type PlateParityMode,
  type PolarScopeAlignment,
  type SkyCultureMode
} from "@skyra/astro-core";
import {
  DEFAULT_PHOTO_OVERLAY_OPTIONS,
  type GridMode,
  type GroundMode,
  type HipsSurveyBand,
  type HorizonProfile,
  type PhotoOverlayRenderOptions,
  type SkyViewMode
} from "@skyra/sky-engine";
import { HudButton, HudPanel } from "@skyra/ui";
import {
  Check,
  Compass,
  Eye,
  Layers,
  LayoutGrid,
  PanelRight,
  RotateCcw,
  Share2,
  X,
  ZoomIn
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildSyncedOpticsFraming } from "../features/matcher/matcherUtils.ts";
import {
  deleteSolveHistoryEntry,
  loadSolveHistory,
  saveSolveToHistory,
  type SolveHistoryEntry
} from "../features/matcher/solveHistory.ts";
import type { UnifiedPlannerTab } from "../features/planner/AstroPlannerPanel.tsx";

const LiveAtlasStrip = lazy(() =>
  import("../features/gallery/LiveAtlasStrip.tsx").then((m) => ({ default: m.LiveAtlasStrip }))
);
const SkyPhotoMatcherModal = lazy(() =>
  import("../features/matcher/SkyPhotoMatcherModal.tsx").then((m) => ({ default: m.SkyPhotoMatcherModal }))
);
const AstroPlannerPanel = lazy(() =>
  import("../features/planner/AstroPlannerPanel.tsx").then((m) => ({ default: m.AstroPlannerPanel }))
);
import type { TonightHighlightItem } from "../features/planner/TonightHighlightsSection.tsx";
import type { PassAlertsMode } from "../features/planner/PlannerWorkspaceContent.tsx";
import { selectTonightHighlights, type ObservingEquipment } from "../features/planner/tonightHighlights.ts";
import { AngularRulerOverlay } from "../features/sky-hud/AngularRulerOverlay.tsx";
import { ApkUpdateBanner } from "../features/sky-hud/ApkUpdateBanner.tsx";
import { DesktopSidebar } from "../features/sky-hud/DesktopSidebar.tsx";
import { GlobalTooltipLayer } from "../features/sky-hud/GlobalTooltipLayer.tsx";
import { InstallAppBanner } from "../features/sky-hud/InstallAppBanner.tsx";
import { LocationPopover } from "../features/sky-hud/LocationPopover.tsx";
import { ObjectInfoCard } from "../features/sky-hud/ObjectInfoCard.tsx";
import { ObservatoryDock } from "../features/sky-hud/ObservatoryDock.tsx";
import { OffscreenTargetArrow } from "../features/sky-hud/OffscreenTargetArrow.tsx";
import { SearchPanel, type SearchableTarget } from "../features/sky-hud/SearchPanel.tsx";
import { TimeControlPill } from "../features/sky-hud/TimeControlPill.tsx";
import { useAnimatedPresence } from "../hooks/useAnimatedPresence.ts";
import { useAstroWeather } from "../hooks/useAstroWeather.ts";
import { useCommunityAtlas } from "../hooks/useCommunityAtlas.ts";
import { useDeviceSensors } from "../hooks/useDeviceSensors.ts";
import { fetchGalleryPlateById } from "../lib/galleryClient.ts";
import { useIsDesktop } from "../hooks/useIsMobile.ts";
import {
  usePlateSolver,
  type HorizonMaskMode,
  type PlateFovHintMode
} from "../hooks/usePlateSolver.ts";
import { useSkyraEngine } from "../hooks/useSkyraEngine.ts";
import { useSpaceWeather } from "../hooks/useSpaceWeather.ts";
import { useSharedImageIntent } from "../hooks/useSharedImageIntent.ts";
import { useWakeLockAndImmersive } from "../hooks/useWakeLockAndImmersive.ts";
import { apiUrl, shouldUseBackendApi } from "../lib/apiClient.ts";
import { triggerHaptic } from "../lib/haptics.ts";
import {
  loadObservationEntries,
  removeObservationEntry,
  upsertObservationEntry,
  type ObservationEntry
} from "../lib/observationLog.ts";
import {
  buildShareUrl,
  loadInitialViewPreferences,
  saveViewPreferences,
  type DesktopHudLayout
} from "../lib/urlState.ts";

const QUICK_FOV_STOPS = [110, 70, 40, 15, 4] as const;

const IDLE_POLAR_ALIGNMENT: PolarScopeAlignment = {
  hemisphere: "north",
  poleName: "Polaris",
  starHourAngleHours: 0,
  clockHours: 12,
  clockAngleDeg: 0,
  kochabAngleDeg: 180,
  poleAltitudeDeg: 0,
  angularOffsetArcmin: 44
};

function formatSignedDeg(value: number): string {
  return (Math.abs(value) < 0.05 ? 0 : value).toFixed(1);
}

function formatWholeDeg(value: number): string {
  return String(Math.round(Math.abs(value) < 0.5 ? 0 : value));
}

function formatOpticsEquiv(fovDeg: number): string {
  if (fovDeg < 2.2) return "~1200mm";
  if (fovDeg < 5.5) return "~400mm";
  if (fovDeg < 12) return "~200mm";
  return "~10x binos";
}

interface BackBridgeWindow extends Window {
  __skyraOnBack?: () => boolean;
}

export function App() {
  const initialPrefs = useMemo(() => loadInitialViewPreferences(), []);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const {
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
    customCatalogCount,
    importCustomCatalog,
    clearCustomCatalog,
    hasSatellitesLoaded,
    setObserver,
    setTimeConfig,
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
    setNightMode: setEngineNightMode,
    setSatellitesVisible,
    setFovDeg,
    setSensorQuaternion,
    setArMode,
    setFramingConfig,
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
    setSolvedPhotoFootprint,
    setCommunityAtlasFootprints,
    unprojectClientPointToEq,
    captureSkySnapshotDataUrl,
    getPlateSolverConstellations,
    getPlateSolverDsos
  } = useSkyraEngine(canvasRef, labelCanvasRef, {
    initialObserver: initialPrefs.observer,
    ...(initialPrefs.fovDeg !== undefined ? { initialFovDeg: initialPrefs.fovDeg } : {}),
    ...(initialPrefs.simulationTimeMs !== undefined
      ? { initialTimeMs: initialPrefs.simulationTimeMs }
      : {})
  });

  const {
    gyroEnabled,
    arEnabled,
    azimuthOffsetDeg,
    sensorSourceLabel,
    sensorNotice,
    adjustAzimuthOffset,
    alignAzimuthToTarget,
    resetAzimuthOffset,
    clearNotice,
    pauseGyro,
    toggleGyro,
    toggleAr
  } = useDeviceSensors({
    videoRef,
    onOrientationQuat: setSensorQuaternion,
    onArModeChange: setArMode
  });

  const { immersiveHudHidden, toggleImmersiveHud } = useWakeLockAndImmersive(true, true);

  const [nightMode, setNightMode] = useState(initialPrefs.nightMode);
  const [desktopLayout, setDesktopLayout] = useState<DesktopHudLayout>(initialPrefs.desktopLayout);
  const [timePaused, setTimePaused] = useState(false);
  const [timeScaleIdx, setTimeScaleIdx] = useState(0);
  const isDesktop = useIsDesktop();
  const sidebarActive = isDesktop && desktopLayout === "sidebar";
  const [gridMode, setGridModeState] = useState<GridMode>(initialPrefs.gridMode);
  const [lastActiveGridMode, setLastActiveGridMode] = useState<Exclude<GridMode, "off">>(
    initialPrefs.gridMode === "off" ? "altaz" : initialPrefs.gridMode
  );
  const [viewMode, setViewModeState] = useState<SkyViewMode>("sky");
  const [observationEntries, setObservationEntries] = useState<readonly ObservationEntry[]>([]);
  const [labelsEnabled, setLabelsEnabled] = useState(initialPrefs.labelsEnabled);
  const [constellationsEnabled, setConstellationsEnabled] = useState(initialPrefs.constellationsEnabled);
  const [constellationArtEnabled, setConstellationArtEnabled] = useState(initialPrefs.constellationArtEnabled);
  const [atmosphereEnabled, setAtmosphereEnabled] = useState(initialPrefs.atmosphereEnabled);
  const [satellitesEnabled, setSatellitesEnabled] = useState(initialPrefs.satellitesEnabled);
  const [bortleClass, setBortleState] = useState(initialPrefs.bortleClass);
  const [starMagOffset, setStarMagOffsetState] = useState(initialPrefs.starMagOffset);
  const [starBrightnessScale, setStarBrightnessScaleState] = useState(initialPrefs.starBrightnessScale);
  const [wizardEquipment, setWizardEquipment] = useState<ObservingEquipment>("all");
  const [observerState, setObserverState] = useState<ObserverLocation>(initialPrefs.observer);
  const [locationLabel, setLocationLabel] = useState(initialPrefs.locationLabel);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [dockPlannerTab, setDockPlannerTab] = useState<UnifiedPlannerTab>("tonight");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [gyroHintVisible, setGyroHintVisible] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const noteSaveTimersRef = useRef<Map<string, number>>(new Map());
  const observationEntriesRef = useRef<readonly ObservationEntry[]>([]);
  observationEntriesRef.current = observationEntries;
  const plannerPresence = useAnimatedPresence(plannerOpen, 380);
  const [displaySelection, setDisplaySelection] = useState(enrichedSelection);
  const selectionPresence = useAnimatedPresence(enrichedSelection !== null, 340);
  const [passAlertsMode, setPassAlertsMode] = useState<PassAlertsMode>("off");
  const passAlertsActive = passAlertsMode !== "off";
  const localAlertTimerRef = useRef<number | null>(null);
  const catalogWarnedRef = useRef(false);

  useEffect(() => {
    if (enrichedSelection) {
      setDisplaySelection(enrichedSelection);
    }
  }, [enrichedSelection]);

  const showToast = useCallback((message: string) => {
    setActionToast(message);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setActionToast(null);
      toastTimerRef.current = null;
    }, 1800);
  }, []);

  useEffect(() => {
    const timers = noteSaveTimersRef.current;
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      if (localAlertTimerRef.current !== null) {
        window.clearTimeout(localAlertTimerRef.current);
      }
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  useEffect(() => {
    const el = headerRef.current;
    if (el) {
      el.inert = immersiveHudHidden;
    }
  }, [immersiveHudHidden]);
  const [framing, setFraming] = useState<FramingConfig>(() => {
    const first = CAMERA_SENSOR_PRESETS[0];
    return {
      enabled: false,
      mode: "sensor",
      sensorId: first?.id ?? "full-frame",
      sensorWidthMm: first?.widthMm ?? 36,
      sensorHeightMm: first?.heightMm ?? 24,
      focalLengthMm: 200,
      rotationDeg: 0,
      ocularPresetId: "dob8-25mm",
      telescopeApertureMm: 200,
      telescopeFocalLengthMm: 1200,
      eyepieceFocalLengthMm: 25,
      eyepieceAfovDeg: 52,
      barlowFactor: 1,
      telradEnabled: false
    };
  });
  const [skyCulture, setSkyCultureState] = useState<SkyCultureMode>(initialPrefs.skyCulture);
  const [horizonProfile, setHorizonProfileState] = useState<HorizonProfile>(initialPrefs.horizonProfile);
  const [groundMode, setGroundModeState] = useState<GroundMode>(initialPrefs.groundMode);
  const [hipsBand, setHipsBandState] = useState<HipsSurveyBand>(initialPrefs.hipsBand);
  const [shareCopied, setShareCopied] = useState(false);
  const [showPerfOverlay, setShowPerfOverlay] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const appliedDeepTargetRef = useRef(false);
  const [matcherOpen, setMatcherOpen] = useState(false);
  const [openGalleryTrigger, setOpenGalleryTrigger] = useState(0);
  const [photoOverlayActive, setPhotoOverlayActive] = useState(false);
  const [photoFootprintActive, setPhotoFootprintActive] = useState(false);
  const [photoOverlayOptions, setPhotoOverlayOptions] = useState<PhotoOverlayRenderOptions>(
    DEFAULT_PHOTO_OVERLAY_OPTIONS
  );
  const [matcherFramingApplied, setMatcherFramingApplied] = useState(false);
  const [solveHistory, setSolveHistory] = useState<readonly SolveHistoryEntry[]>([]);
  const [rulerActive, setRulerActive] = useState(false);

  const plateSolver = usePlateSolver({
    getConstellations: getPlateSolverConstellations,
    getDsos: getPlateSolverDsos
  });

  const matcherConstellations = useMemo(
    () => (matcherOpen ? getPlateSolverConstellations() : []),
    [getPlateSolverConstellations, matcherOpen]
  );

  useEffect(() => {
    if (matcherOpen) {
      plateSolver.warmIndex();
      void loadSolveHistory().then(setSolveHistory);
    }
  }, [matcherOpen, plateSolver.warmIndex]);

  const activeAutoMaskGrid = plateSolver.extraction?.autoMaskGrid ?? null;
  useEffect(() => {
    setPhotoOverlayOptions((prev) =>
      prev.bottomMaskPct === plateSolver.horizonMaskBottomPct &&
      prev.autoMaskGrid === activeAutoMaskGrid
        ? prev
        : {
            ...prev,
            bottomMaskPct: plateSolver.horizonMaskBottomPct,
            autoMaskGrid: activeAutoMaskGrid
          }
    );
  }, [activeAutoMaskGrid, plateSolver.horizonMaskBottomPct]);

  useEffect(() => {
    setMatcherFramingApplied(false);
    if (!plateSolver.solution || !plateSolver.imageElement) {
      setSolvedPhotoOverlay(null, null);
      setPhotoOverlayActive(false);
      if (!plateSolver.solution) {
        setSolvedPhotoFootprint(null);
        setPhotoFootprintActive(false);
      }
      return;
    }
    if (photoOverlayActive) {
      setSolvedPhotoOverlay(
        plateSolver.imageElement,
        plateSolver.solution.projection,
        photoOverlayOptions
      );
    }
    if (photoFootprintActive) {
      setSolvedPhotoFootprint(plateSolver.solution.projection);
    }
    if (!plateSolver.isRestored) {
      void saveSolveToHistory(
        plateSolver.photoName ?? "skyra-photo",
        plateSolver.solution,
        plateSolver.imageElement,
        plateSolver.extraction
      ).then(setSolveHistory);
    }
  }, [plateSolver.extraction, plateSolver.imageElement, plateSolver.isRestored, plateSolver.photoName, plateSolver.solution, setSolvedPhotoFootprint, setSolvedPhotoOverlay]);

  const ephemerisMinuteBucket = Math.floor(telemetry.simulationTimeMs / 60_000);
  const indiaMode = useMemo(
    () => isIndiaLocation(observerState, locationLabel),
    [locationLabel, observerState]
  );
  const panchang = useMemo(() => {
    if (!indiaMode || !Number.isFinite(ephemerisMinuteBucket)) return null;
    return computeVedicPanchang(new Date(ephemerisMinuteBucket * 60_000 + 30_000));
  }, [ephemerisMinuteBucket, indiaMode]);
  const plannerActive = (sidebarActive && !immersiveHudHidden) || plannerPresence.mounted;
  const weather = useAstroWeather(observerState, plannerActive);
  const spaceWeather = useSpaceWeather();
  const moonConditions = plannerActive ? getMoonConditions() : { phaseFraction: null, altitudeDeg: null };
  const stationPasses = useMemo(() => {
    if (!plannerActive || !Number.isFinite(ephemerisMinuteBucket) || !Number.isFinite(observerState.latitudeDeg)) {
      return [];
    }
    return getUpcomingStationPasses(indiaMode);
  }, [ephemerisMinuteBucket, getUpcomingStationPasses, indiaMode, observerState.latitudeDeg, plannerActive]);

  useEffect(() => {
    if (catalogWarning && !catalogWarnedRef.current) {
      catalogWarnedRef.current = true;
      showToast(catalogWarning);
    }
  }, [catalogWarning, showToast]);
  const tonightHighlights = useMemo<readonly TonightHighlightItem[]>(() => {
    if (!plannerActive || !Number.isFinite(ephemerisMinuteBucket) || !Number.isFinite(observerState.latitudeDeg)) {
      return [];
    }
    const allTargets = getAllTargets();
    const moonTarget = allTargets.find((t) => t.id === "moon");
    return selectTonightHighlights(allTargets, {
      bortleClass,
      equipment: wizardEquipment,
      moonUnitPosition: moonTarget?.unitPosition ?? null
    });
  }, [bortleClass, ephemerisMinuteBucket, getAllTargets, observerState.latitudeDeg, plannerActive, wizardEquipment]);

  const calibrationTarget = useMemo(() => {
    if (!gyroEnabled) return null;
    if (selectedObject && selectedObject.horizontal.altitudeDeg > 4) {
      return { name: selectedObject.name, unitPosition: selectedObject.unitPosition };
    }
    const all = getAllTargets();
    const moon = all.find((t) => t.id === "moon" && (t.altitudeDeg ?? -90) > 4);
    if (moon) return { name: moon.name, unitPosition: moon.unitPosition };
    const polaris = all.find((t) => t.name === "Polaris" && (t.altitudeDeg ?? -90) > 4);
    if (polaris) return { name: polaris.name, unitPosition: polaris.unitPosition };
    const bright = all.find((t) => t.kind === "star" && (t.altitudeDeg ?? -90) > 12);
    return bright ? { name: bright.name, unitPosition: bright.unitPosition } : null;
  }, [getAllTargets, gyroEnabled, selectedObject]);
  const upcomingEvents = useMemo(() => {
    if (!plannerActive || !Number.isFinite(ephemerisMinuteBucket) || !Number.isFinite(observerState.latitudeDeg)) {
      return [];
    }
    return getUpcomingEvents();
  }, [ephemerisMinuteBucket, getUpcomingEvents, observerState.latitudeDeg, plannerActive]);

  const polarAlignment = useMemo(() => {
    if (!plannerActive || !Number.isFinite(ephemerisMinuteBucket) || !Number.isFinite(observerState.latitudeDeg)) {
      return IDLE_POLAR_ALIGNMENT;
    }
    return getPolarAlignment();
  }, [ephemerisMinuteBucket, getPolarAlignment, observerState.latitudeDeg, plannerActive]);

  const prepareCameraMove = useCallback((): "ar" | "paused_gyro" | "manual" => {
    if (arEnabled) return "ar";
    if (gyroEnabled) {
      pauseGyro();
      return "paused_gyro";
    }
    return "manual";
  }, [arEnabled, gyroEnabled, pauseGyro]);

  const handleZoomToSelected = useCallback(() => {
    const targetName = displaySelection?.target.name ?? selectedObject?.name ?? "target";
    const mode = prepareCameraMove();
    if (mode === "ar") {
      triggerHaptic("light");
      const guideMsg = offscreenGuide
        ? `Follow arrow to ${offscreenGuide.label} (${String(offscreenGuide.angularDeg)}° away)`
        : `${targetName} is in view — aim device at target`;
      showToast(guideMsg);
      setAnnouncement(guideMsg);
      return;
    }
    zoomToSelected();
    if (mode === "paused_gyro") {
      showToast(`Gyro paused — centering on ${targetName}`);
      setAnnouncement(`Gyro paused and centered on ${targetName}`);
    }
  }, [displaySelection, offscreenGuide, prepareCameraMove, selectedObject, showToast, zoomToSelected]);

  const handleToggleTrack = useCallback(() => {
    const targetName = displaySelection?.target.name ?? selectedObject?.name ?? "target";
    const mode = prepareCameraMove();
    if (mode === "ar") {
      showToast("Turn off AR to lock camera tracking");
      setAnnouncement("Camera tracking is unavailable while Live AR is active");
      return;
    }
    toggleTrackSelected();
    if (mode === "paused_gyro") {
      showToast(`Gyro paused — tracking ${targetName}`);
      setAnnouncement(`Gyro paused and tracking ${targetName}`);
    }
  }, [displaySelection, prepareCameraMove, selectedObject, showToast, toggleTrackSelected]);

  const handleFlyToTarget = useCallback(
    (target: Parameters<typeof flyToTarget>[0]) => {
      const mode = prepareCameraMove();
      flyToTarget(target);
      if (mode === "ar") {
        showToast(`AR guide set to ${target.name} — follow arrow`);
        setAnnouncement(`Selected ${target.name} in AR guide mode`);
      } else if (mode === "paused_gyro") {
        showToast(`Gyro paused — centering on ${target.name}`);
      }
    },
    [flyToTarget, prepareCameraMove, showToast]
  );

  const handleJumpToNextPass = useCallback(
    (noradId: number, label = "station pass") => {
      const hadAr = arEnabled;
      const hadGyro = gyroEnabled && !arEnabled;
      const ok = jumpToNextPass(noradId, {
        onPassFound: () => {
          if (hadGyro) {
            pauseGyro();
          }
        }
      });
      if (ok && hadAr) {
        showToast(`Jumped to ${label} — follow arrow in AR`);
      } else if (ok && hadGyro) {
        showToast(`Gyro paused — tracking ${label}`);
      }
      setAnnouncement(
        ok
          ? `Jumped to next overhead pass for ${label}`
          : "No upcoming pass above 10 degrees found within 72 hours"
      );
    },
    [arEnabled, gyroEnabled, jumpToNextPass, pauseGyro, showToast]
  );

  const handleCaptureLiveSky = useCallback(() => {
    const dataUrl = captureSkySnapshotDataUrl();
    if (!dataUrl) {
      showToast("Sky snapshot is unavailable while canvas is still initializing");
      return;
    }
    void plateSolver.solvePhotoSource(
      dataUrl,
      "Live Skyra Viewport",
      "auto",
      telemetry.simulationTimeMs
    );
  }, [captureSkySnapshotDataUrl, plateSolver, showToast, telemetry.simulationTimeMs]);

  const handleUploadMatchFile = useCallback(
    (file: File) => {
      void plateSolver.solvePhotoSource(file, file.name);
    },
    [plateSolver]
  );

  useSharedImageIntent((file) => {
    setMatcherOpen(true);
    void plateSolver.solvePhotoSource(file, file.name);
  });

  const handleChangeMatcherFovHint = useCallback(
    (mode: PlateFovHintMode) => {
      plateSolver.retryWithFovHint(mode);
    },
    [plateSolver]
  );

  const handleChangeHorizonMask = useCallback(
    (maskMode: HorizonMaskMode) => {
      plateSolver.retryWithHorizonMask(maskMode);
      if (photoOverlayActive && typeof maskMode === "number") {
        setSolvedPhotoOverlayOptions({ bottomMaskPct: maskMode });
      }
    },
    [photoOverlayActive, plateSolver, setSolvedPhotoOverlayOptions]
  );

  const handleChangeExcludeRects = useCallback(
    (rects: readonly NormalizedMaskRect[]) => {
      plateSolver.retryWithExcludeRects(rects);
    },
    [plateSolver]
  );

  const handleChangeParityMode = useCallback(
    (mode: PlateParityMode) => {
      plateSolver.retryWithParityMode(mode);
    },
    [plateSolver]
  );

  const handleChangeChannelMode = useCallback(
    (mode: "auto" | "luminance" | "green") => {
      plateSolver.retryWithChannelMode(mode);
    },
    [plateSolver]
  );

  const handleToggleDeepIndex = useCallback(() => {
    plateSolver.retryWithDeepIndex(!plateSolver.useDeepIndex);
  }, [plateSolver]);

  const handleDeepSearch = useCallback(() => {
    plateSolver.retryWithDeepSearch();
  }, [plateSolver]);

  const handleCheckPlanetsAtCurrentTime = useCallback(() => {
    const nextMs = plateSolver.planetsTimestampMs !== null ? null : telemetry.simulationTimeMs;
    plateSolver.retryWithPlanetsTimestamp(nextMs);
  }, [plateSolver, telemetry.simulationTimeMs]);

  const handleJumpSolvedSky = useCallback(() => {
    const sol = plateSolver.solution;
    if (!sol) return;
    setViewModeState("sky");
    const mode = prepareCameraMove();
    flyToUnitEquatorial(sol.projection.centerEq, Math.min(115, Math.max(2, sol.fovHeightDeg)));
    setMatcherOpen(false);
    showToast(
      mode === "paused_gyro"
        ? "Gyro paused — centered view on solved photo"
        : mode === "ar"
          ? "Turn off AR to fly directly to solved region"
          : "Centered view on solved sky photo"
    );
  }, [flyToUnitEquatorial, plateSolver.solution, prepareCameraMove, showToast]);

  const handleTogglePhotoOverlay = useCallback(() => {
    const sol = plateSolver.solution;
    const img = plateSolver.imageElement;
    if (!sol || !img) return;
    const next = !photoOverlayActive;
    setPhotoOverlayActive(next);
    if (next) {
      setViewModeState("sky");
      prepareCameraMove();
      setSolvedPhotoOverlay(img, sol.projection, photoOverlayOptions);
      flyToUnitEquatorial(sol.projection.centerEq, Math.min(115, Math.max(2, sol.fovHeightDeg)));
      showToast("3D celestial sphere photo overlay active");
    } else {
      setSolvedPhotoOverlay(null, null);
      showToast("Cleared 3D photo overlay");
    }
  }, [
    flyToUnitEquatorial,
    photoOverlayActive,
    photoOverlayOptions,
    plateSolver.imageElement,
    plateSolver.solution,
    prepareCameraMove,
    setSolvedPhotoOverlay,
    showToast
  ]);

  const handleChangePhotoOverlayOptions = useCallback(
    (patch: Partial<PhotoOverlayRenderOptions>) => {
      setPhotoOverlayOptions((prev) => ({ ...prev, ...patch }));
      if (photoOverlayActive) {
        setSolvedPhotoOverlayOptions(patch);
      }
    },
    [photoOverlayActive, setSolvedPhotoOverlayOptions]
  );

  const handleApplyMatcherTime = useCallback(
    (utcTimeMs: number, label: string) => {
      setTimePaused(true);
      setTimeConfig({ simulationTimeMs: utcTimeMs, paused: true });
      showToast(`Clock set to ${label}`);
    },
    [setTimeConfig, showToast]
  );

  const handleApplyMatcherSite = useCallback(
    (loc: ObserverLocation, label: string) => {
      setObserverState(loc);
      setLocationLabel(label);
      setObserver(loc);
      showToast(`Observer moved to ${label}`);
    },
    [setObserver, showToast]
  );

  const handleApplyMatcherTimeAndSite = useCallback(
    (utcTimeMs: number, loc: ObserverLocation, label: string) => {
      setObserverState(loc);
      setLocationLabel(label);
      setObserver(loc);
      setTimePaused(true);
      setTimeConfig({ simulationTimeMs: utcTimeMs, paused: true });
      const sol = plateSolver.solution;
      if (sol) {
        setViewModeState("sky");
        flyToUnitEquatorial(sol.projection.centerEq, Math.min(115, Math.max(2, sol.fovHeightDeg)));
      }
      showToast(`Synced Skyra time & GPS site (${label})`);
    },
    [flyToUnitEquatorial, plateSolver.solution, setObserver, setTimeConfig, showToast]
  );

  const handleApplySolvedFraming = useCallback(() => {
    const sol = plateSolver.solution;
    if (!sol) return;
    setFraming((prev) => buildSyncedOpticsFraming(sol, prev));
    setMatcherFramingApplied(true);
    showToast("Synced photo FOV & roll to Optics reticle");
  }, [plateSolver.solution, showToast]);

  const handleSelectSolvedTarget = useCallback(
    (target: SearchableTarget) => {
      setViewModeState("sky");
      handleFlyToTarget(target);
      setMatcherOpen(false);
    },
    [handleFlyToTarget]
  );

  const handleTogglePhotoFootprint = useCallback(() => {
    const sol = plateSolver.solution;
    if (!sol) return;
    const next = !photoFootprintActive;
    setPhotoFootprintActive(next);
    if (next) {
      setViewModeState("sky");
      setSolvedPhotoFootprint(sol.projection);
      showToast("Solved sky footprint outline shown");
    } else {
      setSolvedPhotoFootprint(null);
      showToast("Cleared sky footprint outline");
    }
  }, [photoFootprintActive, plateSolver.solution, setSolvedPhotoFootprint, showToast]);

  const handleJumpHistoryEntry = useCallback(
    (entry: SolveHistoryEntry) => {
      setViewModeState("sky");
      prepareCameraMove();
      const unitEq = raDecToUnitCartesian(entry.centerRaHours, entry.centerDecDeg);
      flyToUnitEquatorial(unitEq, Math.min(115, Math.max(2, entry.fovHeightDeg)));
      setMatcherOpen(false);
      showToast(`Jumped to ${entry.photoName}`);
    },
    [flyToUnitEquatorial, prepareCameraMove, showToast]
  );

  const handleDeleteHistoryEntry = useCallback((id: string) => {
    void deleteSolveHistoryEntry(id).then(setSolveHistory);
  }, []);

  const handleClearSolvedPhoto = useCallback(() => {
    plateSolver.clearPhoto();
    setPhotoOverlayActive(false);
    setPhotoFootprintActive(false);
    setSolvedPhotoOverlay(null, null);
    setSolvedPhotoFootprint(null);
    setMatcherFramingApplied(false);
  }, [plateSolver, setSolvedPhotoFootprint, setSolvedPhotoOverlay]);

  const handleUpdateTime = useCallback(
    (cfg: { readonly simulationTimeMs?: number; readonly timeScale?: number; readonly paused?: boolean }) => {
      if (cfg.paused !== undefined) setTimePaused(cfg.paused);
      if (cfg.timeScale !== undefined) {
        const idx = ([1, 60, 1000, 10000] as const).indexOf(
          cfg.timeScale as 1 | 60 | 1000 | 10000
        );
        if (idx >= 0) setTimeScaleIdx(idx);
      }
      setTimeConfig(cfg);
    },
    [setTimeConfig]
  );

  const handleChangeDesktopLayout = useCallback((layout: DesktopHudLayout) => {
    setDesktopLayout(layout);
    if (layout === "sidebar") setPlannerOpen(false);
  }, []);

  const handleUpdateObservationNote = useCallback((id: string, note: string) => {
    const nextEntries = observationEntriesRef.current.map((e) =>
      e.id === id ? { ...e, note } : e
    );
    const updated = nextEntries.find((e) => e.id === id);
    if (!updated) return;
    observationEntriesRef.current = nextEntries;
    setObservationEntries(nextEntries);
    const prevTimer = noteSaveTimersRef.current.get(id);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
    }
    const timer = window.setTimeout(() => {
      noteSaveTimersRef.current.delete(id);
      void upsertObservationEntry(updated);
    }, 250);
    noteSaveTimersRef.current.set(id, timer);
  }, []);

  const handleDeleteObservation = useCallback((id: string) => {
    const prevTimer = noteSaveTimersRef.current.get(id);
    if (prevTimer !== undefined) {
      window.clearTimeout(prevTimer);
      noteSaveTimersRef.current.delete(id);
    }
    const nextEntries = observationEntriesRef.current.filter((e) => e.id !== id);
    observationEntriesRef.current = nextEntries;
    setObservationEntries(nextEntries);
    void removeObservationEntry(id).then((entries) => {
      observationEntriesRef.current = entries;
      setObservationEntries(entries);
    });
  }, []);

  const handleCenterObservation = useCallback(
    (entry: ObservationEntry) => {
      setViewModeState("sky");
      const mode = prepareCameraMove();
      flyToUnitEquatorial(entry.unitPosition, 10);
      if (mode === "ar") {
        showToast("Turn off AR to fly directly to logged target");
      } else if (mode === "paused_gyro") {
        showToast(`Gyro paused — centering on ${entry.name}`);
      }
    },
    [flyToUnitEquatorial, prepareCameraMove, showToast]
  );

  const handleAimAtPole = useCallback(() => {
    setViewModeState("sky");
    const mode = prepareCameraMove();
    aimAtCelestialPole();
    if (mode === "ar") {
      showToast("Turn off AR to slew to celestial pole");
      return;
    }
    if (mode === "paused_gyro") {
      showToast("Gyro paused — aimed at celestial pole");
    }
    setAnnouncement("Aimed camera at celestial pole for polar alignment");
  }, [aimAtCelestialPole, prepareCameraMove, showToast]);

  const handleJumpToEvent = useCallback(
    (event: Parameters<typeof jumpToAstroEvent>[0]) => {
      setViewModeState("sky");
      const mode = prepareCameraMove();
      jumpToAstroEvent(event);
      if (mode === "ar") {
        showToast(`Jumped to ${event.title} — follow arrow in AR`);
      } else if (mode === "paused_gyro") {
        showToast(`Gyro paused — jumped to ${event.title}`);
      }
      setAnnouncement(`Jumped to ${event.title}`);
    },
    [jumpToAstroEvent, prepareCameraMove, showToast]
  );

  const handleEnablePassAlerts = useCallback(async () => {
    if (localAlertTimerRef.current !== null) {
      window.clearTimeout(localAlertTimerRef.current);
      localAlertTimerRef.current = null;
    }
    if (passAlertsMode !== "off") {
      setPassAlertsMode("off");
      showToast("Station pass alerts turned off");
      return false;
    }

    let notifPerm: NotificationPermission =
      "Notification" in window ? Notification.permission : "denied";
    if ("Notification" in window && notifPerm === "default") {
      notifPerm = await Notification.requestPermission().catch(() => "denied");
    }

    if (shouldUseBackendApi()) {
      try {
        const res = await fetch(apiUrl("/api/alerts/subscribe"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            latitudeDeg: observerState.latitudeDeg,
            longitudeDeg: observerState.longitudeDeg,
            minAltitudeDeg: 15
          })
        });
        if (res.ok) {
          setPassAlertsMode("server");
          showToast("Station pass alerts active");
          setAnnouncement("Station pass alerts enabled for your location");
          return true;
        }
      } catch {
        // Fall through to local browser reminder check.
      }
    }

    if (notifPerm === "granted") {
      const nextPass = stationPasses[0];
      if (nextPass) {
        const delayMs = nextPass.peakTimeMs - Date.now() - 5 * 60_000;
        if (delayMs > 0 && delayMs <= 6 * 3_600_000) {
          localAlertTimerRef.current = window.setTimeout(() => {
            new Notification(`${nextPass.name} overhead soon`, {
              body: `Reaches ${nextPass.maxAltitudeDeg.toFixed(0)}° altitude in ~5 min`
            });
          }, delayMs);
        }
      }
      setPassAlertsMode("local");
      showToast("Server offline — local browser alert enabled");
      setAnnouncement("Local browser station pass alert enabled");
      return true;
    }

    showToast("Server alerts offline — allow notifications for local alerts");
    setAnnouncement("Station pass alerts unavailable offline without notification permission");
    return false;
  }, [observerState.latitudeDeg, observerState.longitudeDeg, passAlertsMode, showToast, stationPasses]);

  const handleChangeLocation = useCallback(
    (loc: ObserverLocation, label: string) => {
      setObserverState(loc);
      setLocationLabel(label);
      setObserver(loc);
      setAnnouncement(`Observer location changed to ${label}`);
    },
    [setObserver]
  );

  const handleShareLink = useCallback(() => {
    const url = buildShareUrl({
      observer: observerState,
      locationLabel,
      bortleClass,
      fovDeg: telemetry.fovDeg,
      nightMode,
      ...(selectedObject ? { targetName: selectedObject.name } : {})
    });
    const clipboard = navigator.clipboard as Clipboard | undefined;
    if (clipboard && typeof clipboard.writeText === "function") {
      void clipboard.writeText(url).catch(() => undefined);
    }
    setShareCopied(true);
    triggerHaptic("success");
    setAnnouncement("Shareable sky link copied to clipboard");
    showToast("Share link copied");
    window.setTimeout(() => {
      setShareCopied(false);
    }, 2000);
  }, [bortleClass, locationLabel, nightMode, observerState, selectedObject, showToast, telemetry.fovDeg]);

  const getSearchTargets = useCallback(() => {
    const base = getAllTargets();
    if (!indiaMode || !panchang) return base;
    const nodeTargets = [panchang.rahu, panchang.ketu].map((node) => ({
      id: node.name === "Rahu" ? "node-rahu" : "node-ketu",
      name: `${node.name} (${node.sanskrit})`,
      subtitle: `Lunar Node · ${node.rashi.name} (${node.nakshatra.name})`,
      searchHint: `${node.name} ${node.sanskrit} Lunar Node Grahan Vedic India`,
      kind: "constellation" as const,
      magnitude: 1.0,
      unitPosition: node.unitPosition
    }));
    return [...nodeTargets, ...base];
  }, [getAllTargets, indiaMode, panchang]);

  const activeSelection = enrichedSelection ?? displaySelection;
  const objectInfoActionProps = activeSelection
    ? {
        panchang,
        spaceWeather,
        isTracking,
        pathVisible,
        pathMode,
        ...(arEnabled ? { trackDisabledReason: "Turn off AR to lock camera tracking" } : {}),
        isSavedInLog: observationEntries.some((e) => e.id === activeSelection.target.id),
        currentFovDeg: telemetry.fovDeg,
        onZoomIn: handleZoomToSelected,
        onToggleTrack: handleToggleTrack,
        onTogglePath: toggleTargetPath,
        onToggleAnalemma: toggleSolarAnalemma,
        onSaveToLog: () => {
          const entry: ObservationEntry = {
            id: activeSelection.target.id,
            name: activeSelection.target.name,
            kind: activeSelection.target.kind,
            raHours: activeSelection.target.raHours,
            decDeg: activeSelection.target.decDeg,
            magnitude: activeSelection.target.magnitude,
            ...(activeSelection.moonSeparationDeg !== undefined
              ? { moonSeparationDeg: activeSelection.moonSeparationDeg }
              : {}),
            unitPosition: activeSelection.target.unitPosition,
            note: "",
            savedAtMs: Date.now()
          };
          void upsertObservationEntry(entry).then(setObservationEntries);
          triggerHaptic("success");
          showToast(`Saved ${activeSelection.target.name} to log`);
          setAnnouncement(`Saved ${activeSelection.target.name} to observation log`);
        },
        onJumpToNextPass: (noradId: number) => {
          handleJumpToNextPass(noradId, activeSelection.target.name);
        },
        onSelectFov: setFovDeg,
        onClose: clearSelection
      }
    : null;

  const sharedWorkspaceProps = {
    framing,
    polarAlignment,
    selection: enrichedSelection,
    observationEntries,
    weatherLoading: weather.loading,
    weatherHours: weather.hours,
    weatherUnavailable: weather.unavailable,
    weatherStale: weather.stale,
    weatherUpdatedAtMs: weather.updatedAtMs,
    onRetryWeather: weather.retry,
    moonPhaseFraction: moonConditions.phaseFraction,
    moonAltitudeDeg: moonConditions.altitudeDeg,
    bortleClass,
    observerLatitudeDeg: observerState.latitudeDeg,
    darknessSummary,
    spaceWeather,
    customCatalogCount,
    onImportCustomCatalog: (rawText: string) => {
      const result = importCustomCatalog(rawText);
      if (result.addedCount > 0) {
        showToast(`Plotted ${String(result.addedCount)} custom targets on sky`);
      }
      return result;
    },
    onClearCustomCatalog: () => {
      clearCustomCatalog();
      showToast("Cleared custom catalog targets");
    },
    indiaMode,
    panchang,
    onLocatePanchangNode: (node: "rahu" | "ketu") => {
      if (!panchang) return;
      const snap = node === "rahu" ? panchang.rahu : panchang.ketu;
      setViewModeState("sky");
      handleFlyToTarget({
        id: node === "rahu" ? "node-rahu" : "node-ketu",
        name: `${snap.name} (${snap.sanskrit})`,
        subtitle: `Lunar Node · ${snap.rashi.name}`,
        kind: "constellation",
        magnitude: 1.0,
        unitPosition: snap.unitPosition
      });
    },
    onLocateMoonNakshatra: () => {
      if (!panchang) return;
      setViewModeState("sky");
      setConstellationsEnabled(true);
      setSkyCultureState("nakshatras");
      setSkyCulture("nakshatras");
      handleFlyToTarget({
        id: `nak-${panchang.moonNakshatra.id}`,
        name: `${panchang.moonNakshatra.name} (${panchang.moonNakshatra.sanskrit})`,
        subtitle: `Nakshatra · ${panchang.moonNakshatra.rashi}`,
        kind: "constellation",
        magnitude: 2.0,
        unitPosition: panchang.moonNakshatra.center
      });
    },
    tleStatus,
    onRefreshTles: async () => {
      const source = await refreshTles();
      showToast(
        source === "live"
          ? "Live TLE orbital data updated"
          : "Live TLE unreachable — using cached feed"
      );
    },
    stationPasses,
    highlights: tonightHighlights,
    equipment: wizardEquipment,
    upcomingEvents,
    alertsActive: passAlertsActive,
    alertsMode: passAlertsMode,
    onChangeEquipment: setWizardEquipment,
    onSelectHighlight: (target: Parameters<typeof flyToTarget>[0]) => {
      setViewModeState("sky");
      handleFlyToTarget(target);
    },
    onMountPointerChange: setMountCoordinates,
    onUpdateObservationNote: handleUpdateObservationNote,
    onDeleteObservation: handleDeleteObservation,
    onCenterObservation: handleCenterObservation,
    onAimAtPole: handleAimAtPole,
    onJumpToEvent: handleJumpToEvent,
    onEnablePassAlerts: handleEnablePassAlerts,
    onChangeFraming: setFraming,
    onFitFramingFov: setFovDeg,
    onJumpToPass: (noradId: number) => {
      handleJumpToNextPass(noradId, "next station pass");
    }
  };

  const communityAtlas = useCommunityAtlas({
    viewMode,
    centerRaHours: telemetry.centerRaHours,
    centerDecDeg: telemetry.centerDecDeg,
    fovDeg: telemetry.fovDeg,
    setCommunityAtlasFootprints,
    setSolvedPhotoOverlay,
    flyToUnitEquatorial,
    onActiveOverlayChange: setPhotoOverlayActive,
    onToast: showToast
  });

  const sharedOverlayControlsProps = {
    labelsEnabled,
    constellationsEnabled,
    constellationArtEnabled,
    gridEnabled: gridMode !== "off",
    gridMode,
    skyCulture,
    horizonProfile,
    groundMode,
    viewMode,
    hipsBand,
    atmosphereEnabled,
    satellitesEnabled,
    atlasEnabled: communityAtlas.enabled,
    nightMode,
    isDaylight: telemetry.isDaylight,
    paused: timePaused,
    scaleIdx: timeScaleIdx,
    simulationTimeMs: telemetry.simulationTimeMs,
    lstHours: telemetry.lstHours,
    starMagOffset,
    starBrightnessScale,
    onChangeStarMagOffset: setStarMagOffsetState,
    onChangeStarBrightnessScale: setStarBrightnessScaleState,
    onChangeSkyCulture: (culture: SkyCultureMode) => {
      setSkyCultureState(culture);
      setSkyCulture(culture);
    },
    onChangeHorizonProfile: (profile: HorizonProfile) => {
      setHorizonProfileState(profile);
      setHorizonProfile(profile);
    },
    onChangeGroundMode: (mode: GroundMode) => {
      setGroundModeState(mode);
      setGroundMode(mode);
      showToast(
        mode === "translucent"
          ? "Horizon: Translucent (dimmed sky below)"
          : mode === "solid"
            ? "Horizon: Solid ground"
            : "Horizon: Off (360° sky)"
      );
    },
    onCycleGroundMode: () => {
      triggerHaptic("light");
      const next: GroundMode =
        groundMode === "translucent" ? "solid" : groundMode === "solid" ? "off" : "translucent";
      setGroundModeState(next);
      setGroundMode(next);
      showToast(
        next === "translucent"
          ? "Horizon: Translucent (dimmed sky below)"
          : next === "solid"
            ? "Horizon: Solid ground"
            : "Horizon: Off (360° sky)"
      );
    },
    onChangeGridMode: setGridModeState,
    onChangeViewMode: setViewModeState,
    onChangeHipsBand: setHipsBandState,
    onResetToNow: () => {
      showToast("Reset to live time");
    },
    onToggleLabels: () => {
      triggerHaptic("light");
      setLabelsEnabled((prev) => !prev);
    },
    onToggleConstellations: () => {
      triggerHaptic("light");
      setConstellationsEnabled((prev) => !prev);
    },
    onToggleConstellationArt: () => {
      triggerHaptic("light");
      const next = !constellationArtEnabled;
      setConstellationArtEnabled(next);
      showToast(next ? "Constellation artwork on" : "Constellation artwork off");
    },
    onToggleGrid: () => {
      triggerHaptic("light");
      const next = gridMode === "off" ? lastActiveGridMode : "off";
      setGridModeState(next);
      showToast(next === "off" ? "Grid hidden" : "Coordinate grid shown");
    },
    onToggleAtmosphere: () => {
      triggerHaptic("light");
      setAtmosphereEnabled((prev) => !prev);
    },
    onToggleSatellites: () => {
      triggerHaptic("light");
      setSatellitesEnabled((prev) => !prev);
    },
    onToggleAtlas: () => {
      triggerHaptic("light");
      communityAtlas.toggleAtlas();
    },
    onToggleImmersiveHud: () => {
      triggerHaptic("light");
      toggleImmersiveHud();
      showToast("Tap Show HUD to restore controls");
    },
    onToggleNightMode: () => {
      triggerHaptic("light");
      const next = !nightMode;
      setNightMode(next);
      showToast(next ? "Normal night sky preview" : "Daylight sky restored");
    },
    onUpdateTime: handleUpdateTime
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sharedPlateId = params.get("plate")?.trim();
    if (!sharedPlateId) return;
    const sharedToken = params.get("token")?.trim();
    setMatcherOpen(true);
    void fetchGalleryPlateById(sharedPlateId, sharedToken)
      .then((plate) => {
        void plateSolver.openGalleryPlate(plate).catch((err: unknown) => {
          showToast(err instanceof Error ? err.message : "Could not open shared plate");
        });
        showToast(`Loaded shared plate "${plate.title}"`);
      })
      .catch((err: unknown) => {
        showToast(err instanceof Error ? err.message : "Could not load shared plate link");
      });
  }, []);

  useEffect(() => {
    void loadObservationEntries().then(setObservationEntries);
  }, []);

  useEffect(() => {
    setFramingConfig(framing);
  }, [framing, setFramingConfig]);

  useEffect(() => {
    setEngineNightMode(telemetry.isDaylight && nightMode);
  }, [nightMode, setEngineNightMode, telemetry.isDaylight]);

  useEffect(() => {
    setGridMode(gridMode);
    if (gridMode !== "off") setLastActiveGridMode(gridMode);
  }, [gridMode, setGridMode]);

  useEffect(() => {
    setViewMode(viewMode);
  }, [viewMode, setViewMode]);

  useEffect(() => {
    setHipsSurveyBand(hipsBand);
  }, [hipsBand, setHipsSurveyBand]);

  useEffect(() => {
    setSkyCulture(skyCulture);
  }, [setSkyCulture, skyCulture]);

  useEffect(() => {
    setHorizonProfile(horizonProfile);
  }, [horizonProfile, setHorizonProfile]);

  useEffect(() => {
    setGroundMode(groundMode);
  }, [groundMode, setGroundMode]);

  useEffect(() => {
    setLabelsVisible(labelsEnabled);
  }, [labelsEnabled, setLabelsVisible]);

  useEffect(() => {
    setConstellationsVisible(constellationsEnabled);
  }, [constellationsEnabled, setConstellationsVisible]);

  useEffect(() => {
    setConstellationArtVisible(constellationArtEnabled);
  }, [constellationArtEnabled, setConstellationArtVisible]);

  useEffect(() => {
    setAtmosphereVisible(atmosphereEnabled);
  }, [atmosphereEnabled, setAtmosphereVisible]);

  useEffect(() => {
    setSatellitesVisible(satellitesEnabled);
  }, [satellitesEnabled, setSatellitesVisible]);

  useEffect(() => {
    setBortleClass(bortleClass);
  }, [bortleClass, setBortleClass]);

  useEffect(() => {
    registerCompassCalibrator(adjustAzimuthOffset);
    return () => {
      registerCompassCalibrator(null);
    };
  }, [adjustAzimuthOffset, registerCompassCalibrator]);

  useEffect(() => {
    setBottomLeftCardReserved(!sidebarActive && selectionPresence.mounted && Boolean(displaySelection));
  }, [displaySelection, selectionPresence.mounted, setBottomLeftCardReserved, sidebarActive]);

  useEffect(() => {
    saveViewPreferences({
      lat: observerState.latitudeDeg,
      lon: observerState.longitudeDeg,
      label: locationLabel,
      bortle: bortleClass,
      night: nightMode,
      desktopLayout,
      labels: labelsEnabled,
      constellations: constellationsEnabled,
      constellationArt: constellationArtEnabled,
      atmosphere: atmosphereEnabled,
      satellites: satellitesEnabled,
      gridMode,
      skyCulture,
      horizonProfile,
      groundMode,
      hipsBand,
      starMagOffset,
      starBrightnessScale
    });
  }, [
    atmosphereEnabled,
    bortleClass,
    constellationArtEnabled,
    constellationsEnabled,
    desktopLayout,
    gridMode,
    hipsBand,
    horizonProfile,
    groundMode,
    labelsEnabled,
    locationLabel,
    nightMode,
    observerState,
    satellitesEnabled,
    skyCulture,
    starBrightnessScale,
    starMagOffset
  ]);

  useEffect(() => {
    setStarMagOffset(starMagOffset);
  }, [setStarMagOffset, starMagOffset]);

  useEffect(() => {
    setStarBrightnessScale(starBrightnessScale);
  }, [setStarBrightnessScale, starBrightnessScale]);

  useEffect(() => {
    if (appliedDeepTargetRef.current) return;
    if (loadState.status !== "ready" || !initialPrefs.targetName) return;

    const query = initialPrefs.targetName.toLowerCase();
    const candidates = getAllTargets();
    const exact = candidates.find((t) => t.name.toLowerCase() === query);
    const partial =
      exact ??
      candidates.find(
        (t) =>
          t.name.toLowerCase().includes(query) ||
          (t.searchHint?.toLowerCase().includes(query) ?? false)
      );

    if (partial) {
      appliedDeepTargetRef.current = true;
      flyToTarget(partial);
    } else if (hasSatellitesLoaded) {
      appliedDeepTargetRef.current = true;
    }
  }, [flyToTarget, getAllTargets, hasSatellitesLoaded, initialPrefs.targetName, loadState.status]);

  useEffect(() => {
    if (!gyroEnabled) {
      setGyroHintVisible(false);
      return;
    }
    setGyroHintVisible(true);
    const timer = window.setTimeout(() => {
      setGyroHintVisible(false);
    }, 4000);
    return () => {
      window.clearTimeout(timer);
    };
  }, [gyroEnabled]);

  useEffect(() => {
    if (selectedObject) {
      triggerHaptic("light");
      document.title = `${selectedObject.name} — Skyra`;
      setAnnouncement(
        `Selected ${selectedObject.name}, magnitude ${selectedObject.magnitude.toFixed(1)}`
      );
    } else {
      document.title = "Skyra — 3D Interactive Planetarium";
      setAnnouncement("");
    }
  }, [selectedObject]);

  useEffect(() => {
    const win = window as BackBridgeWindow;
    win.__skyraOnBack = () => {
      if (mobileSearchOpen) {
        triggerHaptic("light");
        setMobileSearchOpen(false);
        return true;
      }
      if (plannerOpen) {
        triggerHaptic("light");
        setPlannerOpen(false);
        return true;
      }
      if (selectedObject) {
        triggerHaptic("light");
        clearSelection();
        return true;
      }
      if (viewMode === "orrery") {
        triggerHaptic("light");
        setViewModeState("sky");
        return true;
      }
      if (immersiveHudHidden) {
        triggerHaptic("light");
        toggleImmersiveHud();
        return true;
      }
      return false;
    };
    return () => {
      delete win.__skyraOnBack;
    };
  }, [clearSelection, immersiveHudHidden, mobileSearchOpen, plannerOpen, selectedObject, toggleImmersiveHud, viewMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape" && rulerActive) {
        setRulerActive(false);
        return;
      }
      if (e.key === "Escape" && selectedObject) {
        clearSelection();
        return;
      }
      if (e.shiftKey && (e.key === "D" || e.key === "d")) {
        setShowPerfOverlay((prev) => !prev);
      } else if (e.key === "m" || e.key === "M") {
        setRulerActive((prev) => {
          const next = !prev;
          showToast(next ? "Angular ruler on (drag between stars)" : "Angular ruler off");
          return next;
        });
      } else if ((e.key === "n" || e.key === "N") && telemetry.isDaylight) {
        setNightMode((prev) => !prev);
      } else if (e.key === "g" || e.key === "G") {
        setGridModeState((prev) => (prev === "off" ? lastActiveGridMode : "off"));
      } else if (e.key === "l" || e.key === "L") {
        setLabelsEnabled((prev) => !prev);
      } else if (e.key === "c" || e.key === "C") {
        setConstellationsEnabled((prev) => !prev);
      } else if (e.key === "i" || e.key === "I") {
        setConstellationArtEnabled((prev) => {
          const next = !prev;
          showToast(next ? "Constellation artwork on" : "Constellation artwork off");
          return next;
        });
      } else if (e.key === "h" || e.key === "H") {
        toggleImmersiveHud();
      } else if (e.key === "a" || e.key === "A") {
        setAtmosphereEnabled((prev) => !prev);
      } else if (e.key === "u" || e.key === "U") {
        setGroundModeState((prev) => {
          const next: GroundMode =
            prev === "translucent" ? "solid" : prev === "solid" ? "off" : "translucent";
          showToast(
            next === "translucent"
              ? "Horizon: Translucent (dimmed sky below)"
              : next === "solid"
                ? "Horizon: Solid ground"
                : "Horizon: Off (360° sky)"
          );
          return next;
        });
      } else if (e.key === "s" || e.key === "S") {
        setSatellitesEnabled((prev) => !prev);
      } else if (e.key === "y" || e.key === "Y") {
        if (!isDesktop) void toggleGyro();
      } else if (e.key === "r" || e.key === "R") {
        if (!isDesktop) void toggleAr();
      } else if (e.key === "p" || e.key === "P") {
        if (!sidebarActive) setPlannerOpen((prev) => !prev);
      } else if (e.key === "AudioVolumeUp" || e.key === "AudioVolumeDown") {
        const next =
          e.key === "AudioVolumeUp"
            ? Math.max(0.25, telemetry.fovDeg * 0.72)
            : Math.min(120, telemetry.fovDeg * 1.38);
        setFovDeg(next);
      }
    };
    const onHardwareZoom = (e: Event) => {
      const detail = (e as CustomEvent<{ readonly direction?: "in" | "out" }>).detail;
      if (!detail.direction) return;
      const next =
        detail.direction === "in"
          ? Math.max(0.25, telemetry.fovDeg * 0.72)
          : Math.min(120, telemetry.fovDeg * 1.38);
      triggerHaptic("light");
      setFovDeg(next);
      showToast(`FOV ${next < 1 ? next.toFixed(2) : next.toFixed(0)}°`);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("skyra-hardware-zoom", onHardwareZoom);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("skyra-hardware-zoom", onHardwareZoom);
    };
  }, [clearSelection, isDesktop, lastActiveGridMode, rulerActive, selectedObject, setFovDeg, showToast, sidebarActive, telemetry.fovDeg, telemetry.isDaylight, toggleAr, toggleGyro, toggleImmersiveHud]);

  return (
    <main className="flex h-dvh w-screen overflow-hidden bg-(--skyra-bg-canvas)">
      <div className="relative h-full min-w-0 flex-1 overflow-hidden">
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${
          arEnabled ? "block" : "hidden"
        }`}
      />
      <canvas
        ref={canvasRef}
        aria-label="Interactive 3D Night Sky. Drag to pan and scroll to zoom."
        className="relative z-0 block h-full w-full touch-none cursor-grab active:cursor-grabbing"
      />
      <canvas
        ref={labelCanvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {viewMode === "sky" && telemetry.fovDeg < 18 && !framing.enabled && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <svg
            width="28"
            height="28"
            viewBox="0 0 28 28"
            fill="none"
            className="text-sky-300/45"
          >
            <circle cx="14" cy="14" r="7" stroke="currentColor" strokeWidth="1" />
            <path d="M14 2V7M14 21V26M2 14H7M21 14H26" stroke="currentColor" strokeWidth="1" />
          </svg>
        </div>
      )}

      {offscreenGuide &&
        viewMode === "sky" &&
        (!plannerOpen || sidebarActive) &&
        !mobileSearchOpen &&
        !immersiveHudHidden && (
          <OffscreenTargetArrow guide={offscreenGuide} onFocusTarget={handleZoomToSelected} />
        )}

      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      <header
        ref={headerRef}
        aria-hidden={immersiveHudHidden}
        className={`${
          immersiveHudHidden ? "pointer-events-none -translate-y-4 opacity-0" : "pointer-events-none opacity-100"
        } absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-2 pl-[max(0.75rem,env(safe-area-inset-left))] transition-all duration-300 sm:gap-3 sm:p-5`}
      >
        <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-1.5 sm:flex-none sm:gap-4">
          <div className="flex min-w-0 items-center gap-1 sm:hidden">
            <p
              aria-label="Camera orientation telemetry"
              className="inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-(--skyra-radius-pill) border border-(--skyra-border) bg-(--skyra-surface) px-2.5 text-[10px] font-medium tabular-nums tracking-wide text-(--skyra-text-secondary) backdrop-blur-xl"
            >
              {formatWholeDeg(telemetry.altitudeDeg)}° · {formatWholeDeg(telemetry.azimuthDeg)}°
            </p>
            <HudButton
              variant="surface"
              shape="pill"
              onClick={() => {
                triggerHaptic("light");
                const next =
                  QUICK_FOV_STOPS.find((stop) => stop < telemetry.fovDeg - 2) ?? QUICK_FOV_STOPS[0];
                setFovDeg(next);
              }}
              aria-label={`Field of view ${telemetry.fovDeg.toFixed(1)} degrees, tap to zoom`}
              title={`Tap to cycle FOV${telemetry.fovDeg < 18 ? ` (${formatOpticsEquiv(telemetry.fovDeg)})` : ""}`}
              className="h-9 min-h-0 shrink-0 gap-1 whitespace-nowrap px-2.5 text-[10px] tabular-nums transition-transform active:scale-95"
            >
              <ZoomIn size={11} strokeWidth={1.5} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
              <span>{telemetry.fovDeg < 1 ? telemetry.fovDeg.toFixed(2) : telemetry.fovDeg.toFixed(0)}°</span>
            </HudButton>
          </div>
          <span className="hidden text-xs font-semibold tracking-[0.22em] uppercase text-(--skyra-text-primary) drop-shadow sm:inline">
            Skyra
          </span>
          <SearchPanel
            getTargets={getSearchTargets}
            onSelectTarget={handleFlyToTarget}
            onOpenPhotoMatcher={() => {
              setMatcherOpen(true);
            }}
            mobileOpen={mobileSearchOpen}
            onMobileOpenChange={setMobileSearchOpen}
          />
          {showPerfOverlay && (
            <span className="hidden text-[11px] tabular-nums text-(--skyra-text-muted) md:inline">
              {telemetry.fps} FPS · {telemetry.starCount.toLocaleString()} stars
            </span>
          )}
        </div>

        {!sidebarActive && (
        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <div
            role="group"
            aria-label="Desktop HUD layout"
            className="hidden items-center gap-0.5 rounded-(--skyra-radius-pill) border border-(--skyra-border) bg-(--skyra-surface) p-0.5 backdrop-blur-xl lg:inline-flex"
          >
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                handleChangeDesktopLayout("sidebar");
              }}
              aria-pressed={desktopLayout === "sidebar"}
              data-tip="Pin observatory controls to fixed right sidebar"
              className={`inline-flex min-h-7 items-center gap-1 rounded-(--skyra-radius-pill) px-2.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                desktopLayout === "sidebar"
                  ? "bg-sky-400/20 text-(--skyra-text-primary)"
                  : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              <PanelRight size={12} strokeWidth={1.5} aria-hidden="true" />
              <span>Sidebar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                handleChangeDesktopLayout("dock");
              }}
              aria-pressed={desktopLayout === "dock"}
              data-tip="Float compact controls at bottom"
              className={`inline-flex min-h-7 items-center gap-1 rounded-(--skyra-radius-pill) px-2.5 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) ${
                desktopLayout === "dock"
                  ? "bg-sky-400/20 text-(--skyra-text-primary)"
                  : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              <LayoutGrid size={12} strokeWidth={1.5} aria-hidden="true" />
              <span>Dock</span>
            </button>
          </div>
          <LocationPopover
            bortleClass={bortleClass}
            initialLabel={locationLabel}
            initialLocation={observerState}
            onChangeLocation={handleChangeLocation}
            onChangeBortle={setBortleState}
          />
          <HudButton
            variant="surface"
            shape="pill"
            className="h-9 min-h-0 w-9 shrink-0 px-0 sm:h-auto sm:min-h-8 sm:w-auto sm:px-3"
            onClick={handleShareLink}
            aria-label="Copy shareable sky link"
            data-tip="Copy shareable sky link (site, target, FOV & time)"
          >
            {shareCopied ? (
              <Check size={14} strokeWidth={1.5} className="text-emerald-400" aria-hidden="true" />
            ) : (
              <Share2 size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{shareCopied ? "Copied" : "Share"}</span>
          </HudButton>
        </div>
        )}
      </header>

      <p
        aria-label="Camera orientation telemetry"
        className={`${plannerOpen || immersiveHudHidden ? "hidden" : "hidden sm:block lg:hidden"} pointer-events-none absolute top-16 left-5 rounded-(--skyra-radius-pill) border border-(--skyra-border) bg-(--skyra-surface) px-3 py-1 text-[10px] font-medium tabular-nums tracking-wide text-(--skyra-text-secondary) backdrop-blur-xl`}
      >
        {viewMode === "orrery" ? (
          "3D Orrery · Heliocentric View"
        ) : (
          <>
            Alt {formatSignedDeg(telemetry.altitudeDeg)}° · Az {formatSignedDeg(telemetry.azimuthDeg)}° · FOV{" "}
            {telemetry.fovDeg < 1 ? telemetry.fovDeg.toFixed(2) : telemetry.fovDeg.toFixed(1)}°
          </>
        )}
      </p>

      {(viewMode === "orrery" || gyroEnabled || sensorNotice || ((photoOverlayActive || photoFootprintActive) && !matcherOpen)) && (
        <div className="pointer-events-none absolute inset-x-0 top-[calc(4.1rem+env(safe-area-inset-top))] z-10 flex flex-col items-center gap-1.5 px-3 sm:top-18 sm:px-5">
          {(photoOverlayActive || photoFootprintActive) && !matcherOpen && (
            <HudPanel variant="pill" className="pointer-events-auto flex items-center gap-2 px-3 py-1 text-[11px] text-(--skyra-text-secondary)">
              <Layers size={12} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
              <span className="tabular-nums">
                {photoOverlayActive
                  ? `Photo Overlay · ${String(Math.round(photoOverlayOptions.opacity * 100))}%`
                  : "Sky Footprint Outline"}
              </span>
              <HudButton
                variant="dock"
                onClick={() => {
                  setMatcherOpen(true);
                }}
                className="min-h-6 px-2 py-0.5 text-[10px]"
              >
                Inspect
              </HudButton>
              <HudButton
                variant="ghost"
                onClick={() => {
                  setPhotoOverlayActive(false);
                  setPhotoFootprintActive(false);
                  setSolvedPhotoOverlay(null, null);
                  setSolvedPhotoFootprint(null);
                }}
                aria-label="Clear 3D photo overlay and footprint"
                className="min-h-6 px-1.5 py-0.5 text-[10px]"
              >
                <X size={12} strokeWidth={1.5} aria-hidden="true" />
              </HudButton>
            </HudPanel>
          )}
          {viewMode === "orrery" && (
            <HudPanel variant="pill" className="pointer-events-auto flex items-center gap-2 px-3 py-1 text-[11px] text-(--skyra-text-secondary)">
              <span>3D Orrery · Drag to orbit · Pinch/scroll to zoom</span>
              <HudButton
                variant="dock"
                onClick={() => {
                  setViewModeState("sky");
                }}
                className="min-h-7 px-2.5 py-0.5 text-[10px] sm:min-h-6 sm:px-2"
              >
                Exit to Sky
              </HudButton>
            </HudPanel>
          )}

          {(gyroEnabled || sensorNotice) && (
            <HudPanel
              variant={sensorNotice ? "control" : "pill"}
              role="status"
              aria-live="polite"
              className={
                sensorNotice
                  ? "skyra-sheet-enter pointer-events-auto flex w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs leading-snug text-(--skyra-text-secondary) sm:w-auto sm:justify-center sm:rounded-(--skyra-radius-pill) sm:px-3 sm:py-1 sm:text-[11px]"
                  : "skyra-sheet-enter pointer-events-auto flex w-auto items-center gap-2 px-3 py-1 text-[11px] text-(--skyra-text-secondary) transition-all duration-300"
              }
            >
              {sensorNotice ? (
                <span className="min-w-0 flex-1 sm:flex-initial">{sensorNotice}</span>
              ) : (
                <span className="tabular-nums">
                  {sensorSourceLabel} {azimuthOffsetDeg >= 0 ? "+" : ""}
                  {azimuthOffsetDeg.toFixed(1)}°{gyroHintVisible ? " · Swipe to align" : ""}
                </span>
              )}
              {gyroEnabled && calibrationTarget && (
                <HudButton
                  variant="dock"
                  onClick={() => {
                    const q = computeSkyQuaternion(
                      new Date(telemetry.simulationTimeMs),
                      observerState
                    );
                    const hor = unitCartesianToHorizontal(
                      rotateVecByQuaternion(q, calibrationTarget.unitPosition)
                    );
                    alignAzimuthToTarget(hor.azimuthDeg, telemetry.azimuthDeg);
                    triggerHaptic("success");
                    showToast(`Compass aligned to ${calibrationTarget.name}`);
                  }}
                  aria-label={`Align compass to ${calibrationTarget.name}`}
                  className="min-h-7 gap-1 px-2 py-0.5 text-[10px] sm:min-h-6"
                >
                  <Compass size={11} strokeWidth={1.5} aria-hidden="true" />
                  <span>Align {calibrationTarget.name}</span>
                </HudButton>
              )}
              {gyroEnabled && Math.abs(azimuthOffsetDeg) > 0.1 && (
                <HudButton
                  variant="dock"
                  onClick={resetAzimuthOffset}
                  aria-label="Reset compass azimuth offset"
                  className="min-h-7 px-2.5 py-0.5 text-[10px] sm:min-h-6 sm:px-2"
                >
                  <RotateCcw size={11} strokeWidth={1.5} aria-hidden="true" />
                  <span>Reset</span>
                </HudButton>
              )}
              {sensorNotice && (
                <HudButton
                  variant="ghost"
                  onClick={clearNotice}
                  aria-label="Dismiss sensor notice"
                  className="min-h-8 min-w-8 shrink-0 rounded-full p-0 sm:min-h-6 sm:min-w-6 sm:px-1 sm:py-0.5"
                >
                  <X size={13} strokeWidth={1.5} aria-hidden="true" />
                </HudButton>
              )}
            </HudPanel>
          )}
        </div>
      )}

      {loadState.status === "loading" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <HudPanel variant="pill" className="px-4 py-2 text-xs text-(--skyra-text-secondary)">
            Loading star catalog...
          </HudPanel>
        </div>
      )}

      {!sidebarActive && plannerPresence.mounted && (
        <div className="fixed inset-0 z-40 flex items-end justify-center sm:pointer-events-none sm:absolute sm:inset-auto sm:top-18 sm:right-5 sm:z-20 sm:block">
          <div
            aria-hidden="true"
            onClick={() => {
              setPlannerOpen(false);
            }}
            style={{
              transition: "opacity 340ms ease-out",
              opacity: plannerPresence.visible ? 1 : 0
            }}
            className="absolute inset-0 bg-slate-950/70 sm:hidden"
          />
          <div
            style={{
              transform: plannerPresence.visible
                ? "translate3d(0, 0, 0)"
                : "translate3d(0, 100%, 0)",
              transition: "transform 380ms cubic-bezier(0.32, 0.72, 0, 1)"
            }}
            className={`w-full will-change-transform sm:w-auto sm:transition-opacity sm:duration-200 ${
              plannerPresence.visible
                ? "sm:opacity-100"
                : "pointer-events-none sm:opacity-0"
            }`}
          >
            <Suspense fallback={null}>
              <AstroPlannerPanel
                {...sharedWorkspaceProps}
                activeTab={dockPlannerTab}
                skyOptions={sharedOverlayControlsProps}
                onChangeTab={setDockPlannerTab}
                onClose={() => {
                  setPlannerOpen(false);
                }}
              />
            </Suspense>
          </div>
        </div>
      )}

      {immersiveHudHidden ? (
        <div className="pointer-events-auto fixed right-[max(0.75rem,env(safe-area-inset-right))] bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30">
          <HudButton
            variant="surface"
            shape="pill"
            onClick={() => {
              triggerHaptic("light");
              toggleImmersiveHud();
            }}
            aria-label="Restore sky HUD controls"
            className="min-h-10 gap-1.5 px-3 text-xs opacity-75 hover:opacity-100"
          >
            <Eye size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Show HUD</span>
          </HudButton>
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:gap-3 sm:px-5 sm:pb-5">
        {!sidebarActive && selectionPresence.mounted && displaySelection && objectInfoActionProps && (
          <div
            style={{
              transform: selectionPresence.visible
                ? "translate3d(0, 0, 0)"
                : "translate3d(0, 28px, 0)",
              opacity: selectionPresence.visible ? 1 : 0,
              transition:
                "transform 340ms cubic-bezier(0.32, 0.72, 0, 1), opacity 240ms ease-out"
            }}
            className={`${plannerOpen ? "hidden lg:block" : "block"} will-change-transform ${
              selectionPresence.visible ? "" : "pointer-events-none"
            }`}
          >
            <ObjectInfoCard
              {...objectInfoActionProps}
              selection={displaySelection}
            />
          </div>
        )}

        {!plannerOpen && !displaySelection && communityAtlas.enabled && viewMode === "sky" && (
          <div className="mb-2 flex justify-start">
            <Suspense fallback={null}>
              <LiveAtlasStrip
                plates={communityAtlas.plates}
                inViewCount={communityAtlas.inViewCount}
                loading={communityAtlas.loading}
                error={communityAtlas.error}
                highlightedId={communityAtlas.highlightedId}
                projectedId={communityAtlas.projectedPlateId}
                onHoverPlate={communityAtlas.setHighlightedId}
                onFlyTo={(unitEq, fovDeg) => {
                  setViewModeState("sky");
                  prepareCameraMove();
                  flyToUnitEquatorial(unitEq, fovDeg);
                }}
                onProjectPlate={(plate) => {
                  setViewModeState("sky");
                  prepareCameraMove();
                  void communityAtlas.projectPlateOnSky(plate);
                }}
                onAnalyzePlate={(plate) => {
                  setMatcherOpen(true);
                  void plateSolver.openGalleryPlate(plate);
                }}
                onOpenGallery={() => {
                  setOpenGalleryTrigger((n) => n + 1);
                  setMatcherOpen(true);
                }}
                onRefresh={communityAtlas.refreshAtlas}
                onClose={communityAtlas.toggleAtlas}
              />
            </Suspense>
          </div>
        )}

        {!plannerOpen && !displaySelection && (
          <>
            <ApkUpdateBanner />
            <InstallAppBanner />
          </>
        )}

        <div className="flex flex-col items-center justify-between gap-3 md:flex-row md:items-end md:justify-center md:gap-2.5 lg:justify-between lg:gap-4">
          <p
            aria-label="Camera center orientation telemetry"
            data-tip="Camera center Altitude, Azimuth & Field of View"
            className="hidden shrink-0 whitespace-nowrap rounded-full border border-(--skyra-border) bg-(--skyra-surface-elevated) px-2.5 py-1 text-[11px] font-medium tabular-nums tracking-wide text-(--skyra-text-secondary) backdrop-blur-md lg:order-1 lg:block"
          >
            {viewMode === "orrery" ? (
              "3D Orrery · Heliocentric View"
            ) : (
              <>
                View Alt {formatSignedDeg(telemetry.altitudeDeg)}° · Az {formatSignedDeg(telemetry.azimuthDeg)}° · FOV{" "}
                {telemetry.fovDeg < 1 ? telemetry.fovDeg.toFixed(2) : telemetry.fovDeg.toFixed(1)}°
                {telemetry.fovDeg < 18 ? ` · ${formatOpticsEquiv(telemetry.fovDeg)}` : ""}
              </>
            )}
          </p>

          {!sidebarActive && (
          <div className="order-1 flex w-full min-w-0 max-w-full justify-center md:w-auto lg:order-2 lg:flex-1 lg:justify-center">
            <ObservatoryDock
              {...sharedOverlayControlsProps}
              gyroEnabled={gyroEnabled}
              arEnabled={arEnabled}
              plannerOpen={plannerOpen}
              onOpenSearch={() => {
                triggerHaptic("light");
                setMobileSearchOpen(true);
              }}
              onToggleGyro={() => {
                triggerHaptic("medium");
                void toggleGyro();
              }}
              onToggleAr={() => {
                triggerHaptic("medium");
                void toggleAr();
              }}
              onTogglePlanner={() => {
                triggerHaptic("light");
                setPlannerOpen((prev) => !prev);
              }}
            />
          </div>
          )}

          {!sidebarActive && (
            <div className="lg:order-3">
              <TimeControlPill
                simulationTimeMs={telemetry.simulationTimeMs}
                lstHours={telemetry.lstHours}
                paused={timePaused}
                scaleIdx={timeScaleIdx}
                onUpdateTime={handleUpdateTime}
                onResetToNow={sharedOverlayControlsProps.onResetToNow}
              />
            </div>
          )}
        </div>
        </div>
      )}

      {actionToast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute inset-x-0 bottom-[max(11.25rem,calc(env(safe-area-inset-bottom)+10.75rem))] z-40 flex justify-center px-3 sm:bottom-24"
        >
          <HudPanel
            variant="pill"
            className="skyra-sheet-enter px-3.5 py-1.5 text-[11px] font-medium text-(--skyra-text-primary)"
          >
            {actionToast}
          </HudPanel>
        </div>
      )}

      {loadState.status === "error" && (
        <div
          role="alert"
          className="absolute bottom-24 left-1/2 z-40 flex -translate-x-1/2 items-center gap-3 rounded-(--skyra-radius-control) border border-(--skyra-danger-border) bg-(--skyra-surface-elevated) px-4 py-2.5 text-xs text-(--skyra-danger-text) backdrop-blur-xl"
        >
          <span>{loadState.message} — ensure binary catalog files are available.</span>
          <HudButton
            variant="surface"
            shape="pill"
            className="min-h-7 gap-1 border-(--skyra-danger-border) px-2.5 text-[11px] text-(--skyra-danger-text)"
            onClick={() => {
              window.location.reload();
            }}
          >
            <RotateCcw size={12} strokeWidth={1.5} aria-hidden="true" />
            Retry
          </HudButton>
        </div>
      )}
      </div>

      {sidebarActive && !immersiveHudHidden && (
        <DesktopSidebar
          {...sharedWorkspaceProps}
          {...sharedOverlayControlsProps}
          locationLabel={locationLabel}
          bortleClass={bortleClass}
          observerLocation={observerState}
          shareCopied={shareCopied}
          objectInfoProps={objectInfoActionProps}
          onChangeLocation={handleChangeLocation}
          onChangeBortle={setBortleState}
          onShareLink={handleShareLink}
          onChangeDesktopLayout={handleChangeDesktopLayout}
        />
      )}
      {matcherOpen && (
        <Suspense fallback={null}>
          <SkyPhotoMatcherModal
            open={matcherOpen}
        indexReady={plateSolver.indexReady}
        indexQuadCount={plateSolver.indexQuadCount}
        indexSource={plateSolver.indexSource}
        attemptedPacksCount={plateSolver.attemptedPacksCount}
        bestNearMissSource={plateSolver.bestNearMissSource}
        bestNearMissScore={plateSolver.bestNearMissScore}
        status={plateSolver.status}
        solvedOn={plateSolver.solvedOn}
        cloudPayloadBytes={plateSolver.cloudPayloadBytes}
        publishTicket={plateSolver.publishTicket}
        solveMode={plateSolver.solveMode}
        photoName={plateSolver.photoName}
        isFits={plateSolver.isFits}
        sourceListInfo={plateSolver.sourceListInfo ?? null}
        previewUrl={plateSolver.previewUrl}
        imageElement={plateSolver.imageElement}
        width={plateSolver.width}
        height={plateSolver.height}
        decodeMaxDimPx={plateSolver.decodeMaxDimPx}
        horizonMaskMode={plateSolver.horizonMaskMode}
        horizonMaskBottomPct={plateSolver.horizonMaskBottomPct}
        excludeRects={plateSolver.excludeRects}
        parityMode={plateSolver.parityMode}
        channelMode={plateSolver.channelMode}
        useDeepIndex={plateSolver.useDeepIndex}
        deepSearch={plateSolver.deepSearch}
        planetsTimestampMs={plateSolver.planetsTimestampMs}
        currentObserver={observerState}
        currentSimTimeMs={telemetry.simulationTimeMs}
        hintedFovMode={plateSolver.hintedFovMode}
        exif={plateSolver.exif}
        extraction={plateSolver.extraction}
        solution={plateSolver.solution}
        annotations={plateSolver.annotations}
        constellations={matcherConstellations}
            dsos={getPlateSolverDsos()}
        errorMessage={plateSolver.errorMessage}
        overlayActive={photoOverlayActive}
        footprintActive={photoFootprintActive}
        overlayOptions={photoOverlayOptions}
        framingApplied={matcherFramingApplied}
        solveHistory={solveHistory}
        openGalleryTrigger={openGalleryTrigger}
        getRawSourceFile={plateSolver.getRawSourceFile}
        onClose={() => {
          setMatcherOpen(false);
        }}
        onUploadFile={handleUploadMatchFile}
        onUploadSourceList={(file) => {
          void plateSolver.solveSourceListFile(file);
        }}
        onCaptureLiveSky={handleCaptureLiveSky}
        onChangeFovHint={handleChangeMatcherFovHint}
        onChangeHorizonMask={handleChangeHorizonMask}
        onChangeExcludeRects={handleChangeExcludeRects}
        onChangeParityMode={handleChangeParityMode}
        onChangeChannelMode={handleChangeChannelMode}
        onToggleDeepIndex={handleToggleDeepIndex}
        onDeepSearch={handleDeepSearch}
        onCloudSolve={plateSolver.retryWithCloudSolve}
        onChangeSolveMode={plateSolver.changeSolveMode}
        onCheckPlanetsAtCurrentTime={handleCheckPlanetsAtCurrentTime}
        onJumpAndClose={handleJumpSolvedSky}
        onToggleOverlay={handleTogglePhotoOverlay}
        onToggleFootprint={handleTogglePhotoFootprint}
        onChangeOverlayOptions={handleChangePhotoOverlayOptions}
        onApplyFraming={handleApplySolvedFraming}
        onSelectTarget={handleSelectSolvedTarget}
        onApplyTime={handleApplyMatcherTime}
        onApplySite={handleApplyMatcherSite}
        onApplyTimeAndSite={handleApplyMatcherTimeAndSite}
        onJumpHistoryEntry={handleJumpHistoryEntry}
        onOpenHistoryEntry={(entry) => {
          void plateSolver.openHistoryEntry(entry);
        }}
        onAnalyzeGalleryPlate={(plate) => {
          void plateSolver.openGalleryPlate(plate);
        }}
        onDeleteHistoryEntry={handleDeleteHistoryEntry}
            onClearPhoto={handleClearSolvedPhoto}
            onPacksChanged={plateSolver.invalidateExternalPacks}
          />
        </Suspense>
      )}
      <GlobalTooltipLayer />
      <AngularRulerOverlay
        active={rulerActive}
        onExit={() => {
          setRulerActive(false);
        }}
        unprojectClientPointToEq={unprojectClientPointToEq}
      />
    </main>
  );
}
