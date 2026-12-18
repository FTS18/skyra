import type { NightDarknessSummary } from "@skyra/astro-core";
import { HudButton } from "@skyra/ui";
import { Cloud, Moon, RotateCcw, Sparkles, SunMoon } from "lucide-react";
import type { SeeingHour } from "../../hooks/useAstroWeather.ts";
import type { SpaceWeatherData } from "../../hooks/useSpaceWeather.ts";

export interface SeeingConditionsSectionProps {
  readonly weatherLoading: boolean;
  readonly weatherHours: readonly SeeingHour[];
  readonly weatherUnavailable: boolean;
  readonly weatherStale?: boolean;
  readonly weatherUpdatedAtMs: number | null;
  readonly onRetryWeather: () => void;
  readonly moonPhaseFraction: number | null;
  readonly moonAltitudeDeg: number | null;
  readonly panchangSummary?: string | null;
  readonly darknessSummary?: NightDarknessSummary | null;
  readonly spaceWeather?: SpaceWeatherData;
  readonly observerLatitudeDeg?: number;
}

function selectUpcomingHours(hours: readonly SeeingHour[]): readonly SeeingHour[] {
  const nowMs = Date.now() - 3_600_000;
  const upcoming = hours.filter((h) => Date.parse(h.timeIso) >= nowMs);
  return (upcoming.length > 0 ? upcoming : hours).slice(0, 6);
}

function formatHourShort(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit" });
}

