import type { ObserverLocation } from "@skyra/astro-core";
import { useEffect, useState } from "react";
import { apiUrl } from "../lib/apiClient.ts";

export interface SeeingHour {
  readonly timeIso: string;
  readonly cloudCoverPct: number;
  readonly lowCloudPct: number;
  readonly visibilityKm: number;
  readonly windKmH: number;
}

export interface AstroWeatherState {
  readonly loading: boolean;
  readonly hours: readonly SeeingHour[];
  readonly unavailable: boolean;
}

interface ApiWeatherResponse {
  readonly source?: string;
  readonly hours?: readonly SeeingHour[];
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

const weatherCache = new Map<string, readonly SeeingHour[]>();
let weatherProxyRetryAfterMs = 0;

async function fetchDirectOpenMeteo(
  observer: ObserverLocation,
  signal: AbortSignal
): Promise<readonly SeeingHour[]> {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${observer.latitudeDeg.toFixed(3)}` +
    `&longitude=${observer.longitudeDeg.toFixed(3)}` +
    "&hourly=cloud_cover,cloud_cover_low,visibility,wind_speed_10m&forecast_days=1&timezone=UTC";
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as RawOpenMeteoResponse;
  const times = data.hourly?.time ?? [];
  const clouds = data.hourly?.cloud_cover ?? [];
  const lowClouds = data.hourly?.cloud_cover_low ?? [];
  const visibility = data.hourly?.visibility ?? [];
  const wind = data.hourly?.wind_speed_10m ?? [];

  const hours: SeeingHour[] = [];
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
  return hours;
}

export function useAstroWeather(
  observer: ObserverLocation,
  enabled: boolean
): AstroWeatherState {
  const cacheKey = `${observer.latitudeDeg.toFixed(1)}_${observer.longitudeDeg.toFixed(1)}`;
  const cached = weatherCache.get(cacheKey);
  const [state, setState] = useState<AstroWeatherState>({
    loading: false,
    hours: cached ?? [],
    unavailable: false
  });

  useEffect(() => {
    if (!enabled) return;
    const hit = weatherCache.get(cacheKey);
    if (hit) {
      setState({ loading: false, hours: hit, unavailable: hit.length === 0 });
      return;
    }

    const controller = new AbortController();
    setState({ loading: true, hours: [], unavailable: false });

    const run = async () => {
      if (Date.now() >= weatherProxyRetryAfterMs) {
        try {
          const res = await fetch(
            apiUrl(`/api/weather?lat=${observer.latitudeDeg.toFixed(3)}&lon=${observer.longitudeDeg.toFixed(3)}`),
            { signal: controller.signal }
          );
          if (res.ok) {
            const payload = (await res.json()) as ApiWeatherResponse;
            const list = Array.isArray(payload.hours) ? payload.hours : [];
            if (list.length > 0) {
              weatherCache.set(cacheKey, list);
              if (!controller.signal.aborted) {
                setState({ loading: false, hours: list, unavailable: false });
              }
              return;
            }
          } else if (res.status >= 500) {
            weatherProxyRetryAfterMs = Date.now() + 60_000;
          }
        } catch {
          weatherProxyRetryAfterMs = Date.now() + 60_000;
        }
      }

      try {
        const direct = await fetchDirectOpenMeteo(observer, controller.signal);
        if (controller.signal.aborted) return;
        weatherCache.set(cacheKey, direct);
        setState({ loading: false, hours: direct, unavailable: direct.length === 0 });
      } catch {
        if (!controller.signal.aborted) {
          setState({ loading: false, hours: [], unavailable: true });
        }
      }
    };

    void run();
    return () => {
      controller.abort();
    };
  }, [cacheKey, enabled, observer.latitudeDeg, observer.longitudeDeg]);

  return state;
}
