const configuredBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? "";
const NORMALIZED_BASE =
  configuredBase.length > 0 && !configuredBase.includes("localhost")
    ? configuredBase.replace(/\/+$/, "")
    : "";

export type SolveExecutionMode = "online" | "offline";

const CLOUD_URL_STORAGE_KEY = "skyra.cloud_solver_url.v1";
const SOLVER_MODE_STORAGE_KEY = "skyra.solver_mode.v1";

function readStoredCloudUrl(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(CLOUD_URL_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function normalizeCloudApiBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:") return parsed.origin;
    if (
      parsed.protocol === "http:" &&
      (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
    ) {
      return parsed.origin;
    }
    return null;
  } catch {
    return null;
  }
}

export function getCloudApiBaseUrl(): string | null {
  const custom = readStoredCloudUrl();
  if (custom.length > 0) return normalizeCloudApiBaseUrl(custom);
  if (NORMALIZED_BASE.length > 0) return NORMALIZED_BASE;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (import.meta.env.DEV && (host === "localhost" || host === "127.0.0.1")) {
      return "";
    }
  }
  return null;
}

export function getCustomCloudApiUrl(): string | null {
  const custom = readStoredCloudUrl();
  return custom.length > 0 ? normalizeCloudApiBaseUrl(custom) : null;
}

export function setCustomCloudApiUrl(raw: string | null): string | null {
  if (typeof window === "undefined") return null;
  const normalized = raw ? normalizeCloudApiBaseUrl(raw) : null;
  try {
    if (normalized) {
      window.localStorage.setItem(CLOUD_URL_STORAGE_KEY, normalized);
    } else {
      window.localStorage.removeItem(CLOUD_URL_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors in private browsing.
  }
  return normalized;
}

export function hasCloudSolverConfigured(): boolean {
  return getCloudApiBaseUrl() !== null;
}

export function getSolverMode(): SolveExecutionMode {
  if (!hasCloudSolverConfigured()) return "offline";
  if (typeof window === "undefined") return "online";
  try {
    const saved = window.localStorage.getItem(SOLVER_MODE_STORAGE_KEY);
    return saved === "offline" ? "offline" : "online";
  } catch {
    return "online";
  }
}

export function setSolverMode(mode: SolveExecutionMode): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SOLVER_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors cleanly.
  }
}

export function hasRemoteApiBase(): boolean {
  return NORMALIZED_BASE.length > 0;
}

export function shouldUseBackendApi(): boolean {
  if (NORMALIZED_BASE.length > 0) return true;
  if (typeof window === "undefined") return false;
  const cap = (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (cap?.isNativePlatform?.()) return false;
  const host = window.location.hostname;
  return import.meta.env.DEV && (host === "localhost" || host === "127.0.0.1");
}

let sharedBackendCooldownUntilMs = 0;

export function isBackendApiCoolingDown(): boolean {
  return Date.now() < sharedBackendCooldownUntilMs;
}

export function markBackendApiOffline(cooldownMs = 60_000): void {
  sharedBackendCooldownUntilMs = Math.max(sharedBackendCooldownUntilMs, Date.now() + cooldownMs);
}

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${NORMALIZED_BASE}${cleanPath}`;
}
