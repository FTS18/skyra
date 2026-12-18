import {
  FALLBACK_COMET_SEEDS,
  FALLBACK_TLE_RECORDS,
  type CometSeed,
  type TleRecord
} from "@skyra/astro-core";
import { apiUrl, shouldUseBackendApi } from "./apiClient.ts";

interface FeedPayload {
  readonly updatedAt?: string;
  readonly source?: string;
  readonly records?: readonly unknown[];
  readonly seeds?: readonly unknown[];
}

interface StoredFeedEnvelope<T> {
  readonly updatedAt: string;
  readonly fetchedAtMs: number;
  readonly source?: "live" | "bundled" | "cache";
  readonly data: readonly T[];
}

export type EphemerisSourceKind = "live" | "cache" | "bundled" | "fallback";

export interface EphemerisFeedResult<T> {
  readonly data: readonly T[];
  readonly updatedAtMs: number | null;
  readonly source: EphemerisSourceKind;
}

interface NativeEphemerisWindow extends Window {
  readonly SkyraNative?: {
    readonly getCachedEphemeris?: (kind: string) => string;
    readonly saveCachedEphemeris?: (kind: string, json: string) => void;
  };
}

export const GITHUB_RAW_TLE_URL =
  "https://raw.githubusercontent.com/FTS18/skyra/ephemeris-data/tle_live.json";
export const GITHUB_RAW_COMETS_URL =
  "https://raw.githubusercontent.com/FTS18/skyra/ephemeris-data/comets_live.json";
const GITHUB_MAIN_TLE_URL =
  "https://raw.githubusercontent.com/FTS18/skyra/main/apps/web/public/data/tle_live.json";
const GITHUB_MAIN_COMETS_URL =
  "https://raw.githubusercontent.com/FTS18/skyra/main/apps/web/public/data/comets_live.json";

