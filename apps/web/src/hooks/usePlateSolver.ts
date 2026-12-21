import {
  buildReferenceBodiesForTimestamp,
  parseSourceListText,
  projectOverlayAnnotations,
  type ExifPhotoMetadata,
  type ExtraReferenceBody,
  type ExtractionChannelMode,
  type NormalizedMaskRect,
  type OverlayConstellationInput,
  type OverlayDsoInput,
  type PhotoOverlayAnnotations,
  type PlateFovHintSource,
  type PlateIndexKind,
  type PlateParityMode,
  type PlateSolveFailureReason,
  type PlateSolveSolution,
  type StarExtractionResult
} from "@skyra/astro-core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  getSolverMode,
  hasCloudSolverConfigured,
  setSolverMode,
  type SolveExecutionMode
} from "../lib/apiClient.ts";
import { getFirebaseIdToken } from "../lib/firebaseAuth.ts";
import { resolveGalleryMediaUrl, type GalleryPlateView } from "../lib/galleryClient.ts";
import {
  reconstructPlateSolution,
  renderFallbackPlateCanvasUrl
} from "../features/matcher/reconstructPlateSolution.ts";
import type { SolveHistoryEntry } from "../features/matcher/solveHistory.ts";
import { prewarmCloudSolver, requestCloudPlateSolve } from "../lib/cloudSolveClient.ts";
import { getInstalledTychoPackIds, getPlatePackBaseUrl } from "../lib/platePackStore.ts";
import type {
  PlateIndexSource,
  PlateSolverProgressStage,
  PlateSolverWorkerRequest,
  PlateSolverWorkerResponse
} from "../workers/plateSolverProtocol.ts";
import {
  decodeSourcePhoto,
  DEFAULT_DECODE_DIMENSION_PX,
  HIGH_RES_DECODE_DIMENSION_PX,
  loadImageElement,
  type DecodedPhotoBuffer
} from "./platePhotoDecode.ts";

export type PlateFovHintMode = "auto" | "blind" | number;
export type HorizonMaskMode = "auto" | number;

export type PlateSolveStatus =
  | "idle"
  | "decoding"
  | PlateSolverProgressStage
  | "cloud-solving"
  | "solved"
  | "unmatched"
  | "error";

export interface PlateSolverState {
  readonly status: PlateSolveStatus;
  readonly solvedOn: "local" | "cloud" | null;
  readonly cloudPayloadBytes: number | null;
  readonly publishTicket: string | null;
  readonly solveMode: SolveExecutionMode;
  readonly indexReady: boolean;
  readonly indexQuadCount: number | null;
  readonly indexStarCount: number | null;
  readonly indexSource: PlateIndexSource | null;
  readonly photoName: string | null;
  readonly isFits: boolean;
  readonly sourceListInfo?: { readonly payloadBytes: number; readonly format: "csv" | "json"; readonly inferredDimensions: boolean } | null;
  readonly previewUrl: string | null;
  readonly imageElement: HTMLImageElement | null;
  readonly width: number;
  readonly height: number;
  readonly decodeMaxDimPx: number;
  readonly horizonMaskMode: HorizonMaskMode;
  readonly horizonMaskBottomPct: number;
  readonly excludeRects: readonly NormalizedMaskRect[];
  readonly parityMode: PlateParityMode;
  readonly channelMode: ExtractionChannelMode;
  readonly useDeepIndex: boolean;
  readonly deepSearch: boolean;
  readonly attemptedPacksCount: number;
  readonly bestNearMissSource: PlateIndexSource | null;
  readonly bestNearMissScore: number | null;
  readonly hintedFovMode: PlateFovHintMode;
  readonly resolvedFovHintDeg: number | null;
  readonly fovHintSource: PlateFovHintSource;
  readonly planetsTimestampMs: number | null;
  readonly exif: ExifPhotoMetadata | null;
  readonly extraction: StarExtractionResult | null;
  readonly solution: PlateSolveSolution | null;
  readonly annotations: PhotoOverlayAnnotations | null;
  readonly failureReason: PlateSolveFailureReason | null;
  readonly errorMessage: string | null;
  readonly isRestored?: boolean;
}

export interface UsePlateSolverOptions {
  readonly getConstellations: () => readonly OverlayConstellationInput[];
  readonly getDsos: () => readonly OverlayDsoInput[];
}

const HIGH_RES_RETRY_MIN_DIM_PX = 1800;

const INITIAL_STATE: PlateSolverState = {
  status: "idle",
  solvedOn: null,
  cloudPayloadBytes: null,
  publishTicket: null,
  solveMode: getSolverMode(),
  indexReady: false,
  indexQuadCount: null,
  indexStarCount: null,
  indexSource: null,
  photoName: null,
  isFits: false,
  sourceListInfo: null,
  previewUrl: null,
  imageElement: null,
  width: 0,
  height: 0,
  decodeMaxDimPx: DEFAULT_DECODE_DIMENSION_PX,
  horizonMaskMode: "auto",
  horizonMaskBottomPct: 0,
  excludeRects: [],
  parityMode: "both",
  channelMode: "auto",
  useDeepIndex: false,
  deepSearch: false,
  attemptedPacksCount: 0,
  bestNearMissSource: null,
  bestNearMissScore: null,
  hintedFovMode: "auto",
  resolvedFovHintDeg: null,
  fovHintSource: "none",
  planetsTimestampMs: null,
  exif: null,
  extraction: null,
  solution: null,
  annotations: null,
  failureReason: null,
  errorMessage: null,
  isRestored: false
};

const VALID_PLATE_INDEXES = new Set<PlateIndexKind>([
  "wide",
  "mid",
  "deep",
  "gaia_03",
  "tycho_05",
  "tycho_10",
  "tycho_20",
  "core",
  "runtime"
]);

function normalizePlateIndexSource(raw: string | undefined): PlateIndexKind | undefined {
  if (!raw) return undefined;
  return VALID_PLATE_INDEXES.has(raw as PlateIndexKind) ? (raw as PlateIndexKind) : undefined;
}

function toPlateIndexSource(kind: PlateIndexKind | undefined): PlateIndexSource | null {
  if (!kind || kind === "core" || kind === "runtime") return null;
  return kind;
}

