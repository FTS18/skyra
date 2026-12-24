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

const ALLOWED_MEDIA_HOSTS = new Set([
  "images-assets.nasa.gov",
  "images-api.nasa.gov",
  "apod.nasa.gov",
  "epic.gsfc.nasa.gov",
  "sdo.gsfc.nasa.gov",
  "www.youtube.com",
  "youtube.com",
  "player.vimeo.com"
]);

export function sanitizeMediaUrl(raw: unknown, allowVideoHosts = false): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const upgradedProtocol = parsed.protocol === "http:" ? "https:" : parsed.protocol;
    if (upgradedProtocol !== "https:") return null;
    if (!ALLOWED_MEDIA_HOSTS.has(parsed.hostname)) return null;
    if (!allowVideoHosts && (parsed.hostname.includes("youtube") || parsed.hostname.includes("vimeo"))) {
      return null;
    }
    parsed.protocol = "https:";
    return parsed.toString();
  } catch {
    return null;
  }
}

export function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== "string") return "";
  const compact = raw.replace(/\s+/g, " ").trim();
  return compact.length > maxLen ? `${compact.slice(0, maxLen - 1).trimEnd()}…` : compact;
}

export function formatNasaCredit(center: string | null, photographer?: string | null): string {
  const parts = ["NASA"];
  if (center && center.trim() && center.trim().toUpperCase() !== "NASA") {
    parts.push(center.trim());
  }
  if (photographer && photographer.trim() && photographer.trim().length <= 48) {
    parts.push(photographer.trim());
  }
  return parts.join(" / ");
}

export const CURATED_APOD_FALLBACK: ApodPayload = {
  source: "nasa-library-fallback",
  date: "2026-01-01",
  title: "Carina Nebula — Cosmic Cliffs (Webb)",
  explanation:
    "This landscape of mountains and valleys speckled with glittering stars is the edge of a nearby young star-forming region called NGC 3324 in the Carina Nebula, captured in infrared light by NASA's James Webb Space Telescope.",
  mediaType: "image",
  url: "https://images-assets.nasa.gov/image/carina_nebula/carina_nebula~large.jpg",
  hdUrl: "https://images-assets.nasa.gov/image/carina_nebula/carina_nebula~orig.jpg",
  credit: "NASA, ESA, CSA, and STScI (Public Domain)",
  copyrightHolder: null,
  copyrightFree: true,
  sourcePageUrl: "https://images.nasa.gov/details/carina_nebula"
};
