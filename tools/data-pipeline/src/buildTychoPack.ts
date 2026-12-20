import { createHash } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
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
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import {
  buildMultiPassQuadIndex,
  encodeBinaryQuadIndex,
  vecToHealpixNest,
  type IndexedStarEntry,
  type QuadScaleTierConfig
} from "@skyra/astro-core";
import { parseTycho2Line } from "./tycho2Parser.ts";

/**
 * Builds self-hosted scale-split Tycho-2 (I/259, public domain) SKQI v1 KD-tree packs
 * suitable for Cloudflare R2 or GitHub Releases without bundling multi-dozen-MB assets
 * into the web zip/APK.
 *
 * Future Gaia DR3 (G <= 14) extension note:
 * For < 0.25 deg narrowband plates, store quantized unit vectors (octahedral int16x2 +
 * uint16 mag + uint8 bp-rp = 7 bytes/star instead of 24 bytes/star in SKQI v1) with
 * regional HEALPix order-3 shards.
 */

interface TychoPackSpec {
  readonly id: "tycho_05" | "tycho_10" | "tycho_20";
  readonly filename: string;
  readonly label: string;
  readonly fovRangeDeg: string;
  readonly maxMagnitude: number;
  readonly tiers: readonly QuadScaleTierConfig[];
}

interface PackManifestEntry {
  readonly id: TychoPackSpec["id"];
  readonly filename: string;
  readonly label: string;
  readonly fovRangeDeg: string;
  readonly magLimit: number;
  readonly starCount: number;
  readonly quadCount: number;
  readonly byteSize: number;
  readonly sha256: string;
}

const CDS_TYCHO2_MIRRORS: readonly string[] = [
  "https://vizier.cfa.harvard.edu/ftp/cats/I/259/",
  "https://vizier.idia.ac.za/ftp/cats/I/259/"
];
const CDS_CHUNK_COUNT = 20;

const TYCHO_PACK_SPECS: readonly TychoPackSpec[] = [
  {
    id: "tycho_05",
    filename: "plate_index_tycho_05.bin",
    label: "Tycho-2 Ultra-Narrow",
    fovRangeDeg: "0.22°–0.65°",
    maxMagnitude: 11.8,
    tiers: [
      { name: "t05a", healpixOrder: 7, maxPerCell: 3, maxMagnitude: 11.8, minDiamDeg: 0.22, maxDiamDeg: 0.44, maxQuadsPerStar: 5, passes: 8 },
      { name: "t05b", healpixOrder: 7, maxPerCell: 3, maxMagnitude: 11.6, minDiamDeg: 0.36, maxDiamDeg: 0.65, maxQuadsPerStar: 4, passes: 6 }
    ]
  },
  {
    id: "tycho_10",
    filename: "plate_index_tycho_10.bin",
    label: "Tycho-2 Narrow",
    fovRangeDeg: "0.48°–1.35°",
    maxMagnitude: 11.4,
    tiers: [
      { name: "t10a", healpixOrder: 6, maxPerCell: 4, maxMagnitude: 11.4, minDiamDeg: 0.48, maxDiamDeg: 0.88, maxQuadsPerStar: 6, passes: 10 },
      { name: "t10b", healpixOrder: 6, maxPerCell: 4, maxMagnitude: 11.0, minDiamDeg: 0.72, maxDiamDeg: 1.35, maxQuadsPerStar: 5, passes: 8 }
    ]
  },
  {
    id: "tycho_20",
    filename: "plate_index_tycho_20.bin",
    label: "Tycho-2 Wide Scope",
    fovRangeDeg: "0.95°–2.10°",
    maxMagnitude: 10.8,
    tiers: [
      { name: "t20a", healpixOrder: 5, maxPerCell: 4, maxMagnitude: 10.8, minDiamDeg: 0.95, maxDiamDeg: 1.55, maxQuadsPerStar: 5, passes: 12 },
      { name: "t20b", healpixOrder: 5, maxPerCell: 4, maxMagnitude: 10.3, minDiamDeg: 1.35, maxDiamDeg: 2.1, maxQuadsPerStar: 4, passes: 8 }
    ]
  }
];

