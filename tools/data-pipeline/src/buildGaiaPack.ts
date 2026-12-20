import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { promisify } from "node:util";
import { createGunzip } from "node:zlib";
import {
  buildMultiPassQuadIndex,
  encodeBinaryQuadIndex,
  vecToHealpixNest,
  type IndexedStarEntry,
  type QuadScaleTierConfig
} from "@skyra/astro-core";
import { parseGaiaCsvLine } from "./gaiaParser.ts";

/**
 * Builds an optional self-hosted Gaia DR3 (public domain, ESA) compact SKQI v2 KD-tree pack
 * (`plate_index_gaia_03.bin`, 0.14°-0.50°, G <= 13.5..14.0) using 12-byte octahedral quantized
 * stars (< 0.0003" precision) so sub-degree deep-sky frames solve without bundling into dist/APK.
 */

const execFileAsync = promisify(execFile);

const GAIA_TAP_URL = "https://gea.esac.esa.int/tap-server/tap/sync";
const GAIA_PACK_ID = "gaia_03";
const GAIA_PACK_FILENAME = "plate_index_gaia_03.bin";
const TAP_MAXREC = 2_000_000;
const DOWNLOAD_CONCURRENCY = 2;
const GAIA_TIERS: readonly QuadScaleTierConfig[] = [
  { name: "g03a", healpixOrder: 8, maxPerCell: 2, maxMagnitude: 13.6, minDiamDeg: 0.14, maxDiamDeg: 0.32, maxQuadsPerStar: 3, passes: 4 },
  { name: "g03b", healpixOrder: 7, maxPerCell: 3, maxMagnitude: 13.0, minDiamDeg: 0.26, maxDiamDeg: 0.55, maxQuadsPerStar: 3, passes: 4 }
];
const GAIA_ULTRA_TIERS: readonly QuadScaleTierConfig[] = [
  { name: "g015a", healpixOrder: 9, maxPerCell: 2, maxMagnitude: 14.5, minDiamDeg: 0.08, maxDiamDeg: 0.18, maxQuadsPerStar: 3, passes: 8 },
  { name: "g015b", healpixOrder: 8, maxPerCell: 3, maxMagnitude: 13.8, minDiamDeg: 0.16, maxDiamDeg: 0.28, maxQuadsPerStar: 3, passes: 6 }
];

interface PackManifestEntry {
  readonly id: string;
  readonly filename: string;
  readonly label: string;
  readonly fovRangeDeg: string;
  readonly magLimit: number;
  readonly starCount: number;
  readonly quadCount: number;
  readonly byteSize: number;
  readonly sha256: string;
  readonly cloudOnly?: boolean;
}

