import { raDecToUnitCartesian, vecToHealpixNest } from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";
import {
  toPublicPlateView,
  type GalleryStore
} from "../lib/galleryStore.ts";
import {
  sha256Hex,
  timingSafeEqualStr,
  verifyPublishTicket
} from "../lib/publishTicket.ts";
import {
  MAX_DISPLAY_WEBP_BYTES,
  MAX_THUMB_WEBP_BYTES,
  validateCleanWebp
} from "../lib/webpGuard.ts";

const HEALPIX_ORDER = 5;
const MAX_PUBLISH_BODY_BYTES = 1_150 * 1024;
const DAILY_PUBLISH_LIMIT = 5;
const REPORT_HIDE_THRESHOLD = 3;
const CONSENT_VERSION = "v1";

const publishSchema = z.object({
  publishTicket: z.string().min(20).max(4096),
  title: z.string().trim().min(2).max(80),
  notes: z.string().trim().max(400).optional(),
  captureMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  coarseRegion: z.string().trim().max(64).optional(),
  license: z.enum(["cc-by-4.0", "cc0"]).default("cc-by-4.0"),
  consentAccepted: z.literal(true),
  dsoTags: z.array(z.string().trim().min(1).max(32)).max(12).default([]),
  displayWebpBase64: z.string().min(20),
  thumbWebpBase64: z.string().min(20)
});

const reportSchema = z.object({
  reason: z.enum(["nsfw", "copyright", "privacy_pii", "spam", "other"]),
  details: z.string().trim().max(300).optional()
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

function getClientIp(reqHeaders: Headers): string {
  return (
    reqHeaders.get("cf-connecting-ip") ??
    reqHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local"
  );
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

export interface GalleryRouterOptions {
  readonly store: GalleryStore | null;
  readonly publishSecret?: string | undefined;
}

export function createGalleryRouter(options: GalleryRouterOptions): Hono {
  const router = new Hono();
  const { store, publishSecret } = options;

  router.get("/", async (c) => {
    if (!store) return c.json({ items: [], hasMore: false, available: false }, 200);
    const limit = Math.max(1, Math.min(48, Number(c.req.query("limit") ?? "24") || 24));
    const offset = Math.max(0, Number(c.req.query("offset") ?? "0") || 0);
    const dso = c.req.query("dso") ?? undefined;
    const sort = c.req.query("sort") === "score" ? "score" : "newest";
    const res = await store.listPublic({ limit, offset, sort, ...(dso ? { dso } : {}) });
    c.header("Cache-Control", "public, max-age=30");
    return c.json({
      available: true,
      items: res.items.map(toPublicPlateView),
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
    const cells = sampleConeHealpixCells(raDeg, decDeg, radiusDeg);
    const records = await store.queryByHealpix(cells, 40);
    c.header("Cache-Control", "public, max-age=60");
    return c.json({
      available: true,
      items: records.map(toPublicPlateView)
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
    const verified = await verifyPublishTicket(parsed.data.publishTicket, publishSecret);
    if (!verified.ok) {
      return c.json({ ok: false, error: verified.reason }, 403);
    }
    const alreadyUsed = await store.hasTicketJti(verified.payload.jti);
    if (alreadyUsed) {
      return c.json({ ok: false, error: "This solve ticket has already been published." }, 409);
    }

    const nowMs = Date.now();
    const day = new Date(nowMs).toISOString().slice(0, 10);
    const ipHash = await sha256Hex(`${day}:${publishSecret}:${getClientIp(c.req.raw.headers)}`);
    const allowed = await store.incrementRateLimit(`${day}:${ipHash}`, DAILY_PUBLISH_LIMIT, nowMs);
    if (!allowed) {
      return c.json({ ok: false, error: "Daily anonymous publish limit reached (5/day)." }, 429);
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
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const deleteToken = `${crypto.randomUUID().replace(/-/g, "")}${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const deleteTokenHash = await sha256Hex(deleteToken);
    const sha256 = await sha256Hex(displayBytes);
    const healpixO5 = vecToHealpixNest(HEALPIX_ORDER, raDecToUnitCartesian((((t.raDeg % 360) + 360) % 360) / 15, t.decDeg));
    const uniqueTags = Array.from(new Set(parsed.data.dsoTags.map((d) => d.trim().toUpperCase()))).slice(0, 12);

    const plate = {
      id,
      ticketJti: t.jti,
      deleteTokenHash,
      visibility: "public" as const,
      status: "live" as const,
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
      createdAt: nowMs,
      dsoTags: uniqueTags
    };
    await store.createPlate({ plate, displayBytes, thumbBytes });
    return c.json({ ok: true, plate: toPublicPlateView(plate), deleteToken }, 201);
  });

  router.get("/:id", async (c) => {
    if (!store) return c.json({ error: "Gallery unavailable." }, 503);
    const plate = await store.getPlateById(c.req.param("id"));
    if (!plate || plate.status !== "live") return c.json({ error: "Plate not found." }, 404);
    c.header("Cache-Control", "public, max-age=60");
    return c.json(toPublicPlateView(plate));
  });

  router.get("/:id/media/:variant", async (c) => {
    if (!store) return c.json({ error: "Gallery unavailable." }, 503);
    const variantRaw = c.req.param("variant");
    if (variantRaw !== "display" && variantRaw !== "thumb") {
      return c.json({ error: "Invalid media variant." }, 400);
    }
    const bytes = await store.getBlob(c.req.param("id"), variantRaw);
    if (!bytes) return c.json({ error: "Media not found." }, 404);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff"
      }
    });
  });

  router.post("/:id/report", async (c) => {
    if (!store) return c.json({ ok: false, error: "Gallery unavailable." }, 503);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload." }, 400);
    }
    const parsed = reportSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ ok: false, error: "Invalid report payload." }, 400);
    }
    const day = new Date().toISOString().slice(0, 10);
    const ipHash = await sha256Hex(`${day}:${publishSecret ?? "skyra-report"}:${getClientIp(c.req.raw.headers)}`);
    const result = await store.recordReport(
      c.req.param("id"),
      parsed.data.reason,
      parsed.data.details ?? null,
      ipHash,
      REPORT_HIDE_THRESHOLD,
      Date.now()
    );
    if (!result) return c.json({ ok: false, error: "Plate not found." }, 404);
    return c.json({ ok: true, ...result });
  });

  router.delete("/:id", async (c) => {
    if (!store) return c.json({ ok: false, error: "Gallery unavailable." }, 503);
    const token = c.req.header("x-delete-token")?.trim() ?? "";
    if (!token) return c.json({ ok: false, error: "Missing X-Delete-Token header." }, 401);
    const plate = await store.getPlateById(c.req.param("id"));
    if (!plate) return c.json({ ok: false, error: "Plate not found." }, 404);
    const hash = await sha256Hex(token);
    if (!timingSafeEqualStr(hash, plate.deleteTokenHash)) {
      return c.json({ ok: false, error: "Invalid delete token." }, 403);
    }
    await store.deletePlate(plate.id);
    return c.json({ ok: true });
  });

  return router;
}
