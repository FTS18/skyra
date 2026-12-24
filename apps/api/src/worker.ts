import type { ExecutionContext } from "hono";
import { createApiApp } from "./app.ts";
import {
  D1GalleryStore,
  type D1DatabaseLike,
  type R2BucketLike
} from "./lib/d1GalleryStore.ts";
import type { ApiEnv } from "./lib/env.ts";

interface WorkerBindings {
  readonly CELESTRAK_CACHE_TTL_SECONDS?: string;
  readonly SKYRA_PUBLISH_SECRET?: string;
  readonly SKYRA_MEDIA_SIGNING_SECRET?: string;
  readonly SKYRA_HASH_SALT?: string;
  readonly TURNSTILE_SECRET_KEY?: string;
  readonly SKYRA_EDGE_KEY?: string;
  readonly AZURE_SOLVER_BASE_URL?: string;
  readonly GALLERY_MODERATOR_KEY?: string;
  readonly FIREBASE_PROJECT_ID?: string;
  readonly R2_PUBLIC_BASE_URL?: string;
  readonly NASA_API_KEY?: string;
  readonly GALLERY_DB?: D1DatabaseLike;
  readonly GALLERY_PUBLIC_R2?: R2BucketLike;
  readonly GALLERY_PRIVATE_R2?: R2BucketLike;
}

interface WorkerScheduledController {
  readonly cron: string;
  readonly scheduledTime: number;
}

function buildWorkerEnv(bindings: WorkerBindings): ApiEnv {
  const ttl = Number(bindings.CELESTRAK_CACHE_TTL_SECONDS ?? "3600");
  const publishSecret = bindings.SKYRA_PUBLISH_SECRET?.trim();
  const mediaSigningSecret = bindings.SKYRA_MEDIA_SIGNING_SECRET?.trim();
  const hashSalt = bindings.SKYRA_HASH_SALT?.trim();
  const turnstileSecretKey = bindings.TURNSTILE_SECRET_KEY?.trim();
  const edgeKey = bindings.SKYRA_EDGE_KEY?.trim();
  const azureSolverBaseUrl = bindings.AZURE_SOLVER_BASE_URL?.trim();
  const moderatorKey = bindings.GALLERY_MODERATOR_KEY?.trim();
  const firebaseProjectId = bindings.FIREBASE_PROJECT_ID?.trim();
  const r2PublicBaseUrl = bindings.R2_PUBLIC_BASE_URL?.trim();
  const nasaApiKey = bindings.NASA_API_KEY?.trim();
  return {
    PORT: 8787,
    CELESTRAK_CACHE_TTL_SECONDS: Number.isFinite(ttl) && ttl > 0 ? ttl : 3600,
    SKYRA_PACK_LRU_MAX: 1,
    ...(publishSecret ? { SKYRA_PUBLISH_SECRET: publishSecret } : {}),
    ...(mediaSigningSecret ? { SKYRA_MEDIA_SIGNING_SECRET: mediaSigningSecret } : {}),
    ...(hashSalt ? { SKYRA_HASH_SALT: hashSalt } : {}),
    ...(turnstileSecretKey ? { TURNSTILE_SECRET_KEY: turnstileSecretKey } : {}),
    ...(edgeKey ? { SKYRA_EDGE_KEY: edgeKey } : {}),
    ...(azureSolverBaseUrl ? { AZURE_SOLVER_BASE_URL: azureSolverBaseUrl } : {}),
    ...(moderatorKey ? { GALLERY_MODERATOR_KEY: moderatorKey } : {}),
    ...(firebaseProjectId ? { FIREBASE_PROJECT_ID: firebaseProjectId } : {}),
    ...(r2PublicBaseUrl ? { R2_PUBLIC_BASE_URL: r2PublicBaseUrl } : {}),
    ...(nasaApiKey ? { NASA_API_KEY: nasaApiKey } : {})
  };
}

export default {
  async fetch(
    request: Request,
    bindings: WorkerBindings,
    ctx: ExecutionContext
  ): Promise<Response> {
    const galleryStore = bindings.GALLERY_DB
      ? new D1GalleryStore(bindings.GALLERY_DB, {
          ...(bindings.GALLERY_PUBLIC_R2 ? { publicBucket: bindings.GALLERY_PUBLIC_R2 } : {}),
          ...(bindings.GALLERY_PRIVATE_R2 ? { privateBucket: bindings.GALLERY_PRIVATE_R2 } : {})
        })
      : null;
    const app = createApiApp(buildWorkerEnv(bindings), {
      galleryStore,
      publicBucket: bindings.GALLERY_PUBLIC_R2 ?? null,
      db: bindings.GALLERY_DB ?? null
    });
    return app.fetch(request, bindings, ctx);
  },

  scheduled(
    controller: WorkerScheduledController,
    bindings: WorkerBindings,
    ctx: ExecutionContext
  ): void {
    const app = createApiApp(buildWorkerEnv(bindings));
    const refreshTles = Promise.resolve(
      app.fetch(new Request("https://internal/api/tle?group=stations"))
    );
    ctx.waitUntil(
      refreshTles.catch((err: unknown) => {
        console.error("[skyra-api] cron TLE refresh failed", {
          cron: controller.cron,
          error: err instanceof Error ? err.message : "unknown"
        });
      })
    );
  }
};
