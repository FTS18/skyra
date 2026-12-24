import { Download, ExternalLink, Image as ImageIcon, ShieldAlert, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { fetchDailyApod, type ApodPayload } from "../../lib/spaceMediaClient.ts";
import { exportDailySpaceCardPng } from "./exportCard.ts";

export function DailyApodCard() {
  const [apod, setApod] = useState<ApodPayload | null>(null);
  const [apodLoading, setApodLoading] = useState(true);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    setApodLoading(true);
    void fetchDailyApod(ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) setApod(res);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setApodLoading(false);
      });
    return () => {
      ctrl.abort();
    };
  }, []);

  const handleSaveCard = async () => {
    if (!apod || !apod.copyrightFree || apod.mediaType !== "image") return;
    setExporting(true);
    setExportStatus(null);
    const ok = await exportDailySpaceCardPng({
      imageUrl: apod.hdUrl ?? apod.url,
      title: apod.title,
      date: apod.date,
      credit: apod.credit
    });
    setExporting(false);
    setExportStatus(
      ok
        ? "Saved Today in Space card PNG."
        : "Browser blocked cross-origin export — use Open 4K Image instead."
    );
  };

  return (
    <section
      aria-label="Today in Space"
      className="overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-surface-hover)/18"
    >
      {apodLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-5">
          <div className="skyra-skeleton aspect-video w-full md:col-span-3 md:aspect-auto md:min-h-60" />
          <div className="flex flex-col gap-2.5 p-4 md:col-span-2">
            <div className="skyra-skeleton h-3 w-28 rounded" />
            <div className="skyra-skeleton h-5 w-4/5 rounded" />
            <div className="skyra-skeleton h-16 w-full rounded" />
          </div>
        </div>
      ) : apod ? (
        <div className="grid grid-cols-1 md:grid-cols-5">
          <div className="relative bg-(--skyra-media-bg) md:col-span-3">
            {apod.mediaType === "image" ? (
              <img
                src={apod.url}
                alt={apod.title}
                className="h-full max-h-80 w-full object-cover md:max-h-none"
              />
            ) : (
              <div className="flex min-h-56 flex-col items-center justify-center gap-2 p-6 text-center text-xs text-(--skyra-text-muted)">
                <ImageIcon size={24} strokeWidth={1.4} aria-hidden="true" />
                <p>Today&apos;s Astronomy Picture of the Day is a video.</p>
                <a
                  href={apod.sourcePageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-3 py-1.5 font-medium text-(--skyra-accent)"
                >
                  Watch on APOD
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>
            )}
            <span className="absolute top-2.5 left-2.5 rounded-md bg-(--skyra-bg-canvas)/80 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-(--skyra-accent) backdrop-blur-sm">
              {apod.source === "nasa-apod" ? `Today in Space · ${apod.date}` : "Featured Highlight"}
            </span>
          </div>

          <div className="flex flex-col justify-between gap-3 p-4 md:col-span-2">
            <div className="space-y-2">
              <h4 className="text-sm font-semibold leading-snug text-(--skyra-text-primary)">
                {apod.title}
              </h4>
              <p className="line-clamp-5 text-[11px] leading-relaxed text-(--skyra-text-secondary)">
                {apod.explanation}
              </p>
              <div
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-medium ${
                  apod.copyrightFree
                    ? "bg-(--skyra-success-bg) text-(--skyra-success-text)"
                    : "bg-(--skyra-warning-bg) text-(--skyra-warning-text)"
                }`}
              >
                {!apod.copyrightFree && <ShieldAlert size={11} aria-hidden="true" />}
                <span>{apod.copyrightFree ? apod.credit : `${apod.credit} · View only`}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {apod.copyrightFree && apod.mediaType === "image" && (
                <>
                  <button
                    type="button"
                    disabled={exporting}
                    onClick={() => {
                      void handleSaveCard();
                    }}
                    className="skyra-touch-btn inline-flex items-center gap-1.5 rounded-lg bg-(--skyra-accent)/20 px-3 py-1.5 text-[11px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30 disabled:opacity-50"
                  >
                    <Share2 size={12} strokeWidth={1.5} aria-hidden="true" />
                    {exporting ? "Building…" : "Save Card PNG"}
                  </button>
                  <a
                    href={apod.hdUrl ?? apod.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    download
                    className="skyra-touch-btn inline-flex items-center gap-1.5 rounded-lg bg-(--skyra-surface-hover)/45 px-3 py-1.5 text-[11px] font-medium text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)"
                  >
                    <Download size={12} strokeWidth={1.5} aria-hidden="true" />
                    Open 4K Image
                  </a>
                </>
              )}
              <a
                href={apod.sourcePageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)/40 hover:text-(--skyra-text-primary)"
              >
                Source
                <ExternalLink size={11} aria-hidden="true" />
              </a>
            </div>

            {exportStatus && (
              <p role="status" className="text-[11px] text-(--skyra-text-muted)">
                {exportStatus}
              </p>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}
