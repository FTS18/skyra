import {
  buildWikiSearchCandidates,
  isAstronomicalWikiSummary,
  type WikiLookupQuery,
  type WikiSummaryPayload
} from "@skyra/astro-core";
import { useEffect, useState } from "react";
import { apiUrl } from "../lib/apiClient.ts";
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

export interface WikiLookupState {
  readonly loading: boolean;
  readonly summary: WikiSummaryPayload | null;
}

const sessionCache = new Map<string, WikiSummaryPayload | null>();
let apiProxyRetryAfterMs = 0;

async function fetchDirectWikipedia(
  query: WikiLookupQuery,
  signal: AbortSignal
): Promise<WikiSummaryPayload | null> {
  const candidates = buildWikiSearchCandidates(query);

  for (const candidate of candidates) {
    if (signal.aborted) break;
    try {
      const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate)}?redirect=true`;
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal
      });
      if (!res.ok) continue;
      const data = (await res.json()) as RawWikiRestSummary;
      if (!isAstronomicalWikiSummary(data) || !data.title || !data.extract) continue;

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
      continue;
    }
  }
  return null;
}

async function resolveWikiSummary(
  query: WikiLookupQuery,
  signal: AbortSignal
): Promise<WikiSummaryPayload | null> {
  if (Date.now() >= apiProxyRetryAfterMs) {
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
        return payload.summary ?? null;
      }
      if (res.status >= 500) {
        apiProxyRetryAfterMs = Date.now() + 60_000;
      }
    } catch {
      apiProxyRetryAfterMs = Date.now() + 60_000;
    }
  }

  return fetchDirectWikipedia(query, signal);
}

export function useWikiSummary(selection: EnrichedSelection): WikiLookupState {
  const name = selection.target.name;
  const kind = selection.target.kind;
  const hdId = selection.hdId;
  const noradId = selection.noradId;

  const cacheKey = `${kind}:${name}:${String(hdId ?? "")}:${String(noradId ?? "")}`;
  const cachedInitial = sessionCache.get(cacheKey);
  const hasCached = sessionCache.has(cacheKey);

  const [state, setState] = useState<{
    readonly key: string;
    readonly loading: boolean;
    readonly summary: WikiSummaryPayload | null;
  }>({
    key: cacheKey,
    loading: !hasCached,
    summary: cachedInitial ?? null
  });

  useEffect(() => {
    if (sessionCache.has(cacheKey)) {
      setState({
        key: cacheKey,
        loading: false,
        summary: sessionCache.get(cacheKey) ?? null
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
      sessionCache.set(cacheKey, summary);
      setState({ key: cacheKey, loading: false, summary });
    });

    return () => {
      controller.abort();
    };
  }, [cacheKey, hdId, kind, name, noradId]);

  if (state.key !== cacheKey) {
    return {
      loading: !hasCached,
      summary: cachedInitial ?? null
    };
  }
  return { loading: state.loading, summary: state.summary };
}
