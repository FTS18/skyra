import {
  raDecToUnitCartesian,
  type ExifPhotoMetadata,
  type ExtractionChannelMode,
  type HorizonLineSpec,
  type NormalizedMaskRect,
  type ObserverLocation,
  type OverlayConstellationInput,
  type OverlayDsoInput,
  type PhotoOverlayAnnotations,
  type PlateParityMode,
  type PlateSolveSolution,
  type StarExtractionResult
} from "@skyra/astro-core";
import type { PhotoOverlayRenderOptions } from "@skyra/sky-engine";
import { HudButton, HudPanel } from "@skyra/ui";
import {
  Activity,
  Ban,
  Camera,
  CircleDot,
  Compass,
  Contrast,
  Files,
  GitCompareArrows,
  Globe,
  Grid,
  Hexagon,
  ScanSearch,
  Sparkles,
  Star,
  Upload,
  X
} from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus.ts";
import { hasCloudSolverConfigured, type SolveExecutionMode } from "../../lib/apiClient.ts";
import { prewarmCloudSolver } from "../../lib/cloudSolveClient.ts";
import type { PlateIndexSource } from "../../workers/plateSolverProtocol.ts";
import type { HorizonMaskMode, PlateFovHintMode, PlateSolveStatus } from "../../hooks/usePlateSolver.ts";
import type { SearchableTarget } from "../sky-hud/SearchPanel.tsx";
import type { GalleryPlateView } from "../../lib/galleryClient.ts";
import { fetchGalleryAtlas } from "../../lib/galleryClient.ts";
import { GalleryModal } from "../gallery/GalleryModal.tsx";
import { PublishToGalleryModal } from "../gallery/PublishToGalleryModal.tsx";
import { SurveyComparePanel } from "../cosmos/SurveyComparePanel.tsx";
import { BatchSolveModal } from "./BatchSolveModal.tsx";
import { CatalogBlinkModal } from "./CatalogBlinkPanel.tsx";
import type { AnnotationLayerVisibility } from "./drawPhotoAnnotations.ts";
import { MatcherDiagnosticsSidebar } from "./MatcherDiagnosticsSidebar.tsx";
import { formatIndexSourceLabel } from "./matcherUtils.ts";
import { PhotoAnnotationCanvas } from "./PhotoAnnotationCanvas.tsx";
import type { SolveHistoryEntry } from "./solveHistory.ts";
import { SolveHistoryStrip } from "./SolveHistoryStrip.tsx";
import { generateSyntheticSkySampleFile, SKY_SAMPLES, type SkySampleSpec } from "./syntheticSkySamples.ts";

