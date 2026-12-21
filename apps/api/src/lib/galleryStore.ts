export type GalleryVisibility = "public" | "unlisted" | "private";
export type GalleryLicense = "cc-by-4.0" | "cc0";
export type GalleryReportReason = "nsfw" | "copyright" | "privacy_pii" | "spam" | "other";
export type GallerySortMode = "newest" | "score" | "likes";
export type GalleryMediaVariant = "display" | "thumb";
export type GalleryModerationAction = "restore" | "remove" | "dismiss_reports";

export interface GalleryLikeResult {
  readonly liked: boolean;
  readonly likesCount: number;
}

export interface PlateTransientEntry {
  readonly raHours: number;
  readonly decDeg: number;
  readonly snr: number;
  readonly flux: number;
  readonly estimatedMag?: number;
  readonly estimatedMagErr?: number;
}

export interface GalleryPlateRecord {
  readonly id: string;
  readonly ticketJti: string;
  readonly deleteTokenHash: string;
  readonly ownerId: string | null;
  readonly ownerName: string | null;
  readonly shareToken: string | null;
  readonly visibility: GalleryVisibility;
  readonly status: "live" | "hidden" | "removed";
  readonly license: GalleryLicense;
  readonly consentAt: number;
  readonly consentVersion: string;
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
  readonly healpixO5: number;
  readonly displayBytes: number;
  readonly thumbBytes: number;
  readonly sha256: string;
  readonly reportCount: number;
  readonly likesCount?: number;
  readonly nsfwScore?: number | null;
  readonly createdAt: number;
  readonly dsoTags: readonly string[];
  readonly unmatchedTransients?: readonly PlateTransientEntry[];
}

export interface GalleryPlatePublicView {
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
  readonly likesCount: number;
  readonly createdAt: number;
  readonly dsoTags: readonly string[];
  readonly unmatchedTransients?: readonly PlateTransientEntry[];
}

export interface GalleryCreateInput {
  readonly plate: GalleryPlateRecord;
  readonly displayBytes: Uint8Array;
  readonly thumbBytes: Uint8Array;
}

export interface GalleryListParams {
  readonly limit: number;
  readonly offset: number;
  readonly dso?: string;
  readonly author?: string;
  readonly sort: GallerySortMode;
}

export interface GalleryReportResult {
  readonly accepted: boolean;
  readonly reportCount: number;
  readonly autoHidden: boolean;
}

export interface GalleryStore {
  hasTicketJti(jti: string): Promise<boolean>;
  incrementRateLimit(bucketKey: string, maxPerWindow: number, nowMs: number): Promise<boolean>;
  createPlate(input: GalleryCreateInput): Promise<void>;
  listPublic(params: GalleryListParams): Promise<{ readonly items: readonly GalleryPlateRecord[]; readonly hasMore: boolean }>;
  listByOwner(ownerId: string, limit: number, offset: number): Promise<{ readonly items: readonly GalleryPlateRecord[]; readonly hasMore: boolean }>;
  queryByHealpix(cells: readonly number[], limit: number): Promise<readonly GalleryPlateRecord[]>;
  queryByCone?(raDeg: number, decDeg: number, radiusDeg: number, limit: number): Promise<readonly GalleryPlateRecord[]>;
  getPlateById(id: string): Promise<GalleryPlateRecord | null>;
  getBlob(id: string, variant: GalleryMediaVariant): Promise<Uint8Array | null>;
  updateVisibility(id: string, visibility: GalleryVisibility, shareToken: string | null): Promise<boolean>;
  recordReport(id: string, reason: GalleryReportReason, details: string | null, ipHash: string, hideThreshold: number, nowMs: number): Promise<GalleryReportResult | null>;
  toggleLike?(id: string, voterHash: string, nowMs: number): Promise<GalleryLikeResult | null>;
  listModerationQueue?(limit: number): Promise<readonly GalleryPlateRecord[]>;
  resolveModeration?(id: string, action: GalleryModerationAction, nsfwScore?: number | null): Promise<boolean>;
  deletePlate(id: string): Promise<boolean>;
}

