import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  FALLBACK_COMET_SEEDS,
  FALLBACK_TLE_RECORDS,
  parseMpcComets,
  parseTleFeed,
  propagateComets,
  type CometSeed,
  type SatelliteCategory,
  type TleRecord
} from "@skyra/astro-core";

const CELESTRAK_FEEDS: ReadonlyArray<{
  readonly category: SatelliteCategory;
  readonly url: string;
  readonly limit: number;
}> = [
  {
    category: "station",
    url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle",
    limit: 80
  },
  {
    category: "visual",
    url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=tle",
    limit: 220
  },
  {
    category: "starlink",
    url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=tle",
    limit: 280
  }
];

const MPC_URLS = [
  "https://astro.vanbuitenen.nl/cometelements?format=mpc",
  "https://www.minorplanetcenter.net/iau/Ephemeris/Comets/Soft00Cmt.txt"
] as const;

const FETCH_TIMEOUT_MS = 12_000;
const MAX_COMETS = 24;

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "Skyra-Ephemeris-Sync/1.0 (+https://github.com/FTS18/skyra)" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${String(res.status)} from ${url}`);
  }
  return res.text();
}

async function syncTles(outPath: string): Promise<void> {
  const merged = new Map<number, TleRecord>();
  let liveGroups = 0;

  for (const spec of CELESTRAK_FEEDS) {
    try {
      const text = await fetchText(spec.url);
      const parsed = parseTleFeed(text, spec.category).slice(0, spec.limit);
      if (parsed.length > 0) liveGroups += 1;
      for (const rec of parsed) {
        merged.set(rec.noradId, rec);
      }
    } catch (err) {
      console.warn(`[tle] Skipped ${spec.category}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  for (const fallback of FALLBACK_TLE_RECORDS) {
    if (!merged.has(fallback.noradId)) {
      merged.set(fallback.noradId, fallback);
    }
  }

  const records = [...merged.values()];
  const payload = {
    updatedAt: new Date().toISOString(),
    source: liveGroups > 0 ? "celestrak" : "fallback",
    count: records.length,
    records
  };
  await writeFile(outPath, `${JSON.stringify(payload)}\n`, "utf8");
  console.log(`[tle] Wrote ${String(records.length)} records (source=${payload.source}) -> ${outPath}`);
}

async function syncComets(outPath: string): Promise<void> {
  let parsedSeeds: readonly CometSeed[] = [];
  let source = "fallback";

  for (const url of MPC_URLS) {
    try {
      const text = await fetchText(url);
      const parsed = parseMpcComets(text);
      if (parsed.length > 0) {
        parsedSeeds = parsed;
        source = "mpc";
        break;
      }
    } catch (err) {
      console.warn(`[comets] Failed ${url}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  let selected: CometSeed[] = [];
  if (parsedSeeds.length > 0) {
    const byId = new Map(parsedSeeds.map((s) => [s.id, s]));
    const brightNow = propagateComets(new Date(), parsedSeeds)
      .filter((c) => Number.isFinite(c.magnitude) && c.magnitude <= 15.5)
      .sort((a, b) => a.magnitude - b.magnitude)
      .slice(0, MAX_COMETS);
    for (const c of brightNow) {
      const seed = byId.get(c.id);
      if (seed) selected.push(seed);
    }
  }

  const existingIds = new Set(selected.map((s) => s.id));
  for (const fb of FALLBACK_COMET_SEEDS) {
    if (!existingIds.has(fb.id) && selected.length < MAX_COMETS) {
      selected.push(fb);
    }
  }
  if (selected.length === 0) {
    selected = [...FALLBACK_COMET_SEEDS];
  }

  const payload = {
    updatedAt: new Date().toISOString(),
    source,
    count: selected.length,
    seeds: selected
  };
  await writeFile(outPath, `${JSON.stringify(payload)}\n`, "utf8");
  console.log(`[comets] Wrote ${String(selected.length)} seeds (source=${payload.source}) -> ${outPath}`);
}

async function main(): Promise<void> {
  const dataDir = resolve(import.meta.dirname, "../../../apps/web/public/data");
  await Promise.all([
    syncTles(resolve(dataDir, "tle_live.json")),
    syncComets(resolve(dataDir, "comets_live.json"))
  ]);
}

void main();
