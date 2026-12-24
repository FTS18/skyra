export interface EncodedGalleryAssets {
  readonly displayBlob: Blob;
  readonly thumbBlob: Blob;
  readonly displayBase64: string;
  readonly thumbBase64: string;
  readonly displayBytes: number;
  readonly thumbBytes: number;
  readonly displaySha256: string;
}

const MAX_DISPLAY_DIM = 1600;
const MAX_THUMB_DIM = 480;
const DISPLAY_QUALITY = 0.82;
const THUMB_QUALITY = 0.76;

const STRIPPABLE_METADATA_CHUNKS = new Set(["EXIF", "XMP ", "ICCP"]);

function stripWebpMetadataChunks(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  if (bytes.byteLength < 16) return bytes;
  const tag = (off: number) =>
    String.fromCharCode(bytes[off] ?? 0, bytes[off + 1] ?? 0, bytes[off + 2] ?? 0, bytes[off + 3] ?? 0);
  if (tag(0) !== "RIFF" || tag(8) !== "WEBP") return bytes;

  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const fourCc = tag(offset);
    const size =
      ((bytes[offset + 4] ?? 0) |
        ((bytes[offset + 5] ?? 0) << 8) |
        ((bytes[offset + 6] ?? 0) << 16) |
        ((bytes[offset + 7] ?? 0) << 24)) >>>
      0;
    const padded = size + (size & 1);
    const next = offset + 8 + padded;
    if (next <= offset || next > bytes.byteLength) return bytes;
    if (!STRIPPABLE_METADATA_CHUNKS.has(fourCc)) {
      const slice = bytes.slice(offset, next);
      // Clear ICCP (0x20), EXIF (0x08), and XMP (0x04) feature flags in VP8X header.
      if (fourCc === "VP8X" && size >= 1) {
        slice[8] = (slice[8] ?? 0) & ~0x2c;
      }
      chunks.push(slice);
    }
    offset = next;
  }

  let totalLen = 12;
  for (const ch of chunks) totalLen += ch.byteLength;
  const out = new Uint8Array(new ArrayBuffer(totalLen));
  out.set(bytes.subarray(0, 12), 0);
  new DataView(out.buffer).setUint32(4, totalLen - 8, true);
  let writeAt = 12;
  for (const ch of chunks) {
    out.set(ch, writeAt);
    writeAt += ch.byteLength;
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Re-encodes a local photo or rendered preview to compact WebP display + thumbnail variants
 * via Canvas so all EXIF, GPS, MakerNote, XMP, and ICCP chunks are stripped before upload.
 */
export async function encodeGalleryWebpAssets(
  source: HTMLImageElement | Blob
): Promise<EncodedGalleryAssets> {
  const bitmap =
    source instanceof Blob
      ? await createImageBitmap(source, { imageOrientation: "from-image" })
      : await createImageBitmap(source);

  const renderVariant = async (maxDim: number, quality: number): Promise<Uint8Array<ArrayBuffer>> => {
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/webp", quality);
    });
    if (!blob) throw new Error("WebP encoding is not supported in this browser.");
    return stripWebpMetadataChunks(new Uint8Array(await blob.arrayBuffer()));
  };

  try {
    const [displayBytesArr, thumbBytesArr] = await Promise.all([
      renderVariant(MAX_DISPLAY_DIM, DISPLAY_QUALITY),
      renderVariant(MAX_THUMB_DIM, THUMB_QUALITY)
    ]);
    const digest = await crypto.subtle.digest("SHA-256", displayBytesArr);
    const displaySha256 = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const displayBlob = new Blob([displayBytesArr], { type: "image/webp" });
    const thumbBlob = new Blob([thumbBytesArr], { type: "image/webp" });
    return {
      displayBlob,
      thumbBlob,
      displayBase64: bytesToBase64(displayBytesArr),
      thumbBase64: bytesToBase64(thumbBytesArr),
      displayBytes: displayBytesArr.byteLength,
      thumbBytes: thumbBytesArr.byteLength,
      displaySha256
    };
  } finally {
    bitmap.close();
  }
}
