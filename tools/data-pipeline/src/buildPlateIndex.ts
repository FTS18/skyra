import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildMultiPassQuadIndex,
  decodeStarCatalog,
  encodeBinaryQuadIndex,
  type IndexedStarEntry,
  type QuadScaleTierConfig
} from "@skyra/astro-core";
import { ensureCloudflareSafePublicBinary } from "./cloudflareChunks.ts";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TOOL_ROOT = path.resolve(SCRIPT_DIR, "..");
const REPO_ROOT = path.resolve(TOOL_ROOT, "..", "..");
const DATA_DIR = path.join(REPO_ROOT, "apps", "web", "public", "data");
const TILES_DIR = path.join(DATA_DIR, "tiles");
const OUT_DIR = path.join(DATA_DIR, "astrometry");

const WIDE_MAG_LIMIT = 7.4;
const MID_MAG_LIMIT = 9.4;
const DEEP_MAG_LIMIT = 12.8;

// Wide-field multi-pass tiers (~3.5 deg to 68 deg quad diameter) for 5-80 deg phone/DSLR shots.
const WIDE_TIERS: readonly QuadScaleTierConfig[] = [
  { name: "w68", healpixOrder: 2, maxPerCell: 4, maxMagnitude: 4.8, minDiamDeg: 28, maxDiamDeg: 68, maxQuadsPerStar: 12, passes: 3 },
  { name: "w42", healpixOrder: 2, maxPerCell: 4, maxMagnitude: 5.4, minDiamDeg: 17, maxDiamDeg: 42, maxQuadsPerStar: 11, passes: 3 },
  { name: "w26", healpixOrder: 3, maxPerCell: 4, maxMagnitude: 6.1, minDiamDeg: 10, maxDiamDeg: 26, maxQuadsPerStar: 9, passes: 2 },
  { name: "w16", healpixOrder: 3, maxPerCell: 4, maxMagnitude: 6.8, minDiamDeg: 6.2, maxDiamDeg: 16, maxQuadsPerStar: 7, passes: 2 },
  { name: "w10", healpixOrder: 4, maxPerCell: 3, maxMagnitude: 7.4, minDiamDeg: 3.4, maxDiamDeg: 9.8, maxQuadsPerStar: 6, passes: 2 }
];

// Mid-field multi-pass tiers (~1.3 deg to 10.5 deg quad diameter) for telephoto/finder scopes.
const MID_TIERS: readonly QuadScaleTierConfig[] = [
  { name: "m10", healpixOrder: 4, maxPerCell: 3, maxMagnitude: 7.8, minDiamDeg: 4.2, maxDiamDeg: 10.5, maxQuadsPerStar: 6, passes: 2 },
  { name: "m6", healpixOrder: 4, maxPerCell: 3, maxMagnitude: 8.6, minDiamDeg: 2.3, maxDiamDeg: 6.0, maxQuadsPerStar: 5, passes: 2 },
  { name: "m3", healpixOrder: 5, maxPerCell: 3, maxMagnitude: 9.4, minDiamDeg: 1.3, maxDiamDeg: 3.4, maxQuadsPerStar: 5, passes: 2 }
];

// Deep narrow-field multi-pass tiers (~0.20 deg to 2.6 deg) across all HYG stars down to mag 12.8.
const DEEP_TIERS: readonly QuadScaleTierConfig[] = [
  { name: "d25", healpixOrder: 5, maxPerCell: 3, maxMagnitude: 9.8, minDiamDeg: 1.0, maxDiamDeg: 2.6, maxQuadsPerStar: 5, passes: 2 },
  { name: "d14", healpixOrder: 5, maxPerCell: 3, maxMagnitude: 10.8, minDiamDeg: 0.55, maxDiamDeg: 1.4, maxQuadsPerStar: 4, passes: 2 },
  { name: "d08", healpixOrder: 6, maxPerCell: 2, maxMagnitude: 11.8, minDiamDeg: 0.32, maxDiamDeg: 0.8, maxQuadsPerStar: 4, passes: 2 },
  { name: "d04", healpixOrder: 6, maxPerCell: 2, maxMagnitude: 12.8, minDiamDeg: 0.2, maxDiamDeg: 0.48, maxQuadsPerStar: 4, passes: 2 }
];

function loadAllCompiledStars(): IndexedStarEntry[] {
  const basePath = path.join(DATA_DIR, "stars_base.bin");
  if (!existsSync(basePath)) {
    throw new Error(`Missing ${basePath}. Run pnpm data:compile first.`);
  }

  const all: IndexedStarEntry[] = [];
  const appendCatalog = (filePath: string) => {
    const raw = readFileSync(filePath);
    const decoded = decodeStarCatalog(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
    for (let i = 0; i < decoded.count; i += 1) {
      const b = i * 3;
      const x = decoded.positions[b] ?? 0;
      const y = decoded.positions[b + 1] ?? 0;
      const z = decoded.positions[b + 2] ?? 0;
      const len = Math.hypot(x, y, z) || 1;
      all.push({
        index: 0,
        id: decoded.ids[i] ?? 0,
        unitEq: { x: x / len, y: y / len, z: z / len },
        magnitude: decoded.magnitudes[i] ?? 12,
        bvColor: decoded.bvColors[i] ?? 0.5
      });
    }
  };

  appendCatalog(basePath);
  if (existsSync(TILES_DIR)) {
    const tileFiles = readdirSync(TILES_DIR).filter((f) => f.endsWith(".bin")).sort();
    for (const file of tileFiles) {
      appendCatalog(path.join(TILES_DIR, file));
    }
  }

  all.sort((a, b) => a.magnitude - b.magnitude);
  return all;
}

function buildAndSave(
  outName: string,
  stars: readonly IndexedStarEntry[],
  tiers: readonly QuadScaleTierConfig[]
): void {
  const t0 = performance.now();
  const index = buildMultiPassQuadIndex(stars, tiers, false);
  const buf = encodeBinaryQuadIndex(index);
  const outPath = path.join(OUT_DIR, outName);
  writeFileSync(outPath, Buffer.from(buf));
  const chunked = ensureCloudflareSafePublicBinary(outPath);
  const ms = Math.round(performance.now() - t0);
  const mb = (buf.byteLength / (1024 * 1024)).toFixed(2);
  process.stdout.write(
    `[plate-index] ${outName}: ${String(index.stars.length)} stars, ${String(index.quadCount)} quads, ${String(index.tierCount)} tiers, ${mb} MB${chunked ? " (chunked <=16 MiB for CF Pages)" : ""} (${String(ms)} ms)\n`
  );
}

function main(): void {
  mkdirSync(OUT_DIR, { recursive: true });
  const allStars = loadAllCompiledStars();
  const wideStars = allStars.filter((s) => s.magnitude <= WIDE_MAG_LIMIT);
  const midStars = allStars.filter((s) => s.magnitude <= MID_MAG_LIMIT);
  const deepStars = allStars.filter((s) => s.magnitude <= DEEP_MAG_LIMIT);

  process.stdout.write(
    `[plate-index] Loaded ${String(allStars.length)} real HYG stars (wide <= ${String(WIDE_MAG_LIMIT)}: ${String(wideStars.length)}, mid <= ${String(MID_MAG_LIMIT)}: ${String(midStars.length)}, deep <= ${String(DEEP_MAG_LIMIT)}: ${String(deepStars.length)})\n`
  );

  buildAndSave("plate_index_wide.bin", wideStars, WIDE_TIERS);
  buildAndSave("plate_index_mid.bin", midStars, MID_TIERS);
  buildAndSave("plate_index_deep.bin", deepStars, DEEP_TIERS);
}

main();
