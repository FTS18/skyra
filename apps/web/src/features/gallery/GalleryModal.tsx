import { Compass, Globe, HardDrive, Heart, Lock, LogOut, ScanSearch, Sparkles, Trash2, Upload, User, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDialogFocus } from "../../hooks/useDialogFocus.ts";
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
import { AllSkyCoverageTab } from "./AllSkyCoverageTab.tsx";
import {
  AuthorAvatar,
  GalleryFilterBar,
  matchesFovFilter,
  type GalleryFovFilter,
  type GalleryTab
} from "./GalleryFilterBar.tsx";
import { GalleryLegalModal } from "./GalleryLegalModal.tsx";
import { GalleryPlateDetail } from "./GalleryPlateDetail.tsx";
import { SignInPanel } from "./SignInPanel.tsx";
import { VaultImage } from "./VaultImage.tsx";

const GALLERY_PAGE_SIZE = 24;
const SKELETON_COUNT = 6;

export interface GalleryModalProps {
  readonly open: boolean;
  readonly initialTab?: GalleryTab;
  readonly localHistory?: readonly SolveHistoryEntry[];
  readonly activePhotoName?: string | null;
  readonly activeCanPublish?: boolean;
  readonly onDeleteLocalEntry?: (id: string) => void;
  readonly onAnalyzeLocalEntry?: (entry: SolveHistoryEntry) => void;
  readonly onAnalyzeGalleryPlate?: (plate: GalleryPlateView) => void;
  readonly onBlinkGalleryPair?: (plateA: GalleryPlateView, plateB: GalleryPlateView, pool: readonly GalleryPlateView[]) => void;
  readonly onOpenPublishActive?: () => void;
  readonly onOpenCosmos?: () => void;
  readonly onClose: () => void;
  readonly onJumpToCoords?: (raHours: number, decDeg: number, fovDeg: number, label: string) => void;
}

