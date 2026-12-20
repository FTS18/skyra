import {
  computeOrientationUpLabel,
  computePixelScaleArcsec,
  type PhotoOverlayAnnotations,
  type PlateSolveSolution,
  type StarExtractionResult
} from "@skyra/astro-core";
import {
  drawPhotoAnnotations,
  type AnnotationLayerVisibility
} from "./drawPhotoAnnotations.ts";
import { formatDecDms, formatRaHms } from "./matcherUtils.ts";

const MAX_EXPORT_WIDTH_PX = 1600;
const FOOTER_HEIGHT_PX = 36;

export function exportAnnotatedPng(
  image: HTMLImageElement | null,
  photoName: string,
  photoW: number,
  photoH: number,
  extraction: StarExtractionResult | null,
  solution: PlateSolveSolution,
  annotations: PhotoOverlayAnnotations | null,
  layers: AnnotationLayerVisibility,
  horizonMaskBottomPct: number
): boolean {
  if (!image || photoW <= 0 || photoH <= 0) return false;
  const scale = Math.min(1, MAX_EXPORT_WIDTH_PX / Math.max(1, photoW));
  const outW = Math.max(320, Math.round(photoW * scale));
  const outH = Math.max(200, Math.round(photoH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH + FOOTER_HEIGHT_PX;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;

  ctx.fillStyle = "#060b16";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, outW, outH);

  // Render overlays on a separate layer so clearRect never wipes the underlying photograph.
  const overlayCanvas = document.createElement("canvas");
  overlayCanvas.width = outW;
  overlayCanvas.height = outH;
  const oCtx = overlayCanvas.getContext("2d");
  if (oCtx) {
    drawPhotoAnnotations(
      oCtx,
      outW,
      outH,
      photoW,
      photoH,
      extraction,
      solution,
      annotations,
      layers,
      null,
      { horizonMaskBottomPct }
    );
    ctx.drawImage(overlayCanvas, 0, 0);
  }

  ctx.fillStyle = "rgba(7, 12, 24, 0.94)";
  ctx.fillRect(0, outH, outW, FOOTER_HEIGHT_PX);
  ctx.fillStyle = "#e2e8f0";
  ctx.font = '500 12px "Inter", system-ui, sans-serif';
  ctx.textBaseline = "middle";
  const arcsecPx = computePixelScaleArcsec(solution);
  const upLabel = computeOrientationUpLabel(solution);
  const summary =
    `${photoName}  ·  ${formatRaHms(solution.centerRaHours)} ${formatDecDms(solution.centerDecDeg)}` +
    `  ·  ${solution.fovWidthDeg.toFixed(1)}°×${solution.fovHeightDeg.toFixed(1)}°` +
    `  ·  ${arcsecPx.toFixed(1)}"/px  ·  ${upLabel}  ·  RMS ${solution.residualRmsPx.toFixed(1)}px`;
  ctx.fillText(summary, 12, outH + FOOTER_HEIGHT_PX * 0.5, outW - 24);

  const stem = photoName.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "_") || "skyra-solve";
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${stem}.annotated.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1500);
  }, "image/png");
  return true;
}
