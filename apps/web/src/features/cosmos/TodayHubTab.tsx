import { useEffect, useState } from "react";
import { searchSpaceMedia, type SpaceMediaItem } from "../../lib/spaceMediaClient.ts";
import { WALLPAPER_CATEGORIES } from "./cosmosCatalog.ts";
import { DailyApodCard } from "./DailyApodCard.tsx";

export interface TodayHubTabProps {
  readonly onSelectMedia: (item: SpaceMediaItem) => void;
}

export function TodayHubTab({ onSelectMedia }: TodayHubTabProps) {
  const [categoryId, setCategoryId] = useState(WALLPAPER_CATEGORIES[0]?.id ?? "featured");
  const [wallpapers, setWallpapers] = useState<readonly SpaceMediaItem[]>([]);
  const [wallpapersLoading, setWallpapersLoading] = useState(true);

  useEffect(() => {
    const activeCat =
      WALLPAPER_CATEGORIES.find((c) => c.id === categoryId) ?? WALLPAPER_CATEGORIES[0];
    if (!activeCat) return;
    const ctrl = new AbortController();
    setWallpapersLoading(true);
    void searchSpaceMedia(activeCat.query, "image", 9, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setWallpapers(res);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setWallpapersLoading(false);
      });
    return () => {
      ctrl.abort();
    };
  }, [categoryId]);

  return (
    <div className="flex flex-col gap-5">
      <DailyApodCard />

      <section aria-label="4K Space Wallpapers" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-semibold uppercase tracking-wider text-(--skyra-text-primary)">
              4K Space Wallpapers
            </h4>
            <p className="text-[11px] text-(--skyra-text-muted)">
              Public-domain NASA highlights. Tap any frame to preview or open original resolution.
            </p>
          </div>

          <div className="skyra-scroll-x flex max-w-full items-center gap-1">
            {WALLPAPER_CATEGORIES.map((cat) => {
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

        {wallpapersLoading ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="overflow-hidden rounded-xl bg-(--skyra-surface-hover)/20">
                <div className="skyra-skeleton h-36 w-full" />
                <div className="p-2.5">
                  <div className="skyra-skeleton h-3.5 w-3/4 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : wallpapers.length === 0 ? (
          <div className="rounded-xl bg-(--skyra-surface-hover)/20 py-10 text-center text-xs text-(--skyra-text-muted)">
            Unable to load wallpapers right now. Please try another category or retry later.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {wallpapers.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectMedia(item);
                }}
                className="group flex flex-col overflow-hidden rounded-xl border border-(--skyra-border)/70 bg-(--skyra-surface-hover)/18 text-left transition-colors hover:border-(--skyra-border-strong) hover:bg-(--skyra-surface-hover)/38"
              >
                <div className="relative h-36 w-full overflow-hidden bg-(--skyra-media-bg)">
                  <img
                    src={item.thumbUrl}
                    alt={item.title}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-2.5">
                  <p className="truncate text-xs font-medium text-(--skyra-text-primary)">{item.title}</p>
                  <p className="mt-0.5 truncate text-[11px] text-(--skyra-text-muted)">
                    {item.credit}
                    {item.dateCreated ? ` · ${item.dateCreated}` : ""}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
