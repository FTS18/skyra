export type FramingMode = "sensor" | "eyepiece" | "telrad" | "polar";

export interface OcularPreset {
  readonly id: string;
  readonly label: string;
  readonly apertureMm: number;
  readonly scopeFocalMm: number;
  readonly eyepieceFocalMm: number;
  readonly eyepieceAfovDeg: number;
}

export interface OcularOpticalMetrics {
  readonly magnification: number;
  readonly trueFovDeg: number;
  readonly exitPupilMm: number;
}

export interface CameraSensorPreset {
  readonly id: string;
  readonly label: string;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly pixelSizeUm: number;
}

export interface FramingConfig {
  readonly enabled: boolean;
  readonly mode?: FramingMode;
  readonly sensorId: string;
  readonly sensorWidthMm: number;
  readonly sensorHeightMm: number;
  readonly focalLengthMm: number;
  readonly apertureMm?: number;
  readonly rotationDeg: number;
  readonly mosaicCols?: number;
  readonly mosaicRows?: number;
  readonly mosaicOverlapPct?: number;
  readonly ocularPresetId?: string;
  readonly telescopeApertureMm?: number;
  readonly telescopeFocalLengthMm?: number;
  readonly eyepieceFocalLengthMm?: number;
  readonly eyepieceAfovDeg?: number;
  readonly barlowFactor?: number;
  readonly telradEnabled?: boolean;
}

export interface MosaicPanelSpec {
  readonly label: string;
  readonly row: number;
  readonly col: number;
  readonly raHours: number;
  readonly decDeg: number;
}

export interface FramingAngularMetrics {
  readonly fovWidthDeg: number;
  readonly fovHeightDeg: number;
  readonly imageScaleArcsecPx: number;
}

export const OCULAR_PRESETS: readonly OcularPreset[] = [
  {
    id: "dob8-25mm",
    label: '8" Dobsonian + 25mm Plossl',
    apertureMm: 200,
    scopeFocalMm: 1200,
    eyepieceFocalMm: 25,
    eyepieceAfovDeg: 52
  },
  {
    id: "apo102-14mm",
    label: '4" APO + 14mm 82° UWA',
    apertureMm: 102,
    scopeFocalMm: 714,
    eyepieceFocalMm: 14,
    eyepieceAfovDeg: 82
  },
  {
    id: "sct8-10mm",
    label: '8" SCT + 10mm Planetary',
    apertureMm: 203,
    scopeFocalMm: 2032,
    eyepieceFocalMm: 10,
    eyepieceAfovDeg: 60
  },
  {
    id: "bino-10x50",
    label: "10×50 Binoculars (6.5°)",
    apertureMm: 50,
    scopeFocalMm: 200,
    eyepieceFocalMm: 20,
    eyepieceAfovDeg: 65
  }
];

export const EYEPIECE_FOCAL_PRESETS_MM = [6, 10, 14, 25, 32, 40] as const;

export function computeOcularMetrics(
  apertureMm: number,
  scopeFocalMm: number,
  eyepieceFocalMm: number,
  eyepieceAfovDeg = 52,
  barlowFactor = 1
): OcularOpticalMetrics {
  const safeScope = Math.max(50, scopeFocalMm) * Math.max(1, barlowFactor);
  const safeEyepiece = Math.max(2, eyepieceFocalMm);
  const safeAperture = Math.max(20, apertureMm);
  const magnification = safeScope / safeEyepiece;
  const trueFovDeg = Math.min(20, Math.max(0.05, eyepieceAfovDeg / magnification));
  const exitPupilMm = safeAperture / magnification;
  return { magnification, trueFovDeg, exitPupilMm };
}

export const CAMERA_SENSOR_PRESETS: readonly CameraSensorPreset[] = [
  { id: "full-frame", label: "Full Frame (36×24 mm)", widthMm: 36, heightMm: 24, pixelSizeUm: 4.5 },
  { id: "aps-c", label: "APS-C (23.5×15.6 mm)", widthMm: 23.5, heightMm: 15.6, pixelSizeUm: 3.76 },
  { id: "m43", label: "Micro 4/3 (17.3×13 mm)", widthMm: 17.3, heightMm: 13.0, pixelSizeUm: 3.76 },
  { id: "imx585", label: "IMX585 Astro (11.1×6.3 mm)", widthMm: 11.1, heightMm: 6.26, pixelSizeUm: 2.9 }
];

export const FOCAL_LENGTH_PRESETS_MM = [50, 135, 200, 400, 600, 800] as const;

const RAD_TO_DEG = 180 / Math.PI;

