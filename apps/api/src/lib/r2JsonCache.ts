import type { R2BucketLike } from "./d1GalleryStore.ts";

interface R2CacheEnvelope<T> {
  readonly expiresAtMs: number;
  readonly data: T;
}

export async function readR2JsonCache<T>(
  bucket: R2BucketLike | null | undefined,
  key: string
): Promise<T | null> {
  if (!bucket) return null;
  try {
    const obj = await bucket.get(key);
    if (!obj) return null;
    const text = new TextDecoder().decode(await obj.arrayBuffer());
    const parsed = JSON.parse(text) as R2CacheEnvelope<T>;
    if (typeof parsed.expiresAtMs !== "number" || Date.now() >= parsed.expiresAtMs) return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

export async function writeR2JsonCache(
  bucket: R2BucketLike | null | undefined,
  key: string,
  data: unknown,
  ttlMs: number
): Promise<void> {
  if (!bucket) return;
  try {
    const body = new TextEncoder().encode(
      JSON.stringify({ expiresAtMs: Date.now() + ttlMs, data } satisfies R2CacheEnvelope<unknown>)
    );
    await bucket.put(key, body, {
      httpMetadata: {
        contentType: "application/json",
        cacheControl: `public, max-age=${String(Math.floor(ttlMs / 1000))}`
      }
    });
  } catch {
    // R2 cache writes are best-effort so upstream responses still succeed.
  }
}
