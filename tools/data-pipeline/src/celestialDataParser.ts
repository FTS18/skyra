import { raDecToUnitCartesian, type CartesianVec3 } from "@skyra/astro-core";

export interface CompiledConstellation {
  readonly id: string;
  readonly name: string;
  readonly center: CartesianVec3;
  readonly segments: readonly [CartesianVec3, CartesianVec3][];
  readonly boundarySegments?: readonly [CartesianVec3, CartesianVec3][];
}

export interface CompiledDso {
  readonly id: string;
  readonly name: string;
  readonly dsoType: string;
  readonly dim: string;
  readonly majArcmin?: number;
  readonly minArcmin?: number;
  readonly paDeg?: number;
  readonly magnitude: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly unitPosition: CartesianVec3;
}

interface OpenNgcGeometry {
  readonly majArcmin: number;
  readonly minArcmin: number;
  readonly paDeg?: number;
}

function normalizeCatalogKey(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^(M|NGC|IC)\s*0*(\d+)/, "$1 $2");
}

function parseOpenNgcGeometry(openNgcCsv: string): Map<string, OpenNgcGeometry> {
  const map = new Map<string, OpenNgcGeometry>();
  const lines = openNgcCsv.split(/\r?\n/);
  const header = lines[0]?.split(";") ?? [];
  const idx = {
    name: header.indexOf("Name"),
    maj: header.indexOf("MajAx"),
    min: header.indexOf("MinAx"),
    pa: header.indexOf("PosAng"),
    messier: header.indexOf("M"),
    ngc: header.indexOf("NGC"),
    ic: header.indexOf("IC"),
    identifiers: header.indexOf("Identifiers")
  };
  if (idx.name < 0 || idx.maj < 0) return map;

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i]?.trim();
    if (!line) continue;
    const cols = line.split(";");
    const maj = Number.parseFloat(cols[idx.maj] ?? "");
    if (!Number.isFinite(maj) || maj <= 0) continue;
    const rawMin = idx.min >= 0 ? Number.parseFloat(cols[idx.min] ?? "") : Number.NaN;
    const min = Number.isFinite(rawMin) && rawMin > 0 ? rawMin : maj;
    const rawPa = idx.pa >= 0 ? Number.parseFloat(cols[idx.pa] ?? "") : Number.NaN;
    const geom: OpenNgcGeometry = {
      majArcmin: maj,
      minArcmin: Math.min(maj, min),
      ...(Number.isFinite(rawPa) ? { paDeg: rawPa } : {})
    };

    const nameKey = normalizeCatalogKey(cols[idx.name] ?? "");
    if (nameKey) map.set(nameKey, geom);

    const messierNum = idx.messier >= 0 ? cols[idx.messier]?.trim() : "";
    if (messierNum && /^\d+$/.test(messierNum)) {
      map.set(`M ${String(Number(messierNum))}`, geom);
    }
    const ngcNum = idx.ngc >= 0 ? cols[idx.ngc]?.trim() : "";
    if (ngcNum && /^\d+$/.test(ngcNum)) {
      map.set(`NGC ${String(Number(ngcNum))}`, geom);
    }
    const icNum = idx.ic >= 0 ? cols[idx.ic]?.trim() : "";
    if (icNum && /^\d+$/.test(icNum)) {
      map.set(`IC ${String(Number(icNum))}`, geom);
    }
    const idents = idx.identifiers >= 0 ? cols[idx.identifiers]?.split(",") ?? [] : [];
    for (const ident of idents) {
      const k = normalizeCatalogKey(ident);
      if (k) map.set(k, geom);
    }
  }
  return map;
}

interface GeoJsonCollection {
  readonly features?: readonly {
    readonly id?: string;
    readonly properties?: Record<string, unknown>;
    readonly geometry?: {
      readonly type?: string;
      readonly coordinates?: unknown;
    };
  }[];
}

const MAX_DSO_MAGNITUDE = 10.5;
const MAX_OPENNGC_DSO_MAGNITUDE = 11.8;

function parseSexagesimalHours(raw: string): number {
  const parts = raw.trim().split(":");
  if (parts.length < 3) return Number.NaN;
  const h = Number.parseFloat(parts[0] ?? "");
  const m = Number.parseFloat(parts[1] ?? "");
  const s = Number.parseFloat(parts[2] ?? "");
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return Number.NaN;
  return h + m / 60 + s / 3600;
}

