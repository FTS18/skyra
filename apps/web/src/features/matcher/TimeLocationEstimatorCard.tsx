import {
  estimateDateFromMoonPixel,
  estimateObservingWindow,
  solveMeridianTransitTime,
  solveNightTimeForLocation,
  solveSiteFromHorizonAndTime,
  type ExifPhotoMetadata,
  type HorizonLineSpec,
  type ObserverLocation,
  type PlateSolveSolution
} from "@skyra/astro-core";
import { HudButton } from "@skyra/ui";
import { Clock, Compass, MapPin, Moon } from "lucide-react";
import { useMemo } from "react";

export interface TimeLocationEstimatorCardProps {
  readonly solution: PlateSolveSolution;
  readonly exif: ExifPhotoMetadata | null;
  readonly currentObserver: ObserverLocation;
  readonly currentSimTimeMs: number;
  readonly horizonToolActive: boolean;
  readonly horizonLine: HorizonLineSpec;
  readonly moonPinMode: boolean;
  readonly moonPinPixel: { readonly x: number; readonly y: number } | null;
  readonly onToggleHorizonTool: () => void;
  readonly onChangeHorizonLine: (next: HorizonLineSpec) => void;
  readonly onToggleMoonPinMode: () => void;
  readonly onClearMoonPin: () => void;
  readonly onApplyTime: (utcTimeMs: number, label: string) => void;
  readonly onApplySite: (loc: ObserverLocation, label: string) => void;
  readonly onApplyTimeAndSite: (utcTimeMs: number, loc: ObserverLocation, label: string) => void;
}

