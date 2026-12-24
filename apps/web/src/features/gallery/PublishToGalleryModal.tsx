import type { PhotoOverlayAnnotations, PlateSolveSolution, StarExtractionResult } from "@skyra/astro-core";
import { Check, EyeOff, Globe, Loader2, Lock, ShieldCheck, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus.ts";
import { requestCloudPlateSolve } from "../../lib/cloudSolveClient.ts";
import { subscribeAuthState, type SkyraAuthUser } from "../../lib/firebaseAuth.ts";
import {
  publishPlateToGallery,
  type GalleryLicense,
  type GalleryPlateView,
  type GalleryVisibility
} from "../../lib/galleryClient.ts";
import { encodeGalleryWebpAssets, type EncodedGalleryAssets } from "./encodeGalleryWebp.ts";
import { GalleryLegalModal } from "./GalleryLegalModal.tsx";
import { SignInPanel } from "./SignInPanel.tsx";
import { TurnstileChallenge } from "./TurnstileChallenge.tsx";

export interface PublishToGalleryModalProps {
  readonly open: boolean;
  readonly photoName: string;
  readonly imageElement: HTMLImageElement | null;
  readonly width: number;
  readonly height: number;
  readonly extraction: StarExtractionResult | null;
  readonly solution: PlateSolveSolution;
  readonly annotations: PhotoOverlayAnnotations | null;
  readonly publishTicket: string | null;
  readonly onClose: () => void;
  readonly onPublished?: (plate: GalleryPlateView) => void;
}

export function PublishToGalleryModal({
  open,
  photoName,
  imageElement,
  width,
  height,
  extraction,
  solution,
  annotations,
  publishTicket,
  onClose,
  onPublished
}: PublishToGalleryModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [captureMonth, setCaptureMonth] = useState("");
  const [coarseRegion, setCoarseRegion] = useState("");
  const [visibility, setVisibility] = useState<GalleryVisibility>("public");
  const [license, setLicense] = useState<GalleryLicense>("cc-by-4.0");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [authUser, setAuthUser] = useState<SkyraAuthUser | null>(null);
  const [assets, setAssets] = useState<EncodedGalleryAssets | null>(null);
  const [encoding, setEncoding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publishedPlate, setPublishedPlate] = useState<GalleryPlateView | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  useDialogFocus(open, dialogRef, onClose);

  useEffect(() => subscribeAuthState(setAuthUser), []);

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

  const needsAuth = visibility !== "public" && !authUser;
  const needsTurnstile = !authUser && !turnstileToken;

  const handleSubmit = async () => {
    if (!assets || !consentAccepted || title.trim().length < 2 || needsAuth || needsTurnstile) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      let ticket = publishTicket;
      if (extraction && extraction.stars.length >= 12) {
        const verified = await requestCloudPlateSolve({
          width: width || solution.projection.width,
          height: height || solution.projection.height,
          stars: extraction.stars,
          hintedVerticalFovDeg: solution.fovHeightDeg,
          fovHintSource: "manual",
          parityMode: solution.parity === -1 ? "mirrored" : "normal",
          useDeepIndex: solution.fovHeightDeg <= 3.8,
          imageSha256: assets.displaySha256
        });
        if (!verified.publishTicket) {
          throw new Error("Could not mint cloud verification ticket for this solve.");
        }
        ticket = verified.publishTicket;
      } else if (!ticket) {
        throw new Error("Need at least 12 extracted stars to verify plate ticket.");
      }
      const transients = (solution.unmatchedTransients ?? []).slice(0, 40).map((t) => ({
        raHours: Number(t.raHours.toFixed(6)),
        decDeg: Number(t.decDeg.toFixed(5)),
        snr: Number(t.snr.toFixed(1)),
        flux: Math.round(t.flux),
        ...(typeof t.estimatedMag === "number" ? { estimatedMag: Number(t.estimatedMag.toFixed(2)) } : {}),
        ...(typeof t.estimatedMagErr === "number" ? { estimatedMagErr: Number(t.estimatedMagErr.toFixed(2)) } : {})
      }));
      const res = await publishPlateToGallery({
        publishTicket: ticket,
        visibility,
        title: title.trim(),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(captureMonth.trim() ? { captureMonth: captureMonth.trim() } : {}),
        ...(coarseRegion.trim() ? { coarseRegion: coarseRegion.trim() } : {}),
        license,
        consentAccepted: true,
        dsoTags,
        ...(turnstileToken ? { turnstileToken } : {}),
        displayWebpBase64: assets.displayBase64,
        thumbWebpBase64: assets.thumbBase64,
        ...(transients.length > 0 ? { unmatchedTransients: transients } : {})
      });
      setPublishedPlate(res.plate);
      onPublished?.(res.plate);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Publish failed.");
      setTurnstileResetKey((k) => k + 1);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="publish-gallery-title"
      className="fixed inset-0 z-60 flex items-center justify-center bg-(--skyra-overlay-backdrop) p-3 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) p-4 shadow-2xl focus:outline-none"
      >
        <div className="flex items-start justify-between gap-2 pb-3">
          <div className="min-w-0 flex-1">
            <h3 id="publish-gallery-title" className="truncate text-sm font-semibold text-(--skyra-text-primary)">
              Publish to Skyra Gallery
            </h3>
            <p className="text-[11px] text-(--skyra-text-muted)">
              Opt-in public showcase · EXIF &amp; GPS automatically stripped.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Publish to Gallery"
            className="skyra-touch-btn shrink-0 rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {publishedPlate ? (
            <div className="flex flex-col items-center gap-2.5 rounded-xl bg-(--skyra-success-bg) p-5 text-center">
              <Check size={22} className="text-(--skyra-success-text)" aria-hidden="true" />
              <div className="text-xs font-semibold text-(--skyra-text-primary)">Published to Skyra Gallery</div>
              <p className="text-[11px] text-(--skyra-text-muted)">
                Delete access token saved in this browser so you can remove your plate anytime from the Gallery.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="skyra-touch-btn mt-1 rounded-lg bg-(--skyra-accent)/20 px-4 py-1.5 text-xs font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
              >
                Done
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-lg bg-(--skyra-success-bg) px-2.5 py-1.5 text-[11px] text-(--skyra-success-text)">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck size={13} className="shrink-0" aria-hidden="true" />
                  {encoding
                    ? "Stripping EXIF & encoding WebP..."
                    : assets
                      ? `EXIF stripped · ${String(Math.round(assets.displayBytes / 1024))} KB display + ${String(Math.round(assets.thumbBytes / 1024))} KB thumb`
                      : "Waiting for image..."}
                </span>
                <span className="shrink-0 tabular-nums opacity-90">
                  {String(solution.matchedInliers)} stars
                </span>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-[11px] text-(--skyra-text-muted)">Title</span>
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
                <span className="text-[11px] text-(--skyra-text-muted)">Equipment / Exposure Notes (Optional)</span>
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
                  <span className="text-[11px] text-(--skyra-text-muted)">Month (Optional)</span>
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
                  <span className="text-[11px] text-(--skyra-text-muted)">Region (Optional)</span>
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

              <div className="flex flex-col gap-1 text-[11px]">
                <span className="text-(--skyra-text-muted)">Visibility</span>
                <div className="grid grid-cols-3 gap-1 rounded-lg bg-(--skyra-bg-canvas)/60 p-1">
                  {(
                    [
                      { id: "public", label: "Public", Icon: Globe },
                      { id: "unlisted", label: "Unlisted", Icon: EyeOff },
                      { id: "private", label: "Private", Icon: Lock }
                    ] as const
                  ).map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={visibility === id}
                      onClick={() => {
                        setVisibility(id);
                      }}
                      className={`skyra-touch-btn inline-flex items-center justify-center gap-1 rounded-md py-1 text-[11px] font-medium transition-colors ${
                        visibility === id
                          ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                          : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                      }`}
                    >
                      <Icon size={11} aria-hidden="true" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {needsAuth && (
                <div className="flex flex-col gap-1.5">
                  <p className="text-[11px] text-(--skyra-warning-text)">
                    Sign in to save {visibility} plates to your personal Sky Vault:
                  </p>
                  <SignInPanel compact />
                </div>
              )}

              {visibility === "public" && (
                <div className="flex items-center justify-between gap-2 text-[11px]">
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
                        className={`skyra-touch-btn rounded px-2 py-0.5 text-[11px] font-medium uppercase ${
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
              )}

              <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-(--skyra-bg-canvas)/50 p-2.5 text-[11px] leading-relaxed text-(--skyra-text-secondary)">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => {
                    setConsentAccepted(e.target.checked);
                  }}
                  className="mt-0.5 shrink-0 accent-(--skyra-accent)"
                />
                <span>
                  {visibility === "public"
                    ? `I confirm I own this photo (or have permission to share it). EXIF/GPS metadata will be stripped, and it will be publicly visible under ${license.toUpperCase()}.`
                    : `I confirm I own this photo. EXIF/GPS metadata will be stripped and saved to my ${visibility} Sky Vault.`}
                </span>
              </label>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setLegalOpen(true);
                  }}
                  className="text-[11px] text-(--skyra-text-muted) underline hover:text-(--skyra-text-primary)"
                >
                  Privacy, EXIF Stripping &amp; Content Terms
                </button>
              </div>

              {!authUser && (
                <TurnstileChallenge onToken={setTurnstileToken} resetKey={turnstileResetKey} />
              )}

              {errorMsg && <p className="text-[11px] text-(--skyra-danger-text)">{errorMsg}</p>}

              <button
                type="button"
                disabled={encoding || submitting || !assets || !consentAccepted || needsAuth || needsTurnstile || title.trim().length < 2}
                onClick={() => {
                  void handleSubmit();
                }}
                className="skyra-touch-btn inline-flex items-center justify-center gap-1.5 rounded-lg bg-(--skyra-accent)/20 px-3 py-2 text-xs font-semibold text-(--skyra-accent) transition-colors hover:bg-(--skyra-accent)/30 disabled:opacity-45"
              >
                {submitting ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Upload size={13} aria-hidden="true" />}
                {submitting
                  ? "Saving..."
                  : visibility === "public"
                    ? "Publish Public Plate"
                    : visibility === "unlisted"
                      ? "Save Unlisted Plate"
                      : "Save to Private Vault"}
              </button>
            </div>
          )}
        </div>
      </div>
      <GalleryLegalModal
        open={legalOpen}
        onClose={() => {
          setLegalOpen(false);
        }}
      />
    </div>
  );
}
