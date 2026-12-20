import {
  raDecToUnitCartesian,
  type CameraProjectionModel,
  type FramingConfig,
  type OverlayConstellationInput,
  type PlateSolveSolution,
  type ProjectedCatalogStar,
  type ProjectedDsoAnnotation,
  type ProjectedReferenceBody
} from "@skyra/astro-core";
import type { SearchableTarget } from "../sky-hud/SearchPanel.tsx";
import type { PlateIndexSource } from "../../workers/plateSolverProtocol.ts";
import type { PlateFovHintMode, PlateSolveStatus } from "../../hooks/usePlateSolver.ts";

export interface FovHintPreset {
  readonly id: string;
  readonly label: string;
  readonly value: PlateFovHintMode;
  readonly tip: string;
}

export const FOV_HINT_PRESETS: readonly FovHintPreset[] = [
  { id: "auto", label: "Auto", value: "auto", tip: "Use camera EXIF focal length if present, else blind search" },
  { id: "blind", label: "Blind", value: "blind", tip: "Ignore EXIF and search all angular scales" },
  { id: "w80", label: "80°", value: 80, tip: "Phone ultrawide (~14mm eq)" },
  { id: "w65", label: "65°", value: 65, tip: "Phone 1x main (~24mm eq)" },
  { id: "n36", label: "36°", value: 36, tip: "Standard 35mm-40mm lens" },
  { id: "n22", label: "22°", value: 22, tip: "50mm lens / compact astrograph" },
  { id: "t12", label: "12°", value: 12, tip: "100mm telephoto" },
  { id: "t8", label: "8°", value: 8, tip: "200mm lens / finder scope" },
  { id: "t3", label: "3°", value: 3, tip: "400mm–600mm telephoto / refractor (Mid/Deep HYG)" },
  { id: "t15", label: "1.5°", value: 1.5, tip: "800mm–1200mm telescope (Deep 118k, auto-tries both parities)" },
  { id: "t05", label: "0.5°", value: 0.5, tip: "Narrow telescope field ~30′ (Deep 118k mag ≤ 12.8; optional Tycho-2 pack for dense coverage)" },
  { id: "t03", label: "0.3°", value: 0.3, tip: "Ultra-narrow ~18′ field (best with optional Tycho-2 pack)" }
];

export const SOLVER_STAGE_LABELS: Readonly<Record<PlateSolveStatus, string>> = {
  idle: "Ready",
  decoding: "Decoding image / FITS and reading EXIF...",
  extracting: "Detecting stars (dpsmooth, saddle deblend, windowed centroid)...",
  "loading-catalog": "Loading Wide 23k-star KD-tree index...",
  "loading-mid": "Loading Mid 96k-star KD-tree index...",
  "loading-deep": "Loading Deep 118k-star KD-tree index...",
  "loading-tycho": "Loading installed Tycho-2 telescope pack...",
  indexing: "Building fallback quad index (first run only)...",
  solving: "Matching 4-star sky patterns (Bayesian verify)...",
  "cloud-solving": "Solving on Skyra Cloud (~20 KB star list)...",
  projecting: "Projecting constellations, DSOs and transients...",
  solved: "Sky region matched",
  unmatched: "No pattern match",
  error: "Image load failed"
};

export function formatIndexSourceLabel(source: PlateIndexSource | null | undefined): string {
  if (source === "gaia_03") return "Gaia DR3 0.14°–0.5°";
  if (source === "tycho_05") return "Tycho-2 0.2°–0.5°";
  if (source === "tycho_10") return "Tycho-2 0.5°–1.1°";
  if (source === "tycho_20") return "Tycho-2 1.0°–2.1°";
  if (source === "deep") return "Deep 118k";
  if (source === "mid") return "Mid 96k";
  if (source === "wide") return "Wide 23k";
  if (source === "core") return "Core 41k";
  return "Runtime 8.9k";
}

export function formatProjectionLabel(solution: PlateSolveSolution): string {
  const kind = solution.projection.projectionKind ?? "tan-sip";
  if (kind === "equisolid") return "Equisolid";
  if (kind === "equidistant") return "Equidistant";
  if (kind === "stereographic") return "Stereographic";
  if (solution.projection.sip) return `TAN-SIP o${String(solution.projection.sip.order)}`;
  return "TAN + k1";
}

export function triggerTextDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

export function formatRaHms(raHours: number): string {
  const norm = ((raHours % 24) + 24) % 24;
  const h = Math.floor(norm);
  const remMin = (norm - h) * 60;
  const m = Math.floor(remMin);
  const s = Math.round((remMin - m) * 60);
  const finalS = s >= 60 ? 0 : s;
  const carryM = s >= 60 ? m + 1 : m;
  const finalM = carryM >= 60 ? 0 : carryM;
  const finalH = carryM >= 60 ? (h + 1) % 24 : h;
  return `${String(finalH).padStart(2, "0")}h ${String(finalM).padStart(2, "0")}m ${String(finalS).padStart(2, "0")}s`;
}

