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
  readonly magnitude: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly unitPosition: CartesianVec3;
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

export function compileDsos(brightJson: string, catalogJson: string): CompiledDso[] {
  const byId = new Map<string, CompiledDso>();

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

      byId.set(id, {
        id,
        name: displayName,
        dsoType,
        dim,
        magnitude: mag,
        raHours,
        decDeg,
        unitPosition: raDecToUnitCartesian(raHours, decDeg)
      });
    }
  };

  ingest(catalogJson);
  ingest(brightJson);

  return [...byId.values()].sort((a, b) => a.magnitude - b.magnitude);
}
