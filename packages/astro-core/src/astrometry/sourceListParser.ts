import type { DetectedStarBlob, StarExtractionResult } from "./types.ts";

export interface ParseSourceListOptions {
  readonly width?: number;
  readonly height?: number;
  readonly maxStars?: number;
}

export interface ParsedSourceList {
  readonly extraction: StarExtractionResult;
  readonly inferredDimensions: boolean;
  readonly format: "json" | "csv";
}

function normalizeStar(raw: {
  readonly x: number;
  readonly y: number;
  readonly flux?: number;
  readonly peak?: number;
  readonly fwhm?: number;
  readonly snr?: number;
  readonly eccentricity?: number;
  readonly areaPx?: number;
}): DetectedStarBlob | null {
  if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null;
  const flux = raw.flux !== undefined && Number.isFinite(raw.flux) && raw.flux > 0 ? raw.flux : 1000;
  const peak = raw.peak !== undefined && Number.isFinite(raw.peak) && raw.peak > 0 ? raw.peak : Math.min(255, flux * 0.25);
  const fwhmPx = raw.fwhm !== undefined && Number.isFinite(raw.fwhm) && raw.fwhm > 0.4 ? raw.fwhm : 2.5;
  const snr = raw.snr !== undefined && Number.isFinite(raw.snr) && raw.snr > 0 ? raw.snr : 18;
  const eccentricity =
    raw.eccentricity !== undefined && Number.isFinite(raw.eccentricity)
      ? Math.max(0, Math.min(0.99, raw.eccentricity))
      : 0.15;
  const areaPx = raw.areaPx !== undefined && Number.isFinite(raw.areaPx) && raw.areaPx >= 1 ? Math.round(raw.areaPx) : 9;
  return {
    x: raw.x,
    y: raw.y,
    peak,
    flux,
    fwhmPx,
    eccentricity,
    snr,
    trailAngleRad: 0,
    areaPx
  };
}

