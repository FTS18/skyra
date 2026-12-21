import { raDecToUnitCartesian } from "@skyra/astro-core";
import { GitCompareArrows, Globe } from "lucide-react";
import { useEffect, useState } from "react";
import { ProtectedImage } from "../../components/ProtectedImage.tsx";
import { fetchGalleryAtlas, resolveGalleryMediaUrl, type GalleryPlateView } from "../../lib/galleryClient.ts";

export interface GalleryNearbyPlatesStripProps {
  readonly plate: GalleryPlateView;
  readonly onSelectPlate: (plate: GalleryPlateView) => void;
  readonly onBlinkPair?: (plateA: GalleryPlateView, plateB: GalleryPlateView, pool: readonly GalleryPlateView[]) => void;
}

function sepDeg(a: GalleryPlateView, b: GalleryPlateView): number {
  const va = raDecToUnitCartesian((((a.raDeg % 360) + 360) % 360) / 15, a.decDeg);
  const vb = raDecToUnitCartesian((((b.raDeg % 360) + 360) % 360) / 15, b.decDeg);
  const dot = Math.max(-1, Math.min(1, va.x * vb.x + va.y * vb.y + va.z * vb.z));
  return (Math.acos(dot) * 180) / Math.PI;
}

export function GalleryNearbyPlatesStrip({ plate, onSelectPlate, onBlinkPair }: GalleryNearbyPlatesStripProps) {
  const [nearby, setNearby] = useState<readonly GalleryPlateView[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    const radiusDeg = Math.max(2, Math.min(25, Math.hypot(plate.fovWDeg, plate.fovHDeg) * 0.85));
    void fetchGalleryAtlas({
      raDeg: plate.raDeg,
      decDeg: plate.decDeg,
      radiusDeg,
      signal: ac.signal
    })
      .then((res) => {
        if (!ac.signal.aborted) {
          setNearby(res.items.filter((p) => p.id !== plate.id));
        }
      })
      .catch(() => {
        if (!ac.signal.aborted) setNearby([]);
      })
      .finally(() => {
        if (!ac.signal.aborted) setLoading(false);
      });
    return () => {
      ac.abort();
    };
  }, [plate.decDeg, plate.fovHDeg, plate.fovWDeg, plate.id, plate.raDeg]);

  const ranked = nearby
    .map((candidate) => ({ candidate, sep: sepDeg(plate, candidate) }))
    .sort((a, b) => a.sep - b.sep)
    .slice(0, 6);

  return (
    <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-secondary)">
        <span className="flex items-center gap-1.5">
          <Globe size={11} aria-hidden="true" />
          Nearby Overlapping Plates ({loading ? "..." : String(ranked.length)})
        </span>
      </div>
      {!loading && ranked.length === 0 ? (
        <div className="mt-1.5 text-[11px] text-(--skyra-text-muted)">
          No overlapping community plates near this coordinate yet.
        </div>
      ) : (
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {ranked.map(({ candidate, sep }) => (
            <div
              key={candidate.id}
              className="flex items-center gap-2 rounded-lg bg-(--skyra-bg-canvas)/55 p-1.5"
            >
              <button
                type="button"
                onClick={() => {
                  onSelectPlate(candidate);
                }}
                className="shrink-0 overflow-hidden rounded bg-(--skyra-media-bg)"
              >
                <ProtectedImage
                  src={resolveGalleryMediaUrl(candidate.thumbUrl)}
                  alt={candidate.title}
                  className="h-11 w-14"
                />
              </button>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    onSelectPlate(candidate);
                  }}
                  className="block w-full truncate text-left text-[11px] font-medium text-(--skyra-text-primary) hover:text-(--skyra-accent)"
                >
                  {candidate.title}
                </button>
                <div className="text-[11px] tabular-nums text-(--skyra-text-muted)">
                  {sep.toFixed(1)}° · {candidate.fovWDeg.toFixed(1)}°×{candidate.fovHDeg.toFixed(1)}°
                </div>
              </div>
              {onBlinkPair && (
                <button
                  type="button"
                  onClick={() => {
                    onBlinkPair(plate, candidate, [plate, ...nearby]);
                  }}
                  className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 rounded bg-(--skyra-accent)/20 px-2.5 py-1 text-[11px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
                >
                  <GitCompareArrows size={10} aria-hidden="true" />
                  Blink
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
