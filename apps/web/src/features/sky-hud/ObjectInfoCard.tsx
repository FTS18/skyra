import { HudButton, HudPanel } from "@skyra/ui";
import { Bookmark, Clock, Crosshair, ExternalLink, Lock, Unlock, X } from "lucide-react";
import { useState } from "react";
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
      className="pointer-events-auto flex max-h-[min(52vh,460px)] w-[calc(100vw-2rem)] select-text flex-col overflow-hidden sm:max-h-[min(70vh,520px)] sm:w-96"
    >
      <div className="flex items-start justify-between gap-2 px-4 pt-4 pb-2">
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

        <HudButton
          variant="ghost"
          onClick={onClose}
          aria-label="Close object telemetry"
          className="min-h-7 min-w-7 rounded-(--skyra-radius-item) px-1.5 py-1"
        >
          <X size={14} strokeWidth={1.5} aria-hidden="true" />
        </HudButton>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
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
                  onError={() => {
                    setFailedThumbUrl(thumbnailUrl);
                  }}
                  className="float-right mb-1.5 ml-3 h-24 w-24 rounded-(--skyra-radius-item) border border-(--skyra-border) bg-slate-950/60 object-cover"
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

        <div className="mt-3 flex items-center justify-between gap-1">
          <span className="text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
            FOV
          </span>
          <div className="flex items-center gap-1">
            {FOV_PRESETS.map((fov) => (
              <HudButton
                key={fov}
                variant="dock"
                active={Math.abs(currentFovDeg - fov) <= Math.max(0.25, fov * 0.15)}
                onClick={() => {
                  onSelectFov(fov);
                }}
                className="min-h-6 px-2 py-0.5 text-[10px] tabular-nums"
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
          className="rounded-none border-r border-(--skyra-border) py-2 text-(--skyra-text-secondary)"
        >
          <Crosshair size={13} strokeWidth={1.5} aria-hidden="true" />
          <span>Center</span>
        </HudButton>

        <HudButton
          variant="ghost"
          active={isTracking}
          onClick={onToggleTrack}
          aria-pressed={isTracking}
          className={`rounded-none border-r border-(--skyra-border) py-2 ${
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
          className={`rounded-none py-2 ${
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
            className="rounded-none py-2 text-(--skyra-text-secondary)"
          >
            <Clock size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>Next Pass</span>
          </HudButton>
        )}
      </div>
    </HudPanel>
  );
}
