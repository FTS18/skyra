import { useEffect, useState } from "react";

const COUNTED_KEY = "skyra.site_view_counted.v1";
const CACHED_TOTAL_KEY = "skyra.site_view_total.v1";
const CACHE_TTL_MS = 5 * 60_000;
const PUBLIC_API_FALLBACK = "https://skyra-api.dubeyananay.workers.dev";

interface CachedTotal {
  readonly total: number;
  readonly savedAtMs: number;
}

interface ViewsApiResponse {
  readonly available?: boolean;
  readonly total?: number;
}

function resolveViewsApiBase(): string {
  const custom = (import.meta.env.VITE_GALLERY_API_BASE_URL as string | undefined)?.trim();
  if (custom) return custom.replace(/\/+$/, "");
  return PUBLIC_API_FALLBACK;
}

function readCachedTotal(): CachedTotal | null {
  try {
    const raw = window.localStorage.getItem(CACHED_TOTAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedTotal>;
    if (typeof parsed.total !== "number" || typeof parsed.savedAtMs !== "number") return null;
    if (!Number.isFinite(parsed.total) || parsed.total < 0) return null;
    return { total: Math.trunc(parsed.total), savedAtMs: parsed.savedAtMs };
  } catch {
    return null;
  }
}

function writeCachedTotal(total: number): void {
  try {
    window.localStorage.setItem(
      CACHED_TOTAL_KEY,
      JSON.stringify({ total, savedAtMs: Date.now() })
    );
  } catch {
    // Ignore storage errors in private/restricted browsers.
  }
}

// Records at most one POST per browser via localStorage; returning visitors read the edge-cached total.
export function useSiteViews(): number | null {
  const [totalViews, setTotalViews] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    return readCachedTotal()?.total ?? null;
  });

  useEffect(() => {
    const base = resolveViewsApiBase();
    const alreadyCounted = (() => {
      try {
        return window.localStorage.getItem(COUNTED_KEY) === "1";
      } catch {
        return false;
      }
    })();

    const cached = readCachedTotal();
    if (alreadyCounted && cached && Date.now() - cached.savedAtMs < CACHE_TTL_MS) {
      setTotalViews(cached.total);
      return;
    }

    const ctrl = new AbortController();
    const isAborted = (): boolean => ctrl.signal.aborted;
    void (async () => {
      try {
        const res = await fetch(`${base}/api/views`, {
          method: alreadyCounted ? "GET" : "POST",
          signal: ctrl.signal
        });
        if (!res.ok || isAborted()) return;
        const data = (await res.json()) as ViewsApiResponse;
        if (!data.available || typeof data.total !== "number" || !Number.isFinite(data.total)) {
          return;
        }
        const safeTotal = Math.max(0, Math.trunc(data.total));
        if (!alreadyCounted) {
          try {
            window.localStorage.setItem(COUNTED_KEY, "1");
          } catch {
            // Ignore storage errors.
          }
        }
        writeCachedTotal(safeTotal);
        if (!isAborted()) {
          setTotalViews(safeTotal);
        }
      } catch {
        // Offline or blocked; keep any cached value silently.
      }
    })();

    return () => {
      ctrl.abort();
    };
  }, []);

  return totalViews;
}
