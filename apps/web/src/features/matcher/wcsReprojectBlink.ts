import {
  cameraPixelToEqUnit,
  extractStarsFromRgba,
  projectEqToImagePixel,
  unitCartesianToRaDec,
  type CameraProjectionModel,
  type UnmatchedTransient
} from "@skyra/astro-core";
import { getFirebaseIdToken } from "../../lib/firebaseAuth.ts";
import { resolveGalleryMediaUrl, type GalleryPlateView } from "../../lib/galleryClient.ts";

export interface WcsImageFrame {
  readonly label: string;
  readonly image: HTMLImageElement;
  readonly model: CameraProjectionModel;
}

export interface WcsBlinkReprojection {
  readonly width: number;
  readonly height: number;
  readonly overlapFraction: number;
  readonly overlapPixels: number;
  readonly canvasA: HTMLCanvasElement;
  readonly canvasB: HTMLCanvasElement;
  readonly canvasDiff: HTMLCanvasElement;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function drawResampledCanvas(
  img: HTMLImageElement,
  targetW: number,
  targetH: number
): { readonly canvas: HTMLCanvasElement; readonly data: Uint8ClampedArray } {
  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("2D canvas context unavailable for WCS blink.");
  }
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  return { canvas, data: imgData.data };
}

function sampleBilinearRgba(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  x: number,
  y: number
): readonly [number, number, number] | null {
  if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return null;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i00 = (y0 * w + x0) * 4;
  const i10 = i00 + 4;
  const i01 = i00 + w * 4;
  const i11 = i01 + 4;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  const r = (src[i00] ?? 0) * w00 + (src[i10] ?? 0) * w10 + (src[i01] ?? 0) * w01 + (src[i11] ?? 0) * w11;
  const g =
    (src[i00 + 1] ?? 0) * w00 +
    (src[i10 + 1] ?? 0) * w10 +
    (src[i01 + 1] ?? 0) * w01 +
    (src[i11 + 1] ?? 0) * w11;
  const b =
    (src[i00 + 2] ?? 0) * w00 +
    (src[i10 + 2] ?? 0) * w10 +
    (src[i01 + 2] ?? 0) * w01 +
    (src[i11 + 2] ?? 0) * w11;
  return [r, g, b];
}

/**
 * Warps Frame B into Frame A's solved sky projection so visual flickering compares
 * exact RA/Dec coordinates despite differing camera focal length, roll, or parity.
 */
export function buildWcsAlignedBlinkPair(
  frameA: WcsImageFrame,
  frameB: WcsImageFrame,
  maxPreviewWidth = 840
): WcsBlinkReprojection {
  const aspectA = frameA.model.height / Math.max(1, frameA.model.width);
  const outW = Math.max(160, Math.min(maxPreviewWidth, Math.round(frameA.model.width)));
  const outH = Math.max(120, Math.round(outW * aspectA));

  const sampledA = drawResampledCanvas(frameA.image, outW, outH);

  const srcBW = Math.max(160, Math.min(1200, frameB.image.naturalWidth || frameB.model.width));
  const srcBH = Math.max(120, Math.round((srcBW * (frameB.image.naturalHeight || frameB.model.height)) / Math.max(1, frameB.image.naturalWidth || frameB.model.width)));
  const sampledB = drawResampledCanvas(frameB.image, srcBW, srcBH);

  const canvasB = document.createElement("canvas");
  canvasB.width = outW;
  canvasB.height = outH;
  const ctxB = canvasB.getContext("2d");

  const canvasDiff = document.createElement("canvas");
  canvasDiff.width = outW;
  canvasDiff.height = outH;
  const ctxDiff = canvasDiff.getContext("2d");

  if (!ctxB || !ctxDiff) {
    throw new Error("2D canvas context unavailable for WCS reprojection.");
  }

  const outBImg = ctxB.createImageData(outW, outH);
  const outDiffImg = ctxDiff.createImageData(outW, outH);
  const outB = outBImg.data;
  const outDiff = outDiffImg.data;

  const scaleToFullAX = frameA.model.width / outW;
  const scaleToFullAY = frameA.model.height / outH;
  const scaleFromFullBX = srcBW / Math.max(1, frameB.model.width);
  const scaleFromFullBY = srcBH / Math.max(1, frameB.model.height);

  let overlapPixels = 0;

  for (let py = 0; py < outH; py += 1) {
    const fullAy = (py + 0.5) * scaleToFullAY;
    for (let px = 0; px < outW; px += 1) {
      const fullAx = (px + 0.5) * scaleToFullAX;
      const idx = (py * outW + px) * 4;
      const ar = sampledA.data[idx] ?? 0;
      const ag = sampledA.data[idx + 1] ?? 0;
      const ab = sampledA.data[idx + 2] ?? 0;

      const eq = cameraPixelToEqUnit(frameA.model, fullAx, fullAy);
      const projB = projectEqToImagePixel(eq, frameB.model);
      const bx = projB.inFront ? projB.x * scaleFromFullBX : -1;
      const by = projB.inFront ? projB.y * scaleFromFullBY : -1;
      const rgbB = projB.inFront ? sampleBilinearRgba(sampledB.data, srcBW, srcBH, bx, by) : null;

      if (!rgbB) {
        outB[idx] = 10;
        outB[idx + 1] = 16;
        outB[idx + 2] = 30;
        outB[idx + 3] = 255;
        // Tint uncovered pixels faintly blue-slate so users know edge mismatch != transient.
        outDiff[idx] = clampByte(ar * 0.16);
        outDiff[idx + 1] = clampByte(ag * 0.18);
        outDiff[idx + 2] = clampByte(ab * 0.25 + 12);
        outDiff[idx + 3] = 255;
        continue;
      }

      overlapPixels += 1;
      const [br, bg, bb] = rgbB;
      outB[idx] = clampByte(br);
      outB[idx + 1] = clampByte(bg);
      outB[idx + 2] = clampByte(bb);
      outB[idx + 3] = 255;

      const lumA = 0.299 * ar + 0.587 * ag + 0.114 * ab;
      const lumB = 0.299 * br + 0.587 * bg + 0.114 * bb;
      const delta = lumA - lumB;
      const absDelta = Math.min(255, Math.abs(delta) * 2.2);
      // Warm amber where A is brighter; cyan where B is brighter.
      if (delta >= 0) {
        outDiff[idx] = clampByte(absDelta);
        outDiff[idx + 1] = clampByte(absDelta * 0.72);
        outDiff[idx + 2] = clampByte(absDelta * 0.18);
      } else {
        outDiff[idx] = clampByte(absDelta * 0.18);
        outDiff[idx + 1] = clampByte(absDelta * 0.78);
        outDiff[idx + 2] = clampByte(absDelta);
      }
      outDiff[idx + 3] = 255;
    }
  }

  ctxB.putImageData(outBImg, 0, 0);
  ctxDiff.putImageData(outDiffImg, 0, 0);

  return {
    width: outW,
    height: outH,
    overlapFraction: overlapPixels / Math.max(1, outW * outH),
    overlapPixels,
    canvasA: sampledA.canvas,
    canvasB,
    canvasDiff
  };
}