function parseArg(prefix: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

async function consumeStream(
  stream: NodeJS.ReadableStream,
  maxMag: number,
  out: IndexedStarEntry[]
): Promise<number> {
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let added = 0;
  for await (const line of rl) {
    const entry = parseTycho2Line(line, maxMag);
    if (entry) {
      out.push(entry);
      added += 1;
    }
  }
  return added;
}

async function readLocalInput(inputPath: string, maxMag: number): Promise<IndexedStarEntry[]> {
  if (!existsSync(inputPath)) {
    throw new Error(`Input path not found: ${inputPath}`);
  }
  const stars: IndexedStarEntry[] = [];
  const lower = inputPath.toLowerCase();
  const isSingleFile = lower.endsWith(".dat") || lower.endsWith(".gz");
  const files = isSingleFile
    ? [inputPath]
    : readdirSync(inputPath)
        .filter((f) => f.includes("tyc2.dat") || f.endsWith(".dat") || f.endsWith(".dat.gz"))
        .sort()
        .map((f) => path.join(inputPath, f));

  if (files.length === 0) {
    throw new Error(`No Tycho-2 .dat or .dat.gz files found in ${inputPath}`);
  }
  for (const file of files) {
    const rawStream = createReadStream(file);
    const input = file.toLowerCase().endsWith(".gz") ? rawStream.pipe(createGunzip()) : rawStream;
    const count = await consumeStream(input, maxMag, stars);
    process.stdout.write(`[tycho2] ${path.basename(file)}: +${String(count)} stars (total ${String(stars.length)})\n`);
  }
  return stars;
}

async function ensureCachedCdsChunks(cacheDir: string): Promise<string[]> {
  mkdirSync(cacheDir, { recursive: true });
  const names = Array.from(
    { length: CDS_CHUNK_COUNT },
    (_, i) => `tyc2.dat.${String(i).padStart(2, "0")}.gz`
  );
  const paths = names.map((n) => path.join(cacheDir, n));

  const downloadOne = async (idx: number): Promise<void> => {
    const name = names[idx] ?? "";
    const targetPath = paths[idx] ?? "";
    if (existsSync(targetPath) && statSync(targetPath).size > 100_000) {
      process.stdout.write(`[tycho2] cache hit ${name}\n`);
      return;
    }
    const partPath = `${targetPath}.part`;
    let lastErr: unknown = null;
    for (const mirror of CDS_TYCHO2_MIRRORS) {
      const url = `${mirror}${name}`;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
          if (!res.ok || !res.body) {
            throw new Error(`HTTP ${String(res.status)}`);
          }
          await pipeline(Readable.fromWeb(res.body), createWriteStream(partPath));
          renameSync(partPath, targetPath);
          const mb = (statSync(targetPath).size / (1024 * 1024)).toFixed(2);
          process.stdout.write(`[tycho2] fetched ${name} (${mb} MB)\n`);
          return;
        } catch (err: unknown) {
          lastErr = err;
          if (existsSync(partPath)) {
            try {
              unlinkSync(partPath);
            } catch {
              // Ignore cleanup failure for partial chunk.
            }
          }
        }
      }
    }
    throw new Error(`Failed downloading ${name} from all VizieR mirrors: ${String(lastErr)}`);
  };

  let cursor = 0;
  const workers = Array.from({ length: 4 }, async () => {
    while (cursor < names.length) {
      const idx = cursor;
      cursor += 1;
      await downloadOne(idx);
    }
  });
  await Promise.all(workers);
  return paths;
}

