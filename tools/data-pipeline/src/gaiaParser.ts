import { raDecToUnitCartesian, type IndexedStarEntry } from "@skyra/astro-core";

function parseFloatStrict(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const v = Number(trimmed);
  return Number.isFinite(v) ? v : null;
}

/**
 * Parses a single Gaia DR3 CSV row (`source_id,ra,dec,phot_g_mean_mag[,bp_rp]`) into IndexedStarEntry.
 * Uses the official ESA Gaia DR3 transformation from G and BP-RP to Johnson V magnitude.
 */
export function parseGaiaCsvLine(line: string, maxMag: number): IndexedStarEntry | null {
  if (!line || line.length < 16 || line.startsWith("source_id")) return null;
  const cols = line.split(",");
  if (cols.length < 4) return null;

  const raDeg = parseFloatStrict(cols[1]);
  const decDeg = parseFloatStrict(cols[2]);
  const gMag = parseFloatStrict(cols[3]);
  if (
    raDeg === null ||
    decDeg === null ||
    gMag === null ||
    raDeg < 0 ||
    raDeg >= 360 ||
    decDeg < -90 ||
    decDeg > 90
  ) {
    return null;
  }

  const bpRp = cols.length >= 5 ? (parseFloatStrict(cols[4]) ?? 0.8) : 0.8;
  const clampedBpRp = Math.max(-0.5, Math.min(4.0, bpRp));
  const vMag = gMag - (-0.0176 - 0.00686 * clampedBpRp - 0.1732 * clampedBpRp * clampedBpRp);
  if (!Number.isFinite(vMag) || vMag > maxMag) return null;

  const bvColor = Math.max(-0.4, Math.min(2.2, clampedBpRp * 0.72));
  const idStr = (cols[0] ?? "0").trim();
  // Fold 64-bit Gaia source_id deterministically into 31 bits with high bit set (avoids HYG/Tycho collisions).
  let hash = 0x811c9dc5;
  for (let i = 0; i < idStr.length; i += 1) {
    hash ^= idStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  const id = (0xc0000000 | (hash & 0x3fffffff)) >>> 0;
  const unitEq = raDecToUnitCartesian(raDeg / 15, decDeg);
  return {
    index: 0,
    id,
    unitEq,
    magnitude: vMag,
    bvColor
  };
}
