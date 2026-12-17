import { raDecToUnitCartesian, type StarRecord } from "@skyra/astro-core";

export interface StarMetadataEntry {
  readonly c?: string;
  readonly s?: string;
  readonly d?: number;
  readonly a?: number;
  readonly l?: number;
  readonly hd?: number;
  readonly v?: string;
}

export interface ParsedCatalogData {
  readonly stars: StarRecord[];
  readonly namesById: Record<number, string>;
  readonly metaById: Record<number, StarMetadataEntry>;
  readonly raDecById: Map<number, { readonly ra: number; readonly dec: number }>;
}

const DEFAULT_BV_COLOR = 0.45;
const HYG_FALLBACK_ID_OFFSET = 2_000_000;
const PARSEC_TO_LY = 3.26156;
const META_MAG_LIMIT = 7.5;

function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\"") {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
      continue;
    }
    current += ch ?? "";
  }
  fields.push(current);
  return fields;
}

export function parseHygCsv(
  csvText: string,
  extraNames: Readonly<Record<string, string>> = {}
): ParsedCatalogData {
  const lines = csvText.split(/\r?\n/);
  const headerLine = lines[0];
  if (!headerLine) {
    throw new Error("HYG CSV is empty");
  }

  const headers = splitCsvLine(headerLine).map((h) => h.trim().toLowerCase());
  const colIndex = {
    id: headers.indexOf("id"),
    hip: headers.indexOf("hip"),
    hd: headers.indexOf("hd"),
    proper: headers.indexOf("proper"),
    ra: headers.indexOf("ra"),
    dec: headers.indexOf("dec"),
    dist: headers.indexOf("dist"),
    mag: headers.indexOf("mag"),
    absmag: headers.indexOf("absmag"),
    spect: headers.indexOf("spect"),
    ci: headers.indexOf("ci"),
    pmra: headers.indexOf("pmra"),
    pmdec: headers.indexOf("pmdec"),
    pmrarad: headers.indexOf("pmrarad"),
    pmdecrad: headers.indexOf("pmdecrad"),
    con: headers.indexOf("con"),
    lum: headers.indexOf("lum"),
    varType: headers.indexOf("var")
  };

  if (colIndex.ra < 0 || colIndex.dec < 0 || colIndex.mag < 0) {
    throw new Error("HYG CSV missing required columns: ra, dec, mag");
  }

  const stars: StarRecord[] = [];
  const namesById: Record<number, string> = {};
  const metaById: Record<number, StarMetadataEntry> = {};
  const raDecById = new Map<number, { readonly ra: number; readonly dec: number }>();

  for (let i = 1; i < lines.length; i += 1) {
    const raw = lines[i]?.trim();
    if (!raw) continue;

    const cols = splitCsvLine(raw);
    const hygId = Number(cols[colIndex.id] ?? i);
    const properName = colIndex.proper >= 0 ? (cols[colIndex.proper]?.trim() ?? "") : "";
    if (hygId === 0 || properName === "Sol") continue;

    const ra = Number(cols[colIndex.ra]);
    const dec = Number(cols[colIndex.dec]);
    const mag = Number(cols[colIndex.mag]);
    if (!Number.isFinite(ra) || !Number.isFinite(dec) || !Number.isFinite(mag)) {
      continue;
    }

    const hipText = colIndex.hip >= 0 ? (cols[colIndex.hip]?.trim() ?? "") : "";
    const hipId = hipText ? Number(hipText) : 0;
    const id =
      Number.isInteger(hipId) && hipId > 0
        ? hipId
        : HYG_FALLBACK_ID_OFFSET + (Number.isInteger(hygId) ? hygId : i);

    const ciText = colIndex.ci >= 0 ? (cols[colIndex.ci]?.trim() ?? "") : "";
    const parsedCi = ciText ? Number(ciText) : Number.NaN;
    const bvColor = Number.isFinite(parsedCi) ? parsedCi : DEFAULT_BV_COLOR;

    const MAS_TO_RAD = Math.PI / 648_000_000;
    const rawPmRaRad =
      colIndex.pmrarad >= 0 && cols[colIndex.pmrarad]
        ? Number(cols[colIndex.pmrarad])
        : colIndex.pmra >= 0 && cols[colIndex.pmra]
          ? Number(cols[colIndex.pmra]) * MAS_TO_RAD
          : 0;
    const rawPmDecRad =
      colIndex.pmdecrad >= 0 && cols[colIndex.pmdecrad]
        ? Number(cols[colIndex.pmdecrad])
        : colIndex.pmdec >= 0 && cols[colIndex.pmdec]
          ? Number(cols[colIndex.pmdec]) * MAS_TO_RAD
          : 0;
    const pmRaRad = Number.isFinite(rawPmRaRad) && Math.abs(rawPmRaRad) < 0.0001 ? rawPmRaRad : 0;
    const pmDecRad = Number.isFinite(rawPmDecRad) && Math.abs(rawPmDecRad) < 0.0001 ? rawPmDecRad : 0;

    const raRad = (ra * Math.PI) / 12;
    const decRad = (dec * Math.PI) / 180;
    const sinRa = Math.sin(raRad);
    const cosRa = Math.cos(raRad);
    const sinDec = Math.sin(decRad);
    const cosDec = Math.cos(decRad);
    const pmx = -sinRa * pmRaRad - sinDec * cosRa * pmDecRad;
    const pmy = cosDec * pmDecRad;
    const pmz = -cosRa * pmRaRad + sinDec * sinRa * pmDecRad;

    const vec = raDecToUnitCartesian(ra, dec);
    stars.push({ id, x: vec.x, y: vec.y, z: vec.z, magnitude: mag, bvColor, pmx, pmy, pmz });
    raDecById.set(id, { ra, dec });

    const resolvedName = properName || (hipId > 0 ? (extraNames[String(hipId)] ?? "") : "");
    if (resolvedName) {
      namesById[id] = resolvedName;
    }

    if (mag <= META_MAG_LIMIT || Boolean(resolvedName)) {
      const con = colIndex.con >= 0 ? cols[colIndex.con]?.trim() : "";
      const spect = colIndex.spect >= 0 ? cols[colIndex.spect]?.trim() : "";
      const distPc = colIndex.dist >= 0 ? Number(cols[colIndex.dist]) : Number.NaN;
      const absMag = colIndex.absmag >= 0 ? Number(cols[colIndex.absmag]) : Number.NaN;
      const lum = colIndex.lum >= 0 ? Number(cols[colIndex.lum]) : Number.NaN;
      const hd = colIndex.hd >= 0 ? Number(cols[colIndex.hd]) : Number.NaN;
      const varName = colIndex.varType >= 0 ? cols[colIndex.varType]?.trim() : "";

      metaById[id] = {
        ...(con ? { c: con } : {}),
        ...(spect ? { s: spect } : {}),
        ...(Number.isFinite(distPc) && distPc > 0 && distPc < 50000
          ? { d: Math.round(distPc * PARSEC_TO_LY) }
          : {}),
        ...(Number.isFinite(absMag) ? { a: Number(absMag.toFixed(2)) } : {}),
        ...(Number.isFinite(lum) && lum > 0 ? { l: Number(lum.toFixed(1)) } : {}),
        ...(Number.isInteger(hd) && hd > 0 ? { hd } : {}),
        ...(varName ? { v: varName } : {})
      };
    }
  }

  return { stars, namesById, metaById, raDecById };
}
