import { raDecToUnitCartesian, type CartesianVec3 } from "@skyra/astro-core";
import { Compass, Eye, Globe, Loader2, ScanSearch, X } from "lucide-react";
import { resolveGalleryMediaUrl, type GalleryPlateView } from "../../lib/galleryClient.ts";

export interface LiveAtlasStripProps {
  readonly plates: readonly GalleryPlateView[];
  readonly loading: boolean;
  readonly highlightedId: string | null;
  readonly projectedId: string | null;
  readonly onHoverPlate: (id: string | null) => void;
  readonly onFlyTo: (unitEq: CartesianVec3, fovDeg: number) => void;
  readonly onProjectPlate: (plate: GalleryPlateView) => void;
  readonly onAnalyzePlate: (plate: GalleryPlateView) => void;
  readonly onOpenGallery: () => void;
  readonly onClose: () => void;
}

export function LiveAtlasStrip({
  plates,
  loading,
  highlightedId,
  projectedId,
  onHoverPlate,
  onFlyTo,
  onProjectPlate,
  onAnalyzePlate,
  onOpenGallery,
  onClose
}: LiveAtlasStripProps) {
  return (
    <div className="pointer-events-auto flex w-72 max-w-[calc(100vw-2rem)] flex-col gap-2 rounded-2xl border border-emerald-400/20 bg-(--skyra-surface-elevated)/90 p-2.5 text-xs shadow-xl backdrop-blur-xl">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200">
          <Globe size={13} aria-hidden="true" />
          <span>Live Atlas</span>
          {loading ? (
            <Loader2 size={11} className="animate-spin text-(--skyra-text-muted)" aria-hidden="true" />
          ) : (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] tabular-nums text-emerald-200">
              {String(plates.length)} in sky
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenGallery}
            className="rounded px-1.5 py-0.5 text-[10px] text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)"
          >
            Browse
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Disable Live Atlas"
            className="rounded p-0.5 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
          >
            <X size={13} aria-hidden="true" />
          </button>
        </div>
      </div>

      {plates.length === 0 ? (
        <p className="text-[11px] leading-relaxed text-(--skyra-text-muted)">
          {loading
            ? "Scanning this sky region..."
            : "No public community plates in this FOV yet. Pan around or publish your own solved frame."}
        </p>
      ) : (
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
                  active ? "bg-emerald-500/15" : "bg-(--skyra-surface-hover)/30 hover:bg-(--skyra-surface-hover)/50"
                }`}
              >
                <img
                  src={resolveGalleryMediaUrl(plate.thumbUrl)}
                  alt={plate.title}
                  loading="lazy"
                  className="h-10 w-12 shrink-0 rounded-lg bg-[#050810] object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-medium text-(--skyra-text-primary)">
                    {plate.title}
                  </div>
                  <div className="truncate text-[9.5px] tabular-nums text-(--skyra-text-muted)">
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
                    className={`rounded-md p-1 ${
                      projectedId === plate.id
                        ? "bg-emerald-500/30 text-emerald-100"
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
                    className="rounded-md p-1 text-(--skyra-accent) hover:bg-(--skyra-accent)/20"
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
                    className="rounded-md p-1 text-sky-200 hover:bg-sky-500/20"
                  >
                    <ScanSearch size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
