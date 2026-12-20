import {
  computeFieldRadiusDeg,
  computeOrientationUpLabel,
  computePixelScaleArcsec,
  type ExifPhotoMetadata,
  type ExtractionChannelMode,
  type HorizonLineSpec,
  type NormalizedMaskRect,
  type ObserverLocation,
  type OverlayConstellationInput,
  type PhotoOverlayAnnotations,
  type PlateParityMode,
  type PlateSolveConfidenceTier,
  type PlateSolveSolution,
  type StarExtractionResult
} from "@skyra/astro-core";
import type { PhotoOverlayRenderOptions } from "@skyra/sky-engine";
import { HudButton } from "@skyra/ui";
import {
  Check,
  Cloud,
  Compass,
  Crosshair,
  Eye,
  Layers,
  Scan,
  Sparkles,
  SquareDashedMousePointer,
  Trash2,
  Upload
} from "lucide-react";
import { hasCloudSolverConfigured, type SolveExecutionMode } from "../../lib/apiClient.ts";
import { raDecToUnitCartesian } from "@skyra/astro-core";
import type { GalleryPlateView } from "../../lib/galleryClient.ts";
import type { PlateIndexSource } from "../../workers/plateSolverProtocol.ts";
import type { HorizonMaskMode, PlateFovHintMode, PlateSolveStatus } from "../../hooks/usePlateSolver.ts";
import type { SearchableTarget } from "../sky-hud/SearchPanel.tsx";
import { CalibrationDiagnosticsCard } from "./CalibrationDiagnosticsCard.tsx";
import type { AnnotationLayerVisibility } from "./drawPhotoAnnotations.ts";
import { ExternalSurveyLinks } from "./ExternalSurveyLinks.tsx";
import { IdentifiedTagsSection } from "./IdentifiedTagsSection.tsx";
import { NearbyAtlasCard } from "./NearbyAtlasCard.tsx";
import {
  formatDecDms,
  formatEquivalent35mm,
  formatIndexSourceLabel,
  formatProjectionLabel,
  formatRaHms,
  FOV_HINT_PRESETS,
  SOLVER_STAGE_LABELS
} from "./matcherUtils.ts";
import { OverlayBlendingControls } from "./OverlayBlendingControls.tsx";
import { TelescopePacksSection } from "./TelescopePacksSection.tsx";
import { TimeLocationEstimatorCard } from "./TimeLocationEstimatorCard.tsx";
import { WcsExportBar } from "./WcsExportBar.tsx";

