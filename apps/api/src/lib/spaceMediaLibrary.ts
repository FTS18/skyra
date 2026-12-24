import {
  cleanText,
  formatNasaCredit,
  sanitizeMediaUrl,
  type SpaceAssetUrls,
  type SpaceMediaItem
} from "./spaceMediaTypes.ts";

interface RawNasaSearchLink {
  readonly href?: unknown;
  readonly rel?: unknown;
  readonly render?: unknown;
}

interface RawNasaSearchData {
  readonly nasa_id?: unknown;
  readonly title?: unknown;
  readonly description?: unknown;
  readonly media_type?: unknown;
  readonly date_created?: unknown;
  readonly center?: unknown;
  readonly photographer?: unknown;
  readonly secondary_creator?: unknown;
  readonly keywords?: unknown;
}

interface RawNasaSearchItem {
  readonly data?: readonly RawNasaSearchData[];
  readonly links?: readonly RawNasaSearchLink[];
}

export function normalizeNasaSearchItems(payload: unknown, limit = 16): SpaceMediaItem[] {
  if (!payload || typeof payload !== "object") return [];
  const collection = (payload as { readonly collection?: unknown }).collection;
  if (!collection || typeof collection !== "object") return [];
  const rawItems = (collection as { readonly items?: unknown }).items;
  if (!Array.isArray(rawItems)) return [];

  const out: SpaceMediaItem[] = [];
  const seen = new Set<string>();

  for (const rawEntry of rawItems as readonly unknown[]) {
    if (out.length >= limit) break;
    if (!rawEntry || typeof rawEntry !== "object") continue;
    const entry = rawEntry as RawNasaSearchItem;
    const dataArr: readonly RawNasaSearchData[] = Array.isArray(entry.data)
      ? (entry.data as readonly RawNasaSearchData[])
      : [];
    const meta = dataArr[0];
    if (!meta) continue;
    const nasaId = typeof meta.nasa_id === "string" ? meta.nasa_id.trim() : "";
    const title = cleanText(meta.title, 120);
    const mediaType = meta.media_type === "video" ? "video" : meta.media_type === "image" ? "image" : null;
    if (!nasaId || !title || !mediaType || seen.has(nasaId)) continue;

    const linksArr: readonly RawNasaSearchLink[] = Array.isArray(entry.links)
      ? (entry.links as readonly RawNasaSearchLink[])
      : [];
    const previewLink = linksArr.find((l) => l.rel === "preview" || l.render === "image");
    const thumbUrl = sanitizeMediaUrl(previewLink?.href);
    if (!thumbUrl) continue;

    const center = typeof meta.center === "string" ? meta.center.trim() || null : null;
    const creator =
      typeof meta.photographer === "string" && meta.photographer.trim()
        ? meta.photographer.trim()
        : typeof meta.secondary_creator === "string" && meta.secondary_creator.trim()
          ? meta.secondary_creator.trim()
          : null;
    const rawKeywords: readonly unknown[] = Array.isArray(meta.keywords)
      ? (meta.keywords as readonly unknown[])
      : [];
    const keywords = rawKeywords
      .filter((k): k is string => typeof k === "string" && k.trim().length > 0)
      .slice(0, 6);

    seen.add(nasaId);
    out.push({
      id: nasaId,
      nasaId,
      title,
      description: cleanText(meta.description, 320),
      mediaType,
      thumbUrl,
      dateCreated: typeof meta.date_created === "string" ? meta.date_created.slice(0, 10) : null,
      center,
      credit: formatNasaCredit(center, creator),
      keywords,
      copyrightFree: true
    });
  }

  return out;
}

export function selectAssetUrls(nasaId: string, payload: unknown): SpaceAssetUrls {
  const empty: SpaceAssetUrls = {
    nasaId,
    imageUrl: null,
    originalImageUrl: null,
    videoUrl: null,
    videoHdUrl: null,
    posterUrl: null
  };
  if (!payload || typeof payload !== "object") return empty;
  const collection = (payload as { readonly collection?: unknown }).collection;
  if (!collection || typeof collection !== "object") return empty;
  const rawItems = (collection as { readonly items?: unknown }).items;
  if (!Array.isArray(rawItems)) return empty;

  const urls: string[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const safe = sanitizeMediaUrl((item as { readonly href?: unknown }).href);
    if (safe) urls.push(safe);
  }

  const pickByOrder = (patterns: readonly RegExp[]): string | null => {
    for (const pat of patterns) {
      const hit = urls.find((u) => pat.test(u));
      if (hit) return hit;
    }
    return null;
  };

  return {
    nasaId,
    imageUrl: pickByOrder([/~large\.(?:jpe?g|png)$/i, /~medium\.(?:jpe?g|png)$/i, /~small\.(?:jpe?g|png)$/i, /\.(?:jpe?g|png)$/i]),
    originalImageUrl: pickByOrder([/~orig\.(?:jpe?g|png)$/i, /~large\.(?:jpe?g|png)$/i, /\.(?:jpe?g|png)$/i]),
    videoUrl: pickByOrder([/~medium\.mp4$/i, /~mobile\.mp4$/i, /~small\.mp4$/i, /~large\.mp4$/i, /\.mp4$/i]),
    videoHdUrl: pickByOrder([/~orig\.mp4$/i, /~large\.mp4$/i, /~medium\.mp4$/i, /\.mp4$/i]),
    posterUrl: pickByOrder([/~large\.(?:jpe?g|png)$/i, /~thumb\.(?:jpe?g|png)$/i, /~medium\.(?:jpe?g|png)$/i])
  };
}

const BARE_STAR_ID_RE = /^(?:HIP|HD|HR|SAO|TYC|GSC|BD|CD|CPD)\s*[+-]?\d+/i;

export function buildDossierQuery(name: string, kind: string): string | null {
  const cleaned = name
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || cleaned.length < 2) return null;
  if (kind === "satellite" || kind === "meteor") return null;
  if (kind === "star" && BARE_STAR_ID_RE.test(cleaned)) return null;

  if (kind === "planet") {
    if (cleaned.toLowerCase() === "moon") return "NASA lunar surface moon Apollo LRO";
    if (cleaned.toLowerCase() === "sun") return "NASA SDO Sun solar corona";
    return `${cleaned} planet NASA`;
  }
  if (kind === "dso") {
    const messier = /\bM\s*(\d{1,3})\b/i.exec(cleaned);
    if (messier?.[1]) {
      return `Messier ${messier[1]} nebula galaxy telescope`;
    }
    return `${cleaned} nebula galaxy`;
  }
  if (kind === "constellation") return `${cleaned} constellation stars`;
  if (kind === "comet") return `${cleaned} comet`;
  return `${cleaned} star astronomy`;
}
