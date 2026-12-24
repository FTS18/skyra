import { Contrast, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchTargetDossierMedia, type SpaceMediaItem } from "../../lib/spaceMediaClient.ts";
import { MediaLightboxModal } from "../cosmos/MediaLightboxModal.tsx";

export interface TargetMediaStripProps {
  readonly targetName: string;
  readonly targetKind: string;
  readonly raHours: number;
  readonly decDeg: number;
  readonly onCompareBands?: (raDeg: number, decDeg: number, fovDeg: number, name: string) => void;
}

export function TargetMediaStrip({
  targetName,
  targetKind,
  raHours,
  decDeg,
  onCompareBands
}: TargetMediaStripProps) {
  const [items, setItems] = useState<readonly SpaceMediaItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeMedia, setActiveMedia] = useState<SpaceMediaItem | null>(null);

  useEffect(() => {
    setItems([]);
    setActiveMedia(null);
    if (targetKind === "satellite" || targetKind === "meteor") return;
    const ctrl = new AbortController();
    setLoading(true);
    void fetchTargetDossierMedia(targetName, targetKind, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setItems(res);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => {
      ctrl.abort();
    };
  }, [targetKind, targetName]);

  const canCompare = targetKind === "dso" && Boolean(onCompareBands);

  if (!loading && items.length === 0 && !canCompare) return null;

  return (
    <div className="mt-3 border-t border-(--skyra-border) pt-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[10px] font-medium tracking-wider uppercase text-(--skyra-text-muted)">
          NASA Media
        </span>
        {canCompare && onCompareBands && (
          <button
            type="button"
            onClick={() => {
              onCompareBands(raHours * 15, decDeg, 1.0, targetName);
            }}
            className="inline-flex items-center gap-1 rounded-md bg-(--skyra-accent)/15 px-2 py-0.5 text-[10px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/25"
          >
            <Contrast size={10} strokeWidth={1.6} aria-hidden="true" />
            Compare Bands
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex gap-2 overflow-hidden" aria-label="Loading NASA media">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="skyra-skeleton h-16 w-22 shrink-0 rounded-lg" />
          ))}
        </div>
      ) : items.length > 0 ? (
        <div className="skyra-scroll-x flex items-center gap-2 pb-1">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveMedia(item);
              }}
              aria-label={`Open ${item.title}`}
              className="group relative h-16 w-22 shrink-0 overflow-hidden rounded-lg border border-(--skyra-border) bg-(--skyra-media-bg) transition-colors hover:border-(--skyra-accent)/60"
            >
              <img
                src={item.thumbUrl}
                alt={item.title}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
              {item.mediaType === "video" && (
                <span className="absolute inset-0 flex items-center justify-center bg-slate-950/35">
                  <Play size={14} fill="currentColor" className="text-(--skyra-text-primary)" aria-hidden="true" />
                </span>
              )}
            </button>
          ))}
        </div>
      ) : null}

      <MediaLightboxModal
        item={activeMedia}
        onClose={() => {
          setActiveMedia(null);
        }}
      />
    </div>
  );
}
