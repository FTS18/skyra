import { HudButton, HudInput, HudPanel } from "@skyra/ui";
import { ScanSearch, Search, X } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAnimatedPresence } from "../../hooks/useAnimatedPresence.ts";
import { useIsMobile } from "../../hooks/useIsMobile.ts";
import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";
import { scoreSearchMatch } from "./searchAliases.ts";
import { SearchResultIcon } from "./SearchResultIcon.tsx";

export type { SearchableTarget };

export interface SearchPanelProps {
  readonly getTargets: () => readonly SearchableTarget[];
  readonly onSelectTarget: (target: SearchableTarget) => void;
  readonly onOpenPhotoMatcher?: () => void;
  readonly mobileOpen?: boolean;
  readonly onMobileOpenChange?: (open: boolean) => void;
}

type SearchCategory = "all" | "solar" | "dso" | "star" | "constellation" | "satellite";

const SEARCH_CATEGORIES: ReadonlyArray<{ readonly id: SearchCategory; readonly label: string }> = [
  { id: "all", label: "All" },
  { id: "solar", label: "Solar" },
  { id: "dso", label: "Deep Sky" },
  { id: "star", label: "Stars" },
  { id: "constellation", label: "Constellations" },
  { id: "satellite", label: "Satellites" }
];

function matchesCategory(item: SearchableTarget, category: SearchCategory): boolean {
  if (category === "all") return true;
  if (category === "solar") {
    return item.kind === "planet" || item.kind === "comet" || item.kind === "meteor";
  }
  return item.kind === category;
}

function getTargetSubtitle(item: SearchableTarget): string {
  if (item.subtitle) return item.subtitle;
  switch (item.kind) {
    case "constellation":
      return "Constellation";
    case "comet":
      return "Comet";
    case "meteor":
      return "Meteor Shower";
    case "satellite":
      return "Earth Satellite";
    case "planet":
      return "Solar System";
    case "dso":
      return "Deep-Sky Object";
    default:
      return "Star";
  }
}

function getTargetRightTag(item: SearchableTarget): string {
  if (item.kind === "constellation") return "Const.";
  if (item.kind === "satellite") return "SAT";
  if (item.kind === "planet" && item.altitudeDeg !== undefined) {
    return `${item.altitudeDeg >= 0 ? "+" : ""}${item.altitudeDeg.toFixed(0)}°`;
  }
  return `m ${item.magnitude.toFixed(1)}`;
}

