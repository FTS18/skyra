import { raDecToUnitCartesian } from "@skyra/astro-core";
import { Compass, GitCompareArrows, Globe, RefreshCw, ScanSearch } from "lucide-react";
import { resolveGalleryMediaUrl, type GalleryPlateView } from "../../lib/galleryClient.ts";

export interface NearbyAtlasCardProps {
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovHeightDeg: number;
  readonly plates: readonly GalleryPlateView[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly onBlinkPlate: (plate: GalleryPlateView) => void;
  readonly onAnalyzePlate?: (plate: GalleryPlateView) => void;
  readonly onJumpToPlate: (plate: GalleryPlateView) => void;
  readonly onRefresh: () => void;
}

function angularSeparationDeg(
  raHoursA: number,
  decDegA: number,
  raDegB: number,
  decDegB: number
): number {
  const a = raDecToUnitCartesian(raHoursA, decDegA);
  const b = raDecToUnitCartesian((((raDegB % 360) + 360) % 360) / 15, decDegB);
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  return (Math.acos(dot) * 180) / Math.PI;
}

export function NearbyAtlasCard(props: NearbyAtlasCardProps) {
  const {
    centerRaHours,
    centerDecDeg,
    fovHeightDeg,
    plates,
    loading,
    error,
    onBlinkPlate,
    onAnalyzePlate,
    onJumpToPlate,
    onRefresh
  } = props;

  const ranked = plates
    .map((plate) => {
      const sepDeg = angularSeparationDeg(centerRaHours, centerDecDeg, plate.raDeg, plate.decDeg);
      const overlapping = sepDeg <= (fovHeightDeg + plate.fovHDeg) * 0.6;
      return { plate, sepDeg, overlapping };
    })
    .sort((a, b) => a.sepDeg - b.sepDeg)
    .slice(0, 6);

  return (
    <div className="rounded-xl bg-(--skyra-bg-canvas)/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-secondary)">
          <Globe size={12} strokeWidth={1.6} aria-hidden="true" />
          Nearby Sky Plates ({loading ? "…" : String(ranked.length)})
        </span>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh nearby community plates"
          className="skyra-touch-btn inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-(--skyra-text-muted) transition-colors hover:bg-(--skyra-surface-hover)/45 hover:text-(--skyra-text-primary) disabled:opacity-45"
        >
          <RefreshCw size={11} strokeWidth={1.6} className={loading ? "animate-spin" : ""} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="mt-2 rounded-lg bg-(--skyra-danger-bg) px-2.5 py-1.5 text-[11px] text-(--skyra-danger-text)">{error}</div>
      )}

      {!loading && !error && ranked.length === 0 && (
        <div className="mt-2 text-[11px] leading-relaxed text-(--skyra-text-muted)">
          No community plates recorded near this sky region yet. Publish this frame to start 2-epoch history here.
        </div>
      )}

      {ranked.length > 0 && (
        <div className="mt-2 flex flex-col gap-2">
          {ranked.map(({ plate, sepDeg, overlapping }) => (
            <div
              key={plate.id}
              className="flex items-center gap-2.5 rounded-lg bg-(--skyra-surface-hover)/25 p-2"
            >
              <img
                src={resolveGalleryMediaUrl(plate.thumbUrl)}
                alt={plate.title}
                loading="lazy"
                className="h-14 w-18 shrink-0 rounded-md bg-(--skyra-media-bg) object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-xs font-semibold text-(--skyra-text-primary)">
                    {plate.title}
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] tabular-nums ${
                      overlapping
                        ? "bg-(--skyra-success-bg) text-(--skyra-success-text)"
                        : "bg-(--skyra-surface-hover)/40 text-(--skyra-text-muted)"
                    }`}
                  >
                    {overlapping ? `${sepDeg.toFixed(1)}°` : `${sepDeg.toFixed(1)}° away`}
                  </span>
                </div>
                <div className="mt-0.5 truncate text-[11px] tabular-nums text-(--skyra-text-muted)">
                  {plate.fovWDeg.toFixed(1)}°×{plate.fovHDeg.toFixed(1)}° · {String(plate.matchedInliers)} stars
                  {plate.unmatchedTransients && plate.unmatchedTransients.length > 0
                    ? ` · ${String(plate.unmatchedTransients.length)} tr`
                    : ""}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onBlinkPlate(plate);
                    }}
                    className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-accent)/15 px-2 py-1 text-[11px] font-medium text-(--skyra-accent) transition-colors hover:bg-(--skyra-accent)/25"
                  >
                    <GitCompareArrows size={11} strokeWidth={1.6} aria-hidden="true" />
                    Blink
                  </button>
                  {onAnalyzePlate && (
                    <button
                      type="button"
                      onClick={() => {
                        onAnalyzePlate(plate);
                      }}
                      className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-surface-hover)/45 px-2 py-1 text-[11px] text-(--skyra-text-secondary) transition-colors hover:text-(--skyra-text-primary)"
                    >
                      <ScanSearch size={11} strokeWidth={1.6} aria-hidden="true" />
                      Analyze
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToPlate(plate);
                    }}
                    className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-surface-hover)/45 px-2 py-1 text-[11px] text-(--skyra-text-secondary) transition-colors hover:text-(--skyra-text-primary)"
                  >
                    <Compass size={11} strokeWidth={1.6} aria-hidden="true" />
                    Jump
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
