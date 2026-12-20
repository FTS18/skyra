import type { CartesianVec3 } from "../catalogs/spatialGrid.ts";

export interface ExifPhotoMetadata {
  readonly focalLengthMm: number | null;
  readonly focalLength35mm: number | null;
  readonly make: string | null;
  readonly model: string | null;
  readonly dateTimeMs: number | null;
  readonly dateTimeOffsetLabel: string | null;
  readonly hasExactUtcTime: boolean;
  readonly latitudeDeg: number | null;
  readonly longitudeDeg: number | null;
  readonly orientation: number;
  readonly estimatedVerticalFovDeg: number | null;
}

export interface DetectedStarBlob {
  readonly x: number;
  readonly y: number;
  readonly peak: number;
  readonly flux: number;
  readonly fwhmPx: number;
  readonly eccentricity: number;
  readonly snr: number;
  readonly trailAngleRad: number;
  readonly areaPx: number;
  readonly warmth?: number;
}

export type PhotoQualityRating = "sharp" | "soft" | "trailed" | "sparse" | "cloudy";

export interface PhotoQualityMetrics {
  readonly starCount: number;
  readonly medianFwhmPx: number;
  readonly medianEccentricity: number;
  readonly backgroundLevel: number;
  readonly backgroundNoise: number;
  readonly trailingDetected: boolean;
  readonly urbanGlowDetected?: boolean;
  readonly maskedBottomPct?: number;
  readonly rating: PhotoQualityRating;
  readonly summary: string;
}

export type RejectedBlobReason =
  | "glare"
  | "warm"
  | "cluster"
  | "artifact"
  | "trail_angle"
  | "foliage";

export interface RejectedStarBlob {
  readonly x: number;
  readonly y: number;
  readonly reason: RejectedBlobReason;
}

export interface GlareMaskCircle {
  readonly x: number;
  readonly y: number;
  readonly radiusPx: number;
}

export interface NormalizedMaskRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type AutoMaskReason =
  | "active"
  | "clean_sky"
  | "starfield_guard"
  | "nebula_guard"
  | "guardrail_relaxed"
  | "guardrail_exceeded";

export interface AutoMaskTileGrid {
  readonly cols: number;
  readonly rows: number;
  /** Flat row-major 0/1 flags indicating edge-connected masked non-sky tiles. */
  readonly maskedTiles: Uint8Array | readonly number[];
  readonly maskedFraction: number;
  readonly maskedPct: number;
  readonly reason?: AutoMaskReason;
  readonly borderInsets: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  };
}

export interface StarExtractionResult {
  readonly width: number;
  readonly height: number;
  readonly stars: readonly DetectedStarBlob[];
  readonly quality: PhotoQualityMetrics;
  readonly thresholdSigmaUsed: number;
  readonly horizonMaskBottomPct?: number;
  readonly autoMaskedBottomPct?: number;
  readonly autoMaskGrid?: AutoMaskTileGrid;
  readonly glareMasks?: readonly GlareMaskCircle[];
  readonly rejectedBlobs?: readonly RejectedStarBlob[];
  readonly rejectedCounts?: Readonly<Record<RejectedBlobReason, number>>;
}

export interface ExtraReferenceBody {
  readonly id: string;
  readonly name: string;
  readonly kind: "planet" | "moon";
  readonly magnitude: number;
  readonly unitEq: CartesianVec3;
  readonly bvColor: number;
}

export interface ProjectedReferenceBody {
  readonly id: string;
  readonly name: string;
  readonly kind: "planet" | "moon";
  readonly magnitude: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly x: number;
  readonly y: number;
  readonly matchedDetectedIndex: number | null;
}

export type PlateFovHintSource = "exif" | "manual" | "none";
export type PlateParityMode = "normal" | "both" | "mirrored";
export type PlateIndexKind =
  | "wide"
  | "mid"
  | "deep"
  | "gaia_03"
  | "tycho_05"
  | "tycho_10"
  | "tycho_20"
  | "core"
  | "runtime";
export type PlateSolveConfidenceTier = "high" | "standard" | "low-star";

