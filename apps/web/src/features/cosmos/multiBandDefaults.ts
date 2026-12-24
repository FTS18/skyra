import { CURATED_COMPARE_TARGETS, type CompareTargetSpec, type SurveyBandConfig } from "./cosmosCatalog.ts";

export const DEFAULT_COMPARE_TARGET: CompareTargetSpec = CURATED_COMPARE_TARGETS[0] ?? {
  id: "m42",
  name: "M42 Orion Nebula",
  subtitle: "Stellar nursery · 1,344 ly",
  raDeg: 83.8221,
  decDeg: -5.3911,
  fovDeg: 0.9,
  defaultBandA: "dss2",
  defaultBandB: "2mass"
};

export const FALLBACK_BAND_A: SurveyBandConfig = {
  id: "dss2",
  label: "Visible (DSS2)",
  shortLabel: "Visible",
  spectrum: "Optical",
  explainer: "True optical sky plates revealing starlight and reflective dust.",
  credit: "CDS / DSS2",
  hipsId: "CDS/P/DSS2/color",
  provider: "hips2fits"
};

export const FALLBACK_BAND_B: SurveyBandConfig = {
  id: "2mass",
  label: "Near-IR (2MASS)",
  shortLabel: "Near-IR",
  spectrum: "Infrared",
  explainer: "Near-infrared light penetrates opaque dust lanes to expose hidden young stars.",
  credit: "CDS / 2MASS",
  hipsId: "CDS/P/2MASS/color",
  provider: "hips2fits"
};