function parseArg(prefix: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

async function countCsvDataRows(filePath: string): Promise<number> {
  const rl = readline.createInterface({ input: createReadStream(filePath), crlfDelay: Infinity });
  let lines = 0;
  for await (const line of rl) {
    if (line.length > 0) lines += 1;
  }
  return Math.max(0, lines - 1);
}

function formatDegTag(deg: number): string {
  const sign = deg < 0 ? "m" : "";
  return `${sign}${Math.abs(deg).toString().padStart(2, "0")}`;
}

async function downloadSkyTile(
  ra0: number,
  ra1: number,
  dec0: number,
  dec1: number,
  maxMag: number,
  cacheDir: string
): Promise<string[]> {
  const isFullDec = dec0 <= -90 && dec1 >= 90;
  const decClause = isFullDec ? "" : ` AND dec>=${String(dec0)} AND dec<${String(dec1)}`;
  const decTag = isFullDec ? "" : `_d${formatDegTag(dec0)}_${formatDegTag(dec1)}`;
  const targetPath = path.join(
    cacheDir,
    `gaia_ra_${String(ra0).padStart(3, "0")}_${String(ra1).padStart(3, "0")}${decTag}_m${maxMag.toFixed(1)}.csv`
  );

  if (existsSync(targetPath) && statSync(targetPath).size > 200) {
    const cachedRows = await countCsvDataRows(targetPath);
    if (cachedRows < TAP_MAXREC) {
      process.stdout.write(`[gaia] cache hit ${path.basename(targetPath)} (${String(cachedRows)} stars)\n`);
      return [targetPath];
    }
    process.stdout.write(`[gaia] removing truncated cache ${path.basename(targetPath)} (${String(cachedRows)} rows >= MAXREC)\n`);
    unlinkSync(targetPath);
  }

  const partPath = `${targetPath}.part`;
  const adql = `SELECT source_id,ra,dec,phot_g_mean_mag,bp_rp FROM gaiadr3.gaia_source WHERE ra>=${String(ra0)} AND ra<${String(ra1)}${decClause} AND phot_g_mean_mag<=${String(maxMag)}`;
  const url = `${GAIA_TAP_URL}?REQUEST=doQuery&LANG=ADQL&FORMAT=csv&MAXREC=${String(TAP_MAXREC)}&QUERY=${encodeURIComponent(adql)}`;
  try {
    // Use curl.exe when available so Windows IPv6/undici quirks don't stall ESA TAP requests.
    await execFileAsync(
      process.platform === "win32" ? "curl.exe" : "curl",
      ["-fsSL", "--compressed", "--retry", "2", "--retry-delay", "3", "--max-time", "240", "-o", partPath, url],
      { maxBuffer: 1024 * 1024 }
    );
    const dataRows = await countCsvDataRows(partPath);
    if (dataRows >= TAP_MAXREC) {
      unlinkSync(partPath);
      if (dec1 - dec0 <= 5) {
        throw new Error(`ESA Gaia TAP slice RA [${String(ra0)}, ${String(ra1)}), Dec [${String(dec0)}, ${String(dec1)}) still exceeded MAXREC=${String(TAP_MAXREC)}.`);
      }
      const midDec = Math.round((dec0 + dec1) / 2);
      process.stdout.write(`[gaia] slice ${path.basename(targetPath)} hit MAXREC=${String(TAP_MAXREC)}, splitting Dec at ${String(midDec)}\n`);
      const south = await downloadSkyTile(ra0, ra1, dec0, midDec, maxMag, cacheDir);
      const north = await downloadSkyTile(ra0, ra1, midDec, dec1, maxMag, cacheDir);
      return [...south, ...north];
    }
    renameSync(partPath, targetPath);
    const mb = (statSync(targetPath).size / (1024 * 1024)).toFixed(2);
    process.stdout.write(`[gaia] fetched ${path.basename(targetPath)} (${String(dataRows)} stars, ${mb} MB)\n`);
    return [targetPath];
  } catch (err: unknown) {
    if (existsSync(partPath)) {
      try {
        unlinkSync(partPath);
      } catch {
        // Ignore partial cleanup error.
      }
    }
    throw err;
  }
}

function insertIntoCell(
  cellMap: Map<number, IndexedStarEntry[]>,
  cell: number,
  star: IndexedStarEntry,
  keepPerCell: number
): void {
  const bucket = cellMap.get(cell);
  if (!bucket) {
    cellMap.set(cell, [star]);
    return;
  }
  const last = bucket[bucket.length - 1];
  if (bucket.length >= keepPerCell && last && star.magnitude >= last.magnitude) {
    return;
  }
  let pos = bucket.length;
  while (pos > 0) {
    const prev = bucket[pos - 1];
    if (!prev || star.magnitude >= prev.magnitude) break;
    pos -= 1;
  }
  bucket.splice(pos, 0, star);
  if (bucket.length > keepPerCell) {
    bucket.pop();
  }
}

/**
 * Streams CSV/gzip files directly into per-tier HEALPix top-K buckets so multi-million-row
 * Gaia DR3 slices never accumulate simultaneously in V8 heap memory.
 */
async function streamCompactFromCsvFiles(
  files: readonly string[],
  maxMag: number
): Promise<{ readonly totalParsed: number; readonly compacted: IndexedStarEntry[] }> {
  const tierStates = GAIA_TIERS.map((tier) => {
    const passCount = Math.max(1, tier.passes ?? 1);
    const keepPerCell = Math.min(18, tier.maxPerCell + Math.max(1, Math.floor(tier.maxPerCell * 0.5)) * (passCount - 1) + 1);
    const tierMaxMag = Math.min(maxMag, tier.maxMagnitude);
    return { tier, keepPerCell, tierMaxMag, cells: new Map<number, IndexedStarEntry[]>() };
  });

  let totalParsed = 0;
  for (const file of files) {
    const raw = createReadStream(file);
    const input = file.toLowerCase().endsWith(".gz") ? raw.pipe(createGunzip()) : raw;
    const rl = readline.createInterface({ input, crlfDelay: Infinity });
    let added = 0;
    for await (const line of rl) {
      const s = parseGaiaCsvLine(line, maxMag);
      if (!s) continue;
      added += 1;
      for (const st of tierStates) {
        if (s.magnitude > st.tierMaxMag) continue;
        const cell = vecToHealpixNest(st.tier.healpixOrder, s.unitEq);
        insertIntoCell(st.cells, cell, s, st.keepPerCell);
      }
    }
    totalParsed += added;
    process.stdout.write(`[gaia] ${path.basename(file)}: +${String(added)} stars (total parsed ${String(totalParsed)})\n`);
  }

  const unique = new Set<IndexedStarEntry>();
  for (const st of tierStates) {
    for (const bucket of st.cells.values()) {
      for (const star of bucket) unique.add(star);
    }
    st.cells.clear();
  }
  const compacted = Array.from(unique);
  compacted.sort((a, b) => a.magnitude - b.magnitude);
  return { totalParsed, compacted };
}

function readExistingManifestPacks(manifestPath: string): Map<string, PackManifestEntry> {
  const map = new Map<string, PackManifestEntry>();
  if (!existsSync(manifestPath)) return map;
  try {
    const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
    if (typeof parsed !== "object" || parsed === null || !("packs" in parsed) || !Array.isArray(parsed.packs)) {
      return map;
    }
    for (const raw of parsed.packs as readonly unknown[]) {
      if (typeof raw !== "object" || raw === null || !("id" in raw)) continue;
      const candidateId = (raw as { readonly id: unknown }).id;
      if (typeof candidateId === "string") {
        map.set(candidateId, raw as PackManifestEntry);
      }
    }
  } catch {
    return map;
  }
  return map;
}

async function main(): Promise<void> {
  const inputPath = parseArg("--input=");
  const fetchTap = process.argv.includes("--fetch-tap");
  const cacheDir = path.resolve(parseArg("--cache-dir=") ?? ".cache/gaia");
  const outDir = path.resolve(parseArg("--out=") ?? "dist/tycho-packs");
  const profile = parseArg("--profile=") === "ultra" ? "ultra" : "standard";
  const isUltra = profile === "ultra";
  const packId = isUltra ? "gaia_015" : GAIA_PACK_ID;
  const packFilename = isUltra ? "plate_index_gaia_015.bin" : GAIA_PACK_FILENAME;
  const packLabel = isUltra ? "Gaia DR3 Ultra Sub-Deg (Cloud)" : "Gaia DR3 Deep Sub-Deg";
  const packFovRange = isUltra ? "0.08°–0.28°" : "0.14°–0.55°";
  const tiers = isUltra ? GAIA_ULTRA_TIERS : GAIA_TIERS;
  const magLimit = Math.min(isUltra ? 15.0 : 14.5, Math.max(12.0, Number(parseArg("--mag=") ?? (isUltra ? "14.5" : "13.5"))));
  const sliceDeg = Math.max(5, Math.min(45, Number(parseArg("--slice-deg=") ?? "15")));

  if (!inputPath && !fetchTap) {
    process.stdout.write(
      [
        "Usage:",
        "  pnpm --filter @skyra/data-pipeline build:gaia-pack -- --input=/path/to/gaia_csv_dir [--out=dist/tycho-packs] [--mag=13.5] [--profile=standard|ultra]",
        "  pnpm --filter @skyra/data-pipeline build:gaia-pack -- --fetch-tap [--cache-dir=.cache/gaia] [--out=dist/tycho-packs] [--mag=13.5] [--slice-deg=15] [--profile=standard|ultra]",
        "",
        "Produces compact SKQI v2 plate_index_gaia_03.bin (standard, 0.14°-0.55°) or plate_index_gaia_015.bin (ultra, 0.08°-0.28°, cloudOnly)."
      ].join("\n") + "\n"
    );
    return;
  }

  let files: string[] = [];
  if (inputPath) {
    const resolved = path.resolve(inputPath);
    files = resolved.toLowerCase().endsWith(".csv") || resolved.toLowerCase().endsWith(".gz")
      ? [resolved]
      : readdirSync(resolved)
          .filter((f) => f.toLowerCase().endsWith(".csv") || f.toLowerCase().endsWith(".csv.gz"))
          .sort()
          .map((f) => path.join(resolved, f));
  } else {
    mkdirSync(cacheDir, { recursive: true });
    const ranges: Array<readonly [number, number]> = [];
    for (let ra = 0; ra < 360; ra += sliceDeg) {
      ranges.push([ra, Math.min(360, ra + sliceDeg)]);
    }
    const perRangeFiles: string[][] = Array.from({ length: ranges.length }, () => []);
    let nextIdx = 0;
    const workers = Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, ranges.length) }, async () => {
      while (nextIdx < ranges.length) {
        const idx = nextIdx;
        nextIdx += 1;
        const range = ranges[idx];
        if (!range) break;
        perRangeFiles[idx] = await downloadSkyTile(range[0], range[1], -90, 90, magLimit, cacheDir);
      }
    });
    await Promise.all(workers);
    files = perRangeFiles.flat();
  }

  // Allow slightly fainter V converted from red G <= magLimit stars so they aren't clipped unfairly.
  const { totalParsed, compacted } = await streamCompactFromCsvFiles(files, magLimit + 0.5);
  process.stdout.write(`[gaia] Total=${String(totalParsed)}, compacted=${String(compacted.length)} uniform stars\n`);

  const t0 = performance.now();
  const index = buildMultiPassQuadIndex(compacted, tiers, false);
  const ab = encodeBinaryQuadIndex(index, { compact: true });
  const buf = Buffer.from(ab);
  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, packFilename);
  writeFileSync(outPath, buf);
  const sha256 = createHash("sha256").update(buf).digest("hex");
  const mb = (buf.byteLength / (1024 * 1024)).toFixed(2);
  process.stdout.write(
    `[gaia] ${packFilename}: ${String(index.stars.length)} stars, ${String(index.quadCount)} quads, ${mb} MB SKQI v2 (${String(Math.round(performance.now() - t0))} ms)\n`
  );

  const manifestPath = path.join(outDir, "manifest.json");
  const merged = readExistingManifestPacks(manifestPath);
  merged.set(packId, {
    id: packId,
    filename: packFilename,
    label: packLabel,
    fovRangeDeg: packFovRange,
    magLimit,
    starCount: index.stars.length,
    quadCount: index.quadCount,
    byteSize: buf.byteLength,
    sha256,
    ...(isUltra ? { cloudOnly: true } : {})
  });
  const orderedIds = ["tycho_20", "tycho_10", "tycho_05", "gaia_03", "gaia_015"];
  const packs = orderedIds.map((id) => merged.get(id)).filter((p): p is PackManifestEntry => p !== undefined);
  const manifest = {
    version: 1,
    catalog: "Tycho-2 (I/259) + Gaia DR3 (ESA, public domain)",
    generatedAt: new Date().toISOString(),
    packs
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  process.stdout.write(`[gaia] Wrote manifest.json (${String(packs.length)} packs) to ${outDir}\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`[gaia] Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
