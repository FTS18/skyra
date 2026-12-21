import { Hono } from "hono";
import type { R2BucketLike } from "../lib/d1GalleryStore.ts";

export interface MediaRouterOptions {
  readonly publicBucket: R2BucketLike | null;
  readonly signingSecret?: string | undefined;
  readonly isAllowedOrigin: (origin: string) => boolean;
}

const SAFE_KEY_RE = /^(home-media|plates)\/[a-zA-Z0-9._-]+$/;
const SIGNED_URL_TTL_SECONDS = 300;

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

  router.post("/sign", async (c) => {
    const reqOrigin = extractRequestOrigin(c.req.raw);
    if (!options.isAllowedOrigin(reqOrigin)) {
      return c.json({ error: "Forbidden origin" }, 403);
    }
    if (!options.signingSecret) {
      return c.json({ error: "Media signing unavailable" }, 503);
    }
    const body = await c.req.json<{ key?: unknown }>().catch(() => ({ key: undefined }));
    const key = typeof body.key === "string" ? body.key.trim() : "";
    if (!SAFE_KEY_RE.test(key)) {
      return c.json({ error: "Invalid media key" }, 400);
    }
    const exp = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS;
    const sig = await hmacHex(options.signingSecret, `${key}:${String(exp)}`);
    const params = new URLSearchParams({ key, exp: String(exp), sig });
    return c.json({ url: `/api/media/file?${params.toString()}`, exp });
  });

  router.get("/file", async (c) => {
    const reqOrigin = extractRequestOrigin(c.req.raw);
    if (reqOrigin && !options.isAllowedOrigin(reqOrigin)) {
      return c.json({ error: "Hotlink forbidden" }, 403);
    }
    if (!options.publicBucket || !options.signingSecret) {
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
    const expected = await hmacHex(options.signingSecret, `${key}:${expStr}`);
    if (!timingSafeEqualHex(sig, expected)) {
      return c.json({ error: "Signature mismatch" }, 403);
    }

    const obj = await options.publicBucket.get(key);
    if (!obj) {
      return c.json({ error: "Not found" }, 404);
    }
    const bytes = await obj.arrayBuffer();
    const contentType = key.endsWith(".mp4") ? "video/mp4" : "image/webp";
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": "inline",
        "Cache-Control": `private, max-age=${String(SIGNED_URL_TTL_SECONDS)}`,
        "X-Robots-Tag": "noindex, noimageindex",
        "X-Content-Type-Options": "nosniff"
      }
    });
  });

  return router;
}
