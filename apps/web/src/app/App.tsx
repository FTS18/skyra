import {
  CAMERA_SENSOR_PRESETS,
  type FramingConfig,
  type ObserverLocation,
  type SkyCultureMode
} from "@skyra/astro-core";
import type { GridMode, HipsSurveyBand, HorizonProfile, SkyViewMode } from "@skyra/sky-engine";
import { HudButton, HudPanel } from "@skyra/ui";
import { Check, RotateCcw, Share2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AstroPlannerPanel } from "../features/planner/AstroPlannerPanel.tsx";
import type { TonightHighlightItem } from "../features/planner/TonightHighlightsSection.tsx";
import { selectTonightHighlights } from "../features/planner/tonightHighlights.ts";
import { LocationPopover } from "../features/sky-hud/LocationPopover.tsx";
import { ObjectInfoCard } from "../features/sky-hud/ObjectInfoCard.tsx";
import { ObservatoryDock } from "../features/sky-hud/ObservatoryDock.tsx";
import { SearchPanel } from "../features/sky-hud/SearchPanel.tsx";
import { useAstroWeather } from "../hooks/useAstroWeather.ts";
import { useDeviceSensors } from "../hooks/useDeviceSensors.ts";
import { useSkyraEngine } from "../hooks/useSkyraEngine.ts";
import { apiUrl } from "../lib/apiClient.ts";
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

