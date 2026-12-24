import { raDecToUnitCartesian, type CartesianVec3 } from "@skyra/astro-core";
import { Compass, Eye, Globe, Loader2, Map as MapIcon, ScanSearch, X } from "lucide-react";
import { ProtectedImage } from "../../components/ProtectedImage.tsx";
import { resolveGalleryMediaUrl, type GalleryPlateView } from "../../lib/galleryClient.ts";

export interface LiveAtlasStripProps {
  readonly plates: readonly GalleryPlateView[];
  readonly inViewCount?: number;
  readonly loading: boolean;
  readonly error?: string | null;
  readonly highlightedId: string | null;
  readonly projectedId: string | null;
  readonly onHoverPlate: (id: string | null) => void;
  readonly onFlyTo: (unitEq: CartesianVec3, fovDeg: number) => void;
  readonly onProjectPlate: (plate: GalleryPlateView) => void;
  readonly onAnalyzePlate: (plate: GalleryPlateView) => void;
  readonly onOpenGallery: () => void;
  readonly onOpenCoverageMap?: () => void;
  readonly onRefresh?: () => void;
  readonly onClose: () => void;
}

export function LiveAtlasStrip({
  plates,
  inViewCount = 0,
  loading,
  error = null,
  highlightedId,
  projectedId,
  onHoverPlate,
  onFlyTo,
  onProjectPlate,
  onAnalyzePlate,
  onOpenGallery,
  onOpenCoverageMap,
  onRefresh,
  onClose
}: LiveAtlasStripProps) {
  const badgeText =
    inViewCount > 0 ? `${String(inViewCount)} in view` : `${String(plates.length)} in Atlas`;

  return (
    <div className="pointer-events-auto flex w-76 max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-2xl border border-(--skyra-success-text)/25 bg-(--skyra-surface-elevated)/90 p-2.5 text-xs shadow-xl backdrop-blur-xl">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-(--skyra-success-text)">
          <Globe size={13} aria-hidden="true" />
          <span>Live Atlas</span>
          {loading ? (
            <Loader2 size={11} className="animate-spin text-(--skyra-text-muted)" aria-hidden="true" />
          ) : (
            <span className="rounded bg-(--skyra-success-bg) px-1.5 py-0.5 text-[11px] tabular-nums text-(--skyra-success-text)">
              {badgeText}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {onOpenCoverageMap && (
            <button
              type="button"
              onClick={onOpenCoverageMap}
              data-tip="Open 2D All-Sky Mollweide coverage map"
              className="skyra-touch-btn inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-(--skyra-accent) hover:bg-(--skyra-accent)/15"
            >
              <MapIcon size={11} aria-hidden="true" />
              Sky Map
            </button>
          )}
          <button
            type="button"
            onClick={onOpenGallery}
            className="skyra-touch-btn rounded px-1.5 py-0.5 text-[11px] text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)"
          >
            Browse
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Disable Live Atlas"
            className="skyra-touch-btn rounded p-0.5 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-(--skyra-danger-bg) px-2 py-1.5 text-[11px] text-(--skyra-danger-text)">
          <span className="truncate">{error}</span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="shrink-0 rounded bg-(--skyra-danger-text)/15 px-1.5 py-0.5 font-medium hover:bg-(--skyra-danger-text)/25"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!error && plates.length === 0 ? (
        <p className="text-[11px] leading-relaxed text-(--skyra-text-muted)">
          {loading
            ? "Scanning community sky plates..."
            : "No public community plates published yet. Solve and publish a frame to populate the Atlas."}
        </p>
      ) : (
        <>
          {inViewCount === 0 && plates.length > 0 && (
            <p className="text-[11px] leading-snug text-(--skyra-text-muted)">
              None in this camera cone — click the compass on any plate to fly to its sky footprint.
            </p>
          )}
        <div className="flex max-h-52 flex-col gap-1.5 overflow-y-auto pr-0.5">
          {plates.slice(0, 8).map((plate) => {
            const active = projectedId === plate.id || highlightedId === plate.id;
            return (
              <div
                key={plate.id}
                onMouseEnter={() => {
                  onHoverPlate(plate.id);
                }}
                onMouseLeave={() => {
                  onHoverPlate(null);
                }}
                className={`flex items-center gap-2 rounded-xl p-1.5 transition-colors ${
                  active ? "bg-(--skyra-success-bg)" : "bg-(--skyra-surface-hover)/30 hover:bg-(--skyra-surface-hover)/50"
                }`}
              >
                <ProtectedImage
                  src={resolveGalleryMediaUrl(plate.thumbUrl)}
                  alt={plate.title}
                  className="h-10 w-12 shrink-0 rounded-lg bg-(--skyra-media-bg)"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-medium text-(--skyra-text-primary)">
                    {plate.title}
                  </div>
                  <div className="truncate text-[11px] tabular-nums text-(--skyra-text-muted)">
                    {plate.fovWDeg.toFixed(1)}° × {plate.fovHDeg.toFixed(1)}° · {String(plate.matchedInliers)} stars
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onProjectPlate(plate);
                    }}
                    data-tip="Project onto 3D sky dome"
                    aria-label={`Project ${plate.title} onto sky`}
                    className={`skyra-touch-btn rounded-md p-1 ${
                      projectedId === plate.id
                        ? "bg-(--skyra-success-text)/25 text-(--skyra-success-text)"
                        : "text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)"
                    }`}
                  >
                    <Eye size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onFlyTo(
                        raDecToUnitCartesian(plate.raDeg / 15, plate.decDeg),
                        Math.min(100, Math.max(2.5, plate.fovHDeg * 1.45))
                      );
                    }}
                    data-tip="Fly camera to footprint"
                    aria-label={`Fly to ${plate.title}`}
                    className="skyra-touch-btn rounded-md p-1 text-(--skyra-accent) hover:bg-(--skyra-accent)/20"
                  >
                    <Compass size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onAnalyzePlate(plate);
                    }}
                    data-tip="Open full WCS & DSO analysis"
                    aria-label={`Analyze ${plate.title}`}
                    className="skyra-touch-btn rounded-md p-1 text-(--skyra-accent) hover:bg-(--skyra-accent)/20"
                  >
                    <ScanSearch size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}
    </div>
  );
}
