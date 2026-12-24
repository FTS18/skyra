import { raDecToUnitCartesian, type UnmatchedTransient } from "@skyra/astro-core";
import { ChevronLeft, ChevronRight, Compass } from "lucide-react";
import type { SearchableTarget } from "../sky-hud/SearchPanel.tsx";
import { formatDecDms, formatRaHms } from "./matcherUtils.ts";

export interface UnmatchedTransientsListProps {
  readonly transients: readonly UnmatchedTransient[];
  readonly activeIndex: number | null;
  readonly onSelectIndex: (idx: number | null) => void;
  readonly onJumpTarget: (target: SearchableTarget) => void;
}

export function UnmatchedTransientsList({
  transients,
  activeIndex,
  onSelectIndex,
  onJumpTarget
}: UnmatchedTransientsListProps) {
  if (transients.length === 0) return null;

  const stepBy = (delta: number) => {
    const base = activeIndex === null ? (delta > 0 ? -1 : 0) : activeIndex;
    onSelectIndex(((base + delta) % transients.length + transients.length) % transients.length);
  };

  const jumpToTransient = (item: UnmatchedTransient, idx: number) => {
    const magLabel =
      typeof item.estimatedMag === "number" ? `~V${item.estimatedMag.toFixed(1)}` : `SNR ${item.snr.toFixed(0)}`;
    onJumpTarget({
      id: `transient-${String(idx + 1)}`,
      name: `Transient #${String(idx + 1)}`,
      kind: "star",
      subtitle: `${magLabel} · ${formatRaHms(item.raHours)} ${formatDecDms(item.decDeg)}`,
      magnitude: item.estimatedMag ?? 12,
      unitPosition: raDecToUnitCartesian(item.raHours, item.decDeg)
    });
  };

  return (
    <div className="mt-2.5 border-t border-(--skyra-border)/60 pt-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-[0.05em] text-purple-300">
          {String(transients.length)} Unmatched Bright Source{transients.length === 1 ? "" : "s"}
        </div>
        <div className="flex items-center gap-0.5">
          {activeIndex !== null && (
            <button
              type="button"
              onClick={() => {
                onSelectIndex(null);
              }}
              className="mr-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/50 hover:text-(--skyra-text-primary)"
            >
              Show all
            </button>
          )}
          <button
            type="button"
            aria-label="Previous unmatched source"
            onClick={() => {
              stepBy(-1);
            }}
            className="rounded p-1 text-(--skyra-text-muted) transition-colors hover:bg-(--skyra-surface-hover)/50 hover:text-(--skyra-text-primary)"
          >
            <ChevronLeft size={12} strokeWidth={1.6} aria-hidden="true" />
          </button>
          <span className="min-w-8 text-center text-[10px] tabular-nums text-(--skyra-text-muted)">
            {activeIndex !== null ? `${String(activeIndex + 1)}/${String(transients.length)}` : `All`}
          </span>
          <button
            type="button"
            aria-label="Next unmatched source"
            onClick={() => {
              stepBy(1);
            }}
            className="rounded p-1 text-(--skyra-text-muted) transition-colors hover:bg-(--skyra-surface-hover)/50 hover:text-(--skyra-text-primary)"
          >
            <ChevronRight size={12} strokeWidth={1.6} aria-hidden="true" />
          </button>
        </div>
      </div>

      <p className="mt-0.5 text-[10.5px] text-(--skyra-text-muted)">
        Tap a row to isolate &amp; highlight on the photo; use the compass to jump in 3D.
      </p>

      <div className="mt-1.5 flex max-h-36 flex-col gap-1 overflow-y-auto pr-0.5">
        {transients.slice(0, 12).map((item, idx) => {
          const active = idx === activeIndex;
          return (
            <div
              key={`tr-${String(idx)}-${item.raHours.toFixed(4)}`}
              className={`flex items-center gap-1 rounded-lg px-1.5 py-1 text-[10.5px] tabular-nums transition-colors ${
                active
                  ? "bg-purple-500/22 text-purple-100 ring-1 ring-purple-400/40"
                  : "bg-(--skyra-bg-canvas)/40 text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/50"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  onSelectIndex(active ? null : idx);
                }}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 px-1 text-left"
              >
                <span className="truncate font-medium">
                  #{String(idx + 1)}{" "}
                  <span className="font-normal text-(--skyra-text-muted)">
                    {formatRaHms(item.raHours)} · {formatDecDms(item.decDeg)}
                  </span>
                </span>
                <span className="shrink-0 text-(--skyra-text-muted)">
                  {typeof item.estimatedMag === "number"
                    ? `~V${item.estimatedMag.toFixed(1)}`
                    : `SNR ${item.snr.toFixed(0)}`}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Jump to transient #${String(idx + 1)} in 3D sky`}
                data-tip="Jump to coordinates in 3D sky"
                onClick={() => {
                  jumpToTransient(item, idx);
                }}
                className="shrink-0 rounded p-1 text-(--skyra-text-muted) hover:bg-(--skyra-accent)/20 hover:text-(--skyra-accent)"
              >
                <Compass size={11} strokeWidth={1.6} aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
