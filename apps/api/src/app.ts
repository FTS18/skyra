import { Hono } from "hono";
import { cors } from "hono/cors";
import type { CloudSolverService } from "./lib/cloudSolver.ts";
import type { D1DatabaseLike, R2BucketLike } from "./lib/d1GalleryStore.ts";
import type { ApiEnv } from "./lib/env.ts";
import type { GalleryStore } from "./lib/galleryStore.ts";
import { createAlertsRouter } from "./routes/alerts.ts";
import { createCometsRouter } from "./routes/comets.ts";
import { createGalleryRouter } from "./routes/gallery.ts";
import { createMediaRouter } from "./routes/media.ts";
import { createSolveSourcesRouter } from "./routes/solveSources.ts";
import { createSpaceMediaRouter } from "./routes/spaceMedia.ts";
import { createSpaceWeatherRouter } from "./routes/spaceWeather.ts";
import { createTleRouter } from "./routes/tle.ts";
import { createViewsRouter } from "./routes/views.ts";
import { createWeatherRouter } from "./routes/weather.ts";
import { createWikiRouter } from "./routes/wiki.ts";

export interface ApiAppOptions {
  readonly cloudSolver?: CloudSolverService | null;
  readonly galleryStore?: GalleryStore | null;
  readonly publicBucket?: R2BucketLike | null;
  readonly db?: D1DatabaseLike | null;
}

const ALLOWED_EXACT_ORIGINS = new Set([
  "https://skyra.pages.dev",
  "https://fts18.github.io",
  "https://localhost",
  "capacitor://localhost",
  "http://localhost:5173",
  "http://localhost:4173",
  "http://127.0.0.1:5173"
]);

const CF_PAGES_PREVIEW_RE = /^https:\/\/[a-z0-9-]+\.skyra\.pages\.dev$/;

function resolveCorsOrigin(origin: string): string | null {
  if (!origin) return null;
  if (ALLOWED_EXACT_ORIGINS.has(origin) || CF_PAGES_PREVIEW_RE.test(origin)) {
    return origin;
  }
  return null;
}

export function createApiApp(env: ApiEnv, options: ApiAppOptions = {}): Hono {
  const app = new Hono();

  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Frame-Options", "DENY");
    c.header("Referrer-Policy", "no-referrer");
    c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  });

  app.use(
    "*",
    cors({
      origin: (origin) => resolveCorsOrigin(origin),
      allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowHeaders: ["Content-Type", "Authorization", "Range", "X-Delete-Token", "X-Moderator-Key", "X-Skyra-Edge-Key", "X-Turnstile-Token"],
      exposeHeaders: ["Content-Range", "Accept-Ranges", "Content-Length"],
      maxAge: 86400
    })
  );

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
  app.route(
    "/api/space-media",
    createSpaceMediaRouter({
      nasaApiKey: env.NASA_API_KEY,
      cacheBucket: options.publicBucket ?? null
    })
  );
  app.route("/api/alerts", createAlertsRouter());
  app.route(
    "/api/solve-sources",
    createSolveSourcesRouter(
      options.cloudSolver ?? null,
      env.SKYRA_PUBLISH_SECRET,
      env.SKYRA_EDGE_KEY,
      env.AZURE_SOLVER_BASE_URL,
      options.galleryStore ?? null
    )
  );
  app.route(
    "/api/views",
    createViewsRouter({
      db: options.db ?? null,
      saltSecret: env.SKYRA_HASH_SALT ?? env.SKYRA_PUBLISH_SECRET,
      deriveFromMaster: !env.SKYRA_HASH_SALT && Boolean(env.SKYRA_PUBLISH_SECRET),
      edgeKey: env.SKYRA_EDGE_KEY
    })
  );
  app.route(
    "/api/media",
    createMediaRouter({
      publicBucket: options.publicBucket ?? null,
      signingSecret: env.SKYRA_MEDIA_SIGNING_SECRET ?? env.SKYRA_PUBLISH_SECRET,
      deriveFromMaster: !env.SKYRA_MEDIA_SIGNING_SECRET && Boolean(env.SKYRA_PUBLISH_SECRET),
      edgeKey: env.SKYRA_EDGE_KEY,
      isAllowedOrigin: (origin) => resolveCorsOrigin(origin) !== null
    })
  );
  app.route(
    "/api/gallery",
    createGalleryRouter({
      store: options.galleryStore ?? null,
      publishSecret: env.SKYRA_PUBLISH_SECRET,
      hashSalt: env.SKYRA_HASH_SALT,
      turnstileSecretKey: env.TURNSTILE_SECRET_KEY,
      edgeKey: env.SKYRA_EDGE_KEY,
      moderatorKey: env.GALLERY_MODERATOR_KEY,
      firebaseProjectId: env.FIREBASE_PROJECT_ID,
      r2PublicBaseUrl: env.R2_PUBLIC_BASE_URL
    })
  );

  return app;
}
