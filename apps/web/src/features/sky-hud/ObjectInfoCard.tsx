import {
  ABHIJIT_NAKSHATRA,
  INDIAN_NAKSHATRAS,
  isIndianSpacecraft,
  type VedicPanchangSnapshot
} from "@skyra/astro-core";
import { HudButton, HudPanel } from "@skyra/ui";
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  ExternalLink,
  Lock,
  Route,
  Sparkles,
  Unlock,
  X
} from "lucide-react";
import { useState } from "react";
import { useIsMobile } from "../../hooks/useIsMobile.ts";
import type { EnrichedSelection } from "../../hooks/useSkyraEngine.ts";
import type { SpaceWeatherData } from "../../hooks/useSpaceWeather.ts";
import { useWikiSummary } from "../../hooks/useWikiSummary.ts";
import { TargetMediaStrip } from "./TargetMediaStrip.tsx";

export interface ObjectInfoCardProps {
  readonly selection: EnrichedSelection;
  readonly isTracking: boolean;
  readonly pathVisible?: boolean;
  readonly pathMode?: "24h" | "analemma" | null;
  readonly trackDisabledReason?: string;
  readonly isSavedInLog: boolean;
  readonly currentFovDeg: number;
  readonly embedded?: boolean;
  readonly panchang?: VedicPanchangSnapshot | null;
  readonly spaceWeather?: SpaceWeatherData;
  readonly onZoomIn: () => void;
  readonly onToggleTrack: () => void;
  readonly onTogglePath?: () => void;
  readonly onToggleAnalemma?: () => void;
  readonly onSaveToLog: () => void;
  readonly onJumpToNextPass?: (noradId: number) => void;
  readonly onCompareBands?: (raDeg: number, decDeg: number, fovDeg: number, name: string) => void;
  readonly onSelectFov: (fovDeg: number) => void;
  readonly onClose: () => void;
}

const FOV_PRESETS = [1, 10, 40, 70, 120] as const;

function formatRa(hours: number): string {
  const h = Math.floor(hours);
  const m = Math.floor((hours - h) * 60);
  return `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`;
}

function formatDec(deg: number): string {
  const sign = deg >= 0 ? "+" : "-";
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const m = Math.floor((abs - d) * 60);
  return `${sign}${String(d).padStart(2, "0")}° ${String(m).padStart(2, "0")}'`;
}

function formatTimeShort(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit"
  });
}

