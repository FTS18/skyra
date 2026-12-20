import type {
  ExtractionChannelMode,
  ExtraReferenceBody,
  NormalizedMaskRect,
  OverlayConstellationInput,
  OverlayDsoInput,
  PhotoOverlayAnnotations,
  PlateFovHintSource,
  PlateIndexKind,
  PlateParityMode,
  PlateSolveOutcome,
  StarExtractionResult
} from "@skyra/astro-core";

export type PlateIndexSource = PlateIndexKind;

export type PlateSolverProgressStage =
  | "extracting"
  | "loading-catalog"
  | "loading-mid"
  | "loading-deep"
  | "loading-tycho"
  | "indexing"
  | "solving"
  | "projecting";

export type PlateSolverWorkerRequest =
  | {
      readonly type: "WARM_INDEX";
      readonly wideIndexUrl: string;
      readonly starsBinUrl: string;
      readonly starNamesUrl: string;
      readonly wasmUrl?: string;
    }
  | {
      readonly type: "INVALIDATE_PACKS";
    }
  | {
      readonly type: "SOLVE_PHOTO";
      readonly requestId: number;
      readonly wideIndexUrl: string;
      readonly midIndexUrl: string;
      readonly deepIndexUrl: string;
      readonly starsBinUrl: string;
      readonly starNamesUrl: string;
      readonly wasmUrl?: string;
      readonly rgbaBuffer: ArrayBuffer;
      readonly linearLumBuffer?: ArrayBuffer;
      readonly preExtracted?: StarExtractionResult;
      readonly width: number;
      readonly height: number;
      readonly horizonMaskBottomPct: number;
      readonly autoMaskHorizon: boolean;
      readonly excludeRects: readonly NormalizedMaskRect[];
      readonly channelMode: ExtractionChannelMode;
      readonly extractOnly?: boolean;
      readonly useDeepIndex: boolean;
      readonly deepSearch?: boolean;
      readonly packBaseUrl?: string | null;
      readonly installedTychoPacks?: readonly ("gaia_03" | "tycho_05" | "tycho_10" | "tycho_20")[];
      readonly hintedVerticalFovDeg: number | null;
      readonly fovHintSource: PlateFovHintSource;
      readonly parityMode: PlateParityMode;
      readonly extraReferenceBodies: readonly ExtraReferenceBody[];
      readonly constellations: readonly OverlayConstellationInput[];
      readonly dsos: readonly OverlayDsoInput[];
    };

export type PlateSolverWorkerResponse =
  | {
      readonly type: "INDEX_READY";
      readonly indexedQuads: number;
      readonly starCount: number;
      readonly indexSource: PlateIndexSource;
      readonly buildTimeMs: number;
    }
  | {
      readonly type: "PROGRESS";
      readonly requestId: number;
      readonly stage: PlateSolverProgressStage;
    }
  | {
      readonly type: "SOLVE_RESULT";
      readonly requestId: number;
      readonly extraction: StarExtractionResult;
      readonly extractedOnly?: boolean;
      readonly outcome: PlateSolveOutcome;
      readonly annotations: PhotoOverlayAnnotations | null;
      readonly indexSource: PlateIndexSource;
      readonly indexQuadCount: number;
      readonly indexStarCount: number;
      readonly attemptedPacksCount?: number;
      readonly bestNearMissSource?: PlateIndexSource | null;
      readonly bestNearMissScore?: number | null;
    }
  | {
      readonly type: "WORKER_ERROR";
      readonly requestId: number | null;
      readonly message: string;
    };
