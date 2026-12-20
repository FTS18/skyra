import type {
  OverlayConstellationInput,
  PhotoOverlayAnnotations,
  PlateSolveSolution
} from "@skyra/astro-core";
import { ChevronDown, ChevronUp, Target } from "lucide-react";
import { useMemo, useState } from "react";
import type { SearchableTarget } from "../sky-hud/SearchPanel.tsx";
import {
  buildSearchableFromConstellation,
  buildSearchableFromProjectedBody,
  buildSearchableFromProjectedDso,
  buildSearchableFromProjectedStar,
  formatCatalogStarTitle
} from "./matcherUtils.ts";

export interface IdentifiedTagsSectionProps {
  readonly solution: PlateSolveSolution;
  readonly annotations: PhotoOverlayAnnotations | null;
  readonly constellations: readonly OverlayConstellationInput[];
  readonly onSelectTarget: (target: SearchableTarget) => void;
}

export function IdentifiedTagsSection({
  solution,
  annotations,
  constellations,
  onSelectTarget
}: IdentifiedTagsSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");

  const allNamedStars = useMemo(
    () =>
      [...solution.visibleCatalogStars]
        .filter((s) => s.name !== null)
        .sort((a, b) => a.magnitude - b.magnitude),
    [solution.visibleCatalogStars]
  );

  const matchedConstellations = useMemo(() => {
    if (!annotations) return [];
    return annotations.constellationLabels
      .map((lbl) => {
        const item = constellations.find((c) => c.id === lbl.id || c.name === lbl.name);
        return item ? { item, partial: lbl.partial } : null;
      })
      .filter(
        (entry): entry is { readonly item: OverlayConstellationInput; readonly partial: boolean } =>
          entry !== null
      );
  }, [annotations, constellations]);

  const allDsos = annotations?.dsos ?? [];
  const planetChips = solution.referenceBodies;
  const totalCount =
    planetChips.length + matchedConstellations.length + allDsos.length + allNamedStars.length;

  if (totalCount === 0) return null;

  const q = filterQuery.trim().toLowerCase();
  const visibleStars = (expanded ? allNamedStars : allNamedStars.slice(0, 8)).filter((s) => {
    if (!q) return true;
    const catTag = s.catalogId < 2_000_000 ? `hip ${String(s.catalogId)}` : `tyc ${String(s.catalogId)}`;
    return (s.name ?? "").toLowerCase().includes(q) || catTag.includes(q);
  });
  const visibleConstellations = (
    expanded ? matchedConstellations : matchedConstellations.slice(0, 6)
  ).filter(({ item }) => !q || item.name.toLowerCase().includes(q) || item.id.toLowerCase().includes(q));
  const visibleDsos = (expanded ? allDsos : allDsos.slice(0, 6)).filter(
    (d) => !q || d.name.toLowerCase().includes(q) || d.dsoType.toLowerCase().includes(q)
  );
  const visibleBodies = planetChips.filter((b) => !q || b.name.toLowerCase().includes(q));

  return (
    <div className="rounded-xl bg-(--skyra-surface-hover)/25 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-(--skyra-text-muted)">
          <Target size={13} strokeWidth={1.5} aria-hidden="true" />
          Identified in Frame ({String(totalCount)})
        </span>
        {totalCount > 14 && (
          <button
            type="button"
            onClick={() => {
              setExpanded((prev) => !prev);
            }}
            className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-(--skyra-accent) transition-colors hover:bg-(--skyra-surface-hover)/60"
          >
            {expanded ? "Show less" : "Show all"}
            {expanded ? (
              <ChevronUp size={11} strokeWidth={1.6} aria-hidden="true" />
            ) : (
              <ChevronDown size={11} strokeWidth={1.6} aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {expanded && (
        <input
          type="text"
          value={filterQuery}
          onChange={(e) => {
            setFilterQuery(e.target.value);
          }}
          placeholder="Filter stars, DSOs, HIP/TYC..."
          aria-label="Filter identified objects in frame"
          className="mb-2 w-full rounded-lg bg-(--skyra-bg-canvas)/60 px-2.5 py-1 text-[11px] text-(--skyra-text-primary) placeholder:text-(--skyra-text-muted) focus:outline-1 focus:outline-(--skyra-accent)"
        />
      )}

      <div className={`flex flex-wrap gap-1.5 ${expanded ? "max-h-48 overflow-y-auto pr-0.5" : ""}`}>
        {visibleBodies.map((body) => (
          <button
            key={`match-body-${body.id}`}
            type="button"
            onClick={() => {
              onSelectTarget(buildSearchableFromProjectedBody(body));
            }}
            className="rounded-lg bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-300 transition-colors hover:bg-emerald-500/25"
          >
            {body.name}
          </button>
        ))}
        {visibleConstellations.map(({ item, partial }) => (
          <button
            key={`match-const-${item.id}-${item.name}`}
            type="button"
            onClick={() => {
              onSelectTarget(buildSearchableFromConstellation(item));
            }}
            data-tip={partial ? `Part of ${item.name} (${item.id})` : `Full constellation ${item.name} (${item.id})`}
            className="rounded-lg bg-(--skyra-accent)/15 px-2 py-1 text-[11px] font-medium text-(--skyra-accent) transition-colors hover:bg-(--skyra-accent)/25"
          >
            {partial ? `${item.name} (part)` : item.name}
          </button>
        ))}
        {visibleDsos.map((dso) => (
          <button
            key={`match-dso-${dso.id}`}
            type="button"
            onClick={() => {
              onSelectTarget(buildSearchableFromProjectedDso(dso));
            }}
            data-tip={`${dso.dsoType} · Mag ${dso.magnitude.toFixed(1)}`}
            className="rounded-lg bg-amber-400/15 px-2 py-1 text-[11px] font-medium text-amber-200 transition-colors hover:bg-amber-400/25"
          >
            {dso.name}
          </button>
        ))}
        {visibleStars.map((star) => {
          const catTag =
            star.catalogId < 2_000_000 ? `HIP ${String(star.catalogId)}` : `TYC ${String(star.catalogId)}`;
          return (
            <button
              key={`match-star-${String(star.catalogId)}`}
              type="button"
              onClick={() => {
                onSelectTarget(buildSearchableFromProjectedStar(star));
              }}
              data-tip={`${catTag} · Mag ${star.magnitude.toFixed(2)}`}
              className="rounded-lg bg-(--skyra-surface-hover)/45 px-2 py-1 text-[11px] text-(--skyra-text-secondary) transition-colors hover:bg-(--skyra-surface-hover) hover:text-(--skyra-text-primary)"
            >
              {formatCatalogStarTitle(star)}
              {expanded ? <span className="ml-1 text-[9.5px] text-(--skyra-text-muted)">{catTag}</span> : null}
            </button>
          );
        })}
      </div>

      {(solution.unmatchedTransients?.length ?? 0) > 0 && (
        <div className="mt-2 border-t border-(--skyra-border)/60 pt-2">
          <div className="text-[10px] font-medium uppercase tracking-[0.05em] text-purple-300">
            {String(solution.unmatchedTransients?.length ?? 0)} Unmatched Bright Source
            {(solution.unmatchedTransients?.length ?? 0) === 1 ? "" : "s"}
          </div>
          <p className="mt-0.5 text-[10.5px] text-(--skyra-text-muted)">
            Highlighted in violet diamonds — possible asteroid, satellite, comet, or nova.
          </p>
        </div>
      )}
    </div>
  );
}
