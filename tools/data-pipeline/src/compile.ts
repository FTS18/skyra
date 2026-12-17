import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import {
  computeSpatialBucketKey,
  encodeStarCatalog,
  type StarRecord
} from "@skyra/astro-core";
import {
  compileConstellations,
  compileDsos,
  extractStarNames
} from "./celestialDataParser.ts";
import { parseHygCsv } from "./hygParser.ts";

const BASE_MAG_LIMIT = 6.5;
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const TOOL_ROOT = path.resolve(SCRIPT_DIR, "..");
const RAW_DIR = path.join(TOOL_ROOT, "raw");
const REPO_ROOT = path.resolve(TOOL_ROOT, "..", "..");
const OUTPUT_DATA_DIR = path.join(REPO_ROOT, "apps", "web", "public", "data");
const OUTPUT_TILES_DIR = path.join(OUTPUT_DATA_DIR, "tiles");

function readHygText(args: readonly string[]): string {
  const idx = args.indexOf("--input");
  const custom = idx >= 0 ? args[idx + 1] : undefined;
  const candidates = custom
    ? [path.resolve(custom)]
    : [path.join(RAW_DIR, "hyg_v41.csv"), path.join(RAW_DIR, "hyg_v41.csv.gz")];

  const found = candidates.find((p) => existsSync(p));
  if (!found) {
    throw new Error(
      `Real HYG catalog not found in ${RAW_DIR}. Expected hyg_v41.csv or hyg_v41.csv.gz.`
    );
  }

  const rawBuf = readFileSync(found);
  return found.endsWith(".gz") ? gunzipSync(rawBuf).toString("utf8") : rawBuf.toString("utf8");
}

function readRequiredRaw(filename: string): string {
  const filePath = path.join(RAW_DIR, filename);
  if (!existsSync(filePath)) {
    throw new Error(`Missing required astronomical dataset: ${filePath}`);
  }
  return readFileSync(filePath, "utf8");
}

function main(): void {
  const hygText = readHygText(process.argv.slice(2));
  const extraStarNames = existsSync(path.join(RAW_DIR, "starnames.json"))
    ? extractStarNames(readRequiredRaw("starnames.json"))
    : {};

  const catalog = parseHygCsv(hygText, extraStarNames);
  const sorted = [...catalog.stars].sort((a, b) => a.magnitude - b.magnitude);

  const baseStars: StarRecord[] = [];
  const tileBuckets = new Map<string, StarRecord[]>();

  for (const star of sorted) {
    if (star.magnitude <= BASE_MAG_LIMIT) {
      baseStars.push(star);
      continue;
    }
    const coords = catalog.raDecById.get(star.id);
    if (!coords) continue;
    const key = computeSpatialBucketKey(coords.ra, coords.dec);
    const list = tileBuckets.get(key) ?? [];
    list.push(star);
    tileBuckets.set(key, list);
  }

  rmSync(OUTPUT_TILES_DIR, { recursive: true, force: true });
  mkdirSync(OUTPUT_TILES_DIR, { recursive: true });

  writeFileSync(
    path.join(OUTPUT_DATA_DIR, "stars_base.bin"),
    Buffer.from(encodeStarCatalog(baseStars))
  );

  for (const [key, stars] of tileBuckets.entries()) {
    writeFileSync(
      path.join(OUTPUT_TILES_DIR, `${key}.bin`),
      Buffer.from(encodeStarCatalog(stars))
    );
  }

  writeFileSync(
    path.join(OUTPUT_DATA_DIR, "stars_names.json"),
    JSON.stringify(catalog.namesById),
    "utf8"
  );

  writeFileSync(
    path.join(OUTPUT_DATA_DIR, "stars_meta.json"),
    JSON.stringify(catalog.metaById),
    "utf8"
  );

  const boundsPath = path.join(RAW_DIR, "constellations.bounds.json");
  const constellations = compileConstellations(
    readRequiredRaw("constellations.lines.json"),
    readRequiredRaw("constellations.json"),
    existsSync(boundsPath) ? readFileSync(boundsPath, "utf8") : undefined
  );
  writeFileSync(
    path.join(OUTPUT_DATA_DIR, "constellations.json"),
    JSON.stringify(constellations),
    "utf8"
  );

  const openNgcPath = path.join(RAW_DIR, "openngc.csv");
  const dsos = compileDsos(
    readRequiredRaw("dsos.bright.json"),
    readRequiredRaw("dsos.6.json"),
    existsSync(openNgcPath) ? readFileSync(openNgcPath, "utf8") : undefined
  );
  writeFileSync(path.join(OUTPUT_DATA_DIR, "dsos.json"), JSON.stringify(dsos), "utf8");

  process.stdout.write(
    `Compiled ${String(baseStars.length)} real base stars, ${String(tileBuckets.size)} LOD tiles (${String(sorted.length)} total stars), ${String(constellations.length)} constellations, ${String(dsos.length)} DSOs.\n`
  );
}

main();
