export const MAX_DISPLAY_WEBP_BYTES = 650 * 1024;
export const MAX_THUMB_WEBP_BYTES = 90 * 1024;

const FORBIDDEN_METADATA_CHUNKS = new Set(["EXIF", "XMP "]);

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
}

function readUint32Le(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) |
      ((bytes[offset + 1] ?? 0) << 8) |
      ((bytes[offset + 2] ?? 0) << 16) |
      ((bytes[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

/**
 * Verifies WebP RIFF magic bytes and walks chunk headers to reject any payload
 * carrying EXIF or XMP metadata (defense-in-depth behind Canvas re-encode).
 * sRGB ICCP color profiles emitted by browser Canvas encoders are permitted.
 */
export function validateCleanWebp(
  bytes: Uint8Array,
  maxBytes: number
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  if (bytes.byteLength < 16) {
    return { ok: false, reason: "Image payload is too small to be a valid WebP." };
  }
  if (bytes.byteLength > maxBytes) {
    return { ok: false, reason: `Image payload exceeds ${String(Math.round(maxBytes / 1024))} KB limit.` };
  }
  if (asciiAt(bytes, 0, 4) !== "RIFF" || asciiAt(bytes, 8, 4) !== "WEBP") {
    return { ok: false, reason: "Only clean WebP images are accepted." };
  }

  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const fourCc = asciiAt(bytes, offset, 4);
    const chunkSize = readUint32Le(bytes, offset + 4);
    if (FORBIDDEN_METADATA_CHUNKS.has(fourCc)) {
      return { ok: false, reason: `Rejected image containing ${fourCc.trim()} metadata chunk.` };
    }
    if (fourCc === "VP8X" && chunkSize >= 1 && offset + 8 < bytes.byteLength) {
      const flags = bytes[offset + 8] ?? 0;
      const hasExifFlag = (flags & 0x08) !== 0;
      const hasXmpFlag = (flags & 0x04) !== 0;
      if (hasExifFlag || hasXmpFlag) {
        return { ok: false, reason: "Rejected image advertising EXIF/XMP metadata flags." };
      }
    }
    const padded = chunkSize + (chunkSize & 1);
    const next = offset + 8 + padded;
    if (next <= offset) break;
    offset = next;
  }

  return { ok: true };
}
