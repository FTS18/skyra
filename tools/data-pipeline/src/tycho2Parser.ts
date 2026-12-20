import { raDecToUnitCartesian, type IndexedStarEntry } from "@skyra/astro-core";

function parseOptionalFloat(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const val = Number(trimmed);
  return Number.isFinite(val) ? val : null;
}

/**
 * Parses a single pipe-delimited Tycho-2 (I/259) tyc2.dat row into IndexedStarEntry.
 * Uses official I/259 conversions: V = VT - 0.090*(BT-VT), B-V = 0.850*(BT-VT).
 */
export function parseTycho2Line(line: string, maxMag: number): IndexedStarEntry | null {
  if (!line || line.length < 40) return null;
  const cols = line.split("|");
  if (cols.length < 20) return null;

  const tycIdParts = (cols[0] ?? "").trim().split(/\s+/);
  const tyc1 = Number(tycIdParts[0] ?? "0");
  const tyc2 = Number(tycIdParts[1] ?? "0");
  const tyc3 = Number(tycIdParts[2] ?? "0");
  if (!Number.isFinite(tyc1) || !Number.isFinite(tyc2)) return null;

  const raDeg = parseOptionalFloat(cols[2]);
  const decDeg = parseOptionalFloat(cols[3]);
  if (raDeg === null || decDeg === null || raDeg < 0 || raDeg >= 360 || decDeg < -90 || decDeg > 90) {
    return null;
  }

  const btMag = parseOptionalFloat(cols[17]);
  const vtMag = parseOptionalFloat(cols[19]);
  if (btMag === null && vtMag === null) return null;

  const vMag =
    vtMag !== null && btMag !== null
      ? vtMag - 0.09 * (btMag - vtMag)
      : vtMag !== null
        ? vtMag
        : (btMag ?? 12) - 0.7;
  if (!Number.isFinite(vMag) || vMag > maxMag) return null;

  const bvColor =
    btMag !== null && vtMag !== null
      ? Math.max(-0.4, Math.min(2.2, 0.85 * (btMag - vtMag)))
      : 0.6;

  // Deterministic unique 32-bit pseudo-ID packing TYC1/TYC2/TYC3 with high bit set (avoids HYG collisions).
  const id = ((0x80000000 | ((tyc1 & 0x3fff) << 17) | ((tyc2 & 0x3fff) << 3) | (tyc3 & 0x7)) >>> 0);
  const unitEq = raDecToUnitCartesian(raDeg / 15, decDeg);
  return {
    index: 0,
    id,
    unitEq,
    magnitude: vMag,
    bvColor
  };
}
