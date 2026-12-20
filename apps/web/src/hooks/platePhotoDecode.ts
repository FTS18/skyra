import {
  isFitsBuffer,
  parseFitsBuffer,
  parsePhotoExifMetadata,
  type ExifPhotoMetadata
} from "@skyra/astro-core";

export interface DecodedPhotoBuffer {
  readonly width: number;
  readonly height: number;
  readonly naturalMaxDim: number;
  readonly rgbaCopy: Uint8ClampedArray;
  readonly linearLumCopy: Float32Array | null;
  readonly previewUrl: string;
  readonly isObjectUrl: boolean;
  readonly imageElement: HTMLImageElement;
  readonly exif: ExifPhotoMetadata | null;
  readonly photoName: string;
  readonly isFits: boolean;
  readonly rawSource: File | string;
}

export const DEFAULT_DECODE_DIMENSION_PX = 1280;
export const HIGH_RES_DECODE_DIMENSION_PX = 2048;

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve(img);
    };
    img.onerror = () => {
      reject(new Error("Could not decode the selected image file."));
    };
    img.src = src;
  });
}

function downsampleLinearLum(
  src: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): Float32Array {
  if (srcW === dstW && srcH === dstH) return src.slice();
  const out = new Float32Array(dstW * dstH);
  const scaleX = srcW / dstW;
  const scaleY = srcH / dstH;
  for (let y = 0; y < dstH; y += 1) {
    const y0 = Math.floor(y * scaleY);
    const y1 = Math.min(srcH, Math.max(y0 + 1, Math.ceil((y + 1) * scaleY)));
    for (let x = 0; x < dstW; x += 1) {
      const x0 = Math.floor(x * scaleX);
      const x1 = Math.min(srcW, Math.max(x0 + 1, Math.ceil((x + 1) * scaleX)));
      let sum = 0;
      let count = 0;
      for (let sy = y0; sy < y1; sy += 1) {
        const row = sy * srcW;
        for (let sx = x0; sx < x1; sx += 1) {
          sum += src[row + sx] ?? 0;
          count += 1;
        }
      }
      out[y * dstW + x] = count > 0 ? sum / count : 0;
    }
  }
  return out;
}

function fitsNameMatch(file: File): boolean {
  return /\.(fits?|fts)$/i.test(file.name);
}

async function decodeFitsSource(
  file: File,
  rawBytes: ArrayBuffer,
  label: string | undefined,
  maxDimPx: number
): Promise<DecodedPhotoBuffer> {
  const parsed = parseFitsBuffer(rawBytes);
  const fullCanvas = document.createElement("canvas");
  fullCanvas.width = parsed.width;
  fullCanvas.height = parsed.height;
  const fullCtx = fullCanvas.getContext("2d", { willReadFrequently: true });
  if (!fullCtx) {
    throw new Error("2D canvas pixel extraction is unavailable in this browser.");
  }
  const imgData = fullCtx.createImageData(parsed.width, parsed.height);
  imgData.data.set(parsed.previewRgba);
  fullCtx.putImageData(imgData, 0, 0);

  const previewUrl = fullCanvas.toDataURL("image/png");
  const img = await loadImageElement(previewUrl);
  const natMax = Math.max(parsed.width, parsed.height);
  const scale = natMax > maxDimPx ? maxDimPx / natMax : 1;
  const width = Math.max(16, Math.round(parsed.width * scale));
  const height = Math.max(16, Math.round(parsed.height * scale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = width;
  workCanvas.height = height;
  const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });
  if (!workCtx) {
    throw new Error("2D canvas pixel extraction is unavailable in this browser.");
  }
  workCtx.drawImage(fullCanvas, 0, 0, width, height);
  const scaledRgba = workCtx.getImageData(0, 0, width, height).data;
  const linearLumCopy = downsampleLinearLum(
    parsed.linearLum,
    parsed.width,
    parsed.height,
    width,
    height
  );

  return {
    width,
    height,
    naturalMaxDim: natMax,
    rgbaCopy: new Uint8ClampedArray(scaledRgba),
    linearLumCopy,
    previewUrl,
    isObjectUrl: false,
    imageElement: img,
    exif: parsed.exif,
    photoName: label ?? file.name,
    isFits: true,
    rawSource: file
  };
}

export async function decodeSourcePhoto(
  source: File | string,
  label?: string,
  maxDimPx = DEFAULT_DECODE_DIMENSION_PX
): Promise<DecodedPhotoBuffer> {
  if (typeof source !== "string") {
    let rawBytes: ArrayBuffer | null = null;
    try {
      rawBytes = await source.arrayBuffer();
    } catch {
      rawBytes = null;
    }
    if (rawBytes && (fitsNameMatch(source) || isFitsBuffer(rawBytes))) {
      return decodeFitsSource(source, rawBytes, label, maxDimPx);
    }

    const previewUrl = URL.createObjectURL(source);
    let img: HTMLImageElement;
    try {
      img = await loadImageElement(previewUrl);
    } catch (err) {
      URL.revokeObjectURL(previewUrl);
      throw err;
    }
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW < 16 || natH < 16) {
      URL.revokeObjectURL(previewUrl);
      throw new Error("Image dimensions are too small for star detection.");
    }

    const maxSide = Math.max(natW, natH);
    const scale = maxSide > maxDimPx ? maxDimPx / maxSide : 1;
    const width = Math.max(16, Math.round(natW * scale));
    const height = Math.max(16, Math.round(natH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      URL.revokeObjectURL(previewUrl);
      throw new Error("2D canvas pixel extraction is unavailable in this browser.");
    }
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const exif = rawBytes ? parsePhotoExifMetadata(rawBytes, width, height) : null;

    return {
      width,
      height,
      naturalMaxDim: maxSide,
      rgbaCopy: new Uint8ClampedArray(imageData.data),
      linearLumCopy: null,
      previewUrl,
      isObjectUrl: true,
      imageElement: img,
      exif,
      photoName: label ?? source.name,
      isFits: false,
      rawSource: source
    };
  }

  const img = await loadImageElement(source);
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  if (natW < 16 || natH < 16) {
    throw new Error("Image dimensions are too small for star detection.");
  }

  const maxSide = Math.max(natW, natH);
  const scale = maxSide > maxDimPx ? maxDimPx / maxSide : 1;
  const width = Math.max(16, Math.round(natW * scale));
  const height = Math.max(16, Math.round(natH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("2D canvas pixel extraction is unavailable in this browser.");
  }
  ctx.drawImage(img, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);

  return {
    width,
    height,
    naturalMaxDim: maxSide,
    rgbaCopy: new Uint8ClampedArray(imageData.data),
    linearLumCopy: null,
    previewUrl: source,
    isObjectUrl: false,
    imageElement: img,
    exif: null,
    photoName: label ?? "Skyra Sky Snapshot",
    isFits: false,
    rawSource: source
  };
}
