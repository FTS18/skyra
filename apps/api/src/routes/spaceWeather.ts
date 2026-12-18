import { Hono } from "hono";
import { BoundedTtlCache, SingleFlightCoalescer } from "../lib/cachePrimitives.ts";

export interface SpaceWeatherSnapshot {
  readonly source: "noaa-swpc" | "unavailable";
  readonly kpIndex: number | null;
  readonly geomagneticScale: string;
  readonly auroraLikely: boolean;
  readonly xrayFlareClass: string | null;
  readonly updatedAtIso: string | null;
}

const SWPC_TTL_MS = 15 * 60 * 1000;
const cache = new BoundedTtlCache<string, SpaceWeatherSnapshot>(4, SWPC_TTL_MS);
const inFlight = new SingleFlightCoalescer<string, SpaceWeatherSnapshot>();

export function classifyKpScale(kp: number): string {
  if (kp >= 8) return "G4+ Severe";
  if (kp >= 7) return "G3 Strong";
  if (kp >= 6) return "G2 Moderate";
  if (kp >= 5) return "G1 Minor Storm";
  if (kp >= 4) return "Active";
  return "Quiet";
}

export function classifyXrayFlux(fluxWm2: number): string | null {
  if (!Number.isFinite(fluxWm2) || fluxWm2 <= 0) return null;
  const tiers: ReadonlyArray<readonly [number, string]> = [
    [1e-4, "X"],
    [1e-5, "M"],
    [1e-6, "C"],
    [1e-7, "B"],
    [1e-8, "A"]
  ];
  for (const [threshold, letter] of tiers) {
    if (fluxWm2 >= threshold) {
      return `${letter}${(fluxWm2 / threshold).toFixed(1)}`;
    }
  }
  return "A0.1";
}

export function createSpaceWeatherRouter(): Hono {
  const router = new Hono();

  router.get("/", async (c) => {
    const fresh = cache.getFresh("latest");
    if (fresh) {
      c.header("Cache-Control", "public, max-age=900");
      return c.json(fresh);
    }

    const result = await inFlight.run("latest", async () => {
      const again = cache.getFresh("latest");
      if (again) return again;

      try {
        const [kpRes, xrayRes] = await Promise.all([
          fetch("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json", {
            signal: AbortSignal.timeout(5000)
          }),
          fetch("https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json", {
            signal: AbortSignal.timeout(5000)
          })
        ]);

        let kpIndex: number | null = null;
        let updatedAtIso: string | null = null;
        if (kpRes.ok) {
          const rows = (await kpRes.json()) as unknown[];
          const last = rows[rows.length - 1];
          if (Array.isArray(last) && last.length >= 2) {
            const parsedKp = Number(last[1]);
            if (Number.isFinite(parsedKp)) {
              kpIndex = Math.round(parsedKp * 10) / 10;
              updatedAtIso = typeof last[0] === "string" ? last[0] : null;
            }
          }
        }

        let xrayFlareClass: string | null = null;
        if (xrayRes.ok) {
          const samples = (await xrayRes.json()) as Array<{ readonly energy?: string; readonly flux?: number }>;
          for (let i = samples.length - 1; i >= 0; i -= 1) {
            const s = samples[i];
            if (s && s.energy === "0.1-0.8nm" && typeof s.flux === "number") {
              xrayFlareClass = classifyXrayFlux(s.flux);
              break;
            }
          }
        }

        if (kpIndex === null && xrayFlareClass === null) {
          throw new Error("Empty SWPC response");
        }

        const snapshot: SpaceWeatherSnapshot = {
          source: "noaa-swpc",
          kpIndex,
          geomagneticScale: kpIndex !== null ? classifyKpScale(kpIndex) : "Unknown",
          auroraLikely: kpIndex !== null && kpIndex >= 5,
          xrayFlareClass,
          updatedAtIso: updatedAtIso ?? new Date().toISOString()
        };
        cache.set("latest", snapshot);
        return snapshot;
      } catch {
        return (
          cache.getStale("latest") ?? {
            source: "unavailable",
            kpIndex: null,
            geomagneticScale: "Offline",
            auroraLikely: false,
            xrayFlareClass: null,
            updatedAtIso: null
          }
        );
      }
    });

    if (result.source === "noaa-swpc") {
      c.header("Cache-Control", "public, max-age=900");
    }
    return c.json(result);
  });

  return router;
}
