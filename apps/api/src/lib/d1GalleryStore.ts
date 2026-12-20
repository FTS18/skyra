import type {
  GalleryCreateInput,
  GalleryListParams,
  GalleryMediaVariant,
  GalleryPlateRecord,
  GalleryReportReason,
  GalleryReportResult,
  GalleryStore,
  GalleryVisibility
} from "./galleryStore.ts";

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first(): Promise<unknown>;
  all(): Promise<{ readonly results: readonly unknown[] }>;
  run(): Promise<{ readonly success: boolean; readonly meta?: { readonly changes?: number } }>;
}

export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike;
  batch(stmts: readonly D1PreparedStatementLike[]): Promise<readonly unknown[]>;
}

interface PlateRow {
  readonly id: string;
  readonly ticket_jti: string;
  readonly delete_token_hash: string;
  readonly owner_id: string | null;
  readonly owner_name: string | null;
  readonly share_token: string | null;
  readonly visibility: GalleryVisibility;
  readonly status: "live" | "hidden" | "removed";
  readonly license: "cc-by-4.0" | "cc0";
  readonly consent_at: number;
  readonly consent_version: string;
  readonly title: string;
  readonly notes: string | null;
  readonly capture_month: string | null;
  readonly coarse_region: string | null;
  readonly ra_deg: number;
  readonly dec_deg: number;
  readonly fov_w_deg: number;
  readonly fov_h_deg: number;
  readonly roll_deg: number;
  readonly parity: -1 | 1;
  readonly pixel_scale_arcsec: number;
  readonly matched_inliers: number;
  readonly log_odds_score: number;
  readonly residual_rms_px: number;
  readonly index_source: string;
  readonly healpix_o5: number;
  readonly display_bytes: number;
  readonly thumb_bytes: number;
  readonly sha256: string;
  readonly report_count: number;
  readonly created_at: number;
}

function mapPlateRow(row: PlateRow, dsoTags: readonly string[]): GalleryPlateRecord {
  return {
    id: row.id,
    ticketJti: row.ticket_jti,
    deleteTokenHash: row.delete_token_hash,
    ownerId: row.owner_id ?? null,
    ownerName: row.owner_name ?? null,
    shareToken: row.share_token ?? null,
    visibility: row.visibility,
    status: row.status,
    license: row.license,
    consentAt: row.consent_at,
    consentVersion: row.consent_version,
    title: row.title,
    notes: row.notes,
    captureMonth: row.capture_month,
    coarseRegion: row.coarse_region,
    raDeg: row.ra_deg,
    decDeg: row.dec_deg,
    fovWDeg: row.fov_w_deg,
    fovHDeg: row.fov_h_deg,
    rollDeg: row.roll_deg,
    parity: row.parity,
    pixelScaleArcsec: row.pixel_scale_arcsec,
    matchedInliers: row.matched_inliers,
    logOddsScore: row.log_odds_score,
    residualRmsPx: row.residual_rms_px,
    indexSource: row.index_source,
    healpixO5: row.healpix_o5,
    displayBytes: row.display_bytes,
    thumbBytes: row.thumb_bytes,
    sha256: row.sha256,
    reportCount: row.report_count,
    createdAt: row.created_at,
    dsoTags
  };
}

/**
 * Cloudflare D1 implementation storing metadata and compact EXIF-free WebP blobs
 * so Phase 1 runs at $0 with no credit card required until R2 is enabled.
 */
export class D1GalleryStore implements GalleryStore {
  private readonly db: D1DatabaseLike;

  constructor(db: D1DatabaseLike) {
    this.db = db;
  }

  private async fetchTagsForIds(ids: readonly string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (ids.length === 0) return map;
    const placeholders = ids.map(() => "?").join(",");
    const res = (await this.db
      .prepare(`SELECT plate_id, dso_id FROM plate_dso_tags WHERE plate_id IN (${placeholders})`)
      .bind(...ids)
      .all()) as { readonly results: readonly { readonly plate_id: string; readonly dso_id: string }[] };
    for (const r of res.results) {
      const list = map.get(r.plate_id) ?? [];
      list.push(r.dso_id);
      map.set(r.plate_id, list);
    }
    return map;
  }

  async hasTicketJti(jti: string): Promise<boolean> {
    const hit = await this.db
      .prepare("SELECT 1 AS found FROM gallery_plates WHERE ticket_jti = ? LIMIT 1")
      .bind(jti)
      .first();
    return hit !== null;
  }

