import { serve } from "@hono/node-server";
import { createApiApp } from "./app.ts";
import { ThreadedCloudPlateSolver } from "./lib/cloudSolverHost.ts";
import { loadEnv } from "./lib/env.ts";

const env = loadEnv();
const cloudSolver = new ThreadedCloudPlateSolver(env);
const app = createApiApp(env, { cloudSolver });

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.info(`[skyra-api] listening on http://localhost:${String(info.port)}`);
  void cloudSolver
    .warmBaseline()
    .then(() => {
      console.info("[skyra-api] cloud solver baseline ready", cloudSolver.getStatus());
    })
    .catch((err: unknown) => {
      console.warn("[skyra-api] cloud solver warm-up warning:", err);
    });
});
