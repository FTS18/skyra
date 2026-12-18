import {
  CAMERA_SENSOR_PRESETS,
  computeSkyQuaternion,
  rotateVecByQuaternion,
  unitCartesianToHorizontal,
  type FramingConfig,
  type ObserverLocation,
  type PolarScopeAlignment,
  type SkyCultureMode
} from "@skyra/astro-core";
import type { GridMode, HipsSurveyBand, HorizonProfile, SkyViewMode } from "@skyra/sky-engine";
import { HudButton, HudPanel } from "@skyra/ui";
import { Check, Compass, Eye, RotateCcw, Share2, X, ZoomIn } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AstroPlannerPanel } from "../features/planner/AstroPlannerPanel.tsx";
import type { TonightHighlightItem } from "../features/planner/TonightHighlightsSection.tsx";
import { selectTonightHighlights, type ObservingEquipment } from "../features/planner/tonightHighlights.ts";
import { ApkUpdateBanner } from "../features/sky-hud/ApkUpdateBanner.tsx";
import { InstallAppBanner } from "../features/sky-hud/InstallAppBanner.tsx";
import { LocationPopover } from "../features/sky-hud/LocationPopover.tsx";
import { ObjectInfoCard } from "../features/sky-hud/ObjectInfoCard.tsx";
import { ObservatoryDock } from "../features/sky-hud/ObservatoryDock.tsx";
import { OffscreenTargetArrow } from "../features/sky-hud/OffscreenTargetArrow.tsx";
import { SearchPanel } from "../features/sky-hud/SearchPanel.tsx";
import { useAnimatedPresence } from "../hooks/useAnimatedPresence.ts";
import { useAstroWeather } from "../hooks/useAstroWeather.ts";
import { useDeviceSensors } from "../hooks/useDeviceSensors.ts";
import { useSkyraEngine } from "../hooks/useSkyraEngine.ts";
import { useWakeLockAndImmersive } from "../hooks/useWakeLockAndImmersive.ts";
import { apiUrl } from "../lib/apiClient.ts";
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
  saveViewPreferences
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
    telemetry,
    selectedObject,
    offscreenGuide,
    enrichedSelection,
    isTracking,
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
    setSkyCulture,
    setHorizonProfile,
    registerCompassCalibrator,
    flyToTarget,
    zoomToSelected,
    toggleTrackSelected,
    jumpToNextPass,
    jumpToAstroEvent,
    clearSelection,
    getAllTargets,
    getMoonConditions,
    getUpcomingStationPasses,
    getUpcomingEvents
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
    toggleGyro,
    toggleAr
  } = useDeviceSensors({
    videoRef,
    onOrientationQuat: setSensorQuaternion,
    onArModeChange: setArMode
  });

  const { immersiveHudHidden, toggleImmersiveHud } = useWakeLockAndImmersive(true, true);

  const [nightMode, setNightMode] = useState(initialPrefs.nightMode);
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
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [gyroHintVisible, setGyroHintVisible] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const plannerPresence = useAnimatedPresence(plannerOpen, 380);
  const [displaySelection, setDisplaySelection] = useState(enrichedSelection);
  const selectionPresence = useAnimatedPresence(enrichedSelection !== null, 340);
  const [passAlertsActive, setPassAlertsActive] = useState(false);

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
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);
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
  const [hipsBand, setHipsBandState] = useState<HipsSurveyBand>(initialPrefs.hipsBand);
  const [shareCopied, setShareCopied] = useState(false);
  const [showPerfOverlay, setShowPerfOverlay] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const appliedDeepTargetRef = useRef(false);

  const weather = useAstroWeather(observerState, plannerOpen);
  const moonConditions = plannerOpen ? getMoonConditions() : { phaseFraction: null, altitudeDeg: null };
  const stationPasses = useMemo(
    () => (plannerOpen ? getUpcomingStationPasses() : []),
    [getUpcomingStationPasses, plannerOpen]
  );
  const tonightHighlights = useMemo<readonly TonightHighlightItem[]>(() => {
    if (!plannerOpen) return [];
    const allTargets = getAllTargets();
    const moonTarget = allTargets.find((t) => t.id === "moon");
    return selectTonightHighlights(allTargets, {
      bortleClass,
      equipment: wizardEquipment,
      moonUnitPosition: moonTarget?.unitPosition ?? null
    });
  }, [bortleClass, getAllTargets, plannerOpen, wizardEquipment]);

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
  const upcomingEvents = useMemo(
    () => (plannerOpen ? getUpcomingEvents() : []),
    [getUpcomingEvents, plannerOpen]
  );

  const polarAlignment = useMemo(
    () => (plannerOpen ? getPolarAlignment() : IDLE_POLAR_ALIGNMENT),
    [getPolarAlignment, plannerOpen]
  );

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
    saveViewPreferences({
      lat: observerState.latitudeDeg,
      lon: observerState.longitudeDeg,
      label: locationLabel,
      bortle: bortleClass,
      night: nightMode,
      labels: labelsEnabled,
      constellations: constellationsEnabled,
      constellationArt: constellationArtEnabled,
      atmosphere: atmosphereEnabled,
      satellites: satellitesEnabled,
      gridMode,
      skyCulture,
      horizonProfile,
      hipsBand,
      starMagOffset,
      starBrightnessScale
    });
  }, [
    atmosphereEnabled,
    bortleClass,
    constellationArtEnabled,
    constellationsEnabled,
    gridMode,
    hipsBand,
    horizonProfile,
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
      if (e.key === "Escape" && selectedObject) {
        clearSelection();
        return;
      }
      if (e.shiftKey && (e.key === "D" || e.key === "d")) {
        setShowPerfOverlay((prev) => !prev);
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
      } else if (e.key === "s" || e.key === "S") {
        setSatellitesEnabled((prev) => !prev);
      } else if (e.key === "y" || e.key === "Y") {
        void toggleGyro();
      } else if (e.key === "r" || e.key === "R") {
        void toggleAr();
      } else if (e.key === "p" || e.key === "P") {
        setPlannerOpen((prev) => !prev);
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
  }, [clearSelection, selectedObject, setFovDeg, showToast, telemetry.fovDeg, telemetry.isDaylight, toggleAr, toggleGyro, toggleImmersiveHud]);

  return (
    <main className="relative h-dvh w-screen overflow-hidden bg-(--skyra-bg-canvas)">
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
        !plannerOpen &&
        !mobileSearchOpen &&
        !immersiveHudHidden && (
          <OffscreenTargetArrow guide={offscreenGuide} onFocusTarget={zoomToSelected} />
        )}

      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      <header
        className={`${
          immersiveHudHidden ? "pointer-events-none -translate-y-4 opacity-0" : "pointer-events-none opacity-100"
        } absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-2 pl-[max(0.75rem,env(safe-area-inset-left))] transition-all duration-300 sm:gap-3 sm:p-5`}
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
            getTargets={getAllTargets}
            onSelectTarget={flyToTarget}
            mobileOpen={mobileSearchOpen}
            onMobileOpenChange={setMobileSearchOpen}
          />
          {showPerfOverlay && (
            <span className="hidden text-[11px] tabular-nums text-(--skyra-text-muted) md:inline">
              {telemetry.fps} FPS · {telemetry.starCount.toLocaleString()} stars
            </span>
          )}
        </div>

        <div className="pointer-events-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <LocationPopover
            bortleClass={bortleClass}
            initialLabel={locationLabel}
            initialLocation={observerState}
            onChangeLocation={(loc, label) => {
              setObserverState(loc);
              setLocationLabel(label);
              setObserver(loc);
              setAnnouncement(`Observer location changed to ${label}`);
            }}
            onChangeBortle={setBortleState}
          />
          <HudButton
            variant="surface"
            shape="pill"
            className="h-9 min-h-0 w-9 shrink-0 px-0 sm:h-auto sm:min-h-8 sm:w-auto sm:px-3"
            onClick={() => {
              const url = buildShareUrl({
                observer: observerState,
                locationLabel,
                bortleClass,
                fovDeg: telemetry.fovDeg,
                nightMode,
                ...(selectedObject ? { targetName: selectedObject.name } : {})
              });
              window.history.replaceState(null, "", url);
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
            }}
            aria-label="Copy shareable sky link"
            title="Share deep link"
          >
            {shareCopied ? (
              <Check size={14} strokeWidth={1.5} className="text-emerald-400" aria-hidden="true" />
            ) : (
              <Share2 size={14} strokeWidth={1.5} aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{shareCopied ? "Copied" : "Share"}</span>
          </HudButton>
        </div>
      </header>

      <p
        aria-label="Camera orientation telemetry"
        className={`${plannerOpen ? "hidden" : "hidden sm:block lg:hidden"} pointer-events-none absolute top-16 left-5 rounded-(--skyra-radius-pill) border border-(--skyra-border) bg-(--skyra-surface) px-3 py-1 text-[10px] font-medium tabular-nums tracking-wide text-(--skyra-text-secondary) backdrop-blur-xl`}
      >
        Alt {formatSignedDeg(telemetry.altitudeDeg)}° · Az {formatSignedDeg(telemetry.azimuthDeg)}° · FOV{" "}
        {telemetry.fovDeg < 1 ? telemetry.fovDeg.toFixed(2) : telemetry.fovDeg.toFixed(1)}°
      </p>

      {(viewMode === "orrery" || gyroEnabled || sensorNotice) && (
        <div className="pointer-events-none absolute inset-x-0 top-[calc(4.1rem+env(safe-area-inset-top))] z-10 flex flex-col items-center gap-1.5 px-3 sm:top-18 sm:px-5">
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

      {plannerPresence.mounted && (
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
            <AstroPlannerPanel
            framing={framing}
            polarAlignment={polarAlignment}
            selection={enrichedSelection}
            observationEntries={observationEntries}
            weatherLoading={weather.loading}
            weatherHours={weather.hours}
            weatherUnavailable={weather.unavailable}
            moonPhaseFraction={moonConditions.phaseFraction}
            moonAltitudeDeg={moonConditions.altitudeDeg}
            stationPasses={stationPasses}
            highlights={tonightHighlights}
            equipment={wizardEquipment}
            bortleClass={bortleClass}
            upcomingEvents={upcomingEvents}
            skyCulture={skyCulture}
            constellationArtEnabled={constellationArtEnabled}
            horizonProfile={horizonProfile}
            gridMode={gridMode}
            viewMode={viewMode}
            hipsBand={hipsBand}
            starMagOffset={starMagOffset}
            starBrightnessScale={starBrightnessScale}
            alertsActive={passAlertsActive}
            onChangeStarMagOffset={setStarMagOffsetState}
            onChangeStarBrightnessScale={setStarBrightnessScaleState}
            onChangeEquipment={setWizardEquipment}
            onSelectHighlight={(target) => {
              setViewModeState("sky");
              flyToTarget(target);
            }}
            onChangeSkyCulture={(culture) => {
              setSkyCultureState(culture);
              setSkyCulture(culture);
            }}
            onToggleConstellationArt={() => {
              setConstellationArtEnabled((prev) => !prev);
            }}
            onChangeHorizonProfile={(profile) => {
              setHorizonProfileState(profile);
              setHorizonProfile(profile);
            }}
            onChangeGridMode={setGridModeState}
            onChangeViewMode={setViewModeState}
            onChangeHipsBand={setHipsBandState}
            onMountPointerChange={setMountCoordinates}
            onUpdateObservationNote={(id, note) => {
              const targetEntry = observationEntries.find((e) => e.id === id);
              if (!targetEntry) return;
              void upsertObservationEntry({ ...targetEntry, note }).then(setObservationEntries);
            }}
            onDeleteObservation={(id) => {
              void removeObservationEntry(id).then(setObservationEntries);
            }}
            onCenterObservation={(entry) => {
              setViewModeState("sky");
              flyToUnitEquatorial(entry.unitPosition, 10);
            }}
            onAimAtPole={() => {
              setViewModeState("sky");
              aimAtCelestialPole();
              setAnnouncement("Aimed camera at celestial pole for polar alignment");
            }}
            onJumpToEvent={(event) => {
              setViewModeState("sky");
              jumpToAstroEvent(event);
              setAnnouncement(`Jumped to ${event.title}`);
            }}
            onEnablePassAlerts={async () => {
              if ("Notification" in window && Notification.permission === "default") {
                await Notification.requestPermission().catch(() => "default");
              }
              try {
                await fetch(apiUrl("/api/alerts/subscribe"), {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    latitudeDeg: observerState.latitudeDeg,
                    longitudeDeg: observerState.longitudeDeg,
                    minAltitudeDeg: 15
                  })
                });
              } catch {
                // Local pass alert state remains active offline.
              }
              setPassAlertsActive(true);
              setAnnouncement("Station pass alerts enabled for your location");
              return true;
            }}
            onChangeFraming={setFraming}
            onFitFramingFov={setFovDeg}
            onJumpToPass={(noradId) => {
              const ok = jumpToNextPass(noradId);
              setAnnouncement(
                ok
                  ? "Jumped to next station pass"
                  : "No station pass above 10 degrees found within 72 hours"
              );
            }}
            onClose={() => {
              setPlannerOpen(false);
            }}
          />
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
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-2.5 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:gap-3 sm:px-5 sm:pb-5">
        {selectionPresence.mounted && displaySelection && (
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
              selection={displaySelection}
              isTracking={isTracking}
              isSavedInLog={observationEntries.some((e) => e.id === displaySelection.target.id)}
              currentFovDeg={telemetry.fovDeg}
              onZoomIn={zoomToSelected}
              onToggleTrack={toggleTrackSelected}
              onSaveToLog={() => {
                const entry: ObservationEntry = {
                  id: displaySelection.target.id,
                  name: displaySelection.target.name,
                  kind: displaySelection.target.kind,
                  raHours: displaySelection.target.raHours,
                  decDeg: displaySelection.target.decDeg,
                  magnitude: displaySelection.target.magnitude,
                  ...(displaySelection.moonSeparationDeg !== undefined
                    ? { moonSeparationDeg: displaySelection.moonSeparationDeg }
                    : {}),
                  unitPosition: displaySelection.target.unitPosition,
                  note: "",
                  savedAtMs: Date.now()
                };
                void upsertObservationEntry(entry).then(setObservationEntries);
                triggerHaptic("success");
                showToast(`Saved ${displaySelection.target.name} to log`);
                setAnnouncement(`Saved ${displaySelection.target.name} to observation log`);
              }}
              onJumpToNextPass={(noradId) => {
                const ok = jumpToNextPass(noradId);
                setAnnouncement(
                  ok
                    ? `Jumped to next overhead pass for ${displaySelection.target.name}`
                    : `No upcoming pass above 10 degrees found within 72 hours`
                );
              }}
              onSelectFov={setFovDeg}
              onClose={clearSelection}
            />
          </div>
        )}

        {!plannerOpen && !displaySelection && (
          <>
            <ApkUpdateBanner />
            <InstallAppBanner />
          </>
        )}

        <div className="flex flex-col items-center justify-between gap-3 lg:flex-row lg:items-end lg:gap-4">
          <p
            aria-label="Camera center orientation telemetry"
            className="hidden shrink-0 whitespace-nowrap rounded-full border border-(--skyra-border) bg-(--skyra-surface-elevated) px-2.5 py-1 text-[11px] font-medium tabular-nums tracking-wide text-(--skyra-text-secondary) backdrop-blur-md lg:order-1 lg:block"
          >
            View Alt {formatSignedDeg(telemetry.altitudeDeg)}° · Az {formatSignedDeg(telemetry.azimuthDeg)}° · FOV{" "}
            {telemetry.fovDeg < 1 ? telemetry.fovDeg.toFixed(2) : telemetry.fovDeg.toFixed(1)}°
            {telemetry.fovDeg < 18 ? ` · ${formatOpticsEquiv(telemetry.fovDeg)}` : ""}
          </p>

          <div className="order-1 flex w-full min-w-0 max-w-full justify-center lg:order-2 lg:flex-1 lg:justify-center">
            <ObservatoryDock
              labelsEnabled={labelsEnabled}
              constellationsEnabled={constellationsEnabled}
              constellationArtEnabled={constellationArtEnabled}
              gridEnabled={gridMode !== "off"}
              atmosphereEnabled={atmosphereEnabled}
              satellitesEnabled={satellitesEnabled}
              gyroEnabled={gyroEnabled}
              arEnabled={arEnabled}
              immersiveHudHidden={immersiveHudHidden}
              plannerOpen={plannerOpen}
              nightMode={nightMode}
              isDaylight={telemetry.isDaylight}
              simulationTimeMs={telemetry.simulationTimeMs}
              lstHours={telemetry.lstHours}
              starMagOffset={starMagOffset}
              starBrightnessScale={starBrightnessScale}
              onChangeStarMagOffset={setStarMagOffsetState}
              onChangeStarBrightnessScale={setStarBrightnessScaleState}
              onOpenSearch={() => {
                triggerHaptic("light");
                setMobileSearchOpen(true);
              }}
              onResetToNow={() => {
                showToast("Reset to live time");
              }}
              onToggleLabels={() => {
                triggerHaptic("light");
                setLabelsEnabled((prev) => !prev);
              }}
              onToggleConstellations={() => {
                triggerHaptic("light");
                setConstellationsEnabled((prev) => !prev);
              }}
              onToggleConstellationArt={() => {
                triggerHaptic("light");
                const next = !constellationArtEnabled;
                setConstellationArtEnabled(next);
                showToast(next ? "Constellation artwork on" : "Constellation artwork off");
              }}
              onToggleGrid={() => {
                triggerHaptic("light");
                const next = gridMode === "off" ? lastActiveGridMode : "off";
                setGridModeState(next);
                showToast(next === "off" ? "Grid hidden" : "Coordinate grid shown");
              }}
              onToggleAtmosphere={() => {
                triggerHaptic("light");
                setAtmosphereEnabled((prev) => !prev);
              }}
              onToggleSatellites={() => {
                triggerHaptic("light");
                setSatellitesEnabled((prev) => !prev);
              }}
              onToggleGyro={() => {
                triggerHaptic("medium");
                void toggleGyro();
              }}
              onToggleAr={() => {
                triggerHaptic("medium");
                void toggleAr();
              }}
              onToggleImmersiveHud={() => {
                triggerHaptic("light");
                toggleImmersiveHud();
                showToast("Tap Show HUD to restore controls");
              }}
              onTogglePlanner={() => {
                triggerHaptic("light");
                setPlannerOpen((prev) => !prev);
              }}
              onToggleNightMode={() => {
                triggerHaptic("light");
                const next = !nightMode;
                setNightMode(next);
                showToast(next ? "Normal night sky preview" : "Daylight sky restored");
              }}
              onUpdateTime={setTimeConfig}
            />
          </div>

          <div className="hidden w-48 shrink-0 2xl:order-3 2xl:block" aria-hidden="true" />
        </div>
        </div>
      )}

      {actionToast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed inset-x-0 bottom-[max(8.75rem,calc(env(safe-area-inset-bottom)+8.25rem))] z-30 flex justify-center px-3 sm:bottom-20"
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
          className="absolute bottom-24 left-1/2 -translate-x-1/2 rounded-(--skyra-radius-control) border border-(--skyra-danger-border) bg-(--skyra-surface-elevated) px-4 py-2.5 text-xs text-(--skyra-danger-text) backdrop-blur-xl"
        >
          {loadState.message} — run <code>pnpm data:compile</code> to generate binary star data.
        </div>
      )}
    </main>
  );
}