export function SearchPanel({
  getTargets,
  onSelectTarget,
  onOpenPhotoMatcher,
  mobileOpen,
  onMobileOpenChange
}: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<SearchCategory>("all");
  const [internalOpen, setInternalOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const categoryStripRef = useRef<HTMLDivElement | null>(null);
  const [catScrollEdges, setCatScrollEdges] = useState({ left: false, right: false });
  const listboxId = useId();
  const isMobile = useIsMobile();

  const updateCatScrollEdges = useCallback(() => {
    const el = categoryStripRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const left = el.scrollLeft > 4;
    const right = maxScroll > 4 && el.scrollLeft < maxScroll - 4;
    setCatScrollEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const open = isMobile && mobileOpen !== undefined ? mobileOpen : internalOpen;
  const setOpen = useCallback(
    (next: boolean) => {
      if (isMobile && onMobileOpenChange) {
        onMobileOpenChange(next);
      } else {
        setInternalOpen(next);
      }
    },
    [isMobile, onMobileOpenChange]
  );

  const { mounted: mobileMounted, visible: mobileVisible } = useAnimatedPresence(
    isMobile && open,
    380
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

      if (e.key === "/" && !isEditing) {
        e.preventDefault();
        if (isMobile) {
          setOpen(true);
        } else {
          inputRef.current?.focus();
          setOpen(true);
        }
      } else if (e.key === "Escape" && open) {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobile, open, setOpen]);

  useEffect(() => {
    if (!isMobile || !open) return;
    const timer = window.setTimeout(() => {
      mobileInputRef.current?.focus();
    }, 60);
    return () => {
      window.clearTimeout(timer);
    };
  }, [isMobile, open]);

  const matches = useMemo(() => {
    if (!open && !mobileMounted) return [];
    const normalized = query.trim().toLowerCase();
    const limit = isMobile ? 24 : 12;
    const targets = getTargets();

    if (!normalized) {
      const quick: SearchableTarget[] = [];
      for (const item of targets) {
        if (!matchesCategory(item, category)) continue;
        quick.push(item);
        if (quick.length >= limit) break;
      }
      return quick;
    }

    const ranked: Array<{ readonly item: SearchableTarget; readonly score: number }> = [];
    for (const item of targets) {
      if (!matchesCategory(item, category)) continue;
      const score = scoreSearchMatch(item, normalized);
      if (score !== null) ranked.push({ item, score });
    }
    ranked.sort((a, b) => a.score - b.score);
    return ranked.slice(0, limit).map((entry) => entry.item);
  }, [category, getTargets, isMobile, mobileMounted, open, query]);

  const clampedActive = matches.length > 0 ? Math.min(activeIndex, matches.length - 1) : -1;

  const commitSelection = (item: SearchableTarget) => {
    onSelectTarget(item);
    setQuery(item.name);
    setOpen(false);
    inputRef.current?.blur();
  };

  useEffect(() => {
    if (!open && !mobileMounted) return;
    const raf = window.requestAnimationFrame(updateCatScrollEdges);
    return () => {
      window.cancelAnimationFrame(raf);
    };
  }, [mobileMounted, open, updateCatScrollEdges]);

  const renderCategoryStrip = (preventBlur: boolean) => {
    const maskImage =
      catScrollEdges.left && catScrollEdges.right
        ? "linear-gradient(to right, transparent, black 20px, black calc(100% - 20px), transparent)"
        : catScrollEdges.right
          ? "linear-gradient(to right, black 0px, black calc(100% - 24px), transparent)"
          : catScrollEdges.left
            ? "linear-gradient(to right, transparent, black 24px, black 100%)"
            : undefined;

    return (
      <div
        ref={categoryStripRef}
        onScroll={updateCatScrollEdges}
        style={maskImage ? { maskImage, WebkitMaskImage: maskImage } : undefined}
        role="group"
        aria-label="Filter targets by category"
        className="skyra-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1.5"
      >
        {SEARCH_CATEGORIES.map((cat) => (
          <HudButton
            key={cat.id}
            variant="surface"
            shape="pill"
            active={category === cat.id}
            onMouseDown={
              preventBlur
                ? (e) => {
                    e.preventDefault();
                  }
                : undefined
            }
            onClick={() => {
              setCategory(cat.id);
              setActiveIndex(0);
            }}
            className={
              isMobile
                ? "min-h-8 px-3 py-1 text-xs"
                : "min-h-6 px-2 py-0.5 text-[10px]"
            }
          >
            {cat.label}
          </HudButton>
        ))}
      </div>
    );
  };

  const renderResults = (useClickSelect: boolean) => {
    if (matches.length === 0) {
      return (
        <p className="px-3 py-6 text-center text-xs text-(--skyra-text-muted)">
          No celestial targets match that filter.
        </p>
      );
    }
    return (
      <ul id={listboxId} role="listbox" className={useClickSelect ? "space-y-0.5" : undefined}>
        {matches.map((item, idx) => {
          const isSelected = idx === clampedActive;
          return (
            <li
              key={item.id}
              id={`${listboxId}-opt-${String(idx)}`}
              role="option"
              aria-selected={isSelected}
            >
              <button
                type="button"
                onMouseDown={
                  useClickSelect
                    ? undefined
                    : (e) => {
                        e.preventDefault();
                        commitSelection(item);
                      }
                }
                onClick={
                  useClickSelect
                    ? () => {
                        commitSelection(item);
                      }
                    : undefined
                }
                className={`flex w-full items-center gap-3 rounded-(--skyra-radius-item) px-3 ${
                  useClickSelect ? "min-h-13 py-2.5" : "py-2"
                } text-left text-(--skyra-text-primary) transition-colors ${
                  isSelected
                    ? "bg-(--skyra-surface-active)"
                    : "hover:bg-(--skyra-surface-hover) active:bg-(--skyra-surface-active)"
                }`}
              >
                <SearchResultIcon item={item} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold leading-snug text-(--skyra-text-primary)">
                    {item.name}
                  </p>
                  <p className="truncate text-[11px] leading-tight text-(--skyra-text-muted)">
                    {getTargetSubtitle(item)}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] tabular-nums text-(--skyra-text-muted)">
                  {getTargetRightTag(item)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  if (isMobile) {
    if (!mobileMounted) return null;

    return createPortal(
      <div className="fixed inset-0 z-50 flex flex-col justify-end">
        <div
          aria-hidden="true"
          onClick={() => {
            setOpen(false);
          }}
          style={{
            transition: "opacity 340ms ease-out",
            opacity: mobileVisible ? 1 : 0
          }}
          className="absolute inset-0 bg-slate-950/70"
        />
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search celestial objects"
          style={{
            transform: mobileVisible ? "translate3d(0, 0, 0)" : "translate3d(0, 100%, 0)",
            transition: "transform 380ms cubic-bezier(0.32, 0.72, 0, 1)"
          }}
          className="relative z-10 flex h-[min(86dvh,640px)] w-full flex-col rounded-t-2xl border-t border-(--skyra-border-strong) bg-(--skyra-surface-solid)/95 shadow-2xl backdrop-blur-md will-change-transform"
        >
          <div className="shrink-0 border-b border-(--skyra-border) px-4 pt-2.5 pb-2.5">
            <div
              aria-hidden="true"
              className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-(--skyra-border-strong)"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Search size={14} strokeWidth={1.5} className="text-(--skyra-accent)" aria-hidden="true" />
                <h2 className="text-xs font-semibold tracking-wider uppercase text-(--skyra-text-primary)">
                  Search Sky
                </h2>
              </div>
              <HudButton
                variant="ghost"
                onClick={() => {
                  setOpen(false);
                }}
                aria-label="Close search"
                className="min-h-9 min-w-9 rounded-full p-0"
              >
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </HudButton>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
            {renderResults(true)}
          </div>

          <div className="shrink-0 border-t border-(--skyra-border) bg-(--skyra-surface-solid)/90 px-3 pt-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]">
            {renderCategoryStrip(false)}
            <div className="mt-1 flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search
                  size={15}
                  strokeWidth={1.5}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 z-10 -translate-y-1/2 text-(--skyra-text-muted)"
                />
                <HudInput
                  id="skyra-sky-search"
                  name="skySearch"
                  ref={mobileInputRef}
                  type="text"
                  role="combobox"
                  aria-expanded={matches.length > 0}
                  aria-controls={listboxId}
                  aria-label="Search celestial objects"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActiveIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && clampedActive >= 0) {
                      const chosen = matches[clampedActive];
                      if (chosen) {
                        e.preventDefault();
                        commitSelection(chosen);
                      }
                    }
                  }}
                  placeholder="Stars, planets, Messier, NGC..."
                  className="min-h-11 rounded-(--skyra-radius-control) pl-9 pr-11 text-base"
                />
                {query.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setActiveIndex(0);
                      mobileInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    data-tip="Clear search"
                    className="absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded-full p-1.5 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover)"
                  >
                    <X size={15} strokeWidth={1.5} aria-hidden="true" />
                  </button>
                ) : (
                  onOpenPhotoMatcher && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onOpenPhotoMatcher();
                      }}
                      aria-label="Identify stars in a sky photo"
                      data-tip="Plate-solve a sky photo"
                      className="absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded-full p-1.5 text-(--skyra-accent) hover:bg-(--skyra-surface-hover)"
                    >
                      <ScanSearch size={16} strokeWidth={1.5} aria-hidden="true" />
                    </button>
                  )
                )}
              </div>
              <HudButton
                variant="surface"
                shape="control"
                onClick={() => {
                  setOpen(false);
                }}
                className="min-h-11 px-3.5 text-xs"
              >
                Done
              </HudButton>
            </div>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  return (
    <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
      <Search
        size={14}
        strokeWidth={1.5}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 z-10 -translate-y-1/2 text-(--skyra-text-muted)"
      />
      <HudInput
        id="skyra-sky-search"
        name="skySearch"
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-activedescendant={
          clampedActive >= 0 ? `${listboxId}-opt-${String(clampedActive)}` : undefined
        }
        aria-label="Search celestial objects"
        data-tip="Search stars, planets, DSOs, constellations, Nakshatras & satellites (/)"
        value={query}
        onFocus={() => {
          setOpen(true);
          setActiveIndex(0);
        }}
        onClick={() => {
          if (!open) {
            setOpen(true);
            setActiveIndex(0);
          }
        }}
        onBlur={() => {
          setTimeout(() => {
            setOpen(false);
          }, 150);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActiveIndex(0);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!open || matches.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((prev) => (prev + 1) % matches.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
          } else if (e.key === "Enter" && clampedActive >= 0) {
            const chosen = matches[clampedActive];
            if (chosen) {
              e.preventDefault();
              commitSelection(chosen);
            }
          }
        }}
        placeholder="Search sky..."
        className={`pl-8 ${
          query.length > 0 ? "pr-8" : onOpenPhotoMatcher ? "pr-9 sm:pr-14" : "pr-3 sm:pr-8"
        }`}
      />
      {query.length > 0 ? (
        <button
          type="button"
          onMouseDown={(e) => {
            e.preventDefault();
            setQuery("");
            setActiveIndex(0);
            inputRef.current?.focus();
            setOpen(true);
          }}
          aria-label="Clear search"
          data-tip="Clear search"
          className="absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded p-1 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
        >
          <X size={13} strokeWidth={1.5} aria-hidden="true" />
        </button>
      ) : (
        <>
          <kbd
            aria-hidden="true"
            className={`pointer-events-none absolute top-1/2 hidden -translate-y-1/2 rounded border border-(--skyra-border) px-1.5 py-0.5 text-[10px] text-(--skyra-text-muted) sm:inline-block ${
              onOpenPhotoMatcher ? "right-8" : "right-2.5"
            }`}
          >
            /
          </kbd>
          {onOpenPhotoMatcher && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setOpen(false);
                onOpenPhotoMatcher();
              }}
              aria-label="Identify stars in a sky photo"
              data-tip="Plate-solve a sky photo"
              className="absolute top-1/2 right-1.5 z-10 -translate-y-1/2 rounded-full p-1 text-(--skyra-accent) transition-colors hover:bg-(--skyra-surface-hover) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
            >
              <ScanSearch size={14} strokeWidth={1.6} aria-hidden="true" />
            </button>
          )}
        </>
      )}

      {open && (
        <HudPanel
          variant="control"
          className="absolute top-full left-0 z-40 mt-1.5 max-h-88 w-84 max-w-[calc(100vw-2rem)] overflow-y-auto p-1.5"
        >
          <div className="border-b border-(--skyra-border) px-1 pb-1">
            {renderCategoryStrip(true)}
          </div>
          <div className="pt-1">{renderResults(false)}</div>
        </HudPanel>
      )}
    </div>
  );
}
