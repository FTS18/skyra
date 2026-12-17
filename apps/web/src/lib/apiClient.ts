const configuredBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? "";
const NORMALIZED_BASE =
  configuredBase.length > 0 && !configuredBase.includes("localhost")
    ? configuredBase.replace(/\/+$/, "")
    : "";

export function apiUrl(path: string): string {
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${NORMALIZED_BASE}${cleanPath}`;
}