function compactStarsForSpec(
  sortedStars: readonly IndexedStarEntry[],
  spec: TychoPackSpec,
  magCap: number
): IndexedStarEntry[] {
  const maxMag = Math.min(magCap, spec.maxMagnitude);
  const kept = new Uint8Array(sortedStars.length);
  for (const tier of spec.tiers) {
    const passCount = Math.max(1, tier.passes ?? 1);
    const keepPerCell = Math.min(20, tier.maxPerCell + Math.max(1, Math.floor(tier.maxPerCell * 0.5)) * (passCount - 1) + 1);
    const cellCounts = new Map<number, number>();
    const tierMaxMag = Math.min(maxMag, tier.maxMagnitude);
    for (let i = 0; i < sortedStars.length; i += 1) {
      const s = sortedStars[i];
      if (!s || s.magnitude > tierMaxMag) break;
      const cell = vecToHealpixNest(tier.healpixOrder, s.unitEq);
      const count = cellCounts.get(cell) ?? 0;
      if (count >= keepPerCell) continue;
      cellCounts.set(cell, count + 1);
      kept[i] = 1;
    }
  }
  const out: IndexedStarEntry[] = [];
  for (let i = 0; i < sortedStars.length; i += 1) {
    const s = sortedStars[i];
    if (s && kept[i] === 1) out.push(s);
  }
  return out;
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

function sha256Hex(buffer: Buffer): string {
  return createHash("sha256").update(buffer).digest("hex");
}

async function main(): Promise<void> {
  const inputPath = parseArg("--input=");
  const fetchCds = process.argv.includes("--fetch-cds");
  const cacheDir = path.resolve(parseArg("--cache-dir=") ?? ".cache/tycho2");
  const outDir = path.resolve(parseArg("--out=") ?? "dist/tycho-packs");
  const magLimit = Math.min(12.8, Math.max(9.0, Number(parseArg("--mag=") ?? "11.8")));
  const scaleArg = parseArg("--scale=") ?? "all";

  if (!inputPath && !fetchCds) {
    process.stdout.write(
      [
        "Usage:",
        "  pnpm --filter @skyra/data-pipeline build:tycho-pack -- --input=/path/to/tyc2_dir [--out=dist/tycho-packs] [--mag=11.8] [--scale=all|05|10|20]",
        "  pnpm --filter @skyra/data-pipeline build:tycho-pack -- --fetch-cds [--cache-dir=.cache/tycho2] [--out=dist/tycho-packs] [--mag=11.8] [--scale=all|05|10|20]",
        "",
        "Uploads the generated plate_index_tycho_*.bin files and manifest.json to your own Cloudflare R2",
        "bucket or GitHub Release, then set VITE_PLATE_PACK_BASE_URL in apps/web/.env."
      ].join("\n") + "\n"
    );
    return;
  }

  const selectedSpecs =
    scaleArg === "all"
      ? TYCHO_PACK_SPECS
      : TYCHO_PACK_SPECS.filter((s) => s.id === `tycho_${scaleArg}` || s.id === scaleArg);
  if (selectedSpecs.length === 0) {
    throw new Error(`Unknown --scale value "${scaleArg}". Expected all, 05, 10, or 20.`);
  }

  if (fetchCds && !inputPath) {
    await ensureCachedCdsChunks(cacheDir);
  }
  const sourceDir = inputPath ? path.resolve(inputPath) : cacheDir;
  const maxSpecMag = Math.min(magLimit, Math.max(...selectedSpecs.map((s) => s.maxMagnitude)));
  const allStars = await readLocalInput(sourceDir, maxSpecMag);
  allStars.sort((a, b) => a.magnitude - b.magnitude);
  process.stdout.write(`[tycho2] Total filtered stars (V <= ${String(maxSpecMag)}): ${String(allStars.length)}\n`);

  mkdirSync(outDir, { recursive: true });
  const manifestPath = path.join(outDir, "manifest.json");
  const mergedPacks = readExistingManifestPacks(manifestPath);

  for (const spec of selectedSpecs) {
    const t0 = performance.now();
    const slice = compactStarsForSpec(allStars, spec, magLimit);
    process.stdout.write(`[tycho2] ${spec.filename}: compacted to ${String(slice.length)} uniform stars\n`);
    const index = buildMultiPassQuadIndex(slice, spec.tiers, false);
    const ab = encodeBinaryQuadIndex(index, { compact: true });
    const buf = Buffer.from(ab);
    const outPath = path.join(outDir, spec.filename);
    writeFileSync(outPath, buf);
    const sha256 = sha256Hex(buf);
    const mb = (buf.byteLength / (1024 * 1024)).toFixed(2);
    process.stdout.write(
      `[tycho2] ${spec.filename}: ${String(index.stars.length)} stars, ${String(index.quadCount)} quads, ${mb} MB (${String(Math.round(performance.now() - t0))} ms)\n`
    );
    mergedPacks.set(spec.id, {
      id: spec.id,
      filename: spec.filename,
      label: spec.label,
      fovRangeDeg: spec.fovRangeDeg,
      magLimit: Math.min(magLimit, spec.maxMagnitude),
      starCount: index.stars.length,
      quadCount: index.quadCount,
      byteSize: buf.byteLength,
      sha256
    });
  }

  const orderedIds = ["tycho_20", "tycho_10", "tycho_05", "gaia_03"];
  const orderedPacks = orderedIds
    .map((id) => mergedPacks.get(id))
    .filter((entry): entry is PackManifestEntry => entry !== undefined);
  for (const [id, entry] of mergedPacks.entries()) {
    if (!orderedIds.includes(id)) orderedPacks.push(entry);
  }
  const manifest = {
    version: 1,
    catalog: mergedPacks.has("gaia_03")
      ? "Tycho-2 (I/259) + Gaia DR3 (ESA, public domain)"
      : "Tycho-2 (I/259, public domain)",
    generatedAt: new Date().toISOString(),
    packs: orderedPacks
  };
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  process.stdout.write(`[tycho2] Wrote manifest.json (${String(orderedPacks.length)} packs) to ${outDir}\n`);
}

main().catch((err: unknown) => {
  process.stderr.write(`[tycho2] Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
