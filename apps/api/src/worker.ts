import type { ExecutionContext } from "hono";
import { createApiApp } from "./app.ts";
import { D1GalleryStore, type D1DatabaseLike } from "./lib/d1GalleryStore.ts";
import type { ApiEnv } from "./lib/env.ts";

interface WorkerBindings {
  readonly CELESTRAK_CACHE_TTL_SECONDS?: string;
  readonly SKYRA_PUBLISH_SECRET?: string;
  readonly GALLERY_DB?: D1DatabaseLike;
}

interface WorkerScheduledController {
  readonly cron: string;
  readonly scheduledTime: number;
}

function buildWorkerEnv(bindings: WorkerBindings): ApiEnv {
  const ttl = Number(bindings.CELESTRAK_CACHE_TTL_SECONDS ?? "3600");
  return {
    PORT: 8787,
    CELESTRAK_CACHE_TTL_SECONDS: Number.isFinite(ttl) && ttl > 0 ? ttl : 3600,
    SKYRA_PACK_LRU_MAX: 1,
    ...(bindings.SKYRA_PUBLISH_SECRET ? { SKYRA_PUBLISH_SECRET: bindings.SKYRA_PUBLISH_SECRET } : {})
  };
}

export default {
  async fetch(
    request: Request,
    bindings: WorkerBindings,
    ctx: ExecutionContext
  ): Promise<Response> {
    const galleryStore = bindings.GALLERY_DB ? new D1GalleryStore(bindings.GALLERY_DB) : null;
    const app = createApiApp(buildWorkerEnv(bindings), { galleryStore });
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