export async function loadImageFromUrl(
  url: string,
  headers: Record<string, string> = {},
  signal?: AbortSignal
): Promise<{ readonly image: HTMLImageElement; readonly revoke: () => void }> {
  if (url.startsWith("data:") || url.startsWith("blob:")) {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => {
        resolve(el);
      };
      el.onerror = () => {
        reject(new Error("Could not decode local history image."));
      };
      el.src = url;
    });
    return { image, revoke: () => {} };
  }
  const res = await fetch(url, {
    headers,
    signal: signal ?? AbortSignal.timeout(20_000)
  });
  if (!res.ok) {
    throw new Error(`Could not fetch archive image (${String(res.status)}).`);
  }
  const objUrl = URL.createObjectURL(await res.blob());
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => {
      resolve(el);
    };
    el.onerror = () => {
      reject(new Error("Could not decode archive plate image."));
    };
    el.src = objUrl;
  }).catch((err: unknown) => {
    URL.revokeObjectURL(objUrl);
    throw err;
  });

  return {
    image,
    revoke: () => {
      URL.revokeObjectURL(objUrl);
    }
  };
}

export function extractFallbackTransientsFromCanvas(
  canvas: HTMLCanvasElement,
  model: CameraProjectionModel,
  maxStars = 180
): readonly UnmatchedTransient[] {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 16) return [];
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const extracted = extractStarsFromRgba(data, canvas.width, canvas.height, {
    channelMode: "auto",
    autoMaskHorizon: false
  });
  const sx = model.width / canvas.width;
  const sy = model.height / canvas.height;
  return extracted.stars.slice(0, maxStars).map((star) => {
    const unit = cameraPixelToEqUnit(model, star.x * sx, star.y * sy);
    const eq = unitCartesianToRaDec(unit);
    return {
      x: star.x * sx,
      y: star.y * sy,
      raHours: eq.raHours,
      decDeg: eq.decDeg,
      snr: star.snr,
      flux: star.flux
    };
  });
}

/**
 * Fetches an external/gallery plate image as an untainted same-origin blob URL element.
 */
export async function loadGalleryPlateImage(
  plate: GalleryPlateView,
  signal?: AbortSignal
): Promise<{ readonly image: HTMLImageElement; readonly revoke: () => void }> {
  const mediaUrl = resolveGalleryMediaUrl(plate.displayUrl);
  const headers: Record<string, string> = {};
  if (plate.visibility === "private") {
    const token = await getFirebaseIdToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
  }
  return loadImageFromUrl(mediaUrl, headers, signal);
}
