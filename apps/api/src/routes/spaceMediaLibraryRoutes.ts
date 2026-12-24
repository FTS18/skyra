import type { Hono } from "hono";
import { z } from "zod";
import { BoundedTtlCache, SingleFlightCoalescer } from "../lib/cachePrimitives.ts";
import type { R2BucketLike } from "../lib/d1GalleryStore.ts";
import { readR2JsonCache, writeR2JsonCache } from "../lib/r2JsonCache.ts";
import {
  buildDossierQuery,
  normalizeNasaSearchItems,
  selectAssetUrls,
  type SpaceAssetUrls,
  type SpaceMediaItem
} from "../lib/spaceMediaData.ts";

const SEARCH_TTL_MS = 6 * 60 * 60 * 1000;
const ASSET_TTL_MS = 24 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 7000;

const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
  type: z.enum(["image", "video"]).default("image"),
  page: z.coerce.number().int().min(1).max(20).default(1),
  limit: z.coerce.number().int().min(1).max(24).default(12)
});

const assetQuerySchema = z.object({
  nasaId: z.string().trim().min(1).max(160).regex(/^[a-zA-Z0-9._\-\s()]+$/)
});

const dossierQuerySchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["planet", "dso", "star", "constellation", "comet", "meteor", "satellite"])
});

export function registerSpaceMediaLibraryRoutes(router: Hono, bucket: R2BucketLike | null): void {
  const searchCache = new BoundedTtlCache<string, SpaceMediaItem[]>(120, SEARCH_TTL_MS);
  const assetCache = new BoundedTtlCache<string, SpaceAssetUrls>(160, ASSET_TTL_MS);
  const searchFlight = new SingleFlightCoalescer<string, SpaceMediaItem[]>();
  const assetFlight = new SingleFlightCoalescer<string, SpaceAssetUrls | null>();

  router.get("/search", async (c) => {
    const parsed = searchQuerySchema.safeParse({
      q: c.req.query("q"),
      type: c.req.query("type") ?? "image",
      page: c.req.query("page") ?? 1,
      limit: c.req.query("limit") ?? 12
    });
    if (!parsed.success) {
      return c.json({ error: "Invalid space media search query" }, 400);
    }

    const { q, type, page, limit } = parsed.data;
    const cacheKey = `${type}:${String(page)}:${String(limit)}:${q.toLowerCase()}`;
    const fresh = searchCache.getFresh(cacheKey);
    if (fresh) {
      c.header("Cache-Control", "public, max-age=21600");
      return c.json({ source: "nasa-library", items: fresh });
    }

    const items = await searchFlight.run(cacheKey, async () => {
      try {
        const url = new URL("https://images-api.nasa.gov/search");
        url.searchParams.set("q", q);
        url.searchParams.set("media_type", type);
        url.searchParams.set("page", String(page));
        const res = await fetch(url.toString(), { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
        if (!res.ok) throw new Error(`NASA search HTTP ${String(res.status)}`);
        const normalized = normalizeNasaSearchItems(await res.json(), limit);
        searchCache.set(cacheKey, normalized);
        return normalized;
      } catch {
        return searchCache.getStale(cacheKey) ?? [];
      }
    });

    c.header("Cache-Control", items.length > 0 ? "public, max-age=21600" : "no-store");
    return c.json({ source: items.length > 0 ? "nasa-library" : "unavailable", items });
  });

  router.get("/asset", async (c) => {
    const parsed = assetQuerySchema.safeParse({ nasaId: c.req.query("nasaId") });
    if (!parsed.success) {
      return c.json({ error: "Invalid NASA asset id" }, 400);
    }
    const { nasaId } = parsed.data;
    const fresh = assetCache.getFresh(nasaId);
    if (fresh) {
      c.header("Cache-Control", "public, max-age=86400");
      return c.json(fresh);
    }

    const resolved = await assetFlight.run(nasaId, async () => {
      try {
        const res = await fetch(
          `https://images-api.nasa.gov/asset/${encodeURIComponent(nasaId)}`,
          { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }
        );
        if (!res.ok) return null;
        const selected = selectAssetUrls(nasaId, await res.json());
        assetCache.set(nasaId, selected);
        return selected;
      } catch {
        return assetCache.getStale(nasaId) ?? null;
      }
    });

    if (!resolved) return c.json({ error: "Asset unavailable" }, 404);
    c.header("Cache-Control", "public, max-age=86400");
    return c.json(resolved);
  });

  router.get("/dossier", async (c) => {
    const parsed = dossierQuerySchema.safeParse({
      name: c.req.query("name"),
      kind: c.req.query("kind")
    });
    if (!parsed.success) {
      return c.json({ error: "Invalid dossier query" }, 400);
    }

    const searchQuery = buildDossierQuery(parsed.data.name, parsed.data.kind);
    if (!searchQuery) {
      c.header("Cache-Control", "public, max-age=86400");
      return c.json({ source: "skipped", items: [] });
    }

    const cacheKey = `dossier:${parsed.data.kind}:${searchQuery.toLowerCase()}`;
    const safeKey = cacheKey.replace(/[^a-z0-9:_-]+/g, "-").slice(0, 110);
    const r2Key = `space-media-cache/${safeKey}.json`;

    const fresh = searchCache.getFresh(cacheKey);
    if (fresh) {
      c.header("Cache-Control", "public, max-age=86400");
      return c.json({ source: "nasa-library", items: fresh });
    }

    const items = await searchFlight.run(cacheKey, async () => {
      const fromR2 = await readR2JsonCache<SpaceMediaItem[]>(bucket, r2Key);
      if (fromR2) {
        searchCache.set(cacheKey, fromR2, ASSET_TTL_MS);
        return fromR2;
      }

      try {
        const imgUrl = new URL("https://images-api.nasa.gov/search");
        imgUrl.searchParams.set("q", searchQuery);
        imgUrl.searchParams.set("media_type", "image");
        imgUrl.searchParams.set("page", "1");
        const vidUrl = new URL("https://images-api.nasa.gov/search");
        vidUrl.searchParams.set("q", searchQuery);
        vidUrl.searchParams.set("media_type", "video");
        vidUrl.searchParams.set("page", "1");

        const [imgRes, vidRes] = await Promise.all([
          fetch(imgUrl.toString(), { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }),
          fetch(vidUrl.toString(), { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }).catch(() => null)
        ]);

        const images = imgRes.ok ? normalizeNasaSearchItems(await imgRes.json(), 6) : [];
        const videos = vidRes && vidRes.ok ? normalizeNasaSearchItems(await vidRes.json(), 2) : [];
        const merged = [...images, ...videos];
        searchCache.set(cacheKey, merged, ASSET_TTL_MS);
        void writeR2JsonCache(bucket, r2Key, merged, ASSET_TTL_MS);
        return merged;
      } catch {
        return searchCache.getStale(cacheKey) ?? [];
      }
    });

    c.header("Cache-Control", "public, max-age=86400");
    return c.json({ source: "nasa-library", items });
  });
}
