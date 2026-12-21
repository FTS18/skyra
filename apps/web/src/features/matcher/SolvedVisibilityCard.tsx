import {
  buildReferenceBodiesForTimestamp,
  computeMoonSeparationDeg,
  equatorialToHorizontal,
  solveMeridianTransitTime,
  type ObserverLocation,
  type PlateSolveSolution
} from "@skyra/astro-core";
import { Compass, Moon } from "lucide-react";
import { useMemo } from "react";

export interface SolvedVisibilityCardProps {
  readonly solution: PlateSolveSolution;
  readonly observer: ObserverLocation;
  readonly simTimeMs: number;
}

function formatLocalClock(utcMs: number): string {
  return new Date(utcMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function compassDirection(azDeg: number): string {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const idx = Math.round((((azDeg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx] ?? "N";
}

export function SolvedVisibilityCard({ solution, observer, simTimeMs }: SolvedVisibilityCardProps) {
  const metrics = useMemo(() => {
    const date = new Date(simTimeMs);
    const hor = equatorialToHorizontal(solution.centerRaHours, solution.centerDecDeg, observer, date, true);
    const transit = solveMeridianTransitTime(solution.projection, observer, simTimeMs);
    const moon = buildReferenceBodiesForTimestamp(simTimeMs, observer).find((b) => b.id === "moon");
    const moonSepDeg = moon
      ? computeMoonSeparationDeg(solution.projection.centerEq, moon.unitEq)
      : null;

    const status =
      hor.altitudeDeg >= 30
        ? { label: "Optimal", cls: "bg-(--skyra-success-bg) text-(--skyra-success-text)" }
        : hor.altitudeDeg > 0
          ? { label: "Low Sky", cls: "bg-(--skyra-warning-bg) text-(--skyra-warning-text)" }
          : { label: "Below Horizon", cls: "bg-(--skyra-surface-hover)/50 text-(--skyra-text-muted)" };

    return {
      altDeg: hor.altitudeDeg,
      azDeg: hor.azimuthDeg,
      dir: compassDirection(hor.azimuthDeg),
      transitTimeLabel: formatLocalClock(transit.matchedTimeMs),
      moonSepDeg,
      status
    };
  }, [observer, simTimeMs, solution]);

  return (
    <div className="rounded-xl border border-(--skyra-border-subtle) bg-(--skyra-bg-canvas)/60 p-3">
      <div className="flex items-center justify-between gap-2 pb-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.05em] text-(--skyra-text-secondary)">
          <Compass size={12} strokeWidth={1.6} aria-hidden="true" />
          Field Visibility
        </span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${metrics.status.cls}`}>
          {metrics.status.label}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px] tabular-nums">
        <div className="rounded-lg bg-(--skyra-surface-card)/40 px-2 py-1.5">
          <div className="text-[10px] text-(--skyra-text-muted)">Alt / Az</div>
          <div className="font-medium text-(--skyra-text-primary)">
            {metrics.altDeg >= 0 ? "+" : ""}
            {metrics.altDeg.toFixed(0)}° · {metrics.dir}
          </div>
        </div>
        <div className="rounded-lg bg-(--skyra-surface-card)/40 px-2 py-1.5">
          <div className="text-[10px] text-(--skyra-text-muted)">Transit</div>
          <div className="font-medium text-(--skyra-text-primary)">{metrics.transitTimeLabel}</div>
        </div>
        <div className="rounded-lg bg-(--skyra-surface-card)/40 px-2 py-1.5">
          <div className="flex items-center gap-1 text-[10px] text-(--skyra-text-muted)">
            <Moon size={10} aria-hidden="true" />
            Moon Sep
          </div>
          <div className="font-medium text-(--skyra-text-primary)">
            {metrics.moonSepDeg !== null ? `${metrics.moonSepDeg.toFixed(0)}°` : "—"}
          </div>
        </div>
      </div>
    </div>
  );
}
