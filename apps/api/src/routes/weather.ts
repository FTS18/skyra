import { Hono } from "hono";
import { z } from "zod";

export interface HourlySeeingSlot {
  readonly timeIso: string;
  readonly cloudCoverPct: number;
  readonly lowCloudPct: number;
  readonly visibilityKm: number;
  readonly windKmH: number;
}

interface RawOpenMeteoResponse {
  readonly hourly?: {
    readonly time?: readonly string[];
    readonly cloud_cover?: readonly number[];
    readonly cloud_cover_low?: readonly number[];
    readonly visibility?: readonly number[];
    readonly wind_speed_10m?: readonly number[];
  };
}

interface WeatherCacheEntry {
  readonly fetchedAtMs: number;
  readonly hours: readonly HourlySeeingSlot[];
}

const WEATHER_TTL_MS = 15 * 60 * 1000;
const cache = new Map<string, WeatherCacheEntry>();

const querySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180)
});

export function createWeatherRouter(): Hono {
  const router = new Hono();

  router.get("/", async (c) => {
    const parsed = querySchema.safeParse({
      lat: c.req.query("lat"),
      lon: c.req.query("lon")
    });
    if (!parsed.success) {
      return c.json({ error: "Invalid lat/lon coordinates" }, 400);
    }

    const lat = parsed.data.lat;
    const lon = parsed.data.lon;
    const key = `${lat.toFixed(1)}_${lon.toFixed(1)}`;
    const now = Date.now();
    const cached = cache.get(key);

    if (cached && now - cached.fetchedAtMs < WEATHER_TTL_MS) {
      c.header("Cache-Control", "public, max-age=900");
      return c.json({ source: "open-meteo", hours: cached.hours });
    }

    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}` +
      "&hourly=cloud_cover,cloud_cover_low,visibility,wind_speed_10m&forecast_days=2&timezone=UTC";

    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error(`Weather API ${String(res.status)}`);
      const payload = (await res.json()) as RawOpenMeteoResponse;
      const hourly = payload.hourly;
      const times = hourly?.time ?? [];
      const clouds = hourly?.cloud_cover ?? [];
      const lowClouds = hourly?.cloud_cover_low ?? [];
      const visibility = hourly?.visibility ?? [];
      const wind = hourly?.wind_speed_10m ?? [];

      const hours: HourlySeeingSlot[] = [];
      for (let i = 0; i < Math.min(times.length, 24); i += 1) {
        const t = times[i];
        if (!t) continue;
        hours.push({
          timeIso: `${t}Z`,
          cloudCoverPct: clouds[i] ?? 0,
          lowCloudPct: lowClouds[i] ?? 0,
          visibilityKm: Math.round(((visibility[i] ?? 24000) / 1000) * 10) / 10,
          windKmH: Math.round((wind[i] ?? 0) * 10) / 10
        });
      }

      cache.set(key, { fetchedAtMs: now, hours });
      c.header("Cache-Control", "public, max-age=900");
      return c.json({ source: "open-meteo", hours });
    } catch {
      return c.json({ source: "unavailable", hours: cached?.hours ?? [] });
    }
  });

  return router;
}