export interface MatcherDiagnosticsSidebarProps {
  readonly status: PlateSolveStatus;
  readonly solvedOn?: "local" | "cloud" | null;
  readonly cloudPayloadBytes?: number | null;
  readonly publishTicket?: string | null;
  readonly solveMode?: SolveExecutionMode;
  readonly photoName: string;
  readonly isFits: boolean;
  readonly imageElement: HTMLImageElement | null;
  readonly layers: AnnotationLayerVisibility;
  readonly indexSource: PlateIndexSource | null;
  readonly hintedFovMode: PlateFovHintMode;
  readonly horizonMaskMode: HorizonMaskMode;
  readonly horizonMaskBottomPct: number;
  readonly excludeRects: readonly NormalizedMaskRect[];
  readonly maskToolActive: boolean;
  readonly parityMode: PlateParityMode;
  readonly channelMode: ExtractionChannelMode;
  readonly useDeepIndex: boolean;
  readonly deepSearch?: boolean;
  readonly planetsTimestampMs: number | null;
  readonly currentObserver: ObserverLocation;
  readonly currentSimTimeMs: number;
  readonly exif: ExifPhotoMetadata | null;
  readonly extraction: StarExtractionResult | null;
  readonly solution: PlateSolveSolution | null;
  readonly annotations: PhotoOverlayAnnotations | null;
  readonly constellations: readonly OverlayConstellationInput[];
  readonly errorMessage: string | null;
  readonly overlayActive: boolean;
  readonly footprintActive: boolean;
  readonly overlayOptions: PhotoOverlayRenderOptions;
  readonly framingApplied: boolean;
  readonly horizonToolActive: boolean;
  readonly horizonLine: HorizonLineSpec;
  readonly moonPinMode: boolean;
  readonly moonPinPixel: { readonly x: number; readonly y: number } | null;
  readonly getRawSourceFile: () => File | null;
  readonly onChangeFovHint: (mode: PlateFovHintMode) => void;
  readonly onChangeHorizonMask: (mode: HorizonMaskMode) => void;
  readonly onToggleMaskTool: () => void;
  readonly onClearExcludeRects: () => void;
  readonly onChangeParityMode: (mode: PlateParityMode) => void;
  readonly onChangeChannelMode: (mode: ExtractionChannelMode) => void;
  readonly onToggleDeepIndex: () => void;
  readonly onDeepSearch?: () => void;
  readonly onCloudSolve?: () => void;
  readonly onChangeSolveMode?: (mode: SolveExecutionMode) => void;
  readonly onOpenPublishGallery?: () => void;
  readonly onCheckPlanetsAtCurrentTime: () => void;
  readonly onJumpAndClose: () => void;
  readonly onToggleOverlay: () => void;
  readonly onToggleFootprint: () => void;
  readonly onChangeOverlayOptions: (patch: Partial<PhotoOverlayRenderOptions>) => void;
  readonly onApplyFraming: () => void;
  readonly onSelectTarget: (target: SearchableTarget) => void;
  readonly onToggleHorizonTool: () => void;
  readonly onChangeHorizonLine: (next: HorizonLineSpec) => void;
  readonly onToggleMoonPinMode: () => void;
  readonly onClearMoonPin: () => void;
  readonly onApplyTime: (utcTimeMs: number, label: string) => void;
  readonly onApplySite: (loc: ObserverLocation, label: string) => void;
  readonly onApplyTimeAndSite: (utcTimeMs: number, loc: ObserverLocation, label: string) => void;
  readonly onPacksChanged?: () => void;
  readonly nearbyPlates?: readonly GalleryPlateView[];
  readonly nearbyLoading?: boolean;
  readonly nearbyError?: string | null;
  readonly onBlinkNearbyPlate?: (plate: GalleryPlateView) => void;
  readonly onAnalyzeGalleryPlate?: (plate: GalleryPlateView) => void;
  readonly onRefreshNearby?: () => void;
}

const QUALITY_BADGE_TONE = {
  sharp: "bg-emerald-500/15 text-emerald-300",
  soft: "bg-amber-500/15 text-amber-200",
  trailed: "bg-amber-500/15 text-amber-200",
  sparse: "bg-slate-500/20 text-(--skyra-text-muted)",
  cloudy: "bg-rose-500/15 text-rose-200"
} as const;

const CONFIDENCE_BADGE: Readonly<
  Record<PlateSolveConfidenceTier, { readonly label: string; readonly cls: string }>
> = {
  high: { label: "Plate Solved", cls: "text-(--skyra-accent)" },
  standard: { label: "Solved", cls: "text-sky-200" },
  "low-star": { label: "Low-Star Match", cls: "text-amber-300" }
};

const HORIZON_MASK_PRESETS: readonly HorizonMaskMode[] = ["auto", 0, 15, 25, 35, 50];

