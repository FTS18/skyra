import { computePixelScaleArcsec } from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";
import { CloudSolverBusyError, type CloudSolverService } from "../lib/cloudSolver.ts";
import type { GalleryStore } from "../lib/galleryStore.ts";
import { isEligibleForGalleryPublish, sha256Hex, signPublishTicket, timingSafeEqualStr } from "../lib/publishTicket.ts";
import { consumeRateBucket, getTrustedClientIp, type RateBucket } from "../lib/rateLimit.ts";

const MAX_BODY_BYTES = 256 * 1024;
const SOLVE_RATE_WINDOW_MS = 60_000;
const MAX_SOLVES_PER_MIN = 10;
const DEEP_RATE_WINDOW_MS = 5 * 60_000;
const MAX_DEEP_SOLVES_PER_WINDOW = 5;
const STATUS_RATE_WINDOW_MS = 60_000;
const MAX_STATUS_PER_MIN = 30;

const starBlobSchema = z.object({
  x: z.number(),
  y: z.number(),
  peak: z.number().nonnegative().default(180),
  flux: z.number().positive(),
  fwhmPx: z.number().positive().default(2.4),
  eccentricity: z.number().min(0).max(1).default(0.15),
  snr: z.number().nonnegative().default(20),
  trailAngleRad: z.number().default(0),
  areaPx: z.number().int().min(1).default(9)
});

const extraBodySchema = z.object({
  id: z.string().min(1).max(32),
  name: z.string().min(1).max(64),
  kind: z.enum(["planet", "moon"]).default("planet"),
  unitEq: z.object({
    x: z.number(),
    y: z.number(),
    z: z.number()
  }),
  magnitude: z.number(),
  bvColor: z.number().default(0.6)
});

const solveSourcesSchema = z.object({
  width: z.number().int().min(32).max(16384),
  height: z.number().int().min(32).max(16384),
  stars: z.array(starBlobSchema).min(5).max(1200),
  hintedVerticalFovDeg: z.number().min(0.05).max(175).nullable().default(null),
  fovHintSource: z.enum(["none", "exif", "manual"]).default("none"),
  parityMode: z.enum(["normal", "both", "mirrored"]).default("both"),
  useDeepIndex: z.boolean().optional(),
  deepSearch: z.boolean().optional(),
  preferCloudPacksOnly: z.boolean().optional(),
  imageSha256: z.string().trim().regex(/^[0-9a-f]{64}$/i).optional(),
  extraReferenceBodies: z.array(extraBodySchema).max(24).optional()
});

