import { computePixelScaleArcsec } from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";
import { CloudSolverBusyError, type CloudSolverService } from "../lib/cloudSolver.ts";
import { isEligibleForGalleryPublish, signPublishTicket } from "../lib/publishTicket.ts";

const MAX_BODY_BYTES = 256 * 1024;
const SOLVE_RATE_WINDOW_MS = 60_000;
const MAX_SOLVES_PER_MIN = 20;
const DEEP_RATE_WINDOW_MS = 5 * 60_000;
const MAX_DEEP_SOLVES_PER_WINDOW = 8;
const MAX_TRACKED_IPS = 1024;

interface RateBucket {
  count: number;
  resetAtMs: number;
}

function getClientIp(headers: Headers): string {
  return (
    headers.get("cf-connecting-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local"
  );
}

function consumeRateBucket(
  map: Map<string, RateBucket>,
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number
): boolean {
  if (map.size > MAX_TRACKED_IPS) {
    for (const [k, v] of map) {
      if (v.resetAtMs <= nowMs) map.delete(k);
    }
  }
  const existing = map.get(key);
  if (!existing || existing.resetAtMs <= nowMs) {
    map.set(key, { count: 1, resetAtMs: nowMs + windowMs });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}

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
  extraReferenceBodies: z.array(extraBodySchema).max(24).optional()
});

export function createSolveSourcesRouter(
  solver: CloudSolverService | null,
  publishSecret?: string
): Hono {
  const router = new Hono();
  const solveBuckets = new Map<string, RateBucket>();
  const deepBuckets = new Map<string, RateBucket>();

  router.get("/status", (c) => {
    if (!solver) {
      return c.json({ available: false, reason: "node_container_required" }, 503);
    }
    c.header("Cache-Control", "no-store");
    return c.json(solver.getStatus());
  });

  router.post("/", async (c) => {
    if (!solver) {
      return c.json({ ok: false, error: "Cloud plate solver is only active on Node container hosts." }, 503);
    }

    const contentLength = Number(c.req.header("content-length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return c.json({ ok: false, error: "Source list payload exceeds 256 KB limit." }, 413);
    }

    const rawText = await c.req.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_BODY_BYTES) {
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

    const clientIp = getClientIp(c.req.raw.headers);
    const nowMs = Date.now();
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
              indexSource: result.indexSource ?? "cloud"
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
