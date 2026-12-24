import {
  computeFieldRadiusDeg,
  computeOrientationUpLabel,
  computePixelScaleArcsec,
  raDecToUnitCartesian,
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
import { Check, Cloud, Compass, Crosshair, Eye, Layers, Scan, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { hasCloudSolverConfigured, type SolveExecutionMode } from "../../lib/apiClient.ts";
import type { GalleryPlateView } from "../../lib/galleryClient.ts";
import type { HorizonMaskMode, PlateFovHintMode, PlateSolveStatus } from "../../hooks/usePlateSolver.ts";
import type { PlateIndexSource } from "../../workers/plateSolverProtocol.ts";
import type { SearchableTarget } from "../sky-hud/SearchPanel.tsx";
import { CalibrationDiagnosticsCard } from "./CalibrationDiagnosticsCard.tsx";
import type { AnnotationLayerVisibility } from "./drawPhotoAnnotations.ts";
import { ExternalSurveyLinks } from "./ExternalSurveyLinks.tsx";
import { IdentifiedTagsSection } from "./IdentifiedTagsSection.tsx";
import { UnmatchedTransientsList } from "./UnmatchedTransientsList.tsx";
import {
  formatDecDms,
  formatEquivalent35mm,
  formatIndexSourceLabel,
  formatProjectionLabel,
  formatRaHms
} from "./matcherUtils.ts";
import { NearbyAtlasCard } from "./NearbyAtlasCard.tsx";
import { SolvedVisibilityCard } from "./SolvedVisibilityCard.tsx";
import { OverlayBlendingControls } from "./OverlayBlendingControls.tsx";
import { SolverControlsTab } from "./SolverControlsTab.tsx";
import { SolverProgressBanner } from "./SolverProgressBanner.tsx";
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
  readonly activeTransientIdx?: number | null;
  readonly onSelectTransientIdx?: (idx: number | null) => void;
}

type SidebarTab = "result" | "controls";

const QUALITY_BADGE_TONE = {
  sharp: "bg-(--skyra-success-bg) text-(--skyra-success-text)",
  soft: "bg-(--skyra-warning-bg) text-(--skyra-warning-text)",
  trailed: "bg-(--skyra-warning-bg) text-(--skyra-warning-text)",
  sparse: "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted)",
  cloudy: "bg-(--skyra-danger-bg) text-(--skyra-danger-text)"
} as const;

const CONFIDENCE_BADGE: Readonly<
  Record<PlateSolveConfidenceTier, { readonly label: string; readonly cls: string }>
> = {
  high: { label: "Plate Solved", cls: "text-(--skyra-accent)" },
  standard: { label: "Solved", cls: "text-(--skyra-text-primary)" },
  "low-star": { label: "Low-Star Match", cls: "text-(--skyra-warning-text)" }
};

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
    onRefreshNearby,
    activeTransientIdx = null,
    onSelectTransientIdx
  } = props;

  const [tab, setTab] = useState<SidebarTab>(solution ? "result" : "controls");

  useEffect(() => {
    if (status === "solved") setTab("result");
    else if (status === "unmatched" || status === "error") setTab("controls");
  }, [status]);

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

  const canPublish =
    Boolean(onOpenPublishGallery) &&
    Boolean(solution) &&
    (solution?.matchedInliers ?? 0) >= 12 &&
    (solution?.logOddsScore ?? 0) >= 40 &&
    (solution?.residualRmsPx ?? 99) <= 4.0 &&
    Boolean(publishTicket || (hasCloudSolverConfigured() && extraction && extraction.stars.length >= 12));

  return (
    <div className="flex flex-col gap-2.5 lg:h-full lg:min-h-0">
      {solution && confidenceBadge && (
        <div className="shrink-0 flex flex-col gap-0.5 rounded-xl border border-(--skyra-border) bg-(--skyra-bg-surface)/95 px-3 py-2 backdrop-blur-md">
          <div className={`flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.05em] ${confidenceBadge.cls}`}>
            <Check size={12} strokeWidth={2} aria-hidden="true" />
            <span>{confidenceBadge.label}</span>
            <span className="tabular-nums text-(--skyra-text-muted)">
              · {solution.residualRmsPx.toFixed(1)}px
            </span>
          </div>
          <div className="truncate text-[11px] tabular-nums text-(--skyra-text-secondary)">
            {formatRaHms(solution.centerRaHours)} {formatDecDms(solution.centerDecDeg)} · {solution.fovWidthDeg.toFixed(1)}°×{solution.fovHeightDeg.toFixed(1)}°
          </div>
        </div>
      )}

      {isBusy && <SolverProgressBanner status={status} />}

      <div
        role="tablist"
        aria-label="Plate solver sidebar sections"
        className="grid shrink-0 grid-cols-2 gap-1 rounded-xl bg-(--skyra-bg-canvas)/60 p-1"
      >
        {(
          [
            {
              id: "result",
              label: nearbyPlates.length > 0 ? `Result · Nearby (${String(nearbyPlates.length)})` : "Result"
            },
            { id: "controls", label: "Controls" }
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => {
              setTab(item.id);
            }}
            className={`skyra-touch-btn rounded-lg px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
              tab === item.id
                ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                : "text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/45 hover:text-(--skyra-text-primary)"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        style={{
          maskImage: "linear-gradient(to bottom, transparent 0, black 18px, black 100%)",
          WebkitMaskImage: "linear-gradient(to bottom, transparent 0, black 18px, black 100%)"
        }}
        className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto scroll-pt-4 pt-2.5 pr-1 pb-4"
      >

      {tab === "controls" && (
        <>
          <SolverControlsTab
            isBusy={isBusy}
            solveMode={solveMode}
            hintedFovMode={hintedFovMode}
            horizonMaskMode={horizonMaskMode}
            horizonMaskBottomPct={horizonMaskBottomPct}
            excludeRects={excludeRects}
            maskToolActive={maskToolActive}
            parityMode={parityMode}
            channelMode={channelMode}
            planetsTimestampMs={planetsTimestampMs}
            exif={exif}
            extraction={extraction}
            onChangeFovHint={onChangeFovHint}
            onChangeHorizonMask={onChangeHorizonMask}
            onToggleMaskTool={onToggleMaskTool}
            onClearExcludeRects={onClearExcludeRects}
            onChangeParityMode={onChangeParityMode}
            onChangeChannelMode={onChangeChannelMode}
            {...(onChangeSolveMode ? { onChangeSolveMode } : {})}
            onCheckPlanetsAtCurrentTime={onCheckPlanetsAtCurrentTime}
          />

          {(status === "unmatched" || status === "error") && errorMessage && (
            <div className="rounded-xl bg-(--skyra-danger-bg) p-3">
              <div className="text-xs font-semibold text-(--skyra-danger-text)">
                {status === "error" ? "Could Not Read Photo" : "Pattern Not Matched"}
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-(--skyra-text-secondary)">
                {errorMessage}
              </p>
              {status === "unmatched" && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {solveMode !== "online" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={onToggleDeepIndex}
                      className={`skyra-touch-btn rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                        useDeepIndex
                          ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                          : "bg-(--skyra-surface-hover)/60 text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)"
                      }`}
                    >
                      {useDeepIndex ? "Deep Priority On" : "Try Deep 118k First"}
                    </button>
                  )}
                  {onDeepSearch && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={onDeepSearch}
                      className={`skyra-touch-btn rounded-lg px-2.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
                        deepSearch
                          ? "bg-(--skyra-warning-bg) text-(--skyra-warning-text)"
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
                      className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-accent) disabled:opacity-50"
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
                      className="skyra-touch-btn rounded-lg bg-(--skyra-surface-hover)/60 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-text-primary) disabled:opacity-50"
                    >
                      Try Offline Engine
                    </button>
                  )}
                </div>
              )}
              <p className="mt-2 text-[11px] leading-relaxed text-(--skyra-text-muted)">
                {typeof hintedFovMode === "number" && hintedFovMode <= 0.8
                  ? "Sub-degree fields often need Tycho-2 (V≤11.8) or Gaia DR3 (G≤13.0) packs via Online mode or Offline Packs."
                  : "Urban tip: keep Horizon Mask on Auto, draw a Mask Box over trees/buildings, or try the Green channel for wide phone lenses."}
              </p>
            </div>
          )}

          {extraction && (
            <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
                  <Eye size={13} strokeWidth={1.5} aria-hidden="true" />
                  Extraction Diagnostics
                </span>
                <span className="flex items-center gap-1">
                  {extraction.quality.urbanGlowDetected && (
                    <span className="rounded-md bg-(--skyra-warning-bg) px-1.5 py-0.5 text-[11px] font-medium text-(--skyra-warning-text)">
                      Skyglow
                    </span>
                  )}
                  <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium capitalize ${QUALITY_BADGE_TONE[extraction.quality.rating]}`}>
                    {extraction.quality.rating}
                  </span>
                </span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[11px]">
                <div className="rounded-lg bg-(--skyra-bg-canvas)/40 px-2 py-1.5">
                  <div className="text-[11px] text-(--skyra-text-muted)">Stars</div>
                  <div className="font-semibold tabular-nums text-(--skyra-text-primary)">{extraction.quality.starCount}</div>
                </div>
                <div className="rounded-lg bg-(--skyra-bg-canvas)/40 px-2 py-1.5">
                  <div className="text-[11px] text-(--skyra-text-muted)">FWHM</div>
                  <div className="font-semibold tabular-nums text-(--skyra-text-primary)">{extraction.quality.medianFwhmPx.toFixed(1)}px</div>
                </div>
                <div className="rounded-lg bg-(--skyra-bg-canvas)/40 px-2 py-1.5">
                  <div className="text-[11px] text-(--skyra-text-muted)">BG Luma</div>
                  <div className="font-semibold tabular-nums text-(--skyra-text-primary)">{Math.round(extraction.quality.backgroundLevel)}</div>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-(--skyra-text-muted)">{extraction.quality.summary}</p>
              {(totalRejectedCount > 0 ||
                (extraction.glareMasks?.length ?? 0) > 0 ||
                (extraction.autoMaskGrid?.maskedPct ?? extraction.autoMaskedBottomPct ?? 0) > 0) && (
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                  {(extraction.autoMaskGrid?.maskedPct ?? extraction.autoMaskedBottomPct ?? 0) > 0 && (
                    <span className="rounded bg-(--skyra-accent)/15 px-1.5 py-0.5 text-(--skyra-accent)">
                      Masked Auto {String(Math.round(extraction.autoMaskGrid?.maskedPct ?? extraction.autoMaskedBottomPct ?? 0))}%
                    </span>
                  )}
                  {(extraction.glareMasks?.length ?? 0) > 0 && (
                    <span className="rounded bg-(--skyra-danger-bg) px-1.5 py-0.5 text-(--skyra-danger-text)">
                      {String(extraction.glareMasks?.length ?? 0)} Glare
                    </span>
                  )}
                  {totalRejectedCount > 0 && (
                    <span data-tip={rejectedBreakdownTip} className="cursor-help rounded bg-(--skyra-danger-bg) px-1.5 py-0.5 text-(--skyra-danger-text)">
                      Rejected {String(totalRejectedCount)}
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}

      {tab === "result" && (
        <>
          {!solution ? (
            <div className="rounded-xl bg-(--skyra-surface-hover)/20 p-4 text-center text-xs text-(--skyra-text-muted)">
              {isBusy
                ? "Solving plate geometry — results will appear here automatically."
                : "No solved plate yet. Adjust FOV hint or horizon mask in Controls to retry."}
            </div>
          ) : (
            <>
              <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
                {solution.confidenceTier === "low-star" && (
                  <p className="mb-2 rounded-lg bg-(--skyra-warning-bg) px-2.5 py-1.5 text-[11px] text-(--skyra-warning-text)">
                    Sparse urban match ({String(solution.matchedInliers)} stars via {solution.fovHintSourceUsed.toUpperCase()} prior) — confirm overlay visually.
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-(--skyra-bg-canvas)/45 p-2">
                    <div className="text-[11px] text-(--skyra-text-muted)">Center RA / Dec</div>
                    <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">{formatRaHms(solution.centerRaHours)}</div>
                    <div className="text-[11px] tabular-nums text-(--skyra-text-secondary)">{formatDecDms(solution.centerDecDeg)}</div>
                  </div>
                  <div className="rounded-lg bg-(--skyra-bg-canvas)/45 p-2">
                    <div className="text-[11px] text-(--skyra-text-muted)">Field & Lens</div>
                    <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">{solution.fovWidthDeg.toFixed(1)}° × {solution.fovHeightDeg.toFixed(1)}°</div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-snug tabular-nums text-(--skyra-text-secondary)">
                      <span className="whitespace-nowrap">{computePixelScaleArcsec(solution).toFixed(1)}&quot;/px</span>
                      <span className="whitespace-nowrap">~{formatEquivalent35mm(solution.fovHeightDeg)}mm</span>
                      <span className="whitespace-nowrap">r {computeFieldRadiusDeg(solution).toFixed(1)}°</span>
                    </div>
                  </div>
                  <div className="rounded-lg bg-(--skyra-bg-canvas)/45 p-2">
                    <div className="text-[11px] text-(--skyra-text-muted)">Orientation</div>
                    <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">{computeOrientationUpLabel(solution)}</div>
                    <div className="text-[11px] text-(--skyra-text-secondary)">Roll {solution.rollDeg.toFixed(1)}° · {solution.parity === -1 ? "Mirrored" : "Normal"}</div>
                  </div>
                  <div className="rounded-lg bg-(--skyra-bg-canvas)/45 p-2">
                    <div className="text-[11px] text-(--skyra-text-muted)">Confidence</div>
                    <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">{solution.matchedInliers}/{solution.checkedDetectedStars} stars</div>
                    <div className="text-[11px] tabular-nums text-(--skyra-text-secondary)">
                      {solution.magnitudeRankCorr !== undefined ? `ρ ${solution.magnitudeRankCorr.toFixed(2)} · ` : `k1 ${solution.radialK1.toFixed(2)} · `}
                      score {Math.round(solution.logOddsScore)}
                    </div>
                  </div>
                  <div className="col-span-2 flex flex-col gap-1 rounded-lg bg-(--skyra-bg-canvas)/45 px-2.5 py-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-(--skyra-text-muted)">Model &amp; Index</span>
                      {solvedOn === "cloud" && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-(--skyra-accent)/15 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-(--skyra-accent)">
                          <Cloud size={11} strokeWidth={1.7} aria-hidden="true" />
                          Cloud{cloudPayloadBytes ? ` · ${(cloudPayloadBytes / 1024).toFixed(0)} KB` : ""}
                        </span>
                      )}
                    </div>
                    <div className="truncate font-mono text-[11px] font-medium tabular-nums text-(--skyra-text-secondary)">
                      {formatProjectionLabel(solution)} · {formatIndexSourceLabel(solution.indexSource ?? indexSource)}
                      {isFits ? " · FITS" : ""}
                    </div>
                  </div>
                </div>

                <CalibrationDiagnosticsCard solution={solution} extraction={extraction} />

                <div className="mt-3.5 flex flex-col gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={onToggleOverlay}
                      aria-pressed={overlayActive}
                      className={`skyra-touch-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                        overlayActive
                          ? "border-(--skyra-accent)/45 bg-(--skyra-accent)/20 text-(--skyra-accent)"
                          : "border-(--skyra-border) bg-(--skyra-bg-canvas)/45 text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/50"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${overlayActive ? "bg-(--skyra-accent)" : "bg-(--skyra-text-muted)/60"}`}
                      />
                      <Layers size={12} strokeWidth={1.5} aria-hidden="true" />
                      {overlayActive ? "Overlay On" : "3D Overlay"}
                    </button>
                    <button
                      type="button"
                      onClick={onToggleFootprint}
                      aria-pressed={footprintActive}
                      className={`skyra-touch-btn inline-flex flex-1 items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                        footprintActive
                          ? "border-(--skyra-accent)/45 bg-(--skyra-accent)/20 text-(--skyra-accent)"
                          : "border-(--skyra-border) bg-(--skyra-bg-canvas)/45 text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/50"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${footprintActive ? "bg-(--skyra-accent)" : "bg-(--skyra-text-muted)/60"}`}
                      />
                      <Scan size={12} strokeWidth={1.5} aria-hidden="true" />
                      {footprintActive ? "Box On" : "Footprint"}
                    </button>
                  </div>

                  {overlayActive && <OverlayBlendingControls options={overlayOptions} onChange={onChangeOverlayOptions} />}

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
                </div>
              </div>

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

              <IdentifiedTagsSection
                solution={solution}
                annotations={annotations}
                constellations={constellations}
                onSelectTarget={onSelectTarget}
              />

              {(solution.unmatchedTransients?.length ?? 0) > 0 && (
                <div className="rounded-xl bg-(--skyra-surface-hover)/25 px-3 pb-3 pt-0.5">
                  <UnmatchedTransientsList
                    transients={solution.unmatchedTransients ?? []}
                    activeIndex={activeTransientIdx}
                    onSelectIndex={(idx) => {
                      onSelectTransientIdx?.(idx);
                    }}
                    onJumpTarget={onSelectTarget}
                  />
                </div>
              )}

              <SolvedVisibilityCard
                solution={solution}
                observer={currentObserver}
                simTimeMs={currentSimTimeMs}
              />

              {onBlinkNearbyPlate && onRefreshNearby && (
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

              <ExternalSurveyLinks solution={solution} />
            </>
          )}

          <TelescopePacksSection
            solveMode={solveMode}
            {...(onPacksChanged ? { onPacksChanged } : {})}
          />
        </>
      )}
      </div>

      {solution && (
        <div className="shrink-0 flex flex-col gap-1.5 border-t border-(--skyra-border) bg-(--skyra-bg-surface)/95 pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md">
          <div className="grid grid-cols-2 gap-1.5">
            <HudButton
              variant="dock"
              active
              onClick={onJumpAndClose}
              className="skyra-touch-btn justify-center gap-1.5 rounded-lg py-2 text-xs font-medium"
            >
              <Compass size={13} strokeWidth={1.6} aria-hidden="true" />
              Jump
            </HudButton>
            <HudButton
              variant={framingApplied ? "ghost" : "surface"}
              onClick={onApplyFraming}
              className={`skyra-touch-btn justify-center gap-1.5 rounded-lg py-2 text-xs font-medium ${
                framingApplied
                  ? "bg-(--skyra-surface-hover)/30 text-(--skyra-text-muted)"
                  : ""
              }`}
            >
              {framingApplied ? <Check size={13} strokeWidth={1.6} aria-hidden="true" /> : <Crosshair size={13} strokeWidth={1.5} aria-hidden="true" />}
              {framingApplied ? "Synced" : "Sync Reticle"}
            </HudButton>
          </div>
          {canPublish && onOpenPublishGallery && (
            <HudButton
              variant="ghost"
              onClick={onOpenPublishGallery}
              className="skyra-touch-btn w-full justify-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/22 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30"
            >
              <Upload size={13} strokeWidth={1.6} aria-hidden="true" />
              Save to Vault / Publish
            </HudButton>
          )}
        </div>
      )}
    </div>
  );
}
