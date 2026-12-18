import { Sparkles } from "lucide-react";
import { triggerHaptic } from "../../lib/haptics.ts";

export interface StarLimitSlidersProps {
  readonly magOffset: number;
  readonly brightnessScale: number;
  readonly onChangeMagOffset: (offset: number) => void;
  readonly onChangeBrightnessScale: (scale: number) => void;
}

function formatLimitBadge(magOffset: number): string {
  const approxMag = (7.0 + magOffset).toFixed(1);
  if (magOffset <= -1.2) return `Mag ${approxMag} · Bright`;
  if (magOffset >= 1.8) return `Mag ${approxMag} · Deep`;
  return `Mag ${approxMag} · Natural`;
}

/**
 * Shared magnitude cutoff and glow brightness sliders reused across mobile quick-tools and planner.
 */
export function StarLimitSliders({
  magOffset,
  brightnessScale,
  onChangeMagOffset,
  onChangeBrightnessScale
}: StarLimitSlidersProps) {
  const isDefault = Math.abs(magOffset) < 0.05 && Math.abs(brightnessScale - 1) < 0.02;

  return (
    <div className="space-y-2.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/30 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Sparkles size={11} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
          <span>Star Density &amp; Brightness</span>
        </span>
        {!isDefault && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              onChangeMagOffset(0);
              onChangeBrightnessScale(1);
            }}
            data-tip="Reset star density and brightness to natural defaults"
            className="min-h-6 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/50 px-2 py-0.5 text-[10px] font-medium text-(--skyra-text-secondary) transition-colors hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
          >
            Reset
          </button>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <label
            htmlFor="skyra-star-limit"
            data-tip="Control how many faint stars appear on the sky dome"
            className="text-(--skyra-text-secondary)"
          >
            Magnitude Limit
          </label>
          <span className="tabular-nums font-medium text-(--skyra-accent)">
            {formatLimitBadge(magOffset)}
          </span>
        </div>
        <input
          id="skyra-star-limit"
          type="range"
          min={-3.0}
          max={4.0}
          step={0.2}
          value={magOffset}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (Math.round(next) !== Math.round(magOffset)) {
              triggerHaptic("light");
            }
            onChangeMagOffset(next);
          }}
          className="h-2 w-full cursor-pointer accent-sky-400"
        />
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10px]">
          <label htmlFor="skyra-star-glow" className="text-(--skyra-text-secondary)">
            Star Brightness
          </label>
          <span className="tabular-nums font-medium text-(--skyra-text-primary)">
            {Math.round(brightnessScale * 100)}%
          </span>
        </div>
        <input
          id="skyra-star-glow"
          type="range"
          min={0.6}
          max={1.6}
          step={0.05}
          value={brightnessScale}
          onChange={(e) => {
            onChangeBrightnessScale(Number(e.target.value));
          }}
          className="h-2 w-full cursor-pointer accent-sky-400"
        />
      </div>
    </div>
  );
}
