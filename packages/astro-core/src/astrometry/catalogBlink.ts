import { raDecToUnitCartesian } from "../catalogs/spatialGrid.ts";
import type { UnmatchedTransient } from "./types.ts";

export interface BlinkFrameRecord {
  readonly id: string;
  readonly label: string;
  readonly savedAtMs: number;
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovWidthDeg: number;
  readonly fovHeightDeg: number;
  readonly transients: readonly UnmatchedTransient[];
}

export type BlinkMatchKind = "stationary" | "moved" | "only_a" | "only_b";

export interface BlinkMatchEntry {
  readonly kind: BlinkMatchKind;
  readonly raHoursA: number | null;
  readonly decDegA: number | null;
  readonly raHoursB: number | null;
  readonly decDegB: number | null;
  readonly sepArcsec: number | null;
  readonly positionAngleDeg: number | null;
  readonly rateArcsecPerHour: number | null;
  readonly snr: number;
  readonly estimatedMag?: number;
  readonly estimatedMagErr?: number;
}

export interface CatalogBlinkResult {
  readonly overlapping: boolean;
  readonly centerSeparationDeg: number;
  readonly dtHours: number;
  readonly stationaryCount: number;
  readonly movedCount: number;
  readonly onlyACount: number;
  readonly onlyBCount: number;
  readonly entries: readonly BlinkMatchEntry[];
}

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function angularSepDeg(raH1: number, decD1: number, raH2: number, decD2: number): number {
  const a = raDecToUnitCartesian(raH1, decD1);
  const b = raDecToUnitCartesian(raH2, decD2);
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  return Math.acos(dot) * RAD_TO_DEG;
}

function positionAngleDeg(raH1: number, decD1: number, raH2: number, decD2: number): number {
  const dRa = ((raH2 - raH1) * 15) * DEG_TO_RAD;
  const d1 = decD1 * DEG_TO_RAD;
  const d2 = decD2 * DEG_TO_RAD;
  const y = Math.sin(dRa) * Math.cos(d2);
  const x = Math.cos(d1) * Math.sin(d2) - Math.sin(d1) * Math.cos(d2) * Math.cos(dRa);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

/**
 * Cross-matches unmatched transient detections between two solved frames in RA/Dec space
 * (catalog blink) to separate stationary uncataloged stars from moving or newly appearing objects.
 */
export function compareTwoSolveCatalogs(
  frameA: BlinkFrameRecord,
  frameB: BlinkFrameRecord,
  matchRadiusArcsec = 15,
  shiftMaxArcsec = 300
): CatalogBlinkResult {
  const centerSeparationDeg = angularSepDeg(
    frameA.centerRaHours,
    frameA.centerDecDeg,
    frameB.centerRaHours,
    frameB.centerDecDeg
  );
  const halfDiagA = Math.hypot(frameA.fovWidthDeg, frameA.fovHeightDeg) * 0.5;
  const halfDiagB = Math.hypot(frameB.fovWidthDeg, frameB.fovHeightDeg) * 0.5;
  const overlapping = centerSeparationDeg <= halfDiagA + halfDiagB;
  const dtHours = Math.abs(frameB.savedAtMs - frameA.savedAtMs) / 3_600_000;

  const listA = frameA.transients;
  const listB = frameB.transients;
  const matchedB = new Set<number>();
  const entries: BlinkMatchEntry[] = [];
  let stationaryCount = 0;
  let movedCount = 0;
  let onlyACount = 0;
  let onlyBCount = 0;

  for (const a of listA) {
    let bestJ = -1;
    let bestSepArcsec = shiftMaxArcsec + 1e-6;
    for (let j = 0; j < listB.length; j += 1) {
      if (matchedB.has(j)) continue;
      const b = listB[j];
      if (!b) continue;
      const sep = angularSepDeg(a.raHours, a.decDeg, b.raHours, b.decDeg) * 3600;
      if (sep < bestSepArcsec) {
        bestSepArcsec = sep;
        bestJ = j;
      }
    }
    if (bestJ >= 0) {
      const b = listB[bestJ];
      if (!b) continue;
      matchedB.add(bestJ);
      const isStationary = bestSepArcsec <= matchRadiusArcsec;
      const pa = positionAngleDeg(a.raHours, a.decDeg, b.raHours, b.decDeg);
      const rate = dtHours >= 0.05 ? bestSepArcsec / dtHours : null;
      if (isStationary) stationaryCount += 1;
      else movedCount += 1;
      entries.push({
        kind: isStationary ? "stationary" : "moved",
        raHoursA: a.raHours,
        decDegA: a.decDeg,
        raHoursB: b.raHours,
        decDegB: b.decDeg,
        sepArcsec: bestSepArcsec,
        positionAngleDeg: pa,
        rateArcsecPerHour: rate,
        snr: Math.max(a.snr, b.snr),
        ...(typeof b.estimatedMag === "number"
          ? { estimatedMag: b.estimatedMag }
          : typeof a.estimatedMag === "number"
            ? { estimatedMag: a.estimatedMag }
            : {}),
        ...(typeof b.estimatedMagErr === "number"
          ? { estimatedMagErr: b.estimatedMagErr }
          : typeof a.estimatedMagErr === "number"
            ? { estimatedMagErr: a.estimatedMagErr }
            : {})
      });
    } else {
      onlyACount += 1;
      entries.push({
        kind: "only_a",
        raHoursA: a.raHours,
        decDegA: a.decDeg,
        raHoursB: null,
        decDegB: null,
        sepArcsec: null,
        positionAngleDeg: null,
        rateArcsecPerHour: null,
        snr: a.snr,
        ...(typeof a.estimatedMag === "number" ? { estimatedMag: a.estimatedMag } : {}),
        ...(typeof a.estimatedMagErr === "number" ? { estimatedMagErr: a.estimatedMagErr } : {})
      });
    }
  }

  for (let j = 0; j < listB.length; j += 1) {
    if (matchedB.has(j)) continue;
    const b = listB[j];
    if (!b) continue;
    onlyBCount += 1;
    entries.push({
      kind: "only_b",
      raHoursA: null,
      decDegA: null,
      raHoursB: b.raHours,
      decDegB: b.decDeg,
      sepArcsec: null,
      positionAngleDeg: null,
      rateArcsecPerHour: null,
      snr: b.snr,
      ...(typeof b.estimatedMag === "number" ? { estimatedMag: b.estimatedMag } : {}),
      ...(typeof b.estimatedMagErr === "number" ? { estimatedMagErr: b.estimatedMagErr } : {})
    });
  }

  const kindOrder: Readonly<Record<BlinkMatchKind, number>> = {
    moved: 0,
    only_b: 1,
    only_a: 2,
    stationary: 3
  };
  entries.sort((x, y) => kindOrder[x.kind] - kindOrder[y.kind] || y.snr - x.snr);

  return {
    overlapping,
    centerSeparationDeg,
    dtHours,
    stationaryCount,
    movedCount,
    onlyACount,
    onlyBCount,
    entries
  };
}
