import { HudInput, HudPanel } from "@skyra/ui";
import { Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";
import { scoreSearchMatch } from "./searchAliases.ts";
import { SearchResultIcon } from "./SearchResultIcon.tsx";

export interface SearchPanelProps {
  readonly getTargets: () => readonly SearchableTarget[];
  readonly onSelectTarget: (target: SearchableTarget) => void;
}

export function SearchPanel({ getTargets, onSelectTarget }: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listboxId = useId();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

      if (e.key === "/" && !isEditing) {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const matches = useMemo(() => {
    if (!open) return [];
    const normalized = query.trim().toLowerCase();
    const all = getTargets();
    if (!normalized) return all.slice(0, 12);

    const ranked: Array<{ readonly item: SearchableTarget; readonly score: number }> = [];
    for (const item of all) {
      const score = scoreSearchMatch(item, normalized);
      if (score !== null) ranked.push({ item, score });
    }
    ranked.sort((a, b) => a.score - b.score);
    return ranked.slice(0, 12).map((entry) => entry.item);
  }, [getTargets, open, query]);

  const clampedActive = matches.length > 0 ? Math.min(activeIndex, matches.length - 1) : -1;

  const commitSelection = (item: SearchableTarget) => {
    onSelectTarget(item);
    setQuery(item.name);
    setOpen(false);
    inputRef.current?.blur();
  };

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
        aria-expanded={open && matches.length > 0}
        aria-controls={listboxId}
        aria-activedescendant={
          clampedActive >= 0 ? `${listboxId}-opt-${String(clampedActive)}` : undefined
        }
        aria-label="Search celestial objects"
        value={query}
        onFocus={() => {
          setOpen(true);
          setActiveIndex(0);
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
        className={`pl-8 ${query.length > 0 ? "pr-8" : "pr-3 sm:pr-8"}`}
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
          className="absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded p-1 text-(--skyra-text-muted) hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary) focus-visible:outline-2 focus-visible:outline-(--skyra-focus-ring)"
        >
          <X size={13} strokeWidth={1.5} aria-hidden="true" />
        </button>
      ) : (
        <kbd
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-(--skyra-border) px-1.5 py-0.5 text-[10px] text-(--skyra-text-muted) sm:inline-block"
        >
          /
        </kbd>
      )}

      {open && matches.length > 0 && (
        <HudPanel
          variant="control"
          className="absolute top-full left-0 z-30 mt-1.5 max-h-80 w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto p-1.5 sm:w-92"
        >
          <ul id={listboxId} role="listbox">
            {matches.map((item, idx) => {
              const isSelected = idx === clampedActive;
              const fallbackSubtitle =
                item.kind === "constellation"
                  ? "Constellation"
                  : item.kind === "comet"
                    ? "Comet"
                    : item.kind === "meteor"
                      ? "Meteor Shower"
                      : item.kind === "satellite"
                        ? "Earth Satellite"
                        : item.kind === "planet"
                          ? "Solar System"
                          : item.kind === "dso"
                            ? "Deep-Sky Object"
                            : "Star";
              const subtitle = item.subtitle ?? fallbackSubtitle;
              return (
                <li
                  key={item.id}
                  id={`${listboxId}-opt-${String(idx)}`}
                  role="option"
                  aria-selected={isSelected}
                >
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      commitSelection(item);
                    }}
                    className={`flex w-full items-center gap-3 rounded-(--skyra-radius-item) px-2.5 py-2 text-left text-(--skyra-text-primary) transition-colors ${
                      isSelected
                        ? "bg-(--skyra-surface-active)"
                        : "hover:bg-(--skyra-surface-hover)"
                    }`}
                  >
                    <SearchResultIcon item={item} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold leading-snug text-(--skyra-text-primary)">
                        {item.name}
                      </p>
                      <p className="truncate text-[11px] leading-tight text-(--skyra-text-muted)">
                        {subtitle}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] tabular-nums text-(--skyra-text-muted)">
                      {item.kind === "constellation"
                        ? "Const."
                        : item.kind === "satellite"
                          ? "SAT"
                          : item.kind === "planet" && item.altitudeDeg !== undefined
                            ? `${item.altitudeDeg >= 0 ? "+" : ""}${item.altitudeDeg.toFixed(0)}°`
                            : `m ${item.magnitude.toFixed(1)}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </HudPanel>
      )}
    </div>
  );
}
