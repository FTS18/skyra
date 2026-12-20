import { Compass, Copy, Flag, Globe, HardDrive, Heart, Lock, LogOut, ScanSearch, Search, Trash2, Upload, User, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  isFirebaseAuthConfigured,
  signOutSkyra,
  subscribeAuthState,
  type SkyraAuthUser
} from "../../lib/firebaseAuth.ts";
import {
  deleteGalleryPlate,
  fetchGalleryFeed,
  fetchVaultPlates,
  getGalleryDeleteToken,
  reportGalleryPlate,
  toggleGalleryPlateLike,
  updatePlateVisibility,
  type GalleryPlateView,
  type GalleryReportReason,
  type GallerySortMode,
  type GalleryVisibility
} from "../../lib/galleryClient.ts";
import { formatDecDms, formatRaHms } from "../matcher/matcherUtils.ts";
import type { SolveHistoryEntry } from "../matcher/solveHistory.ts";
import { GalleryLegalModal } from "./GalleryLegalModal.tsx";
import { GalleryNearbyPlatesStrip } from "./GalleryNearbyPlatesStrip.tsx";
import { SignInPanel } from "./SignInPanel.tsx";
import { VaultImage } from "./VaultImage.tsx";

export interface GalleryModalProps {
  readonly open: boolean;
  readonly localHistory?: readonly SolveHistoryEntry[];
  readonly activePhotoName?: string | null;
  readonly activeCanPublish?: boolean;
  readonly onDeleteLocalEntry?: (id: string) => void;
  readonly onAnalyzeLocalEntry?: (entry: SolveHistoryEntry) => void;
  readonly onAnalyzeGalleryPlate?: (plate: GalleryPlateView) => void;
  readonly onBlinkGalleryPair?: (plateA: GalleryPlateView, plateB: GalleryPlateView, pool: readonly GalleryPlateView[]) => void;
  readonly onOpenPublishActive?: () => void;
  readonly onClose: () => void;
  readonly onJumpToCoords?: (raHours: number, decDeg: number, fovDeg: number, label: string) => void;
}

