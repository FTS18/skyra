import { Compass, Contrast, Copy, Flag, Heart, ScanSearch, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import type {
  GalleryPlateView,
  GalleryReportReason,
  GalleryVisibility
} from "../../lib/galleryClient.ts";
import { formatDecDms, formatRaHms } from "../matcher/matcherUtils.ts";
import { AuthorAvatar } from "./GalleryFilterBar.tsx";
import { GalleryNearbyPlatesStrip } from "./GalleryNearbyPlatesStrip.tsx";
import { PlateSurveyCompare } from "./PlateSurveyCompare.tsx";
import { TurnstileChallenge } from "./TurnstileChallenge.tsx";
import { VaultImage } from "./VaultImage.tsx";

const REPORT_REASONS: readonly { readonly id: GalleryReportReason; readonly label: string }[] = [
  { id: "nsfw", label: "NSFW / Explicit" },
  { id: "copyright", label: "Copyright / Ownership" },
  { id: "privacy_pii", label: "Privacy / Personal Info" },
  { id: "spam", label: "Spam / Not Sky Photo" },
  { id: "other", label: "Other" }
];

export interface GalleryPlateDetailProps {
  readonly plate: GalleryPlateView;
  readonly isOwner: boolean;
  readonly isAuthenticated?: boolean;
  readonly canDelete: boolean;
  readonly liked: boolean;
  readonly onBack: () => void;
  readonly onSelectPlate: (plate: GalleryPlateView) => void;
  readonly onFilterByAuthor: (authorName: string) => void;
  readonly onVisibilityChange: (plateId: string, vis: GalleryVisibility) => Promise<void>;
  readonly onToggleLike: (plate: GalleryPlateView) => Promise<void>;
  readonly onReport: (plateId: string, reason: GalleryReportReason, details: string, turnstileToken?: string | null) => Promise<void>;
  readonly onDelete: (plateId: string) => Promise<void>;
  readonly onCopyShareLink: (plate: GalleryPlateView) => void;
  readonly onAnalyze?: (plate: GalleryPlateView) => void;
  readonly onJumpToCoords?: (raHours: number, decDeg: number, fovDeg: number, label: string) => void;
  readonly onBlinkPair?: (plateA: GalleryPlateView, plateB: GalleryPlateView, pool: readonly GalleryPlateView[]) => void;
}

export function GalleryPlateDetail({
  plate,
  isOwner,
  isAuthenticated = false,
  canDelete,
  liked,
  onBack,
  onSelectPlate,
  onFilterByAuthor,
  onVisibilityChange,
  onToggleLike,
  onReport,
  onDelete,
  onCopyShareLink,
  onAnalyze,
  onJumpToCoords,
  onBlinkPair
}: GalleryPlateDetailProps) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<GalleryReportReason>("other");
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const [reportTurnstileToken, setReportTurnstileToken] = useState<string | null>(null);
  const [reportTurnstileReset, setReportTurnstileReset] = useState(0);
  const [compareOpen, setCompareOpen] = useState(false);

  useEffect(() => {
    setConfirmingDelete(false);
    setReportOpen(false);
    setCompareOpen(false);
    setReportReason("other");
    setReportDetails("");
    setReportTurnstileToken(null);
  }, [plate.id]);

  const submitReport = async () => {
    if (!isAuthenticated && !reportTurnstileToken) return;
    setSubmittingReport(true);
    try {
      await onReport(plate.id, reportReason, reportDetails, reportTurnstileToken);
      setReportOpen(false);
      setReportDetails("");
      setReportTurnstileToken(null);
    } catch {
      setReportTurnstileReset((k) => k + 1);
    } finally {
      setSubmittingReport(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="skyra-touch-btn rounded-md bg-(--skyra-surface-hover)/50 px-3 py-1.5 text-[11px] font-medium text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)"
        >
          Back
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          {onAnalyze && (
            <button
              type="button"
              onClick={() => {
                onAnalyze(plate);
              }}
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-success-bg) px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-success-text) hover:brightness-110"
            >
              <ScanSearch size={12} aria-hidden="true" />
              Analyze Plate
            </button>
          )}
          <button
            type="button"
            aria-pressed={compareOpen}
            onClick={() => {
              setCompareOpen((v) => !v);
            }}
            className={`skyra-touch-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors ${
              compareOpen
                ? "bg-(--skyra-accent)/28 text-(--skyra-accent)"
                : "bg-(--skyra-surface-hover)/50 text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)"
            }`}
          >
            <Contrast size={12} aria-hidden="true" />
            {compareOpen ? "Hide Survey" : "Compare Survey"}
          </button>
          {onJumpToCoords && (
            <button
              type="button"
              onClick={() => {
                onJumpToCoords(
                  plate.raDeg / 15,
                  plate.decDeg,
                  Math.max(plate.fovWDeg, plate.fovHDeg),
                  plate.title
                );
              }}
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-accent)/20 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
            >
              <Compass size={12} aria-hidden="true" />
              Jump in 3D
            </button>
          )}
          {isOwner && (
            <div className="flex gap-0.5 rounded-md bg-(--skyra-surface-hover)/40 p-0.5">
              {(["private", "unlisted", "public"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={plate.visibility === v}
                  onClick={() => {
                    void onVisibilityChange(plate.id, v);
                  }}
                  className={`skyra-touch-btn rounded px-2 py-1 text-[11px] capitalize ${
                    plate.visibility === v
                      ? "bg-(--skyra-accent)/25 text-(--skyra-accent)"
                      : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                  }`}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          {(plate.visibility === "public" || (plate.visibility === "unlisted" && plate.shareToken)) && (
            <button
              type="button"
              onClick={() => {
                onCopyShareLink(plate);
              }}
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-accent)/15 px-2.5 py-1.5 text-[11px] text-(--skyra-accent) hover:bg-(--skyra-accent)/25"
            >
              <Copy size={12} aria-hidden="true" />
              {plate.visibility === "unlisted" ? "Copy Unlisted Link" : "Share Link"}
            </button>
          )}
          {plate.visibility === "public" && (
            <button
              type="button"
              onClick={() => {
                void onToggleLike(plate);
              }}
              aria-pressed={liked}
              aria-label={liked ? "Unlike plate" : "Like plate"}
              className={`skyra-touch-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-[11px] tabular-nums transition-colors ${
                liked
                  ? "bg-(--skyra-danger-bg) text-(--skyra-danger-text)"
                  : "bg-(--skyra-surface-hover)/45 text-(--skyra-text-secondary) hover:text-(--skyra-danger-text)"
              }`}
            >
              <Heart size={12} fill={liked ? "currentColor" : "none"} aria-hidden="true" />
              {String(plate.likesCount ?? 0)}
            </button>
          )}
          {!isOwner && (
            <button
              type="button"
              aria-expanded={reportOpen}
              onClick={() => {
                setConfirmingDelete(false);
                setReportOpen((v) => !v);
              }}
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-warning-bg) px-2.5 py-1.5 text-[11px] text-(--skyra-warning-text) hover:brightness-110"
            >
              <Flag size={12} aria-hidden="true" />
              Report
            </button>
          )}
          {canDelete && !confirmingDelete && (
            <button
              type="button"
              onClick={() => {
                setReportOpen(false);
                setConfirmingDelete(true);
              }}
              className="skyra-touch-btn inline-flex items-center gap-1 rounded-md bg-(--skyra-danger-bg) px-2.5 py-1.5 text-[11px] text-(--skyra-danger-text) hover:brightness-110"
            >
              <Trash2 size={12} aria-hidden="true" />
              Delete
            </button>
          )}
          {canDelete && confirmingDelete && (
            <div className="flex items-center gap-1 rounded-md border border-(--skyra-danger-text)/40 bg-(--skyra-danger-bg) px-2 py-1 text-[11px]">
              <span className="text-(--skyra-danger-text)">Remove?</span>
              <button
                type="button"
                onClick={() => {
                  setConfirmingDelete(false);
                }}
                className="skyra-touch-btn rounded px-2 py-0.5 text-(--skyra-text-secondary) hover:bg-(--skyra-surface-hover)/40"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  void onDelete(plate.id);
                }}
                className="skyra-touch-btn rounded bg-(--skyra-danger-text)/20 px-2 py-0.5 font-semibold text-(--skyra-danger-text) hover:bg-(--skyra-danger-text)/30"
              >
                Confirm Delete
              </button>
            </div>
          )}
        </div>
      </div>

      {reportOpen && (
        <div className="flex flex-col gap-2 rounded-xl border border-(--skyra-warning-text)/35 bg-(--skyra-warning-bg) p-3 text-[11px]">
          <div className="font-semibold text-(--skyra-warning-text)">Report Plate for Review</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-(--skyra-text-secondary)">Reason</span>
              <select
                value={reportReason}
                onChange={(e) => {
                  setReportReason(e.target.value as GalleryReportReason);
                }}
                className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/80 px-2 py-1.5 text-[11px] text-(--skyra-text-primary)"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r.id} value={r.id} className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-(--skyra-text-secondary)">Note (optional)</span>
              <input
                type="text"
                maxLength={240}
                value={reportDetails}
                placeholder="Brief details for moderator review"
                onChange={(e) => {
                  setReportDetails(e.target.value);
                }}
                className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/80 px-2 py-1.5 text-[11px] text-(--skyra-text-primary)"
              />
            </label>
          </div>
          {!isAuthenticated && (
            <TurnstileChallenge onToken={setReportTurnstileToken} resetKey={reportTurnstileReset} />
          )}
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                setReportOpen(false);
              }}
              className="skyra-touch-btn rounded-md bg-(--skyra-surface-hover)/40 px-3 py-1 text-(--skyra-text-secondary)"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submittingReport || (!isAuthenticated && !reportTurnstileToken)}
              onClick={() => {
                void submitReport();
              }}
              className="skyra-touch-btn rounded-md bg-(--skyra-warning-text)/25 px-3 py-1 font-semibold text-(--skyra-warning-text) disabled:opacity-50"
            >
              {submittingReport ? "Sending..." : "Submit Report"}
            </button>
          </div>
        </div>
      )}

      {compareOpen ? (
        <PlateSurveyCompare plate={plate} />
      ) : (
        <VaultImage
          mediaPath={plate.displayUrl}
          visibility={plate.visibility}
          alt={plate.title}
          className="max-h-[52dvh] w-full rounded-xl bg-(--skyra-media-bg) object-contain"
        />
      )}

      <div className="grid grid-cols-1 gap-2 rounded-xl bg-(--skyra-surface-hover)/25 p-3 text-xs sm:grid-cols-2">
        <div>
          <div className="text-sm font-semibold text-(--skyra-text-primary)">{plate.title}</div>
          {plate.ownerName && (
            <button
              type="button"
              onClick={() => {
                onFilterByAuthor(plate.ownerName ?? "");
              }}
              className="mt-1 inline-flex items-center gap-1.5 text-left text-[11px] text-(--skyra-accent) hover:underline"
            >
              <AuthorAvatar name={plate.ownerName} />
              <span>By {plate.ownerName}</span>
            </button>
          )}
          {plate.notes && <p className="mt-1.5 text-[11px] text-(--skyra-text-secondary)">{plate.notes}</p>}
          <div className="mt-1.5 text-[11px] uppercase text-(--skyra-text-muted)">
            {plate.visibility} · {plate.license}
            {plate.captureMonth ? ` · ${plate.captureMonth}` : ""}
            {plate.coarseRegion ? ` · ${plate.coarseRegion}` : ""}
          </div>
        </div>
        <div className="text-[11px] tabular-nums text-(--skyra-text-secondary) sm:text-right">
          <div>
            {formatRaHms(plate.raDeg / 15)} · {formatDecDms(plate.decDeg)}
          </div>
          <div>
            {plate.fovWDeg.toFixed(2)}° × {plate.fovHDeg.toFixed(2)}° · {plate.pixelScaleArcsec.toFixed(1)}&quot;/px
          </div>
          <div>
            {String(plate.matchedInliers)} stars · score {Math.round(plate.logOddsScore)} · RMS{" "}
            {plate.residualRmsPx.toFixed(2)}px
          </div>
        </div>
      </div>

      {plate.visibility === "public" && (
        <GalleryNearbyPlatesStrip
          plate={plate}
          onSelectPlate={onSelectPlate}
          {...(onBlinkPair ? { onBlinkPair } : {})}
        />
      )}
    </div>
  );
}
