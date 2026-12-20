export interface EncodedGalleryAssets {
  readonly displayBlob: Blob;
  readonly thumbBlob: Blob;
  readonly displayBase64: string;
  readonly thumbBase64: string;
  readonly displayBytes: number;
  readonly thumbBytes: number;
}

const MAX_DISPLAY_DIM = 1600;
const MAX_THUMB_DIM = 480;
const DISPLAY_QUALITY = 0.82;
const THUMB_QUALITY = 0.76;

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Re-encodes a local photo or rendered preview to compact WebP display + thumbnail variants
 * via Canvas so all EXIF, GPS, MakerNote, and XMP metadata are stripped before upload.
 */
export async function encodeGalleryWebpAssets(
  source: HTMLImageElement | Blob
): Promise<EncodedGalleryAssets> {
  const bitmap =
    source instanceof Blob
      ? await createImageBitmap(source, { imageOrientation: "from-image" })
      : await createImageBitmap(source);

  const renderVariant = async (maxDim: number, quality: number): Promise<Blob> => {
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
    return blob;
  };

  try {
    const [displayBlob, thumbBlob] = await Promise.all([
      renderVariant(MAX_DISPLAY_DIM, DISPLAY_QUALITY),
      renderVariant(MAX_THUMB_DIM, THUMB_QUALITY)
    ]);
    const [displayBase64, thumbBase64] = await Promise.all([
      blobToBase64(displayBlob),
      blobToBase64(thumbBlob)
    ]);
    return {
      displayBlob,
      thumbBlob,
      displayBase64,
      thumbBase64,
      displayBytes: displayBlob.size,
      thumbBytes: thumbBlob.size
    };
  } finally {
    bitmap.close();
  }
}