export function toPublicPlateView(
  rec: GalleryPlateRecord,
  options: {
    readonly includeShareToken?: boolean;
    readonly r2PublicBaseUrl?: string | undefined;
  } = {}
): GalleryPlatePublicView {
  const tokenQuery = rec.visibility === "unlisted" && rec.shareToken ? `?token=${encodeURIComponent(rec.shareToken)}` : "";
  const r2Base = options.r2PublicBaseUrl?.trim().replace(/\/+$/, "");
  const useDirectR2 = Boolean(r2Base && rec.visibility === "public");
  return {
    id: rec.id,
    visibility: rec.visibility,
    ownerId: rec.ownerId,
    ownerName: rec.ownerName,
    ...(options.includeShareToken ? { shareToken: rec.shareToken } : {}),
    license: rec.license,
    title: rec.title,
    notes: rec.notes,
    captureMonth: rec.captureMonth,
    coarseRegion: rec.coarseRegion,
    raDeg: rec.raDeg,
    decDeg: rec.decDeg,
    fovWDeg: rec.fovWDeg,
    fovHDeg: rec.fovHDeg,
    rollDeg: rec.rollDeg,
    parity: rec.parity,
    pixelScaleArcsec: rec.pixelScaleArcsec,
    matchedInliers: rec.matchedInliers,
    logOddsScore: rec.logOddsScore,
    residualRmsPx: rec.residualRmsPx,
    indexSource: rec.indexSource,
    displayUrl: useDirectR2 ? `${String(r2Base)}/plates/${rec.id}/display.webp` : `/api/gallery/${rec.id}/media/display${tokenQuery}`,
    thumbUrl: useDirectR2 ? `${String(r2Base)}/plates/${rec.id}/thumb.webp` : `/api/gallery/${rec.id}/media/thumb${tokenQuery}`,
    likesCount: rec.likesCount ?? 0,
    createdAt: rec.createdAt,
    dsoTags: rec.dsoTags,
    ...(rec.unmatchedTransients && rec.unmatchedTransients.length > 0
      ? { unmatchedTransients: rec.unmatchedTransients }
      : {})
  };
}

export class MemoryGalleryStore implements GalleryStore {
  private readonly plates = new Map<string, GalleryPlateRecord>();
  private readonly usedJtis = new Set<string>();
  private readonly blobs = new Map<string, Uint8Array>();
  private readonly reports = new Map<string, Set<string>>();
  private readonly likes = new Map<string, Set<string>>();
  private readonly rateLimits = new Map<string, number>();

  hasTicketJti(jti: string): Promise<boolean> {
    return Promise.resolve(this.usedJtis.has(jti));
  }

  incrementRateLimit(bucketKey: string, maxPerWindow: number): Promise<boolean> {
    const cur = this.rateLimits.get(bucketKey) ?? 0;
    if (cur >= maxPerWindow) return Promise.resolve(false);
    this.rateLimits.set(bucketKey, cur + 1);
    return Promise.resolve(true);
  }

  createPlate(input: GalleryCreateInput): Promise<void> {
    this.plates.set(input.plate.id, input.plate);
    this.usedJtis.add(input.plate.ticketJti);
    this.blobs.set(`${input.plate.id}:display`, input.displayBytes);
    this.blobs.set(`${input.plate.id}:thumb`, input.thumbBytes);
    return Promise.resolve();
  }

  listPublic(params: GalleryListParams): Promise<{ readonly items: readonly GalleryPlateRecord[]; readonly hasMore: boolean }> {
    const normDso = params.dso?.trim().toUpperCase();
    const normAuthor = params.author?.trim().toLowerCase();
    let list = Array.from(this.plates.values()).filter(
      (p) => p.visibility === "public" && p.status === "live"
    );
    if (normDso) {
      list = list.filter(
        (p) =>
          p.title.toUpperCase().includes(normDso) ||
          p.dsoTags.some((t) => t.toUpperCase().includes(normDso))
      );
    }
    if (normAuthor) {
      list = list.filter(
        (p) =>
          p.ownerId?.toLowerCase() === normAuthor ||
          (p.ownerName?.toLowerCase().includes(normAuthor) ?? false)
      );
    }
    list.sort((a, b) =>
      params.sort === "score"
        ? b.logOddsScore - a.logOddsScore
        : params.sort === "likes"
          ? (b.likesCount ?? 0) - (a.likesCount ?? 0) || b.createdAt - a.createdAt
          : b.createdAt - a.createdAt
    );
    const slice = list.slice(params.offset, params.offset + params.limit);
    return Promise.resolve({ items: slice, hasMore: params.offset + params.limit < list.length });
  }

  listByOwner(
    ownerId: string,
    limit: number,
    offset: number
  ): Promise<{ readonly items: readonly GalleryPlateRecord[]; readonly hasMore: boolean }> {
    const list = Array.from(this.plates.values())
      .filter((p) => p.ownerId === ownerId && p.status !== "removed")
      .sort((a, b) => b.createdAt - a.createdAt);
    const slice = list.slice(offset, offset + limit);
    return Promise.resolve({ items: slice, hasMore: offset + limit < list.length });
  }

  queryByHealpix(cells: readonly number[], limit: number): Promise<readonly GalleryPlateRecord[]> {
    const cellSet = new Set(cells);
    const matches = Array.from(this.plates.values())
      .filter((p) => p.visibility === "public" && p.status === "live" && cellSet.has(p.healpixO5))
      .sort((a, b) => b.logOddsScore - a.logOddsScore)
      .slice(0, limit);
    return Promise.resolve(matches);
  }

