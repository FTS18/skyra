import { raDecToUnitCartesian, vecToHealpixNest } from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";
import { verifyFirebaseIdToken, type VerifiedFirebaseUser } from "../lib/firebaseJwt.ts";
import {
  toPublicPlateView,
  type GalleryPlateRecord,
  type GalleryStore,
  type GalleryVisibility,
  type PlateTransientEntry
} from "../lib/galleryStore.ts";
import {
  deriveDomainSecret,
  sha256Hex,
  timingSafeEqualStr,
  verifyPublishTicket
} from "../lib/publishTicket.ts";
import { getTrustedClientIp } from "../lib/rateLimit.ts";
import { verifyTurnstileToken } from "../lib/turnstile.ts";
import {
  MAX_DISPLAY_WEBP_BYTES,
  MAX_THUMB_WEBP_BYTES,
  validateCleanWebp
} from "../lib/webpGuard.ts";

const HEALPIX_ORDER = 5;
const MAX_PUBLISH_BODY_BYTES = 1_150 * 1024;
const MAX_REPORT_BODY_BYTES = 4 * 1024;
const DAILY_ANON_PUBLISH_LIMIT = 5;
const DAILY_AUTH_PUBLISH_LIMIT = 30;
const DAILY_ANON_REPORT_LIMIT = 10;
const DAILY_AUTH_REPORT_LIMIT = 30;
const MINUTE_LIKE_LIMIT = 30;
const REPORT_HIDE_THRESHOLD = 3;
const MAX_LIST_OFFSET = 5000;
const CONSENT_VERSION = "v1";

const publishSchema = z.object({
  publishTicket: z.string().min(20).max(4096),
  visibility: z.enum(["public", "unlisted", "private"]).default("public"),
  title: z.string().trim().min(2).max(80),
  notes: z.string().trim().max(400).optional(),
  captureMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  coarseRegion: z.string().trim().max(64).optional(),
  license: z.enum(["cc-by-4.0", "cc0"]).default("cc-by-4.0"),
  consentAccepted: z.literal(true),
  turnstileToken: z.string().trim().min(1).max(2048).optional(),
  dsoTags: z.array(z.string().trim().min(1).max(32)).max(12).default([]),
  displayWebpBase64: z.string().min(20),
  thumbWebpBase64: z.string().min(20),
  unmatchedTransients: z
    .array(
      z.object({
        raHours: z.number().min(0).max(24),
        decDeg: z.number().min(-90).max(90),
        snr: z.number().nonnegative(),
        flux: z.number().nonnegative(),
        estimatedMag: z.number().min(-5).max(30).optional(),
        estimatedMagErr: z.number().nonnegative().max(5).optional()
      })
    )
    .max(40)
    .optional()
});

const reportSchema = z.object({
  reason: z.enum(["nsfw", "copyright", "privacy_pii", "spam", "other"]),
  details: z.string().trim().max(300).optional(),
  turnstileToken: z.string().trim().min(1).max(2048).optional()
});

const visibilitySchema = z.object({
  visibility: z.enum(["public", "unlisted", "private"])
});

const moderationSchema = z.object({
  action: z.enum(["restore", "remove", "dismiss_reports"]),
  nsfwScore: z.number().min(0).max(1).nullable().optional()
});

