import { Film, Play } from "lucide-react";
import { useEffect, useState } from "react";
import { searchSpaceMedia, type SpaceMediaItem } from "../../lib/spaceMediaClient.ts";
import { REEL_CATEGORIES } from "./cosmosCatalog.ts";

export interface CosmicReelsTabProps {
  readonly onSelectReel: (item: SpaceMediaItem) => void;
}

export function CosmicReelsTab({ onSelectReel }: CosmicReelsTabProps) {
  const [categoryId, setCategoryId] = useState(REEL_CATEGORIES[0]?.id ?? "featured");
  const [items, setItems] = useState<readonly SpaceMediaItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const activeCat = REEL_CATEGORIES.find((c) => c.id === categoryId) ?? REEL_CATEGORIES[0];
    if (!activeCat) return;
    const ctrl = new AbortController();
    setLoading(true);
    void searchSpaceMedia(activeCat.query, "video", 9, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setItems(res);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => {
      ctrl.abort();
    };
  }, [categoryId]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wider text-(--skyra-text-primary)">
            Cosmic Reels
          </h4>
          <p className="text-[11px] text-(--skyra-text-muted)">
            Public-domain NASA clips. Videos only stream when you tap play.
          </p>
        </div>

        <div className="skyra-scroll-x flex max-w-full items-center gap-1">
          {REEL_CATEGORIES.map((cat) => {
            const active = cat.id === categoryId;
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setCategoryId(cat.id);
                }}
                className={`skyra-touch-btn shrink-0 rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                    : "bg-(--skyra-surface-hover)/25 text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="overflow-hidden rounded-xl bg-(--skyra-surface-hover)/20">
              <div className="skyra-skeleton aspect-video w-full" />
              <div className="p-2.5">
                <div className="skyra-skeleton h-3.5 w-3/4 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl bg-(--skyra-surface-hover)/20 py-12 text-center text-xs text-(--skyra-text-muted)">
          <Film size={24} strokeWidth={1.3} aria-hidden="true" />
          <p>No video clips returned for this category right now.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectReel(item);
              }}
              className="group flex flex-col overflow-hidden rounded-xl border border-(--skyra-border)/70 bg-(--skyra-surface-hover)/18 text-left transition-colors hover:border-(--skyra-border-strong) hover:bg-(--skyra-surface-hover)/38"
            >
              <div className="relative aspect-video w-full overflow-hidden bg-(--skyra-media-bg)">
                <img
                  src={item.thumbUrl}
                  alt={item.title}
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/30 transition-colors group-hover:bg-slate-950/15">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-(--skyra-text-primary)/35 bg-(--skyra-bg-surface)/85 text-(--skyra-text-primary) backdrop-blur-sm">
                    <Play size={16} fill="currentColor" className="translate-x-px" aria-hidden="true" />
                  </span>
                </div>
              </div>
              <div className="p-2.5">
                <p className="line-clamp-1 text-xs font-medium text-(--skyra-text-primary)">{item.title}</p>
                <p className="mt-0.5 truncate text-[11px] text-(--skyra-text-muted)">
                  {item.credit}
                  {item.dateCreated ? ` · ${item.dateCreated}` : ""}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