const TLE_STORAGE_KEY = "skyra.live_tle.v1";
const COMETS_STORAGE_KEY = "skyra.live_comets.v1";
const LIVE_FETCH_TIMEOUT_MS = 6000;
const SYNC_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function parseUpdatedAtMs(updatedAt: string | undefined): number {
  if (!updatedAt) return 0;
  const parsed = Date.parse(updatedAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

function readStoredEnvelope<T>(
  storageKey: string,
  nativeKind: "tle" | "comets"
): StoredFeedEnvelope<T> | null {
  let best: StoredFeedEnvelope<T> | null = null;
  if (typeof window === "undefined") return null;

  const considerJson = (raw: string | undefined | null) => {
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as {
        readonly updatedAt?: string;
        readonly fetchedAtMs?: number;
        readonly source?: string;
        readonly data?: readonly T[];
        readonly records?: readonly T[];
        readonly seeds?: readonly T[];
      };
      const list = Array.isArray(parsed.data)
        ? parsed.data
        : Array.isArray(parsed.records)
          ? parsed.records
          : Array.isArray(parsed.seeds)
            ? parsed.seeds
            : null;
      if (!list || list.length === 0) return;
      const updatedAt = parsed.updatedAt ?? "";
      const fetchedAtMs =
        typeof parsed.fetchedAtMs === "number" && Number.isFinite(parsed.fetchedAtMs)
          ? parsed.fetchedAtMs
          : 0;
      const source = parsed.source === "live" || parsed.source === "bundled" ? parsed.source : "cache";
      if (!best || parseUpdatedAtMs(updatedAt) >= parseUpdatedAtMs(best.updatedAt)) {
        best = {
          updatedAt,
          fetchedAtMs: Math.max(fetchedAtMs, best?.fetchedAtMs ?? 0),
          source,
          data: list
        };
      }
    } catch {
      // Ignore corrupt cache payloads cleanly.
    }
  };

  try {
    considerJson(window.localStorage.getItem(storageKey));
  } catch {
    // Ignore storage access restrictions.
  }

  try {
    const bridge = (window as NativeEphemerisWindow).SkyraNative;
    considerJson(bridge?.getCachedEphemeris?.(nativeKind));
  } catch {
    // Ignore missing native bridge in browser contexts.
  }

  return best;
}

function persistEnvelope(
  storageKey: string,
  nativeKind: "tle" | "comets",
  updatedAt: string,
  data: readonly unknown[],
  fetchedAtMs: number,
  source: "live" | "bundled" | "cache"
): void {
  if (typeof window === "undefined" || data.length === 0) return;
  const serialized = JSON.stringify({ updatedAt, fetchedAtMs, source, data });
  try {
    window.localStorage.setItem(storageKey, serialized);
  } catch {
    // Ignore quota errors cleanly.
  }
  try {
    const bridge = (window as NativeEphemerisWindow).SkyraNative;
    bridge?.saveCachedEphemeris?.(nativeKind, serialized);
  } catch {
    // Ignore bridge failures outside APK runtime.
  }
}

async function fetchJsonWithTimeout(url: string, signal: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const onOuterAbort = () => {
    controller.abort();
  };
  signal.addEventListener("abort", onOuterAbort, { once: true });
  const timeoutId = window.setTimeout(() => {
    controller.abort();
  }, LIVE_FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, { cache: "no-store", signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
    signal.removeEventListener("abort", onOuterAbort);
  }
}

export function getInitialCachedTles(): readonly TleRecord[] {
  return getInitialCachedTlesWithMeta().data;
}

export function getInitialCachedTlesWithMeta(): EphemerisFeedResult<TleRecord> {
  const stored = readStoredEnvelope<TleRecord>(TLE_STORAGE_KEY, "tle");
  if (stored) {
    return {
      data: stored.data,
      updatedAtMs: parseUpdatedAtMs(stored.updatedAt) || null,
      source: stored.source ?? "cache"
    };
  }
  return {
    data: FALLBACK_TLE_RECORDS,
    updatedAtMs: null,
    source: "fallback"
  };
}

export function getInitialCachedComets(): readonly CometSeed[] {
  const stored = readStoredEnvelope<CometSeed>(COMETS_STORAGE_KEY, "comets");
  return stored ? stored.data : FALLBACK_COMET_SEEDS;
}

async function fetchLatestFeed<T>(options: {
  readonly remoteCandidates: readonly string[];
  readonly bundledUrl: string;
  readonly storageKey: string;
  readonly nativeKind: "tle" | "comets";
  readonly fieldKey: "records" | "seeds";
  readonly signal: AbortSignal;
  readonly forceRefresh?: boolean;
  readonly onSeed?: (result: EphemerisFeedResult<T>) => void;
}): Promise<EphemerisFeedResult<T> | null> {
  const { remoteCandidates, bundledUrl, storageKey, nativeKind, fieldKey, signal, forceRefresh = false, onSeed } = options;
  const cached = readStoredEnvelope<T>(storageKey, nativeKind);
  if (
    !forceRefresh &&
    cached &&
    cached.fetchedAtMs > 0 &&
    Date.now() - cached.fetchedAtMs < SYNC_COOLDOWN_MS
  ) {
    return {
      data: cached.data,
      updatedAtMs: parseUpdatedAtMs(cached.updatedAt) || null,
      source: cached.source ?? "cache"
    };
  }

  let activeBest: StoredFeedEnvelope<T> | null = cached;
  let activeTime = parseUpdatedAtMs(activeBest?.updatedAt);

  // Seed immediately from local bundled JSON when cache is empty so offline users do not wait for remote timeouts.
  if (!activeBest && !signal.aborted) {
    const rawBundled = await fetchJsonWithTimeout(bundledUrl, signal);
    if (rawBundled && typeof rawBundled === "object") {
      const payload = rawBundled as FeedPayload;
      const list = fieldKey === "records" ? payload.records : payload.seeds;
      if (Array.isArray(list) && list.length > 0) {
        const updatedAt = payload.updatedAt ?? "";
        const items = list as readonly T[];
        activeBest = { updatedAt, fetchedAtMs: 0, source: "bundled", data: items };
        activeTime = parseUpdatedAtMs(updatedAt);
        persistEnvelope(storageKey, nativeKind, updatedAt, items, 0, "bundled");
        onSeed?.({
          data: items,
          updatedAtMs: activeTime || null,
          source: "bundled"
        });
      }
    }
  }

  for (const url of remoteCandidates) {
    if (signal.aborted) return null;
    const raw = await fetchJsonWithTimeout(url, signal);
    if (!raw || typeof raw !== "object") continue;
    const payload = raw as FeedPayload;
    const rawList = fieldKey === "records" ? payload.records : payload.seeds;
    if (!Array.isArray(rawList) || rawList.length === 0) continue;
    const items = rawList as readonly T[];

    const updatedAt = payload.updatedAt ?? new Date().toISOString();
    const remoteTime = parseUpdatedAtMs(updatedAt);
    const nowMs = Date.now();
    if (!activeBest || remoteTime >= activeTime) {
      persistEnvelope(storageKey, nativeKind, updatedAt, items, nowMs, "live");
      return {
        data: items,
        updatedAtMs: remoteTime || nowMs,
        source: "live"
      };
    }
    persistEnvelope(storageKey, nativeKind, activeBest.updatedAt, activeBest.data, nowMs, "cache");
    return {
      data: activeBest.data,
      updatedAtMs: activeTime || null,
      source: "cache"
    };
  }

  if (activeBest) {
    return {
      data: activeBest.data,
      updatedAtMs: activeTime || null,
      source: activeBest.source ?? "cache"
    };
  }
  return null;
}

export async function fetchLatestTles(
  signal: AbortSignal,
  options?: { readonly forceRefresh?: boolean; readonly onSeed?: (result: EphemerisFeedResult<TleRecord>) => void }
): Promise<EphemerisFeedResult<TleRecord> | null> {
  const remoteCandidates = shouldUseBackendApi()
    ? [apiUrl("/api/tle?group=all"), GITHUB_RAW_TLE_URL, GITHUB_MAIN_TLE_URL]
    : [GITHUB_RAW_TLE_URL, GITHUB_MAIN_TLE_URL];

  return fetchLatestFeed<TleRecord>({
    remoteCandidates,
    bundledUrl: "./data/tle_live.json",
    storageKey: TLE_STORAGE_KEY,
    nativeKind: "tle",
    fieldKey: "records",
    signal,
    ...(options?.forceRefresh !== undefined ? { forceRefresh: options.forceRefresh } : {}),
    ...(options?.onSeed ? { onSeed: options.onSeed } : {})
  });
}

export async function fetchLatestComets(
  signal: AbortSignal,
  options?: { readonly forceRefresh?: boolean }
): Promise<readonly CometSeed[] | null> {
  const remoteCandidates = shouldUseBackendApi()
    ? [apiUrl("/api/comets"), GITHUB_RAW_COMETS_URL, GITHUB_MAIN_COMETS_URL]
    : [GITHUB_RAW_COMETS_URL, GITHUB_MAIN_COMETS_URL];

  const result = await fetchLatestFeed<CometSeed>({
    remoteCandidates,
    bundledUrl: "./data/comets_live.json",
    storageKey: COMETS_STORAGE_KEY,
    nativeKind: "comets",
    fieldKey: "seeds",
    signal,
    ...(options?.forceRefresh !== undefined ? { forceRefresh: options.forceRefresh } : {})
  });
  return result ? result.data : null;
}
