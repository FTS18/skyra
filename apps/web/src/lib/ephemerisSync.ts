import {
  FALLBACK_COMET_SEEDS,
  FALLBACK_TLE_RECORDS,
  type CometSeed,
  type TleRecord
} from "@skyra/astro-core";
import { apiUrl, shouldUseBackendApi } from "./apiClient.ts";

interface FeedPayload {
  readonly updatedAt?: string;
  readonly records?: readonly unknown[];
  readonly seeds?: readonly unknown[];
}

interface StoredFeedEnvelope<T> {
  readonly updatedAt: string;
  readonly fetchedAtMs: number;
  readonly data: readonly T[];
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
      if (!best || parseUpdatedAtMs(updatedAt) >= parseUpdatedAtMs(best.updatedAt)) {
        best = {
          updatedAt,
          fetchedAtMs: Math.max(fetchedAtMs, best?.fetchedAtMs ?? 0),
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
  data: readonly unknown[]
): void {
  if (typeof window === "undefined" || data.length === 0) return;
  const serialized = JSON.stringify({ updatedAt, fetchedAtMs: Date.now(), data });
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
  const stored = readStoredEnvelope<TleRecord>(TLE_STORAGE_KEY, "tle");
  return stored ? stored.data : FALLBACK_TLE_RECORDS;
}

export function getInitialCachedComets(): readonly CometSeed[] {
  const stored = readStoredEnvelope<CometSeed>(COMETS_STORAGE_KEY, "comets");
  return stored ? stored.data : FALLBACK_COMET_SEEDS;
}

async function fetchLatestFeed<T>(options: {
  readonly candidates: readonly string[];
  readonly storageKey: string;
  readonly nativeKind: "tle" | "comets";
  readonly fieldKey: "records" | "seeds";
  readonly signal: AbortSignal;
}): Promise<readonly T[] | null> {
  const { candidates, storageKey, nativeKind, fieldKey, signal } = options;
  const cached = readStoredEnvelope<T>(storageKey, nativeKind);
  if (cached && cached.fetchedAtMs > 0 && Date.now() - cached.fetchedAtMs < SYNC_COOLDOWN_MS) {
    return cached.data;
  }

  const cachedTime = parseUpdatedAtMs(cached?.updatedAt);

  for (const url of candidates) {
    if (signal.aborted) return null;
    const raw = await fetchJsonWithTimeout(url, signal);
    if (!raw || typeof raw !== "object") continue;
    const payload = raw as FeedPayload;
    const rawList = fieldKey === "records" ? payload.records : payload.seeds;
    if (!Array.isArray(rawList) || rawList.length === 0) continue;
    const items = rawList as readonly T[];

    const updatedAt = payload.updatedAt ?? new Date().toISOString();
    const remoteTime = parseUpdatedAtMs(updatedAt);
    if (!cached || remoteTime >= cachedTime) {
      persistEnvelope(storageKey, nativeKind, updatedAt, items);
      return items;
    }
    persistEnvelope(storageKey, nativeKind, cached.updatedAt, cached.data);
    return cached.data;
  }

  return cached ? cached.data : null;
}

export async function fetchLatestTles(signal: AbortSignal): Promise<readonly TleRecord[] | null> {
  const candidates = shouldUseBackendApi()
    ? [apiUrl("/api/tle?group=all"), GITHUB_RAW_TLE_URL, GITHUB_MAIN_TLE_URL, "./data/tle_live.json"]
    : [GITHUB_RAW_TLE_URL, GITHUB_MAIN_TLE_URL, "./data/tle_live.json"];

  return fetchLatestFeed<TleRecord>({
    candidates,
    storageKey: TLE_STORAGE_KEY,
    nativeKind: "tle",
    fieldKey: "records",
    signal
  });
}

export async function fetchLatestComets(signal: AbortSignal): Promise<readonly CometSeed[] | null> {
  const candidates = shouldUseBackendApi()
    ? [apiUrl("/api/comets"), GITHUB_RAW_COMETS_URL, GITHUB_MAIN_COMETS_URL, "./data/comets_live.json"]
    : [GITHUB_RAW_COMETS_URL, GITHUB_MAIN_COMETS_URL, "./data/comets_live.json"];

  return fetchLatestFeed<CometSeed>({
    candidates,
    storageKey: COMETS_STORAGE_KEY,
    nativeKind: "comets",
    fieldKey: "seeds",
    signal
  });
}