export interface SkyPhotoMatcherModalProps {
  readonly open: boolean;
  readonly indexReady: boolean;
  readonly indexQuadCount: number | null;
  readonly indexSource: PlateIndexSource | null;
  readonly attemptedPacksCount?: number;
  readonly bestNearMissSource?: PlateIndexSource | null;
  readonly bestNearMissScore?: number | null;
  readonly status: PlateSolveStatus;
  readonly solvedOn?: "local" | "cloud" | null;
  readonly cloudPayloadBytes?: number | null;
  readonly publishTicket?: string | null;
  readonly solveMode?: SolveExecutionMode;
  readonly photoName: string | null;
  readonly isFits: boolean;
  readonly sourceListInfo?: { readonly payloadBytes: number; readonly format: "csv" | "json"; readonly inferredDimensions: boolean } | null;
  readonly previewUrl: string | null;
  readonly imageElement: HTMLImageElement | null;
  readonly width: number;
  readonly height: number;
  readonly decodeMaxDimPx: number;
  readonly horizonMaskMode: HorizonMaskMode;
  readonly horizonMaskBottomPct: number;
  readonly excludeRects: readonly NormalizedMaskRect[];
  readonly parityMode: PlateParityMode;
  readonly channelMode: ExtractionChannelMode;
  readonly useDeepIndex: boolean;
  readonly deepSearch?: boolean;
  readonly planetsTimestampMs: number | null;
  readonly currentObserver: ObserverLocation;
  readonly currentSimTimeMs: number;
  readonly hintedFovMode: PlateFovHintMode;
  readonly exif: ExifPhotoMetadata | null;
  readonly extraction: StarExtractionResult | null;
  readonly solution: PlateSolveSolution | null;
  readonly annotations: PhotoOverlayAnnotations | null;
  readonly constellations: readonly OverlayConstellationInput[];
  readonly dsos?: readonly OverlayDsoInput[];
  readonly errorMessage: string | null;
  readonly overlayActive: boolean;
  readonly footprintActive: boolean;
  readonly overlayOptions: PhotoOverlayRenderOptions;
  readonly framingApplied: boolean;
  readonly solveHistory: readonly SolveHistoryEntry[];
  readonly openGalleryTrigger?: number;
  readonly onOpenCosmos?: () => void;
  readonly getRawSourceFile: () => File | null;
  readonly onClose: () => void;
  readonly onUploadFile: (file: File) => void;
  readonly onUploadSourceList?: (file: File) => void;
  readonly onCaptureLiveSky: () => void;
  readonly onChangeFovHint: (mode: PlateFovHintMode) => void;
  readonly onChangeHorizonMask: (mode: HorizonMaskMode) => void;
  readonly onChangeExcludeRects: (rects: readonly NormalizedMaskRect[]) => void;
  readonly onChangeParityMode: (mode: PlateParityMode) => void;
  readonly onChangeChannelMode: (mode: ExtractionChannelMode) => void;
  readonly onToggleDeepIndex: () => void;
  readonly onDeepSearch?: () => void;
  readonly onCloudSolve?: () => void;
  readonly onChangeSolveMode?: (mode: SolveExecutionMode) => void;
  readonly onCheckPlanetsAtCurrentTime: () => void;
  readonly onJumpAndClose: () => void;
  readonly onToggleOverlay: () => void;
  readonly onToggleFootprint: () => void;
  readonly onChangeOverlayOptions: (patch: Partial<PhotoOverlayRenderOptions>) => void;
  readonly onApplyFraming: () => void;
  readonly onSelectTarget: (target: SearchableTarget) => void;
  readonly onApplyTime: (utcTimeMs: number, label: string) => void;
  readonly onApplySite: (loc: ObserverLocation, label: string) => void;
  readonly onApplyTimeAndSite: (utcTimeMs: number, loc: ObserverLocation, label: string) => void;
  readonly onJumpHistoryEntry: (entry: SolveHistoryEntry) => void;
  readonly onOpenHistoryEntry?: (entry: SolveHistoryEntry) => void;
  readonly onAnalyzeGalleryPlate?: (plate: GalleryPlateView) => void;
  readonly onDeleteHistoryEntry: (id: string) => void;
  readonly onClearPhoto: () => void;
  readonly onPacksChanged?: () => void;
}

const DEFAULT_LAYERS: AnnotationLayerVisibility = {
  stars: true,
  dsos: true,
  constellations: true,
  grid: false,
  transients: true,
  redGreen: false,
  detections: false,
  rejected: false,
  distortion: false,
  seedQuad: false
};

const DEFAULT_HORIZON_LINE: HorizonLineSpec = { yCenterNorm: 0.78, tiltDeg: 0 };

