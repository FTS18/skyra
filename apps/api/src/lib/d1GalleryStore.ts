import type {
  GalleryCreateInput,
  GalleryLikeResult,
  GalleryListParams,
  GalleryMediaVariant,
  GalleryModerationAction,
  GalleryPlateRecord,
  GalleryReportReason,
  GalleryReportResult,
  GalleryStore,
  GalleryVisibility,
  PlateTransientEntry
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

export interface R2ObjectBodyLike {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2PutOptionsLike {
  readonly httpMetadata?: {
    readonly contentType?: string;
    readonly cacheControl?: string;
  };
}

export interface R2BucketLike {
  put(key: string, value: Uint8Array | ArrayBuffer, options?: R2PutOptionsLike): Promise<unknown>;
  get(key: string): Promise<R2ObjectBodyLike | null>;
  delete(key: string | string[]): Promise<void>;
}

export interface D1GalleryStoreR2Options {
  readonly publicBucket?: R2BucketLike;
  readonly privateBucket?: R2BucketLike;
}

const MEDIA_VARIANTS: readonly GalleryMediaVariant[] = ["display", "thumb"];

function plateMediaKey(plateId: string, variant: GalleryMediaVariant): string {
  return `plates/${plateId}/${variant}.webp`;
}

function mediaCacheControl(visibility: GalleryVisibility): string {
  return visibility === "public"
    ? "public, max-age=3600, stale-while-revalidate=86400"
    : "private, no-store";
}

function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, "\\$&");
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
  readonly likes_count?: number;
  readonly nsfw_score?: number | null;
  readonly created_at: number;
  readonly transients_json?: string | null;
}

function parseTransientsJson(raw: string | null | undefined): readonly PlateTransientEntry[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return undefined;
    const valid: PlateTransientEntry[] = [];
    for (const item of parsed) {
      if (
        typeof item === "object" &&
        item !== null &&
        typeof (item as PlateTransientEntry).raHours === "number" &&
        typeof (item as PlateTransientEntry).decDeg === "number" &&
        typeof (item as PlateTransientEntry).snr === "number" &&
        typeof (item as PlateTransientEntry).flux === "number"
      ) {
        valid.push({
          raHours: (item as PlateTransientEntry).raHours,
          decDeg: (item as PlateTransientEntry).decDeg,
          snr: (item as PlateTransientEntry).snr,
          flux: (item as PlateTransientEntry).flux,
          ...(typeof (item as PlateTransientEntry).estimatedMag === "number"
            ? { estimatedMag: (item as PlateTransientEntry).estimatedMag }
            : {}),
          ...(typeof (item as PlateTransientEntry).estimatedMagErr === "number"
            ? { estimatedMagErr: (item as PlateTransientEntry).estimatedMagErr }
            : {})
        });
      }
    }
    return valid.length > 0 ? valid : undefined;
  } catch {
    return undefined;
  }
}

function mapPlateRow(row: PlateRow, dsoTags: readonly string[]): GalleryPlateRecord {
  const transients = parseTransientsJson(row.transients_json);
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
    likesCount: row.likes_count ?? 0,
    ...(row.nsfw_score !== undefined ? { nsfwScore: row.nsfw_score } : {}),
    createdAt: row.created_at,
    dsoTags,
    ...(transients ? { unmatchedTransients: transients } : {})
  };
}

/**
 * Cloudflare D1 metadata + Cloudflare R2 media store (with legacy D1 blob fallback).
 */
export class D1GalleryStore implements GalleryStore {
  private readonly db: D1DatabaseLike;
  private readonly r2Public: R2BucketLike | null;
  private readonly r2Private: R2BucketLike | null;

  constructor(db: D1DatabaseLike, r2: D1GalleryStoreR2Options = {}) {
    this.db = db;
    this.r2Public = r2.publicBucket ?? null;
    this.r2Private = r2.privateBucket ?? null;
  }

  private bucketForVisibility(visibility: GalleryVisibility): R2BucketLike | null {
    return visibility === "public" ? this.r2Public : this.r2Private;
  }

