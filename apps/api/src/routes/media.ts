import { Hono } from "hono";
import type { R2BucketLike } from "../lib/d1GalleryStore.ts";
import { deriveDomainSecret } from "../lib/publishTicket.ts";
import { consumeRateBucket, getTrustedClientIp, type RateBucket } from "../lib/rateLimit.ts";

export interface MediaRouterOptions {
  readonly publicBucket: R2BucketLike | null;
  readonly signingSecret?: string | undefined;
  readonly deriveFromMaster?: boolean | undefined;
  readonly edgeKey?: string | undefined;
  readonly isAllowedOrigin: (origin: string) => boolean;
}

const SAFE_KEY_RE = /^(home-media|plates)\/[a-zA-Z0-9._-]+$/;
const SIGNED_URL_TTL_SECONDS = 300;
const SIGN_RATE_WINDOW_MS = 60_000;
const MAX_SIGNS_PER_MIN = 60;
const MAX_OPEN_RANGE_BYTES = 4 * 1024 * 1024;

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};

function resolveContentType(key: string): string {
  const dot = key.lastIndexOf(".");
  const ext = dot >= 0 ? key.slice(dot).toLowerCase() : "";
  return CONTENT_TYPE_BY_EXT[ext] ?? "application/octet-stream";
}

function parseByteRange(header: string | null, totalLength: number): { start: number; end: number } | "invalid" | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return "invalid";
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return "invalid";

  if (!rawStart && rawEnd) {
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return "invalid";
    return { start: Math.max(0, totalLength - suffix), end: Math.max(0, totalLength - 1) };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Number(rawEnd) : totalLength - 1;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalLength || end < start) {
    return "invalid";
  }
  return { start, end: Math.min(end, totalLength - 1) };
}

async function hmacHex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function extractRequestOrigin(req: Request): string {
  const origin = req.headers.get("Origin")?.trim();
  if (origin) return origin;
  const referer = req.headers.get("Referer")?.trim();
  if (!referer) return "";
  try {
    return new URL(referer).origin;
  } catch {
    return "";
  }
}

export function createMediaRouter(options: MediaRouterOptions): Hono {
  const router = new Hono();
  const signBuckets = new Map<string, RateBucket>();
  let secretPromise: Promise<string> | null = null;
  const resolveSigningSecret = (): Promise<string> | null => {
    if (!options.signingSecret) return null;
    if (!options.deriveFromMaster) return Promise.resolve(options.signingSecret);
    if (!secretPromise) {
      secretPromise = deriveDomainSecret(options.signingSecret, "media-sign");
    }
    return secretPromise;
  };

  router.post("/sign", async (c) => {
    const reqOrigin = extractRequestOrigin(c.req.raw);
    if (!options.isAllowedOrigin(reqOrigin)) {
      return c.json({ error: "Forbidden origin" }, 403);
    }
    const clientIp = getTrustedClientIp(c.req.raw.headers, options.edgeKey);
    if (!consumeRateBucket(signBuckets, clientIp, MAX_SIGNS_PER_MIN, SIGN_RATE_WINDOW_MS, Date.now())) {
      c.header("Retry-After", "60");
      return c.json({ error: "Too many sign requests" }, 429);
    }
    const activeSecret = await resolveSigningSecret();
    if (!activeSecret) {
      return c.json({ error: "Media signing unavailable" }, 503);
    }
    const body = await c.req.json<{ key?: unknown }>().catch(() => ({ key: undefined }));
    const key = typeof body.key === "string" ? body.key.trim() : "";
    if (!SAFE_KEY_RE.test(key)) {
      return c.json({ error: "Invalid media key" }, 400);
    }
    const exp = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS;
    const sig = await hmacHex(activeSecret, `${key}:${String(exp)}`);
    const params = new URLSearchParams({ key, exp: String(exp), sig });
    return c.json({ url: `/api/media/file?${params.toString()}`, exp });
  });

  router.get("/file", async (c) => {
    const reqOrigin = extractRequestOrigin(c.req.raw);
    if (reqOrigin && !options.isAllowedOrigin(reqOrigin)) {
      return c.json({ error: "Hotlink forbidden" }, 403);
    }
    const activeSecret = await resolveSigningSecret();
    if (!options.publicBucket || !activeSecret) {
      return c.json({ error: "Media store unavailable" }, 503);
    }
    const key = c.req.query("key")?.trim() ?? "";
    const expStr = c.req.query("exp")?.trim() ?? "";
    const sig = c.req.query("sig")?.trim() ?? "";
    if (!SAFE_KEY_RE.test(key) || !/^\d+$/.test(expStr) || !/^[0-9a-f]{64}$/.test(sig)) {
      return c.json({ error: "Invalid signature parameters" }, 400);
    }
    const exp = Number(expStr);
    if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
      return c.json({ error: "Signed URL expired" }, 403);
    }
    const expected = await hmacHex(activeSecret, `${key}:${expStr}`);
    if (!timingSafeEqualHex(sig, expected)) {
      return c.json({ error: "Signature mismatch" }, 403);
    }

    const obj = await options.publicBucket.get(key);
    if (!obj) {
      return c.json({ error: "Not found" }, 404);
    }
    const fullBytes = await obj.arrayBuffer();
    const totalLength = fullBytes.byteLength;
    const contentType = resolveContentType(key);
    const baseHeaders: Record<string, string> = {
      "Content-Type": contentType,
      "Content-Disposition": "inline",
      "Accept-Ranges": "bytes",
      "Cache-Control": `private, max-age=${String(SIGNED_URL_TTL_SECONDS)}`,
      "X-Robots-Tag": "noindex, noimageindex",
      "X-Content-Type-Options": "nosniff"
    };

    const range = parseByteRange(c.req.header("range") ?? null, totalLength);
    if (range === "invalid") {
      return new Response(null, {
        status: 416,
        headers: { ...baseHeaders, "Content-Range": `bytes */${String(totalLength)}` }
      });
    }
    if (range) {
      const clampedEnd = Math.min(range.end, range.start + MAX_OPEN_RANGE_BYTES - 1);
      const slice = fullBytes.slice(range.start, clampedEnd + 1);
      return new Response(slice, {
        status: 206,
        headers: {
          ...baseHeaders,
          "Content-Length": String(slice.byteLength),
          "Content-Range": `bytes ${String(range.start)}-${String(clampedEnd)}/${String(totalLength)}`
        }
      });
    }

    return new Response(fullBytes, {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(totalLength)
      }
    });
  });

  return router;
}
