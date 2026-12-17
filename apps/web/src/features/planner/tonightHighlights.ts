import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";
import type { TonightHighlightItem } from "./TonightHighlightsSection.tsx";

const SHOWCASE_DSO_NAMES = [
  "M 42 (Orion Nebula)",
  "M 31 (Andromeda Galaxy)",
  "M 45 (Pleiades)",
  "M 13 (Hercules Globular Cluster)",
  "M 8 (Lagoon Nebula)",
  "M 57 (Ring Nebula)"
] as const;

const MAX_HIGHLIGHTS = 5;

function altitudeOf(target: SearchableTarget): number {
  return target.altitudeDeg ?? -90;
}

function pushUnique(
  items: TonightHighlightItem[],
  seenIds: Set<string>,
  target: SearchableTarget,
  badge: string
): boolean {
  if (items.length >= MAX_HIGHLIGHTS || seenIds.has(target.id)) {
    return false;
  }
  seenIds.add(target.id);
  items.push({ target, badge });
  return true;
}

export function selectTonightHighlights(
  targets: readonly SearchableTarget[]
): readonly TonightHighlightItem[] {
  const items: TonightHighlightItem[] = [];
  const seenIds = new Set<string>();

  const planets = targets
    .filter(
      (target) =>
        target.kind === "planet" && target.name !== "Sun" && altitudeOf(target) > 5
    )
    .sort((a, b) => a.magnitude - b.magnitude);

  for (const planet of planets.slice(0, 2)) {
    const altLabel = `${altitudeOf(planet).toFixed(0)}°`;
    const badge =
      planet.name === "Moon"
        ? `Moon · Alt ${altLabel}`
        : `Planet · Mag ${planet.magnitude.toFixed(1)} · Alt ${altLabel}`;
    pushUnique(items, seenIds, planet, badge);
  }

  const activeShowers = targets
    .filter(
      (target) =>
        target.kind === "meteor" && target.magnitude < 1 && altitudeOf(target) > 0
    )
    .sort((a, b) => (b.meteorZhr ?? 0) - (a.meteorZhr ?? 0));

  for (const shower of activeShowers.slice(0, 1)) {
    const detail =
      shower.meteorZhr !== undefined
        ? `Active Shower · ZHR ${shower.meteorZhr.toFixed(0)}`
        : "Active Meteor Shower";
    pushUnique(items, seenIds, shower, detail);
  }

  const brightComets = targets
    .filter(
      (target) =>
        target.kind === "comet" && altitudeOf(target) > 5 && target.magnitude <= 10
    )
    .sort((a, b) => a.magnitude - b.magnitude);

  for (const comet of brightComets.slice(0, 1)) {
    pushUnique(
      items,
      seenIds,
      comet,
      `Comet · Mag ${comet.magnitude.toFixed(1)} · Alt ${altitudeOf(comet).toFixed(0)}°`
    );
  }

  const visibleDsos = targets.filter(
    (target) => target.kind === "dso" && altitudeOf(target) > 10
  );

  for (const showcaseName of SHOWCASE_DSO_NAMES) {
    if (items.length >= MAX_HIGHLIGHTS) break;
    const match = visibleDsos.find((target) => target.name === showcaseName);
    if (match) {
      pushUnique(
        items,
        seenIds,
        match,
        `${match.dsoType ?? "Deep Sky"} · Alt ${altitudeOf(match).toFixed(0)}°`
      );
    }
  }

  if (items.length < MAX_HIGHLIGHTS) {
    const brightDsos = [...visibleDsos]
      .filter((target) => target.magnitude <= 6.5)
      .sort((a, b) => a.magnitude - b.magnitude);
    for (const dso of brightDsos) {
      if (items.length >= MAX_HIGHLIGHTS) break;
      pushUnique(
        items,
        seenIds,
        dso,
        `${dso.dsoType ?? "Deep Sky"} · Alt ${altitudeOf(dso).toFixed(0)}°`
      );
    }
  }

  if (items.length < MAX_HIGHLIGHTS) {
    const brightStars = targets
      .filter(
        (target) =>
          target.kind === "star" && altitudeOf(target) > 15 && target.magnitude <= 1.2
      )
      .sort((a, b) => a.magnitude - b.magnitude);
    for (const star of brightStars) {
      if (items.length >= MAX_HIGHLIGHTS) break;
      pushUnique(
        items,
        seenIds,
        star,
        `Bright Star · Mag ${star.magnitude.toFixed(1)} · Alt ${altitudeOf(star).toFixed(0)}°`
      );
    }
  }

  return items;
}
