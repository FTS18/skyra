export {
  CURATED_COMPARE_TARGETS,
  REEL_CATEGORIES,
  SDO_CHANNELS,
  WALLPAPER_CATEGORIES,
  type CompareTargetSpec,
  type MediaCategoryDef,
  type SdoChannelConfig
} from "./cosmosTargets.ts";

export type CosmosTab = "today" | "live" | "compare" | "reels";

export type SurveyBandId =
  | "dss2"
  | "panstarrs"
  | "legacy"
  | "2mass"
  | "wise"
  | "halpha"
  | "xray";

export interface SurveyBandConfig {
  readonly id: SurveyBandId;
  readonly label: string;
  readonly shortLabel: string;
  readonly spectrum: string;
  readonly explainer: string;
  readonly credit: string;
  readonly hipsId?: string;
  readonly minDecDeg?: number;
  readonly maxDecDeg?: number;
  readonly provider: "hips2fits" | "legacy";
}

export const SURVEY_BANDS: readonly SurveyBandConfig[] = [
  {
    id: "dss2",
    label: "Visible (DSS2)",
    shortLabel: "Visible",
    spectrum: "Optical",
    explainer: "True optical sky plates revealing starlight and reflective dust.",
    credit: "CDS / DSS2",
    hipsId: "CDS/P/DSS2/color",
    provider: "hips2fits"
  },
  {
    id: "panstarrs",
    label: "Pan-STARRS Optical",
    shortLabel: "Pan-STARRS",
    spectrum: "Deep Optical",
    explainer: "Sharp 1.8 m Hawaii survey resolving faint galaxies and fine filaments (Dec > -30°).",
    credit: "STScI / Pan-STARRS DR1",
    hipsId: "CDS/P/PanSTARRS/DR1/color-z-zg-g",
    minDecDeg: -30,
    provider: "hips2fits"
  },
  {
    id: "legacy",
    label: "Legacy DR10",
    shortLabel: "Legacy",
    spectrum: "Deep Optical",
    explainer: "DECam deep extragalactic cutout ideal for faint galaxies and outer halos.",
    credit: "DESI Legacy Surveys",
    provider: "legacy"
  },
  {
    id: "2mass",
    label: "Near-IR (2MASS)",
    shortLabel: "Near-IR",
    spectrum: "Infrared",
    explainer: "Near-infrared light penetrates opaque dust lanes to expose hidden young stars.",
    credit: "CDS / 2MASS",
    hipsId: "CDS/P/2MASS/color",
    provider: "hips2fits"
  },
  {
    id: "wise",
    label: "Mid-IR (AllWISE)",
    shortLabel: "Mid-IR",
    spectrum: "Thermal IR",
    explainer: "Mid-infrared reveals warm glowing dust clouds and cold star-forming cocoons.",
    credit: "NASA / WISE / CDS",
    hipsId: "CDS/P/allWISE/color",
    provider: "hips2fits"
  },
  {
    id: "halpha",
    label: "H-alpha (Ionized Gas)",
    shortLabel: "H-alpha",
    spectrum: "656 nm Emission",
    explainer: "Isolates glowing hydrogen gas energized by hot massive stars.",
    credit: "Finkbeiner / CDS",
    hipsId: "CDS/P/Finkbeiner",
    provider: "hips2fits"
  },
  {
    id: "xray",
    label: "X-Ray (ROSAT)",
    shortLabel: "X-Ray",
    spectrum: "High-Energy",
    explainer: "Traces million-degree plasma, supernova shocks, and active stellar remnants.",
    credit: "ROSAT / CDS",
    hipsId: "CDS/P/RASS",
    provider: "hips2fits"
  }
];

export function isBandAvailableForDec(band: SurveyBandConfig, decDeg: number): boolean {
  if (band.minDecDeg !== undefined && decDeg < band.minDecDeg) return false;
  if (band.maxDecDeg !== undefined && decDeg > band.maxDecDeg) return false;
  return true;
}

export function buildSurveyCutoutUrl(
  bandId: SurveyBandId,
  raDeg: number,
  decDeg: number,
  fovDeg: number,
  sizePx = 768
): string {
  const band = SURVEY_BANDS.find((b) => b.id === bandId) ?? SURVEY_BANDS[0];
  const clampedFov = Math.max(0.05, Math.min(30, fovDeg));
  const clampedSize = Math.max(256, Math.min(1024, Math.round(sizePx)));

  if (band?.provider === "legacy") {
    const pixscale = Math.max(0.262, (clampedFov * 3600) / clampedSize);
    const params = new URLSearchParams({
      ra: raDeg.toFixed(5),
      dec: decDeg.toFixed(5),
      layer: "ls-dr10",
      pixscale: pixscale.toFixed(3),
      size: String(clampedSize)
    });
    return `https://www.legacysurvey.org/viewer/cutout.jpg?${params.toString()}`;
  }

  const hipsId = band?.hipsId ?? "CDS/P/DSS2/color";
  const params = new URLSearchParams({
    hips: hipsId,
    ra: raDeg.toFixed(5),
    dec: decDeg.toFixed(5),
    fov: clampedFov.toFixed(4),
    width: String(clampedSize),
    height: String(clampedSize),
    projection: "TAN",
    coordsys: "icrs",
    format: "jpg"
  });
  return `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?${params.toString()}`;
}