function numField(obj: Readonly<Record<string, unknown>>, keys: readonly string[]): number | undefined {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "number" && Number.isFinite(val)) return val;
    if (typeof val === "string" && val.trim() !== "") {
      const parsed = Number(val);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function parseJsonSourceList(text: string): {
  readonly stars: DetectedStarBlob[];
  readonly width?: number;
  readonly height?: number;
} {
  const parsed: unknown = JSON.parse(text);
  let width: number | undefined;
  let height: number | undefined;
  let list: readonly unknown[] = [];

  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (typeof parsed === "object" && parsed !== null) {
    const obj = parsed as Record<string, unknown>;
    width = numField(obj, ["width", "w", "naxis1"]);
    height = numField(obj, ["height", "h", "naxis2"]);
    if (Array.isArray(obj.stars)) list = obj.stars;
    else if (Array.isArray(obj.sources)) list = obj.sources;
    else if (Array.isArray(obj.objs)) list = obj.objs;
    else throw new Error("JSON source list must be an array or contain a stars/sources/objs array.");
  } else {
    throw new Error("Unsupported JSON source-list format.");
  }

  const stars: DetectedStarBlob[] = [];
  for (const item of list) {
    if (Array.isArray(item) && item.length >= 2) {
      const x = Number(item[0]);
      const y = Number(item[1]);
      const flux = item.length >= 3 ? Number(item[2]) : undefined;
      const fwhm = item.length >= 4 ? Number(item[3]) : undefined;
      const norm = normalizeStar({
        x,
        y,
        ...(flux !== undefined ? { flux } : {}),
        ...(fwhm !== undefined ? { fwhm } : {})
      });
      if (norm) stars.push(norm);
      continue;
    }
    if (typeof item === "object" && item !== null) {
      const rec = item as Record<string, unknown>;
      const x = numField(rec, ["x", "x_px", "px", "xcenter"]);
      const y = numField(rec, ["y", "y_px", "py", "ycenter"]);
      if (x === undefined || y === undefined) continue;
      const flux = numField(rec, ["flux", "mag_flux", "counts", "sum"]);
      const peak = numField(rec, ["peak", "max"]);
      const fwhm = numField(rec, ["fwhm", "fwhm_px", "fwhmPx"]);
      const snr = numField(rec, ["snr"]);
      const eccentricity = numField(rec, ["eccentricity", "ecc"]);
      const areaPx = numField(rec, ["area", "area_px", "areaPx"]);
      const norm = normalizeStar({
        x,
        y,
        ...(flux !== undefined ? { flux } : {}),
        ...(peak !== undefined ? { peak } : {}),
        ...(fwhm !== undefined ? { fwhm } : {}),
        ...(snr !== undefined ? { snr } : {}),
        ...(eccentricity !== undefined ? { eccentricity } : {}),
        ...(areaPx !== undefined ? { areaPx } : {})
      });
      if (norm) stars.push(norm);
    }
  }
  return {
    stars,
    ...(width !== undefined ? { width } : {}),
    ...(height !== undefined ? { height } : {})
  };
}

function parseCsvSourceList(text: string): {
  readonly stars: DetectedStarBlob[];
  readonly width?: number;
  readonly height?: number;
} {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  if (lines.length === 0) throw new Error("Source list is empty.");

  const first = lines[0] ?? "";
  const delim = first.includes(",") ? "," : first.includes("\t") ? "\t" : /\s+/;
  const firstCols = first.split(delim).map((c) => c.trim().toLowerCase());
  const hasHeader = firstCols.some((c) => /[a-z_]/.test(c));

  const findCol = (names: readonly string[], fallback: number): number => {
    if (!hasHeader) return fallback;
    return firstCols.findIndex((c) => names.includes(c));
  };

  const xCol = findCol(["x", "x_px", "px", "xcenter", "ximage"], 0);
  const yCol = findCol(["y", "y_px", "py", "ycenter", "yimage"], 1);
  const fluxCol = findCol(["flux", "counts", "sum", "intensity"], hasHeader ? -1 : 2);
  const peakCol = findCol(["peak", "max"], -1);
  const fwhmCol = findCol(["fwhm_px", "fwhm", "fwhmpx"], hasHeader ? -1 : 3);
  const snrCol = findCol(["snr"], -1);
  const eccCol = findCol(["eccentricity", "ecc"], -1);
  const areaCol = findCol(["area_px", "area", "areapx"], -1);

  if (xCol < 0 || yCol < 0) {
    throw new Error("CSV source list must include x and y columns.");
  }

  const stars: DetectedStarBlob[] = [];
  const startRow = hasHeader ? 1 : 0;
  for (let i = startRow; i < lines.length; i += 1) {
    const cols = (lines[i] ?? "").split(delim).map((c) => c.trim());
    const x = Number(cols[xCol]);
    const y = Number(cols[yCol]);
    const readOpt = (col: number): number | undefined => {
      if (col < 0 || col >= cols.length || cols[col] === "") return undefined;
      const v = Number(cols[col]);
      return Number.isFinite(v) ? v : undefined;
    };
    const flux = readOpt(fluxCol);
    const peak = readOpt(peakCol);
    const fwhm = readOpt(fwhmCol);
    const snr = readOpt(snrCol);
    const eccentricity = readOpt(eccCol);
    const areaPx = readOpt(areaCol);
    const norm = normalizeStar({
      x,
      y,
      ...(flux !== undefined ? { flux } : {}),
      ...(peak !== undefined ? { peak } : {}),
      ...(fwhm !== undefined ? { fwhm } : {}),
      ...(snr !== undefined ? { snr } : {}),
      ...(eccentricity !== undefined ? { eccentricity } : {}),
      ...(areaPx !== undefined ? { areaPx } : {})
    });
    if (norm) stars.push(norm);
  }
  return { stars };
}

/**
 * Parses a pre-extracted `(x, y[, flux, fwhm, snr])` star list in CSV/TSV/whitespace or JSON format
 * into a `StarExtractionResult` so plate solving can bypass pixel extraction.
 */
export function parseSourceListText(
  text: string,
  options: ParseSourceListOptions = {}
): ParsedSourceList {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Source list is empty.");
  const format: "json" | "csv" = trimmed.startsWith("[") || trimmed.startsWith("{") ? "json" : "csv";
  const parsed = format === "json" ? parseJsonSourceList(trimmed) : parseCsvSourceList(trimmed);
  if (parsed.stars.length < 4) {
    throw new Error(`Found only ${String(parsed.stars.length)} valid star row(s); need at least 4.`);
  }

  const maxStars = options.maxStars ?? 800;
  const sorted = [...parsed.stars].sort((a, b) => b.flux - a.flux).slice(0, maxStars);
  let maxX = 0;
  let maxY = 0;
  let fwhmSum = 0;
  for (const s of sorted) {
    if (s.x > maxX) maxX = s.x;
    if (s.y > maxY) maxY = s.y;
    fwhmSum += s.fwhmPx;
  }

  const explicitW = options.width ?? parsed.width;
  const explicitH = options.height ?? parsed.height;
  const inferredDimensions = explicitW === undefined || explicitH === undefined;
  const width = Math.max(64, Math.ceil(explicitW ?? maxX * 1.05));
  const height = Math.max(64, Math.ceil(explicitH ?? maxY * 1.05));
  const medianFwhmPx = fwhmSum / sorted.length;

  return {
    format,
    inferredDimensions,
    extraction: {
      width,
      height,
      stars: sorted,
      quality: {
        rating: sorted.length >= 25 ? "sharp" : "sparse",
        starCount: sorted.length,
        medianFwhmPx,
        medianEccentricity: 0.15,
        backgroundLevel: 0,
        backgroundNoise: 1,
        trailingDetected: false,
        urbanGlowDetected: false,
        maskedBottomPct: 0,
        summary: `Pre-extracted source list (${String(sorted.length)} stars, ${format.toUpperCase()}).`
      },
      thresholdSigmaUsed: 0,
      horizonMaskBottomPct: 0
    }
  };
}
