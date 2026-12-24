import type { AllSkyCoverageStats, AllSkyOverlapHotspot, SkyLandmark } from "@skyra/astro-core";
import { Compass, Layers } from "lucide-react";

export interface AllSkyStatsBarProps {
  readonly stats: AllSkyCoverageStats;
  readonly truncated: boolean;
  readonly onSelectHotspot: (spot: AllSkyOverlapHotspot) => void;
  readonly onJumpLandmark: (lm: SkyLandmark) => void;
}

function formatPct(pct: number): string {
  if (pct <= 0) return "0%";
  if (pct < 0.01) return "<0.01%";
  return pct < 1 ? `${pct.toFixed(2)}%` : `${pct.toFixed(1)}%`;
}

export function AllSkyStatsBar({ stats, truncated, onSelectHotspot, onJumpLandmark }: AllSkyStatsBarProps) {
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        <div className="rounded-xl bg-(--skyra-surface-hover)/25 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
            Sky Covered
          </div>
          <div className="mt-0.5 text-sm font-semibold tabular-nums text-(--skyra-accent)">
            {formatPct(stats.coveredPct)}
          </div>
          <div className="text-[10.5px] tabular-nums text-(--skyra-text-muted)">
            ~{stats.coveredAreaDeg2 < 10 ? stats.coveredAreaDeg2.toFixed(1) : Math.round(stats.coveredAreaDeg2).toLocaleString()} deg²
          </div>
        </div>
        <div className="rounded-xl bg-(--skyra-surface-hover)/25 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
            Unclaimed Sky
          </div>
          <div className="mt-0.5 text-sm font-semibold tabular-nums text-(--skyra-text-primary)">
            {formatPct(stats.unclaimedPct)}
          </div>
          <div className="text-[10.5px] tabular-nums text-(--skyra-text-muted)">
            {String(stats.unclaimedLandmarks.length)} iconic targets open
          </div>
        </div>
        <div className="rounded-xl bg-(--skyra-surface-hover)/25 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
            Plates Mapped
          </div>
          <div className="mt-0.5 text-sm font-semibold tabular-nums text-(--skyra-text-primary)">
            {String(stats.plateCount)}
            {truncated ? "+" : ""}
          </div>
          <div className="text-[10.5px] tabular-nums text-(--skyra-text-muted)">
            {String(stats.contributorCount)} contributor{stats.contributorCount === 1 ? "" : "s"}
          </div>
        </div>
        <div className="rounded-xl bg-(--skyra-surface-hover)/25 px-2.5 py-2">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
            HEALPix Zones
          </div>
          <div className="mt-0.5 text-sm font-semibold tabular-nums text-(--skyra-success-text)">
            {String(stats.coveredZones)}
          </div>
          <div className="text-[10.5px] tabular-nums text-(--skyra-text-muted)">
            of {stats.totalZones.toLocaleString()} sky cells
          </div>
        </div>
      </div>

      {(stats.hotspots.length > 0 || stats.unclaimedLandmarks.length > 0) && (
        <div className="skyra-scroll-x flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {stats.hotspots.map((spot) => (
            <button
              key={spot.key}
              type="button"
              onClick={() => {
                onSelectHotspot(spot);
              }}
              className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 rounded-full border border-(--skyra-warning-text)/35 bg-(--skyra-warning-bg) px-2.5 py-1 text-[10.5px] font-medium whitespace-nowrap text-(--skyra-warning-text) hover:bg-(--skyra-warning-text)/20"
            >
              <Layers size={11} strokeWidth={1.6} aria-hidden="true" />
              {String(spot.plateIds.length)} plates overlap
            </button>
          ))}
          {stats.unclaimedLandmarks.slice(0, 5).map((lm) => (
            <button
              key={lm.id}
              type="button"
              onClick={() => {
                onJumpLandmark(lm);
              }}
              data-tip={`Unclaimed region near ${lm.label} — click to jump in 3D`}
              className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 rounded-full border border-dashed border-(--skyra-border-strong) bg-(--skyra-bg-canvas)/50 px-2.5 py-1 text-[10.5px] whitespace-nowrap text-(--skyra-text-secondary) hover:border-(--skyra-accent) hover:text-(--skyra-accent)"
            >
              <Compass size={11} strokeWidth={1.6} aria-hidden="true" />
              Unclaimed: {lm.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