export function createSolveSourcesRouter(
  solver: CloudSolverService | null,
  publishSecret?: string,
  edgeKey?: string,
  azureBaseUrl?: string,
  rateLimitStore?: Pick<GalleryStore, "incrementRateLimit"> | null
): Hono {
  const router = new Hono();
  const solveBuckets = new Map<string, RateBucket>();
  const deepBuckets = new Map<string, RateBucket>();
  const statusBuckets = new Map<string, RateBucket>();
  const cleanAzureBase = azureBaseUrl?.trim().replace(/\/+$/, "");

  router.get("/status", async (c) => {
    const clientIp = getTrustedClientIp(c.req.raw.headers, solver ? edgeKey : undefined);
    if (!consumeRateBucket(statusBuckets, clientIp, MAX_STATUS_PER_MIN, STATUS_RATE_WINDOW_MS, Date.now())) {
      c.header("Retry-After", "60");
      return c.json({ available: false, reason: "rate_limited" }, 429);
    }
    if (solver) {
      c.header("Cache-Control", "no-store");
      return c.json(solver.getStatus());
    }
    if (!cleanAzureBase) {
      return c.json({ available: false, reason: "node_container_required" }, 503);
    }
    try {
      const headers = new Headers();
      if (edgeKey) headers.set("X-Skyra-Edge-Key", edgeKey);
      const upstream = await fetch(`${cleanAzureBase}/api/solve-sources/status`, {
        headers,
        signal: AbortSignal.timeout(15_000)
      });
      return new Response(upstream.body, {
        status: upstream.status,
        headers: {
          "Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
          "Cache-Control": upstream.ok ? "public, max-age=15" : "no-store"
        }
      });
    } catch {
      return c.json({ available: false, reason: "upstream_unavailable" }, 502);
    }
  });

  router.post("/", async (c) => {
    if (!solver && !cleanAzureBase) {
      return c.json({ ok: false, error: "Cloud plate solver is only active on Node container hosts." }, 503);
    }

    const contentLength = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return c.json({ ok: false, error: "Source list payload exceeds 256 KB limit." }, 413);
    }

    const rawText = await c.req.text();
    if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
      return c.json({ ok: false, error: "Source list payload exceeds 256 KB limit." }, 413);
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload." }, 400);
    }

    const parsed = solveSourcesSchema.safeParse(rawJson);
    if (!parsed.success) {
      return c.json({ ok: false, error: "Invalid source-list solve request.", details: parsed.error.issues[0]?.message }, 400);
    }

    // Only enforce X-Skyra-Edge-Key on the Azure origin container, never on the public Worker edge.
    if (solver && edgeKey) {
      const suppliedEdgeKey = c.req.header("x-skyra-edge-key")?.trim() ?? "";
      if (!suppliedEdgeKey || !timingSafeEqualStr(suppliedEdgeKey, edgeKey)) {
        return c.json({ ok: false, error: "Forbidden direct origin request." }, 403);
      }
    }

    const clientIp = getTrustedClientIp(c.req.raw.headers, solver ? edgeKey : undefined);
    const nowMs = Date.now();
    // Prefer D1-backed global rate limiting across all Cloudflare Worker PoPs when available.
    if (rateLimitStore && publishSecret) {
      const ipHash = (await sha256Hex(`${publishSecret}:solve:${clientIp}`)).slice(0, 24);
      const minBucket = Math.floor(nowMs / SOLVE_RATE_WINDOW_MS);
      const solveAllowed = await rateLimitStore.incrementRateLimit(
        `solve:${String(minBucket)}:${ipHash}`,
        MAX_SOLVES_PER_MIN,
        nowMs
      );
      if (!solveAllowed) {
        c.header("Retry-After", "60");
        return c.json({ ok: false, error: "Rate limit exceeded for cloud solver; retry shortly." }, 429);
      }
      if (parsed.data.deepSearch) {
        const deepBucket = Math.floor(nowMs / DEEP_RATE_WINDOW_MS);
        const deepAllowed = await rateLimitStore.incrementRateLimit(
          `deep:${String(deepBucket)}:${ipHash}`,
          MAX_DEEP_SOLVES_PER_WINDOW,
          nowMs
        );
        if (!deepAllowed) {
          c.header("Retry-After", "300");
          return c.json({ ok: false, error: "Deep search rate limit exceeded; retry in a few minutes." }, 429);
        }
      }
    } else {
      if (!consumeRateBucket(solveBuckets, clientIp, MAX_SOLVES_PER_MIN, SOLVE_RATE_WINDOW_MS, nowMs)) {
        c.header("Retry-After", "60");
        return c.json({ ok: false, error: "Rate limit exceeded for cloud solver; retry shortly." }, 429);
      }
      if (
        parsed.data.deepSearch &&
        !consumeRateBucket(deepBuckets, clientIp, MAX_DEEP_SOLVES_PER_WINDOW, DEEP_RATE_WINDOW_MS, nowMs)
      ) {
        c.header("Retry-After", "300");
        return c.json({ ok: false, error: "Deep search rate limit exceeded; retry in a few minutes." }, 429);
      }
    }

    // When running on the Cloudflare Worker edge, forward validated requests to Azure with edge-key auth.
    if (!solver && cleanAzureBase) {
      try {
        const forwardHeaders = new Headers({
          "Content-Type": "application/json",
          "cf-connecting-ip": clientIp
        });
        if (edgeKey) forwardHeaders.set("X-Skyra-Edge-Key", edgeKey);
        const upstream = await fetch(`${cleanAzureBase}/api/solve-sources`, {
          method: "POST",
          headers: forwardHeaders,
          body: rawText,
          signal: AbortSignal.timeout(55_000)
        });
        return new Response(upstream.body, {
          status: upstream.status,
          headers: {
            "Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
            "Cache-Control": "no-store"
          }
        });
      } catch (err: unknown) {
        console.error("[skyra-api] proxy to Azure solver failed", {
          message: err instanceof Error ? err.message : "unknown"
        });
        return c.json({ ok: false, error: "Cloud solver proxy failed." }, 502);
      }
    }

    if (!solver) {
      return c.json({ ok: false, error: "Cloud plate solver is unavailable." }, 503);
    }

    try {
      const result = await solver.solve(parsed.data);
      let publishTicket: string | undefined;
      if (publishSecret && result.outcome.ok) {
        const sol = result.outcome.solution;
        const stats = {
          inliers: sol.matchedInliers,
          score: sol.logOddsScore,
          rmsPx: sol.residualRmsPx
        };
        if (isEligibleForGalleryPublish(stats)) {
          publishTicket = await signPublishTicket(
            {
              raDeg: (((sol.centerRaHours * 15) % 360) + 360) % 360,
              decDeg: sol.centerDecDeg,
              fovWDeg: sol.fovWidthDeg,
              fovHDeg: sol.fovHeightDeg,
              rollDeg: sol.rollDeg,
              parity: sol.parity === -1 ? -1 : 1,
              scaleArcsec: computePixelScaleArcsec(sol),
              inliers: sol.matchedInliers,
              score: sol.logOddsScore,
              rmsPx: sol.residualRmsPx,
              indexSource: result.indexSource ?? "cloud",
              ...(parsed.data.imageSha256 ? { imageSha256: parsed.data.imageSha256.toLowerCase() } : {})
            },
            publishSecret
          );
        }
      }
      return c.json(publishTicket ? { ...result, publishTicket } : result);
    } catch (err: unknown) {
      if (err instanceof CloudSolverBusyError) {
        return c.json({ ok: false, error: err.message }, 429);
      }
      console.error("[skyra-api] cloud plate solve error", {
        message: err instanceof Error ? err.message : "unknown"
      });
      return c.json({ ok: false, error: "Cloud plate solve failed." }, 500);
    }
  });

  return router;
}