function parseSexagesimalDeg(raw: string): number {
  const trimmed = raw.trim();
  const sign = trimmed.startsWith("-") ? -1 : 1;
  const parts = trimmed.replace(/^[+-]/, "").split(":");
  if (parts.length < 3) return Number.NaN;
  const d = Number.parseFloat(parts[0] ?? "");
  const m = Number.parseFloat(parts[1] ?? "");
  const s = Number.parseFloat(parts[2] ?? "");
  if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(s)) return Number.NaN;
  return sign * (d + m / 60 + s / 3600);
}

function mapOpenNgcType(raw: string): string | null {
  switch (raw.trim()) {
    case "G":
    case "GGroup":
    case "GPair":
    case "GTrpl":
      return "g";
    case "GCl":
      return "gc";
    case "OCl":
    case "Cl+N":
      return "oc";
    case "PN":
      return "pn";
    case "HII":
    case "EmN":
    case "RfN":
    case "Neb":
      return "bn";
    case "SNR":
      return "snr";
    default:
      return null;
  }
}

const MESSIER_COMMON_NAMES: Readonly<Record<string, string>> = {
  "M 1": "Crab Nebula",
  "M 8": "Lagoon Nebula",
  "M 13": "Hercules Cluster",
  "M 16": "Eagle Nebula",
  "M 17": "Omega Nebula",
  "M 20": "Trifid Nebula",
  "M 27": "Dumbbell Nebula",
  "M 31": "Andromeda Galaxy",
  "M 33": "Triangulum Galaxy",
  "M 42": "Orion Nebula",
  "M 44": "Beehive Cluster",
  "M 45": "Pleiades",
  "M 51": "Whirlpool Galaxy",
  "M 57": "Ring Nebula",
  "M 63": "Sunflower Galaxy",
  "M 64": "Black Eye Galaxy",
  "M 81": "Bode's Galaxy",
  "M 82": "Cigar Galaxy",
  "M 101": "Pinwheel Galaxy",
  "M 104": "Sombrero Galaxy"
};

function raDegToHours(raDeg: number): number {
  return (((raDeg % 360) + 360) % 360) / 15;
}

export function extractStarNames(rawJson: string): Record<string, string> {
  const parsed = JSON.parse(rawJson) as Record<string, { readonly name?: string }>;
  const result: Record<string, string> = {};
  for (const [hipKey, entry] of Object.entries(parsed)) {
    const clean = entry.name?.trim();
    if (clean) result[hipKey] = clean;
  }
  return result;
}

function extractPolylineSegments(
  polylines: readonly unknown[]
): [CartesianVec3, CartesianVec3][] {
  const segments: [CartesianVec3, CartesianVec3][] = [];
  for (const line of polylines) {
    if (!Array.isArray(line) || line.length < 2) continue;
    for (let i = 0; i < line.length - 1; i += 1) {
      const ptA = line[i] as unknown;
      const ptB = line[i + 1] as unknown;
      if (!Array.isArray(ptA) || !Array.isArray(ptB)) continue;
      const aRa = Number(ptA[0]);
      const aDec = Number(ptA[1]);
      const bRa = Number(ptB[0]);
      const bDec = Number(ptB[1]);
      if (
        !Number.isFinite(aRa) ||
        !Number.isFinite(aDec) ||
        !Number.isFinite(bRa) ||
        !Number.isFinite(bDec)
      ) {
        continue;
      }
      segments.push([
        raDecToUnitCartesian(raDegToHours(aRa), aDec),
        raDecToUnitCartesian(raDegToHours(bRa), bDec)
      ]);
    }
  }
  return segments;
}

