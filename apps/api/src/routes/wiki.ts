import {
  buildWikiSearchCandidates,
  isAstronomicalWikiSummary,
  type WikiSummaryPayload
} from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";

interface RawWikiRestSummary {
  readonly type?: string;
  readonly title?: string;
  readonly description?: string;
  readonly extract?: string;
  readonly thumbnail?: { readonly source?: string };
  readonly content_urls?: { readonly desktop?: { readonly page?: string } };
}

interface CacheEntry {
  readonly fetchedAtMs: number;
  readonly summary: WikiSummaryPayload | null;
}

const WIKI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const cache = new Map<string, CacheEntry>();

const querySchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["planet", "dso", "star", "satellite"]),
  hdId: z.coerce.number().int().positive().optional(),
  noradId: z.coerce.number().int().positive().optional()
});

async function fetchCandidateSummary(candidate: string): Promise<WikiSummaryPayload | null> {
  const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate)}?redirect=true`;
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "Api-User-Agent": "SkyraPlanetarium/1.0 (https://skyra.app)"
    },
    signal: AbortSignal.timeout(4500)
  });
  if (!res.ok) return null;

  const data = (await res.json()) as RawWikiRestSummary;
  if (!isAstronomicalWikiSummary(data)) return null;
  if (!data.title || !data.extract) return null;

  const pageUrl =
    data.content_urls?.desktop?.page ??
    `https://en.wikipedia.org/wiki/${encodeURIComponent(candidate)}`;

  return {
    title: data.title,
    extract: data.extract,
    pageUrl,
    ...(data.thumbnail?.source ? { thumbnailUrl: data.thumbnail.source } : {}),
    ...(data.description ? { description: data.description } : {})
  };
}

export function createWikiRouter(): Hono {
  const router = new Hono();

  router.get("/", async (c) => {
    const parsed = querySchema.safeParse({
      name: c.req.query("name"),
      kind: c.req.query("kind"),
      hdId: c.req.query("hdId"),
      noradId: c.req.query("noradId")
    });
    if (!parsed.success) {
      return c.json({ error: "Invalid Wikipedia lookup query" }, 400);
    }

    const q = parsed.data;
    const cacheKey = `${q.kind}:${q.name}:${String(q.hdId ?? "")}:${String(q.noradId ?? "")}`;
    const cached = cache.get(cacheKey);
    const now = Date.now();
    if (cached && now - cached.fetchedAtMs < WIKI_CACHE_TTL_MS) {
      c.header("Cache-Control", "public, max-age=86400");
      return c.json({ found: cached.summary !== null, summary: cached.summary });
    }

    const candidates = buildWikiSearchCandidates({
      name: q.name,
      kind: q.kind,
      ...(q.hdId !== undefined ? { hdId: q.hdId } : {}),
      ...(q.noradId !== undefined ? { noradId: q.noradId } : {})
    });

    let resolved: WikiSummaryPayload | null = null;
    for (const candidate of candidates) {
      try {
        const hit = await fetchCandidateSummary(candidate);
        if (hit) {
          resolved = hit;
          break;
        }
      } catch {
        continue;
      }
    }

    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(cacheKey, { fetchedAtMs: now, summary: resolved });

    c.header("Cache-Control", "public, max-age=3600");
    return c.json({ found: resolved !== null, summary: resolved });
  });

  return router;
}
