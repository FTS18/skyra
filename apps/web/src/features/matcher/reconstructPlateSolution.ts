export {
  buildTangentBasisFromRoll,
  reconstructCameraProjectionModel,
  reconstructPlateSolution,
  type PlateSummaryReconstructionInput
} from "@skyra/astro-core";

export function renderFallbackPlateCanvasUrl(width: number, height: number): string {
  const safeW = Math.max(320, Math.min(1280, Math.round(width)));
  const safeH = Math.max(240, Math.min(960, Math.round(height)));
  const canvas = document.createElement("canvas");
  canvas.width = safeW;
  canvas.height = safeH;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#060b16";
    ctx.fillRect(0, 0, safeW, safeH);
  }
  return canvas.toDataURL("image/png");
}