function resolveCatalogUrls(): {
  readonly wideIndexUrl: string;
  readonly midIndexUrl: string;
  readonly deepIndexUrl: string;
  readonly starsBinUrl: string;
  readonly starNamesUrl: string;
  readonly wasmUrl: string;
} {
  const baseUri = typeof document !== "undefined" ? document.baseURI : window.location.href;
  return {
    wideIndexUrl: new URL("./data/astrometry/plate_index_wide.bin", baseUri).href,
    midIndexUrl: new URL("./data/astrometry/plate_index_mid.bin.chunks.json", baseUri).href,
    deepIndexUrl: new URL("./data/astrometry/plate_index_deep.bin.chunks.json", baseUri).href,
    starsBinUrl: new URL("./data/stars_base.bin", baseUri).href,
    starNamesUrl: new URL("./data/stars_names.json", baseUri).href,
    wasmUrl: new URL("./wasm/skyra_wasm_astrometry_bg.wasm", baseUri).href
  };
}

function resolveFovHint(
  mode: PlateFovHintMode,
  exif: ExifPhotoMetadata | null
): { readonly deg: number | null; readonly source: PlateFovHintSource } {
  if (mode === "blind") return { deg: null, source: "none" };
  if (mode === "auto") {
    const est = exif?.estimatedVerticalFovDeg ?? null;
    return est !== null ? { deg: est, source: "exif" } : { deg: null, source: "none" };
  }
  return Number.isFinite(mode) && mode > 0.2
    ? { deg: mode, source: "manual" }
    : { deg: null, source: "none" };
}

function buildPlanetsForPhoto(
  timestampMs: number | null,
  exif: ExifPhotoMetadata | null
): readonly ExtraReferenceBody[] {
  if (timestampMs === null || !Number.isFinite(timestampMs)) return [];
  const obs =
    exif?.latitudeDeg !== null &&
    exif?.latitudeDeg !== undefined &&
    exif.longitudeDeg !== null
      ? { latitudeDeg: exif.latitudeDeg, longitudeDeg: exif.longitudeDeg }
      : null;
  return buildReferenceBodiesForTimestamp(timestampMs, obs);
}

function isOnlineSolveActive(mode: SolveExecutionMode): boolean {
  if (mode !== "online" || !hasCloudSolverConfigured()) return false;
  return typeof navigator === "undefined" || navigator.onLine;
}

interface SolveDispatchParams {
  readonly mode: PlateFovHintMode;
  readonly maskMode: HorizonMaskMode;
  readonly excludeRects: readonly NormalizedMaskRect[];
  readonly parityMode: PlateParityMode;
  readonly channelMode: ExtractionChannelMode;
  readonly useDeepIndex: boolean;
  readonly deepSearch: boolean;
  readonly planetsTimestampMs: number | null;
  readonly maxDimPx: number;
  readonly solveMode?: SolveExecutionMode;
}

