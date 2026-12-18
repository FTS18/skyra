import {
  buildWikiSearchCandidates,
  isAstronomicalWikiSummary,
  type WikiSummaryPayload
} from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";
import { BoundedTtlCache, SingleFlightCoalescer } from "../lib/cachePrimitives.ts";

interface RawWikiRestSummary {
  readonly type?: string;
  readonly title?: string;
  readonly description?: string;
  readonly extract?: string;
  readonly thumbnail?: { readonly source?: string };
  readonly content_urls?: { readonly desktop?: { readonly page?: string } };
}

const WIKI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const MAX_PARALLEL_CANDIDATES = 4;
const cache = new BoundedTtlCache<string, WikiSummaryPayload | null>(MAX_CACHE_ENTRIES, WIKI_CACHE_TTL_MS);
const inFlight = new SingleFlightCoalescer<string, WikiSummaryPayload | null>();

const querySchema = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(["planet", "dso", "star", "constellation", "comet", "meteor", "satellite"]),
  hdId: z.coerce.number().int().positive().optional(),
  noradId: z.coerce.number().int().positive().optional()
});

async function fetchCandidateSummary(
  candidate: string,
  signal: AbortSignal
): Promise<WikiSummaryPayload | null> {
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate)}?redirect=true`;
    const res = await fetch(url, {
      headers: {
        Accept: "application/json",
        "Api-User-Agent": "SkyraPlanetarium/1.0 (https://skyra.pages.dev)"
      },
      signal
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
  } catch {
    return null;
  }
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
    const fresh = cache.getFresh(cacheKey);
    if (fresh !== undefined) {
      c.header("Cache-Control", "public, max-age=86400");
      return c.json({ found: fresh !== null, summary: fresh });
    }

    const resolved = await inFlight.run(cacheKey, async () => {
      const again = cache.getFresh(cacheKey);
      if (again !== undefined) return again;

      const candidates = buildWikiSearchCandidates({
        name: q.name,
        kind: q.kind,
        ...(q.hdId !== undefined ? { hdId: q.hdId } : {}),
        ...(q.noradId !== undefined ? { noradId: q.noradId } : {})
      }).slice(0, MAX_PARALLEL_CANDIDATES);

      const batchController = new AbortController();
      const timeoutId = setTimeout(() => {
        batchController.abort();
      }, 4500);

      let winner: WikiSummaryPayload | null = null;
      try {
        const requests = candidates.map((cand) =>
          fetchCandidateSummary(cand, batchController.signal)
        );
        for (const req of requests) {
          const hit = await req;
          if (hit) {
            winner = hit;
            batchController.abort();
            break;
          }
        }
      } finally {
        clearTimeout(timeoutId);
      }

      cache.set(cacheKey, winner);
      return winner;
    });

    c.header("Cache-Control", "public, max-age=3600");
    return c.json({ found: resolved !== null, summary: resolved });
  });

  return router;
}