function PlateSkeletonGrid() {
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading plates">
      {Array.from({ length: SKELETON_COUNT }, (_, idx) => (
        <div key={idx} className="flex flex-col overflow-hidden rounded-xl bg-(--skyra-surface-hover)/20">
          <div className="skyra-skeleton h-36 w-full" />
          <div className="flex flex-col gap-1.5 p-2.5">
            <div className="skyra-skeleton h-3.5 w-3/4 rounded" />
            <div className="skyra-skeleton h-3 w-1/2 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function GalleryModal({
  open,
  initialTab = "public",
  localHistory = [],
  activePhotoName = null,
  activeCanPublish = false,
  onDeleteLocalEntry,
  onAnalyzeLocalEntry,
  onAnalyzeGalleryPlate,
  onBlinkGalleryPair,
  onOpenPublishActive,
  onOpenCosmos,
  onClose,
  onJumpToCoords
}: GalleryModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<GalleryTab>(initialTab);
  const [legalOpen, setLegalOpen] = useState(false);
  const [authUser, setAuthUser] = useState<SkyraAuthUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [items, setItems] = useState<readonly GalleryPlateView[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [available, setAvailable] = useState(true);
  const [sort, setSort] = useState<GallerySortMode>("newest");
  const [dsoQuery, setDsoQuery] = useState("");
  const [authorQuery, setAuthorQuery] = useState("");
  const [fovFilter, setFovFilter] = useState<GalleryFovFilter>("all");
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<GalleryPlateView | null>(null);
  const [confirmLocalDeleteId, setConfirmLocalDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useDialogFocus(open, dialogRef, onClose);

  useEffect(() => subscribeAuthState(setAuthUser), []);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      if (tab === "vault") {
        if (!authUser) {
          setItems([]);
          setHasMore(false);
          return;
        }
        const res = await fetchVaultPlates();
        setAvailable(true);
        setItems(res.items);
        setHasMore(res.hasMore);
      } else {
        const res = await fetchGalleryFeed({
          limit: GALLERY_PAGE_SIZE,
          offset: 0,
          sort,
          dso: dsoQuery,
          author: authorQuery
        });
        setAvailable(res.available);
        setItems(res.items);
        setHasMore(res.hasMore);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load Skyra Gallery.");
    } finally {
      setLoading(false);
    }
  }, [authUser, authorQuery, dsoQuery, sort, tab]);

  const loadMore = async () => {
    if (tab !== "public" || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setErrorMsg(null);
    try {
      const res = await fetchGalleryFeed({
        limit: GALLERY_PAGE_SIZE,
        offset: items.length,
        sort,
        dso: dsoQuery,
        author: authorQuery
      });
      setItems((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.items.filter((p) => !seen.has(p.id))];
      });
      setHasMore(res.hasMore);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not load more plates.");
    } finally {
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
  }, [initialTab, open]);

  useEffect(() => {
    if (!open) return;
    setSelected(null);
    setConfirmLocalDeleteId(null);
    setStatusMsg(null);
    if (tab === "map") return;
    void loadFeed();
  }, [open, loadFeed, tab]);

  const visiblePublicItems = useMemo(
    () => items.filter((plate) => matchesFovFilter(plate, fovFilter)),
    [fovFilter, items]
  );

  if (!open) return null;

  const isOwner = (plate: GalleryPlateView): boolean =>
    Boolean(authUser && plate.ownerId && authUser.uid === plate.ownerId);

  const canDelete = (plate: GalleryPlateView): boolean =>
    isOwner(plate) || Boolean(getGalleryDeleteToken(plate.id));

  const handleReport = async (
    plateId: string,
    reason: GalleryReportReason,
    details: string,
    turnstileToken?: string | null
  ) => {
    setErrorMsg(null);
    try {
      const res = await reportGalleryPlate(plateId, reason, details, turnstileToken);
      setStatusMsg(res.autoHidden ? "Reported and temporarily hidden pending review." : "Report submitted for review.");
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
    if (!authUser) {
      setAuthOpen(true);
      setErrorMsg("Sign in to like public plates.");
      return;
    }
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
    setErrorMsg(null);
    applyPatch(optimisticCount, !wasLiked);
    try {
      const res = await toggleGalleryPlateLike(plate.id);
      applyPatch(res.likesCount, res.liked);
    } catch (err: unknown) {
      applyPatch(prevLikes, wasLiked);
      setErrorMsg(err instanceof Error ? err.message : "Could not update like right now. Please try again.");
    }
  };

  const handleCopyShareLink = (plate: GalleryPlateView) => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const shareUrl =
      plate.visibility === "unlisted" && plate.shareToken
        ? `${base}?plate=${encodeURIComponent(plate.id)}&token=${encodeURIComponent(plate.shareToken)}`
        : `${base}?plate=${encodeURIComponent(plate.id)}`;
    void navigator.clipboard
      .writeText(shareUrl)
      .then(() => {
        setStatusMsg(
          plate.visibility === "unlisted"
            ? "Unlisted share link copied to clipboard."
            : "Public plate permalink copied to clipboard."
        );
      })
      .catch(() => {
        setErrorMsg("Clipboard permission denied. Copy the URL from your address bar.");
      });
  };

  const hasFilters = Boolean(dsoQuery.trim() || authorQuery.trim() || fovFilter !== "all");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="skyra-gallery-title"
      className="fixed inset-0 z-60 flex items-center justify-center bg-(--skyra-overlay-backdrop) p-2 backdrop-blur-sm sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="flex h-[90dvh] max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-(--skyra-border) bg-(--skyra-bg-surface) p-3 shadow-2xl focus:outline-none sm:p-4"
      >
        <div className="flex shrink-0 flex-col gap-2 pb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Globe size={16} strokeWidth={1.6} className="shrink-0 text-(--skyra-accent)" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h3 id="skyra-gallery-title" className="truncate text-sm font-semibold text-(--skyra-text-primary)">
                  Skyra Gallery &amp; Vault
                </h3>
                <p className="truncate text-[11px] text-(--skyra-text-muted)">
                  Verified opt-in plates (EXIF/GPS stripped).
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {onOpenCosmos && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCosmos();
                  }}
                  data-tip="Explore NASA Live Sun/Earth, Multi-Band Compare, APOD & Reels"
                  className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/45 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)"
                >
                  <Sparkles size={12} className="text-(--skyra-accent)" aria-hidden="true" />
                  <span className="hidden sm:inline">Cosmos</span>
                </button>
              )}
              {isFirebaseAuthConfigured() &&
                (authUser ? (
                  <button
                    type="button"
                    onClick={() => {
                      void signOutSkyra();
                    }}
                    data-tip={`Signed in as ${authUser.displayName ?? authUser.email ?? "User"} — click to sign out`}
                    className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-surface-hover)/50 px-2 py-1 text-[11px] text-(--skyra-text-secondary) hover:text-(--skyra-text-primary)"
                  >
                    <User size={12} aria-hidden="true" />
                    <span className="hidden max-w-20 truncate sm:inline">{authUser.displayName ?? "Account"}</span>
                    <LogOut size={11} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAuthOpen((v) => !v);
                    }}
                    className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
                  >
                    <User size={12} aria-hidden="true" />
                    <span>Sign In</span>
                  </button>
                ))}
              <button
                type="button"
                onClick={() => {
                  setLegalOpen(true);
                }}
                className="skyra-touch-btn rounded-lg px-2 py-1 text-[11px] whitespace-nowrap text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
              >
                <span className="hidden sm:inline">Privacy &amp; Terms</span>
                <span className="sm:hidden">Terms</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Skyra Gallery"
                className="skyra-touch-btn rounded-lg p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          </div>

          <GalleryFilterBar
            tab={tab}
            onChangeTab={setTab}
            dsoQuery={dsoQuery}
            onChangeDsoQuery={setDsoQuery}
            fovFilter={fovFilter}
            onChangeFovFilter={setFovFilter}
            sort={sort}
            onChangeSort={setSort}
            authorQuery={authorQuery}
            onClearAuthor={() => {
              setAuthorQuery("");
            }}
          />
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
          <div className="mb-2 rounded-lg bg-(--skyra-success-bg) px-2.5 py-1.5 text-[11px] text-(--skyra-success-text)">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="mb-2 flex items-center justify-between gap-2 rounded-lg bg-(--skyra-danger-bg) px-2.5 py-1.5 text-[11px] text-(--skyra-danger-text)"
          >
            <span>{errorMsg}</span>
            <button
              type="button"
              aria-label="Dismiss error"
              onClick={() => {
                setErrorMsg(null);
              }}
              className="shrink-0 rounded p-0.5 hover:bg-(--skyra-surface-hover)/30"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto rounded-xl bg-(--skyra-bg-canvas)/45 p-2.5">
          {selected ? (
            <GalleryPlateDetail
              isAuthenticated={Boolean(authUser)}
              plate={selected}
              isOwner={isOwner(selected)}
              canDelete={canDelete(selected)}
              liked={likedIds.has(selected.id)}
              onBack={() => {
                setSelected(null);
              }}
              onSelectPlate={setSelected}
              onFilterByAuthor={(name) => {
                setAuthorQuery(name);
                setTab("public");
                setSelected(null);
              }}
              onVisibilityChange={handleVisibilityChange}
              onToggleLike={handleToggleLike}
              onReport={handleReport}
              onDelete={handleDelete}
              onCopyShareLink={handleCopyShareLink}
              {...(onAnalyzeGalleryPlate
                ? {
                    onAnalyze: (plate) => {
                      onAnalyzeGalleryPlate(plate);
                      onClose();
                    }
                  }
                : {})}
              {...(onJumpToCoords
                ? {
                    onJumpToCoords: (ra, dec, fov, label) => {
                      onJumpToCoords(ra, dec, fov, label);
                      onClose();
                    }
                  }
                : {})}
              {...(onBlinkGalleryPair
                ? {
                    onBlinkPair: (plateA, plateB, pool) => {
                      onBlinkGalleryPair(plateA, plateB, pool);
                      onClose();
                    }
                  }
                : {})}
            />
          ) : tab === "map" ? (
            <AllSkyCoverageTab
              onOpenDetail={(plate) => {
                setSelected(plate);
              }}
              {...(onAnalyzeGalleryPlate
                ? {
                    onAnalyzePlate: (plate) => {
                      onAnalyzeGalleryPlate(plate);
                      onClose();
                    }
                  }
                : {})}
              {...(onBlinkGalleryPair
                ? {
                    onBlinkPair: (plateA, plateB, pool) => {
                      onBlinkGalleryPair(plateA, plateB, pool);
                      onClose();
                    }
                  }
                : {})}
              {...(onJumpToCoords
                ? {
                    onJumpToCoords: (ra, dec, fov, label) => {
                      onJumpToCoords(ra, dec, fov, label);
                      onClose();
                    }
                  }
                : {})}
            />
          ) : tab === "vault" ? (
            <div className="flex flex-col gap-4">
              {activeCanPublish && onOpenPublishActive && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--skyra-success-bg) px-3 py-2 text-xs">
                  <span className="truncate text-(--skyra-success-text)">
                    Active solve ready: <strong>{activePhotoName ?? "Current Photo"}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPublishActive();
                    }}
                    className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 rounded-lg bg-(--skyra-success-text)/20 px-2.5 py-1.5 text-[11px] font-medium text-(--skyra-success-text) hover:bg-(--skyra-success-text)/30"
                  >
                    <Upload size={12} aria-hidden="true" />
                    Save to Cloud Vault / Publish
                  </button>
                </div>
              )}

              <div>
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
                  <Lock size={12} aria-hidden="true" />
                  Cloud Vault ({authUser ? String(items.length) : "Sign in to sync"})
                </div>
                {!authUser ? (
                  <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
                    <p className="mb-2 text-[11px] text-(--skyra-text-muted)">
                      Sign in to sync Private &amp; Unlisted plates across devices and manage your Public Gallery uploads:
                    </p>
                    <SignInPanel compact />
                  </div>
                ) : loading ? (
                  <PlateSkeletonGrid />
                ) : items.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-xl bg-(--skyra-surface-hover)/20 py-8 text-center text-xs text-(--skyra-text-muted)">
                    <p>No Cloud Vault plates yet. Solve a sky photo to save it privately or share publicly.</p>
                    {activeCanPublish && onOpenPublishActive && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenPublishActive();
                        }}
                        className="skyra-touch-btn inline-flex items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-3 py-1.5 text-[11px] font-medium text-(--skyra-accent)"
                      >
                        <Upload size={12} aria-hidden="true" />
                        Save Current Solve
                      </button>
                    )}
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
                          className="h-36 w-full bg-(--skyra-media-bg) object-cover"
                        />
                        <div className="p-2.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="truncate text-xs font-medium text-(--skyra-text-primary)">{plate.title}</span>
                            <span className="shrink-0 rounded bg-(--skyra-bg-canvas)/70 px-1.5 py-0.5 text-[11px] uppercase text-(--skyra-text-muted)">
                              {plate.visibility}
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] tabular-nums text-(--skyra-text-muted)">
                            {formatRaHms(plate.raDeg / 15)} · {plate.fovWDeg.toFixed(1)}°×{plate.fovHDeg.toFixed(1)}° ·{" "}
                            {String(plate.matchedInliers)} stars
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
                              draggable={false}
                              onContextMenu={(e) => {
                                e.preventDefault();
                              }}
                              className="h-32 w-full bg-(--skyra-media-bg) object-cover select-none"
                            />
                          ) : (
                            <div className="flex h-32 w-full items-center justify-center bg-(--skyra-media-bg) text-[11px] text-(--skyra-text-muted)">
                              FITS Plate
                            </div>
                          )}
                        </button>
                        <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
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
                              <span className="shrink-0 rounded bg-(--skyra-bg-canvas)/70 px-1.5 py-0.5 text-[11px] uppercase text-(--skyra-text-muted)">
                                Local
                              </span>
                            </div>
                            <div className="mt-0.5 text-[11px] tabular-nums text-(--skyra-text-muted)">
                              {formatRaHms(entry.centerRaHours)} · {formatDecDms(entry.centerDecDeg)} ·{" "}
                              {entry.fovWidthDeg.toFixed(1)}°
                            </div>
                          </button>
                          <div className="flex flex-wrap items-center justify-end gap-1 pt-0.5">
                            {onAnalyzeLocalEntry && (
                              <button
                                type="button"
                                onClick={() => {
                                  onAnalyzeLocalEntry(entry);
                                  onClose();
                                }}
                                className="skyra-touch-btn inline-flex items-center gap-1 rounded bg-(--skyra-success-bg) px-2 py-1 text-[11px] text-(--skyra-success-text) hover:brightness-110"
                              >
                                <ScanSearch size={11} aria-hidden="true" />
                                Analyze
                              </button>
                            )}
                            {onJumpToCoords && (
                              <button
                                type="button"
                                onClick={() => {
                                  onJumpToCoords(
                                    entry.centerRaHours,
                                    entry.centerDecDeg,
                                    Math.max(entry.fovWidthDeg, entry.fovHeightDeg),
                                    entry.photoName
                                  );
                                  onClose();
                                }}
                                className="skyra-touch-btn inline-flex items-center gap-1 rounded bg-(--skyra-accent)/20 px-2 py-1 text-[11px] text-(--skyra-accent)"
                              >
                                <Compass size={11} aria-hidden="true" />
                                Jump
                              </button>
                            )}
                            {onDeleteLocalEntry &&
                              (confirmLocalDeleteId === entry.id ? (
                                <span className="inline-flex items-center gap-1 rounded bg-(--skyra-danger-bg) px-1.5 py-0.5 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmLocalDeleteId(null);
                                    }}
                                    className="skyra-touch-btn px-1 text-(--skyra-text-secondary)"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteLocalEntry(entry.id);
                                      setConfirmLocalDeleteId(null);
                                    }}
                                    className="skyra-touch-btn px-1 font-semibold text-(--skyra-danger-text)"
                                  >
                                    Confirm
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmLocalDeleteId(entry.id);
                                  }}
                                  className="skyra-touch-btn inline-flex items-center gap-1 rounded bg-(--skyra-danger-bg) px-2 py-1 text-[11px] text-(--skyra-danger-text) hover:brightness-110"
                                >
                                  <Trash2 size={11} aria-hidden="true" />
                                  Remove
                                </button>
                              ))}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : loading ? (
            <PlateSkeletonGrid />
          ) : !available ? (
            <div className="py-16 text-center text-xs text-(--skyra-text-muted)">
              Gallery backend is offline or unconfigured.
            </div>
          ) : errorMsg && items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-14 text-center">
              <Globe size={28} strokeWidth={1.3} className="text-(--skyra-text-muted)" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-(--skyra-text-primary)">
                  Could not reach Skyra Gallery
                </p>
                <p className="max-w-sm text-xs text-(--skyra-text-muted)">
                  {errorMsg} On localhost this is expected if the Gallery API worker is not running.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void loadFeed();
                }}
                className="skyra-touch-btn rounded-lg bg-(--skyra-accent)/20 px-3.5 py-1.5 text-xs font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
              >
                Retry
              </button>
            </div>
          ) : visiblePublicItems.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-14 text-center">
              <Globe size={28} strokeWidth={1.3} className="text-(--skyra-text-muted)" aria-hidden="true" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-(--skyra-text-primary)">
                  {hasFilters ? "No plates match those filters" : "No public plates published yet"}
                </p>
                <p className="text-xs text-(--skyra-text-muted)">
                  {hasFilters
                    ? "Try clearing the DSO search, author filter, or FOV range."
                    : "Solve a night-sky photo and share the first verified plate with the community."}
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {hasFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setDsoQuery("");
                      setAuthorQuery("");
                      setFovFilter("all");
                    }}
                    className="skyra-touch-btn rounded-lg bg-(--skyra-surface-hover)/50 px-3 py-1.5 text-xs text-(--skyra-text-primary)"
                  >
                    Clear Filters
                  </button>
                )}
                {activeCanPublish && onOpenPublishActive ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPublishActive();
                    }}
                    className="skyra-touch-btn inline-flex items-center gap-1.5 rounded-lg bg-(--skyra-accent)/20 px-3.5 py-1.5 text-xs font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
                  >
                    <Upload size={13} aria-hidden="true" />
                    Upload First Plate
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="skyra-touch-btn inline-flex items-center gap-1.5 rounded-lg bg-(--skyra-accent)/20 px-3.5 py-1.5 text-xs font-medium text-(--skyra-accent) hover:bg-(--skyra-accent)/30"
                  >
                    <Upload size={13} aria-hidden="true" />
                    Solve &amp; Upload Plate
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {visiblePublicItems.map((plate) => (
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
                      className="h-36 w-full bg-(--skyra-media-bg) object-cover"
                    />
                    <div className="p-2.5">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="truncate text-xs font-medium text-(--skyra-text-primary)">{plate.title}</span>
                        {(plate.likesCount ?? 0) > 0 && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] tabular-nums text-(--skyra-danger-text)">
                            <Heart size={10} fill="currentColor" aria-hidden="true" />
                            {String(plate.likesCount)}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-(--skyra-text-muted)">
                        {formatRaHms(plate.raDeg / 15)} · {plate.fovWDeg.toFixed(1)}°×{plate.fovHDeg.toFixed(1)}° ·{" "}
                        {String(plate.matchedInliers)} stars
                      </div>
                      {plate.ownerName && (
                        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-(--skyra-text-secondary)">
                          <AuthorAvatar name={plate.ownerName} />
                          <span className="truncate">{plate.ownerName}</span>
                        </div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              {hasMore && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => {
                      void loadMore();
                    }}
                    className="skyra-touch-btn rounded-lg border border-(--skyra-border) bg-(--skyra-surface-hover)/35 px-4 py-1.5 text-xs font-medium text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover)/60 disabled:opacity-50"
                  >
                    {loadingMore ? "Loading more..." : "Load More Plates"}
                  </button>
                </div>
              )}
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
