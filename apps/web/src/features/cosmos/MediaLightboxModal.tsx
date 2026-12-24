import { Download, ExternalLink, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus.ts";
import {
  fetchSpaceAssetUrls,
  type SpaceAssetUrls,
  type SpaceMediaItem
} from "../../lib/spaceMediaClient.ts";

export interface MediaLightboxModalProps {
  readonly item: SpaceMediaItem | null;
  readonly onClose: () => void;
}

export function MediaLightboxModal({ item, onClose }: MediaLightboxModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [assets, setAssets] = useState<SpaceAssetUrls | null>(null);
  const [loading, setLoading] = useState(false);

  useDialogFocus(Boolean(item), dialogRef, onClose);

  useEffect(() => {
    if (!item) {
      setAssets(null);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    void fetchSpaceAssetUrls(item.nasaId, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setAssets(res);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => {
      ctrl.abort();
    };
  }, [item]);

  if (!item) return null;

  const displayImage = assets?.imageUrl ?? item.thumbUrl;
  const downloadHref =
    item.mediaType === "video"
      ? (assets?.videoHdUrl ?? assets?.videoUrl)
      : (assets?.originalImageUrl ?? assets?.imageUrl ?? item.thumbUrl);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
      className="fixed inset-0 z-70 flex items-center justify-center bg-(--skyra-overlay-backdrop) p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) shadow-2xl focus:outline-none"
      >
        <div className="flex items-start justify-between gap-3 border-b border-(--skyra-border) px-4 py-3">
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold text-(--skyra-text-primary)">{item.title}</h3>
            <p className="mt-0.5 text-[11px] text-(--skyra-text-muted)">
              {item.credit}
              {item.dateCreated ? ` · ${item.dateCreated}` : ""}
              {" · Public Domain"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close media viewer"
            className="skyra-touch-btn shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="relative flex min-h-60 flex-1 items-center justify-center overflow-hidden bg-(--skyra-media-bg)">
          {item.mediaType === "video" ? (
            loading ? (
              <div className="flex flex-col items-center gap-2 py-16 text-xs text-(--skyra-text-muted)">
                <Loader2 size={20} className="animate-spin text-(--skyra-accent)" aria-hidden="true" />
                <span>Resolving video stream…</span>
              </div>
            ) : assets?.videoUrl ? (
              <video
                src={assets.videoUrl}
                poster={assets.posterUrl ?? item.thumbUrl}
                controls
                playsInline
                preload="metadata"
                className="max-h-[58dvh] w-full bg-(--skyra-media-bg)"
              />
            ) : (
              <div className="px-6 py-12 text-center text-xs text-(--skyra-text-muted)">
                Direct MP4 stream unavailable. Open the source page on NASA Images.
              </div>
            )
          ) : (
            <img
              src={displayImage}
              alt={item.title}
              className="max-h-[58dvh] w-full object-contain"
            />
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-(--skyra-border) px-4 py-3 sm:flex-row sm:items-end sm:justify-between">
          <p className="line-clamp-3 min-w-0 flex-1 text-[11px] leading-relaxed text-(--skyra-text-secondary)">
            {item.description || "Public-domain space imagery from the NASA Image and Video Library."}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <a
              href={`https://images.nasa.gov/details/${encodeURIComponent(item.nasaId)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/45 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
            >
              <ExternalLink size={12} aria-hidden="true" />
              NASA Source
            </a>
            {downloadHref && (
              <a
                href={downloadHref}
                target="_blank"
                rel="noopener noreferrer"
                download
                className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
              >
                <Download size={12} aria-hidden="true" />
                {item.mediaType === "video" ? "Open HD MP4" : "Open 4K / Orig"}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