  queryByCone(raDeg: number, decDeg: number, radiusDeg: number, limit: number): Promise<readonly GalleryPlateRecord[]> {
    const cos = Math.cos;
    const sin = Math.sin;
    const D2R = Math.PI / 180;
    const raR = raDeg * D2R;
    const decR = decDeg * D2R;
    const cx = cos(decR) * cos(raR);
    const cy = sin(decR);
    const cz = cos(decR) * sin(raR);
    const matches = Array.from(this.plates.values())
      .filter((p) => {
        if (p.visibility !== "public" || p.status !== "live") return false;
        const pRa = p.raDeg * D2R;
        const pDec = p.decDeg * D2R;
        const px = cos(pDec) * cos(pRa);
        const py = sin(pDec);
        const pz = cos(pDec) * sin(pRa);
        const dot = Math.max(-1, Math.min(1, cx * px + cy * py + cz * pz));
        const sepDeg = (Math.acos(dot) * 180) / Math.PI;
        const halfDiag = 0.5 * Math.hypot(p.fovWDeg, p.fovHDeg);
        return sepDeg <= radiusDeg + halfDiag + 2;
      })
      .sort((a, b) => b.logOddsScore - a.logOddsScore)
      .slice(0, limit);
    return Promise.resolve(matches);
  }

  updateVisibility(id: string, visibility: GalleryVisibility, shareToken: string | null): Promise<boolean> {
    const p = this.plates.get(id);
    if (!p || p.status === "removed") return Promise.resolve(false);
    this.plates.set(id, { ...p, visibility, shareToken });
    return Promise.resolve(true);
  }

  getPlateById(id: string): Promise<GalleryPlateRecord | null> {
    const p = this.plates.get(id);
    if (!p || p.status === "removed") return Promise.resolve(null);
    return Promise.resolve(p);
  }

  getBlob(id: string, variant: GalleryMediaVariant): Promise<Uint8Array | null> {
    const p = this.plates.get(id);
    if (!p || p.status !== "live") return Promise.resolve(null);
    return Promise.resolve(this.blobs.get(`${id}:${variant}`) ?? null);
  }

  recordReport(
    id: string,
    reason: GalleryReportReason,
    _details: string | null,
    ipHash: string,
    hideThreshold: number
  ): Promise<GalleryReportResult | null> {
    const p = this.plates.get(id);
    if (!p || p.status === "removed" || p.visibility !== "public") return Promise.resolve(null);
    const seen = this.reports.get(id) ?? new Set<string>();
    if (seen.has(ipHash)) {
      return Promise.resolve({ accepted: false, reportCount: p.reportCount, autoHidden: p.status === "hidden" });
    }
    seen.add(ipHash);
    this.reports.set(id, seen);
    const nextCount = p.reportCount + 1;
    const autoHidden = nextCount >= hideThreshold;
    const nextNsfw = reason === "nsfw" ? Math.min(1, (p.nsfwScore ?? 0) + 0.35) : p.nsfwScore ?? null;
    this.plates.set(id, {
      ...p,
      reportCount: nextCount,
      nsfwScore: nextNsfw,
      status: autoHidden ? "hidden" : p.status
    });
    return Promise.resolve({ accepted: true, reportCount: nextCount, autoHidden });
  }

  toggleLike(id: string, voterHash: string): Promise<GalleryLikeResult | null> {
    const p = this.plates.get(id);
    if (!p || p.status !== "live" || p.visibility !== "public") return Promise.resolve(null);
    const voters = this.likes.get(id) ?? new Set<string>();
    let liked: boolean;
    if (voters.has(voterHash)) {
      voters.delete(voterHash);
      liked = false;
    } else {
      voters.add(voterHash);
      liked = true;
    }
    this.likes.set(id, voters);
    const likesCount = voters.size;
    this.plates.set(id, { ...p, likesCount });
    return Promise.resolve({ liked, likesCount });
  }

  listModerationQueue(limit: number): Promise<readonly GalleryPlateRecord[]> {
    const queue = Array.from(this.plates.values())
      .filter((p) => p.status !== "removed" && (p.reportCount > 0 || p.status === "hidden"))
      .sort((a, b) => b.reportCount - a.reportCount || b.createdAt - a.createdAt)
      .slice(0, limit);
    return Promise.resolve(queue);
  }

  resolveModeration(
    id: string,
    action: GalleryModerationAction,
    nsfwScore?: number | null
  ): Promise<boolean> {
    const p = this.plates.get(id);
    if (!p || p.status === "removed") return Promise.resolve(false);
    if (action === "remove") {
      this.plates.set(id, { ...p, status: "removed" });
      return Promise.resolve(true);
    }
    const nextStatus = action === "restore" ? "live" : p.status;
    const nextReports = action === "dismiss_reports" ? 0 : p.reportCount;
    this.plates.set(id, {
      ...p,
      status: nextStatus,
      reportCount: nextReports,
      ...(nsfwScore !== undefined ? { nsfwScore } : {})
    });
    return Promise.resolve(true);
  }

  deletePlate(id: string): Promise<boolean> {
    if (!this.plates.has(id)) return Promise.resolve(false);
    this.plates.delete(id);
    this.blobs.delete(`${id}:display`);
    this.blobs.delete(`${id}:thumb`);
    this.reports.delete(id);
    return Promise.resolve(true);
  }
}
