import { ArrowLeftRight } from "lucide-react";
import type { SurveyBandConfig, SurveyBandId } from "./cosmosCatalog.ts";
import type { CompareViewMode } from "./ImageCompareSlider.tsx";

export interface CompareToolbarProps {
  readonly availableBands: readonly SurveyBandConfig[];
  readonly bandA: SurveyBandId;
  readonly bandB: SurveyBandId;
  readonly mode: CompareViewMode;
  readonly onChangeBandA: (band: SurveyBandId) => void;
  readonly onChangeBandB: (band: SurveyBandId) => void;
  readonly onSwapBands: () => void;
  readonly onChangeMode: (mode: CompareViewMode) => void;
}

const VIEW_MODES: readonly { readonly id: CompareViewMode; readonly label: string }[] = [
  { id: "slider", label: "Slider" },
  { id: "overlay", label: "Fade" },
  { id: "side", label: "Side by Side" }
];

export function CompareToolbar({
  availableBands,
  bandA,
  bandB,
  mode,
  onChangeBandA,
  onChangeBandB,
  onSwapBands,
  onChangeMode
}: CompareToolbarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--skyra-surface-hover)/20 p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5 text-[11px] text-(--skyra-text-muted)">
          <span>Left</span>
          <select
            value={bandA}
            onChange={(e) => {
              onChangeBandA(e.target.value as SurveyBandId);
            }}
            className="skyra-touch-btn rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/70 px-2 py-1 text-[11px] text-(--skyra-text-primary)"
          >
            {availableBands.map((b) => (
              <option key={b.id} value={b.id} className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">
                {b.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={onSwapBands}
          aria-label="Swap left and right wavelength bands"
          className="skyra-touch-btn rounded-lg bg-(--skyra-surface-hover)/45 p-1.5 text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)"
        >
          <ArrowLeftRight size={13} strokeWidth={1.5} aria-hidden="true" />
        </button>

        <label className="flex items-center gap-1.5 text-[11px] text-(--skyra-text-muted)">
          <span>Right</span>
          <select
            value={bandB}
            onChange={(e) => {
              onChangeBandB(e.target.value as SurveyBandId);
            }}
            className="skyra-touch-btn rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/70 px-2 py-1 text-[11px] text-(--skyra-text-primary)"
          >
            {availableBands.map((b) => (
              <option key={b.id} value={b.id} className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">
                {b.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center gap-1 rounded-lg bg-(--skyra-bg-canvas)/60 p-0.5">
        {VIEW_MODES.map((opt) => (
          <button
            key={opt.id}
            type="button"
            aria-pressed={mode === opt.id}
            onClick={() => {
              onChangeMode(opt.id);
            }}
            className={`skyra-touch-btn rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap ${
              mode === opt.id
                ? "bg-(--skyra-accent)/22 text-(--skyra-accent)"
                : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}
