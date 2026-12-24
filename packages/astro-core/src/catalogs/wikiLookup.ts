export interface WikiSummaryPayload {
  readonly title: string;
  readonly extract: string;
  readonly thumbnailUrl?: string;
  readonly pageUrl: string;
  readonly description?: string;
}

export interface WikiLookupQuery {
  readonly name: string;
  readonly kind: "planet" | "dso" | "star" | "constellation" | "comet" | "meteor" | "satellite";
  readonly hdId?: number;
  readonly noradId?: number;
}

const DIRECT_WIKI_MAP: Readonly<Record<string, readonly string[]>> = {
  Mercury: ["Mercury_(planet)"],
  Venus: ["Venus"],
  Moon: ["Moon"],
  Mars: ["Mars"],
  Jupiter: ["Jupiter"],
  Saturn: ["Saturn"],
  Uranus: ["Uranus"],
  Neptune: ["Neptune"],
  Sun: ["Sun"],
  "ISS (ZARYA)": ["International_Space_Station"],
  "CSS (TIANHE)": ["Tiangong_space_station"],
  "HST (HUBBLE)": ["Hubble_Space_Telescope"],
  "M 45 (Pleiades)": ["Pleiades"],
  "M 45": ["Pleiades"],
  LMC: ["Large_Magellanic_Cloud"],
  SMC: ["Small_Magellanic_Cloud"],
  GalCtr: ["Galactic_Center"],
  "η Car": ["Carina_Nebula"],
  "ω Cen": ["Omega_Centauri"],
  "47 Tuc": ["47_Tucanae"],
  "h Per": ["Double_Cluster"],
  "χ Per": ["Double_Cluster"],
  "VdB 23": ["Merope_Nebula", "Pleiades"],
  "NGC 1435": ["Merope_Nebula", "NGC_1435"],
  "NGC 1432": ["Maia_Nebula", "Pleiades"],
  "NGC 6992": ["Veil_Nebula"],
  "NGC 6992 (Eastern Veil)": ["Veil_Nebula"],
  "NGC 6995": ["Veil_Nebula"],
  "NGC 6995 (Eastern Veil)": ["Veil_Nebula"],
  "NGC 6960": ["Veil_Nebula"],
  "Ced 19o": ["Pleiades"],
  "Ced 19p": ["Pleiades"],
  Cih: ["Gamma_Cassiopeiae"],
  Alcor: ["Alcor_(star)", "Mizar_and_Alcor"],
  Atlas: ["Atlas_(star)"],
  Electra: ["Electra_(star)"],
  Castor: ["Castor_(star)"],
  Pollux: ["Pollux_(star)"],
  Regulus: ["Regulus"],
  Arcturus: ["Arcturus"]
};

const ASTRO_KEYWORDS = [
  "star",
  "planet",
  "moon",
  "nebula",
  "galaxy",
  "cluster",
  "constellation",
  "supergiant",
  "giant",
  "dwarf",
  "binary",
  "magnitude",
  "light-year",
  "parsec",
  "astron",
  "solar",
  "space station",
  "space telescope",
  "satellite",
  "orbit",
  "comet",
  "messier",
  "ngc"
];

function stripCatalogZeroPadding(name: string): string {
  return name.replace(/\b(M|NGC|IC)\s+0*(\d+)/i, (_, prefix: string, num: string) => {
    const cleanPrefix = prefix.toUpperCase() === "M" ? "Messier" : prefix.toUpperCase();
    return `${cleanPrefix}_${num}`;
  });
}

export function buildWikiSearchCandidates(query: WikiLookupQuery): readonly string[] {
  const trimmed = query.name.trim();
  const candidates: string[] = [];

  const direct = DIRECT_WIKI_MAP[trimmed];
  if (direct) {
    candidates.push(...direct);
  }

  if (query.kind === "satellite") {
    if (query.noradId === 25544) candidates.push("International_Space_Station");
    if (query.noradId === 48274) candidates.push("Tiangong_space_station");
    if (query.noradId === 20580) candidates.push("Hubble_Space_Telescope");
    if (/^starlink/i.test(trimmed)) candidates.push("Starlink");
    if (/^noaa/i.test(trimmed)) {
      candidates.push(trimmed.replace(/\s+/g, "-"));
    }
    const cleanSat = trimmed.replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, "_");
    if (cleanSat) candidates.push(cleanSat);
  } else if (query.kind === "dso") {
    const parenMatch = /\(([^)]+)\)/.exec(trimmed);
    const catalogPart = trimmed.replace(/\s*\([^)]*\)/g, "").trim();
    if (catalogPart) {
      candidates.push(stripCatalogZeroPadding(catalogPart).replace(/\s+/g, "_"));
    }
    if (parenMatch?.[1]) {
      const commonSlug = parenMatch[1].trim().replace(/\s+/g, "_");
      if (commonSlug.length >= 3) candidates.push(commonSlug);
    } else {
      candidates.push(stripCatalogZeroPadding(trimmed).replace(/\s+/g, "_"));
    }
  } else if (query.kind === "star") {
    const isRawHip = /^HIP\s+\d+$/i.test(trimmed);
    if (!isRawHip) {
      const slug = trimmed.replace(/\s+/g, "_");
      candidates.push(`${slug}_(star)`, slug);
    }
    if (query.hdId !== undefined && query.hdId > 0) {
      candidates.push(`HD_${String(query.hdId)}`);
    }
    if (isRawHip) {
      candidates.push(trimmed.replace(/\s+/g, "_"));
    }
  } else if (query.kind === "constellation") {
    const slug = trimmed.replace(/\s+/g, "_");
    candidates.push(`${slug}_(constellation)`, slug);
  } else if (query.kind === "comet") {
    candidates.push(trimmed.replace(/\s+/g, "_"), `Comet_${trimmed.replace(/^C\/\d+\s+\w+\s*/i, "")}`);
  } else if (query.kind === "meteor") {
    candidates.push(trimmed.replace(/\s+/g, "_"));
  } else {
    candidates.push(trimmed.replace(/\s+/g, "_"));
  }

  return [...new Set(candidates.filter((c) => c.length > 0))];
}

export function isAstronomicalWikiSummary(raw: {
  readonly type?: string | undefined;
  readonly description?: string | undefined;
  readonly extract?: string | undefined;
}): boolean {
  if (raw.type === "disambiguation") return false;
  const text = `${raw.description ?? ""} ${raw.extract ?? ""}`.toLowerCase();
  if (text.trim().length < 24) return false;
  return ASTRO_KEYWORDS.some((kw) => text.includes(kw));
}
