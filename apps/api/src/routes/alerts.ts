import { findNextPass, type ObserverLocation } from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";
import { BoundedTtlCache } from "../lib/cachePrimitives.ts";
import { consumeRateBucket, getTrustedClientIp, type RateBucket } from "../lib/rateLimit.ts";
import { getCachedTleRecords } from "./tle.ts";

export interface PassAlertWindow {
  readonly noradId: number;
  readonly name: string;
  readonly startTimeIso: string;
  readonly peakTimeIso: string;
  readonly endTimeIso: string;
  readonly maxAltitudeDeg: number;
}

export interface AlertSubscriptionRecord {
  readonly id: string;
  readonly createdAtIso: string;
  readonly observer: ObserverLocation;
  readonly minAltitudeDeg: number;
  readonly noradIds: readonly number[];
  readonly endpoint?: string;
}

const PRIVATE_HOST_RE =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.|\[?::1\]?|\[?fe80:|\[?fc|\[?fd)/i;

function isSafePushEndpoint(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return false;
    if (PRIVATE_HOST_RE.test(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

const subscribeSchema = z.object({
  latitudeDeg: z.number().min(-90).max(90),
  longitudeDeg: z.number().min(-180).max(180),
  minAltitudeDeg: z.number().min(5).max(85).default(15),
  noradIds: z.array(z.number().int().positive()).max(12).optional(),
  endpoint: z.url().refine(isSafePushEndpoint, "Push endpoint must be a public HTTPS URL").optional()
});

const upcomingQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  minAlt: z.coerce.number().min(5).max(85).default(15)
});

const subscriptions = new Map<string, AlertSubscriptionRecord>();
const MAX_LOCAL_SUBSCRIPTIONS = 200;
const MAX_SUBSCRIBE_BODY_BYTES = 8 * 1024;
const SUBSCRIBE_WINDOW_MS = 60 * 60_000;
const MAX_SUBSCRIBES_PER_HOUR = 5;
const UPCOMING_WINDOW_MS = 60_000;
const MAX_UPCOMING_PER_MIN = 30;
const passCache = new BoundedTtlCache<string, readonly PassAlertWindow[]>(400, 15 * 60 * 1000);

function computeUpcomingAlerts(
  observer: ObserverLocation,
  minAltitudeDeg: number,
  filterNoradIds?: readonly number[]
): PassAlertWindow[] {
  const from = new Date();
  const candidates = getCachedTleRecords().filter((tle) =>
    filterNoradIds ? filterNoradIds.includes(tle.noradId) : tle.category === "station"
  );

  const windows: PassAlertWindow[] = [];
  for (const tle of candidates) {
    const win = findNextPass(tle, from, observer, 72, minAltitudeDeg);
    if (!win) continue;
    windows.push({
      noradId: tle.noradId,
      name: tle.name,
      startTimeIso: new Date(win.startTimeMs).toISOString(),
      peakTimeIso: new Date(win.peakTimeMs).toISOString(),
      endTimeIso: new Date(win.endTimeMs).toISOString(),
      maxAltitudeDeg: Math.round(win.maxAltitudeDeg * 10) / 10
    });
  }

  windows.sort((a, b) => Date.parse(a.peakTimeIso) - Date.parse(b.peakTimeIso));
  return windows;
}

export function createAlertsRouter(): Hono {
  const router = new Hono();
  const subscribeBuckets = new Map<string, RateBucket>();
  const upcomingBuckets = new Map<string, RateBucket>();

  router.get("/upcoming", (c) => {
    const clientIp = getTrustedClientIp(c.req.raw.headers);
    if (!consumeRateBucket(upcomingBuckets, clientIp, MAX_UPCOMING_PER_MIN, UPCOMING_WINDOW_MS, Date.now())) {
      c.header("Retry-After", "60");
      return c.json({ error: "Rate limit exceeded; retry shortly." }, 429);
    }
    const parsed = upcomingQuerySchema.safeParse({
      lat: c.req.query("lat"),
      lon: c.req.query("lon"),
      minAlt: c.req.query("minAlt")
    });
    if (!parsed.success) {
      return c.json({ error: "Invalid alert location parameters" }, 400);
    }

    const lat = parsed.data.lat;
    const lon = parsed.data.lon;
    const minAlt = parsed.data.minAlt;
    const cacheKey = `${(Math.round(lat * 2) / 2).toFixed(1)}_${(Math.round(lon * 2) / 2).toFixed(1)}_${String(Math.round(minAlt / 5) * 5)}`;
    const cached = passCache.getFresh(cacheKey);
    if (cached) {
      c.header("Cache-Control", "public, max-age=600");
      return c.json({ passes: cached, count: cached.length });
    }

    const observer: ObserverLocation = {
      latitudeDeg: lat,
      longitudeDeg: lon
    };
    const passes = computeUpcomingAlerts(observer, minAlt);
    passCache.set(cacheKey, passes);
    c.header("Cache-Control", "public, max-age=600");
    return c.json({ passes, count: passes.length });
  });

  router.post("/subscribe", async (c) => {
    const clientIp = getTrustedClientIp(c.req.raw.headers);
    if (!consumeRateBucket(subscribeBuckets, clientIp, MAX_SUBSCRIBES_PER_HOUR, SUBSCRIBE_WINDOW_MS, Date.now())) {
      c.header("Retry-After", "3600");
      return c.json({ error: "Too many subscription requests; try again later." }, 429);
    }
    const contentLength = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_SUBSCRIBE_BODY_BYTES) {
      return c.json({ error: "Subscription payload exceeds 8 KB limit" }, 413);
    }
    let rawBody: unknown;
    try {
      const rawText = await c.req.text();
      if (new TextEncoder().encode(rawText).byteLength > MAX_SUBSCRIBE_BODY_BYTES) {
        return c.json({ error: "Subscription payload exceeds 8 KB limit" }, 413);
      }
      rawBody = JSON.parse(rawText);
    } catch {
      return c.json({ error: "Expected JSON body" }, 400);
    }

    const parsed = subscribeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: "Invalid subscription payload" }, 400);
    }

    const payload = parsed.data;
    const id = crypto.randomUUID();
    const observer: ObserverLocation = {
      latitudeDeg: payload.latitudeDeg,
      longitudeDeg: payload.longitudeDeg
    };
    const noradIds = payload.noradIds ?? [25544, 48274, 20580];

    const record: AlertSubscriptionRecord = {
      id,
      createdAtIso: new Date().toISOString(),
      observer,
      minAltitudeDeg: payload.minAltitudeDeg,
      noradIds,
      ...(payload.endpoint ? { endpoint: payload.endpoint } : {})
    };

    if (subscriptions.size >= MAX_LOCAL_SUBSCRIPTIONS) {
      const oldest = subscriptions.keys().next().value;
      if (oldest !== undefined) subscriptions.delete(oldest);
    }
    subscriptions.set(id, record);

    const upcomingPasses = computeUpcomingAlerts(observer, payload.minAltitudeDeg, noradIds);
    return c.json({ subscriptionId: id, upcomingPasses }, 201);
  });

  return router;
}
