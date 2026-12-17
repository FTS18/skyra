import { serve } from "@hono/node-server";
import { createApiApp } from "./app.ts";
import { loadEnv } from "./lib/env.ts";

const env = loadEnv();
const app = createApiApp(env);

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.info(`[skyra-api] listening on http://localhost:${String(info.port)}`);
});
