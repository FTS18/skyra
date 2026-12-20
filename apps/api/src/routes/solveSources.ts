import { computePixelScaleArcsec } from "@skyra/astro-core";
import { Hono } from "hono";
import { z } from "zod";
import { CloudSolverBusyError, type CloudSolverService } from "../lib/cloudSolver.ts";
import { isEligibleForGalleryPublish, signPublishTicket } from "../lib/publishTicket.ts";

const MAX_BODY_BYTES = 256 * 1024;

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
      const message = err instanceof Error ? err.message : "Cloud plate solve failed.";
      return c.json({ ok: false, error: message }, 500);
    }
  });

  return router;
}
