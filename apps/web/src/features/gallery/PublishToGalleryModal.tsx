import type { PhotoOverlayAnnotations, PlateSolveSolution } from "@skyra/astro-core";
import { Check, Loader2, ShieldCheck, Upload, X } from "lucide-react";
import { useEffect, useState } from "react";
import {
  publishPlateToGallery,
  type GalleryLicense,
  type GalleryPlateView
} from "../../lib/galleryClient.ts";
import { encodeGalleryWebpAssets, type EncodedGalleryAssets } from "./encodeGalleryWebp.ts";

export interface PublishToGalleryModalProps {
  readonly open: boolean;
  readonly photoName: string;
  readonly imageElement: HTMLImageElement | null;
  readonly solution: PlateSolveSolution;
  readonly annotations: PhotoOverlayAnnotations | null;
  readonly publishTicket: string;
  readonly onClose: () => void;
  readonly onPublished?: (plate: GalleryPlateView) => void;
}

export function PublishToGalleryModal({
  open,
  photoName,
  imageElement,
  solution,
  annotations,
  publishTicket,
  onClose,
  onPublished
}: PublishToGalleryModalProps) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [captureMonth, setCaptureMonth] = useState("");
  const [coarseRegion, setCoarseRegion] = useState("");
  const [license, setLicense] = useState<GalleryLicense>("cc-by-4.0");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [assets, setAssets] = useState<EncodedGalleryAssets | null>(null);
  const [encoding, setEncoding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publishedPlate, setPublishedPlate] = useState<GalleryPlateView | null>(null);

  useEffect(() => {
    if (!open || !imageElement) return;
    const defaultTitle =
      annotations?.dsos[0]?.name ||
      photoName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim() ||
      "Solved Sky Plate";
    setTitle(defaultTitle.slice(0, 80));
    setConsentAccepted(false);
    setErrorMsg(null);
    setPublishedPlate(null);
    setEncoding(true);
    let active = true;
    void encodeGalleryWebpAssets(imageElement)
      .then((encoded) => {
        if (active) setAssets(encoded);
      })
      .catch((err: unknown) => {
        if (active) setErrorMsg(err instanceof Error ? err.message : "Could not encode WebP.");
      })
      .finally(() => {
        if (active) setEncoding(false);
      });
    return () => {
      active = false;
    };
  }, [annotations, imageElement, open, photoName]);

  if (!open) return null;

  const dsoTags = Array.from(
    new Set((annotations?.dsos ?? []).slice(0, 8).map((d) => d.name.split("(")[0]?.trim() ?? d.name))
  ).filter((t) => t.length > 0);

  const handleSubmit = async () => {
    if (!assets || !consentAccepted || title.trim().length < 2) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await publishPlateToGallery({
        publishTicket,
        title: title.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(captureMonth.trim() ? { captureMonth: captureMonth.trim() } : {}),
        ...(coarseRegion.trim() ? { coarseRegion: coarseRegion.trim() } : {}),
        license,
        consentAccepted: true,
        dsoTags,
        displayWebpBase64: assets.displayBase64,
        thumbWebpBase64: assets.thumbBase64
      });
      setPublishedPlate(res.plate);
      onPublished?.(res.plate);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Publish failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-gallery-title"
      className="fixed inset-0 z-60 flex items-center justify-center bg-[#020617]/80 p-3 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) p-4 shadow-2xl">
        <div className="flex items-start justify-between gap-2 pb-3">
          <div className="min-w-0 flex-1">
            <h3 id="publish-gallery-title" className="truncate text-sm font-semibold text-(--skyra-text-primary)">
              Publish to Skyra Gallery
            </h3>
            <p className="text-[10.5px] text-(--skyra-text-muted)">
              Opt-in public showcase · EXIF & GPS automatically stripped.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Publish to Gallery"
            className="shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {publishedPlate ? (
            <div className="flex flex-col items-center gap-2.5 rounded-xl bg-emerald-500/10 p-5 text-center">
              <Check size={22} className="text-emerald-300" aria-hidden="true" />
              <div className="text-xs font-semibold text-(--skyra-text-primary)">Published to Skyra Gallery</div>
              <p className="text-[11px] text-(--skyra-text-muted)">
                Delete access token saved in this browser so you can remove your plate anytime from the Gallery.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-1 rounded-lg bg-(--skyra-accent)/20 px-4 py-1.5 text-xs font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
              >
                Done
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[10.5px] text-emerald-200">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck size={13} className="shrink-0" aria-hidden="true" />
                  {encoding
                    ? "Stripping EXIF & encoding WebP..."
                    : assets
                      ? `EXIF stripped · ${String(Math.round(assets.displayBytes / 1024))} KB display + ${String(Math.round(assets.thumbBytes / 1024))} KB thumb`
                      : "Waiting for image..."}
                </span>
                <span className="shrink-0 tabular-nums text-emerald-300/90">
                  {String(solution.matchedInliers)} stars
                </span>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] text-(--skyra-text-muted)">Title</span>
                <input
                  type="text"
                  maxLength={80}
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                  }}
                  className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/70 px-2.5 py-1.5 text-xs text-(--skyra-text-primary)"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-[10.5px] text-(--skyra-text-muted)">Equipment / Exposure Notes (Optional)</span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value);
                  }}
                  placeholder="e.g. 50mm f/1.8, 30×10s stacked"
                  className="resize-none rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/70 px-2.5 py-1.5 text-xs text-(--skyra-text-primary)"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-(--skyra-text-muted)">Month (Optional)</span>
                  <input
                    type="month"
                    value={captureMonth}
                    onChange={(e) => {
                      setCaptureMonth(e.target.value);
                    }}
                    className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/70 px-2 py-1.5 text-[11px] text-(--skyra-text-primary)"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10.5px] text-(--skyra-text-muted)">Region (Optional)</span>
                  <input
                    type="text"
                    maxLength={64}
                    value={coarseRegion}
                    onChange={(e) => {
                      setCoarseRegion(e.target.value);
                    }}
                    placeholder="No GPS — city/state only"
                    className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/70 px-2 py-1.5 text-[11px] text-(--skyra-text-primary)"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="text-(--skyra-text-muted)">Public License</span>
                <div className="flex gap-1 rounded-md bg-(--skyra-bg-canvas)/60 p-0.5">
                  {(["cc-by-4.0", "cc0"] as const).map((lic) => (
                    <button
                      key={lic}
                      type="button"
                      aria-pressed={license === lic}
                      onClick={() => {
                        setLicense(lic);
                      }}
                      className={`rounded px-2 py-0.5 text-[10px] font-medium uppercase ${
                        license === lic
                          ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                          : "text-(--skyra-text-muted)"
                      }`}
                    >
                      {lic}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-(--skyra-bg-canvas)/50 p-2.5 text-[10.5px] leading-relaxed text-(--skyra-text-secondary)">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => {
                    setConsentAccepted(e.target.checked);
                  }}
                  className="mt-0.5 shrink-0 accent-(--skyra-accent)"
                />
                <span>
                  I confirm I own this photo (or have permission to share it). EXIF/GPS metadata will be stripped, and it will be publicly visible under <strong className="uppercase">{license}</strong>.
                </span>
              </label>

              {errorMsg && <p className="text-[11px] text-(--skyra-danger-text)">{errorMsg}</p>}

              <button
                type="button"
                disabled={encoding || submitting || !assets || !consentAccepted || title.trim().length < 2}
                onClick={() => {
                  void handleSubmit();
                }}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-(--skyra-accent)/20 px-3 py-2 text-xs font-semibold text-(--skyra-accent) transition-colors hover:bg-(--skyra-accent)/30 disabled:opacity-45"
              >
                {submitting ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Upload size={13} aria-hidden="true" />}
                {submitting ? "Publishing..." : "Publish Public Plate"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
