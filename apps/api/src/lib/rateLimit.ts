import { timingSafeEqualStr } from "./publishTicket.ts";

export interface RateBucket {
  count: number;
  resetAtMs: number;
}

const MAX_TRACKED_KEYS = 2048;

// Trusts cf-connecting-ip when edgeKey is unset (Worker behind CF) or matches X-Skyra-Edge-Key.
export function getTrustedClientIp(headers: Headers, edgeKey?: string): string {
  if (edgeKey) {
    const supplied = headers.get("x-skyra-edge-key")?.trim() ?? "";
    if (!supplied || !timingSafeEqualStr(supplied, edgeKey)) {
      return "untrusted-origin";
    }
  }
  return (
    headers.get("cf-connecting-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "local"
  );
}

export function consumeRateBucket(
  map: Map<string, RateBucket>,
  key: string,
  limit: number,
  windowMs: number,
  nowMs: number
): boolean {
  if (map.size > MAX_TRACKED_KEYS) {
    for (const [k, v] of map) {
      if (v.resetAtMs <= nowMs) map.delete(k);
    }
    if (map.size > MAX_TRACKED_KEYS) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
  }
  const existing = map.get(key);
  if (!existing || existing.resetAtMs <= nowMs) {
    map.set(key, { count: 1, resetAtMs: nowMs + windowMs });
    return true;
  }
  if (existing.count >= limit) return false;
  existing.count += 1;
  return true;
}
