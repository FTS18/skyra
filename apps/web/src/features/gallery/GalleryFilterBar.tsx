import { Lock, Map as MapIcon, Search, X } from "lucide-react";
import type { GalleryPlateView, GallerySortMode } from "../../lib/galleryClient.ts";

export type GalleryTab = "public" | "map" | "vault";
export type GalleryFovFilter = "all" | "wide" | "tele" | "subdeg";

const FOV_OPTIONS: readonly { readonly id: GalleryFovFilter; readonly label: string }[] = [
  { id: "all", label: "All FOV" },
  { id: "wide", label: "Wide ≥20°" },
  { id: "tele", label: "Tele 2–20°" },
  { id: "subdeg", label: "Sub-deg <2°" }
];

export function matchesFovFilter(plate: GalleryPlateView, filter: GalleryFovFilter): boolean {
  if (filter === "all") return true;
  const maxFov = Math.max(plate.fovWDeg, plate.fovHDeg);
  if (filter === "wide") return maxFov >= 20;
  if (filter === "tele") return maxFov >= 2 && maxFov < 20;
  return maxFov < 2;
}

export function getAuthorInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : (parts[0]?.[1] ?? "");
  return `${first}${second}`.toUpperCase();
}

export function AuthorAvatar({ name }: { readonly name: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-(--skyra-accent)/20 text-[10px] font-semibold uppercase text-(--skyra-accent)"
    >
      {getAuthorInitials(name)}
    </span>
  );
}

export interface GalleryFilterBarProps {
  readonly tab: GalleryTab;
  readonly onChangeTab: (tab: GalleryTab) => void;
  readonly dsoQuery: string;
  readonly onChangeDsoQuery: (q: string) => void;
  readonly fovFilter: GalleryFovFilter;
  readonly onChangeFovFilter: (f: GalleryFovFilter) => void;
  readonly sort: GallerySortMode;
  readonly onChangeSort: (mode: GallerySortMode) => void;
  readonly authorQuery: string;
  readonly onClearAuthor: () => void;
}

export function GalleryFilterBar({
  tab,
  onChangeTab,
  dsoQuery,
  onChangeDsoQuery,
  fovFilter,
  onChangeFovFilter,
  sort,
  onChangeSort,
  authorQuery,
  onClearAuthor
}: GalleryFilterBarProps) {
  return (
    <div className="skyra-scroll-x flex w-full items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
      <div className="flex shrink-0 gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/60 p-0.5">
        <button
          type="button"
          aria-pressed={tab === "public"}
          onClick={() => {
            onChangeTab("public");
          }}
          className={`skyra-touch-btn rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
            tab === "public"
              ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
              : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
          }`}
        >
          Public Gallery
        </button>
        <button
          type="button"
          aria-pressed={tab === "map"}
          onClick={() => {
            onChangeTab("map");
          }}
          className={`skyra-touch-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
            tab === "map"
              ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
              : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
          }`}
        >
          <MapIcon size={11} aria-hidden="true" />
          All-Sky Map
        </button>
        <button
          type="button"
          aria-pressed={tab === "vault"}
          onClick={() => {
            onChangeTab("vault");
          }}
          className={`skyra-touch-btn inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
            tab === "vault"
              ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
              : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
          }`}
        >
          <Lock size={11} aria-hidden="true" />
          My Vault
        </button>
      </div>

      {tab === "public" && (
        <>
          <label className="relative min-w-32 shrink-0 sm:w-40">
            <Search
              size={12}
              className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-(--skyra-text-muted)"
              aria-hidden="true"
            />
            <input
              id="skyra-gallery-dso-filter"
              name="gallery-dso-filter"
              type="search"
              placeholder="Filter DSO"
              aria-label="Filter plates by deep-sky object"
              value={dsoQuery}
              onChange={(e) => {
                onChangeDsoQuery(e.target.value);
              }}
              className="w-full rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/60 py-1.5 pr-2 pl-6.5 text-[11px] text-(--skyra-text-primary)"
            />
          </label>

          <select
            id="skyra-gallery-fov-filter"
            name="gallery-fov-filter"
            aria-label="Filter by field of view"
            value={fovFilter}
            onChange={(e) => {
              onChangeFovFilter(e.target.value as GalleryFovFilter);
            }}
            className="skyra-touch-btn shrink-0 rounded-lg border border-(--skyra-border) bg-(--skyra-bg-canvas)/60 px-2 py-1 text-[11px] text-(--skyra-text-primary)"
          >
            {FOV_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id} className="bg-(--skyra-bg-surface) text-(--skyra-text-primary)">
                {opt.label}
              </option>
            ))}
          </select>

          <div className="flex shrink-0 gap-0.5 rounded-lg bg-(--skyra-bg-canvas)/60 p-0.5">
            {(["newest", "score", "likes"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={sort === mode}
                onClick={() => {
                  onChangeSort(mode);
                }}
                className={`skyra-touch-btn rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  sort === mode
                    ? "bg-(--skyra-accent)/20 text-(--skyra-accent)"
                    : "text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
                }`}
              >
                {mode === "newest" ? "Newest" : mode === "score" ? "Top Score" : "Top Likes"}
              </button>
            ))}
          </div>

          {authorQuery && (
            <button
              type="button"
              onClick={onClearAuthor}
              className="skyra-touch-btn inline-flex shrink-0 items-center gap-1 rounded-lg bg-(--skyra-accent)/20 px-2 py-1 text-[11px] text-(--skyra-accent)"
            >
              By: {authorQuery}
              <X size={11} aria-hidden="true" />
            </button>
          )}
        </>
      )}
    </div>
  );
}
