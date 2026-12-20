import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CLOUDFLARE_MAX_FILE_BYTES,
  CLOUDFLARE_SAFE_CHUNK_BYTES,
  ensureCloudflareSafePublicBinary,
  splitBinaryFileToChunks,
  type BinaryChunkPart
} from "./cloudflareChunks.ts";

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
  readonly parts?: readonly BinaryChunkPart[];
}

interface PackManifestFile {
  readonly version: number;
  readonly catalog: string;
  readonly generatedAt: string;
  readonly packs: readonly PackManifestEntry[];
}

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_ROOT = path.resolve(SCRIPT_DIR, "../../../apps/web/public");
const PUBLIC_ASTRO_DIR = path.join(PUBLIC_ROOT, "data/astrometry");
const TYCHO_DIST_DIR = path.resolve(SCRIPT_DIR, "../dist/tycho-packs");
const CF_PACKS_DIST_DIR = path.resolve(SCRIPT_DIR, "../dist/cf-pages-packs");

function assertAllFilesUnderLimit(dir: string, limitBytes: number): { readonly count: number; readonly maxBytes: number } {
  let count = 0;
  let maxBytes = 0;
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const size = statSync(full).size;
        count += 1;
        if (size > maxBytes) maxBytes = size;
        if (size >= limitBytes) {
          throw new Error(`File exceeds 25 MiB Cloudflare Pages limit: ${full} (${String(size)} bytes)`);
        }
      }
    }
  };
  walk(dir);
  return { count, maxBytes };
}

function cleanStaleChunks(dir: string): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (name.includes(".bin.part") || name.endsWith(".chunks.json")) {
      unlinkSync(path.join(dir, name));
    }
  }
}

function prepareBundledPublicIndices(): void {
  const midPath = path.join(PUBLIC_ASTRO_DIR, "plate_index_mid.bin");
  if (existsSync(midPath)) {
    const chunked = ensureCloudflareSafePublicBinary(midPath, CLOUDFLARE_SAFE_CHUNK_BYTES);
    process.stdout.write(
      chunked
        ? "[cf-pages] Split oversized plate_index_mid.bin into <=16 MiB parts in public/data/astrometry/\n"
        : "[cf-pages] plate_index_mid.bin already under limit.\n"
    );
  }
  const publicStats = assertAllFilesUnderLimit(PUBLIC_ROOT, CLOUDFLARE_MAX_FILE_BYTES);
  const maxMiB = (publicStats.maxBytes / (1024 * 1024)).toFixed(2);
  process.stdout.write(
    `[cf-pages] Verified apps/web/public: ${String(publicStats.count)} files, max ${maxMiB} MiB (< 25 MiB)\n`
  );
}

function prepareOptionalPackBundle(): void {
  const manifestPath = path.join(TYCHO_DIST_DIR, "manifest.json");
  if (!existsSync(manifestPath)) {
    process.stdout.write(`[cf-pages] No optional packs manifest found at ${manifestPath}; skipping external pack split.\n`);
    return;
  }

  mkdirSync(CF_PACKS_DIST_DIR, { recursive: true });
  cleanStaleChunks(CF_PACKS_DIST_DIR);
  const rawManifest = JSON.parse(readFileSync(manifestPath, "utf8")) as PackManifestFile;
  const outPacks: PackManifestEntry[] = [];

  for (const pack of rawManifest.packs) {
    const srcBin = path.join(TYCHO_DIST_DIR, pack.filename);
    if (!existsSync(srcBin)) {
      process.stdout.write(`[cf-pages] Skipping missing pack file ${pack.filename}\n`);
      continue;
    }
    const chunkManifest = splitBinaryFileToChunks(srcBin, CF_PACKS_DIST_DIR, CLOUDFLARE_SAFE_CHUNK_BYTES);
    if (pack.sha256 && chunkManifest.sha256.toLowerCase() !== pack.sha256.toLowerCase()) {
      throw new Error(`SHA-256 mismatch while chunking ${pack.filename}`);
    }
    // Single-file chunks for smaller files don't pollute dist/cf-pages-packs/ with a duplicate raw .bin.
    outPacks.push({
      ...pack,
      byteSize: chunkManifest.byteSize,
      sha256: chunkManifest.sha256,
      parts: chunkManifest.parts
    });
    process.stdout.write(
      `[cf-pages] ${pack.id}: ${String(chunkManifest.parts.length)} parts (${(chunkManifest.byteSize / (1024 * 1024)).toFixed(2)} MiB)\n`
    );
  }

  const outManifest: PackManifestFile = {
    version: rawManifest.version,
    catalog: rawManifest.catalog,
    generatedAt: new Date().toISOString(),
    packs: outPacks
  };
  writeFileSync(path.join(CF_PACKS_DIST_DIR, "manifest.json"), JSON.stringify(outManifest, null, 2) + "\n");
  writeFileSync(
    path.join(CF_PACKS_DIST_DIR, "_headers"),
    [
      "/*",
      "  Access-Control-Allow-Origin: *",
      "  Cache-Control: public, max-age=31536000, immutable",
      "",
      "/manifest.json",
      "  Access-Control-Allow-Origin: *",
      "  Cache-Control: public, max-age=300",
      ""
    ].join("\n")
  );

  const packStats = assertAllFilesUnderLimit(CF_PACKS_DIST_DIR, CLOUDFLARE_MAX_FILE_BYTES);
  const maxMiB = (packStats.maxBytes / (1024 * 1024)).toFixed(2);
  process.stdout.write(
    `[cf-pages] Ready dist/cf-pages-packs: ${String(packStats.count)} files, max ${maxMiB} MiB (< 25 MiB)\n`
  );
}

prepareBundledPublicIndices();
prepareOptionalPackBundle();