export function MatcherDiagnosticsSidebar(props: MatcherDiagnosticsSidebarProps) {
  const {
    status,
    solvedOn = null,
    cloudPayloadBytes = null,
    publishTicket = null,
    solveMode = "offline",
    photoName,
    isFits,
    imageElement,
    layers,
    indexSource,
    hintedFovMode,
    horizonMaskMode,
    horizonMaskBottomPct,
    excludeRects,
    maskToolActive,
    parityMode,
    channelMode,
    useDeepIndex,
    deepSearch = false,
    planetsTimestampMs,
    currentObserver,
    currentSimTimeMs,
    exif,
    extraction,
    solution,
    annotations,
    constellations,
    errorMessage,
    overlayActive,
    footprintActive,
    overlayOptions,
    framingApplied,
    horizonToolActive,
    horizonLine,
    moonPinMode,
    moonPinPixel,
    getRawSourceFile,
    onChangeFovHint,
    onChangeHorizonMask,
    onToggleMaskTool,
    onClearExcludeRects,
    onChangeParityMode,
    onChangeChannelMode,
    onToggleDeepIndex,
    onDeepSearch,
    onCloudSolve,
    onChangeSolveMode,
    onOpenPublishGallery,
    onCheckPlanetsAtCurrentTime,
    onJumpAndClose,
    onToggleOverlay,
    onToggleFootprint,
    onChangeOverlayOptions,
    onApplyFraming,
    onSelectTarget,
    onToggleHorizonTool,
    onChangeHorizonLine,
    onToggleMoonPinMode,
    onClearMoonPin,
    onApplyTime,
    onApplySite,
    onApplyTimeAndSite,
    onPacksChanged,
    nearbyPlates = [],
    nearbyLoading = false,
    nearbyError = null,
    onBlinkNearbyPlate,
    onAnalyzeGalleryPlate,
    onRefreshNearby
  } = props;

  const isBusy =
    status === "decoding" ||
    status === "extracting" ||
    status === "loading-catalog" ||
    status === "loading-mid" ||
    status === "loading-deep" ||
    status === "loading-tycho" ||
    status === "indexing" ||
    status === "solving" ||
    status === "cloud-solving" ||
    status === "projecting";

  const confidenceBadge = solution ? CONFIDENCE_BADGE[solution.confidenceTier] : null;
  const rejectedCounts = extraction?.rejectedCounts;
  const totalRejectedCount = rejectedCounts
    ? Object.values(rejectedCounts).reduce((sum, n) => sum + n, 0)
    : (extraction?.rejectedBlobs?.length ?? 0);
  const rejectedBreakdownTip = rejectedCounts
    ? [
        rejectedCounts.foliage > 0 ? `Foliage ${String(rejectedCounts.foliage)}` : null,
        rejectedCounts.warm > 0 ? `Warm ${String(rejectedCounts.warm)}` : null,
        rejectedCounts.cluster > 0 ? `Cluster ${String(rejectedCounts.cluster)}` : null,
        rejectedCounts.glare > 0 ? `Glare ${String(rejectedCounts.glare)}` : null,
        rejectedCounts.trail_angle > 0 ? `Trail ${String(rejectedCounts.trail_angle)}` : null,
        rejectedCounts.artifact > 0 ? `Noise ${String(rejectedCounts.artifact)}` : null
      ]
        .filter((part): part is string => part !== null)
        .join(" · ")
    : undefined;

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-xl bg-(--skyra-surface-hover)/30 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
            FOV / Lens Scale Hint
          </span>
          {exif?.estimatedVerticalFovDeg !== null && exif?.estimatedVerticalFovDeg !== undefined && (
            <span className="rounded-md bg-(--skyra-surface-hover)/50 px-1.5 py-0.5 text-[10px] tabular-nums text-(--skyra-accent)">
              EXIF {Math.round(exif.estimatedVerticalFovDeg)}°
            </span>
          )}
        </div>
        <div className="grid grid-cols-4 gap-1 rounded-lg bg-(--skyra-bg-canvas)/55 p-1">
          {FOV_HINT_PRESETS.map((preset) => {
            const active = hintedFovMode === preset.value;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={isBusy}
                onClick={() => {
                  onChangeFovHint(preset.value);
                }}
                aria-pressed={active}
                data-tip={preset.tip}
                className={`rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                  active
                    ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                    : "text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/50 hover:text-(--skyra-text-primary)"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-medium text-(--skyra-text-muted)">
            Horizon Mask
          </span>
          <div className="flex gap-0.5 rounded-md bg-(--skyra-bg-canvas)/55 p-0.5">
            {HORIZON_MASK_PRESETS.map((preset) => {
              const active = horizonMaskMode === preset;
              const autoPctDisplay = extraction?.autoMaskGrid?.maskedPct ?? horizonMaskBottomPct;
              const label =
                preset === "auto"
                  ? horizonMaskMode === "auto" && autoPctDisplay > 0
                    ? `Auto ${String(Math.round(autoPctDisplay))}%`
                    : "Auto"
                  : preset === 0
                    ? "Off"
                    : `${String(preset)}%`;
              return (
                <button
                  key={String(preset)}
                  type="button"
                  disabled={isBusy}
                  aria-pressed={active}
                  onClick={() => {
                    onChangeHorizonMask(preset);
                  }}
                  data-tip="Auto-detect skyline/buildings or set a manual bottom cut excluded from extraction and 3D overlay"
                  className={`rounded px-1 py-0.5 text-[9.5px] font-medium tabular-nums transition-colors disabled:opacity-50 ${
                    active
                      ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                      : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px]">
          <span className="text-(--skyra-text-muted)">Foreground Box Mask</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isBusy}
              aria-pressed={maskToolActive}
              onClick={onToggleMaskTool}
              data-tip="Drag rectangles over buildings, trees, or lamps to exclude them without cropping"
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors disabled:opacity-50 ${
                maskToolActive
                  ? "bg-rose-500/25 text-rose-200"
                  : "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              <SquareDashedMousePointer size={11} strokeWidth={1.6} aria-hidden="true" />
              {maskToolActive ? "Drawing..." : "Mask Box"}
            </button>
            {excludeRects.length > 0 && (
              <button
                type="button"
                disabled={isBusy}
                onClick={onClearExcludeRects}
                aria-label="Clear custom mask boxes"
                data-tip="Clear all drawn foreground mask boxes and re-solve"
                className="inline-flex items-center gap-0.5 rounded bg-(--skyra-surface-hover)/40 px-1.5 py-0.5 text-[10px] tabular-nums text-rose-200 transition-colors hover:bg-rose-500/20 disabled:opacity-50"
              >
                <Trash2 size={10} strokeWidth={1.6} aria-hidden="true" />
                {String(excludeRects.length)}
              </button>
            )}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px]">
          <span className="text-(--skyra-text-muted)">Channel</span>
          <div className="flex gap-0.5 rounded-md bg-(--skyra-bg-canvas)/55 p-0.5">
            {(
              [
                { id: "auto", label: "Auto" },
                { id: "luminance", label: "Luma" },
                { id: "green", label: "Green" }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isBusy}
                aria-pressed={channelMode === opt.id}
                onClick={() => {
                  onChangeChannelMode(opt.id);
                }}
                data-tip="Green channel reduces wide-angle lens chromatic aberration on corner stars"
                className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium transition-colors disabled:opacity-50 ${
                  channelMode === opt.id
                    ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                    : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px]">
          <span className="text-(--skyra-text-muted)">Parity</span>
          <div className="flex gap-0.5 rounded-md bg-(--skyra-bg-canvas)/55 p-0.5">
            {(
              [
                { id: "normal", label: "Normal" },
                { id: "both", label: "Both" },
                { id: "mirrored", label: "Mirrored" }
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isBusy}
                aria-pressed={parityMode === opt.id}
                onClick={() => {
                  onChangeParityMode(opt.id);
                }}
                data-tip="Default Both checks normal and mirrored orientations (like telescope diagonals)"
                className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium transition-colors disabled:opacity-50 ${
                  parityMode === opt.id
                    ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                    : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {hasCloudSolverConfigured() && onChangeSolveMode && (
          <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px]">
            <span className="text-(--skyra-text-muted)">Solve Engine</span>
            <div className="flex gap-0.5 rounded-md bg-(--skyra-bg-canvas)/55 p-0.5">
              {(
                [
                  {
                    id: "online",
                    label: "Online",
                    tip: "Default: extract star coordinates locally (photo stays on device) and solve via Skyra Cloud across 0.14°–80° with 0 MB downloads"
                  },
                  {
                    id: "offline",
                    label: "Offline",
                    tip: "Solve locally in your browser using bundled catalogs and any downloaded Offline Packs"
                  }
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={isBusy}
                  aria-pressed={solveMode === opt.id}
                  onClick={() => {
                    onChangeSolveMode(opt.id);
                  }}
                  data-tip={opt.tip}
                  className={`rounded px-1.5 py-0.5 text-[9.5px] font-medium transition-colors disabled:opacity-50 ${
                    solveMode === opt.id
                      ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                      : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {!exif?.dateTimeMs && (
          <div className="mt-2 flex items-center justify-between gap-2 text-[10.5px]">
            <span className="text-(--skyra-text-muted)">Urban Planets Helper</span>
            <button
              type="button"
              disabled={isBusy}
              onClick={onCheckPlanetsAtCurrentTime}
              aria-pressed={planetsTimestampMs !== null}
              data-tip="Only enable if photo was taken near Skyra's current clock time (helps Bortle 8-9 skies using Jupiter/Venus)"
              className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors disabled:opacity-50 ${
                planetsTimestampMs !== null
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
              }`}
            >
              {planetsTimestampMs !== null ? "Using Current Time" : "Match Now Planets"}
            </button>
          </div>
        )}
      </div>

      {isBusy && (
        <div className="rounded-xl bg-(--skyra-surface-hover)/35 p-3">
          <div className="flex items-center gap-2 text-xs font-medium text-(--skyra-accent)">
            <Sparkles size={14} strokeWidth={1.5} className="animate-pulse" aria-hidden="true" />
            <span>{SOLVER_STAGE_LABELS[status]}</span>
          </div>
          <p className="mt-1 text-[11px] text-(--skyra-text-muted)">
            {status === "cloud-solving"
              ? "Matching ~15 KB extracted star pattern on Skyra Cloud (photo stays on device)."
              : "Running purely in a background Web Worker — your sky view remains interactive."}
          </p>
        </div>
      )}

      {solution && confidenceBadge && (
        <div className="rounded-xl bg-(--skyra-surface-hover)/30 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] ${confidenceBadge.cls}`}>
              <Check size={13} strokeWidth={1.8} aria-hidden="true" />
              {confidenceBadge.label}
            </span>
            <span className="whitespace-nowrap text-[10px] tabular-nums text-(--skyra-text-muted)">
              {Math.round(solution.solveTimeMs)} ms · RMS {solution.residualRmsPx.toFixed(1)} px
            </span>
          </div>

          {solution.confidenceTier === "low-star" && (
            <p className="mb-2 rounded-lg bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-200">
              Verified sparse urban match ({String(solution.matchedInliers)} stars using {solution.fovHintSourceUsed.toUpperCase()} FOV prior) — confirm overlay alignment visually.
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-(--skyra-bg-canvas)/45 p-2">
              <div className="text-[10px] uppercase tracking-[0.05em] text-(--skyra-text-muted)">
                Center RA / Dec
              </div>
              <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">
                {formatRaHms(solution.centerRaHours)}
              </div>
              <div className="text-[11px] tabular-nums text-(--skyra-text-secondary)">
                {formatDecDms(solution.centerDecDeg)}
              </div>
            </div>

            <div className="rounded-lg bg-(--skyra-bg-canvas)/45 p-2">
              <div className="text-[10px] uppercase tracking-[0.05em] text-(--skyra-text-muted)">
                Field & Equiv. Lens
              </div>
              <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">
                {solution.fovWidthDeg.toFixed(1)}° × {solution.fovHeightDeg.toFixed(1)}°
              </div>
              <div className="flex flex-wrap gap-x-1 text-[11px] tabular-nums text-(--skyra-text-secondary)">
                <span>{computePixelScaleArcsec(solution).toFixed(1)}"/px</span>
                <span aria-hidden="true">·</span>
                <span>~{formatEquivalent35mm(solution.fovHeightDeg)}mm</span>
                <span aria-hidden="true">·</span>
                <span className="whitespace-nowrap">r {computeFieldRadiusDeg(solution).toFixed(1)}°</span>
              </div>
            </div>

            <div className="rounded-lg bg-(--skyra-bg-canvas)/45 p-2">
              <div className="text-[10px] uppercase tracking-[0.05em] text-(--skyra-text-muted)">
                Orientation & Parity
              </div>
              <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">
                {computeOrientationUpLabel(solution)}
              </div>
              <div className="text-[11px] text-(--skyra-text-secondary)">
                Roll {solution.rollDeg.toFixed(1)}° · {solution.parity === -1 ? "Mirrored" : "Normal"}
              </div>
            </div>

            <div className="rounded-lg bg-(--skyra-bg-canvas)/45 p-2">
              <div className="text-[10px] uppercase tracking-[0.05em] text-(--skyra-text-muted)">
                Confidence
              </div>
              <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">
                {solution.matchedInliers}/{solution.checkedDetectedStars} stars
              </div>
              <div className="text-[11px] tabular-nums text-(--skyra-text-secondary)">
                {solution.magnitudeRankCorr !== undefined
                  ? `mag ρ ${solution.magnitudeRankCorr.toFixed(2)} · `
                  : `k1 ${solution.radialK1.toFixed(2)} · `}
                score {Math.round(solution.logOddsScore)}
              </div>
            </div>

            <div className="col-span-2 flex items-center justify-between gap-2 rounded-lg bg-(--skyra-bg-canvas)/45 px-2.5 py-1.5 text-[11px]">
              <span className="text-[10px] uppercase tracking-[0.05em] text-(--skyra-text-muted)">
                Model & Index
              </span>
              <span className="flex items-center gap-1.5 font-medium tabular-nums text-(--skyra-text-secondary)">
                {solvedOn === "cloud" && (
                  <span
                    data-tip={
                      cloudPayloadBytes
                        ? `Solved via Skyra Cloud using ${(cloudPayloadBytes / 1024).toFixed(1)} KB star-list payload`
                        : "Solved via Skyra Cloud"
                    }
                    className="inline-flex items-center gap-1 rounded bg-sky-400/18 px-1.5 py-0.5 text-[9.5px] font-semibold text-sky-200"
                  >
                    <Cloud size={10} strokeWidth={1.7} aria-hidden="true" />
                    Cloud{cloudPayloadBytes ? ` · ${(cloudPayloadBytes / 1024).toFixed(0)}KB` : ""}
                  </span>
                )}
                <span>
                  {formatProjectionLabel(solution)} · {formatIndexSourceLabel(solution.indexSource ?? indexSource)}
                  {isFits ? " · FITS" : ""}
                </span>
              </span>
            </div>
          </div>

          <CalibrationDiagnosticsCard solution={solution} extraction={extraction} />

          <div className="mt-3 flex flex-col gap-1.5">
            <WcsExportBar
              photoName={photoName}
              isFits={isFits}
              imageElement={imageElement}
              layers={layers}
              horizonMaskBottomPct={horizonMaskBottomPct}
              solution={solution}
              annotations={annotations}
              extraction={extraction}
              getRawSourceFile={getRawSourceFile}
            />
            <div className="grid grid-cols-3 gap-1.5">
              <HudButton
                variant="dock"
                active
                onClick={onJumpAndClose}
                className="justify-center gap-1 rounded-lg py-2 text-[11px] font-medium"
              >
                <Compass size={13} strokeWidth={1.5} aria-hidden="true" />
                Jump
              </HudButton>
              <HudButton
                variant="dock"
                active={overlayActive}
                onClick={onToggleOverlay}
                aria-pressed={overlayActive}
                className="justify-center gap-1 rounded-lg py-2 text-[11px] font-medium"
              >
                <Layers size={13} strokeWidth={1.5} aria-hidden="true" />
                {overlayActive ? "Overlay On" : "3D Overlay"}
              </HudButton>
              <HudButton
                variant="dock"
                active={footprintActive}
                onClick={onToggleFootprint}
                aria-pressed={footprintActive}
                data-tip="Show solved 4-corner sky footprint outline on Skyra's 3D dome"
                className="justify-center gap-1 rounded-lg py-2 text-[11px] font-medium"
              >
                <Scan size={13} strokeWidth={1.5} aria-hidden="true" />
                {footprintActive ? "Box On" : "Footprint"}
              </HudButton>
            </div>

            {overlayActive && (
              <OverlayBlendingControls
                options={overlayOptions}
                onChange={onChangeOverlayOptions}
              />
            )}

            <HudButton
              variant="ghost"
              onClick={onApplyFraming}
              className="justify-center gap-1.5 rounded-lg py-1.5 text-xs"
            >
              {framingApplied ? (
                <Check size={13} strokeWidth={1.6} aria-hidden="true" />
              ) : (
                <Crosshair size={13} strokeWidth={1.5} aria-hidden="true" />
              )}
              {framingApplied ? "Applied to Optics Reticle" : "Sync FOV & Roll to Optics Reticle"}
            </HudButton>

            {onOpenPublishGallery &&
              solution.matchedInliers >= 12 &&
              solution.logOddsScore >= 40 &&
              solution.residualRmsPx <= 4.0 &&
              (publishTicket || (hasCloudSolverConfigured() && extraction && extraction.stars.length >= 12)) && (
                <HudButton
                  variant="ghost"
                  onClick={onOpenPublishGallery}
                  data-tip="Opt-in: strip EXIF/GPS and save to your Vault (Private/Unlisted) or publish to the Public Gallery"
                  className="justify-center gap-1.5 rounded-lg bg-emerald-500/12 py-1.5 text-xs text-emerald-200 hover:bg-emerald-500/20"
                >
                  <Upload size={13} strokeWidth={1.5} aria-hidden="true" />
                  Save to Vault / Publish
                </HudButton>
              )}
          </div>
        </div>
      )}

      {solution && (
        <TimeLocationEstimatorCard
          solution={solution}
          exif={exif}
          currentObserver={currentObserver}
          currentSimTimeMs={currentSimTimeMs}
          horizonToolActive={horizonToolActive}
          horizonLine={horizonLine}
          moonPinMode={moonPinMode}
          moonPinPixel={moonPinPixel}
          onToggleHorizonTool={onToggleHorizonTool}
          onChangeHorizonLine={onChangeHorizonLine}
          onToggleMoonPinMode={onToggleMoonPinMode}
          onClearMoonPin={onClearMoonPin}
          onApplyTime={onApplyTime}
          onApplySite={onApplySite}
          onApplyTimeAndSite={onApplyTimeAndSite}
        />
      )}

      {(status === "unmatched" || status === "error") && errorMessage && (
        <div className="rounded-xl bg-(--skyra-danger-border)/15 p-3">
          <div className="text-xs font-semibold text-(--skyra-danger-text)">
            {status === "error" ? "Could Not Read Photo" : "Pattern Not Matched"}
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-(--skyra-text-secondary)">
            {errorMessage}
          </p>
          {status === "unmatched" && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {solveMode !== "online" && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onToggleDeepIndex}
                  data-tip="Prioritize bundled Deep 118k HYG KD-tree (or installed Tycho-2/Gaia pack) for narrowfield shots (0.14°–5°)"
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    useDeepIndex
                      ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                      : "bg-(--skyra-surface-hover)/60 text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)"
                  }`}
                >
                  {useDeepIndex ? "Deep Priority On (All Cascaded)" : "Try Deep 118k First"}
                </button>
              )}
              {onDeepSearch && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onDeepSearch}
                  data-tip="Retry with top 96 stars, 3x more quads, looser hash tolerance, and extended search budget for difficult urban or cropped shots"
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    deepSearch
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-(--skyra-accent)/20 text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
                  }`}
                >
                  {deepSearch ? "Re-run Deep Search (35s)" : "Deep Search (35s)"}
                </button>
              )}
              {solveMode === "offline" && onCloudSolve && hasCloudSolverConfigured() && extraction && extraction.stars.length >= 5 && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onCloudSolve}
                  data-tip="Send only the ~20 KB extracted star coordinates to Skyra Cloud (no photo uploaded, 0 MB packs downloaded)"
                  className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1 text-[11px] font-medium text-sky-200 transition-colors hover:bg-sky-500/30 disabled:opacity-50"
                >
                  <Cloud size={12} strokeWidth={1.6} aria-hidden="true" />
                  Solve Online (~20 KB)
                </button>
              )}
              {solveMode === "online" && onChangeSolveMode && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    onChangeSolveMode("offline");
                  }}
                  data-tip="Switch to local browser catalogs / downloaded Offline Packs"
                  className="rounded-lg bg-(--skyra-surface-hover)/60 px-2.5 py-1 text-[11px] font-medium text-(--skyra-text-primary) transition-colors hover:bg-(--skyra-surface-hover) disabled:opacity-50"
                >
                  Try Offline Engine
                </button>
              )}
            </div>
          )}
          <p className="mt-2 text-[11px] text-(--skyra-text-muted)">
            {typeof hintedFovMode === "number" && hintedFovMode <= 0.8
              ? "Sub-degree fields often need Tycho-2 (V≤11.8) or Gaia DR3 (G≤13.0) Telescope Packs — or fainter mag 13.5+ catalogs if stars are very dim."
              : "Urban tip: Keep Horizon Mask on Auto (or draw a Mask Box over trees/buildings), try Green channel for wide phone lenses, or inspect green stars vs red rejected blobs."}
          </p>
        </div>
      )}

      {extraction && (
        <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
              <Eye size={13} strokeWidth={1.5} aria-hidden="true" />
              Photo Diagnostics
            </span>
            <span className="flex items-center gap-1">
              {extraction.quality.urbanGlowDetected && (
                <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium uppercase text-amber-200">
                  Skyglow
                </span>
              )}
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase ${QUALITY_BADGE_TONE[extraction.quality.rating]}`}
              >
                {extraction.quality.rating}
              </span>
            </span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[11px]">
            <div className="rounded-lg bg-(--skyra-bg-canvas)/40 px-2 py-1.5">
              <div className="text-[10px] text-(--skyra-text-muted)">Stars</div>
              <div className="font-semibold tabular-nums text-(--skyra-text-primary)">
                {extraction.quality.starCount}
              </div>
            </div>
            <div className="rounded-lg bg-(--skyra-bg-canvas)/40 px-2 py-1.5">
              <div className="text-[10px] text-(--skyra-text-muted)">FWHM</div>
              <div className="font-semibold tabular-nums text-(--skyra-text-primary)">
                {extraction.quality.medianFwhmPx.toFixed(1)}px
              </div>
            </div>
            <div className="rounded-lg bg-(--skyra-bg-canvas)/40 px-2 py-1.5">
              <div className="text-[10px] text-(--skyra-text-muted)">BG Luma</div>
              <div className="font-semibold tabular-nums text-(--skyra-text-primary)">
                {Math.round(extraction.quality.backgroundLevel)}
              </div>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-(--skyra-text-muted)">
            {extraction.quality.summary}
          </p>
          {(totalRejectedCount > 0 ||
            (extraction.glareMasks?.length ?? 0) > 0 ||
            (extraction.autoMaskGrid?.maskedPct ?? extraction.autoMaskedBottomPct ?? 0) > 0) && (
            <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] tabular-nums text-(--skyra-text-muted)">
              {(extraction.autoMaskGrid?.maskedPct ?? extraction.autoMaskedBottomPct ?? 0) > 0 && (
                <span
                  data-tip="Orientation-agnostic edge-connected non-sky tile mask (top, bottom, left, and right borders)"
                  className="rounded bg-(--skyra-bg-canvas)/50 px-1.5 py-0.5 text-sky-200"
                >
                  Masked Auto {String(Math.round(extraction.autoMaskGrid?.maskedPct ?? extraction.autoMaskedBottomPct ?? 0))}%
                </span>
              )}
              {(extraction.glareMasks?.length ?? 0) > 0 && (
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-200">
                  {String(extraction.glareMasks?.length ?? 0)} Glare Mask
                </span>
              )}
              {totalRejectedCount > 0 && (
                <span
                  data-tip={rejectedBreakdownTip}
                  className="cursor-help rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-200"
                >
                  Rejected {String(totalRejectedCount)}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {solution && (
        <IdentifiedTagsSection
          solution={solution}
          annotations={annotations}
          constellations={constellations}
          onSelectTarget={onSelectTarget}
        />
      )}

      {solution && onBlinkNearbyPlate && onRefreshNearby && (
        <NearbyAtlasCard
          centerRaHours={solution.centerRaHours}
          centerDecDeg={solution.centerDecDeg}
          fovHeightDeg={solution.fovHeightDeg}
          plates={nearbyPlates}
          loading={nearbyLoading}
          error={nearbyError}
          onBlinkPlate={onBlinkNearbyPlate}
          {...(onAnalyzeGalleryPlate ? { onAnalyzePlate: onAnalyzeGalleryPlate } : {})}
          onJumpToPlate={(plate) => {
            onSelectTarget({
              id: `nearby-${plate.id}`,
              name: plate.title,
              kind: "dso",
              subtitle: `Community plate · ${plate.fovHDeg.toFixed(1)}°`,
              magnitude: 0,
              unitPosition: raDecToUnitCartesian((((plate.raDeg % 360) + 360) % 360) / 15, plate.decDeg)
            });
            onJumpAndClose();
          }}
          onRefresh={onRefreshNearby}
        />
      )}

      <TelescopePacksSection
        solveMode={solveMode}
        {...(onPacksChanged ? { onPacksChanged } : {})}
      />

      {solution && <ExternalSurveyLinks solution={solution} />}
    </div>
  );
}
