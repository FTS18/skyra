import { getCloudApiBaseUrl } from "./apiClient.ts";

export type GalleryLicense = "cc-by-4.0" | "cc0";
export type GallerySortMode = "newest" | "score";
export type GalleryReportReason = "nsfw" | "copyright" | "privacy_pii" | "spam" | "other";

export interface GalleryPlateView {
  readonly id: string;
  readonly license: GalleryLicense;
  readonly title: string;
  readonly notes: string | null;
  readonly captureMonth: string | null;
  readonly coarseRegion: string | null;
  readonly raDeg: number;
  readonly decDeg: number;
  readonly fovWDeg: number;
  readonly fovHDeg: number;
  readonly rollDeg: number;
  readonly parity: -1 | 1;
  readonly pixelScaleArcsec: number;
  readonly matchedInliers: number;
  readonly logOddsScore: number;
  readonly residualRmsPx: number;
  readonly indexSource: string;
  readonly displayUrl: string;
  readonly thumbUrl: string;
  readonly createdAt: number;
  readonly dsoTags: readonly string[];
}

export interface PublishGalleryPayload {
  readonly publishTicket: string;
  readonly title: string;
  readonly notes?: string;
  readonly captureMonth?: string;
  readonly coarseRegion?: string;
  readonly license: GalleryLicense;
  readonly consentAccepted: true;
  readonly dsoTags: readonly string[];
  readonly displayWebpBase64: string;
  readonly thumbWebpBase64: string;
}

const DELETE_TOKENS_KEY = "skyra.gallery_delete_tokens.v1";

function galleryApiBase(): string {
  const custom = (import.meta.env.VITE_GALLERY_API_BASE_URL as string | undefined)?.trim();
  if (custom) return custom.replace(/\/+$/, "");
  return getCloudApiBaseUrl() ?? "";
}

export function resolveGalleryMediaUrl(relOrAbs: string): string {
  if (/^https?:\/\//i.test(relOrAbs)) return relOrAbs;
  const base = galleryApiBase();
  return base ? `${base}${relOrAbs}` : relOrAbs;
}

function readDeleteTokens(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(DELETE_TOKENS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

export function saveGalleryDeleteToken(plateId: string, token: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = readDeleteTokens();
    map[plateId] = token;
    window.localStorage.setItem(DELETE_TOKENS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors in private browsing.
  }
}

export function getGalleryDeleteToken(plateId: string): string | null {
  return readDeleteTokens()[plateId] ?? null;
}

export function removeGalleryDeleteToken(plateId: string): void {
  if (typeof window === "undefined") return;
  try {
    const map = readDeleteTokens();
    const next: Record<string, string> = {};
    for (const [k, v] of Object.entries(map)) {
      if (k !== plateId) next[k] = v;
    }
    window.localStorage.setItem(DELETE_TOKENS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors cleanly.
  }
}

export async function fetchGalleryFeed(params: {
  readonly limit?: number;
  readonly offset?: number;
  readonly dso?: string;
  readonly sort?: GallerySortMode;
}): Promise<{ readonly available: boolean; readonly items: readonly GalleryPlateView[]; readonly hasMore: boolean }> {
  const qs = new URLSearchParams();
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  if (params.dso?.trim()) qs.set("dso", params.dso.trim());
  if (params.sort) qs.set("sort", params.sort);
  const res = await fetch(`${galleryApiBase()}/api/gallery?${qs.toString()}`, {
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) throw new Error(`Gallery fetch failed (${String(res.status)}).`);
  return (await res.json()) as {
    readonly available: boolean;
    readonly items: readonly GalleryPlateView[];
    readonly hasMore: boolean;
  };
}

export async function publishPlateToGallery(
  payload: PublishGalleryPayload
): Promise<{ readonly ok: true; readonly plate: GalleryPlateView; readonly deleteToken: string }> {
  const res = await fetch(`${galleryApiBase()}/api/gallery/publish`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25_000)
  });
  const data = (await res.json()) as {
    readonly ok?: boolean;
    readonly error?: string;
    readonly plate?: GalleryPlateView;
    readonly deleteToken?: string;
  };
  if (!res.ok || !data.ok || !data.plate || !data.deleteToken) {
    throw new Error(data.error ?? `Publish failed (${String(res.status)}).`);
  }
  saveGalleryDeleteToken(data.plate.id, data.deleteToken);
  return { ok: true, plate: data.plate, deleteToken: data.deleteToken };
}

export async function reportGalleryPlate(
  plateId: string,
  reason: GalleryReportReason,
  details?: string
): Promise<{ readonly accepted: boolean; readonly autoHidden: boolean }> {
  const res = await fetch(`${galleryApiBase()}/api/gallery/${plateId}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason, ...(details?.trim() ? { details: details.trim() } : {}) }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) throw new Error(`Report failed (${String(res.status)}).`);
  return (await res.json()) as { readonly accepted: boolean; readonly autoHidden: boolean };
}

export async function deleteGalleryPlate(plateId: string, deleteToken: string): Promise<void> {
  const res = await fetch(`${galleryApiBase()}/api/gallery/${plateId}`, {
    method: "DELETE",
    headers: { "X-Delete-Token": deleteToken },
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    let msg = `Delete failed (${String(res.status)}).`;
    try {
      const err = (await res.json()) as { readonly error?: string };
      if (err.error) msg = err.error;
    } catch {
      // Preserve HTTP status fallback.
    }
    throw new Error(msg);
  }
  removeGalleryDeleteToken(plateId);
}
