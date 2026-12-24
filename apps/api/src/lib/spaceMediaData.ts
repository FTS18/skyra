import { cleanText, sanitizeMediaUrl, type ApodPayload, type EpicFrame } from "./spaceMediaTypes.ts";

export { buildDossierQuery, normalizeNasaSearchItems, selectAssetUrls } from "./spaceMediaLibrary.ts";
export {
  CURATED_APOD_FALLBACK,
  cleanText,
  formatNasaCredit,
  sanitizeMediaUrl,
  type ApodPayload,
  type EpicFrame,
  type SpaceAssetUrls,
  type SpaceMediaItem
} from "./spaceMediaTypes.ts";

export function normalizeApodPayload(payload: unknown): ApodPayload | null {
  if (!payload || typeof payload !== "object") return null;
  const raw = payload as Record<string, unknown>;
  const mediaType = raw.media_type === "video" ? "video" : raw.media_type === "image" ? "image" : null;
  const title = cleanText(raw.title, 160);
  const date = typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
  const url = sanitizeMediaUrl(raw.url, mediaType === "video");
  if (!mediaType || !title || !date || !url) return null;

  const copyrightRaw = typeof raw.copyright === "string" ? raw.copyright.replace(/\s+/g, " ").trim() : "";
  const copyrightHolder = copyrightRaw.length > 0 ? copyrightRaw : null;
  // APOD occasionally hosts third-party copyrighted photos; mark strictly so download UI gates them.
  const copyrightFree = copyrightHolder === null;
  const hdUrl = copyrightFree ? sanitizeMediaUrl(raw.hdurl) : null;
  const compactDate = `${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}`;

  return {
    source: "nasa-apod",
    date,
    title,
    explanation: cleanText(raw.explanation, 800),
    mediaType,
    url,
    hdUrl,
    credit: copyrightHolder ? `© ${copyrightHolder}` : "NASA APOD (Public Domain)",
    copyrightHolder,
    copyrightFree,
    sourcePageUrl: `https://apod.nasa.gov/apod/ap${compactDate}.html`
  };
}

function vecMagnitudeKm(vec: unknown): number | null {
  if (!vec || typeof vec !== "object") return null;
  const v = vec as { readonly x?: unknown; readonly y?: unknown; readonly z?: unknown };
  if (typeof v.x !== "number" || typeof v.y !== "number" || typeof v.z !== "number") return null;
  const dist = Math.hypot(v.x, v.y, v.z);
  return Number.isFinite(dist) ? Math.round(dist) : null;
}

export function normalizeEpicFrames(payload: unknown, limit = 16): EpicFrame[] {
  if (!Array.isArray(payload)) return [];
  const frames: EpicFrame[] = [];

  for (const item of payload) {
    if (frames.length >= limit) break;
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const image = typeof raw.image === "string" ? raw.image.trim() : "";
    const date = typeof raw.date === "string" ? raw.date.trim() : "";
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
    if (!image || !/^[a-zA-Z0-9_-]+$/.test(image) || !dateMatch) continue;

    const [, yyyy, mm, dd] = dateMatch;
    if (!yyyy || !mm || !dd) continue;
    const coords =
      raw.centroid_coordinates && typeof raw.centroid_coordinates === "object"
        ? (raw.centroid_coordinates as { readonly lat?: unknown; readonly lon?: unknown })
        : null;
    const latDeg = typeof coords?.lat === "number" && Number.isFinite(coords.lat) ? coords.lat : null;
    const lonDeg = typeof coords?.lon === "number" && Number.isFinite(coords.lon) ? coords.lon : null;

    frames.push({
      id: image,
      date,
      caption: cleanText(raw.caption, 200) || "Full-disk sunlit Earth captured by DSCOVR EPIC.",
      imageUrl: `https://epic.gsfc.nasa.gov/archive/natural/${yyyy}/${mm}/${dd}/jpg/${image}.jpg`,
      thumbUrl: `https://epic.gsfc.nasa.gov/archive/natural/${yyyy}/${mm}/${dd}/thumbs/${image}.jpg`,
      latDeg,
      lonDeg,
      sunDistanceKm: vecMagnitudeKm(raw.sun_j2000_position),
      moonDistanceKm: vecMagnitudeKm(raw.lunar_j2000_position)
    });
  }

  return frames;
}
