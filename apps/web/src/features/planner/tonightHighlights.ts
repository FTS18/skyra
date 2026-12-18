import type { CartesianVec3 } from "@skyra/astro-core";
import type { SearchableTarget } from "../../hooks/useSkyraEngine.ts";
import type { TonightHighlightItem } from "./TonightHighlightsSection.tsx";

export type ObservingEquipment = "all" | "naked" | "binoculars" | "telescope";

export interface GuidedWizardOptions {
  readonly bortleClass: number;
  readonly equipment: ObservingEquipment;
  readonly moonUnitPosition?: CartesianVec3 | null;
}

const SHOWCASE_DSO_NAMES = new Set([
  "M 42 (Orion Nebula)",
  "M 31 (Andromeda Galaxy)",
  "M 45 (Pleiades)",
  "M 13 (Hercules Globular Cluster)",
  "M 8 (Lagoon Nebula)",
  "M 57 (Ring Nebula)",
  "M 27 (Dumbbell Nebula)",
  "M 51 (Whirlpool Galaxy)",
  "NGC 3372 (Eta Carinae Nebula)",
  "M 44 (Beehive Cluster)"
]);

const MAX_WIZARD_TARGETS = 8;
const RAD_TO_DEG = 180 / Math.PI;

function altitudeOf(target: SearchableTarget): number {
  return target.altitudeDeg ?? -90;
}

function angularSepDeg(a: CartesianVec3, b: CartesianVec3): number {
  const dot = a.x * b.x + a.y * b.y + a.z * b.z;
  return Math.acos(Math.max(-1, Math.min(1, dot))) * RAD_TO_DEG;
}

function equipmentMagLimit(equipment: ObservingEquipment, bortleClass: number): number {
  const bortlePenalty = Math.max(0, bortleClass - 2) * 0.42;
  switch (equipment) {
    case "naked":
      return 6.2 - bortlePenalty;
    case "binoculars":
      return 8.6 - bortlePenalty * 0.6;
    case "telescope":
      return 12.2 - bortlePenalty * 0.35;
    default:
      return 9.2 - bortlePenalty * 0.5;
  }
}

export function selectTonightHighlights(
  targets: readonly SearchableTarget[],
  options: GuidedWizardOptions = { bortleClass: 2, equipment: "all" }
): readonly TonightHighlightItem[] {
  const magLimit = equipmentMagLimit(options.equipment, options.bortleClass);
  const scored: { readonly target: SearchableTarget; readonly score: number; readonly badge: string }[] = [];
  const seenIds = new Set<string>();

  for (const target of targets) {
    if (target.name === "Sun" || target.kind === "constellation" || target.kind === "satellite") continue;
    const alt = altitudeOf(target);
    if (alt < 10) continue;
    if (target.kind === "star" && target.magnitude > 1.35) continue;
    if (target.kind !== "meteor" && target.magnitude > magLimit) continue;
    if (target.kind === "meteor" && target.magnitude >= 1) continue;
    if (seenIds.has(target.id)) continue;
    seenIds.add(target.id);

    const moonSep =
      options.moonUnitPosition && target.id !== "moon"
        ? angularSepDeg(target.unitPosition, options.moonUnitPosition)
        : null;

    let priority = alt * 0.9 - target.magnitude * 6.5;
    if (target.kind === "planet") priority += 36;
    if (target.kind === "comet") priority += 32;
    if (target.kind === "meteor") priority += (target.meteorZhr ?? 20) * 0.35;
    if (target.kind === "dso") {
      priority += SHOWCASE_DSO_NAMES.has(target.name) ? 28 : 12;
      if (options.equipment === "telescope") priority += 20;
      if (options.equipment === "binoculars") priority += 12;
    }
    if (moonSep !== null) {
      if (moonSep < 18) priority -= 28;
      else if (moonSep > 45) priority += 10;
    }

    const parts: string[] = [];
    if (target.kind === "planet") {
      parts.push(target.id === "moon" ? "Lunar Disc" : `Planet m${target.magnitude.toFixed(1)}`);
    } else if (target.kind === "meteor") {
      parts.push(`Active ZHR ${(target.meteorZhr ?? 0).toFixed(0)}`);
    } else if (target.kind === "comet") {
      parts.push(`Comet m${target.magnitude.toFixed(1)}`);
    } else {
      parts.push(`${target.dsoType ?? "Bright Star"} m${target.magnitude.toFixed(1)}`);
    }
    parts.push(`Alt ${alt.toFixed(0)}°`);
    if (moonSep !== null && target.id !== "moon") {
      parts.push(`Moon ${moonSep.toFixed(0)}°`);
    }

    scored.push({ target, score: priority, badge: parts.join(" · ") });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, MAX_WIZARD_TARGETS).map(({ target, badge }) => ({ target, badge }));
}
