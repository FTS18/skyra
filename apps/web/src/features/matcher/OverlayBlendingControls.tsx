import type { PhotoOverlayRenderOptions } from "@skyra/sky-engine";
import { SlidersHorizontal } from "lucide-react";

export interface OverlayBlendingControlsProps {
  readonly options: PhotoOverlayRenderOptions;
  readonly onChange: (patch: Partial<PhotoOverlayRenderOptions>) => void;
}

export function OverlayBlendingControls({ options, onChange }: OverlayBlendingControlsProps) {
  return (
    <div className="mt-1.5 flex flex-col gap-2 rounded-lg bg-(--skyra-bg-canvas)/50 p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
          <SlidersHorizontal size={11} strokeWidth={1.5} aria-hidden="true" />
          Overlay Blending
        </span>
        <div
          role="group"
          aria-label="Overlay blend mode"
          className="flex rounded-md bg-(--skyra-surface-hover)/35 p-0.5"
        >
          {(
            [
              { id: "natural", label: "Natural" },
              { id: "screen", label: "Glow" }
            ] as const
          ).map((mode) => {
            const active = options.blendMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  onChange({ blendMode: mode.id });
                }}
                className={`rounded px-2 py-0.5 text-[10px] font-medium transition-colors ${
                  active
                    ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                    : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      </div>

      <label className="flex items-center gap-2">
        <span className="w-20 shrink-0 text-[10.5px] text-(--skyra-text-muted)">Opacity</span>
        <input
          type="range"
          min={10}
          max={100}
          step={5}
          value={Math.round(options.opacity * 100)}
          onChange={(e) => {
            onChange({ opacity: Number(e.target.value) / 100 });
          }}
          aria-label="3D photo overlay opacity"
          className="h-1.5 flex-1 accent-(--skyra-accent)"
        />
        <span className="w-8 text-right text-[10.5px] tabular-nums text-(--skyra-text-secondary)">
          {Math.round(options.opacity * 100)}%
        </span>
      </label>

      <label className="flex items-center gap-2">
        <span className="w-20 shrink-0 text-[10.5px] text-(--skyra-text-muted)">Edge Feather</span>
        <input
          type="range"
          min={0}
          max={30}
          step={2}
          value={Math.round(options.edgeFeather * 100)}
          onChange={(e) => {
            onChange({ edgeFeather: Number(e.target.value) / 100 });
          }}
          aria-label="Photo overlay edge feather"
          className="h-1.5 flex-1 accent-(--skyra-accent)"
        />
        <span className="w-8 text-right text-[10.5px] tabular-nums text-(--skyra-text-secondary)">
          {Math.round(options.edgeFeather * 100)}%
        </span>
      </label>

      <label className="flex items-center gap-2">
        <span className="w-20 shrink-0 text-[10.5px] text-(--skyra-text-muted)">Skyglow Cut</span>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(options.skyglowSuppression * 100)}
          onChange={(e) => {
            onChange({ skyglowSuppression: Number(e.target.value) / 100 });
          }}
          aria-label="Urban skyglow suppression"
          className="h-1.5 flex-1 accent-(--skyra-accent)"
        />
        <span className="w-8 text-right text-[10.5px] tabular-nums text-(--skyra-text-secondary)">
          {Math.round(options.skyglowSuppression * 100)}%
        </span>
      </label>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <label className="flex items-center gap-1.5 text-[10.5px] text-(--skyra-text-secondary)">
          <input
            type="checkbox"
            checked={options.horizonFadeEnabled}
            onChange={(e) => {
              onChange({ horizonFadeEnabled: e.target.checked });
            }}
            className="h-3.5 w-3.5 rounded accent-(--skyra-accent)"
          />
          <span>Real Horizon Fade</span>
        </label>
        {options.horizonFadeEnabled && (
          <div className="flex items-center gap-1.5">
            <input
              type="range"
              min={-10}
              max={15}
              step={1}
              value={Math.round(options.horizonFadeAltDeg)}
              onChange={(e) => {
                onChange({ horizonFadeAltDeg: Number(e.target.value) });
              }}
              aria-label="Horizon fade altitude degrees"
              className="h-1.5 w-20 accent-(--skyra-accent)"
            />
            <span className="w-7 text-right text-[10.5px] tabular-nums text-(--skyra-text-secondary)">
              {Math.round(options.horizonFadeAltDeg)}°
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
