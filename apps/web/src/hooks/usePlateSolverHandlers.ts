import {
  raDecToUnitCartesian,
  type CartesianVec3,
  type FramingConfig,
  type NormalizedMaskRect,
  type ObserverLocation,
  type PlateParityMode
} from "@skyra/astro-core";
import type { PhotoOverlayRenderOptions, SkyViewMode } from "@skyra/sky-engine";
import { useCallback, type Dispatch, type SetStateAction } from "react";
import { buildSyncedOpticsFraming } from "../features/matcher/matcherUtils.ts";
import { deleteSolveHistoryEntry, type SolveHistoryEntry } from "../features/matcher/solveHistory.ts";
import type { SearchableTarget } from "../features/sky-hud/SearchPanel.tsx";
import type { HorizonMaskMode, PlateFovHintMode, usePlateSolver } from "./usePlateSolver.ts";

export interface UsePlateSolverHandlersOptions {
  readonly plateSolver: ReturnType<typeof usePlateSolver>;
  readonly simulationTimeMs: number;
  readonly photoOverlayActive: boolean;
  readonly photoFootprintActive: boolean;
  readonly photoOverlayOptions: PhotoOverlayRenderOptions;
  readonly captureSkySnapshotDataUrl: () => string | null;
  readonly prepareCameraMove: () => "paused_gyro" | "ar" | "manual";
  readonly flyToUnitEquatorial: (unitEq: CartesianVec3, targetFovDeg?: number) => void;
  readonly handleFlyToTarget: (target: SearchableTarget) => void;
  readonly setSolvedPhotoOverlay: (
    image: HTMLImageElement | null,
    projection: NonNullable<ReturnType<typeof usePlateSolver>["solution"]>["projection"] | null,
    options?: Partial<PhotoOverlayRenderOptions>
  ) => void;
  readonly setSolvedPhotoOverlayOptions: (patch: Partial<PhotoOverlayRenderOptions>) => void;
  readonly setSolvedPhotoFootprint: (
    projection: NonNullable<ReturnType<typeof usePlateSolver>["solution"]>["projection"] | null
  ) => void;
  readonly setViewModeState: Dispatch<SetStateAction<SkyViewMode>>;
  readonly setMatcherOpen: Dispatch<SetStateAction<boolean>>;
  readonly setPhotoOverlayActive: Dispatch<SetStateAction<boolean>>;
  readonly setPhotoFootprintActive: Dispatch<SetStateAction<boolean>>;
  readonly setPhotoOverlayOptions: Dispatch<SetStateAction<PhotoOverlayRenderOptions>>;
  readonly setTimePaused: Dispatch<SetStateAction<boolean>>;
  readonly setTimeConfig: (cfg: { readonly simulationTimeMs?: number; readonly timeScale?: number; readonly paused?: boolean }) => void;
  readonly setObserverState: Dispatch<SetStateAction<ObserverLocation>>;
  readonly setLocationLabel: Dispatch<SetStateAction<string>>;
  readonly setObserver: (loc: ObserverLocation) => void;
  readonly setFraming: Dispatch<SetStateAction<FramingConfig>>;
  readonly setMatcherFramingApplied: Dispatch<SetStateAction<boolean>>;
  readonly setSolveHistory: Dispatch<SetStateAction<readonly SolveHistoryEntry[]>>;
  readonly showToast: (msg: string) => void;
}

