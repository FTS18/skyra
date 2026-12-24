import { Hono } from "hono";
import { BoundedTtlCache, SingleFlightCoalescer } from "../lib/cachePrimitives.ts";
import type { R2BucketLike } from "../lib/d1GalleryStore.ts";
import { readR2JsonCache, writeR2JsonCache } from "../lib/r2JsonCache.ts";
import {
  CURATED_APOD_FALLBACK,
  normalizeApodPayload,
  normalizeEpicFrames,
  type ApodPayload,
  type EpicFrame
} from "../lib/spaceMediaData.ts";
import { registerSpaceMediaLibraryRoutes } from "./spaceMediaLibraryRoutes.ts";

export interface SpaceMediaRouterOptions {
  readonly nasaApiKey?: string | undefined;
  readonly cacheBucket?: R2BucketLike | null;
}

const APOD_TTL_MS = 6 * 60 * 60 * 1000;
const EPIC_TTL_MS = 2 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 7000;

export function createSpaceMediaRouter(options: SpaceMediaRouterOptions = {}): Hono {
  const router = new Hono();
  const apiKey = options.nasaApiKey?.trim() || "DEMO_KEY";
  const bucket = options.cacheBucket ?? null;

  const apodCache = new BoundedTtlCache<string, ApodPayload>(2, APOD_TTL_MS);
  const epicCache = new BoundedTtlCache<string, EpicFrame[]>(2, EPIC_TTL_MS);
  const apodFlight = new SingleFlightCoalescer<string, ApodPayload>();
  const epicFlight = new SingleFlightCoalescer<string, EpicFrame[]>();

  router.get("/apod", async (c) => {
    const dateKey = new Date().toISOString().slice(0, 10);
    const cacheKey = `apod:${dateKey}`;
    const r2Key = `space-media-cache/apod-${dateKey}.json`;

    const fresh = apodCache.getFresh(cacheKey);
    if (fresh) {
      c.header("Cache-Control", "public, max-age=3600");
      return c.json(fresh);
    }

    const result = await apodFlight.run(cacheKey, async () => {
      const fromR2 = await readR2JsonCache<ApodPayload>(bucket, r2Key);
      if (fromR2) {
        apodCache.set(cacheKey, fromR2);
        return fromR2;
      }

      try {
        const res = await fetch(
          `https://api.nasa.gov/planetary/apod?api_key=${encodeURIComponent(apiKey)}&thumbs=true`,
          { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }
        );
        if (!res.ok) throw new Error(`APOD HTTP ${String(res.status)}`);
        const normalized = normalizeApodPayload(await res.json());
        if (!normalized) throw new Error("Invalid APOD payload");
        apodCache.set(cacheKey, normalized);
        void writeR2JsonCache(bucket, r2Key, normalized, APOD_TTL_MS);
        return normalized;
      } catch {
        const stale = apodCache.getStale(cacheKey);
        if (stale) return stale;
        // Fall back to a curated public-domain Webb highlight when DEMO_KEY hits rate limits.
        return CURATED_APOD_FALLBACK;
      }
    });

    c.header("Cache-Control", "public, max-age=3600");
    return c.json(result);
  });

  router.get("/epic", async (c) => {
    const cacheKey = "epic:latest";
    const r2Key = "space-media-cache/epic-latest.json";

    const fresh = epicCache.getFresh(cacheKey);
    if (fresh) {
      c.header("Cache-Control", "public, max-age=1800");
      return c.json({ source: "nasa-epic", frames: fresh });
    }

    const frames = await epicFlight.run(cacheKey, async () => {
      const fromR2 = await readR2JsonCache<EpicFrame[]>(bucket, r2Key);
      if (fromR2 && fromR2.length > 0) {
        epicCache.set(cacheKey, fromR2);
        return fromR2;
      }

      const endpoints = [
        "https://epic.gsfc.nasa.gov/api/natural",
        `https://api.nasa.gov/EPIC/api/natural?api_key=${encodeURIComponent(apiKey)}`
      ];
      for (const endpoint of endpoints) {
        try {
          const res = await fetch(endpoint, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
          if (!res.ok) continue;
          const normalized = normalizeEpicFrames(await res.json());
          if (normalized.length > 0) {
            epicCache.set(cacheKey, normalized);
            void writeR2JsonCache(bucket, r2Key, normalized, EPIC_TTL_MS);
            return normalized;
          }
        } catch {
          // Try next endpoint.
        }
      }
      return epicCache.getStale(cacheKey) ?? [];
    });

    c.header("Cache-Control", frames.length > 0 ? "public, max-age=1800" : "no-store");
    return c.json({ source: frames.length > 0 ? "nasa-epic" : "unavailable", frames });
  });

  registerSpaceMediaLibraryRoutes(router, bucket);

  return router;
}
