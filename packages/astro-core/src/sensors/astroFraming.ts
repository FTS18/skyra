export type FramingMode = "sensor" | "eyepiece";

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
  readonly rotationDeg: number;
  readonly ocularPresetId?: string;
  readonly telescopeApertureMm?: number;
  readonly telescopeFocalLengthMm?: number;
  readonly eyepieceFocalLengthMm?: number;
  readonly eyepieceAfovDeg?: number;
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
  eyepieceAfovDeg = 52
): OcularOpticalMetrics {
  const safeScope = Math.max(50, scopeFocalMm);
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
