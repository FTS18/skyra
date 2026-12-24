import { Zap } from "lucide-react";
import type { SpaceWeatherData } from "../../hooks/useSpaceWeather.ts";
import { LiveEarthCard } from "./LiveEarthCard.tsx";
import { LiveSunCard } from "./LiveSunCard.tsx";

export interface LiveSpaceTabProps {
  readonly spaceWeather?: SpaceWeatherData;
}

export function LiveSpaceTab({ spaceWeather }: LiveSpaceTabProps) {
  const kpValue = spaceWeather?.kpIndex ?? null;
  const auroraActive = Boolean(spaceWeather?.auroraLikely);

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label="Live space weather telemetry"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-(--skyra-border) bg-(--skyra-surface-hover)/22 px-3 py-2.5 text-xs"
      >
        <div className="flex items-center gap-2">
          <Zap
            size={14}
            strokeWidth={1.6}
            className={auroraActive ? "text-(--skyra-warning-text)" : "text-(--skyra-accent)"}
            aria-hidden="true"
          />
          <span className="font-medium text-(--skyra-text-primary)">NOAA Space Weather</span>
          {spaceWeather?.loading ? (
            <span className="text-[11px] text-(--skyra-text-muted)">Updating…</span>
          ) : spaceWeather?.unavailable ? (
            <span className="text-[11px] text-(--skyra-text-muted)">Offline</span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums">
          <span className="rounded-md bg-(--skyra-bg-canvas)/60 px-2 py-0.5 text-(--skyra-text-secondary)">
            Kp <strong className="text-(--skyra-text-primary)">{kpValue !== null ? kpValue.toFixed(1) : "—"}</strong>
          </span>
          <span
            className={`rounded-md px-2 py-0.5 font-medium ${
              auroraActive
                ? "bg-(--skyra-warning-bg) text-(--skyra-warning-text)"
                : "bg-(--skyra-success-bg) text-(--skyra-success-text)"
            }`}
          >
            {spaceWeather?.geomagneticScale ?? "Quiet"}
            {auroraActive ? " · Aurora Watch" : ""}
          </span>
          {spaceWeather?.xrayFlareClass && (
            <span className="rounded-md bg-(--skyra-bg-canvas)/60 px-2 py-0.5 text-(--skyra-text-secondary)">
              X-Ray <strong className="text-(--skyra-text-primary)">{spaceWeather.xrayFlareClass}</strong>
            </span>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <LiveSunCard />
        <LiveEarthCard />
      </div>
    </div>
  );
}