export function usePlateSolver(options: UsePlateSolverOptions) {
  const [state, setState] = useState<PlateSolverState>(INITIAL_STATE);
  const workerRef = useRef<Worker | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const cachedPhotoRef = useRef<DecodedPhotoBuffer | null>(null);
  const restoredObjectUrlRef = useRef<string | null>(null);
  const activeRequestIdRef = useRef(0);
  const activeDecodeTokenRef = useRef(0);
  const autoRetriedHighResRef = useRef(false);
  const forceLocalOnceRef = useRef(false);
  const cloudAbortRef = useRef<AbortController | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const dispatchSolveRef = useRef<((decoded: DecodedPhotoBuffer, params: SolveDispatchParams, forceLocal?: boolean) => void) | null>(null);

  const runCloudSolve = useCallback(
    async (
      extraction: StarExtractionResult,
      requestId: number,
      width: number,
      height: number,
      hintedVerticalFovDeg: number | null,
      fovHintSource: PlateFovHintSource,
      parityMode: PlateParityMode,
      useDeepIndex: boolean,
      deepSearch: boolean,
      planetsTimestampMs: number | null,
      exif: ExifPhotoMetadata | null,
      preferCloudPacksOnly: boolean,
      localBestSource: PlateIndexSource | null,
      localBestScore: number | null,
      localAttemptedCount: number
    ) => {
      cloudAbortRef.current?.abort();
      const controller = new AbortController();
      cloudAbortRef.current = controller;
      setState((prev) => ({
        ...prev,
        status: "cloud-solving",
        extraction,
        errorMessage: null
      }));
      try {
        const extraReferenceBodies = buildPlanetsForPhoto(planetsTimestampMs, exif);
        const cloudRes = await requestCloudPlateSolve({
          width,
          height,
          stars: extraction.stars,
          hintedVerticalFovDeg,
          fovHintSource,
          parityMode,
          useDeepIndex,
          deepSearch,
          preferCloudPacksOnly,
          extraReferenceBodies,
          signal: controller.signal
        });
        if (requestId !== activeRequestIdRef.current) return;

        if (cloudRes.outcome.ok) {
          const sol = {
            ...cloudRes.outcome.solution,
            ...(cloudRes.indexSource ? { indexSource: cloudRes.indexSource } : {})
          };
          const annotations = projectOverlayAnnotations(
            sol.projection,
            optionsRef.current.getConstellations(),
            optionsRef.current.getDsos(),
            42
          );
          setState((prev) => ({
            ...prev,
            status: "solved",
            solvedOn: "cloud",
            cloudPayloadBytes: cloudRes.payloadBytes,
            publishTicket: cloudRes.publishTicket ?? null,
            indexSource: cloudRes.indexSource ?? prev.indexSource,
            indexQuadCount: cloudRes.indexQuadCount ?? prev.indexQuadCount,
            indexStarCount: cloudRes.indexStarCount ?? prev.indexStarCount,
            extraction,
            horizonMaskBottomPct: extraction.horizonMaskBottomPct ?? prev.horizonMaskBottomPct,
            attemptedPacksCount: localAttemptedCount + (cloudRes.attemptedPacksCount ?? 0),
            bestNearMissSource: null,
            bestNearMissScore: null,
            solution: sol,
            annotations,
            failureReason: null,
            errorMessage: null
          }));
          return;
        }

        const cached = cachedPhotoRef.current;
        const curr = stateRef.current;
        if (
          cached &&
          !autoRetriedHighResRef.current &&
          cached.naturalMaxDim >= HIGH_RES_RETRY_MIN_DIM_PX &&
          curr.decodeMaxDimPx < HIGH_RES_DECODE_DIMENSION_PX
        ) {
          autoRetriedHighResRef.current = true;
          const decodeToken = activeDecodeTokenRef.current;
          void decodeSourcePhoto(cached.rawSource, cached.photoName, HIGH_RES_DECODE_DIMENSION_PX)
            .then((hiDecoded) => {
              if (decodeToken !== activeDecodeTokenRef.current) {
                if (hiDecoded.isObjectUrl) URL.revokeObjectURL(hiDecoded.previewUrl);
                return;
              }
              if (cachedPhotoRef.current?.isObjectUrl) {
                URL.revokeObjectURL(cachedPhotoRef.current.previewUrl);
              }
              cachedPhotoRef.current = hiDecoded;
              dispatchSolveRef.current?.(hiDecoded, {
                mode: curr.hintedFovMode,
                maskMode: curr.horizonMaskMode,
                excludeRects: curr.excludeRects,
                parityMode: curr.parityMode,
                channelMode: curr.channelMode,
                useDeepIndex: curr.useDeepIndex,
                deepSearch: curr.deepSearch,
                planetsTimestampMs: curr.planetsTimestampMs,
                maxDimPx: HIGH_RES_DECODE_DIMENSION_PX,
                solveMode: curr.solveMode
              });
            })
            .catch(() => {
              setState((prev) => ({
                ...prev,
                status: "unmatched",
                solvedOn: null,
                cloudPayloadBytes: cloudRes.payloadBytes,
                indexSource: cloudRes.indexSource ?? prev.indexSource,
                indexQuadCount: cloudRes.indexQuadCount ?? prev.indexQuadCount,
                indexStarCount: cloudRes.indexStarCount ?? prev.indexStarCount,
                extraction,
                horizonMaskBottomPct: extraction.horizonMaskBottomPct ?? prev.horizonMaskBottomPct,
                attemptedPacksCount: localAttemptedCount + (cloudRes.attemptedPacksCount ?? 0),
                bestNearMissSource: cloudRes.bestNearMissSource ?? null,
                bestNearMissScore: cloudRes.bestNearMissScore ?? null,
                solution: null,
                annotations: null,
                failureReason: cloudRes.outcome.ok ? null : cloudRes.outcome.reason,
                errorMessage: cloudRes.outcome.ok ? null : cloudRes.outcome.message
              }));
            });
          return;
        }

        const cloudBestScore = cloudRes.bestNearMissScore ?? null;
        const useLocalNearMiss =
          localBestScore !== null && (cloudBestScore === null || localBestScore > cloudBestScore);
        setState((prev) => ({
          ...prev,
          status: "unmatched",
          solvedOn: null,
          cloudPayloadBytes: cloudRes.payloadBytes,
          indexSource: (useLocalNearMiss ? localBestSource : cloudRes.indexSource) ?? prev.indexSource,
          indexQuadCount: cloudRes.indexQuadCount ?? prev.indexQuadCount,
          indexStarCount: cloudRes.indexStarCount ?? prev.indexStarCount,
          extraction,
          horizonMaskBottomPct: extraction.horizonMaskBottomPct ?? prev.horizonMaskBottomPct,
          attemptedPacksCount: localAttemptedCount + (cloudRes.attemptedPacksCount ?? 0),
          bestNearMissSource: useLocalNearMiss ? localBestSource : (cloudRes.bestNearMissSource ?? null),
          bestNearMissScore: useLocalNearMiss ? localBestScore : cloudBestScore,
          solution: null,
          annotations: null,
          failureReason: cloudRes.outcome.ok ? null : cloudRes.outcome.reason,
          errorMessage: cloudRes.outcome.ok ? null : cloudRes.outcome.message
        }));
      } catch (err: unknown) {
        if (controller.signal.aborted || requestId !== activeRequestIdRef.current) return;
        const cached = cachedPhotoRef.current;
        const curr = stateRef.current;
        if (!forceLocalOnceRef.current && cached && curr.solveMode === "online") {
          console.warn("[plate-solver] Cloud solve unavailable, falling back locally:", err);
          dispatchSolveRef.current?.(
            cached,
            {
              mode: curr.hintedFovMode,
              maskMode: curr.horizonMaskMode,
              excludeRects: curr.excludeRects,
              parityMode: curr.parityMode,
              channelMode: curr.channelMode,
              useDeepIndex: curr.useDeepIndex,
              deepSearch: curr.deepSearch,
              planetsTimestampMs: curr.planetsTimestampMs,
              maxDimPx: curr.decodeMaxDimPx,
              solveMode: "online"
            },
            true
          );
          return;
        }
        const cloudErr = err instanceof Error ? err.message : "Cloud plate solve failed.";
        setState((prev) => ({
          ...prev,
          status: "unmatched",
          solvedOn: null,
          extraction,
          horizonMaskBottomPct: extraction.horizonMaskBottomPct ?? prev.horizonMaskBottomPct,
          attemptedPacksCount: localAttemptedCount,
          bestNearMissSource: localBestSource,
          bestNearMissScore: localBestScore,
          solution: null,
          annotations: null,
          failureReason: "no_pattern_match",
          errorMessage: `Skyra Cloud unavailable (${cloudErr}).`
        }));
      } finally {
        if (cloudAbortRef.current === controller) cloudAbortRef.current = null;
      }
    },
    []
  );

  const ensureWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;
    const worker = new Worker(
      new URL("../workers/plateSolver.worker.ts", import.meta.url),
      { type: "module" }
    );
    worker.addEventListener("message", (event: MessageEvent<PlateSolverWorkerResponse>) => {
      const msg = event.data;
      if (msg.type === "INDEX_READY") {
        setState((prev) => ({
          ...prev,
          indexReady: true,
          indexQuadCount: msg.indexedQuads,
          indexStarCount: msg.starCount,
          indexSource: msg.indexSource
        }));
        return;
      }
      if (msg.type === "PROGRESS") {
        if (msg.requestId !== activeRequestIdRef.current) return;
        setState((prev) => ({ ...prev, status: msg.stage }));
        return;
      }
      if (msg.type === "WORKER_ERROR") {
        if (msg.requestId !== null && msg.requestId !== activeRequestIdRef.current) return;
        if (msg.requestId === null) return;
        setState((prev) => ({
          ...prev,
          status: "error",
          errorMessage: msg.message
        }));
        return;
      }
      if (msg.requestId !== activeRequestIdRef.current) return;

      if (msg.extractedOnly) {
        const curr = stateRef.current;
        void runCloudSolve(
          msg.extraction,
          msg.requestId,
          curr.width,
          curr.height,
          curr.resolvedFovHintDeg,
          curr.fovHintSource,
          curr.parityMode,
          curr.useDeepIndex,
          curr.deepSearch,
          curr.planetsTimestampMs,
          curr.exif,
          false,
          null,
          null,
          0
        );
        return;
      }

      if (msg.outcome.ok) {
        const solution = msg.outcome.solution;
        setState((prev) => ({
          ...prev,
          status: "solved",
          solvedOn: "local",
          cloudPayloadBytes: null,
          indexSource: msg.indexSource,
          indexQuadCount: msg.indexQuadCount > 0 ? msg.indexQuadCount : prev.indexQuadCount,
          indexStarCount: msg.indexStarCount > 0 ? msg.indexStarCount : prev.indexStarCount,
          extraction: msg.extraction,
          horizonMaskBottomPct: msg.extraction.horizonMaskBottomPct ?? prev.horizonMaskBottomPct,
          attemptedPacksCount: msg.attemptedPacksCount ?? 1,
          bestNearMissSource: null,
          bestNearMissScore: null,
          solution,
          annotations: msg.annotations,
          failureReason: null,
          errorMessage: null
        }));
        return;
      }

      // Adaptive 2048px second pass for large photos that missed at 1280px (recovers faint mag 5-7 stars).
      const cached = cachedPhotoRef.current;
      const curr = stateRef.current;
      if (
        cached &&
        !autoRetriedHighResRef.current &&
        cached.naturalMaxDim >= HIGH_RES_RETRY_MIN_DIM_PX &&
        curr.decodeMaxDimPx < HIGH_RES_DECODE_DIMENSION_PX
      ) {
        autoRetriedHighResRef.current = true;
        const decodeToken = activeDecodeTokenRef.current;
        void decodeSourcePhoto(cached.rawSource, cached.photoName, HIGH_RES_DECODE_DIMENSION_PX)
          .then((hiDecoded) => {
            if (decodeToken !== activeDecodeTokenRef.current) {
              if (hiDecoded.isObjectUrl) URL.revokeObjectURL(hiDecoded.previewUrl);
              return;
            }
            if (cachedPhotoRef.current?.isObjectUrl) {
              URL.revokeObjectURL(cachedPhotoRef.current.previewUrl);
            }
            cachedPhotoRef.current = hiDecoded;
            dispatchSolveRef.current?.(hiDecoded, {
              mode: curr.hintedFovMode,
              maskMode: curr.horizonMaskMode,
              excludeRects: curr.excludeRects,
              parityMode: curr.parityMode,
              channelMode: curr.channelMode,
              useDeepIndex: curr.useDeepIndex,
              deepSearch: curr.deepSearch,
              planetsTimestampMs: curr.planetsTimestampMs,
              maxDimPx: HIGH_RES_DECODE_DIMENSION_PX
            });
          })
          .catch(() => {
            setState((prev) => ({
              ...prev,
              status: "unmatched",
              indexSource: msg.indexSource,
              indexQuadCount: msg.indexQuadCount > 0 ? msg.indexQuadCount : prev.indexQuadCount,
              indexStarCount: msg.indexStarCount > 0 ? msg.indexStarCount : prev.indexStarCount,
              extraction: msg.extraction,
              horizonMaskBottomPct: msg.extraction.horizonMaskBottomPct ?? prev.horizonMaskBottomPct,
              solution: null,
              annotations: null,
              failureReason: msg.outcome.ok ? null : msg.outcome.reason,
              errorMessage: msg.outcome.ok ? null : msg.outcome.message
            }));
          });
        return;
      }

      const { reason, message } = msg.outcome;
      setState((prev) => ({
        ...prev,
        status: "unmatched",
        solvedOn: null,
        cloudPayloadBytes: null,
        indexSource: msg.indexSource,
        indexQuadCount: msg.indexQuadCount > 0 ? msg.indexQuadCount : prev.indexQuadCount,
        indexStarCount: msg.indexStarCount > 0 ? msg.indexStarCount : prev.indexStarCount,
        extraction: msg.extraction,
        horizonMaskBottomPct: msg.extraction.horizonMaskBottomPct ?? prev.horizonMaskBottomPct,
        attemptedPacksCount: msg.attemptedPacksCount ?? 0,
        bestNearMissSource: msg.bestNearMissSource ?? null,
        bestNearMissScore: msg.bestNearMissScore ?? null,
        solution: null,
        annotations: null,
        failureReason: reason,
        errorMessage: message
      }));
    });
    workerRef.current = worker;
    return worker;
  }, [runCloudSolve]);

  const dispatchSolve = useCallback(
    (decoded: DecodedPhotoBuffer, params: SolveDispatchParams, forceLocal = false) => {
      cloudAbortRef.current?.abort();
      forceLocalOnceRef.current = forceLocal;
      const effectiveMode = params.solveMode ?? stateRef.current.solveMode;
      const runOnline = !forceLocal && isOnlineSolveActive(effectiveMode);
      const worker = ensureWorker();
      const requestId = activeRequestIdRef.current + 1;
      activeRequestIdRef.current = requestId;
      const autoMaskHorizon = params.maskMode === "auto";
      const explicitMask = autoMaskHorizon ? 0 : Math.max(0, Math.min(55, Math.round(params.maskMode)));
      const { deg: resolvedHint, source: fovHintSource } = resolveFovHint(params.mode, decoded.exif);
      const extraReferenceBodies = buildPlanetsForPhoto(params.planetsTimestampMs, decoded.exif);

      setState((prev) => ({
        ...prev,
        status: "extracting",
        solvedOn: null,
        cloudPayloadBytes: null,
        publishTicket: null,
        solveMode: effectiveMode,
        photoName: decoded.photoName,
        isFits: decoded.isFits,
        previewUrl: decoded.previewUrl,
        imageElement: decoded.imageElement,
        width: decoded.width,
        height: decoded.height,
        decodeMaxDimPx: params.maxDimPx,
        horizonMaskMode: params.maskMode,
        horizonMaskBottomPct: autoMaskHorizon ? 0 : explicitMask,
        excludeRects: params.excludeRects,
        parityMode: params.parityMode,
        channelMode: params.channelMode,
        useDeepIndex: params.useDeepIndex,
        deepSearch: params.deepSearch,
        attemptedPacksCount: 0,
        bestNearMissSource: null,
        bestNearMissScore: null,
        hintedFovMode: params.mode,
        resolvedFovHintDeg: resolvedHint,
        fovHintSource,
        planetsTimestampMs: params.planetsTimestampMs,
        exif: decoded.exif,
        solution: null,
        annotations: null,
        failureReason: null,
        errorMessage: null
      }));

      const urls = resolveCatalogUrls();
      const rgbaBuffer = decoded.rgbaCopy.slice().buffer;
      const linearLumBuffer = decoded.linearLumCopy ? decoded.linearLumCopy.slice().buffer : undefined;
      const transfer: Transferable[] = linearLumBuffer ? [rgbaBuffer, linearLumBuffer] : [rgbaBuffer];
      const req: PlateSolverWorkerRequest = {
        type: "SOLVE_PHOTO",
        requestId,
        wideIndexUrl: urls.wideIndexUrl,
        midIndexUrl: urls.midIndexUrl,
        deepIndexUrl: urls.deepIndexUrl,
        starsBinUrl: urls.starsBinUrl,
        starNamesUrl: urls.starNamesUrl,
        wasmUrl: urls.wasmUrl,
        rgbaBuffer,
        ...(linearLumBuffer ? { linearLumBuffer } : {}),
        width: decoded.width,
        height: decoded.height,
        horizonMaskBottomPct: explicitMask,
        autoMaskHorizon,
        excludeRects: params.excludeRects,
        channelMode: params.channelMode,
        extractOnly: runOnline,
        useDeepIndex: params.useDeepIndex,
        deepSearch: params.deepSearch,
        packBaseUrl: getPlatePackBaseUrl(),
        installedTychoPacks: getInstalledTychoPackIds(),
        hintedVerticalFovDeg: resolvedHint,
        fovHintSource,
        parityMode: params.parityMode,
        extraReferenceBodies,
        constellations: optionsRef.current.getConstellations(),
        dsos: optionsRef.current.getDsos()
      };
      worker.postMessage(req, transfer);
    },
    [ensureWorker]
  );

  dispatchSolveRef.current = dispatchSolve;

  const warmIndex = useCallback(() => {
    if (isOnlineSolveActive(stateRef.current.solveMode)) {
      prewarmCloudSolver();
      return;
    }
    const worker = ensureWorker();
    const urls = resolveCatalogUrls();
    const req: PlateSolverWorkerRequest = {
      type: "WARM_INDEX",
      wideIndexUrl: urls.wideIndexUrl,
      starsBinUrl: urls.starsBinUrl,
      starNamesUrl: urls.starNamesUrl,
      wasmUrl: urls.wasmUrl
    };
    worker.postMessage(req);
  }, [ensureWorker]);

  const solvePhotoSource = useCallback(
    async (
      source: File | string,
      label?: string,
      fovMode: PlateFovHintMode = "auto",
      explicitTimestampMs?: number | null
    ): Promise<void> => {
      const decodeToken = activeDecodeTokenRef.current + 1;
      activeDecodeTokenRef.current = decodeToken;
      activeRequestIdRef.current += 1;
      autoRetriedHighResRef.current = false;
      cloudAbortRef.current?.abort();

      setState((prev) => ({
        ...prev,
        status: "decoding",
        solvedOn: null,
        cloudPayloadBytes: null,
        photoName: typeof source === "string" ? (label ?? "Skyra Sky Snapshot") : source.name,
        sourceListInfo: null,
        isRestored: false,
        decodeMaxDimPx: DEFAULT_DECODE_DIMENSION_PX,
        excludeRects: [],
        useDeepIndex: false,
        deepSearch: false,
        attemptedPacksCount: 0,
        bestNearMissSource: null,
        bestNearMissScore: null,
        hintedFovMode: fovMode,
        solution: null,
        annotations: null,
        extraction: null,
        failureReason: null,
        errorMessage: null
      }));

      try {
        const decoded = await decodeSourcePhoto(source, label, DEFAULT_DECODE_DIMENSION_PX);
        if (decodeToken !== activeDecodeTokenRef.current) {
          if (decoded.isObjectUrl) URL.revokeObjectURL(decoded.previewUrl);
          return;
        }
        const prevDecoded = cachedPhotoRef.current;
        if (prevDecoded?.isObjectUrl) {
          URL.revokeObjectURL(prevDecoded.previewUrl);
        }
        if (restoredObjectUrlRef.current) {
          URL.revokeObjectURL(restoredObjectUrlRef.current);
          restoredObjectUrlRef.current = null;
        }
        cachedPhotoRef.current = decoded;
        const planetsTimeMs =
          explicitTimestampMs !== undefined
            ? explicitTimestampMs
            : decoded.exif?.dateTimeMs ?? null;
        dispatchSolve(decoded, {
          mode: fovMode,
          maskMode: stateRef.current.horizonMaskMode,
          excludeRects: [],
          parityMode: stateRef.current.parityMode,
          channelMode: stateRef.current.channelMode,
          useDeepIndex: false,
          deepSearch: false,
          planetsTimestampMs: planetsTimeMs,
          maxDimPx: DEFAULT_DECODE_DIMENSION_PX
        });
      } catch (err: unknown) {
        if (decodeToken !== activeDecodeTokenRef.current) return;
        const message = err instanceof Error ? err.message : "Failed to load sky photo.";
        setState((prev) => ({
          ...prev,
          status: "error",
          errorMessage: message
        }));
      }
    },
    [dispatchSolve]
  );

  const retryCurrent = useCallback(
    (patch: Partial<SolveDispatchParams>, forceLocal = false) => {
      const cached = cachedPhotoRef.current;
      const curr = stateRef.current;
      const next: SolveDispatchParams = {
        mode: patch.mode ?? curr.hintedFovMode,
        maskMode: patch.maskMode ?? curr.horizonMaskMode,
        excludeRects: patch.excludeRects ?? curr.excludeRects,
        parityMode: patch.parityMode ?? curr.parityMode,
        channelMode: patch.channelMode ?? curr.channelMode,
        useDeepIndex: patch.useDeepIndex ?? curr.useDeepIndex,
        deepSearch: patch.deepSearch ?? curr.deepSearch,
        planetsTimestampMs: patch.planetsTimestampMs !== undefined ? patch.planetsTimestampMs : curr.planetsTimestampMs,
        maxDimPx: patch.maxDimPx ?? curr.decodeMaxDimPx,
        solveMode: patch.solveMode ?? curr.solveMode
      };
      if (!cached) {
        setState((prev) => ({
          ...prev,
          hintedFovMode: next.mode,
          horizonMaskMode: next.maskMode,
          horizonMaskBottomPct: next.maskMode === "auto" ? 0 : Math.max(0, Math.min(55, Math.round(next.maskMode))),
          excludeRects: next.excludeRects,
          parityMode: next.parityMode,
          channelMode: next.channelMode,
          useDeepIndex: next.useDeepIndex,
          deepSearch: next.deepSearch,
          planetsTimestampMs: next.planetsTimestampMs,
          solveMode: next.solveMode ?? prev.solveMode
        }));
        return;
      }
      dispatchSolve(cached, next, forceLocal);
    },
    [dispatchSolve]
  );

  const solveSourceListFile = useCallback(
    async (file: File, fovMode: PlateFovHintMode = "auto"): Promise<void> => {
      const decodeToken = activeDecodeTokenRef.current + 1;
      activeDecodeTokenRef.current = decodeToken;
      activeRequestIdRef.current += 1;
      autoRetriedHighResRef.current = false;
      cloudAbortRef.current?.abort();
      setState((prev) => ({
        ...prev,
        status: "decoding",
        solvedOn: null,
        cloudPayloadBytes: null,
        photoName: file.name,
        sourceListInfo: { payloadBytes: file.size, format: file.name.toLowerCase().endsWith(".json") ? "json" : "csv", inferredDimensions: false },
        isRestored: false,
        solution: null,
        annotations: null,
        extraction: null,
        failureReason: null,
        errorMessage: null
      }));
      try {
        const text = await file.text();
        if (decodeToken !== activeDecodeTokenRef.current) return;
        const parsed = parseSourceListText(text);
        const { width, height, stars } = parsed.extraction;
        // Render synthetic dark starfield preview so annotations align cleanly over uploaded (x, y, flux) points.
        const maxDraw = 1280;
        const scale = Math.min(1, maxDraw / Math.max(width, height));
        const cw = Math.max(64, Math.round(width * scale));
        const ch = Math.max(64, Math.round(height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext("2d");
        let previewUrl = "";
        if (ctx) {
          ctx.fillStyle = "#080d18";
          ctx.fillRect(0, 0, cw, ch);
          const maxFlux = Math.max(1, stars[0]?.flux ?? 1);
          for (const s of stars) {
            const r = Math.max(1, Math.min(4.2, 1.1 + Math.sqrt(s.flux / maxFlux) * 3.1));
            ctx.fillStyle = `rgba(226, 232, 240, ${Math.min(1, 0.35 + (s.flux / maxFlux) * 0.65).toFixed(2)})`;
            ctx.beginPath();
            ctx.arc(s.x * scale, s.y * scale, r, 0, Math.PI * 2);
            ctx.fill();
          }
          previewUrl = canvas.toDataURL("image/png");
        }
        cloudAbortRef.current?.abort();
        forceLocalOnceRef.current = false;
        const requestId = activeRequestIdRef.current + 1;
        activeRequestIdRef.current = requestId;
        const img = new Image();
        img.src = previewUrl;
        await img.decode().catch(() => undefined);
        if (decodeToken !== activeDecodeTokenRef.current) return;
        const { deg: resolvedHint, source: fovHintSource } = resolveFovHint(fovMode, null);
        const currMode = stateRef.current.solveMode;
        const runOnline = isOnlineSolveActive(currMode);
        setState((prev) => ({
          ...prev,
          status: runOnline ? "cloud-solving" : "solving",
          photoName: file.name,
          isFits: false,
          sourceListInfo: { payloadBytes: file.size, format: parsed.format, inferredDimensions: parsed.inferredDimensions },
          previewUrl: previewUrl || null,
          imageElement: previewUrl ? img : null,
          width,
          height,
          decodeMaxDimPx: Math.max(width, height),
          horizonMaskMode: 0,
          horizonMaskBottomPct: 0,
          excludeRects: [],
          hintedFovMode: fovMode,
          resolvedFovHintDeg: resolvedHint,
          fovHintSource,
          exif: null,
          extraction: parsed.extraction,
          solution: null,
          annotations: null,
          failureReason: null,
          errorMessage: null
        }));
        if (runOnline) {
          void runCloudSolve(
            parsed.extraction,
            requestId,
            width,
            height,
            resolvedHint,
            fovHintSource,
            stateRef.current.parityMode,
            false,
            false,
            null,
            null,
            false,
            null,
            null,
            0
          );
          return;
        }
        const worker = ensureWorker();
        const urls = resolveCatalogUrls();
        const emptyBuf = new ArrayBuffer(0);
        const req: PlateSolverWorkerRequest = {
          type: "SOLVE_PHOTO",
          requestId,
          wideIndexUrl: urls.wideIndexUrl,
          midIndexUrl: urls.midIndexUrl,
          deepIndexUrl: urls.deepIndexUrl,
          starsBinUrl: urls.starsBinUrl,
          starNamesUrl: urls.starNamesUrl,
          wasmUrl: urls.wasmUrl,
          rgbaBuffer: emptyBuf,
          preExtracted: parsed.extraction,
          width,
          height,
          horizonMaskBottomPct: 0,
          autoMaskHorizon: false,
          excludeRects: [],
          channelMode: "auto",
          useDeepIndex: false,
          packBaseUrl: getPlatePackBaseUrl(),
          installedTychoPacks: getInstalledTychoPackIds(),
          hintedVerticalFovDeg: resolvedHint,
          fovHintSource,
          parityMode: stateRef.current.parityMode,
          extraReferenceBodies: [],
          constellations: optionsRef.current.getConstellations(),
          dsos: optionsRef.current.getDsos()
        };
        worker.postMessage(req, [emptyBuf]);
      } catch (err: unknown) {
        if (decodeToken !== activeDecodeTokenRef.current) return;
        setState((prev) => ({
          ...prev,
          status: "error",
          errorMessage: err instanceof Error ? err.message : "Failed to parse source list."
        }));
      }
    },
    [ensureWorker, runCloudSolve]
  );

  const retryWithFovHint = useCallback((mode: PlateFovHintMode) => {
    const resetDeep = typeof mode === "number" && mode >= 12;
    retryCurrent({ mode, ...(resetDeep ? { useDeepIndex: false } : {}) });
  }, [retryCurrent]);

  const retryWithHorizonMask = useCallback((maskMode: HorizonMaskMode) => {
    const normalized: HorizonMaskMode =
      maskMode === "auto" ? "auto" : Math.max(0, Math.min(55, Math.round(maskMode)));
    retryCurrent({ maskMode: normalized });
  }, [retryCurrent]);

  const retryWithExcludeRects = useCallback((excludeRects: readonly NormalizedMaskRect[]) => {
    retryCurrent({ excludeRects });
  }, [retryCurrent]);

  const getRawSourceFile = useCallback((): File | null => {
    const raw = cachedPhotoRef.current?.rawSource;
    return raw instanceof File ? raw : null;
  }, []);

  const retryWithParityMode = useCallback((parityMode: PlateParityMode) => {
    retryCurrent({ parityMode });
  }, [retryCurrent]);

  const retryWithChannelMode = useCallback((channelMode: ExtractionChannelMode) => {
    retryCurrent({ channelMode });
  }, [retryCurrent]);

  const retryWithDeepIndex = useCallback((useDeepIndex: boolean) => {
    retryCurrent({ useDeepIndex });
  }, [retryCurrent]);

  const retryWithDeepSearch = useCallback(() => {
    retryCurrent({ deepSearch: true });
  }, [retryCurrent]);

  const retryWithPlanetsTimestamp = useCallback((timestampMs: number | null) => {
    retryCurrent({ planetsTimestampMs: timestampMs });
  }, [retryCurrent]);

  const retryWithCloudSolve = useCallback(() => {
    const curr = stateRef.current;
    if (!curr.extraction || curr.extraction.stars.length < 5 || !hasCloudSolverConfigured()) return;
    const reqId = activeRequestIdRef.current + 1;
    activeRequestIdRef.current = reqId;
    void runCloudSolve(
      curr.extraction,
      reqId,
      curr.width,
      curr.height,
      curr.resolvedFovHintDeg,
      curr.fovHintSource,
      curr.parityMode,
      true,
      true,
      curr.planetsTimestampMs,
      curr.exif,
      false,
      curr.bestNearMissSource,
      curr.bestNearMissScore,
      curr.attemptedPacksCount
    );
  }, [runCloudSolve]);

  const changeSolveMode = useCallback((mode: SolveExecutionMode) => {
    const nextMode: SolveExecutionMode =
      mode === "online" && !hasCloudSolverConfigured() ? "offline" : mode;
    setSolverMode(nextMode);
    setState((prev) => ({ ...prev, solveMode: nextMode }));
    if (nextMode === "offline") {
      const worker = ensureWorker();
      const urls = resolveCatalogUrls();
      worker.postMessage({
        type: "WARM_INDEX",
        wideIndexUrl: urls.wideIndexUrl,
        starsBinUrl: urls.starsBinUrl,
        starNamesUrl: urls.starNamesUrl,
        wasmUrl: urls.wasmUrl
      } satisfies PlateSolverWorkerRequest);
    }
    if (cachedPhotoRef.current) {
      retryCurrent({ solveMode: nextMode }, nextMode === "offline");
    }
  }, [ensureWorker, retryCurrent]);

  const invalidateExternalPacks = useCallback(() => {
    workerRef.current?.postMessage({ type: "INVALIDATE_PACKS" } satisfies PlateSolverWorkerRequest);
  }, []);

  const openHistoryEntry = useCallback(async (entry: SolveHistoryEntry): Promise<void> => {
    const decodeToken = activeDecodeTokenRef.current + 1;
    activeDecodeTokenRef.current = decodeToken;
    activeRequestIdRef.current += 1;
    autoRetriedHighResRef.current = false;
    cloudAbortRef.current?.abort();

    const prevCached = cachedPhotoRef.current;
    if (prevCached?.isObjectUrl) URL.revokeObjectURL(prevCached.previewUrl);
    cachedPhotoRef.current = null;
    if (restoredObjectUrlRef.current) {
      URL.revokeObjectURL(restoredObjectUrlRef.current);
      restoredObjectUrlRef.current = null;
    }

    const srcUrl =
      entry.analysisImageUrl ??
      entry.thumbnailUrl ??
      renderFallbackPlateCanvasUrl(entry.width || 1280, entry.height || 960);
    const img = await loadImageElement(srcUrl).catch(() => null);
    if (decodeToken !== activeDecodeTokenRef.current) return;

    const solution =
      entry.savedSolution ??
      reconstructPlateSolution({
        centerRaHours: entry.centerRaHours,
        centerDecDeg: entry.centerDecDeg,
        fovWidthDeg: entry.fovWidthDeg,
        fovHeightDeg: entry.fovHeightDeg,
        rollDeg: entry.rollDeg,
        parity: entry.parity ?? 1,
        width: entry.width,
        height: entry.height,
        matchedInliers: entry.matchedInliers ?? 16,
        logOddsScore: entry.logOddsScore ?? 60,
        residualRmsPx: entry.residualRmsPx,
        ...(entry.indexSource ? { indexSource: entry.indexSource } : {}),
        ...(entry.unmatchedTransients ? { unmatchedTransients: entry.unmatchedTransients } : {})
      });
    const annotations = projectOverlayAnnotations(
      solution.projection,
      optionsRef.current.getConstellations(),
      optionsRef.current.getDsos(),
      42
    );

    setState((curr) => ({
      ...INITIAL_STATE,
      solveMode: curr.solveMode,
      indexReady: curr.indexReady,
      indexQuadCount: curr.indexQuadCount,
      indexStarCount: curr.indexStarCount,
      indexSource: toPlateIndexSource(solution.indexSource ?? entry.indexSource) ?? curr.indexSource,
      status: "solved",
      solvedOn: "local",
      photoName: entry.photoName,
      previewUrl: img ? srcUrl : null,
      imageElement: img,
      width: solution.projection.width,
      height: solution.projection.height,
      parityMode: solution.parity === -1 ? "mirrored" : "normal",
      extraction: entry.savedExtraction ?? null,
      solution,
      annotations,
      isRestored: true
    }));
  }, []);

  const openGalleryPlate = useCallback(async (plate: GalleryPlateView): Promise<void> => {
    const decodeToken = activeDecodeTokenRef.current + 1;
    activeDecodeTokenRef.current = decodeToken;
    activeRequestIdRef.current += 1;
    autoRetriedHighResRef.current = false;
    cloudAbortRef.current?.abort();

    const prevCached = cachedPhotoRef.current;
    if (prevCached?.isObjectUrl) URL.revokeObjectURL(prevCached.previewUrl);
    cachedPhotoRef.current = null;
    if (restoredObjectUrlRef.current) {
      URL.revokeObjectURL(restoredObjectUrlRef.current);
      restoredObjectUrlRef.current = null;
    }

    setState((prev) => ({
      ...prev,
      status: "decoding",
      photoName: plate.title,
      errorMessage: null
    }));

    const mediaUrl = resolveGalleryMediaUrl(plate.displayUrl);
    let objectUrl: string | null = null;
    try {
      const headers: Record<string, string> = {};
      if (plate.visibility === "private") {
        const token = await getFirebaseIdToken();
        if (token) headers["Authorization"] = `Bearer ${token}`;
      }
      const res = await fetch(mediaUrl, { headers, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`Could not load gallery plate image (${String(res.status)}).`);
      const blob = await res.blob();
      objectUrl = URL.createObjectURL(blob);
    } catch {
      objectUrl = null;
    }

    if (decodeToken !== activeDecodeTokenRef.current) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      return;
    }

    const finalUrl = objectUrl ?? mediaUrl;
    const img = await loadImageElement(finalUrl).catch(() => null);
    if (decodeToken !== activeDecodeTokenRef.current) {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      return;
    }
    if (objectUrl) {
      restoredObjectUrlRef.current = objectUrl;
    }

    const imgW = img?.naturalWidth || 1280;
    const aspect = plate.fovWDeg > 0 && plate.fovHDeg > 0 ? plate.fovWDeg / plate.fovHDeg : 4 / 3;
    const imgH = img?.naturalHeight || Math.max(240, Math.round(imgW / aspect));
    const idxKind = normalizePlateIndexSource(plate.indexSource);
    const solution = reconstructPlateSolution({
      centerRaHours: plate.raDeg / 15,
      centerDecDeg: plate.decDeg,
      fovWidthDeg: plate.fovWDeg,
      fovHeightDeg: plate.fovHDeg,
      rollDeg: plate.rollDeg,
      parity: plate.parity,
      width: imgW,
      height: imgH,
      matchedInliers: plate.matchedInliers,
      logOddsScore: plate.logOddsScore,
      residualRmsPx: plate.residualRmsPx,
      ...(idxKind ? { indexSource: idxKind } : {})
    });
    const annotations = projectOverlayAnnotations(
      solution.projection,
      optionsRef.current.getConstellations(),
      optionsRef.current.getDsos(),
      42
    );

    setState((curr) => ({
      ...INITIAL_STATE,
      solveMode: curr.solveMode,
      indexReady: curr.indexReady,
      indexQuadCount: curr.indexQuadCount,
      indexStarCount: curr.indexStarCount,
      indexSource: toPlateIndexSource(idxKind) ?? curr.indexSource,
      status: "solved",
      solvedOn: "cloud",
      photoName: plate.title,
      previewUrl: img ? finalUrl : null,
      imageElement: img,
      width: imgW,
      height: imgH,
      parityMode: plate.parity === -1 ? "mirrored" : "normal",
      solution,
      annotations,
      isRestored: true
    }));
  }, []);

  const clearPhoto = useCallback(() => {
    activeDecodeTokenRef.current += 1;
    activeRequestIdRef.current += 1;
    autoRetriedHighResRef.current = false;
    cloudAbortRef.current?.abort();
    const prev = cachedPhotoRef.current;
    if (prev?.isObjectUrl) {
      URL.revokeObjectURL(prev.previewUrl);
    }
    cachedPhotoRef.current = null;
    if (restoredObjectUrlRef.current) {
      URL.revokeObjectURL(restoredObjectUrlRef.current);
      restoredObjectUrlRef.current = null;
    }
    setState((curr) => ({
      ...INITIAL_STATE,
      solveMode: curr.solveMode,
      indexReady: curr.indexReady,
      indexQuadCount: curr.indexQuadCount,
      indexStarCount: curr.indexStarCount,
      indexSource: curr.indexSource
    }));
  }, []);

  useEffect(() => {
    return () => {
      cloudAbortRef.current?.abort();
      const prev = cachedPhotoRef.current;
      if (prev?.isObjectUrl) {
        URL.revokeObjectURL(prev.previewUrl);
      }
      cachedPhotoRef.current = null;
      if (restoredObjectUrlRef.current) {
        URL.revokeObjectURL(restoredObjectUrlRef.current);
        restoredObjectUrlRef.current = null;
      }
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  return {
    ...state,
    warmIndex,
    solvePhotoSource,
    solveSourceListFile,
    retryWithFovHint,
    retryWithHorizonMask,
    retryWithExcludeRects,
    getRawSourceFile,
    retryWithParityMode,
    retryWithChannelMode,
    retryWithDeepIndex,
    retryWithDeepSearch,
    retryWithCloudSolve,
    changeSolveMode,
    retryWithPlanetsTimestamp,
    invalidateExternalPacks,
    openHistoryEntry,
    openGalleryPlate,
    clearPhoto
  };
}
