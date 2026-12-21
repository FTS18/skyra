import type {
  ExifPhotoMetadata,
  ExtractionChannelMode,
  NormalizedMaskRect,
  PlateParityMode,
  StarExtractionResult
} from "@skyra/astro-core";
import { SquareDashedMousePointer, Trash2 } from "lucide-react";
import { hasCloudSolverConfigured, type SolveExecutionMode } from "../../lib/apiClient.ts";
import type { HorizonMaskMode, PlateFovHintMode } from "../../hooks/usePlateSolver.ts";
import { FOV_HINT_PRESETS } from "./matcherUtils.ts";

export interface SolverControlsTabProps {
  readonly isBusy: boolean;
  readonly solveMode: SolveExecutionMode;
  readonly hintedFovMode: PlateFovHintMode;
  readonly horizonMaskMode: HorizonMaskMode;
  readonly horizonMaskBottomPct: number;
  readonly excludeRects: readonly NormalizedMaskRect[];
  readonly maskToolActive: boolean;
  readonly parityMode: PlateParityMode;
  readonly channelMode: ExtractionChannelMode;
  readonly planetsTimestampMs: number | null;
  readonly exif: ExifPhotoMetadata | null;
  readonly extraction: StarExtractionResult | null;
  readonly onChangeFovHint: (mode: PlateFovHintMode) => void;
  readonly onChangeHorizonMask: (mode: HorizonMaskMode) => void;
  readonly onToggleMaskTool: () => void;
  readonly onClearExcludeRects: () => void;
  readonly onChangeParityMode: (mode: PlateParityMode) => void;
  readonly onChangeChannelMode: (mode: ExtractionChannelMode) => void;
  readonly onChangeSolveMode?: (mode: SolveExecutionMode) => void;
  readonly onCheckPlanetsAtCurrentTime: () => void;
}

const HORIZON_MASK_PRESETS: readonly HorizonMaskMode[] = ["auto", 0, 15, 25, 35, 50];

export function SolverControlsTab(props: SolverControlsTabProps) {
  const {
    isBusy,
    solveMode,
    hintedFovMode,
    horizonMaskMode,
    horizonMaskBottomPct,
    excludeRects,
    maskToolActive,
    parityMode,
    channelMode,
    planetsTimestampMs,
    exif,
    extraction,
    onChangeFovHint,
    onChangeHorizonMask,
    onToggleMaskTool,
    onClearExcludeRects,
    onChangeParityMode,
    onChangeChannelMode,
    onChangeSolveMode,
    onCheckPlanetsAtCurrentTime
  } = props;

  return (
    <div className="flex flex-col gap-2.5 rounded-xl bg-(--skyra-surface-hover)/25 p-3">
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
            FOV / Lens Scale Hint
          </span>
          {exif?.estimatedVerticalFovDeg !== null && exif?.estimatedVerticalFovDeg !== undefined && (
            <span className="rounded-md bg-(--skyra-surface-hover)/50 px-1.5 py-0.5 text-[11px] tabular-nums text-(--skyra-accent)">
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
                className={`skyra-touch-btn rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors disabled:opacity-50 ${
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
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-(--skyra-text-muted)">
          Horizon Mask
        </span>
        <div className="flex flex-wrap gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/55 p-0.5">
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
                className={`skyra-touch-btn rounded-md px-2 py-1 text-[11px] font-medium tabular-nums transition-colors disabled:opacity-50 ${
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

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-(--skyra-text-muted)">Foreground Box Mask</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isBusy}
            aria-pressed={maskToolActive}
            onClick={onToggleMaskTool}
            data-tip="Drag rectangles over buildings, trees, or lamps to exclude them without cropping"
            className={`skyra-touch-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
              maskToolActive
                ? "bg-(--skyra-danger-bg) text-(--skyra-danger-text)"
                : "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            <SquareDashedMousePointer size={12} strokeWidth={1.6} aria-hidden="true" />
            {maskToolActive ? "Drawing..." : "Mask Box"}
          </button>
          {excludeRects.length > 0 && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onClearExcludeRects}
              aria-label="Clear custom mask boxes"
              data-tip="Clear all drawn foreground mask boxes and re-solve"
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-danger-bg) px-2 py-1 text-[11px] tabular-nums text-(--skyra-danger-text) disabled:opacity-50"
            >
              <Trash2 size={11} strokeWidth={1.6} aria-hidden="true" />
              {String(excludeRects.length)}
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-(--skyra-text-muted)">Channel</span>
        <div className="flex gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/55 p-0.5">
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
              className={`skyra-touch-btn rounded-md px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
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

      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-(--skyra-text-muted)">Parity</span>
        <div className="flex gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/55 p-0.5">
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
              className={`skyra-touch-btn rounded-md px-2 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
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
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-(--skyra-text-muted)">Solve Engine</span>
          <div className="flex gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/55 p-0.5">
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
                className={`skyra-touch-btn rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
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
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-(--skyra-text-muted)">Urban Planets Helper</span>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCheckPlanetsAtCurrentTime}
            aria-pressed={planetsTimestampMs !== null}
            data-tip="Only enable if photo was taken near Skyra's current clock time (helps Bortle 8-9 skies using Jupiter/Venus)"
            className={`skyra-touch-btn rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50 ${
              planetsTimestampMs !== null
                ? "bg-(--skyra-success-bg) text-(--skyra-success-text)"
                : "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            {planetsTimestampMs !== null ? "Using Current Time" : "Match Now Planets"}
          </button>
        </div>
      )}
    </div>
  );
}