function decodeBase64Bytes(input: string): Uint8Array | null {
  try {
    const clean = input.replace(/^data:image\/webp;base64,/, "").trim();
    const binary = atob(clean);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function sampleConeHealpixCells(raDeg: number, decDeg: number, radiusDeg: number): number[] {
  const cells = new Set<number>();
  const r = Math.max(1, Math.min(45, radiusDeg));
  const center = raDecToUnitCartesian((((raDeg % 360) + 360) % 360) / 15, decDeg);
  cells.add(vecToHealpixNest(HEALPIX_ORDER, center));
  const steps = Math.max(1, Math.ceil(r / 1.5));
  const cosDec = Math.max(0.1, Math.cos((decDeg * Math.PI) / 180));
  for (let dDec = -steps; dDec <= steps; dDec += 1) {
    const lat = Math.max(-89.5, Math.min(89.5, decDeg + (dDec / steps) * r));
    for (let dRa = -steps; dRa <= steps; dRa += 1) {
      const lon = (((raDeg + ((dRa / steps) * r) / cosDec) % 360) + 360) % 360;
      const dist = Math.hypot((dRa / steps) * r, (dDec / steps) * r);
      if (dist > r + 1.8) continue;
      cells.add(vecToHealpixNest(HEALPIX_ORDER, raDecToUnitCartesian(lon / 15, lat)));
    }
  }
  return Array.from(cells).slice(0, 128);
}

function canViewPlate(
  plate: GalleryPlateRecord,
  authUser: VerifiedFirebaseUser | null,
  tokenParam: string | undefined
): boolean {
  if (plate.status !== "live") {
    return Boolean(authUser && plate.ownerId && authUser.uid === plate.ownerId && plate.status !== "removed");
  }
  if (plate.visibility === "public") return true;
  if (authUser && plate.ownerId && authUser.uid === plate.ownerId) return true;
  if (
    plate.visibility === "unlisted" &&
    plate.shareToken &&
    tokenParam &&
    timingSafeEqualStr(tokenParam, plate.shareToken)
  ) {
    return true;
  }
  return false;
}

export interface GalleryRouterOptions {
  readonly store: GalleryStore | null;
  readonly publishSecret?: string | undefined;
  readonly hashSalt?: string | undefined;
  readonly turnstileSecretKey?: string | undefined;
  readonly edgeKey?: string | undefined;
  readonly moderatorKey?: string | undefined;
  readonly firebaseProjectId?: string | undefined;
  readonly r2PublicBaseUrl?: string | undefined;
  readonly verifyIdToken?: (token: string, projectId: string) => Promise<VerifiedFirebaseUser | null>;
  readonly verifyTurnstile?: (token: string, secretKey: string, remoteIp?: string) => Promise<boolean>;
}

export function createGalleryRouter(options: GalleryRouterOptions): Hono {
  const router = new Hono();
  const { store, publishSecret, hashSalt, turnstileSecretKey, edgeKey, moderatorKey, firebaseProjectId, r2PublicBaseUrl } = options;
  const verifyJwt = options.verifyIdToken ?? verifyFirebaseIdToken;
  const verifyChallenge = options.verifyTurnstile ?? verifyTurnstileToken;
  const cleanR2Base = r2PublicBaseUrl?.trim().replace(/\/+$/, "");
  let derivedHashSaltPromise: Promise<string> | null = null;
  const resolveHashSalt = (): Promise<string> | null => {
    if (hashSalt) return Promise.resolve(hashSalt);
    if (!publishSecret) return null;
    if (!derivedHashSaltPromise) {
      derivedHashSaltPromise = deriveDomainSecret(publishSecret, "gallery-hash");
    }
    return derivedHashSaltPromise;
  };

  const isModeratorRequest = (headers: Headers): boolean => {
    if (!moderatorKey) return false;
    const supplied = headers.get("x-moderator-key")?.trim() ?? "";
    return Boolean(supplied && timingSafeEqualStr(supplied, moderatorKey));
  };

  const toView = (plate: GalleryPlateRecord, includeShareToken = false) =>
    toPublicPlateView(plate, { includeShareToken, r2PublicBaseUrl: cleanR2Base });

  const resolveAuthUser = async (headers: Headers): Promise<VerifiedFirebaseUser | null> => {
    if (!firebaseProjectId) return null;
    const authHeader = headers.get("authorization")?.trim() ?? "";
    if (!authHeader.toLowerCase().startsWith("bearer ")) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    return verifyJwt(token, firebaseProjectId);
  };

  router.get("/", async (c) => {
    if (!store) return c.json({ items: [], hasMore: false, available: false }, 200);
    const limit = Math.max(1, Math.min(48, Number(c.req.query("limit") ?? "24") || 24));
    const offset = Math.max(0, Math.min(MAX_LIST_OFFSET, Number(c.req.query("offset") ?? "0") || 0));
    const dso = c.req.query("dso") ?? undefined;
    const author = c.req.query("author") ?? undefined;
    const rawSort = c.req.query("sort");
    const sort = rawSort === "score" ? "score" : rawSort === "likes" ? "likes" : "newest";
    const res = await store.listPublic({
      limit,
      offset,
      sort,
      ...(dso ? { dso } : {}),
      ...(author ? { author } : {})
    });
    c.header("Cache-Control", "public, max-age=30");
    return c.json({
      available: true,
      items: res.items.map((p) => toView(p)),
      hasMore: res.hasMore
    });
  });

  router.get("/moderation/queue", async (c) => {
    if (!store) return c.json({ ok: false, error: "Gallery unavailable." }, 503);
    if (!isModeratorRequest(c.req.raw.headers)) {
      return c.json({ ok: false, error: "Moderator authorization required." }, 403);
    }
    const items = store.listModerationQueue ? await store.listModerationQueue(50) : [];
    return c.json({
      ok: true,
      items: items.map((p) => ({
        ...toView(p, true),
        status: p.status,
        reportCount: p.reportCount,
        nsfwScore: p.nsfwScore ?? null
      }))
    });
  });

  router.post("/moderation/:id/resolve", async (c) => {
    if (!store) return c.json({ ok: false, error: "Gallery unavailable." }, 503);
    if (!isModeratorRequest(c.req.raw.headers)) {
      return c.json({ ok: false, error: "Moderator authorization required." }, 403);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload." }, 400);
    }
    const parsed = moderationSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: "Invalid moderation action." }, 400);
    }
    const ok = store.resolveModeration
      ? await store.resolveModeration(c.req.param("id"), parsed.data.action, parsed.data.nsfwScore)
      : false;
    if (!ok) return c.json({ ok: false, error: "Plate not found." }, 404);
    return c.json({ ok: true });
  });

  router.get("/vault", async (c) => {
    if (!store) return c.json({ ok: false, error: "Vault unavailable." }, 503);
    const user = await resolveAuthUser(c.req.raw.headers);
    if (!user) return c.json({ ok: false, error: "Sign in required to access your Sky Vault." }, 401);
    const limit = Math.max(1, Math.min(60, Number(c.req.query("limit") ?? "36") || 36));
    const offset = Math.max(0, Math.min(MAX_LIST_OFFSET, Number(c.req.query("offset") ?? "0") || 0));
    const res = await store.listByOwner(user.uid, limit, offset);
    c.header("Cache-Control", "private, no-store");
    return c.json({
      ok: true,
      items: res.items.map((p) => toView(p, true)),
      hasMore: res.hasMore
    });
  });

  router.get("/atlas", async (c) => {
    if (!store) return c.json({ items: [], available: false }, 200);
    const raDeg = Number(c.req.query("ra") ?? "0");
    const decDeg = Number(c.req.query("dec") ?? "0");
    const radiusDeg = Number(c.req.query("radiusDeg") ?? "12");
    if (!Number.isFinite(raDeg) || !Number.isFinite(decDeg) || !Number.isFinite(radiusDeg)) {
      return c.json({ error: "Invalid sky cone parameters." }, 400);
    }
    const r = Math.max(1, Math.min(60, radiusDeg));
    const records = store.queryByCone
      ? await store.queryByCone(raDeg, decDeg, r, 40)
      : await store.queryByHealpix(sampleConeHealpixCells(raDeg, decDeg, r), 40);
    c.header("Cache-Control", "public, max-age=60");
    return c.json({
      available: true,
      items: records.map((p) => toView(p))
    });
  });

  router.post("/publish", async (c) => {
    if (!store || !publishSecret) {
      return c.json({ ok: false, error: "Skyra Gallery publishing is not configured on this host." }, 503);
    }
    const cl = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(cl) && cl > MAX_PUBLISH_BODY_BYTES) {
      return c.json({ ok: false, error: "Publish payload exceeds size limit." }, 413);
    }
    let body: unknown;
    try {
      const raw = await c.req.text();
      if (raw.length > MAX_PUBLISH_BODY_BYTES) {
        return c.json({ ok: false, error: "Publish payload exceeds size limit." }, 413);
      }
      body = JSON.parse(raw);
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload." }, 400);
    }
    const parsed = publishSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Invalid publish request." }, 400);
    }

    const authUser = await resolveAuthUser(c.req.raw.headers);
    const visibility: GalleryVisibility = parsed.data.visibility;
    if (visibility !== "public" && !authUser) {
      return c.json({ ok: false, error: "Sign in required to save Private or Unlisted plates." }, 401);
    }
    const clientIp = getTrustedClientIp(c.req.raw.headers, edgeKey);
    if (!authUser && turnstileSecretKey) {
      const challengeToken =
        parsed.data.turnstileToken ?? c.req.header("x-turnstile-token")?.trim() ?? "";
      const passed = challengeToken
        ? await verifyChallenge(challengeToken, turnstileSecretKey, clientIp)
        : false;
      if (!passed) {
        return c.json({ ok: false, error: "Bot verification failed. Please retry." }, 403);
      }
    }

    const verified = await verifyPublishTicket(parsed.data.publishTicket, publishSecret);
    if (!verified.ok) {
      return c.json({ ok: false, error: verified.reason }, 403);
    }
    if (await store.hasTicketJti(verified.payload.jti)) {
      return c.json({ ok: false, error: "This solve ticket has already been published." }, 409);
    }

    const nowMs = Date.now();
    const day = new Date(nowMs).toISOString().slice(0, 10);
    const activeSalt = (await resolveHashSalt()) ?? publishSecret;
    const rateKey = authUser
      ? `${day}:user:${authUser.uid}`
      : `${day}:${await sha256Hex(`${day}:${activeSalt}:${clientIp}`)}`;
    const maxPerDay = authUser ? DAILY_AUTH_PUBLISH_LIMIT : DAILY_ANON_PUBLISH_LIMIT;
    const allowed = await store.incrementRateLimit(rateKey, maxPerDay, nowMs);
    if (!allowed) {
      return c.json({ ok: false, error: `Daily save limit reached (${String(maxPerDay)}/day).` }, 429);
    }

    const displayBytes = decodeBase64Bytes(parsed.data.displayWebpBase64);
    const thumbBytes = decodeBase64Bytes(parsed.data.thumbWebpBase64);
    if (!displayBytes || !thumbBytes) {
      return c.json({ ok: false, error: "Invalid base64 WebP image payload." }, 400);
    }
    const displayCheck = validateCleanWebp(displayBytes, MAX_DISPLAY_WEBP_BYTES);
    if (!displayCheck.ok) return c.json({ ok: false, error: displayCheck.reason }, 400);
    const thumbCheck = validateCleanWebp(thumbBytes, MAX_THUMB_WEBP_BYTES);
    if (!thumbCheck.ok) return c.json({ ok: false, error: thumbCheck.reason }, 400);

    const t = verified.payload;
    const sha256 = await sha256Hex(displayBytes);
    if (t.imageSha256 && !timingSafeEqualStr(sha256, t.imageSha256.toLowerCase())) {
      return c.json({ ok: false, error: "Uploaded image does not match the solved plate ticket." }, 403);
    }
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const deleteToken = `${crypto.randomUUID().replace(/-/g, "")}${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const deleteTokenHash = await sha256Hex(deleteToken);
    const shareToken = visibility === "unlisted" ? crypto.randomUUID().replace(/-/g, "").slice(0, 20) : null;
    const healpixO5 = vecToHealpixNest(
      HEALPIX_ORDER,
      raDecToUnitCartesian((((t.raDeg % 360) + 360) % 360) / 15, t.decDeg)
    );
    const uniqueTags = Array.from(new Set(parsed.data.dsoTags.map((d) => d.trim().toUpperCase()))).slice(0, 12);

    const normalizedTransients: PlateTransientEntry[] | undefined =
      parsed.data.unmatchedTransients && parsed.data.unmatchedTransients.length > 0
        ? parsed.data.unmatchedTransients.map((item) => ({
            raHours: item.raHours,
            decDeg: item.decDeg,
            snr: item.snr,
            flux: item.flux,
            ...(typeof item.estimatedMag === "number" ? { estimatedMag: item.estimatedMag } : {}),
            ...(typeof item.estimatedMagErr === "number" ? { estimatedMagErr: item.estimatedMagErr } : {})
          }))
        : undefined;

    const plate: GalleryPlateRecord = {
      id,
      ticketJti: t.jti,
      deleteTokenHash,
      ownerId: authUser?.uid ?? null,
      ownerName: authUser?.name?.trim() || "Anonymous",
      shareToken,
      visibility,
      status: "live",
      license: parsed.data.license,
      consentAt: nowMs,
      consentVersion: CONSENT_VERSION,
      title: parsed.data.title,
      notes: parsed.data.notes ?? null,
      captureMonth: parsed.data.captureMonth ?? null,
      coarseRegion: parsed.data.coarseRegion ?? null,
      raDeg: t.raDeg,
      decDeg: t.decDeg,
      fovWDeg: t.fovWDeg,
      fovHDeg: t.fovHDeg,
      rollDeg: t.rollDeg,
      parity: t.parity,
      pixelScaleArcsec: t.scaleArcsec,
      matchedInliers: t.inliers,
      logOddsScore: t.score,
      residualRmsPx: t.rmsPx,
      indexSource: t.indexSource,
      healpixO5,
      displayBytes: displayBytes.byteLength,
      thumbBytes: thumbBytes.byteLength,
      sha256,
      reportCount: 0,
      likesCount: 0,
      createdAt: nowMs,
      dsoTags: uniqueTags,
      ...(normalizedTransients ? { unmatchedTransients: normalizedTransients } : {})
    };
    await store.createPlate({ plate, displayBytes, thumbBytes });
    return c.json(
      {
        ok: true,
        plate: toView(plate, Boolean(authUser)),
        deleteToken
      },
      201
    );
  });

  router.get("/:id", async (c) => {
    if (!store) return c.json({ error: "Gallery unavailable." }, 503);
    const plate = await store.getPlateById(c.req.param("id"));
    if (!plate) return c.json({ error: "Plate not found." }, 404);
    const authUser = await resolveAuthUser(c.req.raw.headers);
    if (!canViewPlate(plate, authUser, c.req.query("token"))) {
      return c.json({ error: "Plate not found." }, 404);
    }
    if (plate.visibility !== "public") {
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex");
    } else {
      c.header("Cache-Control", "public, max-age=60");
    }
    return c.json(toView(plate, authUser?.uid === plate.ownerId));
  });

  router.get("/:id/media/:variant", async (c) => {
    if (!store) return c.json({ error: "Gallery unavailable." }, 503);
    const variantRaw = c.req.param("variant");
    if (variantRaw !== "display" && variantRaw !== "thumb") {
      return c.json({ error: "Invalid media variant." }, 400);
    }
    const plate = await store.getPlateById(c.req.param("id"));
    if (!plate) return c.json({ error: "Media not found." }, 404);
    const authUser = await resolveAuthUser(c.req.raw.headers);
    if (!canViewPlate(plate, authUser, c.req.query("token"))) {
      return c.json({ error: "Media not found." }, 404);
    }
    if (plate.visibility === "public" && cleanR2Base) {
      return c.redirect(`${cleanR2Base}/plates/${plate.id}/${variantRaw}.webp`, 302);
    }
    const bytes = await store.getBlob(plate.id, variantRaw);
    if (!bytes) return c.json({ error: "Media not found." }, 404);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  });

  router.patch("/:id/visibility", async (c) => {
    if (!store) return c.json({ ok: false, error: "Gallery unavailable." }, 503);
    const authUser = await resolveAuthUser(c.req.raw.headers);
    if (!authUser) return c.json({ ok: false, error: "Sign in required." }, 401);
    const plate = await store.getPlateById(c.req.param("id"));
    if (!plate || plate.ownerId !== authUser.uid) {
      return c.json({ ok: false, error: "Not authorized to edit this plate." }, 403);
    }
    if (plate.status !== "live") {
      return c.json({ ok: false, error: "Plate is under moderation." }, 403);
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload." }, 400);
    }
    const parsed = visibilitySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: "Invalid visibility value." }, 400);
    }
    const nextShareToken =
      parsed.data.visibility === "unlisted"
        ? plate.shareToken ?? crypto.randomUUID().replace(/-/g, "").slice(0, 20)
        : null;
    await store.updateVisibility(plate.id, parsed.data.visibility, nextShareToken);
    const updated = { ...plate, visibility: parsed.data.visibility, shareToken: nextShareToken };
    return c.json({ ok: true, plate: toView(updated, true) });
  });

  router.post("/:id/report", async (c) => {
    if (!store || !publishSecret) {
      return c.json({ ok: false, error: "Gallery reporting is unavailable." }, 503);
    }
    const cl = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(cl) && cl > MAX_REPORT_BODY_BYTES) {
      return c.json({ ok: false, error: "Report payload exceeds size limit." }, 413);
    }
    let body: unknown;
    try {
      const raw = await c.req.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_REPORT_BODY_BYTES) {
        return c.json({ ok: false, error: "Report payload exceeds size limit." }, 413);
      }
      body = JSON.parse(raw);
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload." }, 400);
    }
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: "Invalid report payload." }, 400);
    }
    const nowMs = Date.now();
    const day = new Date(nowMs).toISOString().slice(0, 10);
    const authUser = await resolveAuthUser(c.req.raw.headers);
    const clientIp = getTrustedClientIp(c.req.raw.headers, edgeKey);
    if (!authUser && turnstileSecretKey) {
      const challengeToken =
        parsed.data.turnstileToken ?? c.req.header("x-turnstile-token")?.trim() ?? "";
      const passed = challengeToken
        ? await verifyChallenge(challengeToken, turnstileSecretKey, clientIp)
        : false;
      if (!passed) {
        return c.json({ ok: false, error: "Bot verification failed. Please retry." }, 403);
      }
    }
    const activeSalt = (await resolveHashSalt()) ?? publishSecret;
    const reportLimitKey = authUser
      ? `report:${day}:u:${authUser.uid}`
      : `report:${day}:ip:${await sha256Hex(`${day}:${activeSalt}:${clientIp}`)}`;
    const maxReportsPerDay = authUser ? DAILY_AUTH_REPORT_LIMIT : DAILY_ANON_REPORT_LIMIT;
    if (!(await store.incrementRateLimit(reportLimitKey, maxReportsPerDay, nowMs))) {
      return c.json({ ok: false, error: "Daily report limit reached. Please try again tomorrow." }, 429);
    }
    // Persistent salted hash prevents one reporter from re-triggering auto-hide on consecutive days.
    const reporterSeed = authUser ? `uid:${authUser.uid}` : `ip:${clientIp}`;
    const reporterHash = await sha256Hex(`${activeSalt}:report:${reporterSeed}`);
    // Only signed-in reporters count toward automatic hiding; anonymous reports still queue for moderators.
    const hideThreshold = authUser ? REPORT_HIDE_THRESHOLD : 1_000_000;
    const result = await store.recordReport(
      c.req.param("id"),
      parsed.data.reason,
      parsed.data.details ?? null,
      reporterHash,
      hideThreshold,
      nowMs
    );
    if (!result) return c.json({ ok: false, error: "Plate not found." }, 404);
    return c.json({ ok: true, ...result });
  });

  router.post("/:id/like", async (c) => {
    if (!store?.toggleLike || !publishSecret) {
      return c.json({ ok: false, error: "Gallery likes unavailable." }, 503);
    }
    const authUser = await resolveAuthUser(c.req.raw.headers);
    if (!authUser) {
      return c.json({ ok: false, error: "Sign in required to like plates." }, 401);
    }
    const nowMs = Date.now();
    const minuteBucket = Math.floor(nowMs / 60_000);
    if (!(await store.incrementRateLimit(`like:${String(minuteBucket)}:u:${authUser.uid}`, MINUTE_LIKE_LIMIT, nowMs))) {
      return c.json({ ok: false, error: "Too many like requests; please slow down." }, 429);
    }
    const activeSalt = (await resolveHashSalt()) ?? publishSecret;
    const voterHash = await sha256Hex(`${activeSalt}:like:uid:${authUser.uid}`);
    const result = await store.toggleLike(c.req.param("id"), voterHash, nowMs);
    if (!result) return c.json({ ok: false, error: "Plate not found." }, 404);
    return c.json({ ok: true, ...result });
  });

  router.delete("/:id", async (c) => {
    if (!store) return c.json({ ok: false, error: "Gallery unavailable." }, 503);
    const plate = await store.getPlateById(c.req.param("id"));
    if (!plate) return c.json({ ok: false, error: "Plate not found." }, 404);

    const authUser = await resolveAuthUser(c.req.raw.headers);
    const ownerMatch = Boolean(authUser && plate.ownerId && authUser.uid === plate.ownerId);
    const token = c.req.header("x-delete-token")?.trim() ?? "";
    const tokenMatch = token ? timingSafeEqualStr(await sha256Hex(token), plate.deleteTokenHash) : false;

    if (!ownerMatch && !tokenMatch) {
      return c.json({ ok: false, error: "Unauthorized delete request." }, 403);
    }
    await store.deletePlate(plate.id);
    return c.json({ ok: true });
  });

  return router;
}
