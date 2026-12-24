import { MoveHorizontal } from "lucide-react";
import type { KeyboardEvent } from "react";

export function CompareSplitHandle({
  labelA,
  labelB,
  split,
  onSplitChange
}: {
  readonly labelA: string;
  readonly labelB: string;
  readonly split: number;
  readonly onSplitChange: (pct: number) => void;
}) {
  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      onSplitChange(split - (e.shiftKey ? 10 : 3));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      onSplitChange(split + (e.shiftKey ? 10 : 3));
    } else if (e.key === "Home") {
      e.preventDefault();
      onSplitChange(0);
    } else if (e.key === "End") {
      e.preventDefault();
      onSplitChange(100);
    }
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={`Compare ${labelA} and ${labelB}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(split)}
      onKeyDown={handleKeyDown}
      style={{ left: `${split.toFixed(2)}%` }}
      className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-(--skyra-text-primary) shadow-[0_0_0_1px_rgba(6,10,20,0.8)] focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
    >
      <div className="absolute top-1/2 left-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-(--skyra-text-primary) bg-(--skyra-bg-surface)/95 text-(--skyra-text-primary) shadow-[0_4px_16px_rgba(2,6,23,0.85)] backdrop-blur-md">
        <MoveHorizontal size={15} strokeWidth={1.8} aria-hidden="true" />
      </div>
    </div>
  );
}

export function CompareOpacityBar({
  labelA,
  labelB,
  opacity,
  onOpacityChange
}: {
  readonly labelA: string;
  readonly labelB: string;
  readonly opacity: number;
  readonly onOpacityChange: (pct: number) => void;
}) {
  return (
    <label className="flex items-center gap-3 rounded-lg bg-(--skyra-surface-hover)/25 px-3 py-2 text-[11px] text-(--skyra-text-secondary)">
      <span className="shrink-0">{labelA}</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(opacity)}
        onChange={(e) => {
          onOpacityChange(Number(e.target.value));
        }}
        aria-label={`Blend opacity between ${labelA} and ${labelB}`}
        className="h-1.5 w-full accent-(--skyra-accent)"
      />
      <span className="shrink-0 tabular-nums text-(--skyra-accent)">
        {labelB} {String(Math.round(opacity))}%
      </span>
    </label>
  );
}