function formatSignedDeg(value: number): string {
  return (Math.abs(value) < 0.05 ? 0 : value).toFixed(1);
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
    setAtmosphereVisible,
    setBortleClass,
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
    sensorNotice,
    adjustAzimuthOffset,
    resetAzimuthOffset,
    clearNotice,
    toggleGyro,
    toggleAr
  } = useDeviceSensors({
    videoRef,
    onOrientationQuat: setSensorQuaternion,
    onArModeChange: setArMode
  });

  const [nightMode, setNightMode] = useState(initialPrefs.nightMode);
  const [gridMode, setGridModeState] = useState<GridMode>("off");
  const [lastActiveGridMode, setLastActiveGridMode] = useState<Exclude<GridMode, "off">>("altaz");
  const [viewMode, setViewModeState] = useState<SkyViewMode>("sky");
  const [observationEntries, setObservationEntries] = useState<readonly ObservationEntry[]>([]);
  const [labelsEnabled, setLabelsEnabled] = useState(true);
  const [constellationsEnabled, setConstellationsEnabled] = useState(true);
  const [atmosphereEnabled, setAtmosphereEnabled] = useState(true);
  const [satellitesEnabled, setSatellitesEnabled] = useState(true);
  const [bortleClass, setBortleState] = useState(initialPrefs.bortleClass);
  const [observerState, setObserverState] = useState<ObserverLocation>(initialPrefs.observer);
  const [locationLabel, setLocationLabel] = useState(initialPrefs.locationLabel);
  const [plannerOpen, setPlannerOpen] = useState(false);
  const [passAlertsActive, setPassAlertsActive] = useState(false);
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
  const [skyCulture, setSkyCultureState] = useState<SkyCultureMode>("western");
  const [horizonProfile, setHorizonProfileState] = useState<HorizonProfile>("rural");
  const [hipsBand, setHipsBandState] = useState<HipsSurveyBand>("dss");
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
  const tonightHighlights = useMemo<readonly TonightHighlightItem[]>(
    () => (plannerOpen ? selectTonightHighlights(getAllTargets()) : []),
    [getAllTargets, plannerOpen]
  );
  const upcomingEvents = useMemo(
    () => (plannerOpen ? getUpcomingEvents() : []),
    [getUpcomingEvents, plannerOpen]
  );

  const polarAlignment = useMemo(() => getPolarAlignment(), [getPolarAlignment]);

  useEffect(() => {
    void loadObservationEntries().then(setObservationEntries);
  }, []);

  useEffect(() => {
    setFramingConfig(framing);
  }, [framing, setFramingConfig]);

  useEffect(() => {
    document.documentElement.dataset["nightMode"] = String(nightMode);
    setEngineNightMode(nightMode);
  }, [nightMode, setEngineNightMode]);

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
    setLabelsVisible(labelsEnabled);
  }, [labelsEnabled, setLabelsVisible]);

  useEffect(() => {
    setConstellationsVisible(constellationsEnabled);
  }, [constellationsEnabled, setConstellationsVisible]);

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
      night: nightMode
    });
  }, [bortleClass, locationLabel, nightMode, observerState]);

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
    if (selectedObject) {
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
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (e.key === "Escape" && selectedObject) {
        clearSelection();
        return;
      }
      if (e.shiftKey && (e.key === "D" || e.key === "d")) {
        setShowPerfOverlay((prev) => !prev);
      } else if (e.key === "n" || e.key === "N") {
        setNightMode((prev) => !prev);
      } else if (e.key === "g" || e.key === "G") {
        setGridModeState((prev) => (prev === "off" ? lastActiveGridMode : "off"));
      } else if (e.key === "l" || e.key === "L") {
        setLabelsEnabled((prev) => !prev);
      } else if (e.key === "c" || e.key === "C") {
        setConstellationsEnabled((prev) => !prev);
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
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [clearSelection, selectedObject, toggleAr, toggleGyro]);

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

      <div className="sr-only" aria-live="polite">
        {announcement}
      </div>

      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-3 sm:gap-3 sm:p-5">
        <div className="pointer-events-auto flex min-w-0 flex-1 items-center gap-2 sm:flex-none sm:gap-4">
          <span className="hidden text-xs font-semibold tracking-[0.22em] uppercase text-(--skyra-text-primary) drop-shadow sm:inline">
            Skyra
          </span>
          <SearchPanel getTargets={getAllTargets} onSelectTarget={flyToTarget} />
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
              setAnnouncement("Shareable sky link copied to clipboard");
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
        className={`${plannerOpen ? "hidden" : "block"} pointer-events-none absolute top-14 left-3.5 text-[10px] font-medium tabular-nums tracking-wide text-(--skyra-text-muted) drop-shadow lg:hidden`}
      >
        Alt {formatSignedDeg(telemetry.altitudeDeg)}° · Az {formatSignedDeg(telemetry.azimuthDeg)}° · FOV{" "}
        {telemetry.fovDeg < 1 ? telemetry.fovDeg.toFixed(2) : telemetry.fovDeg.toFixed(1)}°
      </p>

      {(viewMode === "orrery") && (
        <div className="pointer-events-none absolute inset-x-0 top-16 z-10 flex justify-center px-4 sm:top-18">
          <HudPanel variant="pill" className="pointer-events-auto flex items-center gap-2 px-3 py-1 text-[11px] text-(--skyra-text-secondary)">
            <span>3D Heliocentric Orrery · Drag to orbit · Scroll to zoom</span>
            <HudButton
              variant="dock"
              onClick={() => {
                setViewModeState("sky");
              }}
              className="min-h-6 px-2 py-0.5 text-[10px]"
            >
              Exit to Sky
            </HudButton>
          </HudPanel>
        </div>
      )}

      {(gyroEnabled || sensorNotice) && (
        <div className="pointer-events-none absolute inset-x-0 top-16 flex justify-center px-4 sm:top-18">
          <HudPanel
            variant="pill"
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex items-center gap-2 px-3 py-1 text-[11px] text-(--skyra-text-secondary)"
          >
            {sensorNotice ? (
              <span>{sensorNotice}</span>
            ) : (
              <span className="tabular-nums">
                Gyro active · Az offset {azimuthOffsetDeg >= 0 ? "+" : ""}
                {azimuthOffsetDeg.toFixed(1)}° (swipe horizontally to align)
              </span>
            )}
            {gyroEnabled && Math.abs(azimuthOffsetDeg) > 0.1 && (
              <HudButton
                variant="dock"
                onClick={resetAzimuthOffset}
                aria-label="Reset compass azimuth offset"
                className="min-h-6 px-2 py-0.5 text-[10px]"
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
                className="min-h-6 min-w-6 px-1 py-0.5"
              >
                <X size={12} strokeWidth={1.5} aria-hidden="true" />
              </HudButton>
            )}
          </HudPanel>
        </div>
      )}

      {loadState.status === "loading" && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <HudPanel variant="pill" className="px-4 py-2 text-xs text-(--skyra-text-secondary)">
            Loading star catalog...
          </HudPanel>
        </div>
      )}

      {plannerOpen && (
        <div className="pointer-events-none absolute inset-x-4 top-16 z-20 flex justify-end sm:inset-x-auto sm:top-18 sm:right-5">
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
            upcomingEvents={upcomingEvents}
            skyCulture={skyCulture}
            horizonProfile={horizonProfile}
            gridMode={gridMode}
            viewMode={viewMode}
            hipsBand={hipsBand}
            alertsActive={passAlertsActive}
            onSelectHighlight={(target) => {
              setViewModeState("sky");
              flyToTarget(target);
            }}
            onChangeSkyCulture={(culture) => {
              setSkyCultureState(culture);
              setSkyCulture(culture);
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
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-3 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-5">
        {enrichedSelection && (
          <div className={plannerOpen ? "hidden lg:block" : "block"}>
            <ObjectInfoCard
              selection={enrichedSelection}
              isTracking={isTracking}
              isSavedInLog={observationEntries.some((e) => e.id === enrichedSelection.target.id)}
              currentFovDeg={telemetry.fovDeg}
              onZoomIn={zoomToSelected}
              onToggleTrack={toggleTrackSelected}
              onSaveToLog={() => {
                const entry: ObservationEntry = {
                  id: enrichedSelection.target.id,
                  name: enrichedSelection.target.name,
                  kind: enrichedSelection.target.kind,
                  raHours: enrichedSelection.target.raHours,
                  decDeg: enrichedSelection.target.decDeg,
                  magnitude: enrichedSelection.target.magnitude,
                  ...(enrichedSelection.moonSeparationDeg !== undefined
                    ? { moonSeparationDeg: enrichedSelection.moonSeparationDeg }
                    : {}),
                  unitPosition: enrichedSelection.target.unitPosition,
                  note: "",
                  savedAtMs: Date.now()
                };
                void upsertObservationEntry(entry).then(setObservationEntries);
                setAnnouncement(`Saved ${enrichedSelection.target.name} to observation log`);
              }}
              onJumpToNextPass={(noradId) => {
                const ok = jumpToNextPass(noradId);
                setAnnouncement(
                  ok
                    ? `Jumped to next overhead pass for ${enrichedSelection.target.name}`
                    : `No upcoming pass above 10 degrees found within 72 hours`
                );
              }}
              onSelectFov={setFovDeg}
              onClose={clearSelection}
            />
          </div>
        )}

        <div className="flex flex-col items-center justify-between gap-3 lg:flex-row lg:items-end lg:gap-4">
          <p
            aria-label="Camera center orientation telemetry"
            className="hidden shrink-0 whitespace-nowrap rounded-full border border-(--skyra-border) bg-(--skyra-surface-elevated) px-2.5 py-1 text-[11px] font-medium tabular-nums tracking-wide text-(--skyra-text-secondary) backdrop-blur-md lg:order-1 lg:block"
          >
            View Alt {formatSignedDeg(telemetry.altitudeDeg)}° · Az {formatSignedDeg(telemetry.azimuthDeg)}° · FOV{" "}
            {telemetry.fovDeg < 1 ? telemetry.fovDeg.toFixed(2) : telemetry.fovDeg.toFixed(1)}°
          </p>

          <div className="order-1 flex w-full min-w-0 max-w-full justify-center lg:order-2 lg:flex-1 lg:justify-center">
            <ObservatoryDock
              labelsEnabled={labelsEnabled}
              constellationsEnabled={constellationsEnabled}
              gridEnabled={gridMode !== "off"}
              atmosphereEnabled={atmosphereEnabled}
              satellitesEnabled={satellitesEnabled}
              gyroEnabled={gyroEnabled}
              arEnabled={arEnabled}
              plannerOpen={plannerOpen}
              nightMode={nightMode}
              simulationTimeMs={telemetry.simulationTimeMs}
              lstHours={telemetry.lstHours}
              onToggleLabels={() => {
                setLabelsEnabled((prev) => !prev);
              }}
              onToggleConstellations={() => {
                setConstellationsEnabled((prev) => !prev);
              }}
              onToggleGrid={() => {
                setGridModeState((prev) => (prev === "off" ? lastActiveGridMode : "off"));
              }}
              onToggleAtmosphere={() => {
                setAtmosphereEnabled((prev) => !prev);
              }}
              onToggleSatellites={() => {
                setSatellitesEnabled((prev) => !prev);
              }}
              onToggleGyro={() => {
                void toggleGyro();
              }}
              onToggleAr={() => {
                void toggleAr();
              }}
              onTogglePlanner={() => {
                setPlannerOpen((prev) => !prev);
              }}
              onToggleNightMode={() => {
                setNightMode((prev) => !prev);
              }}
              onUpdateTime={setTimeConfig}
            />
          </div>

          <div className="hidden w-48 shrink-0 2xl:order-3 2xl:block" aria-hidden="true" />
        </div>
      </div>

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
