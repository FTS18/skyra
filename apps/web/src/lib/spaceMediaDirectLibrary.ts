import { REQUEST_TIMEOUT_MS, safeNasaHttps, type SpaceAssetUrls, type SpaceMediaItem } from "./spaceMediaTypes.ts";

interface RawSearchData {
  readonly nasa_id?: string;
  readonly title?: string;
  readonly description?: string;
  readonly media_type?: string;
  readonly date_created?: string;
  readonly center?: string;
  readonly keywords?: readonly string[];
}

interface RawSearchLink {
  readonly href?: string;
  readonly rel?: string;
  readonly render?: string;
}

interface RawSearchItem {
  readonly data?: readonly RawSearchData[];
  readonly links?: readonly RawSearchLink[];
}

interface RawSearchCollection {
  readonly collection?: { readonly items?: readonly RawSearchItem[] };
}

function withTimeout(signal?: AbortSignal): AbortSignal {
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    : AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}

function parseDirectSearch(payload: RawSearchCollection, limit: number): SpaceMediaItem[] {
  const rawItems: readonly unknown[] = Array.isArray(payload.collection?.items)
    ? payload.collection.items
    : [];
  const out: SpaceMediaItem[] = [];
  const seen = new Set<string>();
  for (const rawItem of rawItems) {
    if (out.length >= limit) break;
    if (!rawItem || typeof rawItem !== "object") continue;
    const item = rawItem as RawSearchItem;
    const dataList: readonly RawSearchData[] = Array.isArray(item.data) ? item.data : [];
    const meta = dataList[0];
    if (!meta?.nasa_id || !meta.title || seen.has(meta.nasa_id)) continue;
    const mediaType = meta.media_type === "video" ? "video" : meta.media_type === "image" ? "image" : null;
    if (!mediaType) continue;
    const links: readonly RawSearchLink[] = Array.isArray(item.links) ? item.links : [];
    const link = links.find((l) => l.rel === "preview" || l.render === "image");
    const thumbUrl = safeNasaHttps(link?.href);
    if (!thumbUrl) continue;
    const desc = (meta.description ?? "").replace(/\s+/g, " ").trim();
    const center = meta.center?.trim() || null;
    seen.add(meta.nasa_id);
    out.push({
      id: meta.nasa_id,
      nasaId: meta.nasa_id,
      title: meta.title.trim().slice(0, 120),
      description: desc.length > 320 ? `${desc.slice(0, 319).trimEnd()}…` : desc,
      mediaType,
      thumbUrl,
      dateCreated: meta.date_created ? meta.date_created.slice(0, 10) : null,
      center,
      credit: center && center !== "NASA" ? `NASA / ${center}` : "NASA",
      keywords: Array.isArray(meta.keywords) ? meta.keywords.slice(0, 6) : [],
      copyrightFree: true
    });
  }
  return out;
}

export async function fetchDirectSearch(
  query: string,
  mediaType: "image" | "video",
  limit: number,
  signal?: AbortSignal
): Promise<SpaceMediaItem[]> {
  try {
    const url = new URL("https://images-api.nasa.gov/search");
    url.searchParams.set("q", query);
    url.searchParams.set("media_type", mediaType);
    const res = await fetch(url.toString(), { signal: withTimeout(signal) });
    if (!res.ok) return [];
    return parseDirectSearch((await res.json()) as RawSearchCollection, limit);
  } catch {
    return [];
  }
}

export async function fetchDirectAssetUrls(
  nasaId: string,
  signal?: AbortSignal
): Promise<SpaceAssetUrls | null> {
  try {
    const res = await fetch(`https://images-api.nasa.gov/asset/${encodeURIComponent(nasaId)}`, {
      signal: withTimeout(signal)
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      readonly collection?: { readonly items?: ReadonlyArray<{ readonly href?: string }> };
    };
    const urls = (data.collection?.items ?? [])
      .map((i) => safeNasaHttps(i.href))
      .filter((u): u is string => u !== null);
    const pick = (patterns: readonly RegExp[]): string | null => {
      for (const p of patterns) {
        const match = urls.find((u) => p.test(u));
        if (match) return match;
      }
      return null;
    };
    return {
      nasaId,
      imageUrl: pick([/~large\.(?:jpe?g|png)$/i, /~medium\.(?:jpe?g|png)$/i, /\.(?:jpe?g|png)$/i]),
      originalImageUrl: pick([/~orig\.(?:jpe?g|png)$/i, /~large\.(?:jpe?g|png)$/i, /\.(?:jpe?g|png)$/i]),
      videoUrl: pick([/~medium\.mp4$/i, /~mobile\.mp4$/i, /~small\.mp4$/i, /~large\.mp4$/i, /\.mp4$/i]),
      videoHdUrl: pick([/~orig\.mp4$/i, /~large\.mp4$/i, /~medium\.mp4$/i, /\.mp4$/i]),
      posterUrl: pick([/~large\.(?:jpe?g|png)$/i, /~thumb\.(?:jpe?g|png)$/i])
    };
  } catch {
    return null;
  }
}