  private async readLegacyD1Blob(id: string, variant: GalleryMediaVariant): Promise<Uint8Array | null> {
    const row = (await this.db
      .prepare("SELECT data FROM gallery_blobs WHERE plate_id = ? AND variant = ? LIMIT 1")
      .bind(id, variant)
      .first()) as { readonly data: ArrayBuffer | Uint8Array | readonly number[] } | null;
    if (!row) return null;
    if (row.data instanceof Uint8Array) return row.data;
    if (row.data instanceof ArrayBuffer) return new Uint8Array(row.data);
    return new Uint8Array(row.data);
  }

  private async movePlateObjects(
    plateId: string,
    fromBucket: R2BucketLike | null,
    toBucket: R2BucketLike | null,
    targetVisibility: GalleryVisibility
  ): Promise<void> {
    if (!toBucket || fromBucket === toBucket) return;
    await Promise.all(
      MEDIA_VARIANTS.map(async (variant) => {
        const key = plateMediaKey(plateId, variant);
        const obj = fromBucket ? await fromBucket.get(key) : null;
        const bytes = obj ? new Uint8Array(await obj.arrayBuffer()) : await this.readLegacyD1Blob(plateId, variant);
        if (!bytes) return;
        await toBucket.put(key, bytes, {
          httpMetadata: {
            contentType: "image/webp",
            cacheControl: mediaCacheControl(targetVisibility)
          }
        });
        if (fromBucket) await fromBucket.delete(key);
      })
    );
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
    if (maxPerWindow <= 0) return false;
    // Single atomic upsert avoids read-then-write races under concurrent requests.
    const res = await this.db
      .prepare(
        "INSERT INTO upload_rate_limits (bucket_key, count, updated_at) VALUES (?, 1, ?) " +
          "ON CONFLICT(bucket_key) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at " +
          "WHERE count < ?"
      )
      .bind(bucketKey, nowMs, maxPerWindow)
      .run();
    return Boolean(res.meta?.changes && res.meta.changes > 0);
  }

