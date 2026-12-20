import { raDecToUnitCartesian } from "../catalogs/spatialGrid.ts";
import {
  fitCameraModelFromMatches,
  projectEqToImagePixel,
  type PixelSkyMatch
} from "./quaternionSolver.ts";
import type { PlateSolveSolution, StarExtractionResult } from "./types.ts";

export interface ResidualVector {
  readonly px: number;
  readonly py: number;
  readonly dx: number;
  readonly dy: number;
  readonly tanDx: number;
  readonly tanDy: number;
  readonly errPx: number;
}

export interface DistortionDiagnostics {
  readonly tanRmsPx: number;
  readonly modelRmsPx: number;
  readonly improvementPct: number;
  readonly maxResidualPx: number;
  readonly sampleCount: number;
  readonly modelLabel: string;
  readonly vectors: readonly ResidualVector[];
}

export interface RealFocalLengthResult {
  readonly focalLengthMm: number;
  readonly pixelPitchUm: number;
  readonly sensorLongMm: number;
  readonly imageLongPx: number;
}

function escapeCsvCell(value: string): string {
  if (value.includes(",") || value.includes('"') || value.includes("\n")) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

/**
 * Compares an undistorted linear TAN fit against the solved TAN+k1/SIP/fisheye model on the
 * same matched star pairs to quantify optical distortion improvement and residual arrows.
 */
export function computeDistortionDiagnostics(
  solution: PlateSolveSolution,
  extraction: StarExtractionResult | null
): DistortionDiagnostics | null {
  const m = solution.projection;
  const pairs: { readonly match: PixelSkyMatch; readonly modelDx: number; readonly modelDy: number }[] = [];

  for (const p of solution.matchedPairs) {
    const det = extraction?.stars[p.detectedIndex];
    const px = det ? det.x : p.catalogX;
    const py = det ? det.y : p.catalogY;
    if (!det && !Number.isFinite(px)) continue;
    const sky = raDecToUnitCartesian(p.raHours, p.decDeg);
    pairs.push({
      match: { px, py, sky },
      modelDx: det ? p.catalogX - det.x : 0,
      modelDy: det ? p.catalogY - det.y : 0
    });
  }
  if (pairs.length < 4) return null;

  const tanModel = fitCameraModelFromMatches(
    pairs.map((item) => item.match),
    m.width,
    m.height,
    m.parity,
    m.focalLengthPx,
    false,
    "tan-sip",
    false
  );

  let sumTanSq = 0;
  let sumModelSq = 0;
  let maxResidualPx = 0;
  const vectors: ResidualVector[] = [];

  for (const item of pairs) {
    const tanProj = projectEqToImagePixel(item.match.sky, tanModel);
    const tanDx = tanProj.inFront ? tanProj.x - item.match.px : item.modelDx;
    const tanDy = tanProj.inFront ? tanProj.y - item.match.py : item.modelDy;
    const errPx = Math.hypot(item.modelDx, item.modelDy);
    sumTanSq += tanDx * tanDx + tanDy * tanDy;
    sumModelSq += errPx * errPx;
    if (errPx > maxResidualPx) maxResidualPx = errPx;
    vectors.push({
      px: item.match.px,
      py: item.match.py,
      dx: item.modelDx,
      dy: item.modelDy,
      tanDx,
      tanDy,
      errPx
    });
  }

  const tanRmsPx = Math.sqrt(sumTanSq / pairs.length);
  const modelRmsPx = Math.sqrt(sumModelSq / pairs.length);
  const improvementPct = tanRmsPx > 1e-4 ? ((tanRmsPx - modelRmsPx) / tanRmsPx) * 100 : 0;
  const modelLabel = m.sip
    ? `TAN-SIP o${String(m.sip.order)}`
    : m.projectionKind && m.projectionKind !== "tan-sip"
      ? m.projectionKind
      : Math.abs(m.radialK1) > 1e-4
        ? "TAN + k1"
        : "TAN";

  return {
    tanRmsPx,
    modelRmsPx,
    improvementPct,
    maxResidualPx,
    sampleCount: pairs.length,
    modelLabel,
    vectors
  };
}

/**
 * Computes physical lens focal length (mm) and effective pixel pitch (um) from sensor dimensions.
 * Aligns the longer sensor edge to the longer image edge so portrait/landscape both match.
 */
export function computeRealFocalLengthMm(
  solution: PlateSolveSolution,
  sensorWidthMm: number,
  sensorHeightMm: number
): RealFocalLengthResult | null {
  if (
    !Number.isFinite(sensorWidthMm) ||
    !Number.isFinite(sensorHeightMm) ||
    sensorWidthMm <= 0 ||
    sensorHeightMm <= 0 ||
    solution.focalLengthPx <= 0
  ) {
    return null;
  }
  const sensorLongMm = Math.max(sensorWidthMm, sensorHeightMm);
  const imageLongPx = Math.max(1, solution.projection.width, solution.projection.height);
  const focalLengthMm = (sensorLongMm * solution.focalLengthPx) / imageLongPx;
  const pixelPitchUm = (sensorLongMm * 1000) / imageLongPx;
  return { focalLengthMm, pixelPitchUm, sensorLongMm, imageLongPx };
}

/**
 * Exports all extracted image sources (`objs`) as CSV.
 */
export function formatObjsCsv(extraction: StarExtractionResult): string {
  const rows: string[] = ["idx,x_px,y_px,peak,flux,fwhm_px,eccentricity,snr,area_px"];
  for (let i = 0; i < extraction.stars.length; i += 1) {
    const s = extraction.stars[i];
    if (!s) continue;
    rows.push(
      [
        String(i),
        s.x.toFixed(3),
        s.y.toFixed(3),
        s.peak.toFixed(2),
        s.flux.toFixed(2),
        s.fwhmPx.toFixed(2),
        s.eccentricity.toFixed(3),
        s.snr.toFixed(2),
        String(s.areaPx)
      ].join(",")
    );
  }
  return rows.join("\n");
}

/**
 * Exports projected reference catalog stars inside the solved frame (`rdls`) as CSV.
 */
export function formatRdlsCsv(solution: PlateSolveSolution): string {
  const rows: string[] = ["catalog_id,name,ra_deg,dec_deg,mag,bv,x_px,y_px"];
  for (const star of solution.visibleCatalogStars) {
    const raDeg = (((star.raHours * 15) % 360) + 360) % 360;
    rows.push(
      [
        String(star.catalogId),
        escapeCsvCell(star.name ?? ""),
        raDeg.toFixed(6),
        star.decDeg.toFixed(6),
        star.magnitude.toFixed(2),
        star.bvColor.toFixed(2),
        star.x.toFixed(2),
        star.y.toFixed(2)
      ].join(",")
    );
  }
  return rows.join("\n");
}