export function formatDecDms(decDeg: number): string {
  const sign = decDeg >= 0 ? "+" : "-";
  const abs = Math.abs(decDeg);
  const d = Math.floor(abs);
  const m = Math.round((abs - d) * 60);
  const finalM = m >= 60 ? 0 : m;
  const finalD = m >= 60 ? d + 1 : d;
  return `${sign}${String(finalD).padStart(2, "0")}° ${String(finalM).padStart(2, "0")}'`;
}

export function formatEquivalent35mm(fovHeightDeg: number): number {
  const halfRad = (Math.max(0.5, Math.min(150, fovHeightDeg)) * Math.PI) / 360;
  return Math.round(24 / (2 * Math.tan(halfRad)));
}

export function bvToStarColor(bv: number): string {
  if (bv < 0.05) return "#bae6fd";
  if (bv < 0.35) return "#e2e8f0";
  if (bv < 0.75) return "#fef3c7";
  if (bv < 1.15) return "#fde68a";
  return "#fdba74";
}

export function formatCatalogStarTitle(star: Pick<ProjectedCatalogStar, "catalogId" | "name">): string {
  if (star.name && star.name.trim().length > 0) return star.name;
  return star.catalogId < 2_000_000
    ? `HIP ${String(star.catalogId)}`
    : `TYC ${String(star.catalogId)}`;
}

export function buildSearchableFromProjectedStar(star: ProjectedCatalogStar): SearchableTarget {
  const name = formatCatalogStarTitle(star);
  return {
    id: `star-${String(star.catalogId)}`,
    rawNumericId: star.catalogId,
    name,
    subtitle: `Star · Mag ${star.magnitude.toFixed(1)}`,
    searchHint: star.catalogId < 2_000_000 ? `HIP ${String(star.catalogId)}` : "",
    kind: "star",
    magnitude: star.magnitude,
    unitPosition: raDecToUnitCartesian(star.raHours, star.decDeg)
  };
}

export function buildSearchableFromProjectedDso(dso: ProjectedDsoAnnotation): SearchableTarget {
  return {
    id: dso.id,
    name: dso.name,
    subtitle: `${dso.dsoType} · Mag ${dso.magnitude.toFixed(1)}`,
    searchHint: dso.dsoType,
    kind: "dso",
    magnitude: dso.magnitude,
    unitPosition: raDecToUnitCartesian(dso.raHours, dso.decDeg),
    dsoType: dso.dsoType
  };
}

export function buildSearchableFromProjectedBody(body: ProjectedReferenceBody): SearchableTarget {
  return {
    id: body.id,
    name: body.name,
    subtitle: `${body.kind === "moon" ? "Natural Satellite" : "Planet"} · Mag ${body.magnitude.toFixed(1)}`,
    searchHint: body.kind,
    kind: "planet",
    magnitude: body.magnitude,
    unitPosition: raDecToUnitCartesian(body.raHours, body.decDeg)
  };
}

export function buildSearchableFromConstellation(
  item: OverlayConstellationInput
): SearchableTarget {
  return {
    id: `const-${item.id}-${item.name}`,
    name: item.name,
    subtitle: "Constellation",
    searchHint: item.id,
    kind: "constellation",
    magnitude: 1.5,
    unitPosition: item.center
  };
}

export function buildSyncedOpticsFraming(
  solution: PlateSolveSolution,
  current: FramingConfig
): FramingConfig {
  const fovRad = (Math.max(0.5, Math.min(145, solution.fovHeightDeg)) * Math.PI) / 180;
  const equivFocalMm = Math.round(
    Math.max(8, Math.min(6000, current.sensorHeightMm / (2 * Math.tan(fovRad * 0.5))))
  );
  let normalizedRoll = Math.round(solution.rollDeg) % 360;
  if (normalizedRoll > 180) normalizedRoll -= 360;
  if (normalizedRoll < -180) normalizedRoll += 360;
  return {
    ...current,
    enabled: true,
    mode: "sensor",
    focalLengthMm: equivFocalMm,
    rotationDeg: normalizedRoll
  };
}

export function buildProjectionSummaryLine(projection: CameraProjectionModel, solution: PlateSolveSolution): string {
  return `${String(projection.width)}×${String(projection.height)} · ${solution.fovWidthDeg.toFixed(1)}° × ${solution.fovHeightDeg.toFixed(1)}°`;
}
