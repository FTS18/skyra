import { Compass, Flag, Globe, Search, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  deleteGalleryPlate,
  fetchGalleryFeed,
  getGalleryDeleteToken,
  reportGalleryPlate,
  resolveGalleryMediaUrl,
  type GalleryPlateView,
  type GalleryReportReason,
  type GallerySortMode
} from "../../lib/galleryClient.ts";
import { formatDecDms, formatRaHms } from "../matcher/matcherUtils.ts";

export interface GalleryModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onJumpToCoords?: (raHours: number, decDeg: number, fovDeg: number, label: string) => void;
}

export function GalleryModal({ open, onClose, onJumpToCoords }: GalleryModalProps) {
  const [items, setItems] = useState<readonly GalleryPlateView[]>([]);
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState(true);
  const [sort, setSort] = useState<GallerySortMode>("newest");
  const [dsoQuery, setDsoQuery] = useState("");
  const [selected, setSelected] = useState<GalleryPlateView | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadFeed = useCallback(async (nextSort: GallerySortMode, nextDso: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchGalleryFeed({ limit: 24, sort: nextSort, dso: nextDso });
      setAvailable(res.available);
      setItems(res.items);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load Skyra Gallery.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setStatusMsg(null);
    void loadFeed(sort, dsoQuery);
  }, [open, sort, loadFeed, dsoQuery]);

  if (!open) return null;

  const handleReport = async (plateId: string, reason: GalleryReportReason) => {
    setErrorMsg(null);
    try {
      const res = await reportGalleryPlate(plateId, reason);
      setStatusMsg(res.autoHidden ? "Reported and temporarily hidden pending review." : "Report submitted.");
      if (res.autoHidden) {
        setItems((prev) => prev.filter((p) => p.id !== plateId));
        setSelected(null);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Report failed.");
    }
  };

  const handleDelete = async (plateId: string) => {
    const token = getGalleryDeleteToken(plateId);
    if (!token) return;
    setErrorMsg(null);
    try {
      await deleteGalleryPlate(plateId, token);
      setItems((prev) => prev.filter((p) => p.id !== plateId));
      setSelected(null);
      setStatusMsg("Plate removed from Skyra Gallery.");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="skyra-gallery-title"
      className="fixed inset-0 z-60 flex items-center justify-center bg-[#020617]/80 p-2 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-[90dvh] max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) p-3 shadow-2xl sm:p-4">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 pb-3">
          <div className="order-1 flex min-w-0 flex-1 items-center gap-2">
            <Globe size={16} strokeWidth={1.6} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <h3 id="skyra-gallery-title" className="truncate text-sm font-semibold text-(--skyra-text-primary)">
                Skyra Gallery
              </h3>
              <p className="truncate text-[10.5px] text-(--skyra-text-muted)">
                Verified opt-in community plates (EXIF/GPS stripped).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Skyra Gallery"
            className="order-2 shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) sm:order-3"
          >
            <X size={15} aria-hidden="true" />
          </button>
          <div className="order-3 flex w-full items-center gap-1.5 sm:order-2 sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-44">
              <Search size={12} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-(--skyra-text-muted)" aria-hidden="true" />
              <input
                type="search"
                placeholder="Filter DSO (e.g. M 42)"
                value={dsoQuery}
                onChange={(e) => {
                  setDsoQuery(e.target.value);
                }}
                className="w-full rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/60 py-1 pr-2 pl-6 text-[11px] text-(--skyra-text-primary)"
              />
            </label>
            <div className="flex shrink-0 gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/60 p-0.5">
              {(["newest", "score"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={sort === mode}
                  onClick={() => {
                    setSort(mode);
                  }}
                  className={`rounded-md px-2 py-1 text-[10px] font-medium whitespace-nowrap ${
                    sort === mode
                      ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                      : "text-(--skyra-text-muted)"
                  }`}
                >
                  {mode === "newest" ? "Newest" : "Top Score"}
                </button>
              ))}
            </div>
          </div>
        </div>

        {statusMsg && (
          <div className="mb-2 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">{statusMsg}</div>
        )}
        {errorMsg && (
          <div className="mb-2 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-200">{errorMsg}</div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-(--skyra-bg-canvas)/45 p-2.5">
          {selected ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                  }}
                  className="rounded-md bg-(--skyra-surface-hover)/50 px-2.5 py-1 text-[11px] text-(--skyra-text-primary)"
                >
                  Back to Gallery
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onJumpToCoords && (
                    <button
                      type="button"
                      onClick={() => {
                        onJumpToCoords(selected.raDeg / 15, selected.decDeg, Math.max(selected.fovWDeg, selected.fovHDeg), selected.title);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-(--skyra-accent)/20 px-2.5 py-1 text-[11px] font-medium text-(--skyra-accent)"
                    >
                      <Compass size={12} aria-hidden="true" />
                      Jump in 3D
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void handleReport(selected.id, "other");
                    }}
                    className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/25"
                  >
                    <Flag size={11} aria-hidden="true" />
                    Report
                  </button>
                  {getGalleryDeleteToken(selected.id) && (
                    <button
                      type="button"
                      onClick={() => {
                        void handleDelete(selected.id);
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-rose-500/15 px-2.5 py-1 text-[11px] text-rose-200 hover:bg-rose-500/25"
                    >
                      <Trash2 size={11} aria-hidden="true" />
                      Delete
                    </button>
                  )}
                </div>
              </div>
              <img
                src={resolveGalleryMediaUrl(selected.displayUrl)}
                alt={selected.title}
                className="max-h-[52dvh] w-full rounded-xl bg-[#050810] object-contain"
              />
              <div className="grid grid-cols-1 gap-2 rounded-xl bg-(--skyra-surface-hover)/25 p-3 text-xs sm:grid-cols-2">
                <div>
                  <div className="text-sm font-semibold text-(--skyra-text-primary)">{selected.title}</div>
                  {selected.notes && <p className="mt-1 text-[11px] text-(--skyra-text-secondary)">{selected.notes}</p>}
                  <div className="mt-1 text-[10px] uppercase text-(--skyra-text-muted)">
                    {selected.license}{selected.captureMonth ? ` · ${selected.captureMonth}` : ""}{selected.coarseRegion ? ` · ${selected.coarseRegion}` : ""}
                  </div>
                </div>
                <div className="text-[11px] tabular-nums text-(--skyra-text-secondary) sm:text-right">
                  <div>{formatRaHms(selected.raDeg / 15)} · {formatDecDms(selected.decDeg)}</div>
                  <div>{selected.fovWDeg.toFixed(2)}° × {selected.fovHDeg.toFixed(2)}° · {selected.pixelScaleArcsec.toFixed(1)}&quot;/px</div>
                  <div>{String(selected.matchedInliers)} stars · score {Math.round(selected.logOddsScore)} · RMS {selected.residualRmsPx.toFixed(2)}px</div>
                </div>
              </div>
            </div>
          ) : loading ? (
            <div className="py-16 text-center text-xs text-(--skyra-text-muted)">Loading gallery plates...</div>
          ) : !available ? (
            <div className="py-16 text-center text-xs text-(--skyra-text-muted)">
              Gallery backend is ready — bind a Cloudflare D1 database (<code className="rounded bg-(--skyra-surface-hover)/50 px-1">GALLERY_DB</code>) to start accepting public opt-in plates.
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center text-xs text-(--skyra-text-muted)">
              No public plates published yet. Solve a sky photo and click <strong className="text-(--skyra-text-primary)">Publish to Gallery</strong>!
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((plate) => (
                <button
                  key={plate.id}
                  type="button"
                  onClick={() => {
                    setSelected(plate);
                  }}
                  className="group flex flex-col overflow-hidden rounded-xl bg-(--skyra-surface-hover)/25 text-left transition-colors hover:bg-(--skyra-surface-hover)/45"
                >
                  <img
                    src={resolveGalleryMediaUrl(plate.thumbUrl)}
                    alt={plate.title}
                    loading="lazy"
                    className="h-36 w-full bg-[#050810] object-cover"
                  />
                  <div className="p-2">
                    <div className="truncate text-xs font-medium text-(--skyra-text-primary)">{plate.title}</div>
                    <div className="mt-0.5 text-[10px] tabular-nums text-(--skyra-text-muted)">
                      {formatRaHms(plate.raDeg / 15)} · {plate.fovWDeg.toFixed(1)}°×{plate.fovHDeg.toFixed(1)}° · {String(plate.matchedInliers)} stars
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
