import { getCloudApiBaseUrl } from "./apiClient.ts";
import { getFirebaseIdToken } from "./firebaseAuth.ts";

export type GalleryVisibility = "public" | "unlisted" | "private";
export type GalleryLicense = "cc-by-4.0" | "cc0";
export type GallerySortMode = "newest" | "score" | "likes";
export type GalleryReportReason = "nsfw" | "copyright" | "privacy_pii" | "spam" | "other";

export interface PlateTransientEntry {
  readonly raHours: number;
  readonly decDeg: number;
  readonly snr: number;
  readonly flux: number;
  readonly estimatedMag?: number;
  readonly estimatedMagErr?: number;
}

export interface GalleryPlateView {
  readonly id: string;
  readonly visibility: GalleryVisibility;
  readonly ownerId: string | null;
  readonly ownerName: string | null;
  readonly shareToken?: string | null;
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
  readonly likesCount?: number;
  readonly createdAt: number;
  readonly dsoTags: readonly string[];
  readonly unmatchedTransients?: readonly PlateTransientEntry[];
}

export interface PublishGalleryPayload {
  readonly publishTicket: string;
  readonly visibility: GalleryVisibility;
  readonly title: string;
  readonly notes?: string;
  readonly captureMonth?: string;
  readonly coarseRegion?: string;
  readonly license: GalleryLicense;
  readonly consentAccepted: true;
  readonly dsoTags: readonly string[];
  readonly turnstileToken?: string;
  readonly displayWebpBase64: string;
  readonly thumbWebpBase64: string;
  readonly unmatchedTransients?: readonly PlateTransientEntry[];
}

const DELETE_TOKENS_KEY = "skyra.gallery_delete_tokens.v1";

const PUBLIC_GALLERY_FALLBACK = "https://skyra-api.dubeyananay.workers.dev";

function galleryApiBase(): string {
  const custom = (import.meta.env.VITE_GALLERY_API_BASE_URL as string | undefined)?.trim();
  if (custom) return custom.replace(/\/+$/, "");
  return getCloudApiBaseUrl() ?? "";
}

async function fetchWithGalleryFallback(pathWithQuery: string, init: RequestInit): Promise<Response> {
  const base = galleryApiBase();
  try {
    const res = await fetch(`${base}${pathWithQuery}`, init);
    if (res.status === 503 && base === "") {
      return await fetch(`${PUBLIC_GALLERY_FALLBACK}${pathWithQuery}`, init);
    }
    return res;
  } catch (err) {
    if (base === "") {
      return await fetch(`${PUBLIC_GALLERY_FALLBACK}${pathWithQuery}`, init);
    }
    throw err;
  }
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

async function readApiErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const err = (await res.json()) as { readonly error?: string };
    if (typeof err.error === "string" && err.error.trim().length > 0) {
      return err.error;
    }
  } catch {
    // Preserve HTTP status fallback when body is not JSON.
  }
  return fallback;
}

export async function fetchGalleryFeed(params: {
  readonly limit?: number;
  readonly offset?: number;
  readonly dso?: string;
  readonly author?: string;
  readonly sort?: GallerySortMode;
}): Promise<{ readonly available: boolean; readonly items: readonly GalleryPlateView[]; readonly hasMore: boolean }> {
  const qs = new URLSearchParams();
  if (params.limit) qs.set("limit", String(params.limit));
  if (params.offset) qs.set("offset", String(params.offset));
  if (params.dso?.trim()) qs.set("dso", params.dso.trim());
  if (params.author?.trim()) qs.set("author", params.author.trim());
  if (params.sort) qs.set("sort", params.sort);
  const res = await fetchWithGalleryFallback(`/api/gallery?${qs.toString()}`, {
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, `Gallery fetch failed (${String(res.status)}).`));
  }
  return (await res.json()) as {
    readonly available: boolean;
    readonly items: readonly GalleryPlateView[];
    readonly hasMore: boolean;
  };
}

export async function fetchGalleryAtlas(params: {
  readonly raDeg: number;
  readonly decDeg: number;
  readonly radiusDeg: number;
  readonly signal?: AbortSignal;
}): Promise<{ readonly available: boolean; readonly items: readonly GalleryPlateView[] }> {
  const qs = new URLSearchParams({
    ra: params.raDeg.toFixed(3),
    dec: params.decDeg.toFixed(3),
    radiusDeg: params.radiusDeg.toFixed(2)
  });
  const res = await fetchWithGalleryFallback(`/api/gallery/atlas?${qs.toString()}`, {
    signal: params.signal ?? AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, `Atlas fetch failed (${String(res.status)}).`));
  }
  return (await res.json()) as {
    readonly available: boolean;
    readonly items: readonly GalleryPlateView[];
  };
}