export function SkyPhotoMatcherModal(props: SkyPhotoMatcherModalProps) {
  const {
    open,
    indexReady,
    indexQuadCount,
    indexSource,
    attemptedPacksCount = 0,
    bestNearMissSource = null,
    bestNearMissScore = null,
    status,
    solvedOn = null,
    cloudPayloadBytes = null,
    publishTicket = null,
    solveMode = "offline",
    photoName,
    isFits,
    sourceListInfo = null,
    previewUrl,
    imageElement,
    width,
    height,
    decodeMaxDimPx,
    horizonMaskMode,
    horizonMaskBottomPct,
    excludeRects,
    parityMode,
    channelMode,
    useDeepIndex,
    deepSearch = false,
    planetsTimestampMs,
    currentObserver,
    currentSimTimeMs,
    hintedFovMode,
    exif,
    extraction,
    solution,
    annotations,
    constellations,
    dsos = [],
    errorMessage,
    overlayActive,
    footprintActive,
    overlayOptions,
    framingApplied,
    solveHistory,
    openGalleryTrigger = 0,
    onOpenCosmos,
    getRawSourceFile,
    onClose,
    onUploadFile,
    onUploadSourceList,
    onCaptureLiveSky,
    onChangeFovHint,
    onChangeHorizonMask,
    onChangeExcludeRects,
    onChangeParityMode,
    onChangeChannelMode,
    onToggleDeepIndex,
    onDeepSearch,
    onCloudSolve,
    onChangeSolveMode,
    onCheckPlanetsAtCurrentTime,
    onJumpAndClose,
    onToggleOverlay,
    onToggleFootprint,
    onChangeOverlayOptions,
    onApplyFraming,
    onSelectTarget,
    onApplyTime,
    onApplySite,
    onApplyTimeAndSite,
    onJumpHistoryEntry,
    onOpenHistoryEntry,
    onAnalyzeGalleryPlate,
    onDeleteHistoryEntry,
    onClearPhoto,
    onPacksChanged
  } = props;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [sampleLoadingId, setSampleLoadingId] = useState<SkySampleSpec["id"] | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [layers, setLayers] = useState<AnnotationLayerVisibility>(DEFAULT_LAYERS);
  const [maskToolActive, setMaskToolActive] = useState(false);
  const [horizonToolActive, setHorizonToolActive] = useState(false);
  const [horizonLine, setHorizonLine] = useState<HorizonLineSpec>(DEFAULT_HORIZON_LINE);
  const [moonPinMode, setMoonPinMode] = useState(false);
  const [moonPinPixel, setMoonPinPixel] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [blinkOpen, setBlinkOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [initialBlinkPlateAId, setInitialBlinkPlateAId] = useState<string | null>(null);
  const [initialBlinkPlateId, setInitialBlinkPlateId] = useState<string | null>(null);
  const [galleryBlinkPool, setGalleryBlinkPool] = useState<readonly GalleryPlateView[] | null>(null);
  const [nearbyPlates, setNearbyPlates] = useState<readonly GalleryPlateView[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [nearbyNonce, setNearbyNonce] = useState(0);
  const [surveyCompareActive, setSurveyCompareActive] = useState(false);

  useEffect(() => {
    setSurveyCompareActive(false);
  }, [previewUrl, solution]);

  useEffect(() => {
    if (open && openGalleryTrigger > 0) {
      setGalleryOpen(true);
    }
  }, [open, openGalleryTrigger]);

  useEffect(() => {
    if (open && solveMode === "online") {
      prewarmCloudSolver();
    }
  }, [open, solveMode]);

  useEffect(() => {
    if (!open || !solution) {
      setNearbyPlates([]);
      setNearbyLoading(false);
      setNearbyError(null);
      return;
    }
    const ac = new AbortController();
    const raDeg = (((solution.centerRaHours * 15) % 360) + 360) % 360;
    const radiusDeg = Math.max(
      1.8,
      Math.min(25, Math.hypot(solution.fovWidthDeg, solution.fovHeightDeg) * 0.85)
    );
    setNearbyLoading(true);
    setNearbyError(null);
    void fetchGalleryAtlas({
      raDeg,
      decDeg: solution.centerDecDeg,
      radiusDeg,
      signal: ac.signal
    })
      .then((res) => {
        if (!ac.signal.aborted) {
          setNearbyPlates(res.items);
        }
      })
      .catch((err: unknown) => {
        if (!ac.signal.aborted) {
          setNearbyError(err instanceof Error ? err.message : "Could not load nearby sky plates.");
        }
      })
      .finally(() => {
        if (!ac.signal.aborted) {
          setNearbyLoading(false);
        }
      });
    return () => {
      ac.abort();
    };
  }, [open, solution, nearbyNonce]);

  useEffect(() => {
    setMaskToolActive(false);
    setHorizonToolActive(false);
    setMoonPinMode(false);
    setMoonPinPixel(null);
  }, [previewUrl]);

  // Automatically reveal accepted stars and rejected clutter when solving fails for fast diagnosis.
  useEffect(() => {
    if (status === "unmatched") {
      setLayers((prev) => ({ ...prev, detections: true, rejected: true }));
    } else if (status === "solved") {
      setLayers((prev) => ({ ...prev, detections: false, rejected: false }));
    }
  }, [status]);

  useDialogFocus(open, dialogRef, onClose);

  if (!open) return null;

  const handleLoadSample = async (spec: SkySampleSpec) => {
    setSampleError(null);
    setSampleLoadingId(spec.id);
    try {
      const file = await generateSyntheticSkySampleFile(spec);
      onUploadFile(file);
    } catch (err: unknown) {
      setSampleError(err instanceof Error ? err.message : "Could not generate sample sky image.");
    } finally {
      setSampleLoadingId(null);
    }
  };

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    if (/\.(csv|json|tsv|txt)$/i.test(file.name) && onUploadSourceList) {
      onUploadSourceList(file);
      return;
    }
    onUploadFile(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    handleFiles(e.dataTransfer.files);
  };

  const toggleLayer = (key: keyof AnnotationLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sky-plate-solver-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-(--skyra-overlay-backdrop) p-1.5 backdrop-blur-sm sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`flex w-full max-w-5xl min-h-0 focus:outline-none ${
          previewUrl ? "h-[94dvh] max-h-[94dvh] sm:h-[92dvh] sm:max-h-[92dvh]" : "max-h-[94dvh] sm:max-h-[92dvh]"
        }`}
      >
      <HudPanel className="flex min-h-0 max-h-full w-full flex-col overflow-hidden p-0">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-2 border-b border-(--skyra-border) px-3 py-2.5 sm:px-4 sm:py-3">
          <div className="order-1 flex min-w-0 flex-1 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-(--skyra-accent)/15 text-(--skyra-accent)">
              <ScanSearch size={17} strokeWidth={1.6} aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              <h2
                id="sky-plate-solver-title"
                className="truncate text-sm font-semibold text-(--skyra-text-primary)"
              >
                Sky Plate Solver
              </h2>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] leading-tight text-(--skyra-text-muted)">
                <span className="truncate">
                  {solvedOn === "cloud" || (solveMode === "online" && hasCloudSolverConfigured() && solvedOn !== "local")
                    ? "Cloud Astrometry Engine"
                    : "Offline Astrometry Engine"}
                </span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="truncate tabular-nums">
                  {status === "solved" && solution
                    ? `${formatIndexSourceLabel(solution.indexSource ?? indexSource)} KD-tree${indexQuadCount ? ` · ${indexQuadCount.toLocaleString()} quads` : ""}`
                    : status === "unmatched"
                      ? bestNearMissSource && bestNearMissScore !== null && bestNearMissScore > 0
                        ? `Best near-miss: ${formatIndexSourceLabel(bestNearMissSource)} (score ${String(Math.round(bestNearMissScore))})`
                        : attemptedPacksCount > 1
                          ? `Checked ${String(attemptedPacksCount)} KD-tree packs`
                          : solveMode === "online" && hasCloudSolverConfigured()
                            ? "0.14°–80° · 0 MB downloads"
                            : indexReady && indexQuadCount
                              ? `${formatIndexSourceLabel(indexSource)} KD-tree · ${indexQuadCount.toLocaleString()} quads`
                              : "Pre-built KD-tree index"
                      : solveMode === "online" && hasCloudSolverConfigured()
                        ? "0.14°–80° · 0 MB downloads"
                        : indexReady && indexQuadCount
                          ? `${formatIndexSourceLabel(indexSource)} KD-tree · ${indexQuadCount.toLocaleString()} quads`
                          : "Pre-built KD-tree index"}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Sky Plate Solver"
            className="skyra-touch-btn order-2 shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) transition-colors hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring) lg:order-3 lg:ml-1"
          >
            <X size={16} strokeWidth={1.6} aria-hidden="true" />
          </button>

          <div className="skyra-scroll-x order-3 flex w-full items-center gap-1.5 overflow-x-auto pb-0.5 lg:order-2 lg:w-auto lg:overflow-visible lg:pb-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.fit,.fits,.fts,.dng,.tif,.tiff,.heic,.avif,.webp,.csv,.json,.tsv"
              className="hidden"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <HudButton
              variant="ghost"
              onClick={() => {
                fileInputRef.current?.click();
              }}
              data-tip="Upload a sky photo, FITS frame, or pre-extracted (x, y, flux) CSV/JSON source list"
              className="shrink-0 whitespace-nowrap gap-1.5 rounded-lg px-2.5 py-1.5 text-xs"
            >
              <Upload size={13} strokeWidth={1.5} aria-hidden="true" />
              {previewUrl ? "New Photo" : "Upload Photo"}
            </HudButton>
            <HudButton
              variant="ghost"
              onClick={() => {
                setBatchOpen(true);
              }}
              data-tip="Batch auto-tag multiple unlabeled FITS/JPEG frames with WCS headers"
              className="shrink-0 whitespace-nowrap gap-1 rounded-lg px-2 py-1.5 text-xs"
            >
              <Files size={13} strokeWidth={1.5} aria-hidden="true" />
              Batch
            </HudButton>
            <HudButton
              variant="ghost"
              onClick={() => {
                setGalleryBlinkPool(null);
                setInitialBlinkPlateAId(null);
                setInitialBlinkPlateId(null);
                setBlinkOpen(true);
              }}
              data-tip="Compare unmatched detections across 2 solved frames in RA/Dec"
              className="shrink-0 whitespace-nowrap gap-1 rounded-lg px-2 py-1.5 text-xs"
            >
              <GitCompareArrows size={13} strokeWidth={1.5} aria-hidden="true" />
              Blink
            </HudButton>
            <HudButton
              variant="ghost"
              onClick={() => {
                setGalleryOpen(true);
              }}
              data-tip="Browse verified opt-in community plates in Skyra Gallery"
              className="shrink-0 whitespace-nowrap gap-1 rounded-lg px-2 py-1.5 text-xs"
            >
              <Globe size={13} strokeWidth={1.5} aria-hidden="true" />
              Gallery
            </HudButton>
            <HudButton
              variant="ghost"
              onClick={onCaptureLiveSky}
              data-tip="Capture Skyra's current viewport and blind-solve it"
              className="shrink-0 whitespace-nowrap gap-1.5 rounded-lg px-2.5 py-1.5 text-xs"
            >
              <Camera size={13} strokeWidth={1.5} aria-hidden="true" />
              Test Current Sky
            </HudButton>
            {previewUrl && (
              <HudButton
                variant="ghost"
                onClick={onClearPhoto}
                className="shrink-0 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs"
              >
                Clear
              </HudButton>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-3 sm:p-4">
          {!previewUrl ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => {
                setDragActive(false);
              }}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-12 text-center transition-colors ${
                dragActive
                  ? "border-(--skyra-accent) bg-(--skyra-accent)/10"
                  : "border-(--skyra-border-strong) bg-(--skyra-surface-hover)/20"
              }`}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-(--skyra-accent)/15 text-(--skyra-accent)">
                <ScanSearch size={24} strokeWidth={1.5} aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-(--skyra-text-primary)">
                Identify Stars, Constellations & Deep Sky in Any Photo
              </h3>
              <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-(--skyra-text-muted)">
                Drop a phone night shot, rooftop photo, DSLR widefield frame, or telescope view. Runs locally with horizon masking, EXIF priors, skyglow blending, and time/site recovery.
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <HudButton
                  variant="dock"
                  active
                  onClick={() => {
                    fileInputRef.current?.click();
                  }}
                  className="gap-2 rounded-lg px-4 py-2 text-xs font-medium"
                >
                  <Upload size={14} strokeWidth={1.5} aria-hidden="true" />
                  Choose Sky Photo
                </HudButton>
                <HudButton
                  variant="ghost"
                  onClick={onCaptureLiveSky}
                  className="gap-2 rounded-lg px-4 py-2 text-xs font-medium"
                >
                  <Camera size={14} strokeWidth={1.5} aria-hidden="true" />
                  Test Current Sky
                </HudButton>
              </div>

              <div className="mt-4 flex flex-col items-center gap-2">
                <span className="text-[11px] uppercase tracking-[0.06em] text-(--skyra-text-muted)">
                  Or try an instant sample shot
                </span>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {SKY_SAMPLES.map((sample) => {
                    const busy = sampleLoadingId === sample.id;
                    return (
                      <button
                        key={sample.id}
                        type="button"
                        disabled={sampleLoadingId !== null}
                        onClick={() => {
                          void handleLoadSample(sample);
                        }}
                        className="skyra-touch-btn inline-flex items-center gap-2 rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/60 px-3 py-1.5 text-left text-[11px] transition-colors hover:border-(--skyra-accent)/50 hover:bg-(--skyra-surface-hover)/45 disabled:opacity-50"
                      >
                        <Sparkles size={12} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
                        <span>
                          <span className="block font-medium text-(--skyra-text-primary)">
                            {busy ? "Generating..." : sample.label}
                          </span>
                          <span className="block text-[11px] text-(--skyra-text-muted)">{sample.subtitle}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {sampleError && (
                  <p role="alert" className="text-[11px] text-(--skyra-danger-text)">
                    {sampleError}
                  </p>
                )}
              </div>

              <SolveHistoryStrip
                entries={solveHistory}
                {...(onOpenHistoryEntry ? { onOpenEntry: onOpenHistoryEntry } : {})}
                onJumpEntry={onJumpHistoryEntry}
                onDeleteEntry={onDeleteHistoryEntry}
              />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="flex flex-col gap-2.5 min-w-0 lg:sticky lg:top-0 lg:self-start">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5 truncate text-xs font-medium text-(--skyra-text-secondary)">
                    <span className="truncate">
                      {photoName ?? "Sky Photo"} ({width}×{height})
                    </span>
                    {decodeMaxDimPx >= 2048 && !sourceListInfo && (
                      <span
                        data-tip="Adaptive high-resolution 2048px pass used to recover fainter stars"
                        className="shrink-0 rounded bg-(--skyra-accent)/18 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-(--skyra-accent)"
                      >
                        2048px
                      </span>
                    )}
                    {sourceListInfo && (
                      <span
                        data-tip="Solved directly from pre-extracted (x, y, flux) coordinates without pixel extraction"
                        className="shrink-0 rounded bg-(--skyra-success-bg) px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-(--skyra-success-text)"
                      >
                        {sourceListInfo.format.toUpperCase()} · {(sourceListInfo.payloadBytes / 1024).toFixed(1)} KB
                      </span>
                    )}
                  </div>
                  <div className="skyra-scroll-x flex w-full items-center gap-1 overflow-x-auto rounded-lg bg-(--skyra-bg-canvas)/60 p-1 sm:w-auto sm:flex-wrap">
                    {(
                      [
                        { key: "stars", label: "Stars", Icon: Star },
                        { key: "dsos", label: "DSOs", Icon: Sparkles },
                        { key: "constellations", label: "Constellations", Icon: Compass },
                        { key: "grid", label: "RA/Dec Grid", Icon: Grid },
                        { key: "transients", label: "Transients", Icon: Sparkles },
                        { key: "seedQuad", label: "Quad", Icon: Hexagon },
                        { key: "distortion", label: "Distortion", Icon: Activity },
                        { key: "redGreen", label: "Red-Green", Icon: Contrast },
                        { key: "detections", label: "Blobs", Icon: CircleDot },
                        { key: "rejected", label: "Rejected", Icon: Ban }
                      ] as const
                    ).map(({ key, label, Icon }) => {
                      const active = layers[key];
                      const disabled = key !== "detections" && key !== "rejected" && !solution;
                      return (
                        <button
                          key={key}
                          type="button"
                          disabled={disabled}
                          aria-pressed={active}
                          onClick={() => {
                            setSurveyCompareActive(false);
                            toggleLayer(key);
                          }}
                          className={`skyra-touch-btn flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                            active && !surveyCompareActive
                              ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                              : "text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/45 hover:text-(--skyra-text-primary)"
                          }`}
                        >
                          <Icon size={12} strokeWidth={1.5} aria-hidden="true" />
                          {label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      disabled={!solution}
                      aria-pressed={surveyCompareActive}
                      onClick={() => {
                        setSurveyCompareActive((v) => !v);
                      }}
                      data-tip="Compare your solved photo against Pan-STARRS, DSS2, 2MASS, AllWISE, H-alpha, or X-Ray"
                      className={`skyra-touch-btn flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border-l border-(--skyra-border) pl-2.5 pr-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                        surveyCompareActive
                          ? "bg-(--skyra-accent)/25 text-(--skyra-accent)"
                          : "text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/45 hover:text-(--skyra-text-primary)"
                      }`}
                    >
                      <Contrast size={12} strokeWidth={1.5} aria-hidden="true" />
                      Survey
                    </button>
                  </div>
                </div>

                {surveyCompareActive && solution ? (
                  <SurveyComparePanel
                    imageUrl={previewUrl}
                    title={photoName ?? "Solved Photo"}
                    raDeg={(((solution.centerRaHours * 15) % 360) + 360) % 360}
                    decDeg={solution.centerDecDeg}
                    fovDeg={Math.max(solution.fovWidthDeg, solution.fovHeightDeg)}
                    rollDeg={solution.rollDeg}
                    parity={solution.parity}
                  />
                ) : (
                <PhotoAnnotationCanvas
                  previewUrl={previewUrl}
                  photoName={photoName ?? "Sky Photo"}
                  photoWidth={width}
                  photoHeight={height}
                  extraction={extraction}
                  solution={solution}
                  annotations={annotations}
                  layers={layers}
                  horizonMaskBottomPct={horizonMaskBottomPct}
                  horizonMaskAutoApplied={
                    horizonMaskMode === "auto" && (extraction?.autoMaskedBottomPct ?? 0) > 0
                  }
                  excludeRects={excludeRects}
                  maskToolActive={maskToolActive}
                  horizonToolActive={horizonToolActive}
                  horizonLine={horizonLine}
                  moonPinMode={moonPinMode}
                  moonPinPixel={moonPinPixel}
                  onAddExcludeRect={(rect) => {
                    onChangeExcludeRects([...excludeRects, rect]);
                  }}
                  onChangeHorizonLine={setHorizonLine}
                  onPickMoonPixel={(pt) => {
                    setMoonPinPixel(pt);
                    setMoonPinMode(false);
                  }}
                  onSelectTarget={onSelectTarget}
                />
                )}
              </div>

              <MatcherDiagnosticsSidebar
                status={status}
                solvedOn={solvedOn}
                cloudPayloadBytes={cloudPayloadBytes}
                publishTicket={publishTicket}
                solveMode={solveMode}
                photoName={photoName ?? "skyra-photo"}
                isFits={isFits}
                imageElement={imageElement}
                layers={layers}
                indexSource={indexSource}
                hintedFovMode={hintedFovMode}
                horizonMaskMode={horizonMaskMode}
                horizonMaskBottomPct={horizonMaskBottomPct}
                excludeRects={excludeRects}
                maskToolActive={maskToolActive}
                parityMode={parityMode}
                channelMode={channelMode}
                useDeepIndex={useDeepIndex}
                deepSearch={deepSearch}
                planetsTimestampMs={planetsTimestampMs}
                currentObserver={currentObserver}
                currentSimTimeMs={currentSimTimeMs}
                exif={exif}
                extraction={extraction}
                solution={solution}
                annotations={annotations}
                constellations={constellations}
                errorMessage={errorMessage}
                overlayActive={overlayActive}
                footprintActive={footprintActive}
                overlayOptions={overlayOptions}
                framingApplied={framingApplied}
                horizonToolActive={horizonToolActive}
                horizonLine={horizonLine}
                moonPinMode={moonPinMode}
                moonPinPixel={moonPinPixel}
                getRawSourceFile={getRawSourceFile}
                onChangeFovHint={onChangeFovHint}
                onChangeHorizonMask={onChangeHorizonMask}
                onToggleMaskTool={() => {
                  setHorizonToolActive(false);
                  setMoonPinMode(false);
                  setMaskToolActive((prev) => !prev);
                }}
                onClearExcludeRects={() => {
                  onChangeExcludeRects([]);
                }}
                onChangeParityMode={onChangeParityMode}
                onChangeChannelMode={onChangeChannelMode}
                onToggleDeepIndex={onToggleDeepIndex}
                {...(onDeepSearch ? { onDeepSearch } : {})}
                {...(onCloudSolve ? { onCloudSolve } : {})}
                {...(onChangeSolveMode ? { onChangeSolveMode } : {})}
                onOpenPublishGallery={() => {
                  setPublishOpen(true);
                }}
                onCheckPlanetsAtCurrentTime={onCheckPlanetsAtCurrentTime}
                onJumpAndClose={onJumpAndClose}
                onToggleOverlay={onToggleOverlay}
                onToggleFootprint={onToggleFootprint}
                onChangeOverlayOptions={onChangeOverlayOptions}
                onApplyFraming={onApplyFraming}
                onSelectTarget={onSelectTarget}
                onToggleHorizonTool={() => {
                  setMaskToolActive(false);
                  setMoonPinMode(false);
                  setHorizonToolActive((prev) => !prev);
                }}
                onChangeHorizonLine={setHorizonLine}
                onToggleMoonPinMode={() => {
                  setMaskToolActive(false);
                  setHorizonToolActive(false);
                  setMoonPinMode((prev) => !prev);
                }}
                onClearMoonPin={() => {
                  setMoonPinPixel(null);
                }}
                onApplyTime={onApplyTime}
                onApplySite={onApplySite}
                onApplyTimeAndSite={onApplyTimeAndSite}
                {...(onPacksChanged ? { onPacksChanged } : {})}
                nearbyPlates={nearbyPlates}
                nearbyLoading={nearbyLoading}
                nearbyError={nearbyError}
                onBlinkNearbyPlate={(plate) => {
                  setGalleryBlinkPool(null);
                  setInitialBlinkPlateAId(null);
                  setInitialBlinkPlateId(plate.id);
                  setBlinkOpen(true);
                }}
                {...(onAnalyzeGalleryPlate ? { onAnalyzeGalleryPlate } : {})}
                onRefreshNearby={() => {
                  setNearbyNonce((n) => n + 1);
                }}
              />
            </div>
          )}
        </div>
      </HudPanel>
      </div>
      <BatchSolveModal
        open={batchOpen}
        solveMode={solveMode}
        constellations={constellations}
        dsos={dsos}
        onClose={() => {
          setBatchOpen(false);
        }}
      />
      <CatalogBlinkModal
        open={blinkOpen}
        history={solveHistory}
        currentPhotoName={photoName}
        currentSolution={solution}
        currentImageElement={imageElement}
        nearbyPlates={galleryBlinkPool ?? nearbyPlates}
        initialPlateAId={initialBlinkPlateAId}
        initialPlateBId={initialBlinkPlateId}
        onClose={() => {
          setBlinkOpen(false);
          setGalleryBlinkPool(null);
        }}
      />
      <GalleryModal
        open={galleryOpen}
        localHistory={solveHistory}
        activePhotoName={photoName}
        activeCanPublish={Boolean(
          solution &&
            solution.matchedInliers >= 12 &&
            solution.logOddsScore >= 40 &&
            solution.residualRmsPx <= 4.0 &&
            (publishTicket || (extraction && extraction.stars.length >= 12))
        )}
        onDeleteLocalEntry={onDeleteHistoryEntry}
        {...(onOpenHistoryEntry ? { onAnalyzeLocalEntry: onOpenHistoryEntry } : {})}
        {...(onAnalyzeGalleryPlate ? { onAnalyzeGalleryPlate } : {})}
        onBlinkGalleryPair={(plateA, plateB, pool) => {
          setGalleryBlinkPool(pool);
          setInitialBlinkPlateAId(plateA.id);
          setInitialBlinkPlateId(plateB.id);
          setBlinkOpen(true);
        }}
        onOpenPublishActive={() => {
          setPublishOpen(true);
        }}
        {...(onOpenCosmos ? { onOpenCosmos } : {})}
        onClose={() => {
          setGalleryOpen(false);
        }}
        onJumpToCoords={(raHours, decDeg, fovDeg, label) => {
          onSelectTarget({
            id: `gallery-${label}`,
            name: label,
            kind: "dso",
            subtitle: `Gallery plate · ${fovDeg.toFixed(1)}°`,
            magnitude: 0,
            unitPosition: raDecToUnitCartesian(raHours, decDeg)
          });
          onClose();
        }}
      />
      {solution && (publishTicket || (extraction && extraction.stars.length >= 12)) && (
        <PublishToGalleryModal
          open={publishOpen}
          photoName={photoName ?? "skyra-plate"}
          imageElement={imageElement}
          width={width}
          height={height}
          extraction={extraction}
          solution={solution}
          annotations={annotations}
          publishTicket={publishTicket}
          onClose={() => {
            setPublishOpen(false);
          }}
        />
      )}
    </div>
  );
}