export function compileConstellations(
  linesJson: string,
  namesJson: string,
  boundsJson?: string
): CompiledConstellation[] {
  const linesCol = JSON.parse(linesJson) as GeoJsonCollection;
  const namesCol = JSON.parse(namesJson) as GeoJsonCollection;
  const boundsById = new Map<string, [CartesianVec3, CartesianVec3][]>();

  if (boundsJson) {
    const boundsCol = JSON.parse(boundsJson) as GeoJsonCollection;
    for (const feat of boundsCol.features ?? []) {
      const id = feat.id;
      const rings = feat.geometry?.coordinates;
      if (!id || !Array.isArray(rings)) continue;
      const segs = extractPolylineSegments(rings);
      if (segs.length === 0) continue;
      const existing = boundsById.get(id) ?? [];
      existing.push(...segs);
      boundsById.set(id, existing);
    }
  }

  const metaById = new Map<string, { readonly name: string; readonly center: CartesianVec3 }>();
  for (const feat of namesCol.features ?? []) {
    const id = feat.id;
    const coords = feat.geometry?.coordinates;
    const rawName = feat.properties?.["name"] ?? feat.properties?.["en"];
    if (!id || typeof rawName !== "string" || !Array.isArray(coords) || coords.length < 2) {
      continue;
    }
    const cleanName = rawName.replace(/\s+/g, " ").trim();
    const raDeg = Number(coords[0]);
    const decDeg = Number(coords[1]);
    if (!Number.isFinite(raDeg) || !Number.isFinite(decDeg)) continue;
    metaById.set(id, {
      name: cleanName,
      center: raDecToUnitCartesian(raDegToHours(raDeg), decDeg)
    });
  }

  const compiled: CompiledConstellation[] = [];
  for (const feat of linesCol.features ?? []) {
    const id = feat.id;
    const polylines = feat.geometry?.coordinates;
    if (!id || !Array.isArray(polylines)) continue;

    const segments = extractPolylineSegments(polylines);
    if (segments.length === 0) continue;
    const meta = metaById.get(id);
    const boundarySegments = boundsById.get(id);
    compiled.push({
      id,
      name: meta?.name ?? id,
      center: meta?.center ?? segments[0]?.[0] ?? { x: 0, y: 1, z: 0 },
      segments,
      ...(boundarySegments && boundarySegments.length > 0 ? { boundarySegments } : {})
    });
  }

  return compiled;
}

