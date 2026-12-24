import { buildTangentBasisFromRoll } from "../astrometry/plateReconstruction.ts";
import { vecToHealpixNest } from "../catalogs/healpix.ts";
import { raDecToUnitCartesian, unitCartesianToRaDec, type CartesianVec3 } from "../catalogs/spatialGrid.ts";
import {
  projectSkyCoords,
  SKY_LANDMARKS,
  splitPolylineOnSeam,
  wrapLon360,
  type AllSkyFrame,
  type AllSkyPoint,
  type SkyLandmark
} from "./allSkyMap.ts";

export interface AllSkyPlateInput {
  readonly id: string;
  readonly ownerName?: string | null;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly fovWDeg: number;
  readonly fovHDeg: number;
  readonly rollDeg: number;
  readonly parity: 1 | -1;
}

export interface AllSkyOverlapHotspot {
  readonly key: string;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly plateIds: readonly string[];
}

export interface AllSkyCoverageStats {
  readonly plateCount: number;
  readonly contributorCount: number;
  readonly coveredZones: number;
  readonly totalZones: number;
  readonly coveredAreaDeg2: number;
  readonly coveredPct: number;
  readonly unclaimedPct: number;
  readonly unclaimedLandmarks: readonly SkyLandmark[];
  readonly hotspots: readonly AllSkyOverlapHotspot[];
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const FULL_SKY_DEG2 = 41252.96125;
const COVERAGE_HEALPIX_ORDER = 5;
const COVERAGE_TOTAL_ZONES = 12 * 4 ** COVERAGE_HEALPIX_ORDER;

function plateDirectionVec(
  basis: ReturnType<typeof buildTangentBasisFromRoll>,
  u: number,
  v: number,
  halfTanW: number,
  halfTanH: number
): CartesianVec3 {
  const sx = u * halfTanW;
  const sy = v * halfTanH;
  const x = basis.centerEq.x + sx * basis.rightEq.x + sy * basis.downEq.x;
  const y = basis.centerEq.y + sx * basis.rightEq.y + sy * basis.downEq.y;
  const z = basis.centerEq.z + sx * basis.rightEq.z + sy * basis.downEq.z;
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

export function samplePlateFootprintSegments(
  plate: AllSkyPlateInput,
  frame: AllSkyFrame,
  edgeSteps = 8
): { readonly center: AllSkyPoint; readonly segments: AllSkyPoint[][]; readonly closedLoop: AllSkyPoint[] | null } {
  const basis = buildTangentBasisFromRoll(plate.raDeg / 15, plate.decDeg, plate.rollDeg, plate.parity);
  const halfTanW = Math.tan((Math.max(0.05, Math.min(140, plate.fovWDeg)) * 0.5) * DEG_TO_RAD);
  const halfTanH = Math.tan((Math.max(0.05, Math.min(140, plate.fovHDeg)) * 0.5) * DEG_TO_RAD);
  const ring: AllSkyPoint[] = [];
  const corners: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let c = 0; c < 4; c += 1) {
    const a = corners[c];
    const b = corners[(c + 1) % 4];
    if (!a || !b) continue;
    for (let s = 0; s < edgeSteps; s += 1) {
      const t = s / edgeSteps;
      const vec = plateDirectionVec(basis, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, halfTanW, halfTanH);
      const eq = unitCartesianToRaDec(vec);
      ring.push(projectSkyCoords(eq.raHours * 15, eq.decDeg, frame));
    }
  }
  const first = ring[0];
  const closedRing = first ? [...ring, first] : ring;
  const segments = splitPolylineOnSeam(closedRing, 0.55);
  return {
    center: projectSkyCoords(plate.raDeg, plate.decDeg, frame),
    segments,
    closedLoop: segments.length === 1 ? ring : null
  };
}

export function angularSeparationDeg(ra1Deg: number, dec1Deg: number, ra2Deg: number, dec2Deg: number): number {
  const a = raDecToUnitCartesian(wrapLon360(ra1Deg) / 15, dec1Deg);
  const b = raDecToUnitCartesian(wrapLon360(ra2Deg) / 15, dec2Deg);
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  return Math.acos(dot) * RAD_TO_DEG;
}

export function isPointInsidePlate(raDeg: number, decDeg: number, plate: AllSkyPlateInput, minHitDeg = 0): boolean {
  const vec = raDecToUnitCartesian(wrapLon360(raDeg) / 15, decDeg);
  const basis = buildTangentBasisFromRoll(plate.raDeg / 15, plate.decDeg, plate.rollDeg, plate.parity);
  const cz = vec.x * basis.centerEq.x + vec.y * basis.centerEq.y + vec.z * basis.centerEq.z;
  if (cz <= 0) return false;
  const rx = (vec.x * basis.rightEq.x + vec.y * basis.rightEq.y + vec.z * basis.rightEq.z) / cz;
  const dy = (vec.x * basis.downEq.x + vec.y * basis.downEq.y + vec.z * basis.downEq.z) / cz;
  const halfW = Math.tan((Math.max(plate.fovWDeg, minHitDeg) * 0.5) * DEG_TO_RAD);
  const halfH = Math.tan((Math.max(plate.fovHDeg, minHitDeg) * 0.5) * DEG_TO_RAD);
  return Math.abs(rx) <= halfW && Math.abs(dy) <= halfH;
}

export function computeAllSkyCoverageStats(plates: readonly AllSkyPlateInput[]): AllSkyCoverageStats {
  const zones = new Set<number>();
  const authors = new Set<string>();
  const cellGroups = new Map<number, AllSkyPlateInput[]>();
  let summedAreaDeg2 = 0;

  for (const p of plates) {
    const owner = p.ownerName?.trim();
    if (owner) authors.add(owner.toLowerCase());
    const halfTanW = Math.tan((Math.max(0.05, Math.min(140, p.fovWDeg)) * 0.5) * DEG_TO_RAD);
    const halfTanH = Math.tan((Math.max(0.05, Math.min(140, p.fovHDeg)) * 0.5) * DEG_TO_RAD);
    summedAreaDeg2 += Math.min(FULL_SKY_DEG2 * 0.45, Math.max(0.01, p.fovWDeg * p.fovHDeg));

    const centerCell = vecToHealpixNest(COVERAGE_HEALPIX_ORDER, raDecToUnitCartesian(wrapLon360(p.raDeg) / 15, p.decDeg));
    const bucket = cellGroups.get(centerCell);
    if (bucket) bucket.push(p);
    else cellGroups.set(centerCell, [p]);

    const basis = buildTangentBasisFromRoll(p.raDeg / 15, p.decDeg, p.rollDeg, p.parity);
    const steps = Math.max(1, Math.min(16, Math.ceil(Math.max(p.fovWDeg, p.fovHDeg) / 1.8)));
    for (let iy = 0; iy <= steps; iy += 1) {
      const v = (iy / steps) * 2 - 1;
      for (let ix = 0; ix <= steps; ix += 1) {
        const u = (ix / steps) * 2 - 1;
        zones.add(vecToHealpixNest(COVERAGE_HEALPIX_ORDER, plateDirectionVec(basis, u, v, halfTanW, halfTanH)));
      }
    }
  }

  const zoneAreaDeg2 = FULL_SKY_DEG2 / COVERAGE_TOTAL_ZONES;
  const coveredAreaDeg2 = Math.min(FULL_SKY_DEG2, Math.min(summedAreaDeg2, zones.size * zoneAreaDeg2));
  const coveredPct = (coveredAreaDeg2 / FULL_SKY_DEG2) * 100;

  const hotspots: AllSkyOverlapHotspot[] = [];
  for (const [cell, group] of cellGroups.entries()) {
    if (group.length < 2) continue;
    const first = group[0];
    if (!first) continue;
    hotspots.push({
      key: `hp5-${String(cell)}`,
      raDeg: first.raDeg,
      decDeg: first.decDeg,
      plateIds: group.map((g) => g.id)
    });
  }
  hotspots.sort((a, b) => b.plateIds.length - a.plateIds.length);

  const unclaimedLandmarks = SKY_LANDMARKS.filter(
    (lm) => !plates.some((p) => isPointInsidePlate(lm.raDeg, lm.decDeg, p, 1.0))
  );

  return {
    plateCount: plates.length,
    contributorCount: authors.size,
    coveredZones: zones.size,
    totalZones: COVERAGE_TOTAL_ZONES,
    coveredAreaDeg2,
    coveredPct,
    unclaimedPct: Math.max(0, 100 - coveredPct),
    unclaimedLandmarks,
    hotspots: hotspots.slice(0, 8)
  };
}