export function GalleryModal({
  open,
  localHistory = [],
  activePhotoName = null,
  activeCanPublish = false,
  onDeleteLocalEntry,
  onAnalyzeLocalEntry,
  onAnalyzeGalleryPlate,
  onBlinkGalleryPair,
  onOpenPublishActive,
  onClose,
  onJumpToCoords
}: GalleryModalProps) {
  const [tab, setTab] = useState<"public" | "vault">("public");
  const [legalOpen, setLegalOpen] = useState(false);
  const [authUser, setAuthUser] = useState<SkyraAuthUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [items, setItems] = useState<readonly GalleryPlateView[]>([]);
  const [loading, setLoading] = useState(false);
  const [available, setAvailable] = useState(true);
  const [sort, setSort] = useState<GallerySortMode>("newest");
  const [dsoQuery, setDsoQuery] = useState("");
  const [authorQuery, setAuthorQuery] = useState("");
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<GalleryPlateView | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => subscribeAuthState(setAuthUser), []);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      if (tab === "vault") {
        if (!authUser) {
          setItems([]);
          setLoading(false);
          return;
        }
        const res = await fetchVaultPlates();
        setAvailable(true);
        setItems(res.items);
      } else {
        const res = await fetchGalleryFeed({ limit: 24, sort, dso: dsoQuery, author: authorQuery });
        setAvailable(res.available);
        setItems(res.items);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load Skyra Gallery.");
    } finally {
      setLoading(false);
    }
  }, [authUser, authorQuery, dsoQuery, sort, tab]);

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setStatusMsg(null);
    void loadFeed();
  }, [open, loadFeed]);

  if (!open) return null;

  const isOwner = (plate: GalleryPlateView): boolean =>
    Boolean(authUser && plate.ownerId && authUser.uid === plate.ownerId);

  const canDelete = (plate: GalleryPlateView): boolean =>
    isOwner(plate) || Boolean(getGalleryDeleteToken(plate.id));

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
    setErrorMsg(null);
    try {
      await deleteGalleryPlate(plateId, token);
      setItems((prev) => prev.filter((p) => p.id !== plateId));
      setSelected(null);
      setStatusMsg("Plate removed.");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const handleVisibilityChange = async (plateId: string, nextVis: GalleryVisibility) => {
    setErrorMsg(null);
    try {
      const updated = await updatePlateVisibility(plateId, nextVis);
      setItems((prev) => prev.map((p) => (p.id === plateId ? updated : p)));
      setSelected(updated);
      setStatusMsg(`Visibility changed to ${nextVis}.`);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to update visibility.");
    }
  };

  const handleToggleLike = async (plate: GalleryPlateView) => {
    const prevLikes = plate.likesCount ?? 0;
    const wasLiked = likedIds.has(plate.id);
    const optimisticCount = Math.max(0, prevLikes + (wasLiked ? -1 : 1));
    const applyPatch = (count: number, liked: boolean) => {
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (liked) next.add(plate.id);
        else next.delete(plate.id);
        return next;
      });
      setItems((prev) => prev.map((p) => (p.id === plate.id ? { ...p, likesCount: count } : p)));
      setSelected((prev) => (prev && prev.id === plate.id ? { ...prev, likesCount: count } : prev));
    };
    applyPatch(optimisticCount, !wasLiked);
    try {
      const res = await toggleGalleryPlateLike(plate.id);
      applyPatch(res.likesCount, res.liked);
    } catch {
      applyPatch(prevLikes, wasLiked);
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
                Skyra Gallery & Vault
              </h3>
              <p className="truncate text-[10.5px] text-(--skyra-text-muted)">
                Verified opt-in plates (EXIF/GPS stripped).
              </p>
            </div>
          </div>

          <div className="order-2 flex shrink-0 items-center gap-1.5 sm:order-3">
            {isFirebaseAuthConfigured() && (
              authUser ? (
                <button
                  type="button"
                  onClick={() => {
                    void signOutSkyra();
                  }}
                  data-tip={`Signed in as ${authUser.displayName ?? authUser.email ?? "User"} — click to sign out`}
                  className="inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/50 px-2 py-1 text-[10.5px] text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
                >
                  <User size={11} aria-hidden="true" />
                  <span className="max-w-20 truncate">{authUser.displayName ?? "Account"}</span>
                  <LogOut size={11} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setAuthOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1 text-[10.5px] font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
                >
                  <User size={11} aria-hidden="true" />
                  Sign In
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => {
                setLegalOpen(true);
              }}
              className="rounded-lg px-2 py-1 text-[10.5px] text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
            >
              Privacy &amp; Terms
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Skyra Gallery"
              className="rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="order-3 flex w-full items-center gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:order-2 sm:w-auto sm:pb-0">
            <div className="flex shrink-0 gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/60 p-0.5">
              <button
                type="button"
                aria-pressed={tab === "public"}
                onClick={() => {
                  setTab("public");
                }}
                className={`rounded-md px-2 py-1 text-[10.5px] font-medium whitespace-nowrap ${
                  tab === "public"
                    ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                    : "text-(--skyra-text-muted)"
                }`}
              >
                Public Gallery
              </button>
              <button
                type="button"
                aria-pressed={tab === "vault"}
                onClick={() => {
                  setTab("vault");
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10.5px] font-medium whitespace-nowrap ${
                  tab === "vault"
                    ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                    : "text-(--skyra-text-muted)"
                }`}
              >
                <Lock size={10} aria-hidden="true" />
                My Vault
              </button>
            </div>
            {tab === "public" && (
              <>
                <label className="relative min-w-28 flex-1 sm:w-40">
                  <Search size={12} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-(--skyra-text-muted)" aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Filter DSO"
                    value={dsoQuery}
                    onChange={(e) => {
                      setDsoQuery(e.target.value);
                    }}
                    className="w-full rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/60 py-1 pr-2 pl-6 text-[11px] text-(--skyra-text-primary)"
                  />
                </label>
                <div className="flex shrink-0 gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/60 p-0.5">
                  {(["newest", "score", "likes"] as const).map((mode) => (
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
                      {mode === "newest" ? "Newest" : mode === "score" ? "Top Score" : "Top Likes"}
                    </button>
                  ))}
                </div>
                {authorQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthorQuery("");
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2 py-1 text-[10px] text-(--skyra-accent)"
                  >
                    By: {authorQuery}
                    <X size={10} aria-hidden="true" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {authOpen && !authUser && (
          <div className="mb-2.5">
            <SignInPanel
              compact
              onSignedIn={() => {
                setAuthOpen(false);
              }}
            />
          </div>
        )}

        {statusMsg && (
          <div className="mb-2 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">{statusMsg}</div>
        )}
        {errorMsg && (
          <div className="mb-2 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[11px] text-rose-200">{errorMsg}</div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-(--skyra-bg-canvas)/45 p-2.5">
          {selected ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelected(null);
                  }}
                  className="rounded-md bg-(--skyra-surface-hover)/50 px-2.5 py-1 text-[11px] text-(--skyra-text-primary)"
                >
                  Back
                </button>
                <div className="flex flex-wrap items-center gap-1.5">
                  {onAnalyzeGalleryPlate && (
                    <button
                      type="button"
                      onClick={() => {
                        onAnalyzeGalleryPlate(selected);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-100 hover:bg-emerald-500/30"
                    >
                      <ScanSearch size={12} aria-hidden="true" />
                      Analyze Plate
                    </button>
                  )}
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
                  {isOwner(selected) && (
                    <div className="flex gap-0.5 rounded-md bg-(--skyra-surface-hover)/40 p-0.5">
                      {(["private", "unlisted", "public"] as const).map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            void handleVisibilityChange(selected.id, v);
                          }}
                          className={`rounded px-2 py-0.5 text-[10px] capitalize ${
                            selected.visibility === v
                              ? "bg-(--skyra-accent)/25 text-(--skyra-accent)"
                              : "text-(--skyra-text-muted)"
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  )}
                  {(selected.visibility === "public" || (selected.visibility === "unlisted" && selected.shareToken)) && (
                    <button
                      type="button"
                      onClick={() => {
                        const base = `${window.location.origin}${window.location.pathname}`;
                        const shareUrl =
                          selected.visibility === "unlisted" && selected.shareToken
                            ? `${base}?plate=${encodeURIComponent(selected.id)}&token=${encodeURIComponent(selected.shareToken)}`
                            : `${base}?plate=${encodeURIComponent(selected.id)}`;
                        void navigator.clipboard.writeText(shareUrl).then(() => {
                          setStatusMsg(
                            selected.visibility === "unlisted"
                              ? "Unlisted share link copied to clipboard."
                              : "Public plate permalink copied to clipboard."
                          );
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-500/25"
                    >
                      <Copy size={11} aria-hidden="true" />
                      {selected.visibility === "unlisted" ? "Copy Unlisted Link" : "Share Link"}
                    </button>
                  )}
                  {selected.visibility === "public" && (
                    <button
                      type="button"
                      onClick={() => {
                        void handleToggleLike(selected);
                      }}
                      aria-pressed={likedIds.has(selected.id)}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] tabular-nums transition-colors ${
                        likedIds.has(selected.id)
                          ? "bg-rose-500/25 text-rose-200"
                          : "bg-(--skyra-surface-hover)/45 text-(--skyra-text-secondary) hover:text-rose-200"
                      }`}
                    >
                      <Heart
                        size={11}
                        fill={likedIds.has(selected.id) ? "currentColor" : "none"}
                        aria-hidden="true"
                      />
                      {String(selected.likesCount ?? 0)}
                    </button>
                  )}
                  {!isOwner(selected) && (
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
                  )}
                  {canDelete(selected) && (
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
              <VaultImage
                mediaPath={selected.displayUrl}
                visibility={selected.visibility}
                alt={selected.title}
                className="max-h-[52dvh] w-full rounded-xl bg-[#050810] object-contain"
              />
              <div className="grid grid-cols-1 gap-2 rounded-xl bg-(--skyra-surface-hover)/25 p-3 text-xs sm:grid-cols-2">
                <div>
                  <div className="text-sm font-semibold text-(--skyra-text-primary)">{selected.title}</div>
                  {selected.ownerName && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthorQuery(selected.ownerName ?? "");
                        setTab("public");
                        setSelected(null);
                      }}
                      className="text-left text-[10.5px] text-(--skyra-accent) hover:underline"
                    >
                      By {selected.ownerName}
                    </button>
                  )}
                  {selected.notes && <p className="mt-1 text-[11px] text-(--skyra-text-secondary)">{selected.notes}</p>}
                  <div className="mt-1 text-[10px] uppercase text-(--skyra-text-muted)">
                    {selected.visibility} · {selected.license}{selected.captureMonth ? ` · ${selected.captureMonth}` : ""}{selected.coarseRegion ? ` · ${selected.coarseRegion}` : ""}
                  </div>
                </div>
                <div className="text-[11px] tabular-nums text-(--skyra-text-secondary) sm:text-right">
                  <div>{formatRaHms(selected.raDeg / 15)} · {formatDecDms(selected.decDeg)}</div>
                  <div>{selected.fovWDeg.toFixed(2)}° × {selected.fovHDeg.toFixed(2)}° · {selected.pixelScaleArcsec.toFixed(1)}&quot;/px</div>
                  <div>{String(selected.matchedInliers)} stars · score {Math.round(selected.logOddsScore)} · RMS {selected.residualRmsPx.toFixed(2)}px</div>
                </div>
              </div>
              {selected.visibility === "public" && (
                <GalleryNearbyPlatesStrip
                  plate={selected}
                  onSelectPlate={(nextPlate) => {
                    setSelected(nextPlate);
                  }}
                  {...(onBlinkGalleryPair
                    ? {
                        onBlinkPair: (plateA, plateB, pool) => {
                          onBlinkGalleryPair(plateA, plateB, pool);
                          onClose();
                        }
                      }
                    : {})}
                />
              )}
            </div>
          ) : tab === "vault" ? (
            <div className="flex flex-col gap-4">
              {activeCanPublish && onOpenPublishActive && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-500/12 px-3 py-2 text-xs">
                  <span className="truncate text-emerald-100">
                    Active solve ready: <strong>{activePhotoName ?? "Current Photo"}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPublishActive();
                    }}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500/25 px-2.5 py-1 text-[11px] font-medium text-emerald-100 hover:bg-emerald-500/35"
                  >
                    <Upload size={12} aria-hidden="true" />
                    Save to Cloud Vault / Publish
                  </button>
                </div>
              )}

              <div>
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
                  <span className="flex items-center gap-1.5">
                    <Lock size={12} aria-hidden="true" />
                    Cloud Vault ({authUser ? String(items.length) : "Sign in to sync"})
                  </span>
                </div>
                {!authUser ? (
                  <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
                    <p className="mb-2 text-[11px] text-(--skyra-text-muted)">
                      Sign in to sync Private & Unlisted plates across devices and manage your Public Gallery uploads:
                    </p>
                    <SignInPanel compact />
                  </div>
                ) : loading ? (
                  <div className="py-6 text-center text-xs text-(--skyra-text-muted)">Loading Cloud Vault...</div>
                ) : items.length === 0 ? (
                  <div className="rounded-xl bg-(--skyra-surface-hover)/20 py-6 text-center text-xs text-(--skyra-text-muted)">
                    No Cloud Vault plates yet. Solve a photo and click <strong>Save to Vault / Publish</strong>.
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
                        <VaultImage
                          mediaPath={plate.thumbUrl}
                          visibility={plate.visibility}
                          alt={plate.title}
                          className="h-36 w-full bg-[#050810] object-cover"
                        />
                        <div className="p-2">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-xs font-medium text-(--skyra-text-primary)">{plate.title}</span>
                            <span className="shrink-0 rounded bg-(--skyra-bg-canvas)/70 px-1.5 py-0.5 text-[9px] uppercase text-(--skyra-text-muted)">
                              {plate.visibility}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[10px] tabular-nums text-(--skyra-text-muted)">
                            {formatRaHms(plate.raDeg / 15)} · {plate.fovWDeg.toFixed(1)}°×{plate.fovHDeg.toFixed(1)}° · {String(plate.matchedInliers)} stars
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
                  <HardDrive size={12} aria-hidden="true" />
                  Saved Locally on This Device ({String(localHistory.length)})
                </div>
                {localHistory.length === 0 ? (
                  <div className="rounded-xl bg-(--skyra-surface-hover)/20 py-6 text-center text-xs text-(--skyra-text-muted)">
                    No offline local solves saved yet on this device.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {localHistory.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex flex-col overflow-hidden rounded-xl bg-(--skyra-surface-hover)/25 text-left transition-colors hover:bg-(--skyra-surface-hover)/40"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onAnalyzeLocalEntry?.(entry);
                            onClose();
                          }}
                          className="text-left"
                        >
                          {entry.thumbnailUrl ? (
                            <img
                              src={entry.thumbnailUrl}
                              alt={entry.photoName}
                              loading="lazy"
                              className="h-32 w-full bg-[#050810] object-cover"
                            />
                          ) : (
                            <div className="flex h-32 w-full items-center justify-center bg-[#050810] text-[11px] text-(--skyra-text-muted)">
                              FITS Plate
                            </div>
                          )}
                        </button>
                        <div className="flex flex-1 flex-col justify-between gap-1.5 p-2">
                          <button
                            type="button"
                            onClick={() => {
                              onAnalyzeLocalEntry?.(entry);
                              onClose();
                            }}
                            className="text-left"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-xs font-medium text-(--skyra-text-primary)">{entry.photoName}</span>
                              <span className="shrink-0 rounded bg-(--skyra-bg-canvas)/70 px-1.5 py-0.5 text-[9px] uppercase text-(--skyra-text-muted)">
                                Local
                              </span>
                            </div>
                            <div className="mt-0.5 text-[10px] tabular-nums text-(--skyra-text-muted)">
                              {formatRaHms(entry.centerRaHours)} · {formatDecDms(entry.centerDecDeg)} · {entry.fovWidthDeg.toFixed(1)}°
                            </div>
                          </button>
                          <div className="flex items-center justify-end gap-1 pt-0.5">
                            {onAnalyzeLocalEntry && (
                              <button
                                type="button"
                                onClick={() => {
                                  onAnalyzeLocalEntry(entry);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-100 hover:bg-emerald-500/30"
                              >
                                <ScanSearch size={10} aria-hidden="true" />
                                Analyze
                              </button>
                            )}
                            {onJumpToCoords && (
                              <button
                                type="button"
                                onClick={() => {
                                  onJumpToCoords(entry.centerRaHours, entry.centerDecDeg, Math.max(entry.fovWidthDeg, entry.fovHeightDeg), entry.photoName);
                                  onClose();
                                }}
                                className="inline-flex items-center gap-1 rounded bg-(--skyra-accent)/20 px-2 py-0.5 text-[10px] text-(--skyra-accent)"
                              >
                                <Compass size={10} aria-hidden="true" />
                                Jump
                              </button>
                            )}
                            {onDeleteLocalEntry && (
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteLocalEntry(entry.id);
                                }}
                                className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-[10px] text-rose-200 hover:bg-rose-500/25"
                              >
                                <Trash2 size={10} aria-hidden="true" />
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : loading ? (
            <div className="py-16 text-center text-xs text-(--skyra-text-muted)">Loading plates...</div>
          ) : !available ? (
            <div className="py-16 text-center text-xs text-(--skyra-text-muted)">
              Gallery backend is offline or unconfigured.
            </div>
          ) : items.length === 0 ? (
            <div className="py-16 text-center text-xs text-(--skyra-text-muted)">
              No public plates published yet.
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
                  <VaultImage
                    mediaPath={plate.thumbUrl}
                    visibility={plate.visibility}
                    alt={plate.title}
                    className="h-36 w-full bg-[#050810] object-cover"
                  />
                  <div className="p-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="truncate text-xs font-medium text-(--skyra-text-primary)">{plate.title}</span>
                      {(plate.likesCount ?? 0) > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] tabular-nums text-rose-300">
                          <Heart size={9} fill="currentColor" aria-hidden="true" />
                          {String(plate.likesCount)}
                        </span>
                      )}
                    </div>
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
      <GalleryLegalModal
        open={legalOpen}
        onClose={() => {
          setLegalOpen(false);
        }}
      />
    </div>
  );
}