export function ObjectInfoCard({
  selection,
  isTracking,
  pathVisible = false,
  pathMode = null,
  trackDisabledReason,
  isSavedInLog,
  currentFovDeg,
  embedded = false,
  panchang = null,
  spaceWeather,
  onZoomIn,
  onToggleTrack,
  onTogglePath,
  onToggleAnalemma,
  onSaveToLog,
  onJumpToNextPass,
  onCompareBands,
  onSelectFov,
  onClose
}: ObjectInfoCardProps) {
  const { target, summary, colorHex, schedule } = selection;
  const wiki = useWikiSummary(selection);
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null);
  const [loadedThumbUrl, setLoadedThumbUrl] = useState<string | null>(null);
  const [expandedTargetId, setExpandedTargetId] = useState<string | null>(null);
  const [wikiExpandedId, setWikiExpandedId] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const showFullDetails = !isMobile || expandedTargetId === target.id;
  const showFullWiki = wikiExpandedId === target.id;

  const aboveHorizon = target.horizontal.altitudeDeg >= 0;
  const hasSatellitePassAction =
    target.kind === "satellite" && selection.noradId !== undefined && onJumpToNextPass !== undefined;

  const thumbnailUrl =
    wiki.summary?.thumbnailUrl && wiki.summary.thumbnailUrl !== failedThumbUrl
      ? wiki.summary.thumbnailUrl
      : undefined;
  const nakshatraMatch = target.id.startsWith("nak-")
    ? [ABHIJIT_NAKSHATRA, ...INDIAN_NAKSHATRAS].find((n) => `nak-${n.id}` === target.id)
    : undefined;
  const lunarNodeMatch =
    panchang && target.id === "node-rahu"
      ? panchang.rahu
      : panchang && target.id === "node-ketu"
        ? panchang.ketu
        : undefined;
  const isIsroSat = target.kind === "satellite" && isIndianSpacecraft(target.name);
  const narrativeText = nakshatraMatch
    ? `${nakshatraMatch.name} (${nakshatraMatch.sanskrit}) Nakshatra spans ${nakshatraMatch.rashi} Rashi around ${nakshatraMatch.groupLabel}. Presiding deity: ${nakshatraMatch.deity}; ruling graha: ${nakshatraMatch.ruler}.`
    : lunarNodeMatch
      ? `${lunarNodeMatch.name} (${lunarNodeMatch.sanskrit}) is the ${lunarNodeMatch.name === "Rahu" ? "ascending" : "descending"} lunar ecliptic node, currently transiting ${lunarNodeMatch.rashi.name} (${lunarNodeMatch.nakshatra.name} Pada ${String(lunarNodeMatch.pada)}).`
      : (wiki.summary?.extract ?? summary);
  const catalogIds: string[] = [];
  if (target.rawNumericId !== undefined && target.rawNumericId < 2_000_000) {
    catalogIds.push(`HIP ${String(target.rawNumericId)}`);
  }
  if (selection.hdId !== undefined) catalogIds.push(`HD ${String(selection.hdId)}`);

  const cardBody = (
    <>
      <div className={`flex items-start justify-between gap-2 ${embedded ? "pb-2.5" : "px-4 pt-3.5 pb-2 sm:pt-4"}`}>
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: colorHex }}
          />
          <div>
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-semibold leading-tight text-(--skyra-text-primary)">
                {target.name}
              </h2>
              {isIsroSat && (
                <span
                  data-tip="Indian Space Research Organisation spacecraft"
                  className="rounded bg-amber-400/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-200"
                >
                  ISRO
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[10px] uppercase tracking-wider text-(--skyra-text-muted)">
              {target.id === "moon"
                ? "Natural Satellite"
                : target.id === "sun"
                  ? "Star"
                  : nakshatraMatch
                    ? "Indian Nakshatra"
                    : lunarNodeMatch
                      ? "Lunar Ecliptic Node"
                      : (selection.dsoTypeLabel ?? target.kind)}
              {selection.constellationName ? ` · ${selection.constellationName}` : ""} ·{" "}
              {aboveHorizon ? "Above horizon" : "Below horizon"}
            </p>
            {catalogIds.length > 0 && (
              <p className="mt-0.5 text-[10px] tabular-nums text-(--skyra-text-muted)">
                {catalogIds.join(" · ")}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!embedded && isMobile && (
            <HudButton
              variant="ghost"
              onClick={() => {
                setExpandedTargetId((prev) => (prev === target.id ? null : target.id));
              }}
              aria-expanded={showFullDetails}
              aria-label={showFullDetails ? "Collapse telemetry details" : "Expand telemetry details"}
              className="min-h-9 min-w-9 rounded-full p-0"
            >
              {showFullDetails ? (
                <ChevronDown size={15} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <ChevronUp size={15} strokeWidth={1.5} aria-hidden="true" />
              )}
            </HudButton>
          )}
          <HudButton
            variant="ghost"
            onClick={onClose}
            aria-label="Close object telemetry"
            data-tip="Close telemetry panel (Esc)"
            className="min-h-9 min-w-9 rounded-full p-0 sm:min-h-7 sm:min-w-7 sm:rounded-(--skyra-radius-item) sm:px-1.5 sm:py-1"
          >
            <X size={15} strokeWidth={1.5} aria-hidden="true" />
          </HudButton>
        </div>
      </div>

      <div className={embedded ? "space-y-3 pb-3" : "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3.5"}>
        {isMobile && (
          <div
            aria-hidden={showFullDetails}
            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              !showFullDetails
                ? "grid-rows-[1fr] opacity-100"
                : "pointer-events-none grid-rows-[0fr] opacity-0"
            }`}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="space-y-2.5 pt-1 text-[11px]">
                <div className="flex flex-wrap items-center gap-2 tabular-nums text-(--skyra-text-primary)">
                  {target.kind !== "constellation" && target.kind !== "meteor" && (
                    <span className="rounded-md bg-(--skyra-surface-hover) px-2 py-0.5 text-[10px] font-medium">
                      Mag {target.magnitude.toFixed(2)}
                    </span>
                  )}
                  <span className="rounded-md bg-(--skyra-surface-hover) px-2 py-0.5 text-[10px] font-medium">
                    Alt {target.horizontal.altitudeDeg.toFixed(1)}° · Az{" "}
                    {target.horizontal.azimuthDeg.toFixed(1)}°
                  </span>
                  {selection.distanceLy !== undefined && (
                    <span className="rounded-md bg-(--skyra-surface-hover) px-2 py-0.5 text-[10px] font-medium">
                      {selection.distanceLy.toLocaleString()} ly
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 text-[11px] leading-relaxed text-(--skyra-text-secondary)">
                  {narrativeText}
                </p>
              </div>
            </div>
          </div>
        )}

        <div
          aria-hidden={embedded ? false : !showFullDetails}
          className={
            embedded || !isMobile
              ? "block"
              : `grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  showFullDetails
                    ? "grid-rows-[1fr] opacity-100"
                    : "pointer-events-none grid-rows-[0fr] opacity-0"
                }`
          }
        >
          <div className="min-h-0 overflow-hidden">
        <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] tabular-nums">
          {target.kind !== "constellation" && target.kind !== "meteor" && (
            <>
              <dt
                data-tip="Apparent visual magnitude (lower/negative = brighter)"
                className="text-(--skyra-text-muted)"
              >
                MAG
              </dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {target.magnitude.toFixed(2)}
                {selection.absMag !== undefined ? ` (Abs ${selection.absMag.toFixed(1)})` : ""}
              </dd>
            </>
          )}

          <dt className="text-(--skyra-text-muted)">ALT / AZ</dt>
          <dd className="text-right text-(--skyra-text-primary)">
            {target.horizontal.altitudeDeg.toFixed(1)}° / {target.horizontal.azimuthDeg.toFixed(1)}°
          </dd>

          <dt className="text-(--skyra-text-muted)">RA / DEC</dt>
          <dd className="text-right text-(--skyra-text-primary)">
            {formatRa(target.raHours)} · {formatDec(target.decDeg)}
          </dd>

          {selection.spectralType && (
            <>
              <dt className="text-(--skyra-text-muted)">SPECTRAL</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.spectralType}
                {selection.variableDesignation ? ` · Var ${selection.variableDesignation}` : ""}
              </dd>
            </>
          )}

          {selection.distanceLy !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">DISTANCE</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.distanceLy.toLocaleString()} ly
              </dd>
            </>
          )}

          {selection.angularSize && (
            <>
              <dt className="text-(--skyra-text-muted)">SIZE</dt>
              <dd className="text-right text-(--skyra-text-primary)">{selection.angularSize}&apos;</dd>
            </>
          )}

          {selection.filterRecommendation && (
            <>
              <dt
                data-tip="Recommended imaging or visual filter band"
                className="text-(--skyra-text-muted)"
              >
                FILTER
              </dt>
              <dd className="text-right text-cyan-200">{selection.filterRecommendation}</dd>
            </>
          )}

          {target.id === "sun" && spaceWeather && !spaceWeather.loading && (!spaceWeather.unavailable || spaceWeather.kpIndex !== null) && (
            <>
              <dt
                data-tip="Live NOAA SWPC GOES X-ray flare class and Planetary Kp index"
                className="text-(--skyra-text-muted)"
              >
                SOLAR ACT
              </dt>
              <dd className="text-right text-amber-200">
                {spaceWeather.xrayFlareClass ? `Flare ${spaceWeather.xrayFlareClass}` : "Solar"}
                {spaceWeather.kpIndex !== null ? ` · Kp ${spaceWeather.kpIndex.toFixed(1)}` : ""}
              </dd>
            </>
          )}

          {target.id === "sun" && onToggleAnalemma && (
            <>
              <dt
                data-tip="Trace 1-year figure-8 solar analemma curve at this local clock time"
                className="text-(--skyra-text-muted)"
              >
                ANALEMMA
              </dt>
              <dd className="text-right">
                <button
                  type="button"
                  onClick={onToggleAnalemma}
                  aria-pressed={pathMode === "analemma"}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
                    pathMode === "analemma"
                      ? "bg-amber-400/20 text-amber-200"
                      : "bg-(--skyra-surface-hover) text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  <Sparkles size={11} strokeWidth={1.5} aria-hidden="true" />
                  <span>{pathMode === "analemma" ? "1y Curve On" : "Show 1y Curve"}</span>
                </button>
              </dd>
            </>
          )}

          {target.phaseFraction !== undefined && target.id === "moon" && (
            <>
              <dt className="text-(--skyra-text-muted)">PHASE</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {(target.phaseFraction * 100).toFixed(0)}% lit
              </dd>
            </>
          )}

          {panchang && target.id === "moon" && (
            <>
              <dt className="text-(--skyra-text-muted)">PANCHANG</dt>
              <dd className="text-right text-amber-200">
                {panchang.paksha} {panchang.tithiName} · {panchang.moonNakshatra.name} P{panchang.moonPada}
              </dd>
            </>
          )}

          {nakshatraMatch && (
            <>
              <dt className="text-(--skyra-text-muted)">RASHI / RULER</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {nakshatraMatch.rashi} · {nakshatraMatch.ruler}
              </dd>
              <dt className="text-(--skyra-text-muted)">DEITY</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {nakshatraMatch.deity}
              </dd>
            </>
          )}

          {lunarNodeMatch && (
            <>
              <dt className="text-(--skyra-text-muted)">NAKSHATRA</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {lunarNodeMatch.rashi.name} · {lunarNodeMatch.nakshatra.name} P{lunarNodeMatch.pada}
              </dd>
            </>
          )}

          {selection.cometDistanceAu !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">EARTH DIST</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.cometDistanceAu.toFixed(2)} AU
              </dd>
            </>
          )}

          {selection.cometPeriodYears !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">ORBIT PERIOD</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.cometPeriodYears >= 1000
                  ? `${Math.round(selection.cometPeriodYears / 1000).toLocaleString()}k yrs`
                  : `${selection.cometPeriodYears.toFixed(1)} yrs`}
              </dd>
            </>
          )}

          {selection.meteorPeak && (
            <>
              <dt className="text-(--skyra-text-muted)">PEAK / ZHR</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.meteorPeak} · {String(selection.meteorZhr ?? 0)}/hr
              </dd>
            </>
          )}

          {selection.meteorVelocityKmS !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">ENTRY SPEED</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.meteorVelocityKmS.toFixed(0)} km/s
              </dd>
            </>
          )}

          {selection.noradId !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">NORAD</dt>
              <dd className="text-right text-(--skyra-text-primary)">{selection.noradId}</dd>
            </>
          )}

          {selection.orbitHeightKm !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">ORBIT ALT</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {Math.round(selection.orbitHeightKm).toLocaleString()} km
              </dd>
            </>
          )}

          {selection.speedKmS !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">VELOCITY</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.speedKmS.toFixed(2)} km/s
              </dd>
            </>
          )}

          {selection.rangeKm !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">RANGE</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {Math.round(selection.rangeKm).toLocaleString()} km
              </dd>
            </>
          )}

          {selection.isSunlit !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">ILLUMINATION</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.isSunlit
                  ? aboveHorizon
                    ? "Sunlit (visible pass)"
                    : "Sunlit (below horizon)"
                  : "In Earth Shadow"}
              </dd>
            </>
          )}

          {hasSatellitePassAction && onTogglePath && (
            <>
              <dt className="text-(--skyra-text-muted)">ORBIT PATH</dt>
              <dd className="text-right">
                <button
                  type="button"
                  onClick={onTogglePath}
                  aria-pressed={pathVisible}
                  data-tip={pathVisible ? "Hide orbital ground track" : "Show orbital ground track"}
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition ${
                    pathVisible
                      ? "bg-cyan-500/20 text-cyan-200"
                      : "bg-(--skyra-surface-hover) text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  <Route size={11} strokeWidth={1.5} aria-hidden="true" />
                  <span>{pathVisible ? "Shown" : "Hidden"}</span>
                </button>
              </dd>
            </>
          )}

          {selection.moonSeparationDeg !== undefined && (
            <>
              <dt
                data-tip="Angular separation from the Moon (wider reduces glare)"
                className="text-(--skyra-text-muted)"
              >
                MOON SEP
              </dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.moonSeparationDeg.toFixed(1)}°
              </dd>
            </>
          )}

          {target.kind !== "satellite" && (
            <>
              <dt
                data-tip="Time until or past highest meridian transit"
                className="text-(--skyra-text-muted)"
              >
                MERIDIAN
              </dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.meridian.side === "east"
                  ? `East · ${String(Math.abs(selection.meridian.minutesToTransit))}m to flip`
                  : `West · ${String(Math.abs(selection.meridian.minutesToTransit))}m past`}
              </dd>
            </>
          )}

          {target.kind !== "satellite" && (
            <>
              <dt className="text-(--skyra-text-muted)">RISE / SET</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {schedule.status === "circumpolar"
                  ? "Circumpolar"
                  : schedule.status === "never_rises"
                    ? "Below horizon"
                    : `Rise ${formatTimeShort(schedule.riseTimeMs)} · Set ${formatTimeShort(schedule.setTimeMs)}`}
              </dd>
            </>
          )}
        </dl>

        {target.kind !== "satellite" && selection.nightCurve.length >= 2 && (
          <div className="mt-3.5 border-t border-(--skyra-border) pt-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] uppercase tracking-wider text-(--skyra-text-muted)">
              <span>Altitude &amp; Airmass (+10h)</span>
              <span className="tabular-nums text-(--skyra-text-secondary)">
                Peak {Math.max(...selection.nightCurve.map((p) => p.altitudeDeg)).toFixed(0)}°
              </span>
            </div>
            <svg
              viewBox="0 0 220 56"
              className="mt-2 h-14 w-full overflow-visible rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid)/70 px-1.5 py-1.5"
              aria-hidden="true"
            >
              <line x1="0" y1="46" x2="220" y2="46" stroke="rgba(148,163,184,0.28)" strokeDasharray="3 3" />
              <line x1="0" y1="32.7" x2="220" y2="32.7" stroke="rgba(52,211,153,0.25)" strokeDasharray="2 3" />
              <polyline
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.75"
                points={selection.nightCurve
                  .map((pt, idx) => {
                    const x = (idx / Math.max(1, selection.nightCurve.length - 1)) * 220;
                    const y = 46 - (Math.max(-15, Math.min(90, pt.altitudeDeg)) / 90) * 40;
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(" ")}
              />
            </svg>
            {target.id === "sun" ? (
              schedule.status === "rises_and_sets" && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px] tabular-nums">
                  <span className="rounded bg-amber-400/12 px-2 py-0.5 font-medium text-amber-200">
                    Daylight{" "}
                    {(() => {
                      const spanMin = Math.max(
                        0,
                        Math.round(((schedule.setTimeMs - schedule.riseTimeMs + 86_400_000) % 86_400_000) / 60_000)
                      );
                      return `${String(Math.floor(spanMin / 60))}h ${String(spanMin % 60).padStart(2, "0")}m`;
                    })()}
                  </span>
                  <span className="rounded bg-(--skyra-surface-hover)/60 px-2 py-0.5 font-medium text-(--skyra-text-secondary)">
                    Solar Noon {formatTimeShort(schedule.transitTimeMs)}
                  </span>
                </div>
              )
            ) : (
              (selection.imagingWindow || (selection.meridian.side === "east" && selection.meridian.minutesToTransit > 0)) && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[10px] tabular-nums">
                  {selection.imagingWindow ? (
                    <span
                      data-tip={`Clean-air dark window above ${String(selection.imagingWindow.thresholdDeg)}° altitude`}
                      className={`rounded px-2 py-0.5 font-medium ${
                        selection.imagingWindow.activeNow
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-(--skyra-surface-hover)/60 text-(--skyra-text-secondary)"
                      }`}
                    >
                      Img {formatTimeShort(selection.imagingWindow.startMs)}–{formatTimeShort(selection.imagingWindow.endMs)} (≥{selection.imagingWindow.thresholdDeg}°)
                    </span>
                  ) : (
                    <span className="text-(--skyra-text-muted)">Above dark threshold N/A</span>
                  )}
                  {selection.meridian.side === "east" && selection.meridian.minutesToTransit > 0 && (
                    <span
                      data-tip="Time until target crosses meridian (EQ mount flip)"
                      className={`rounded px-2 py-0.5 font-medium ${
                        selection.meridian.minutesToTransit <= 30
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-(--skyra-surface-hover)/60 text-(--skyra-text-secondary)"
                      }`}
                    >
                      Flip{" "}
                      {selection.meridian.minutesToTransit >= 60
                        ? `${String(Math.floor(selection.meridian.minutesToTransit / 60))}h ${String(selection.meridian.minutesToTransit % 60)}m`
                        : `${String(selection.meridian.minutesToTransit)}m`}
                    </span>
                  )}
                </div>
              )
            )}
          </div>
        )}

          <div className="mt-3.5 border-t border-(--skyra-border) pt-3.5 pb-1.5">
            {wiki.loading ? (
              <div className="space-y-1.5" aria-label="Loading encyclopedia details">
                <div className="h-2.5 w-5/6 animate-pulse rounded bg-(--skyra-surface-hover)" />
                <div className="h-2.5 w-full animate-pulse rounded bg-(--skyra-surface-hover)" />
                <div className="h-2.5 w-2/3 animate-pulse rounded bg-(--skyra-surface-hover)" />
              </div>
            ) : (
              <div className="flow-root text-[11px] leading-relaxed text-(--skyra-text-secondary)">
                {thumbnailUrl && (
                  <img
                    src={thumbnailUrl}
                    alt={wiki.summary?.title ?? target.name}
                    loading="lazy"
                    decoding="async"
                    onLoad={() => {
                      setLoadedThumbUrl(thumbnailUrl);
                    }}
                    onError={() => {
                      setFailedThumbUrl(thumbnailUrl);
                    }}
                    className={`float-right mb-1.5 ml-3 h-24 w-24 rounded-(--skyra-radius-item) border border-(--skyra-border) bg-slate-950/60 object-cover transition-opacity duration-200 ${
                      loadedThumbUrl === thumbnailUrl ? "opacity-100" : "opacity-0"
                    }`}
                  />
                )}
                <p className={showFullWiki ? "" : "line-clamp-4"}>{narrativeText}</p>
                <div className="mt-2.5 flex items-center justify-between gap-3">
                  {narrativeText.length > 180 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setWikiExpandedId((prev) => (prev === target.id ? null : target.id));
                      }}
                      className="text-[10px] font-medium text-(--skyra-text-muted) hover:text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
                    >
                      {showFullWiki ? "Show less" : "Read more"}
                    </button>
                  ) : (
                    <span />
                  )}
                  {wiki.summary?.pageUrl && (
                    <a
                      href={wiki.summary.pageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[10px] font-medium text-sky-300 hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
                    >
                      <span>More on Wikipedia</span>
                      <ExternalLink size={10} strokeWidth={1.5} aria-hidden="true" />
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
          <TargetMediaStrip
            targetName={target.name}
            targetKind={target.kind}
            raHours={target.raHours}
            decDeg={target.decDeg}
            {...(onCompareBands ? { onCompareBands } : {})}
          />
          </div>
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-2 sm:mt-4">
          <span className="shrink-0 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
            FOV
          </span>
          <div className="skyra-no-scrollbar flex items-center gap-1 overflow-x-auto">
            {FOV_PRESETS.map((fov) => (
              <HudButton
                key={fov}
                variant="dock"
                active={Math.abs(currentFovDeg - fov) <= Math.max(0.25, fov * 0.08)}
                onClick={() => {
                  onSelectFov(fov);
                }}
                data-tip={`Set field of view to ${String(fov)}°`}
                className="min-h-8 rounded-(--skyra-radius-item) px-2.5 py-0.5 text-[11px] tabular-nums sm:min-h-6 sm:px-2 sm:text-[10px]"
              >
                {fov}°
              </HudButton>
            ))}
          </div>
        </div>
      </div>

      <div
        className={`grid ${
          hasSatellitePassAction || onTogglePath ? "grid-cols-4" : "grid-cols-3"
        } ${
          embedded
            ? "gap-1 rounded-(--skyra-radius-item) bg-(--skyra-surface-hover)/40 p-1"
            : "border-t border-(--skyra-border) bg-(--skyra-surface-hover)"
        }`}
      >
        <HudButton
          variant="ghost"
          onClick={onZoomIn}
          data-tip="Fly camera to center & zoom on target"
          className="min-h-11 rounded-none border-r border-(--skyra-border) py-2.5 text-(--skyra-text-secondary) sm:min-h-9 sm:py-2"
        >
          <Crosshair size={13} strokeWidth={1.5} aria-hidden="true" />
          <span>Center</span>
        </HudButton>

        <HudButton
          variant="ghost"
          active={isTracking && !trackDisabledReason}
          onClick={onToggleTrack}
          aria-pressed={isTracking && !trackDisabledReason}
          aria-disabled={Boolean(trackDisabledReason)}
          data-tip={trackDisabledReason ?? (isTracking ? "Unlock camera tracking" : "Lock camera onto moving target")}
          className={`min-h-11 rounded-none border-r border-(--skyra-border) py-2.5 sm:min-h-9 sm:py-2 ${
            trackDisabledReason
              ? "text-(--skyra-text-muted) opacity-55"
              : isTracking
                ? "text-(--skyra-text-primary)"
                : "text-(--skyra-text-secondary)"
          }`}
        >
          {isTracking ? (
            <Lock size={13} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Unlock size={13} strokeWidth={1.5} aria-hidden="true" />
          )}
          <span>{isTracking ? "Tracking" : "Track"}</span>
        </HudButton>

        {!hasSatellitePassAction && onTogglePath && (
          <HudButton
            variant="ghost"
            active={pathMode !== null ? pathMode === "24h" : pathVisible}
            onClick={onTogglePath}
            aria-pressed={pathMode !== null ? pathMode === "24h" : pathVisible}
            data-tip={
              (pathMode !== null ? pathMode === "24h" : pathVisible)
                ? "Hide 24h sky trajectory (-6h to +18h)"
                : "Show 24h sky trajectory (-6h to +18h)"
            }
            className={`min-h-11 rounded-none border-r border-(--skyra-border) py-2.5 sm:min-h-9 sm:py-2 ${
              (pathMode !== null ? pathMode === "24h" : pathVisible)
                ? "text-cyan-300"
                : "text-(--skyra-text-secondary)"
            }`}
          >
            <Route size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>Path</span>
          </HudButton>
        )}

        <HudButton
          variant="ghost"
          active={isSavedInLog}
          onClick={onSaveToLog}
          data-tip={isSavedInLog ? "Saved in observation log" : "Save target to observation log"}
          className={`min-h-11 rounded-none py-2.5 sm:min-h-9 sm:py-2 ${
            isSavedInLog ? "text-sky-300" : "text-(--skyra-text-secondary)"
          } ${hasSatellitePassAction ? "border-r border-(--skyra-border)" : ""}`}
        >
          <Bookmark size={13} strokeWidth={1.5} aria-hidden="true" />
          <span>{isSavedInLog ? "Logged" : "Log"}</span>
        </HudButton>

        {hasSatellitePassAction && (
          <HudButton
            variant="ghost"
            onClick={() => {
              if (selection.noradId !== undefined) {
                onJumpToNextPass(selection.noradId);
              }
            }}
            data-tip="Jump simulation time to next overhead pass"
            className="min-h-11 rounded-none py-2.5 text-(--skyra-text-secondary) sm:min-h-9 sm:py-2"
          >
            <Clock size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>Next Pass</span>
          </HudButton>
        )}
      </div>
    </>
  );

  if (embedded) {
    return (
      <section aria-label={`${target.name} telemetry`} className="flex flex-col">
        {cardBody}
      </section>
    );
  }

  return (
    <HudPanel
      role="region"
      aria-label={`${target.name} telemetry`}
      className={`pointer-events-auto flex w-full select-text flex-col overflow-hidden transition-[max-height] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] sm:max-h-[min(70vh,520px)] sm:w-96 ${
        showFullDetails ? "max-h-[64dvh]" : "max-h-[44dvh]"
      }`}
    >
      {cardBody}
    </HudPanel>
  );
}
