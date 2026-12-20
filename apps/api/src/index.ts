import { serve } from "@hono/node-server";
import { createApiApp } from "./app.ts";
import { CloudPackManager } from "./lib/cloudPackManager.ts";
import { CloudPlateSolver } from "./lib/cloudSolver.ts";
import { loadEnv } from "./lib/env.ts";

const env = loadEnv();
const packManager = new CloudPackManager(env);
const cloudSolver = new CloudPlateSolver(packManager);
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
