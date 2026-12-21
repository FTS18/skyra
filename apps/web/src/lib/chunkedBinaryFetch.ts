export interface ChunkedBinaryPart {
  readonly filename: string;
  readonly byteSize: number;
  readonly sha256?: string;
}

export interface ChunkedBinaryManifest {
  readonly version: number;
  readonly filename: string;
  readonly byteSize: number;
  readonly sha256?: string;
  readonly parts: readonly ChunkedBinaryPart[];
}

export function resolveRelativeAssetUrl(filename: string, baseOrManifestUrl: string): string {
  const origin = typeof globalThis.location !== "undefined" ? globalThis.location.href : "http://localhost/";
  const resolvedBase = new URL(baseOrManifestUrl, origin);
  return new URL(filename, resolvedBase).href;
}

function appendVersionQuery(urlStr: string, sha256?: string): string {
  if (!sha256 || sha256.length < 8) return urlStr;
  const u = new URL(urlStr);
  if (!u.searchParams.has("v")) {
    u.searchParams.set("v", sha256.slice(0, 12));
  }
  return u.href;
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string | null> {
  if (!("crypto" in globalThis) || !("subtle" in globalThis.crypto)) return null;
  const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isChunkedManifest(value: unknown): value is ChunkedBinaryManifest {
  if (typeof value !== "object" || value === null) return false;
  const rec = value as Record<string, unknown>;
  if (!Array.isArray(rec.parts) || rec.parts.length === 0) return false;
  return rec.parts.every(
    (p) =>
      typeof p === "object" &&
      p !== null &&
      typeof (p as Record<string, unknown>).filename === "string" &&
      typeof (p as Record<string, unknown>).byteSize === "number"
  );
}

/**
 * Fetches a `.chunks.json` manifest and downloads all binary parts in parallel,
 * reassembling them into a single bit-identical ArrayBuffer.
 */
export async function fetchChunkedBinaryBuffer(
  manifestUrl: string,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  // Always revalidate tiny chunk manifests so rebuilt indices cannot mix with stale immutable parts.
  const res = await fetch(manifestUrl, {
    cache: "no-cache",
    ...(signal ? { signal } : {})
  });
  if (!res.ok) {
    throw new Error(`Chunk manifest fetch failed (${String(res.status)}) for ${manifestUrl}`);
  }
  const parsed: unknown = await res.json();
  if (!isChunkedManifest(parsed)) {
    throw new Error(`Invalid chunk manifest shape at ${manifestUrl}`);
  }
  return fetchAndAssembleParts(manifestUrl, parsed.parts, parsed.byteSize, signal);
}

async function fetchVerifiedPart(
  partUrl: string,
  part: ChunkedBinaryPart,
  signal?: AbortSignal,
  cacheMode?: RequestCache
): Promise<ArrayBuffer> {
  const partRes = await fetch(partUrl, {
    ...(cacheMode ? { cache: cacheMode } : {}),
    ...(signal ? { signal } : {})
  });
  if (!partRes.ok) {
    throw new Error(`Chunk fetch failed (${String(partRes.status)}) for ${part.filename}`);
  }
  const buf = await partRes.arrayBuffer();
  if (part.byteSize > 0 && buf.byteLength !== part.byteSize) {
    throw new Error(
      `Chunk size mismatch for ${part.filename} (${String(buf.byteLength)} vs ${String(part.byteSize)})`
    );
  }
  if (part.sha256) {
    const actual = await computeSha256Hex(buf);
    if (actual && actual !== part.sha256.toLowerCase()) {
      throw new Error(`Chunk checksum mismatch for ${part.filename}`);
    }
  }
  return buf;
}

export async function fetchAndAssembleParts(
  baseOrManifestUrl: string,
  parts: readonly ChunkedBinaryPart[],
  expectedTotalBytes?: number,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const buffers = await Promise.all(
    parts.map(async (part) => {
      const partUrl = appendVersionQuery(
        resolveRelativeAssetUrl(part.filename, baseOrManifestUrl),
        part.sha256
      );
      try {
        return new Uint8Array(await fetchVerifiedPart(partUrl, part, signal));
      } catch (err: unknown) {
        if (signal?.aborted) throw err;
        // Retry once bypassing HTTP cache in case an older immutable entry collided with a rebuilt pack.
        return new Uint8Array(await fetchVerifiedPart(partUrl, part, signal, "reload"));
      }
    })
  );

  let totalBytes = 0;
  for (const b of buffers) totalBytes += b.byteLength;
  if (expectedTotalBytes && expectedTotalBytes > 0 && totalBytes !== expectedTotalBytes) {
    throw new Error(
      `Reassembled size mismatch (${String(totalBytes)} vs expected ${String(expectedTotalBytes)})`
    );
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (let i = 0; i < buffers.length; i += 1) {
    const chunk = buffers[i];
    if (!chunk) continue;
    merged.set(chunk, offset);
    offset += chunk.byteLength;
    buffers[i] = new Uint8Array(0);
  }
  return merged.buffer;
}