export function compileDsos(
  brightJson: string,
  catalogJson: string,
  openNgcCsv?: string
): CompiledDso[] {
  const byId = new Map<string, CompiledDso>();
  const ngcGeom = openNgcCsv ? parseOpenNgcGeometry(openNgcCsv) : new Map<string, OpenNgcGeometry>();

  const ingest = (raw: string) => {
    const col = JSON.parse(raw) as GeoJsonCollection;
    for (const feat of col.features ?? []) {
      const id = feat.id?.trim();
      const coords = feat.geometry?.coordinates;
      const props = feat.properties;
      if (!id || !props || !Array.isArray(coords) || coords.length < 2) continue;

      const raDeg = Number(coords[0]);
      const decDeg = Number(coords[1]);
      const rawMag = Number(props["mag"]);
      const dsoType = typeof props["type"] === "string" ? props["type"].toLowerCase() : "dso";
      if (dsoType === "dn" || id.startsWith("LDN ") || id.startsWith("B ")) continue;
      if (!Number.isFinite(raDeg) || !Number.isFinite(decDeg) || !Number.isFinite(rawMag)) continue;
      const mag = rawMag <= 0 && !id.startsWith("M ") ? 9.9 : rawMag;
      if (mag > MAX_DSO_MAGNITUDE) continue;

      const raHours = raDegToHours(raDeg);
      const desig = typeof props["desig"] === "string" ? props["desig"].trim() : id;
      const rawName = typeof props["name"] === "string" ? props["name"].trim() : "";
      const commonName = rawName || MESSIER_COMMON_NAMES[desig] || "";
      const displayName = commonName && commonName !== desig ? `${desig} (${commonName})` : desig;
      const dim = typeof props["dim"] === "string" ? props["dim"].trim() : "";
      const geom =
        ngcGeom.get(normalizeCatalogKey(desig)) ?? ngcGeom.get(normalizeCatalogKey(id));

      byId.set(id, {
        id,
        name: displayName,
        dsoType,
        dim,
        ...(geom
          ? {
              majArcmin: geom.majArcmin,
              minArcmin: geom.minArcmin,
              ...(geom.paDeg !== undefined ? { paDeg: geom.paDeg } : {})
            }
          : {}),
        magnitude: mag,
        raHours,
        decDeg,
        unitPosition: raDecToUnitCartesian(raHours, decDeg)
      });
    }
  };

  ingest(catalogJson);
  ingest(brightJson);

  // Backfill all 110 Messier objects and bright OpenNGC galaxies/nebulae/clusters (V <= 11.8)
  // so Virgo Cluster galaxies (e.g. M87, M86, M84, NGC 4478) identify accurately and aren't flagged as transients.
  if (openNgcCsv) {
    const existingKeys = new Set<string>();
    for (const entry of byId.values()) {
      existingKeys.add(normalizeCatalogKey(entry.id));
      const head = entry.name.split("(")[0]?.trim() ?? "";
      if (head) existingKeys.add(normalizeCatalogKey(head));
    }
    const lines = openNgcCsv.split(/\r?\n/);
    const header = lines[0]?.split(";") ?? [];
    const col = {
      name: header.indexOf("Name"),
      type: header.indexOf("Type"),
      ra: header.indexOf("RA"),
      dec: header.indexOf("Dec"),
      maj: header.indexOf("MajAx"),
      min: header.indexOf("MinAx"),
      pa: header.indexOf("PosAng"),
      vMag: header.indexOf("V-Mag"),
      bMag: header.indexOf("B-Mag"),
      messier: header.indexOf("M"),
      common: header.indexOf("Common names")
    };
    if (col.name >= 0 && col.ra >= 0 && col.dec >= 0) {
      for (let i = 1; i < lines.length; i += 1) {
        const line = lines[i]?.trim();
        if (!line) continue;
        const cols = line.split(";");
        const dsoType = mapOpenNgcType(cols[col.type] ?? "");
        if (!dsoType) continue;
        const messierNum = col.messier >= 0 ? (cols[col.messier]?.trim() ?? "") : "";
        const isMessier = /^\d+$/.test(messierNum) && Number(messierNum) >= 1 && Number(messierNum) <= 110;
        const vMag = Number.parseFloat(cols[col.vMag] ?? "");
        const bMag = Number.parseFloat(cols[col.bMag] ?? "");
        const mag = Number.isFinite(vMag) ? vMag : Number.isFinite(bMag) ? bMag - 0.5 : Number.NaN;
        if (!isMessier && (!Number.isFinite(mag) || mag > MAX_OPENNGC_DSO_MAGNITUDE)) continue;
        const rawDesig = cols[col.name]?.trim() ?? "";
        const prettyDesig = rawDesig.replace(/^(NGC|IC)0*(\d+)/i, "$1 $2");
        const mDesig = isMessier ? `M ${String(Number(messierNum))}` : "";
        const normPretty = normalizeCatalogKey(prettyDesig);
        const normM = mDesig ? normalizeCatalogKey(mDesig) : "";
        if (existingKeys.has(normPretty) || (normM && existingKeys.has(normM))) continue;
        const raHours = parseSexagesimalHours(cols[col.ra] ?? "");
        const decDeg = parseSexagesimalDeg(cols[col.dec] ?? "");
        if (!Number.isFinite(raHours) || !Number.isFinite(decDeg)) continue;
        const maj = Number.parseFloat(cols[col.maj] ?? "");
        const min = Number.parseFloat(cols[col.min] ?? "");
        const pa = Number.parseFloat(cols[col.pa] ?? "");
        const common = (cols[col.common] ?? "").split(",")[0]?.trim() || (mDesig ? MESSIER_COMMON_NAMES[mDesig] ?? "" : "");
        const primaryLabel = mDesig || prettyDesig;
        const displayName = common ? `${primaryLabel} (${common})` : primaryLabel;
        const dim =
          Number.isFinite(maj) && maj > 0
            ? Number.isFinite(min) && min > 0
              ? `${maj.toFixed(1)}x${Math.min(maj, min).toFixed(1)}`
              : maj.toFixed(1)
            : "";
        existingKeys.add(normPretty);
        if (normM) existingKeys.add(normM);
        byId.set(primaryLabel, {
          id: primaryLabel,
          name: displayName,
          dsoType,
          dim,
          ...(Number.isFinite(maj) && maj > 0
            ? {
                majArcmin: maj,
                minArcmin: Number.isFinite(min) && min > 0 ? Math.min(maj, min) : maj,
                ...(Number.isFinite(pa) ? { paDeg: pa } : {})
              }
            : {}),
          magnitude: Number.isFinite(mag) ? mag : 10.0,
          raHours,
          decDeg,
          unitPosition: raDecToUnitCartesian(raHours, decDeg)
        });
      }
    }
  }

  return [...byId.values()].sort((a, b) => a.magnitude - b.magnitude);
}
