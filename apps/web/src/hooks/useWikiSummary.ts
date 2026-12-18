import {
  buildWikiSearchCandidates,
  isAstronomicalWikiSummary,
  type WikiLookupQuery,
  type WikiSummaryPayload
} from "@skyra/astro-core";
import { useEffect, useState } from "react";
import { apiUrl, shouldUseBackendApi } from "../lib/apiClient.ts";
import type { EnrichedSelection } from "./useSkyraEngine.ts";

interface RawWikiRestSummary {
  readonly type?: string;
  readonly title?: string;
  readonly description?: string;
  readonly extract?: string;
  readonly thumbnail?: { readonly source?: string };
  readonly content_urls?: { readonly desktop?: { readonly page?: string } };
}

interface ApiWikiResponse {
  readonly found?: boolean;
  readonly summary?: WikiSummaryPayload | null;
}

interface PersistedWikiEntry {
  readonly updatedAt: number;
  readonly summary: WikiSummaryPayload | null;
}

export interface WikiLookupState {
  readonly loading: boolean;
  readonly summary: WikiSummaryPayload | null;
}

const PERSIST_STORAGE_KEY = "skyra.wiki.cache.v1";
const PERSIST_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_PERSISTED_ENTRIES = 80;
const WIKI_TIMEOUT_MS = 5000;
const MAX_PARALLEL_CANDIDATES = 4;
const TARGET_THUMB_WIDTH = 320;

const sessionCache = new Map<string, PersistedWikiEntry>();
let storeHydrated = false;
let apiProxyRetryAfterMs = 0;

function compactThumbUrl(rawUrl: string | undefined): string | undefined {
  if (!rawUrl) return undefined;
  return rawUrl.replace(/(\/wikipedia\/commons\/thumb\/.+\/)(\d+)px-([^/]+)$/, (_m, prefix: string, w: string, file: string) => {
    const px = Number.parseInt(w, 10);
    if (!Number.isFinite(px) || px <= TARGET_THUMB_WIDTH) return `${prefix}${w}px-${file}`;
    return `${prefix}${String(TARGET_THUMB_WIDTH)}px-${file}`;
  });
}

function hydrateSessionCache(): void {
  if (storeHydrated || typeof window === "undefined") return;
  storeHydrated = true;
  try {
    const raw = window.localStorage.getItem(PERSIST_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, PersistedWikiEntry>;
    const cutoff = Date.now() - PERSIST_TTL_MS;
    for (const [key, entry] of Object.entries(parsed)) {
      if (typeof entry.updatedAt === "number" && entry.updatedAt >= cutoff) {
        sessionCache.set(key, entry);
      }
    }
  } catch {
    // Ignore corrupt localStorage entries.
  }
}

function persistCache(): void {
  if (typeof window === "undefined") return;
  try {
    const entries = [...sessionCache.entries()]
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, MAX_PERSISTED_ENTRIES);
    window.localStorage.setItem(PERSIST_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Storage quota full or disabled in private browsing.
  }
}

async function fetchCandidate(
  candidate: string,
  signal: AbortSignal
): Promise<WikiSummaryPayload | null> {
  try {
    const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate)}?redirect=true`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal
    });
    if (!res.ok) return null;
    const data = (await res.json()) as RawWikiRestSummary;
    if (!isAstronomicalWikiSummary(data) || !data.title || !data.extract) return null;

    const pageUrl =
      data.content_urls?.desktop?.page ??
      `https://en.wikipedia.org/wiki/${encodeURIComponent(candidate)}`;
    const thumb = compactThumbUrl(data.thumbnail?.source);
    return {
      title: data.title,
      extract: data.extract,
      pageUrl,
      ...(thumb ? { thumbnailUrl: thumb } : {}),
      ...(data.description ? { description: data.description } : {})
    };
  } catch {
    return null;
  }
}

