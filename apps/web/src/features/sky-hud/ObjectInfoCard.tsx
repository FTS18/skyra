import { HudButton, HudPanel } from "@skyra/ui";
import {
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  ExternalLink,
  Lock,
  Unlock,
  X
} from "lucide-react";
import { useState } from "react";
import { useIsMobile } from "../../hooks/useIsMobile.ts";
import type { EnrichedSelection } from "../../hooks/useSkyraEngine.ts";
import { useWikiSummary } from "../../hooks/useWikiSummary.ts";

export interface ObjectInfoCardProps {
  readonly selection: EnrichedSelection;
  readonly isTracking: boolean;
  readonly isSavedInLog: boolean;
  readonly currentFovDeg: number;
  readonly onZoomIn: () => void;
  readonly onToggleTrack: () => void;
  readonly onSaveToLog: () => void;
  readonly onJumpToNextPass?: (noradId: number) => void;
  readonly onSelectFov: (fovDeg: number) => void;
  readonly onClose: () => void;
}

const FOV_PRESETS = [1, 10, 40, 70, 110] as const;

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
  isSavedInLog,
  currentFovDeg,
  onZoomIn,
  onToggleTrack,
  onSaveToLog,
  onJumpToNextPass,
  onSelectFov,
  onClose
}: ObjectInfoCardProps) {
  const { target, summary, colorHex, schedule } = selection;
  const wiki = useWikiSummary(selection);
  const [failedThumbUrl, setFailedThumbUrl] = useState<string | null>(null);
  const [loadedThumbUrl, setLoadedThumbUrl] = useState<string | null>(null);
  const [expandedTargetId, setExpandedTargetId] = useState<string | null>(null);
  const isMobile = useIsMobile();
  const showFullDetails = !isMobile || expandedTargetId === target.id;

  const aboveHorizon = target.horizontal.altitudeDeg >= 0;
  const hasSatellitePassAction =
    target.kind === "satellite" && selection.noradId !== undefined && onJumpToNextPass !== undefined;

  const thumbnailUrl =
    wiki.summary?.thumbnailUrl && wiki.summary.thumbnailUrl !== failedThumbUrl
      ? wiki.summary.thumbnailUrl
      : undefined;
  const narrativeText = wiki.summary?.extract ?? summary;
  const catalogIds: string[] = [];
  if (target.rawNumericId !== undefined && target.rawNumericId < 2_000_000) {
    catalogIds.push(`HIP ${String(target.rawNumericId)}`);
  }
  if (selection.hdId !== undefined) catalogIds.push(`HD ${String(selection.hdId)}`);

  return (
    <HudPanel
      role="region"
      aria-label={`${target.name} telemetry`}
      className={`pointer-events-auto flex w-full select-text flex-col overflow-hidden transition-[max-height] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] sm:max-h-[min(70vh,520px)] sm:w-96 ${
        showFullDetails ? "max-h-[64dvh]" : "max-h-[44dvh]"
      }`}
    >
      <div className="flex items-start justify-between gap-2 px-4 pt-3.5 pb-2 sm:pt-4">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: colorHex }}
          />
          <div>
            <h2 className="text-sm font-semibold leading-tight text-(--skyra-text-primary)">
              {target.name}
            </h2>
            <p className="mt-0.5 text-[10px] uppercase tracking-wider text-(--skyra-text-muted)">
              {target.id === "moon"
                ? "Natural Satellite"
                : target.id === "sun"
                  ? "Star"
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
          {isMobile && (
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
            className="min-h-9 min-w-9 rounded-full p-0 sm:min-h-7 sm:min-w-7 sm:rounded-(--skyra-radius-item) sm:px-1.5 sm:py-1"
          >
            <X size={15} strokeWidth={1.5} aria-hidden="true" />
          </HudButton>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3.5">
        {isMobile && (
          <div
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
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            showFullDetails
              ? "grid-rows-[1fr] opacity-100"
              : "pointer-events-none grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="min-h-0 overflow-hidden">
        <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] tabular-nums">
          {target.kind !== "constellation" && target.kind !== "meteor" && (
            <>
              <dt className="text-(--skyra-text-muted)">MAG</dt>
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

          {target.phaseFraction !== undefined && target.id === "moon" && (
            <>
              <dt className="text-(--skyra-text-muted)">PHASE</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {(target.phaseFraction * 100).toFixed(0)}% lit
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
                {selection.isSunlit ? "Sunlit (visible pass)" : "In Earth Shadow"}
              </dd>
            </>
          )}

          {selection.moonSeparationDeg !== undefined && (
            <>
              <dt className="text-(--skyra-text-muted)">MOON SEP</dt>
              <dd className="text-right text-(--skyra-text-primary)">
                {selection.moonSeparationDeg.toFixed(1)}°
              </dd>
            </>
          )}

          {target.kind !== "satellite" && (
            <>
              <dt className="text-(--skyra-text-muted)">MERIDIAN</dt>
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
          <div className="mt-3 border-t border-(--skyra-border) pt-2.5">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-(--skyra-text-muted)">
              <span>Altitude &amp; Airmass (+10h)</span>
              <span className="tabular-nums text-(--skyra-text-secondary)">
                Peak {Math.max(...selection.nightCurve.map((p) => p.altitudeDeg)).toFixed(0)}°
              </span>
            </div>
            <svg
              viewBox="0 0 220 44"
              className="mt-1.5 h-11 w-full overflow-visible rounded-(--skyra-radius-item) border border-(--skyra-border) bg-(--skyra-surface-solid)/70 px-1 py-1"
              aria-hidden="true"
            >
              <line x1="0" y1="36" x2="220" y2="36" stroke="rgba(148,163,184,0.28)" strokeDasharray="3 3" />
              <polyline
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.6"
                points={selection.nightCurve
                  .map((pt, idx) => {
                    const x = (idx / Math.max(1, selection.nightCurve.length - 1)) * 220;
                    const y = 36 - (Math.max(-15, Math.min(90, pt.altitudeDeg)) / 90) * 32;
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(" ")}
              />
            </svg>
          </div>
        )}

          <div className="mt-3 border-t border-(--skyra-border) pt-2.5">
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
                <p>{narrativeText}</p>
                {wiki.summary?.pageUrl && (
                  <a
                    href={wiki.summary.pageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-medium text-sky-300 hover:text-sky-200 focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
                  >
                    <span>More on Wikipedia</span>
                    <ExternalLink size={10} strokeWidth={1.5} aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </div>
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 sm:mt-3">
          <span className="shrink-0 text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
            FOV
          </span>
          <div className="skyra-no-scrollbar flex items-center gap-1 overflow-x-auto">
            {FOV_PRESETS.map((fov) => (
              <HudButton
                key={fov}
                variant="dock"
                active={Math.abs(currentFovDeg - fov) <= Math.max(0.25, fov * 0.15)}
                onClick={() => {
                  onSelectFov(fov);
                }}
                className="min-h-8 px-2.5 py-0.5 text-[11px] tabular-nums sm:min-h-6 sm:px-2 sm:text-[10px]"
              >
                {fov}°
              </HudButton>
            ))}
          </div>
        </div>
      </div>

      <div
        className={`grid ${
          hasSatellitePassAction ? "grid-cols-4" : "grid-cols-3"
        } border-t border-(--skyra-border) bg-(--skyra-surface-hover)`}
      >
        <HudButton
          variant="ghost"
          onClick={onZoomIn}
          className="min-h-11 rounded-none border-r border-(--skyra-border) py-2.5 text-(--skyra-text-secondary) sm:min-h-9 sm:py-2"
        >
          <Crosshair size={13} strokeWidth={1.5} aria-hidden="true" />
          <span>Center</span>
        </HudButton>

        <HudButton
          variant="ghost"
          active={isTracking}
          onClick={onToggleTrack}
          aria-pressed={isTracking}
          className={`min-h-11 rounded-none border-r border-(--skyra-border) py-2.5 sm:min-h-9 sm:py-2 ${
            isTracking ? "text-(--skyra-text-primary)" : "text-(--skyra-text-secondary)"
          }`}
        >
          {isTracking ? (
            <Lock size={13} strokeWidth={1.5} aria-hidden="true" />
          ) : (
            <Unlock size={13} strokeWidth={1.5} aria-hidden="true" />
          )}
          <span>{isTracking ? "Tracking" : "Track"}</span>
        </HudButton>

        <HudButton
          variant="ghost"
          active={isSavedInLog}
          onClick={onSaveToLog}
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
            className="min-h-11 rounded-none py-2.5 text-(--skyra-text-secondary) sm:min-h-9 sm:py-2"
          >
            <Clock size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>Next Pass</span>
          </HudButton>
        )}
      </div>
    </HudPanel>
  );
}
