export type GalleryLicense = "cc-by-4.0" | "cc0";
export type GalleryReportReason = "nsfw" | "copyright" | "privacy_pii" | "spam" | "other";
export type GallerySortMode = "newest" | "score";
export type GalleryMediaVariant = "display" | "thumb";

export interface GalleryPlateRecord {
  readonly id: string;
  readonly ticketJti: string;
  readonly deleteTokenHash: string;
  readonly visibility: "public";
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
  readonly createdAt: number;
  readonly dsoTags: readonly string[];
}

export interface GalleryPlatePublicView {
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

export interface GalleryCreateInput {
  readonly plate: GalleryPlateRecord;
  readonly displayBytes: Uint8Array;
  readonly thumbBytes: Uint8Array;
}

export interface GalleryListParams {
  readonly limit: number;
  readonly offset: number;
  readonly dso?: string;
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
  queryByHealpix(cells: readonly number[], limit: number): Promise<readonly GalleryPlateRecord[]>;
  getPlateById(id: string): Promise<GalleryPlateRecord | null>;
  getBlob(id: string, variant: GalleryMediaVariant): Promise<Uint8Array | null>;
  recordReport(id: string, reason: GalleryReportReason, details: string | null, ipHash: string, hideThreshold: number, nowMs: number): Promise<GalleryReportResult | null>;
  deletePlate(id: string): Promise<boolean>;
}

export function toPublicPlateView(rec: GalleryPlateRecord): GalleryPlatePublicView {
  return {
    id: rec.id,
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
    displayUrl: `/api/gallery/${rec.id}/media/display`,
    thumbUrl: `/api/gallery/${rec.id}/media/thumb`,
    createdAt: rec.createdAt,
    dsoTags: rec.dsoTags
  };
}

export class MemoryGalleryStore implements GalleryStore {
  private readonly plates = new Map<string, GalleryPlateRecord>();
  private readonly usedJtis = new Set<string>();
  private readonly blobs = new Map<string, Uint8Array>();
  private readonly reports = new Map<string, Set<string>>();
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
    let list = Array.from(this.plates.values()).filter((p) => p.status === "live");
    if (normDso) {
      list = list.filter(
        (p) =>
          p.title.toUpperCase().includes(normDso) ||
          p.dsoTags.some((t) => t.toUpperCase().includes(normDso))
      );
    }
    list.sort((a, b) =>
      params.sort === "score" ? b.logOddsScore - a.logOddsScore : b.createdAt - a.createdAt
    );
    const slice = list.slice(params.offset, params.offset + params.limit);
    return Promise.resolve({ items: slice, hasMore: params.offset + params.limit < list.length });
  }

  queryByHealpix(cells: readonly number[], limit: number): Promise<readonly GalleryPlateRecord[]> {
    const cellSet = new Set(cells);
    const matches = Array.from(this.plates.values())
      .filter((p) => p.status === "live" && cellSet.has(p.healpixO5))
      .sort((a, b) => b.logOddsScore - a.logOddsScore)
      .slice(0, limit);
    return Promise.resolve(matches);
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
    _reason: GalleryReportReason,
    _details: string | null,
    ipHash: string,
    hideThreshold: number
  ): Promise<GalleryReportResult | null> {
    const p = this.plates.get(id);
    if (!p || p.status === "removed") return Promise.resolve(null);
    const seen = this.reports.get(id) ?? new Set<string>();
    if (seen.has(ipHash)) {
      return Promise.resolve({ accepted: false, reportCount: p.reportCount, autoHidden: p.status === "hidden" });
    }
    seen.add(ipHash);
    this.reports.set(id, seen);
    const nextCount = p.reportCount + 1;
    const autoHidden = nextCount >= hideThreshold;
    this.plates.set(id, { ...p, reportCount: nextCount, status: autoHidden ? "hidden" : p.status });
    return Promise.resolve({ accepted: true, reportCount: nextCount, autoHidden });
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