export function computeFramingMetrics(
  sensorWidthMm: number,
  sensorHeightMm: number,
  focalLengthMm: number,
  pixelSizeUm = 3.76
): FramingAngularMetrics {
  const safeFocal = Math.max(10, focalLengthMm);
  const safeW = Math.max(1, sensorWidthMm);
  const safeH = Math.max(1, sensorHeightMm);

  const fovWidthDeg = 2 * Math.atan(safeW / (2 * safeFocal)) * RAD_TO_DEG;
  const fovHeightDeg = 2 * Math.atan(safeH / (2 * safeFocal)) * RAD_TO_DEG;
  const imageScaleArcsecPx = (pixelSizeUm / safeFocal) * 206.265;

  return { fovWidthDeg, fovHeightDeg, imageScaleArcsecPx };
}

export function computeMosaicPanels(
  centerRaHours: number,
  centerDecDeg: number,
  framing: FramingConfig
): readonly MosaicPanelSpec[] {
  const cols = Math.max(1, Math.min(4, framing.mosaicCols ?? 1));
  const rows = Math.max(1, Math.min(4, framing.mosaicRows ?? 1));
  const overlapFrac = Math.max(0, Math.min(0.45, (framing.mosaicOverlapPct ?? 15) / 100));
  const metrics = computeFramingMetrics(
    framing.sensorWidthMm,
    framing.sensorHeightMm,
    framing.focalLengthMm
  );
  const stepXDeg = metrics.fovWidthDeg * (1 - overlapFrac);
  const stepYDeg = metrics.fovHeightDeg * (1 - overlapFrac);
  const rotRad = (framing.rotationDeg * Math.PI) / 180;
  const cosRot = Math.cos(rotRad);
  const sinRot = Math.sin(rotRad);
  const cosDec = Math.max(0.15, Math.cos((centerDecDeg * Math.PI) / 180));

  const panels: MosaicPanelSpec[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const localX = (c - (cols - 1) * 0.5) * stepXDeg;
      const localY = ((rows - 1) * 0.5 - r) * stepYDeg;
      const eastDeg = localX * cosRot - localY * sinRot;
      const northDeg = localX * sinRot + localY * cosRot;
      const raHours = (((centerRaHours + eastDeg / (15 * cosDec)) % 24) + 24) % 24;
      const decDeg = Math.max(-89.9, Math.min(89.9, centerDecDeg + northDeg));
      panels.push({
        label: `R${String(r + 1)}C${String(c + 1)}`,
        row: r + 1,
        col: c + 1,
        raHours,
        decDeg
      });
    }
  }
  return panels;
}

const BORTLE_SQM: Readonly<Record<number, number>> = {
  1: 21.9,
  2: 21.7,
  3: 21.4,
  4: 20.8,
  5: 20.1,
  6: 19.3,
  7: 18.7,
  8: 18.1,
  9: 17.6
};

export interface SubExposureEstimate {
  readonly fRatio: number;
  readonly sqmApprox: number;
  readonly broadbandMinSec: number;
  readonly broadbandMaxSec: number;
  readonly narrowbandMinSec: number;
  readonly narrowbandMaxSec: number;
}

/**
 * Estimates practical sub-exposure ranges before sky-fog dominates read noise for the current Bortle site & f-ratio.
 */
export function estimateBortleSubExposure(options: {
  readonly bortleClass: number;
  readonly focalLengthMm: number;
  readonly apertureMm?: number;
  readonly pixelSizeUm?: number;
}): SubExposureEstimate {
  const safeBortle = Math.max(1, Math.min(9, Math.round(options.bortleClass)));
  const sqmApprox = BORTLE_SQM[safeBortle] ?? 19.3;
  const aperture = Math.max(20, options.apertureMm ?? Math.round(options.focalLengthMm / 5));
  const fRatio = Math.max(1.4, Math.min(16, options.focalLengthMm / aperture));
  const pixelUm = Math.max(1.5, Math.min(9, options.pixelSizeUm ?? 3.76));

  // Sky-background photon flux scales as 10^(-0.4 * (sqm - 21.9)) / f^2 * (pixel / 3.76)^2.
  const darknessFactor = Math.pow(10, 0.4 * (sqmApprox - 20.1));
  const opticSpeedFactor = Math.pow(fRatio / 5.0, 2);
  const pixelAreaFactor = Math.pow(3.76 / pixelUm, 2);

  const rawRgb = 48 * darknessFactor * opticSpeedFactor * pixelAreaFactor;
  const broadbandMinSec = Math.max(8, Math.min(300, Math.round((rawRgb * 0.7) / 5) * 5));
  const broadbandMaxSec = Math.max(broadbandMinSec + 10, Math.min(600, Math.round((rawRgb * 1.4) / 5) * 5));

  const narrowbandMinSec = Math.max(45, Math.min(420, Math.round((broadbandMinSec * 3.5) / 15) * 15));
  const narrowbandMaxSec = Math.max(narrowbandMinSec + 30, Math.min(900, Math.round((broadbandMaxSec * 3.8) / 15) * 15));

  return {
    fRatio,
    sqmApprox,
    broadbandMinSec,
    broadbandMaxSec,
    narrowbandMinSec,
    narrowbandMaxSec
  };
}