function formatTimeHm(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function formatDurationHm(totalMinutes: number): string {
  const hrs = Math.floor(totalMinutes / 60);
  const mins = Math.round(totalMinutes % 60);
  if (hrs <= 0) return `${String(mins)}m`;
  return `${String(hrs)}h ${String(mins).padStart(2, "0")}m`;
}

function getSkyRating(hour: SeeingHour): string {
  if (hour.cloudCoverPct < 20 && hour.windKmH < 18) return "Clear";
  if (hour.cloudCoverPct < 55) return "Fair";
  return "Cloudy";
}

export function SeeingConditionsSection({
  weatherLoading,
  weatherHours,
  weatherUnavailable,
  weatherStale = false,
  weatherUpdatedAtMs,
  onRetryWeather,
  moonPhaseFraction,
  moonAltitudeDeg,
  panchangSummary,
  darknessSummary = null,
  spaceWeather,
  observerLatitudeDeg = 0
}: SeeingConditionsSectionProps) {
  const visibleHours = selectUpcomingHours(weatherHours);
  const currentWeather = visibleHours[0];
  const nightSpanMs = darknessSummary
    ? Math.max(1, darknessSummary.windowEndMs - darknessSummary.windowStartMs)
    : 1;
  const toPct = (ms: number | null): number =>
    darknessSummary && ms !== null
      ? Math.max(0, Math.min(100, ((ms - darknessSummary.windowStartMs) / nightSpanMs) * 100))
      : 0;
  const kpValue = spaceWeather?.kpIndex ?? null;
  const highLatAurora =
    kpValue !== null &&
    ((kpValue >= 5 && Math.abs(observerLatitudeDeg) >= 45) || kpValue >= 7);

  return (
    <section aria-label="Observing conditions" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          <Cloud size={12} strokeWidth={1.5} aria-hidden="true" />
          <span>Conditions</span>
        </span>
        {currentWeather ? (
          <span className="tabular-nums text-(--skyra-text-secondary)">
            {getSkyRating(currentWeather)} · {currentWeather.cloudCoverPct.toFixed(0)}% clouds · {currentWeather.windKmH} km/h
          </span>
        ) : (
          weatherUpdatedAtMs !== null && (
            <span className="text-[10px] tabular-nums text-(--skyra-text-muted)">
              Updated {formatTimeHm(weatherUpdatedAtMs)}
            </span>
          )
        )}
      </div>

      <div className="space-y-2.5 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/30 p-2.5">
        {weatherLoading ? (
          <div
            role="status"
            aria-live="polite"
            className="flex h-10 items-center justify-between px-1 text-[11px] text-(--skyra-text-muted)"
          >
            <span className="animate-pulse">Fetching local cloud &amp; wind forecast...</span>
            <span className="h-2 w-12 animate-pulse rounded bg-(--skyra-border-strong)" aria-hidden="true" />
          </div>
        ) : visibleHours.length > 0 ? (
          <div>
            <div className="grid grid-flow-col auto-cols-fr gap-1">
              {visibleHours.map((slot) => {
                const clear = slot.cloudCoverPct < 25;
                const partial = slot.cloudCoverPct < 60;
                return (
                  <div
                    key={slot.timeIso}
                    data-tip={`${formatHourShort(slot.timeIso)}: ${String(Math.round(slot.cloudCoverPct))}% clouds · ${String(slot.windKmH)} km/h wind · ${String(slot.visibilityKm)} km visibility`}
                    className="flex flex-col items-center rounded py-1 tabular-nums"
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
                            : "text-(--skyra-text-secondary)"
                      }`}
                    >
                      {Math.round(slot.cloudCoverPct)}%
                    </span>
                  </div>
                );
              })}
            </div>
            {weatherUpdatedAtMs !== null && (
              <p
                className={`mt-1 text-right text-[10px] tabular-nums ${
                  weatherStale ? "text-amber-300" : "text-(--skyra-text-muted)"
                }`}
              >
                {weatherStale ? "Cached forecast" : "Live weather"} · Updated {formatTimeHm(weatherUpdatedAtMs)}
              </p>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 px-0.5 py-1 text-[11px] text-(--skyra-text-muted)">
            <span>
              {weatherUnavailable ? "Weather forecast unavailable offline." : "No hourly forecast returned."}
            </span>
            <HudButton
              variant="dock"
              onClick={onRetryWeather}
              data-tip="Retry fetching live cloud & wind forecast"
              className="min-h-6 shrink-0 gap-1 px-2 py-0.5 text-[10px]"
            >
              <RotateCcw size={10} strokeWidth={1.5} aria-hidden="true" />
              <span>Retry</span>
            </HudButton>
          </div>
        )}

        {moonPhaseFraction !== null && moonAltitudeDeg !== null && (
          <div className="space-y-1 border-t border-(--skyra-border) pt-2 text-[11px] text-(--skyra-text-secondary)">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-(--skyra-text-muted)">
                <Moon size={12} strokeWidth={1.5} aria-hidden="true" />
                <span>Moon</span>
              </span>
              <span className="tabular-nums font-medium">
                {(moonPhaseFraction * 100).toFixed(0)}% lit ·{" "}
                {moonAltitudeDeg >= 0 ? `Alt ${moonAltitudeDeg.toFixed(0)}°` : "Below horizon"}
              </span>
            </div>
            {panchangSummary && (
              <p className="text-[10px] text-amber-200/90">
                {panchangSummary}
              </p>
            )}
          </div>
        )}

        {darknessSummary && (
          <div className="space-y-1.5 border-t border-(--skyra-border) pt-2 text-[10px]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-(--skyra-text-muted)">
                <SunMoon size={11} strokeWidth={1.5} aria-hidden="true" />
                <span>Darkness Window</span>
              </span>
              <span className="tabular-nums font-medium text-(--skyra-text-primary)">
                {darknessSummary.isPolarDay
                  ? "Polar twilight (no Astro Dark)"
                  : darknessSummary.isPolarNight
                    ? "Polar night · 24h dark"
                    : darknessSummary.moonlessDarkMinutes > 0
                      ? `Moonless ${formatDurationHm(darknessSummary.moonlessDarkMinutes)}`
                      : darknessSummary.astroDarkMinutes > 0
                        ? `Astro Dark ${formatDurationHm(darknessSummary.astroDarkMinutes)} (Moonlit)`
                        : "Short summer twilight"}
              </span>
            </div>

            {!darknessSummary.isPolarDay && !darknessSummary.isPolarNight && (
              <>
                <div
                  role="img"
                  aria-label="Evening twilight, astronomical darkness, moonless window, and dawn timeline"
                  data-tip={`Sunset ${darknessSummary.sunsetMs !== null ? formatTimeHm(darknessSummary.sunsetMs) : "—"} · Astro Dark ${darknessSummary.astroDarkStartMs !== null ? formatTimeHm(darknessSummary.astroDarkStartMs) : "—"}–${darknessSummary.astroDarkEndMs !== null ? formatTimeHm(darknessSummary.astroDarkEndMs) : "—"} · Sunrise ${darknessSummary.sunriseMs !== null ? formatTimeHm(darknessSummary.sunriseMs) : "—"}`}
                  className="relative h-2 w-full overflow-hidden rounded-full bg-indigo-950/90"
                >
                  {darknessSummary.civilDuskMs !== null && darknessSummary.civilDawnMs !== null && (
                    <div
                      className="absolute inset-y-0 bg-amber-400/25"
                      style={{
                        left: `${toPct(darknessSummary.sunsetMs).toFixed(1)}%`,
                        width: `${Math.max(2, toPct(darknessSummary.civilDuskMs) - toPct(darknessSummary.sunsetMs)).toFixed(1)}%`
                      }}
                    />
                  )}
                  {darknessSummary.astroDarkStartMs !== null && darknessSummary.astroDarkEndMs !== null && (
                    <div
                      className="absolute inset-y-0 bg-sky-500/45"
                      style={{
                        left: `${toPct(darknessSummary.astroDarkStartMs).toFixed(1)}%`,
                        width: `${Math.max(2, toPct(darknessSummary.astroDarkEndMs) - toPct(darknessSummary.astroDarkStartMs)).toFixed(1)}%`
                      }}
                    />
                  )}
                  {darknessSummary.moonlessWindows.map((win) => (
                    <div
                      key={win.startMs}
                      className="absolute inset-y-0 bg-emerald-400/80"
                      style={{
                        left: `${toPct(win.startMs).toFixed(1)}%`,
                        width: `${Math.max(1.5, toPct(win.endMs) - toPct(win.startMs)).toFixed(1)}%`
                      }}
                    />
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2 text-[9.5px] tabular-nums text-(--skyra-text-muted)">
                  <span>
                    Set {darknessSummary.sunsetMs !== null ? formatTimeHm(darknessSummary.sunsetMs) : "—"}
                  </span>
                  <span>
                    Dark{" "}
                    {darknessSummary.astroDarkStartMs !== null && darknessSummary.astroDarkEndMs !== null
                      ? `${formatTimeHm(darknessSummary.astroDarkStartMs)}–${formatTimeHm(darknessSummary.astroDarkEndMs)}`
                      : "—"}
                  </span>
                  <span>
                    Rise {darknessSummary.sunriseMs !== null ? formatTimeHm(darknessSummary.sunriseMs) : "—"}
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {spaceWeather && !spaceWeather.loading && (!spaceWeather.unavailable || kpValue !== null) && (
          <div className="flex items-center justify-between gap-2 border-t border-(--skyra-border) pt-2 text-[10px]">
            <span className="flex items-center gap-1 text-(--skyra-text-muted)">
              <Sparkles size={11} strokeWidth={1.5} aria-hidden="true" />
              <span>Space Weather</span>
            </span>
            <span
              data-tip="Live NOAA SWPC Planetary Kp geomagnetic activity & GOES solar X-ray flare flux"
              className={`tabular-nums font-medium ${
                highLatAurora
                  ? "text-emerald-300"
                  : kpValue !== null && kpValue >= 4
                    ? "text-amber-300"
                    : "text-(--skyra-text-secondary)"
              }`}
            >
              {kpValue !== null ? `Kp ${kpValue.toFixed(1)} · ${spaceWeather.geomagneticScale}` : spaceWeather.geomagneticScale}
              {spaceWeather.xrayFlareClass ? ` · ${spaceWeather.xrayFlareClass}` : ""}
              {highLatAurora ? " · Aurora" : ""}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