export interface MatchedStarPair {
  readonly detectedIndex: number;
  readonly catalogId: number;
  readonly name: string | null;
  readonly raHours: number;
  readonly decDeg: number;
  readonly magnitude: number;
  readonly bvColor: number;
  readonly catalogX: number;
  readonly catalogY: number;
  readonly errorPx: number;
  readonly inFrame: boolean;
}

export interface ProjectedCatalogStar {
  readonly catalogId: number;
  readonly name: string | null;
  readonly raHours: number;
  readonly decDeg: number;
  readonly magnitude: number;
  readonly bvColor: number;
  readonly x: number;
  readonly y: number;
}

export type ProjectionKind = "tan-sip" | "equidistant" | "equisolid" | "stereographic";

/**
 * Standard FITS SIP distortion terms: [c20, c11, c02, c30, c21, c12, c03]
 * mapping intermediate tangent coords (u, v) <-> distorted pixel offsets.
 */
export type SipPolyTerms = readonly [number, number, number, number, number, number, number];

export interface SipCoefficients {
  readonly order: 2 | 3;
  readonly a: SipPolyTerms;
  readonly b: SipPolyTerms;
  readonly ap: SipPolyTerms;
  readonly bp: SipPolyTerms;
}

export interface UnmatchedTransient {
  readonly x: number;
  readonly y: number;
  readonly snr: number;
  readonly flux: number;
  readonly raHours: number;
  readonly decDeg: number;
  readonly estimatedMag?: number;
  readonly estimatedMagErr?: number;
}

export type ExtractionChannelMode = "auto" | "luminance" | "green";

export interface CameraProjectionModel {
  readonly width: number;
  readonly height: number;
  readonly focalLengthPx: number;
  readonly radialK1: number;
  readonly parity: 1 | -1;
  readonly centerEq: CartesianVec3;
  readonly rightEq: CartesianVec3;
  readonly downEq: CartesianVec3;
  readonly projectionKind?: ProjectionKind;
  readonly crpixX?: number;
  readonly crpixY?: number;
  readonly sip?: SipCoefficients;
}

export interface SeedQuadVertex {
  readonly x: number;
  readonly y: number;
  readonly catalogId: number;
}

export interface PlateSolveSolution {
  readonly centerRaHours: number;
  readonly centerDecDeg: number;
  readonly fovHeightDeg: number;
  readonly fovWidthDeg: number;
  readonly rollDeg: number;
  readonly parity: 1 | -1;
  readonly focalLengthPx: number;
  readonly radialK1: number;
  readonly matchedInliers: number;
  readonly checkedDetectedStars: number;
  readonly residualRmsPx: number;
  readonly logOddsScore: number;
  readonly solveTimeMs: number;
  readonly confidenceTier: PlateSolveConfidenceTier;
  readonly fovHintSourceUsed: PlateFovHintSource;
  readonly magnitudeRankCorr?: number;
  readonly photometricZeropoint?: number;
  readonly photometricZeropointErr?: number;
  readonly indexSource?: PlateIndexKind;
  readonly projection: CameraProjectionModel;
  readonly matchedPairs: readonly MatchedStarPair[];
  readonly visibleCatalogStars: readonly ProjectedCatalogStar[];
  readonly referenceBodies: readonly ProjectedReferenceBody[];
  readonly unmatchedTransients?: readonly UnmatchedTransient[];
  readonly seedQuad?: readonly SeedQuadVertex[];
  readonly seedQuadTier?: number;
}

export type PlateSolveFailureReason =
  | "too_few_stars"
  | "no_pattern_match"
  | "low_confidence";

export interface PlateSolveMissDiagnostics {
  readonly bestScore: number | null;
  readonly bestInliers: number;
  readonly bestRmsPx: number | null;
  readonly bestFovDeg: number | null;
  readonly scaleRatio: number | null;
  readonly testedImageQuads: number;
  readonly testedCandidates: number;
  readonly timedOut: boolean;
  readonly usedNmsFallback: boolean;
}

export type PlateSolveOutcome =
  | {
      readonly ok: true;
      readonly solution: PlateSolveSolution;
    }
  | {
      readonly ok: false;
      readonly reason: PlateSolveFailureReason;
      readonly message: string;
      readonly diagnostics?: PlateSolveMissDiagnostics;
    };
