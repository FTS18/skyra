import {
  FALLBACK_COMET_SEEDS,
  parseMpcComets,
  propagateComets,
  type CometSeed
} from "@skyra/astro-core";
import { Hono } from "hono";
import { SingleFlightCoalescer } from "../lib/cachePrimitives.ts";

interface CachedComets {
  readonly fetchedAtMs: number;
  readonly source: "mpc" | "fallback";
  readonly seeds: readonly CometSeed[];
}

const MPC_FEED_URL = "https://astro.vanbuitenen.nl/cometelements?format=mpc";
const COMETS_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_BRIGHT_COMETS = 16;
let cache: CachedComets | null = null;
const inFlight = new SingleFlightCoalescer<string, CachedComets>();

function selectBrightestComets(seeds: readonly CometSeed[]): readonly CometSeed[] {
  const seedById = new Map(seeds.map((s) => [s.id, s]));
  const nowTargets = propagateComets(new Date(), seeds)
    .filter((t) => Number.isFinite(t.magnitude) && t.magnitude <= 14.5)
    .sort((a, b) => a.magnitude - b.magnitude)
    .slice(0, MAX_BRIGHT_COMETS);

  const selected: CometSeed[] = [];
  for (const target of nowTargets) {
    const seed = seedById.get(target.id);
    if (seed) selected.push(seed);
  }
  return selected.length > 0 ? selected : FALLBACK_COMET_SEEDS;
}

export function createCometsRouter(): Hono {
  const router = new Hono();

  router.get("/", async (c) => {
    const now = Date.now();
    if (cache && now - cache.fetchedAtMs < COMETS_TTL_MS) {
      c.header("Cache-Control", "public, max-age=21600");
      return c.json({
        source: cache.source,
        count: cache.seeds.length,
        seeds: cache.seeds
      });
    }

    const resolved = await inFlight.run("comets", async () => {
      const ts = Date.now();
      if (cache && ts - cache.fetchedAtMs < COMETS_TTL_MS) {
        return cache;
      }
      try {
        const res = await fetch(MPC_FEED_URL, { signal: AbortSignal.timeout(7000) });
        if (!res.ok) throw new Error(`MPC comet feed HTTP ${String(res.status)}`);
        const text = await res.text();
        const parsed = parseMpcComets(text);
        if (parsed.length === 0) throw new Error("MPC comet feed returned zero records");

        const seeds = selectBrightestComets(parsed);
        cache = { fetchedAtMs: ts, source: "mpc", seeds };
        return cache;
      } catch {
        return {
          fetchedAtMs: ts,
          source: cache?.source ?? ("fallback" as const),
          seeds: cache?.seeds ?? FALLBACK_COMET_SEEDS
        };
      }
    });

    c.header("Cache-Control", resolved.source === "mpc" ? "public, max-age=21600" : "public, max-age=300");
    return c.json({
      source: resolved.source,
      count: resolved.seeds.length,
      seeds: resolved.seeds
    });
  });

  return router;
}