  async incrementRateLimit(bucketKey: string, maxPerWindow: number, nowMs: number): Promise<boolean> {
    const row = (await this.db
      .prepare("SELECT count FROM upload_rate_limits WHERE bucket_key = ? LIMIT 1")
      .bind(bucketKey)
      .first()) as { readonly count?: number } | null;
    const current = row?.count ?? 0;
    if (current >= maxPerWindow) return false;
    await this.db
      .prepare(
        "INSERT INTO upload_rate_limits (bucket_key, count, updated_at) VALUES (?, 1, ?) ON CONFLICT(bucket_key) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at"
      )
      .bind(bucketKey, nowMs)
      .run();
    return true;
  }

  async createPlate(input: GalleryCreateInput): Promise<void> {
    const p = input.plate;
    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `INSERT INTO gallery_plates (
            id, ticket_jti, delete_token_hash, owner_id, owner_name, share_token,
            visibility, status, license, consent_at, consent_version,
            title, notes, capture_month, coarse_region,
            ra_deg, dec_deg, fov_w_deg, fov_h_deg, roll_deg, parity, pixel_scale_arcsec,
            matched_inliers, log_odds_score, residual_rms_px, index_source, healpix_o5,
            display_bytes, thumb_bytes, sha256, report_count, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          p.id, p.ticketJti, p.deleteTokenHash, p.ownerId, p.ownerName, p.shareToken,
          p.visibility, p.status, p.license, p.consentAt, p.consentVersion,
          p.title, p.notes, p.captureMonth, p.coarseRegion,
          p.raDeg, p.decDeg, p.fovWDeg, p.fovHDeg, p.rollDeg, p.parity, p.pixelScaleArcsec,
          p.matchedInliers, p.logOddsScore, p.residualRmsPx, p.indexSource, p.healpixO5,
          p.displayBytes, p.thumbBytes, p.sha256, p.reportCount, p.createdAt
        ),
      this.db
        .prepare("INSERT INTO gallery_blobs (plate_id, variant, content_type, data) VALUES (?, 'display', 'image/webp', ?)")
        .bind(p.id, input.displayBytes),
      this.db
        .prepare("INSERT INTO gallery_blobs (plate_id, variant, content_type, data) VALUES (?, 'thumb', 'image/webp', ?)")
        .bind(p.id, input.thumbBytes)
    ];
    for (const tag of p.dsoTags) {
      stmts.push(
        this.db.prepare("INSERT OR IGNORE INTO plate_dso_tags (plate_id, dso_id) VALUES (?, ?)").bind(p.id, tag)
      );
    }
    await this.db.batch(stmts);
  }

  async listPublic(params: GalleryListParams): Promise<{ readonly items: readonly GalleryPlateRecord[]; readonly hasMore: boolean }> {
    const orderCol = params.sort === "score" ? "log_odds_score DESC" : "created_at DESC";
    const normDso = params.dso?.trim().toUpperCase() ?? "";
    const fetchLimit = params.limit + 1;

    const res = (normDso
      ? await this.db
          .prepare(
            `SELECT DISTINCT g.* FROM gallery_plates g
             LEFT JOIN plate_dso_tags t ON t.plate_id = g.id
             WHERE g.visibility = 'public' AND g.status = 'live'
               AND (UPPER(g.title) LIKE ? OR UPPER(COALESCE(t.dso_id, '')) LIKE ?)
             ORDER BY g.${orderCol}
             LIMIT ? OFFSET ?`
          )
          .bind(`%${normDso}%`, `%${normDso}%`, fetchLimit, params.offset)
          .all()
      : await this.db
          .prepare(
            `SELECT * FROM gallery_plates
             WHERE visibility = 'public' AND status = 'live'
             ORDER BY ${orderCol}
             LIMIT ? OFFSET ?`
          )
          .bind(fetchLimit, params.offset)
          .all()) as { readonly results: readonly PlateRow[] };

    const hasMore = res.results.length > params.limit;
    const rows = hasMore ? res.results.slice(0, params.limit) : res.results;
    const tagMap = await this.fetchTagsForIds(rows.map((r) => r.id));
    return {
      items: rows.map((r) => mapPlateRow(r, tagMap.get(r.id) ?? [])),
      hasMore
    };
  }

  async listByOwner(
    ownerId: string,
    limit: number,
    offset: number
  ): Promise<{ readonly items: readonly GalleryPlateRecord[]; readonly hasMore: boolean }> {
    const res = (await this.db
      .prepare(
        `SELECT * FROM gallery_plates
         WHERE owner_id = ? AND status != 'removed'
         ORDER BY created_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(ownerId, limit + 1, offset)
      .all()) as { readonly results: readonly PlateRow[] };
    const hasMore = res.results.length > limit;
    const rows = hasMore ? res.results.slice(0, limit) : res.results;
    const tagMap = await this.fetchTagsForIds(rows.map((r) => r.id));
    return {
      items: rows.map((r) => mapPlateRow(r, tagMap.get(r.id) ?? [])),
      hasMore
    };
  }

  async updateVisibility(id: string, visibility: GalleryVisibility, shareToken: string | null): Promise<boolean> {
    const res = await this.db
      .prepare("UPDATE gallery_plates SET visibility = ?, share_token = ? WHERE id = ? AND status != 'removed'")
      .bind(visibility, shareToken, id)
      .run();
    return Boolean(res.meta?.changes && res.meta.changes > 0);
  }

  async queryByHealpix(cells: readonly number[], limit: number): Promise<readonly GalleryPlateRecord[]> {
    if (cells.length === 0) return [];
    const placeholders = cells.map(() => "?").join(",");
    const res = (await this.db
      .prepare(
        `SELECT * FROM gallery_plates
         WHERE visibility = 'public' AND status = 'live' AND healpix_o5 IN (${placeholders})
         ORDER BY log_odds_score DESC
         LIMIT ?`
      )
      .bind(...cells, limit)
      .all()) as { readonly results: readonly PlateRow[] };
    const tagMap = await this.fetchTagsForIds(res.results.map((r) => r.id));
    return res.results.map((r) => mapPlateRow(r, tagMap.get(r.id) ?? []));
  }

  async getPlateById(id: string): Promise<GalleryPlateRecord | null> {
    const row = (await this.db
      .prepare("SELECT * FROM gallery_plates WHERE id = ? AND status != 'removed' LIMIT 1")
      .bind(id)
      .first()) as PlateRow | null;
    if (!row) return null;
    const tagMap = await this.fetchTagsForIds([id]);
    return mapPlateRow(row, tagMap.get(id) ?? []);
  }

  async getBlob(id: string, variant: GalleryMediaVariant): Promise<Uint8Array | null> {
    const row = (await this.db
      .prepare(
        `SELECT b.data FROM gallery_blobs b
         INNER JOIN gallery_plates g ON g.id = b.plate_id
         WHERE b.plate_id = ? AND b.variant = ? AND g.status = 'live' LIMIT 1`
      )
      .bind(id, variant)
      .first()) as { readonly data: ArrayBuffer | Uint8Array | readonly number[] } | null;
    if (!row) return null;
    if (row.data instanceof Uint8Array) return row.data;
    if (row.data instanceof ArrayBuffer) return new Uint8Array(row.data);
    return new Uint8Array(row.data);
  }

  async recordReport(
    id: string,
    reason: GalleryReportReason,
    details: string | null,
    ipHash: string,
    hideThreshold: number,
    nowMs: number
  ): Promise<GalleryReportResult | null> {
    const plate = await this.getPlateById(id);
    if (!plate) return null;
    const existing = await this.db
      .prepare("SELECT 1 AS found FROM plate_reports WHERE plate_id = ? AND reporter_ip_hash = ? LIMIT 1")
      .bind(id, ipHash)
      .first();
    if (existing) {
      return { accepted: false, reportCount: plate.reportCount, autoHidden: plate.status === "hidden" };
    }
    const nextCount = plate.reportCount + 1;
    const autoHidden = nextCount >= hideThreshold;
    await this.db.batch([
      this.db
        .prepare("INSERT INTO plate_reports (id, plate_id, reason, details, reporter_ip_hash, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)")
        .bind(crypto.randomUUID(), id, reason, details, ipHash, nowMs),
      this.db
        .prepare("UPDATE gallery_plates SET report_count = ?, status = ? WHERE id = ?")
        .bind(nextCount, autoHidden ? "hidden" : plate.status, id)
    ]);
    return { accepted: true, reportCount: nextCount, autoHidden };
  }

  async deletePlate(id: string): Promise<boolean> {
    const res = await this.db
      .prepare("DELETE FROM gallery_plates WHERE id = ?")
      .bind(id)
      .run();
    return Boolean(res.meta?.changes && res.meta.changes > 0);
  }
}