  async createPlate(input: GalleryCreateInput): Promise<void> {
    const p = input.plate;
    const targetBucket = this.bucketForVisibility(p.visibility);

    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `INSERT INTO gallery_plates (
            id, ticket_jti, delete_token_hash, owner_id, owner_name, share_token,
            visibility, status, license, consent_at, consent_version,
            title, notes, capture_month, coarse_region,
            ra_deg, dec_deg, fov_w_deg, fov_h_deg, roll_deg, parity, pixel_scale_arcsec,
            matched_inliers, log_odds_score, residual_rms_px, index_source, healpix_o5,
            display_bytes, thumb_bytes, sha256, report_count, created_at, transients_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          p.id, p.ticketJti, p.deleteTokenHash, p.ownerId, p.ownerName, p.shareToken,
          p.visibility, p.status, p.license, p.consentAt, p.consentVersion,
          p.title, p.notes, p.captureMonth, p.coarseRegion,
          p.raDeg, p.decDeg, p.fovWDeg, p.fovHDeg, p.rollDeg, p.parity, p.pixelScaleArcsec,
          p.matchedInliers, p.logOddsScore, p.residualRmsPx, p.indexSource, p.healpixO5,
          p.displayBytes, p.thumbBytes, p.sha256, p.reportCount, p.createdAt,
          p.unmatchedTransients && p.unmatchedTransients.length > 0
            ? JSON.stringify(p.unmatchedTransients)
            : null
        )
    ];
    if (!targetBucket) {
      stmts.push(
        this.db
          .prepare("INSERT INTO gallery_blobs (plate_id, variant, content_type, data) VALUES (?, 'display', 'image/webp', ?)")
          .bind(p.id, input.displayBytes),
        this.db
          .prepare("INSERT INTO gallery_blobs (plate_id, variant, content_type, data) VALUES (?, 'thumb', 'image/webp', ?)")
          .bind(p.id, input.thumbBytes)
      );
    }
    for (const tag of p.dsoTags) {
      stmts.push(
        this.db.prepare("INSERT OR IGNORE INTO plate_dso_tags (plate_id, dso_id) VALUES (?, ?)").bind(p.id, tag)
      );
    }
    // Reserve the D1 row (UNIQUE ticket_jti) before writing to R2 so concurrent replays never leave orphan blobs.
    await this.db.batch(stmts);

    if (targetBucket) {
      const cacheControl = mediaCacheControl(p.visibility);
      const displayKey = plateMediaKey(p.id, "display");
      const thumbKey = plateMediaKey(p.id, "thumb");
      try {
        await Promise.all([
          targetBucket.put(displayKey, input.displayBytes, {
            httpMetadata: { contentType: "image/webp", cacheControl }
          }),
          targetBucket.put(thumbKey, input.thumbBytes, {
            httpMetadata: { contentType: "image/webp", cacheControl }
          })
        ]);
      } catch (err) {
        await Promise.allSettled([
          this.db.prepare("DELETE FROM gallery_plates WHERE id = ?").bind(p.id).run(),
          targetBucket.delete([displayKey, thumbKey])
        ]);
        throw err;
      }
    }
  }

  async listPublic(params: GalleryListParams): Promise<{ readonly items: readonly GalleryPlateRecord[]; readonly hasMore: boolean }> {
    const orderCol =
      params.sort === "score"
        ? "g.log_odds_score DESC"
        : params.sort === "likes"
          ? "g.likes_count DESC, g.created_at DESC"
          : "g.created_at DESC";
    const normDso = params.dso?.trim().toUpperCase() ?? "";
    const normAuthor = params.author?.trim() ?? "";
    const fetchLimit = params.limit + 1;
    const joins = normDso ? "LEFT JOIN plate_dso_tags t ON t.plate_id = g.id" : "";
    const clauses: string[] = ["g.visibility = 'public'", "g.status = 'live'"];
    const binds: unknown[] = [];

    if (normDso) {
      const escapedDso = escapeLikePattern(normDso);
      clauses.push("(UPPER(g.title) LIKE ? ESCAPE '\\' OR UPPER(COALESCE(t.dso_id, '')) LIKE ? ESCAPE '\\')");
      binds.push(`%${escapedDso}%`, `%${escapedDso}%`);
    }
    if (normAuthor) {
      const escapedAuthor = escapeLikePattern(normAuthor.toLowerCase());
      clauses.push("(g.owner_id = ? OR LOWER(COALESCE(g.owner_name, '')) LIKE ? ESCAPE '\\')");
      binds.push(normAuthor, `%${escapedAuthor}%`);
    }

    binds.push(fetchLimit, params.offset);
    const selectPrefix = normDso ? "SELECT DISTINCT g.*" : "SELECT g.*";
    const sql = `${selectPrefix} FROM gallery_plates g ${joins}
      WHERE ${clauses.join(" AND ")}
      ORDER BY ${orderCol}
      LIMIT ? OFFSET ?`;

    const res = (await this.db.prepare(sql).bind(...binds).all()) as { readonly results: readonly PlateRow[] };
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
    const prev = (await this.db
      .prepare("SELECT visibility FROM gallery_plates WHERE id = ? AND status != 'removed' LIMIT 1")
      .bind(id)
      .first()) as { readonly visibility?: GalleryVisibility } | null;
    if (!prev?.visibility) return false;
    const res = await this.db
      .prepare("UPDATE gallery_plates SET visibility = ?, share_token = ? WHERE id = ? AND status != 'removed'")
      .bind(visibility, shareToken, id)
      .run();
    const changed = Boolean(res.meta?.changes && res.meta.changes > 0);
    if (changed && (prev.visibility === "public") !== (visibility === "public")) {
      await this.movePlateObjects(
        id,
        this.bucketForVisibility(prev.visibility),
        this.bucketForVisibility(visibility),
        visibility
      );
    }
    return changed;
  }

  async queryByHealpix(cells: readonly number[], limit: number): Promise<readonly GalleryPlateRecord[]> {
    if (cells.length === 0) return [];
    const CHUNK = 80;
    const byId = new Map<string, PlateRow>();
    for (let i = 0; i < cells.length; i += CHUNK) {
      const slice = cells.slice(i, i + CHUNK);
      const placeholders = slice.map(() => "?").join(",");
      const res = (await this.db
        .prepare(
          `SELECT * FROM gallery_plates
           WHERE visibility = 'public' AND status = 'live' AND healpix_o5 IN (${placeholders})
           ORDER BY log_odds_score DESC
           LIMIT ?`
        )
        .bind(...slice, limit)
        .all()) as { readonly results: readonly PlateRow[] };
      for (const r of res.results) {
        if (!byId.has(r.id)) byId.set(r.id, r);
      }
    }
    const rows = Array.from(byId.values())
      .sort((a, b) => b.log_odds_score - a.log_odds_score)
      .slice(0, limit);
    const tagMap = await this.fetchTagsForIds(rows.map((r) => r.id));
    return rows.map((r) => mapPlateRow(r, tagMap.get(r.id) ?? []));
  }

  async queryByCone(
    raDeg: number,
    decDeg: number,
    radiusDeg: number,
    limit: number
  ): Promise<readonly GalleryPlateRecord[]> {
    const decMargin = Math.min(90, radiusDeg + 50);
    const decMin = Math.max(-90, decDeg - decMargin);
    const decMax = Math.min(90, decDeg + decMargin);
    const res = (await this.db
      .prepare(
        `SELECT * FROM gallery_plates
         WHERE visibility = 'public' AND status = 'live' AND dec_deg BETWEEN ? AND ?
         ORDER BY log_odds_score DESC
         LIMIT ?`
      )
      .bind(decMin, decMax, Math.max(limit * 4, 160))
      .all()) as { readonly results: readonly PlateRow[] };

    const D2R = Math.PI / 180;
    const cx = Math.cos(decDeg * D2R) * Math.cos(raDeg * D2R);
    const cy = Math.sin(decDeg * D2R);
    const cz = Math.cos(decDeg * D2R) * Math.sin(raDeg * D2R);
    const rows = res.results
      .filter((r) => {
        const px = Math.cos(r.dec_deg * D2R) * Math.cos(r.ra_deg * D2R);
        const py = Math.sin(r.dec_deg * D2R);
        const pz = Math.cos(r.dec_deg * D2R) * Math.sin(r.ra_deg * D2R);
        const dot = Math.max(-1, Math.min(1, cx * px + cy * py + cz * pz));
        const sepDeg = (Math.acos(dot) * 180) / Math.PI;
        return sepDeg <= radiusDeg + 0.5 * Math.hypot(r.fov_w_deg, r.fov_h_deg) + 2;
      })
      .slice(0, limit);
    const tagMap = await this.fetchTagsForIds(rows.map((r) => r.id));
    return rows.map((r) => mapPlateRow(r, tagMap.get(r.id) ?? []));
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
    const plate = (await this.db
      .prepare("SELECT visibility FROM gallery_plates WHERE id = ? AND status = 'live' LIMIT 1")
      .bind(id)
      .first()) as { readonly visibility?: GalleryVisibility } | null;
    if (!plate?.visibility) return null;

    const key = plateMediaKey(id, variant);
    const preferred = this.bucketForVisibility(plate.visibility);
    if (preferred) {
      const obj = await preferred.get(key);
      if (obj) return new Uint8Array(await obj.arrayBuffer());
    }
    return this.readLegacyD1Blob(id, variant);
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
    if (!plate || plate.visibility !== "public") return null;

    const insertRes = await this.db
      .prepare(
        "INSERT OR IGNORE INTO plate_reports (id, plate_id, reason, details, reporter_ip_hash, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)"
      )
      .bind(crypto.randomUUID(), id, reason, details, ipHash, nowMs)
      .run();
    const inserted = Boolean(insertRes.meta?.changes && insertRes.meta.changes > 0);
    if (!inserted) {
      return { accepted: false, reportCount: plate.reportCount, autoHidden: plate.status === "hidden" };
    }

    const countRow = (await this.db
      .prepare("SELECT COUNT(*) AS cnt FROM plate_reports WHERE plate_id = ? AND status = 'open'")
      .bind(id)
      .first()) as { readonly cnt?: number } | null;
    const nextCount = countRow?.cnt ?? plate.reportCount + 1;
    const autoHidden = nextCount >= hideThreshold;
    const nextNsfw =
      reason === "nsfw"
        ? Math.min(1, Number(((plate.nsfwScore ?? 0) + 0.35).toFixed(2)))
        : (plate.nsfwScore ?? null);
    await this.db
      .prepare("UPDATE gallery_plates SET report_count = ?, nsfw_score = ?, status = ? WHERE id = ?")
      .bind(nextCount, nextNsfw, autoHidden ? "hidden" : plate.status, id)
      .run();
    if (autoHidden) {
      await this.movePlateObjects(id, this.r2Public, this.r2Private, "private");
    }
    return { accepted: true, reportCount: nextCount, autoHidden };
  }

  async toggleLike(id: string, voterHash: string, nowMs: number): Promise<GalleryLikeResult | null> {
    const plate = (await this.db
      .prepare("SELECT status FROM gallery_plates WHERE id = ? AND visibility = 'public' AND status = 'live' LIMIT 1")
      .bind(id)
      .first()) as { readonly status?: string } | null;
    if (!plate?.status) return null;

    // Atomic INSERT OR IGNORE avoids UNIQUE constraint 500s on rapid double-clicks.
    const ins = await this.db
      .prepare("INSERT OR IGNORE INTO plate_likes (plate_id, voter_hash, created_at) VALUES (?, ?, ?)")
      .bind(id, voterHash, nowMs)
      .run();
    const liked = Boolean(ins.meta?.changes && ins.meta.changes > 0);
    if (!liked) {
      await this.db
        .prepare("DELETE FROM plate_likes WHERE plate_id = ? AND voter_hash = ?")
        .bind(id, voterHash)
        .run();
    }
    await this.db
      .prepare("UPDATE gallery_plates SET likes_count = (SELECT COUNT(*) FROM plate_likes WHERE plate_id = ?) WHERE id = ?")
      .bind(id, id)
      .run();
    const row = (await this.db
      .prepare("SELECT likes_count AS cnt FROM gallery_plates WHERE id = ? LIMIT 1")
      .bind(id)
      .first()) as { readonly cnt?: number } | null;
    return { liked, likesCount: row?.cnt ?? 0 };
  }

  async listModerationQueue(limit: number): Promise<readonly GalleryPlateRecord[]> {
    const res = (await this.db
      .prepare(
        `SELECT * FROM gallery_plates
         WHERE status != 'removed' AND (report_count > 0 OR status = 'hidden')
         ORDER BY report_count DESC, created_at DESC
         LIMIT ?`
      )
      .bind(limit)
      .all()) as { readonly results: readonly PlateRow[] };
    const tagMap = await this.fetchTagsForIds(res.results.map((r) => r.id));
    return res.results.map((r) => mapPlateRow(r, tagMap.get(r.id) ?? []));
  }

  async resolveModeration(
    id: string,
    action: GalleryModerationAction,
    nsfwScore?: number | null
  ): Promise<boolean> {
    const prev = await this.getPlateById(id);
    if (!prev) return false;
    if (action === "remove") {
      return this.deletePlate(id);
    }
    const nextStatus = action === "restore" ? "live" : prev.status;
    const nextReports = action === "dismiss_reports" ? 0 : prev.reportCount;
    const nextNsfw = nsfwScore !== undefined ? nsfwScore : (prev.nsfwScore ?? null);
    await this.db.batch([
      this.db
        .prepare("UPDATE gallery_plates SET status = ?, report_count = ?, nsfw_score = ? WHERE id = ?")
        .bind(nextStatus, nextReports, nextNsfw, id),
      ...(action === "dismiss_reports"
        ? [this.db.prepare("UPDATE plate_reports SET status = 'dismissed' WHERE plate_id = ?").bind(id)]
        : [])
    ]);
    if (action === "restore" && prev.status === "hidden" && prev.visibility === "public") {
      await this.movePlateObjects(id, this.r2Private, this.r2Public, "public");
    }
    return true;
  }

  async deletePlate(id: string): Promise<boolean> {
    const keys = MEDIA_VARIANTS.map((v) => plateMediaKey(id, v));
    const [res] = await Promise.all([
      this.db.prepare("DELETE FROM gallery_plates WHERE id = ?").bind(id).run(),
      this.r2Public ? this.r2Public.delete(keys) : Promise.resolve(),
      this.r2Private ? this.r2Private.delete(keys) : Promise.resolve()
    ]);
    return Boolean(res.meta?.changes && res.meta.changes > 0);
  }
}