function formatLocalTimestamp(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatLatLon(latDeg: number, lonDeg: number): string {
  const ns = latDeg >= 0 ? "N" : "S";
  const ew = lonDeg >= 0 ? "E" : "W";
  return `${Math.abs(latDeg).toFixed(2)}°${ns}, ${Math.abs(lonDeg).toFixed(2)}°${ew}`;
}

export function TimeLocationEstimatorCard({
  solution,
  exif,
  currentObserver,
  currentSimTimeMs,
  horizonToolActive,
  horizonLine,
  moonPinMode,
  moonPinPixel,
  onToggleHorizonTool,
  onChangeHorizonLine,
  onToggleMoonPinMode,
  onClearMoonPin,
  onApplyTime,
  onApplySite,
  onApplyTimeAndSite
}: TimeLocationEstimatorCardProps) {
  const exifTimeMs = exif?.dateTimeMs ?? null;
  const exifLat = exif?.latitudeDeg ?? null;
  const exifLon = exif?.longitudeDeg ?? null;
  const hasExifTime = exifTimeMs !== null;
  const hasExifGps = exifLat !== null && exifLon !== null;

  const siteFromHorizon = useMemo(() => {
    if (!horizonToolActive || !exif?.dateTimeMs) return null;
    return solveSiteFromHorizonAndTime(solution.projection, horizonLine, exif.dateTimeMs);
  }, [exif?.dateTimeMs, horizonLine, horizonToolActive, solution.projection]);

  const timeForCity = useMemo(() => {
    if (!horizonToolActive) return null;
    return solveNightTimeForLocation(
      solution.projection,
      horizonLine,
      currentObserver,
      currentSimTimeMs
    );
  }, [currentObserver, currentSimTimeMs, horizonLine, horizonToolActive, solution.projection]);

  const transitInfo = useMemo(() => {
    if (horizonToolActive) return null;
    return solveMeridianTransitTime(solution.projection, currentObserver, currentSimTimeMs);
  }, [currentObserver, currentSimTimeMs, horizonToolActive, solution.projection]);

  const darkWindow = useMemo(
    () => estimateObservingWindow(solution.projection, currentObserver, exif?.dateTimeMs ?? currentSimTimeMs, 20),
    [currentObserver, currentSimTimeMs, exif?.dateTimeMs, solution.projection]
  );

  const moonEstimate = useMemo(() => {
    if (!moonPinPixel) return null;
    return estimateDateFromMoonPixel(
      solution.projection,
      moonPinPixel,
      exif?.dateTimeMs ?? currentSimTimeMs,
      16
    );
  }, [currentSimTimeMs, exif?.dateTimeMs, moonPinPixel, solution.projection]);

  return (
    <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
          <Clock size={13} strokeWidth={1.5} aria-hidden="true" />
          Time & Site Recovery
        </span>
      </div>

      {(hasExifTime || hasExifGps) && (
        <div className="mb-2 rounded-lg bg-(--skyra-bg-canvas)/45 p-2 text-[11px]">
          {exifTimeMs !== null && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-(--skyra-text-muted)">EXIF Time</span>
              <span className="tabular-nums text-(--skyra-text-primary)">
                {formatLocalTimestamp(exifTimeMs)}
                {exif?.dateTimeOffsetLabel ? ` (${exif.dateTimeOffsetLabel})` : ""}
              </span>
            </div>
          )}
          {exifLat !== null && exifLon !== null && (
            <div className="mt-0.5 flex items-center justify-between gap-2">
              <span className="text-(--skyra-text-muted)">EXIF GPS</span>
              <span className="tabular-nums text-(--skyra-text-primary)">
                {formatLatLon(exifLat, exifLon)}
              </span>
            </div>
          )}
          <div className="mt-1.5 flex gap-1.5">
            {exifTimeMs !== null && exifLat !== null && exifLon !== null ? (
              <HudButton
                variant="dock"
                active
                onClick={() => {
                  onApplyTimeAndSite(
                    exifTimeMs,
                    { latitudeDeg: exifLat, longitudeDeg: exifLon },
                    "EXIF site"
                  );
                }}
                className="flex-1 justify-center gap-1 rounded-md py-1 text-[10.5px]"
              >
                <MapPin size={11} strokeWidth={1.5} aria-hidden="true" />
                Sync Exact Time & GPS
              </HudButton>
            ) : exifTimeMs !== null ? (
              <HudButton
                variant="dock"
                onClick={() => {
                  onApplyTime(exifTimeMs, "EXIF photo time");
                }}
                className="flex-1 justify-center gap-1 rounded-md py-1 text-[10.5px]"
              >
                <Clock size={11} strokeWidth={1.5} aria-hidden="true" />
                Jump to EXIF Time
              </HudButton>
            ) : null}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-1.5">
        <HudButton
          variant="surface"
          active={horizonToolActive}
          aria-pressed={horizonToolActive}
          onClick={onToggleHorizonTool}
          data-tip="Place a horizon line on the photo to compute observer Lat/Lon (with EXIF time) or clock time (at current city)"
          className={`justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium ${
            horizonToolActive
              ? "border-(--skyra-accent)/45 bg-(--skyra-accent)/20 text-(--skyra-accent)"
              : "border-(--skyra-border) bg-(--skyra-bg-canvas)/45 text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/50 hover:text-(--skyra-text-primary)"
          }`}
        >
          <Compass size={12} strokeWidth={1.5} aria-hidden="true" />
          <span className="whitespace-nowrap">{horizonToolActive ? "Horizon On" : "Mark Horizon"}</span>
        </HudButton>
        <HudButton
          variant="surface"
          active={moonPinMode}
          aria-pressed={moonPinMode}
          onClick={onToggleMoonPinMode}
          data-tip="Click the Moon disc on the solved photo to estimate exact capture date from lunar motion"
          className={`justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11px] font-medium ${
            moonPinMode
              ? "border-(--skyra-accent)/45 bg-(--skyra-accent)/20 text-(--skyra-accent)"
              : "border-(--skyra-border) bg-(--skyra-bg-canvas)/45 text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/50 hover:text-(--skyra-text-primary)"
          }`}
        >
          <Moon size={12} strokeWidth={1.5} aria-hidden="true" />
          <span className="whitespace-nowrap">{moonPinMode ? "Click Moon…" : "Pin Moon Date"}</span>
        </HudButton>
      </div>

      {horizonToolActive && (
        <div className="mt-2 flex flex-col gap-1.5 rounded-lg bg-(--skyra-bg-canvas)/45 p-2 text-[11px]">
          <div className="flex items-center justify-between text-[10px] text-(--skyra-text-muted)">
            <span>Drag the amber horizon line on the photo</span>
            <span className="tabular-nums">Y {Math.round(horizonLine.yCenterNorm * 100)}%</span>
          </div>
          <label className="flex items-center gap-2">
            <span className="w-10 text-[10px] text-(--skyra-text-muted)">Tilt</span>
            <input
              type="range"
              min={-25}
              max={25}
              step={0.5}
              value={horizonLine.tiltDeg}
              onChange={(e) => {
                onChangeHorizonLine({ ...horizonLine, tiltDeg: Number(e.target.value) });
              }}
              aria-label="Horizon line tilt degrees"
              className="h-1.5 flex-1 accent-amber-400"
            />
            <span className="w-10 text-right text-[10px] tabular-nums text-(--skyra-text-secondary)">
              {horizonLine.tiltDeg.toFixed(1)}°
            </span>
          </label>

          {siteFromHorizon && (
            <div className="rounded bg-(--skyra-surface-hover)/25 p-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-(--skyra-text-muted)">Est. Site (from EXIF UTC)</span>
                <span className="tabular-nums font-medium text-(--skyra-accent)">
                  {formatLatLon(siteFromHorizon.latitudeDeg, siteFromHorizon.longitudeDeg)}
                </span>
              </div>
              <p className="mt-0.5 text-[9.5px] text-(--skyra-text-muted)">
                {siteFromHorizon.uncertaintyNote}
              </p>
              <HudButton
                variant="dock"
                onClick={() => {
                  onApplySite(
                    {
                      latitudeDeg: siteFromHorizon.latitudeDeg,
                      longitudeDeg: siteFromHorizon.longitudeDeg
                    },
                    "Horizon estimate"
                  );
                }}
                className="mt-1 w-full justify-center rounded-md py-1 text-[10px]"
              >
                Apply Estimated Site
              </HudButton>
            </div>
          )}

          {timeForCity && (
            <div className="rounded bg-(--skyra-surface-hover)/25 p-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-(--skyra-text-muted)">Matching Time (Current City)</span>
                <span className="tabular-nums font-medium text-(--skyra-text-primary)">
                  {formatLocalTimestamp(timeForCity.matchedTimeMs)}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-2 text-[9.5px] tabular-nums text-(--skyra-text-muted)">
                <span>Cam Alt {timeForCity.cameraAltDeg.toFixed(0)}° / Az {timeForCity.cameraAzDeg.toFixed(0)}°</span>
                <span>{timeForCity.isDarkNight ? "Night sky" : `Sun ${timeForCity.sunAltDeg.toFixed(0)}°`}</span>
                {timeForCity.latMismatchDeg > 6 && (
                  <span className="text-amber-300">Horizon tilt Δ{timeForCity.latMismatchDeg.toFixed(0)}°</span>
                )}
              </div>
              <HudButton
                variant="dock"
                onClick={() => {
                  onApplyTime(timeForCity.matchedTimeMs, "Horizon-matched time");
                }}
                className="mt-1 w-full justify-center rounded-md py-1 text-[10px]"
              >
                Jump to Matching Time
              </HudButton>
            </div>
          )}
        </div>
      )}

      {!horizonToolActive && transitInfo && (
        <div className="mt-2 rounded-lg bg-(--skyra-bg-canvas)/40 px-2 py-1.5 text-[10.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-(--skyra-text-muted)">Highest Tonight (Transit)</span>
            <button
              type="button"
              onClick={() => {
                onApplyTime(transitInfo.matchedTimeMs, "Meridian transit");
              }}
              className="tabular-nums font-medium text-(--skyra-accent) hover:underline"
            >
              {formatLocalTimestamp(transitInfo.matchedTimeMs)}
            </button>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2 text-[10px] tabular-nums">
            <span className="text-(--skyra-text-muted)">
              {darkWindow.status === "window" && darkWindow.startMs !== null && darkWindow.endMs !== null
                ? `Dark ≥20°: ${new Date(darkWindow.startMs).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}–${new Date(darkWindow.endMs).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`
                : darkWindow.status === "below_threshold"
                  ? `Dark max alt ${darkWindow.maxAltDeg.toFixed(0)}°`
                  : "No dark window"}
            </span>
            <span className="text-(--skyra-text-secondary)">Peak {darkWindow.bestMonthLabel}</span>
          </div>
          <div className="mt-0.5 text-[9.5px] text-(--skyra-text-muted)">
            Pure stars only fix RA/Dec; add a horizon line or EXIF time to recover observer clock time or lat/lon.
          </div>
        </div>
      )}

      {moonEstimate && (
        <div className="mt-2 rounded-lg bg-(--skyra-bg-canvas)/45 p-2 text-[10.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-(--skyra-text-muted)">Lunar Cycle Date</span>
            <button
              type="button"
              onClick={onClearMoonPin}
              className="text-[10px] text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
            >
              Clear pin
            </button>
          </div>
          <div className="mt-0.5 font-medium tabular-nums text-(--skyra-text-primary)">
            {formatLocalTimestamp(moonEstimate.estimatedTimeMs)}
          </div>
          <p className={`mt-0.5 text-[9.5px] ${moonEstimate.matchesWithinWindow ? "text-emerald-300" : "text-amber-300"}`}>
            {moonEstimate.note}
          </p>
          {moonEstimate.matchesWithinWindow && (
            <HudButton
              variant="dock"
              onClick={() => {
                onApplyTime(moonEstimate.estimatedTimeMs, "Moon position estimate");
              }}
              className="mt-1 w-full justify-center rounded-md py-1 text-[10px]"
            >
              Jump to Lunar Date
            </HudButton>
          )}
        </div>
      )}
    </div>
  );
}
