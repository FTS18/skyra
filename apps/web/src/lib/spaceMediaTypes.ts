import { apiUrl, shouldUseBackendApi } from "./apiClient.ts";

export interface SpaceMediaItem {
  readonly id: string;
  readonly nasaId: string;
  readonly title: string;
  readonly description: string;
  readonly mediaType: "image" | "video";
  readonly thumbUrl: string;
  readonly dateCreated: string | null;
  readonly center: string | null;
  readonly credit: string;
  readonly keywords: readonly string[];
  readonly copyrightFree: true;
}

export interface SpaceAssetUrls {
  readonly nasaId: string;
  readonly imageUrl: string | null;
  readonly originalImageUrl: string | null;
  readonly videoUrl: string | null;
  readonly videoHdUrl: string | null;
  readonly posterUrl: string | null;
}

export interface ApodPayload {
  readonly source: "nasa-apod" | "nasa-library-fallback";
  readonly date: string;
  readonly title: string;
  readonly explanation: string;
  readonly mediaType: "image" | "video";
  readonly url: string;
  readonly hdUrl: string | null;
  readonly credit: string;
  readonly copyrightHolder: string | null;
  readonly copyrightFree: boolean;
  readonly sourcePageUrl: string;
}

export interface EpicFrame {
  readonly id: string;
  readonly date: string;
  readonly caption: string;
  readonly imageUrl: string;
  readonly thumbUrl: string;
  readonly latDeg: number | null;
  readonly lonDeg: number | null;
  readonly sunDistanceKm: number | null;
  readonly moonDistanceKm: number | null;
}

const API_COOLDOWN_MS = 60_000;
export const REQUEST_TIMEOUT_MS = 7000;
const CACHE_TTL_MS = 30 * 60 * 1000;

let apiCooldownUntilMs = 0;

interface CachedEntry {
  readonly expiresAtMs: number;
  readonly value: unknown;
}

const clientCache = new Map<string, CachedEntry>();

export function getCachedMedia(key: string): unknown {
  const hit = clientCache.get(key);
  if (!hit || Date.now() >= hit.expiresAtMs) return undefined;
  return hit.value;
}

export function setCachedMedia(key: string, value: unknown, ttlMs = CACHE_TTL_MS): void {
  if (clientCache.size > 80) {
    const oldest = clientCache.keys().next().value;
    if (oldest !== undefined) clientCache.delete(oldest);
  }
  clientCache.set(key, { expiresAtMs: Date.now() + ttlMs, value });
}

export const FALLBACK_APOD: ApodPayload = {
  source: "nasa-library-fallback",
  date: "Featured",
  title: "Carina Nebula — Cosmic Cliffs (Webb)",
  explanation:
    "Star-forming region NGC 3324 inside the Carina Nebula captured in near-infrared light by the James Webb Space Telescope, revealing previously obscured newborn stars and towering gas ridges.",
  mediaType: "image",
  url: "https://images-assets.nasa.gov/image/carina_nebula/carina_nebula~large.jpg",
  hdUrl: "https://images-assets.nasa.gov/image/carina_nebula/carina_nebula~orig.jpg",
  credit: "NASA, ESA, CSA, and STScI (Public Domain)",
  copyrightHolder: null,
  copyrightFree: true,
  sourcePageUrl: "https://images.nasa.gov/details/carina_nebula"
};

export function safeNasaHttps(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:") parsed.protocol = "https:";
    if (parsed.protocol !== "https:") return null;
    if (
      parsed.hostname !== "images-assets.nasa.gov" &&
      parsed.hostname !== "epic.gsfc.nasa.gov" &&
      parsed.hostname !== "apod.nasa.gov"
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export async function fetchSpaceApiJson<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  if (!shouldUseBackendApi() || Date.now() < apiCooldownUntilMs) return null;
  try {
    const combined = signal
      ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
      : AbortSignal.timeout(REQUEST_TIMEOUT_MS);
    const res = await fetch(apiUrl(path), { signal: combined });
    if (!res.ok) {
      if (res.status >= 500 || res.status === 404) {
        apiCooldownUntilMs = Date.now() + API_COOLDOWN_MS;
      }
      return null;
    }
    return (await res.json()) as T;
  } catch {
    if (!signal?.aborted) {
      apiCooldownUntilMs = Date.now() + API_COOLDOWN_MS;
    }
    return null;
  }
}
