import type {
  DetectedStarBlob,
  ExtraReferenceBody,
  PlateFovHintSource,
  PlateParityMode,
  PlateSolveOutcome
} from "@skyra/astro-core";
import type { PlateIndexSource } from "../workers/plateSolverProtocol.ts";
import { getCloudApiBaseUrl } from "./apiClient.ts";

export interface CloudSolverStatusResponse {
  readonly available: boolean;
  readonly wasmActive?: boolean;
  readonly queuedCount?: number;
  readonly heapUsedMb?: number;
  readonly cachedSmallPacks?: readonly string[];
  readonly residentHeavyPacks?: readonly string[];
  readonly diskPacks?: readonly string[];
  readonly enabledPacks?: readonly string[];
}

export interface CloudSolveRequestParams {
  readonly width: number;
  readonly height: number;
  readonly stars: readonly DetectedStarBlob[];
  readonly hintedVerticalFovDeg: number | null;
  readonly fovHintSource: PlateFovHintSource;
  readonly parityMode: PlateParityMode;
  readonly useDeepIndex?: boolean;
  readonly deepSearch?: boolean;
  readonly preferCloudPacksOnly?: boolean;
  readonly imageSha256?: string;
  readonly extraReferenceBodies?: readonly ExtraReferenceBody[];
  readonly signal?: AbortSignal;
  readonly onColdStartRetry?: () => void;
}

export interface CloudSolveResult {
  readonly ok: boolean;
  readonly solvedOn: "cloud";
  readonly payloadBytes: number;
  readonly elapsedMs: number;
  readonly indexSource?: PlateIndexSource;
  readonly indexQuadCount?: number;
  readonly indexStarCount?: number;
  readonly attemptedPacksCount?: number;
  readonly bestNearMissSource?: PlateIndexSource | null;
  readonly bestNearMissScore?: number | null;
  readonly publishTicket?: string;
  readonly outcome: PlateSolveOutcome;
}

const CLOUD_SOLVE_TIMEOUT_MS = 95_000;
const CLOUD_DEEP_SOLVE_TIMEOUT_MS = 120_000;
const CLOUD_STATUS_TIMEOUT_MS = 6_000;
const CLOUD_PREWARM_TIMEOUT_MS = 15_000;
const CLOUD_PREWARM_COOLDOWN_MS = 90_000;
const MAX_UPLOADED_STARS = 960;

let lastPrewarmAtMs = 0;

function resolveEndpoint(base: string, route: string): string {
  return base.length > 0 ? `${base}${route}` : route;
}

/**
 * Fires a throttled, non-blocking /health ping when opening the solver in Online mode
 * so a scaled-to-zero Azure container wakes up while the user picks a photo.
 */
export function prewarmCloudSolver(): void {
  const base = getCloudApiBaseUrl();
  if (base === null) return;
  if (typeof navigator !== "undefined" && !navigator.onLine) return;
  const now = Date.now();
  if (now - lastPrewarmAtMs < CLOUD_PREWARM_COOLDOWN_MS) return;
  lastPrewarmAtMs = now;
  void fetch(resolveEndpoint(base, "/health"), {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(CLOUD_PREWARM_TIMEOUT_MS)
  }).catch(() => undefined);
}

export async function fetchCloudSolverStatus(
  baseOverride?: string | null,
  signal?: AbortSignal
): Promise<CloudSolverStatusResponse | null> {
  const base = baseOverride !== undefined ? baseOverride : getCloudApiBaseUrl();
  if (base === null) return null;
  try {
    const res = await fetch(resolveEndpoint(base, "/api/solve-sources/status"), {
      signal: signal ?? AbortSignal.timeout(CLOUD_STATUS_TIMEOUT_MS)
    });
    if (!res.ok) return null;
    const parsed: unknown = await res.json();
    if (typeof parsed !== "object" || parsed === null || !("available" in parsed)) return null;
    return parsed as CloudSolverStatusResponse;
  } catch {
    return null;
  }
}

export async function requestCloudPlateSolve(params: CloudSolveRequestParams): Promise<CloudSolveResult> {
  const base = getCloudApiBaseUrl();
  if (base === null) {
    throw new Error("No Cloud Solver endpoint configured.");
  }
  const trimmedStars = params.stars.slice(0, MAX_UPLOADED_STARS).map((s) => ({
    x: Number(s.x.toFixed(2)),
    y: Number(s.y.toFixed(2)),
    peak: Number(s.peak.toFixed(1)),
    flux: Number(s.flux.toFixed(1)),
    fwhmPx: Number(s.fwhmPx.toFixed(2)),
    eccentricity: Number(s.eccentricity.toFixed(3)),
    snr: Number(s.snr.toFixed(1)),
    trailAngleRad: Number(s.trailAngleRad.toFixed(3)),
    areaPx: Math.max(1, Math.round(s.areaPx))
  }));
  const body = JSON.stringify({
    width: params.width,
    height: params.height,
    stars: trimmedStars,
    hintedVerticalFovDeg: params.hintedVerticalFovDeg,
    fovHintSource: params.fovHintSource,
    parityMode: params.parityMode,
    ...(params.useDeepIndex !== undefined ? { useDeepIndex: params.useDeepIndex } : {}),
    ...(params.deepSearch !== undefined ? { deepSearch: params.deepSearch } : {}),
    ...(params.preferCloudPacksOnly !== undefined ? { preferCloudPacksOnly: params.preferCloudPacksOnly } : {}),
    ...(params.imageSha256 ? { imageSha256: params.imageSha256 } : {}),
    ...(params.extraReferenceBodies && params.extraReferenceBodies.length > 0
      ? { extraReferenceBodies: params.extraReferenceBodies }
      : {})
  });
  const payloadBytes = new TextEncoder().encode(body).byteLength;
  const timeoutMs = params.deepSearch ? CLOUD_DEEP_SOLVE_TIMEOUT_MS : CLOUD_SOLVE_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = params.signal ? AbortSignal.any([params.signal, timeoutSignal]) : timeoutSignal;

  const res = await fetch(resolveEndpoint(base, "/api/solve-sources"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    signal
  });
  let finalRes = res;
  if ((finalRes.status === 502 || finalRes.status === 503) && !signal.aborted) {
    params.onColdStartRetry?.();
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, 3_000);
      signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          reject(new DOMException("Aborted", "AbortError"));
        },
        { once: true }
      );
    });
    finalRes = await fetch(resolveEndpoint(base, "/api/solve-sources"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      signal
    });
  }
  if (!finalRes.ok) {
    let errText = `Cloud solve failed (${String(finalRes.status)})`;
    try {
      const errBody = (await finalRes.json()) as { readonly error?: string };
      if (errBody.error) errText = errBody.error;
    } catch {
      // Preserve HTTP status fallback message.
    }
    throw new Error(errText);
  }

  const parsed = (await finalRes.json()) as Omit<CloudSolveResult, "payloadBytes">;
  return {
    ...parsed,
    payloadBytes
  };
}
