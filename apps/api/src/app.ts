import { Hono } from "hono";
import { cors } from "hono/cors";
import type { ApiEnv } from "./lib/env.ts";
import { createAlertsRouter } from "./routes/alerts.ts";
import { createCometsRouter } from "./routes/comets.ts";
import { createSpaceWeatherRouter } from "./routes/spaceWeather.ts";
import { createTleRouter } from "./routes/tle.ts";
import { createWeatherRouter } from "./routes/weather.ts";
import { createWikiRouter } from "./routes/wiki.ts";

export function createApiApp(env: ApiEnv): Hono {
  const app = new Hono();

  app.use("/api/*", cors());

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

  return app;
}
