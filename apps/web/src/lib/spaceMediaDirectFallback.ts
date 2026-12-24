import { REQUEST_TIMEOUT_MS, safeNasaHttps, type ApodPayload, type EpicFrame } from "./spaceMediaTypes.ts";

export { fetchDirectAssetUrls, fetchDirectSearch } from "./spaceMediaDirectLibrary.ts";

function withTimeout(signal?: AbortSignal): AbortSignal {
  return signal
    ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    : AbortSignal.timeout(REQUEST_TIMEOUT_MS);
}

export async function fetchDirectApod(signal?: AbortSignal): Promise<ApodPayload | null> {
  try {
    const res = await fetch("https://api.nasa.gov/planetary/apod?api_key=DEMO_KEY&thumbs=true", {
      signal: withTimeout(signal)
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as Record<string, unknown>;
    const mediaType = raw.media_type === "video" ? "video" : "image";
    const url = safeNasaHttps(raw.url);
    const date = typeof raw.date === "string" ? raw.date : "";
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    if (mediaType !== "image" || !url || !title || !date) return null;
    const copyright = typeof raw.copyright === "string" ? raw.copyright.trim() : "";
    const copyrightFree = copyright.length === 0;
    const compact = date.length === 10 ? `${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}` : "";
    return {
      source: "nasa-apod",
      date,
      title,
      explanation: typeof raw.explanation === "string" ? raw.explanation.slice(0, 800) : "",
      mediaType,
      url,
      hdUrl: copyrightFree ? safeNasaHttps(raw.hdurl) : null,
      credit: copyrightFree ? "NASA APOD (Public Domain)" : `© ${copyright}`,
      copyrightHolder: copyrightFree ? null : copyright,
      copyrightFree,
      sourcePageUrl: compact ? `https://apod.nasa.gov/apod/ap${compact}.html` : "https://apod.nasa.gov/apod/"
    };
  } catch {
    return null;
  }
}

export async function fetchDirectEpicFrames(signal?: AbortSignal): Promise<EpicFrame[]> {
  try {
    const res = await fetch("https://epic.gsfc.nasa.gov/api/natural", { signal: withTimeout(signal) });
    if (!res.ok) return [];
    const rows = (await res.json()) as unknown[];
    if (!Array.isArray(rows)) return [];
    const frames: EpicFrame[] = [];
    for (const row of rows.slice(0, 14)) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const image = typeof r.image === "string" ? r.image.trim() : "";
      const date = typeof r.date === "string" ? r.date.trim() : "";
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
      if (!image || !m) continue;
      const [, y, mo, d] = m;
      if (!y || !mo || !d) continue;
      const c = r.centroid_coordinates as { readonly lat?: number; readonly lon?: number } | undefined;
      const sun = r.sun_j2000_position as { readonly x?: number; readonly y?: number; readonly z?: number } | undefined;
      const moon = r.lunar_j2000_position as { readonly x?: number; readonly y?: number; readonly z?: number } | undefined;
      frames.push({
        id: image,
        date,
        caption: typeof r.caption === "string" ? r.caption : "Full-disk sunlit Earth captured by DSCOVR EPIC.",
        imageUrl: `https://epic.gsfc.nasa.gov/archive/natural/${y}/${mo}/${d}/jpg/${image}.jpg`,
        thumbUrl: `https://epic.gsfc.nasa.gov/archive/natural/${y}/${mo}/${d}/thumbs/${image}.jpg`,
        latDeg: typeof c?.lat === "number" ? c.lat : null,
        lonDeg: typeof c?.lon === "number" ? c.lon : null,
        sunDistanceKm:
          sun && typeof sun.x === "number" && typeof sun.y === "number" && typeof sun.z === "number"
            ? Math.round(Math.hypot(sun.x, sun.y, sun.z))
            : null,
        moonDistanceKm:
          moon && typeof moon.x === "number" && typeof moon.y === "number" && typeof moon.z === "number"
            ? Math.round(Math.hypot(moon.x, moon.y, moon.z))
            : null
      });
    }
    return frames;
  } catch {
    return [];
  }
}
