const configuredBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? "";
const NORMALIZED_BASE =
  configuredBase.length > 0 && !configuredBase.includes("localhost")
    ? configuredBase.replace(/\/+$/, "")
    : "";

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

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${NORMALIZED_BASE}${cleanPath}`;
}
