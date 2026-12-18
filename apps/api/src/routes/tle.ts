import {
  FALLBACK_TLE_RECORDS,
  parseTleFeed,
  type SatelliteCategory,
  type TleRecord
} from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";
import { SingleFlightCoalescer } from "../lib/cachePrimitives.ts";
import type { ApiEnv } from "../lib/env.ts";

const querySchema = z.object({
  group: z.enum(["stations", "visual", "starlink", "all"]).default("all")
});

interface CachedGroup {
  readonly fetchedAtMs: number;
  readonly source: "celestrak" | "fallback";
  readonly records: readonly TleRecord[];
}

const CELESTRAK_URLS: Readonly<
  Record<"stations" | "visual" | "starlink", { readonly url: string; readonly category: SatelliteCategory }>
> = {
  stations: {
    url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle",
    category: "station"
  },
  visual: {
    url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=visual&FORMAT=tle",
    category: "visual"
  },
  starlink: {
    url: "https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=tle",
    category: "starlink"
  }
};

const MAX_RECORDS_RETURNED = 3500;
const cache = new Map<string, CachedGroup>();
const inFlight = new SingleFlightCoalescer<string, CachedGroup>();

export function getCachedTleRecords(): readonly TleRecord[] {
  const liveAll = cache.get("all")?.records;
  if (liveAll && liveAll.length > 0) return liveAll;
  const liveStations = cache.get("stations")?.records;
  if (liveStations && liveStations.length > 0) return liveStations;
  return FALLBACK_TLE_RECORDS;
}

async function fetchCelesTrakGroup(
  group: "stations" | "visual" | "starlink"
): Promise<TleRecord[]> {
  const spec = CELESTRAK_URLS[group];
  const res = await fetch(spec.url, { signal: AbortSignal.timeout(6000) });
  if (!res.ok) {
    throw new Error(`CelesTrak returned ${String(res.status)} for ${group}`);
  }
  const text = await res.text();
  return parseTleFeed(text, spec.category);
}

export function createTleRouter(env: ApiEnv): Hono {
  const router = new Hono();

  router.get("/", async (c) => {
    const parsed = querySchema.safeParse({ group: c.req.query("group") });
    if (!parsed.success) {
      return c.json({ error: "Invalid TLE group parameter" }, 400);
    }

    const group = parsed.data.group;
    const ttlMs = env.CELESTRAK_CACHE_TTL_SECONDS * 1000;
    const cached = cache.get(group);
    const now = Date.now();

    if (cached && now - cached.fetchedAtMs < ttlMs) {
      c.header("Cache-Control", `public, max-age=${String(env.CELESTRAK_CACHE_TTL_SECONDS)}`);
      return c.json({
        source: cached.source,
        count: cached.records.length,
        records: cached.records
      });
    }

    const resolved = await inFlight.run(group, async () => {
      const innerCached = cache.get(group);
      const ts = Date.now();
      if (innerCached && ts - innerCached.fetchedAtMs < ttlMs) {
        return innerCached;
      }

      const targets: Array<"stations" | "visual" | "starlink"> =
        group === "all" ? ["stations", "visual", "starlink"] : [group];

      try {
        const settled = await Promise.allSettled(targets.map((g) => fetchCelesTrakGroup(g)));
        const merged = new Map<number, TleRecord>();

        for (const fallback of FALLBACK_TLE_RECORDS) {
          merged.set(fallback.noradId, fallback);
        }

        let liveHits = 0;
        for (const outcome of settled) {
          if (outcome.status !== "fulfilled") continue;
          if (outcome.value.length > 0) liveHits += 1;
          for (const record of outcome.value) {
            merged.set(record.noradId, record);
            if (merged.size >= MAX_RECORDS_RETURNED) break;
          }
        }

        const records = [...merged.values()];
        const source: "celestrak" | "fallback" = liveHits > 0 ? "celestrak" : "fallback";
        const entry: CachedGroup = { fetchedAtMs: ts, source, records };
        cache.set(group, entry);
        return entry;
      } catch {
        const entry: CachedGroup = {
          fetchedAtMs: ts,
          source: "fallback",
          records: cache.get(group)?.records ?? [...FALLBACK_TLE_RECORDS]
        };
        cache.set(group, entry);
        return entry;
      }
    });

    c.header("Cache-Control", `public, max-age=${String(env.CELESTRAK_CACHE_TTL_SECONDS)}`);
    return c.json({
      source: resolved.source,
      count: resolved.records.length,
      records: resolved.records
    });
  });

  return router;
}