export async function fetchGalleryPlateById(
  plateId: string,
  shareToken?: string | null
): Promise<GalleryPlateView> {
  const qs = shareToken?.trim() ? `?token=${encodeURIComponent(shareToken.trim())}` : "";
  const idToken = await getFirebaseIdToken();
  const res = await fetchWithGalleryFallback(`/api/gallery/${encodeURIComponent(plateId)}${qs}`, {
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    throw new Error(res.status === 404 ? "Shared plate not found or private." : `Could not load plate (${String(res.status)}).`);
  }
  return (await res.json()) as GalleryPlateView;
}

export async function fetchVaultPlates(): Promise<{
  readonly items: readonly GalleryPlateView[];
  readonly hasMore: boolean;
}> {
  const token = await getFirebaseIdToken();
  if (!token) throw new Error("Sign in to view your Sky Vault.");
  const res = await fetch(`${galleryApiBase()}/api/gallery/vault`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, `Vault fetch failed (${String(res.status)}).`));
  }
  return (await res.json()) as {
    readonly items: readonly GalleryPlateView[];
    readonly hasMore: boolean;
  };
}

export async function updatePlateVisibility(
  plateId: string,
  visibility: GalleryVisibility
): Promise<GalleryPlateView> {
  const token = await getFirebaseIdToken();
  if (!token) throw new Error("Sign in to change plate visibility.");
  const res = await fetch(`${galleryApiBase()}/api/gallery/${plateId}/visibility`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ visibility }),
    signal: AbortSignal.timeout(10_000)
  });
  const data = (await res.json()) as { readonly ok?: boolean; readonly error?: string; readonly plate?: GalleryPlateView };
  if (!res.ok || !data.ok || !data.plate) {
    throw new Error(data.error ?? `Visibility update failed (${String(res.status)}).`);
  }
  return data.plate;
}

export async function publishPlateToGallery(
  payload: PublishGalleryPayload
): Promise<{ readonly ok: true; readonly plate: GalleryPlateView; readonly deleteToken: string }> {
  const token = await getFirebaseIdToken();
  const res = await fetch(`${galleryApiBase()}/api/gallery/publish`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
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
  details?: string,
  turnstileToken?: string | null
): Promise<{ readonly accepted: boolean; readonly autoHidden: boolean }> {
  const idToken = await getFirebaseIdToken();
  const res = await fetch(`${galleryApiBase()}/api/gallery/${plateId}/report`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      ...(turnstileToken ? { "X-Turnstile-Token": turnstileToken } : {})
    },
    body: JSON.stringify({
      reason,
      ...(details?.trim() ? { details: details.trim() } : {}),
      ...(turnstileToken ? { turnstileToken } : {})
    }),
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, `Report failed (${String(res.status)}).`));
  }
  return (await res.json()) as { readonly accepted: boolean; readonly autoHidden: boolean };
}

export async function toggleGalleryPlateLike(
  plateId: string
): Promise<{ readonly liked: boolean; readonly likesCount: number }> {
  const idToken = await getFirebaseIdToken();
  const res = await fetch(`${galleryApiBase()}/api/gallery/${plateId}/like`, {
    method: "POST",
    headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, `Like toggle failed (${String(res.status)}).`));
  }
  return (await res.json()) as { readonly liked: boolean; readonly likesCount: number };
}

export async function deleteGalleryPlate(plateId: string, deleteToken?: string | null): Promise<void> {
  const idToken = await getFirebaseIdToken();
  const headers: Record<string, string> = {};
  if (idToken) headers["Authorization"] = `Bearer ${idToken}`;
  if (deleteToken) headers["X-Delete-Token"] = deleteToken;
  const res = await fetch(`${galleryApiBase()}/api/gallery/${plateId}`, {
    method: "DELETE",
    headers,
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) {
    throw new Error(await readApiErrorMessage(res, `Delete failed (${String(res.status)}).`));
  }
  removeGalleryDeleteToken(plateId);
}