async function fetchDirectWikipedia(
  query: WikiLookupQuery,
  outerSignal: AbortSignal
): Promise<WikiSummaryPayload | null> {
  const candidates = buildWikiSearchCandidates(query).slice(0, MAX_PARALLEL_CANDIDATES);
  if (candidates.length === 0) return null;

  const batchController = new AbortController();
  const onOuterAbort = () => {
    batchController.abort();
  };
  outerSignal.addEventListener("abort", onOuterAbort, { once: true });
  const timeoutId = window.setTimeout(() => {
    batchController.abort();
  }, WIKI_TIMEOUT_MS);

  try {
    // Fire candidates concurrently and return the highest-priority match as soon as it resolves.
    const requests = candidates.map((candidate) => fetchCandidate(candidate, batchController.signal));
    for (const req of requests) {
      if (outerSignal.aborted) break;
      const match = await req;
      if (match) {
        batchController.abort();
        return match;
      }
    }
    return null;
  } finally {
    window.clearTimeout(timeoutId);
    outerSignal.removeEventListener("abort", onOuterAbort);
  }
}

const PROXY_SUPPORTED_KINDS = new Set(["planet", "dso", "star", "satellite"]);

async function resolveWikiSummary(
  query: WikiLookupQuery,
  signal: AbortSignal
): Promise<WikiSummaryPayload | null> {
  if (
    PROXY_SUPPORTED_KINDS.has(query.kind) &&
    shouldUseBackendApi() &&
    Date.now() >= apiProxyRetryAfterMs
  ) {
    const params = new URLSearchParams({
      name: query.name,
      kind: query.kind
    });
    if (query.hdId !== undefined) params.set("hdId", String(query.hdId));
    if (query.noradId !== undefined) params.set("noradId", String(query.noradId));

    try {
      const res = await fetch(apiUrl(`/api/wiki?${params.toString()}`), { signal });
      if (res.ok) {
        const payload = (await res.json()) as ApiWikiResponse;
        if (payload.summary) {
          const thumb = compactThumbUrl(payload.summary.thumbnailUrl);
          return thumb ? { ...payload.summary, thumbnailUrl: thumb } : payload.summary;
        }
        return null;
      }
      if (res.status >= 500 || res.status === 404) {
        apiProxyRetryAfterMs = Date.now() + 60_000;
      }
    } catch {
      apiProxyRetryAfterMs = Date.now() + 60_000;
    }
  }

  return fetchDirectWikipedia(query, signal);
}

export function useWikiSummary(selection: EnrichedSelection): WikiLookupState {
  hydrateSessionCache();

  const name = selection.target.name;
  const kind = selection.target.kind;
  const hdId = selection.hdId;
  const noradId = selection.noradId;

  const cacheKey = `${kind}:${name}:${String(hdId ?? "")}:${String(noradId ?? "")}`;
  const cachedEntry = sessionCache.get(cacheKey);
  const hasFreshCached =
    cachedEntry !== undefined && Date.now() - cachedEntry.updatedAt < PERSIST_TTL_MS;

  const [state, setState] = useState<{
    readonly key: string;
    readonly loading: boolean;
    readonly summary: WikiSummaryPayload | null;
  }>({
    key: cacheKey,
    loading: !hasFreshCached,
    summary: cachedEntry?.summary ?? null
  });

  useEffect(() => {
    const existing = sessionCache.get(cacheKey);
    if (existing && Date.now() - existing.updatedAt < PERSIST_TTL_MS) {
      setState({
        key: cacheKey,
        loading: false,
        summary: existing.summary
      });
      return;
    }

    const controller = new AbortController();
    setState({ key: cacheKey, loading: true, summary: null });

    const query: WikiLookupQuery = {
      name,
      kind,
      ...(hdId !== undefined ? { hdId } : {}),
      ...(noradId !== undefined ? { noradId } : {})
    };

    void resolveWikiSummary(query, controller.signal).then((summary) => {
      if (controller.signal.aborted) return;
      sessionCache.set(cacheKey, { updatedAt: Date.now(), summary });
      persistCache();
      setState({ key: cacheKey, loading: false, summary });
    });

    return () => {
      controller.abort();
    };
  }, [cacheKey, hdId, kind, name, noradId]);

  if (state.key !== cacheKey) {
    return {
      loading: !hasFreshCached,
      summary: cachedEntry?.summary ?? null
    };
  }
  return { loading: state.loading, summary: state.summary };
}
