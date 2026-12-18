import { useCallback, useEffect, useState } from "react";

export interface SpaceWeatherData {
  readonly loading: boolean;
  readonly unavailable: boolean;
  readonly kpIndex: number | null;
  readonly geomagneticScale: string;
  readonly auroraLikely: boolean;
  readonly xrayFlareClass: string | null;
  readonly updatedAtIso: string | null;
}

const API_COOLDOWN_MS = 60_000;
const REFRESH_INTERVAL_MS = 15 * 60_000;
let apiCooldownUntilMs = 0;

function classifyKpScale(kp: number): string {
  if (kp >= 8) return "G4+ Severe";
  if (kp >= 7) return "G3 Strong";
  if (kp >= 6) return "G2 Moderate";
  if (kp >= 5) return "G1 Minor Storm";
  if (kp >= 4) return "Active";
  return "Quiet";
}

function classifyXrayFlux(fluxWm2: number): string | null {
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

async function fetchDirectNoaaSwpc(signal: AbortSignal): Promise<{
  readonly kpIndex: number | null;
  readonly geomagneticScale: string;
  readonly auroraLikely: boolean;
  readonly xrayFlareClass: string | null;
  readonly updatedAtIso: string | null;
}> {
  const [kpRes, xrayRes] = await Promise.all([
    fetch("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)])
    }),
    fetch("https://services.swpc.noaa.gov/json/goes/primary/xrays-6-hour.json", {
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)])
    })
  ]);

  let kpIndex: number | null = null;
  let updatedAtIso: string | null = null;
  if (kpRes.ok) {
    const rows = (await kpRes.json()) as unknown[];
    const last = rows[rows.length - 1];
    if (Array.isArray(last) && last.length >= 2) {
      const parsed = Number(last[1]);
      if (Number.isFinite(parsed)) {
        kpIndex = Math.round(parsed * 10) / 10;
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
    throw new Error("NOAA SWPC empty");
  }

  return {
    kpIndex,
    geomagneticScale: kpIndex !== null ? classifyKpScale(kpIndex) : "Unknown",
    auroraLikely: kpIndex !== null && kpIndex >= 5,
    xrayFlareClass,
    updatedAtIso
  };
}

export function useSpaceWeather(): SpaceWeatherData {
  const [state, setState] = useState<SpaceWeatherData>({
    loading: true,
    unavailable: false,
    kpIndex: null,
    geomagneticScale: "Loading",
    auroraLikely: false,
    xrayFlareClass: null,
    updatedAtIso: null
  });

  const load = useCallback(async (signal: AbortSignal) => {
    try {
      if (Date.now() >= apiCooldownUntilMs) {
        const res = await fetch("/api/space-weather", {
          signal: AbortSignal.any([signal, AbortSignal.timeout(4500)])
        });
        if (res.ok) {
          const body = (await res.json()) as {
            readonly source?: string;
            readonly kpIndex?: number | null;
            readonly geomagneticScale?: string;
            readonly auroraLikely?: boolean;
            readonly xrayFlareClass?: string | null;
            readonly updatedAtIso?: string | null;
          };
          if (body.source === "noaa-swpc" && (body.kpIndex !== null || body.xrayFlareClass !== null)) {
            setState({
              loading: false,
              unavailable: false,
              kpIndex: body.kpIndex ?? null,
              geomagneticScale: body.geomagneticScale ?? "Quiet",
              auroraLikely: Boolean(body.auroraLikely),
              xrayFlareClass: body.xrayFlareClass ?? null,
              updatedAtIso: body.updatedAtIso ?? null
            });
            return;
          }
        }
        apiCooldownUntilMs = Date.now() + API_COOLDOWN_MS;
      }

      const direct = await fetchDirectNoaaSwpc(signal);
      if (signal.aborted) return;
      setState({
        loading: false,
        unavailable: false,
        ...direct
      });
    } catch {
      if (signal.aborted) return;
      setState((prev) => ({
        ...prev,
        loading: false,
        unavailable: true,
        geomagneticScale: prev.kpIndex !== null ? prev.geomagneticScale : "Offline"
      }));
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    const id = window.setInterval(() => {
      void load(controller.signal);
    }, REFRESH_INTERVAL_MS);
    return () => {
      controller.abort();
      window.clearInterval(id);
    };
  }, [load]);

  return state;
}
