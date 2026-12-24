import {
  fetchDirectApod,
  fetchDirectAssetUrls,
  fetchDirectEpicFrames,
  fetchDirectSearch
} from "./spaceMediaDirectFallback.ts";
import {
  FALLBACK_APOD,
  fetchSpaceApiJson,
  getCachedMedia,
  setCachedMedia,
  type ApodPayload,
  type EpicFrame,
  type SpaceAssetUrls,
  type SpaceMediaItem
} from "./spaceMediaTypes.ts";

export type { ApodPayload, EpicFrame, SpaceAssetUrls, SpaceMediaItem } from "./spaceMediaTypes.ts";

export async function fetchDailyApod(signal?: AbortSignal): Promise<ApodPayload> {
  const cached = getCachedMedia("apod") as ApodPayload | undefined;
  if (cached) return cached;

  const fromApi = await fetchSpaceApiJson<ApodPayload>("/api/space-media/apod", signal);
  if (fromApi?.url && fromApi.title) {
    setCachedMedia("apod", fromApi);
    return fromApi;
  }

  const direct = await fetchDirectApod(signal);
  if (direct) {
    setCachedMedia("apod", direct);
    return direct;
  }
  return FALLBACK_APOD;
}

export async function fetchEpicFrames(signal?: AbortSignal): Promise<EpicFrame[]> {
  const cached = getCachedMedia("epic") as EpicFrame[] | undefined;
  if (cached) return cached;

  const fromApi = await fetchSpaceApiJson<{ readonly frames?: EpicFrame[] }>(
    "/api/space-media/epic",
    signal
  );
  if (Array.isArray(fromApi?.frames) && fromApi.frames.length > 0) {
    setCachedMedia("epic", fromApi.frames);
    return fromApi.frames;
  }

  const direct = await fetchDirectEpicFrames(signal);
  if (direct.length > 0) setCachedMedia("epic", direct);
  return direct;
}

export async function searchSpaceMedia(
  query: string,
  mediaType: "image" | "video",
  limit = 12,
  signal?: AbortSignal
): Promise<SpaceMediaItem[]> {
  const key = `search:${mediaType}:${String(limit)}:${query.toLowerCase()}`;
  const cached = getCachedMedia(key) as SpaceMediaItem[] | undefined;
  if (cached) return cached;

  const qs = new URLSearchParams({ q: query, type: mediaType, limit: String(limit) });
  const fromApi = await fetchSpaceApiJson<{ readonly items?: SpaceMediaItem[] }>(
    `/api/space-media/search?${qs.toString()}`,
    signal
  );
  if (Array.isArray(fromApi?.items) && fromApi.items.length > 0) {
    setCachedMedia(key, fromApi.items);
    return fromApi.items;
  }

  const direct = await fetchDirectSearch(query, mediaType, limit, signal);
  if (direct.length > 0) setCachedMedia(key, direct);
  return direct;
}

export async function fetchSpaceAssetUrls(
  nasaId: string,
  signal?: AbortSignal
): Promise<SpaceAssetUrls | null> {
  const key = `asset:${nasaId}`;
  const cached = getCachedMedia(key) as SpaceAssetUrls | undefined;
  if (cached) return cached;

  const fromApi = await fetchSpaceApiJson<SpaceAssetUrls>(
    `/api/space-media/asset?nasaId=${encodeURIComponent(nasaId)}`,
    signal
  );
  if (fromApi && (fromApi.imageUrl || fromApi.videoUrl)) {
    setCachedMedia(key, fromApi);
    return fromApi;
  }

  const direct = await fetchDirectAssetUrls(nasaId, signal);
  if (direct) setCachedMedia(key, direct);
  return direct;
}

function buildClientDossierQuery(cleaned: string, kind: string): string {
  if (kind === "planet") {
    if (cleaned.toLowerCase() === "moon") return "NASA lunar surface moon LRO";
    if (cleaned.toLowerCase() === "sun") return "NASA SDO Sun corona";
    return `${cleaned} planet NASA`;
  }
  if (kind === "dso") {
    const messier = /\bM\s*(\d{1,3})\b/i.exec(cleaned);
    return messier?.[1] ? `Messier ${messier[1]} nebula galaxy` : `${cleaned} nebula galaxy`;
  }
  return `${cleaned} ${kind}`;
}

export async function fetchTargetDossierMedia(
  name: string,
  kind: string,
  signal?: AbortSignal
): Promise<SpaceMediaItem[]> {
  if (kind === "satellite" || kind === "meteor") return [];
  const cleaned = name.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length < 2) return [];
  if (kind === "star" && /^(?:HIP|HD|HR|SAO|TYC|GSC|BD|CD|CPD)\s*[+-]?\d+/i.test(cleaned)) {
    return [];
  }

  const key = `dossier:${kind}:${cleaned.toLowerCase()}`;
  const cached = getCachedMedia(key) as SpaceMediaItem[] | undefined;
  if (cached) return cached;

  const qs = new URLSearchParams({ name: cleaned, kind });
  const fromApi = await fetchSpaceApiJson<{ readonly items?: SpaceMediaItem[] }>(
    `/api/space-media/dossier?${qs.toString()}`,
    signal
  );
  if (Array.isArray(fromApi?.items)) {
    setCachedMedia(key, fromApi.items);
    return fromApi.items;
  }

  const items = await searchSpaceMedia(buildClientDossierQuery(cleaned, kind), "image", 6, signal);
  setCachedMedia(key, items);
  return items;
}
