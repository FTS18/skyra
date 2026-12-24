import type { SurveyBandId } from "./cosmosCatalog.ts";

export interface CompareTargetSpec {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly fovDeg: number;
  readonly defaultBandA?: SurveyBandId;
  readonly defaultBandB?: SurveyBandId;
}

export const CURATED_COMPARE_TARGETS: readonly CompareTargetSpec[] = [
  {
    id: "m42",
    name: "M42 Orion Nebula",
    subtitle: "Stellar nursery · 1,344 ly",
    raDeg: 83.8221,
    decDeg: -5.3911,
    fovDeg: 0.9,
    defaultBandA: "dss2",
    defaultBandB: "2mass"
  },
  {
    id: "m16",
    name: "M16 Pillars of Creation",
    subtitle: "Eagle Nebula · 5,700 ly",
    raDeg: 274.7008,
    decDeg: -13.8067,
    fovDeg: 0.45,
    defaultBandA: "dss2",
    defaultBandB: "wise"
  },
  {
    id: "m1",
    name: "M1 Crab Nebula",
    subtitle: "Supernova remnant · 6,500 ly",
    raDeg: 83.6331,
    decDeg: 22.0145,
    fovDeg: 0.22,
    defaultBandA: "panstarrs",
    defaultBandB: "2mass"
  },
  {
    id: "m31",
    name: "M31 Andromeda Galaxy",
    subtitle: "Spiral galaxy · 2.54M ly",
    raDeg: 10.6847,
    decDeg: 41.2687,
    fovDeg: 2.8,
    defaultBandA: "dss2",
    defaultBandB: "wise"
  },
  {
    id: "m51",
    name: "M51 Whirlpool Galaxy",
    subtitle: "Interacting spiral · 23M ly",
    raDeg: 202.4696,
    decDeg: 47.1953,
    fovDeg: 0.35,
    defaultBandA: "panstarrs",
    defaultBandB: "wise"
  },
  {
    id: "m8",
    name: "M8 Lagoon Nebula",
    subtitle: "Emission nebula · 4,100 ly",
    raDeg: 270.9042,
    decDeg: -24.3867,
    fovDeg: 1.2,
    defaultBandA: "dss2",
    defaultBandB: "halpha"
  },
  {
    id: "ngc2237",
    name: "Rosette Nebula",
    subtitle: "NGC 2237 · 5,200 ly",
    raDeg: 98.0958,
    decDeg: 4.9483,
    fovDeg: 1.8,
    defaultBandA: "dss2",
    defaultBandB: "wise"
  },
  {
    id: "ngc3372",
    name: "Carina Nebula",
    subtitle: "NGC 3372 · 8,500 ly",
    raDeg: 161.265,
    decDeg: -59.867,
    fovDeg: 2.0,
    defaultBandA: "dss2",
    defaultBandB: "wise"
  },
  {
    id: "ngc6992",
    name: "Eastern Veil Nebula",
    subtitle: "Supernova loop · 2,400 ly",
    raDeg: 314.0875,
    decDeg: 31.7167,
    fovDeg: 1.3,
    defaultBandA: "dss2",
    defaultBandB: "xray"
  }
];

export interface SdoChannelConfig {
  readonly id: string;
  readonly label: string;
  readonly wavelength: string;
  readonly tempLabel: string;
  readonly description: string;
  readonly imageUrl: string;
}

export const SDO_CHANNELS: readonly SdoChannelConfig[] = [
  {
    id: "0171",
    label: "Gold Corona",
    wavelength: "171 Å",
    tempLabel: "~600,000 K",
    description: "Quiet solar corona and sweeping magnetic coronal loops (Fe IX).",
    imageUrl: "https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_0171.jpg"
  },
  {
    id: "0193",
    label: "Hot Corona",
    wavelength: "193 Å",
    tempLabel: "~1.2M K",
    description: "Active flare regions and dark coronal holes driving solar wind (Fe XII/XXIV).",
    imageUrl: "https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_0193.jpg"
  },
  {
    id: "0304",
    label: "Prominences",
    wavelength: "304 Å",
    tempLabel: "~50,000 K",
    description: "Solar chromosphere highlighting plasma filaments and eruptions (He II).",
    imageUrl: "https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_0304.jpg"
  },
  {
    id: "HMIIC",
    label: "Sunspots",
    wavelength: "Visible 617 nm",
    tempLabel: "~5,778 K",
    description: "White-light photosphere view showing sunspot groups and granulation.",
    imageUrl: "https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_HMIIC.jpg"
  }
];

export interface MediaCategoryDef {
  readonly id: string;
  readonly label: string;
  readonly query: string;
}

export const WALLPAPER_CATEGORIES: readonly MediaCategoryDef[] = [
  { id: "featured", label: "Featured", query: "James Webb nebula galaxy" },
  { id: "nebulae", label: "Nebulae", query: "Hubble Webb nebula" },
  { id: "galaxies", label: "Galaxies", query: "spiral galaxy Hubble Webb" },
  { id: "planets", label: "Planets", query: "Saturn Jupiter Juno Cassini" },
  { id: "moon-earth", label: "Earth & Moon", query: "Apollo Earth Moon horizon" }
];

export const REEL_CATEGORIES: readonly MediaCategoryDef[] = [
  { id: "featured", label: "Featured", query: "Webb nebula visualization" },
  { id: "earth", label: "Earth & ISS", query: "ISS Earth timelapse" },
  { id: "sun", label: "Sun & Flares", query: "SDO solar flare eruption" },
  { id: "planets", label: "Planets", query: "Jupiter Saturn flyby animation" },
  { id: "missions", label: "Missions", query: "Artemis launch rocket" }
];