export function usePlateSolverHandlers(opts: UsePlateSolverHandlersOptions) {
  const {
    plateSolver,
    simulationTimeMs,
    photoOverlayActive,
    photoFootprintActive,
    photoOverlayOptions,
    captureSkySnapshotDataUrl,
    prepareCameraMove,
    flyToUnitEquatorial,
    handleFlyToTarget,
    setSolvedPhotoOverlay,
    setSolvedPhotoOverlayOptions,
    setSolvedPhotoFootprint,
    setViewModeState,
    setMatcherOpen,
    setPhotoOverlayActive,
    setPhotoFootprintActive,
    setPhotoOverlayOptions,
    setTimePaused,
    setTimeConfig,
    setObserverState,
    setLocationLabel,
    setObserver,
    setFraming,
    setMatcherFramingApplied,
    setSolveHistory,
    showToast
  } = opts;

  const handleCaptureLiveSky = useCallback(() => {
    const dataUrl = captureSkySnapshotDataUrl();
    if (!dataUrl) {
      showToast("Sky snapshot is unavailable while canvas is still initializing");
      return;
    }
    void plateSolver.solvePhotoSource(dataUrl, "Live Skyra Viewport", "auto", simulationTimeMs);
  }, [captureSkySnapshotDataUrl, plateSolver, showToast, simulationTimeMs]);

  const handleUploadMatchFile = useCallback(
    (file: File) => {
      void plateSolver.solvePhotoSource(file, file.name);
    },
    [plateSolver]
  );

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
    const nextMs = plateSolver.planetsTimestampMs !== null ? null : simulationTimeMs;
    plateSolver.retryWithPlanetsTimestamp(nextMs);
  }, [plateSolver, simulationTimeMs]);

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
  }, [flyToUnitEquatorial, plateSolver.solution, prepareCameraMove, setMatcherOpen, setViewModeState, showToast]);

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
    setPhotoOverlayActive,
    setSolvedPhotoOverlay,
    setViewModeState,
    showToast
  ]);

  const handleChangePhotoOverlayOptions = useCallback(
    (patch: Partial<PhotoOverlayRenderOptions>) => {
      setPhotoOverlayOptions((prev) => ({ ...prev, ...patch }));
      if (photoOverlayActive) {
        setSolvedPhotoOverlayOptions(patch);
      }
    },
    [photoOverlayActive, setPhotoOverlayOptions, setSolvedPhotoOverlayOptions]
  );

  const handleApplyMatcherTime = useCallback(
    (utcTimeMs: number, label: string) => {
      setTimePaused(true);
      setTimeConfig({ simulationTimeMs: utcTimeMs, paused: true });
      showToast(`Clock set to ${label}`);
    },
    [setTimeConfig, setTimePaused, showToast]
  );

  const handleApplyMatcherSite = useCallback(
    (loc: ObserverLocation, label: string) => {
      setObserverState(loc);
      setLocationLabel(label);
      setObserver(loc);
      showToast(`Observer moved to ${label}`);
    },
    [setLocationLabel, setObserver, setObserverState, showToast]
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
    [flyToUnitEquatorial, plateSolver.solution, setLocationLabel, setObserver, setObserverState, setTimeConfig, setTimePaused, setViewModeState, showToast]
  );

  const handleApplySolvedFraming = useCallback(() => {
    const sol = plateSolver.solution;
    if (!sol) return;
    setFraming((prev) => buildSyncedOpticsFraming(sol, prev));
    setMatcherFramingApplied(true);
    showToast("Synced photo FOV & roll to Optics reticle");
  }, [plateSolver.solution, setFraming, setMatcherFramingApplied, showToast]);

  const handleSelectSolvedTarget = useCallback(
    (target: SearchableTarget) => {
      setViewModeState("sky");
      handleFlyToTarget(target);
      setMatcherOpen(false);
    },
    [handleFlyToTarget, setMatcherOpen, setViewModeState]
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
  }, [photoFootprintActive, plateSolver.solution, setPhotoFootprintActive, setSolvedPhotoFootprint, setViewModeState, showToast]);

  const handleJumpHistoryEntry = useCallback(
    (entry: SolveHistoryEntry) => {
      setViewModeState("sky");
      prepareCameraMove();
      const unitEq = raDecToUnitCartesian(entry.centerRaHours, entry.centerDecDeg);
      flyToUnitEquatorial(unitEq, Math.min(115, Math.max(2, entry.fovHeightDeg)));
      setMatcherOpen(false);
      showToast(`Jumped to ${entry.photoName}`);
    },
    [flyToUnitEquatorial, prepareCameraMove, setMatcherOpen, setViewModeState, showToast]
  );

  const handleDeleteHistoryEntry = useCallback((id: string) => {
    void deleteSolveHistoryEntry(id).then(setSolveHistory);
  }, [setSolveHistory]);

  const handleClearSolvedPhoto = useCallback(() => {
    plateSolver.clearPhoto();
    setPhotoOverlayActive(false);
    setPhotoFootprintActive(false);
    setSolvedPhotoOverlay(null, null);
    setSolvedPhotoFootprint(null);
    setMatcherFramingApplied(false);
  }, [plateSolver, setMatcherFramingApplied, setPhotoFootprintActive, setPhotoOverlayActive, setSolvedPhotoFootprint, setSolvedPhotoOverlay]);

  return {
    handleCaptureLiveSky,
    handleUploadMatchFile,
    handleChangeMatcherFovHint,
    handleChangeHorizonMask,
    handleChangeExcludeRects,
    handleChangeParityMode,
    handleChangeChannelMode,
    handleToggleDeepIndex,
    handleDeepSearch,
    handleCheckPlanetsAtCurrentTime,
    handleJumpSolvedSky,
    handleTogglePhotoOverlay,
    handleChangePhotoOverlayOptions,
    handleApplyMatcherTime,
    handleApplyMatcherSite,
    handleApplyMatcherTimeAndSite,
    handleApplySolvedFraming,
    handleSelectSolvedTarget,
    handleTogglePhotoFootprint,
    handleJumpHistoryEntry,
    handleDeleteHistoryEntry,
    handleClearSolvedPhoto
  };
}
