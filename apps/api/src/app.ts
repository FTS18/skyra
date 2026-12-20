import { Hono } from "hono";
import { cors } from "hono/cors";
import type { CloudSolverService } from "./lib/cloudSolver.ts";
import type { ApiEnv } from "./lib/env.ts";
import type { GalleryStore } from "./lib/galleryStore.ts";
import { createAlertsRouter } from "./routes/alerts.ts";
import { createCometsRouter } from "./routes/comets.ts";
import { createGalleryRouter } from "./routes/gallery.ts";
import { createSolveSourcesRouter } from "./routes/solveSources.ts";
import { createSpaceWeatherRouter } from "./routes/spaceWeather.ts";
import { createTleRouter } from "./routes/tle.ts";
import { createWeatherRouter } from "./routes/weather.ts";
import { createWikiRouter } from "./routes/wiki.ts";

export interface ApiAppOptions {
  readonly cloudSolver?: CloudSolverService | null;
  readonly galleryStore?: GalleryStore | null;
}

export function createApiApp(env: ApiEnv, options: ApiAppOptions = {}): Hono {
  const app = new Hono();

  app.use("*", cors());

  app.onError((err, c) => {
    console.error("[skyra-api] unhandled route error", { message: err.message });
    return c.json({ error: "Internal server error" }, 500);
  });

  app.get("/health", (c) => {
    return c.json({
      status: "ok",
      service: "skyra-api",
      timestamp: new Date().toISOString()
    });
  });

  app.route("/api/tle", createTleRouter(env));
  app.route("/api/comets", createCometsRouter());
  app.route("/api/wiki", createWikiRouter());
  app.route("/api/weather", createWeatherRouter());
  app.route("/api/space-weather", createSpaceWeatherRouter());
  app.route("/api/alerts", createAlertsRouter());
  app.route("/api/solve-sources", createSolveSourcesRouter(options.cloudSolver ?? null, env.SKYRA_PUBLISH_SECRET));
  app.route(
    "/api/gallery",
    createGalleryRouter({
      store: options.galleryStore ?? null,
      publishSecret: env.SKYRA_PUBLISH_SECRET,
      moderatorKey: env.GALLERY_MODERATOR_KEY,
      firebaseProjectId: env.FIREBASE_PROJECT_ID,
      r2PublicBaseUrl: env.R2_PUBLIC_BASE_URL
    })
  );

  return app;
}
