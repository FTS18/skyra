import { Cloud, Moon } from "lucide-react";
import type { SeeingHour } from "../../hooks/useAstroWeather.ts";

export interface SeeingConditionsSectionProps {
  readonly weatherLoading: boolean;
  readonly weatherHours: readonly SeeingHour[];
  readonly weatherUnavailable: boolean;
  readonly moonPhaseFraction: number | null;
  readonly moonAltitudeDeg: number | null;
}

function selectUpcomingHours(hours: readonly SeeingHour[]): readonly SeeingHour[] {
  const nowMs = Date.now() - 3_600_000;
  const upcoming = hours.filter((h) => Date.parse(h.timeIso) >= nowMs);
  return (upcoming.length > 0 ? upcoming : hours).slice(0, 6);
}

function formatHourShort(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit" });
}

export function SeeingConditionsSection({
  weatherLoading,
  weatherHours,
  weatherUnavailable,
  moonPhaseFraction,
  moonAltitudeDeg
}: SeeingConditionsSectionProps) {
  const visibleHours = selectUpcomingHours(weatherHours);
  const currentWeather = visibleHours[0];

  return (
    <section aria-label="Observing conditions">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Cloud size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>Seeing & Cloud Cover</span>
        </span>
        {currentWeather && (
          <span className="tabular-nums text-(--skyra-text-secondary)">
            {currentWeather.cloudCoverPct.toFixed(0)}% clouds · {currentWeather.windKmH} km/h
          </span>
        )}
      </div>

      {weatherLoading ? (
        <div className="mt-2 h-11 animate-pulse rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)" />
      ) : visibleHours.length > 0 ? (
        <div className="mt-2 grid grid-cols-6 gap-1.5">
          {visibleHours.map((slot) => {
            const clear = slot.cloudCoverPct < 25;
            const partial = slot.cloudCoverPct < 60;
            return (
              <div
                key={slot.timeIso}
                className="flex flex-col items-center rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-hover) px-1 py-1.5 tabular-nums"
              >
                <span className="text-[10px] text-(--skyra-text-muted)">
                  {formatHourShort(slot.timeIso)}
                </span>
                <span
                  className={`mt-0.5 text-[11px] font-medium ${
                    clear
                      ? "text-emerald-400"
                      : partial
                        ? "text-amber-300"
                        : "text-(--skyra-text-muted)"
                  }`}
                >
                  {Math.round(slot.cloudCoverPct)}%
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-1.5 text-(--skyra-text-muted)">
          {weatherUnavailable ? "Weather forecast unavailable offline." : "Loading conditions..."}
        </p>
      )}

      {moonPhaseFraction !== null && moonAltitudeDeg !== null && (
        <div className="mt-2 flex items-center justify-between rounded-(--skyra-radius-item) border border-(--skyra-border) px-2.5 py-1.5 text-[11px] text-(--skyra-text-secondary)">
          <span className="flex items-center gap-1.5">
            <Moon size={12} strokeWidth={1.5} aria-hidden="true" />
            <span>Lunar Interference</span>
          </span>
          <span className="tabular-nums">
            {(moonPhaseFraction * 100).toFixed(0)}% lit ·{" "}
            {moonAltitudeDeg >= 0 ? `Alt ${moonAltitudeDeg.toFixed(0)}°` : "Below horizon"}
          </span>
        </div>
      )}
    </section>
  );
}
