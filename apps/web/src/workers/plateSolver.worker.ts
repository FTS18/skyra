import {
  buildStarQuadIndex,
  decodeBinaryQuadIndex,
  decodeStarCatalog,
  extractStarsFromRgba,
  filterTransientsAgainstCatalogs,
  projectOverlayAnnotations,
  registerWasmAstrometryKernel,
  solveSkyPhotoFromDetections,
  type PlateSolveOutcome,
  type StarExtractionResult,
  type StarQuadIndex
} from "@skyra/astro-core";
import { fetchChunkedBinaryBuffer } from "../lib/chunkedBinaryFetch.ts";
import { loadInstalledPackBuffer, type TychoPackId } from "../lib/platePackStore.ts";
import initWasmAstrometry, {
  attach_verifier_data as wasmAttachVerifierData,
  get_out_ptr as wasmGetOutPtr,
  load_kd_tree as wasmLoadKdTree,
  query_and_verify_quad_candidates_ptr as wasmQueryAndVerifyQuadCandidatesPtr,
  query_loaded_kd_tree_4d_ptr as wasmQueryLoadedKdTree4dPtr,
  unload_kd_tree as wasmUnloadKdTree
} from "./wasm/skyra_wasm_astrometry.js";
import type {
  PlateIndexSource,
  PlateSolverProgressStage,
  PlateSolverWorkerRequest,
  PlateSolverWorkerResponse
} from "./plateSolverProtocol.ts";

interface WorkerScope {
  postMessage: (message: PlateSolverWorkerResponse, transfer?: Transferable[]) => void;
  addEventListener: (
    type: "message",
    listener: (event: MessageEvent<PlateSolverWorkerRequest>) => void
  ) => void;
}

interface CachedIndexBundle {
  readonly index: StarQuadIndex;
  readonly source: PlateIndexSource;
  readonly buildTimeMs: number;
}

type SolverPackKey = "wide" | "mid" | "deep" | TychoPackId;

const MIN_BLIND_STARS_FOR_SOLVE = 7;
const MIN_ASSISTED_STARS_FOR_SOLVE = 5;
const MAX_OVERLAY_DSOS = 42;
const WIDE_TIMEOUT_MS = 6500;
const MID_TIMEOUT_MS = 6500;
const DEEP_TIMEOUT_MS = 8500;
const TYCHO_TIMEOUT_MS = 9500;
const TYCHO_05_TIMEOUT_MS = 12000;
const GAIA_03_TIMEOUT_MS = 22000;

const scope = globalThis as unknown as WorkerScope;

const indexCache = new Map<string, Promise<CachedIndexBundle>>();
let cachedNamesUrl: string | null = null;
let cachedNamesPromise: Promise<Record<string, string>> | null = null;
let wasmInitPromise: Promise<void> | null = null;
let latestSolveRequestId = 0;
let pendingQueue: Promise<void> = Promise.resolve();

function ensureWasmKernel(wasmUrl?: string): Promise<void> {
  if (wasmInitPromise || !wasmUrl) return wasmInitPromise ?? Promise.resolve();
  wasmInitPromise = initWasmAstrometry({ module_or_path: wasmUrl })
    .then((output) => {
      registerWasmAstrometryKernel({
        memory: output.memory,
        load_kd_tree: wasmLoadKdTree,
        attach_verifier_data: wasmAttachVerifierData,
        unload_kd_tree: wasmUnloadKdTree,
        get_out_ptr: wasmGetOutPtr,
        query_loaded_kd_tree_4d_ptr: wasmQueryLoadedKdTree4dPtr,
        query_and_verify_quad_candidates_ptr: wasmQueryAndVerifyQuadCandidatesPtr
      });
    })
    .catch((err: unknown) => {
      console.warn("[plate-solver] WASM kernel unavailable, using JS fallback:", err);
      registerWasmAstrometryKernel(null);
    });
  return wasmInitPromise;
}

function emitProgress(requestId: number | null, stage: PlateSolverProgressStage): void {
  if (requestId === null) return;
  scope.postMessage({ type: "PROGRESS", requestId, stage });
}

function ensureNames(url: string): Promise<Record<string, string>> {
  if (cachedNamesPromise && cachedNamesUrl === url) return cachedNamesPromise;
  cachedNamesUrl = url;
  const loader = (async (): Promise<Record<string, string>> => {
    try {
      const res = await fetch(url);
      if (!res.ok) return {};
      const parsed: unknown = await res.json();
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") result[k] = v;
      }
      return result;
    } catch {
      return {};
    }
  })();
  cachedNamesPromise = loader;
  return loader;
}

async function fetchPrebuiltIndex(
  url: string,
  source: SolverPackKey,
  packBaseUrl?: string | null
): Promise<CachedIndexBundle> {
  const isTycho =
    source === "gaia_03" || source === "tycho_05" || source === "tycho_10" || source === "tycho_20";
  const buffer = isTycho
    ? await loadInstalledPackBuffer(source, packBaseUrl)
    : url.endsWith(".chunks.json")
      ? await fetchChunkedBinaryBuffer(url)
      : await (async () => {
          const res = await fetch(url);
          if (!res.ok) {
            throw new Error(`Pre-built ${source} plate index fetch failed (${String(res.status)})`);
          }
          return res.arrayBuffer();
        })();
  if (!buffer) {
    throw new Error(`Optional ${source} pack is not cached locally.`);
  }
  const t0 = performance.now();
  const index = decodeBinaryQuadIndex(buffer);
  const buildTimeMs = Math.round(performance.now() - t0);
  return { index, source, buildTimeMs };
}

function ensureIndexPack(
  source: SolverPackKey,
  url: string,
  starsBinUrl: string,
  requestId: number | null,
  packBaseUrl?: string | null
): Promise<CachedIndexBundle> {
  const cacheKey = `${source}|${url}`;
  const existing = indexCache.get(cacheKey);
  if (existing) return existing;

  const isTycho =
    source === "gaia_03" || source === "tycho_05" || source === "tycho_10" || source === "tycho_20";
  const loader = (async (): Promise<CachedIndexBundle> => {
    emitProgress(
      requestId,
      isTycho ? "loading-tycho" : source === "deep" ? "loading-deep" : source === "mid" ? "loading-mid" : "loading-catalog"
    );
    let bundle: CachedIndexBundle;
    try {
      bundle = await fetchPrebuiltIndex(url, source, packBaseUrl);
    } catch (err: unknown) {
      if (source !== "wide") throw err;
      // Fallback gracefully to runtime-built 8.9k index if wide binary pack is absent.
      const binRes = await fetch(starsBinUrl);
      if (!binRes.ok) {
        throw new Error(`Star catalog fetch failed (${String(binRes.status)})`);
      }
      const buffer = await binRes.arrayBuffer();
      const catalog = decodeStarCatalog(buffer);
      emitProgress(requestId, "indexing");
      const t0 = performance.now();
      const index = buildStarQuadIndex(catalog);
      bundle = { index, source: "runtime", buildTimeMs: Math.round(performance.now() - t0) };
    }
    scope.postMessage({
      type: "INDEX_READY",
      indexedQuads: bundle.index.quadCount,
      starCount: bundle.index.stars.length,
      indexSource: bundle.source,
      buildTimeMs: bundle.buildTimeMs
    });
    return bundle;
  })();

  const tracked = loader.catch((err: unknown) => {
    if (indexCache.get(cacheKey) === tracked) {
      indexCache.delete(cacheKey);
    }
    throw err;
  });
  indexCache.set(cacheKey, tracked);
  return tracked;
}

function chooseIndexOrder(
  req: Extract<PlateSolverWorkerRequest, { readonly type: "SOLVE_PHOTO" }>
): readonly SolverPackKey[] {
  const installed = new Set<TychoPackId>(req.installedTychoPacks ?? []);
  const hint = req.hintedVerticalFovDeg;
  const pickTychoForFov = (fovDeg: number | null): TychoPackId[] => {
    const out: TychoPackId[] = [];
    // Include compact Gaia DR3 / Tycho-2 packs whose quad diameters overlap the hinted vertical FOV.
    if (fovDeg !== null && fovDeg <= 0.85 && installed.has("gaia_03")) out.push("gaia_03");
    if (fovDeg !== null && fovDeg <= 2.2 && installed.has("tycho_05")) out.push("tycho_05");
    if (fovDeg !== null && fovDeg <= 2.8 && installed.has("tycho_10")) out.push("tycho_10");
    if (fovDeg !== null && fovDeg <= 3.8 && installed.has("tycho_20")) out.push("tycho_20");
    if (out.length === 0 && (req.useDeepIndex || (fovDeg !== null && fovDeg <= 3.8))) {
      for (const id of ["tycho_20", "tycho_10", "tycho_05", "gaia_03"] as const) {
        if (installed.has(id)) out.push(id);
      }
    }
    return out;
  };
  if (req.useDeepIndex) return [...pickTychoForFov(hint), "deep", "mid", "wide"];
  if (req.fovHintSource !== "none" && hint !== null) {
    if (hint <= 3.8) return [...pickTychoForFov(hint), "deep", "mid"];
    if (hint <= 8.5) return ["mid", "deep", "wide"];
    return ["wide", "mid"];
  }
  // Auto / Blind: fast coarse-to-fine cascade across bundled packs, then optional Tycho-2 / Gaia DR3.
  const orderedTycho = (["tycho_20", "tycho_10", "tycho_05", "gaia_03"] as const).filter((id) => installed.has(id));
  return ["wide", "mid", "deep", ...orderedTycho];
}

async function processWarmIndex(
  req: Extract<PlateSolverWorkerRequest, { readonly type: "WARM_INDEX" }>
): Promise<void> {
  try {
    await Promise.all([
      ensureWasmKernel(req.wasmUrl),
      ensureIndexPack("wide", req.wideIndexUrl, req.starsBinUrl, null),
      ensureNames(req.starNamesUrl)
    ]);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to initialize star quad index.";
    scope.postMessage({ type: "WORKER_ERROR", requestId: null, message });
  }
}

async function processSolvePhoto(
  req: Extract<PlateSolverWorkerRequest, { readonly type: "SOLVE_PHOTO" }>
): Promise<void> {
  if (req.requestId < latestSolveRequestId) return;

  try {
    let extraction: StarExtractionResult;
    if (req.preExtracted) {
      extraction = req.preExtracted;
    } else {
      emitProgress(req.requestId, "extracting");
      const rgba = new Uint8ClampedArray(req.rgbaBuffer);
      const linearLum = req.linearLumBuffer ? new Float32Array(req.linearLumBuffer) : undefined;
      const isNarrowHint =
        req.fovHintSource !== "none" &&
        req.hintedVerticalFovDeg !== null &&
        req.hintedVerticalFovDeg <= 5.0;
      extraction = extractStarsFromRgba(rgba, req.width, req.height, {
        maxStars: isNarrowHint || req.useDeepIndex ? 800 : 480,
        horizonMaskBottomPct: req.horizonMaskBottomPct,
        autoMaskHorizon: req.autoMaskHorizon,
        excludeRects: req.excludeRects,
        channelMode: req.channelMode,
        ...(linearLum ? { linearLum } : {})
      });
    }

    if (req.requestId < latestSolveRequestId) return;

    const minRequired =
      req.fovHintSource !== "none" ? MIN_ASSISTED_STARS_FOR_SOLVE : MIN_BLIND_STARS_FOR_SOLVE;
    if (extraction.stars.length < minRequired) {
      if (!req.extractOnly) {
        void ensureIndexPack("wide", req.wideIndexUrl, req.starsBinUrl, null).catch(() => undefined);
        void ensureNames(req.starNamesUrl);
      }
      scope.postMessage({
        type: "SOLVE_RESULT",
        requestId: req.requestId,
        extraction,
        indexSource: req.useDeepIndex ? "deep" : "wide",
        indexQuadCount: 0,
        indexStarCount: 0,
        outcome: {
          ok: false,
          reason: "too_few_stars",
          message:
            req.fovHintSource === "none"
              ? `Only ${String(extraction.stars.length)} star-like sources detected; need at least ${String(minRequired)} sharp stars (or select an FOV hint for 5-star urban matching).`
              : `Only ${String(extraction.stars.length)} star-like sources detected; need at least ${String(minRequired)} sharp stars in the sky region.`
        },
        annotations: null
      });
      return;
    }

    if (req.extractOnly) {
      scope.postMessage({
        type: "SOLVE_RESULT",
        requestId: req.requestId,
        extraction,
        extractedOnly: true,
        indexSource: req.useDeepIndex ? "deep" : "wide",
        indexQuadCount: 0,
        indexStarCount: 0,
        outcome: {
          ok: false,
          reason: "no_pattern_match",
          message: "Extracted stars for cloud solve."
        },
        annotations: null
      });
      return;
    }

    const names = await ensureNames(req.starNamesUrl);
    await ensureWasmKernel(req.wasmUrl);
    const urlsByKind: Record<SolverPackKey, string> = {
      wide: req.wideIndexUrl,
      mid: req.midIndexUrl,
      deep: req.deepIndexUrl,
      gaia_03: "opfs://gaia_03.bin",
      tycho_05: "opfs://tycho_05.bin",
      tycho_10: "opfs://tycho_10.bin",
      tycho_20: "opfs://tycho_20.bin"
    };
    const hasInstalledTycho = (req.installedTychoPacks?.length ?? 0) > 0;
    const isDeepSearch = req.deepSearch === true;
    const isAutoCascade = req.fovHintSource === "none" && !req.useDeepIndex && !isDeepSearch;
    const timeoutByKind: Record<SolverPackKey, number> = isDeepSearch
      ? {
          wide: 28_000,
          mid: 28_000,
          deep: 32_000,
          gaia_03: 35_000,
          tycho_05: 35_000,
          tycho_10: 32_000,
          tycho_20: 32_000
        }
      : {
          wide: isAutoCascade && hasInstalledTycho ? 4500 : WIDE_TIMEOUT_MS,
          mid: isAutoCascade && hasInstalledTycho ? 5000 : MID_TIMEOUT_MS,
          deep: DEEP_TIMEOUT_MS,
          gaia_03: GAIA_03_TIMEOUT_MS,
          tycho_05: TYCHO_05_TIMEOUT_MS,
          tycho_10: TYCHO_TIMEOUT_MS,
          tycho_20: TYCHO_TIMEOUT_MS
        };

    const initialOrder = chooseIndexOrder(req);
    let order: readonly SolverPackKey[] = initialOrder;
    let primaryBundle: CachedIndexBundle | null = null;
    let solvedBundle: CachedIndexBundle | null = null;
    let bestMissBundle: CachedIndexBundle | null = null;
    const attemptedSources: SolverPackKey[] = [];
    const timedOutSources: SolverPackKey[] = [];
    const loadedBundles = new Map<SolverPackKey, CachedIndexBundle>();
    const unavailableKinds = new Set<SolverPackKey>();
    let bestMissOutcome: Extract<PlateSolveOutcome, { readonly ok: false }> | null = null;
    let finalOutcome: PlateSolveOutcome = {
      ok: false,
      reason: "no_pattern_match",
      message: "No catalog star pattern matched. Try entering an approximate FOV or capturing clearer stars."
    };

    // Fast interleaved Auto scale probe: sample top 160 quads per pack before committing full timeouts.
    if (isAutoCascade && initialOrder.length > 2) {
      const probeScores: { readonly kind: SolverPackKey; readonly rank: number; readonly idx: number }[] = [];
      for (let pi = 0; pi < initialOrder.length; pi += 1) {
        const kind = initialOrder[pi];
        if (!kind) continue;
        if (req.requestId < latestSolveRequestId) return;
        let bundle: CachedIndexBundle;
        try {
          bundle = await ensureIndexPack(kind, urlsByKind[kind], req.starsBinUrl, req.requestId, req.packBaseUrl);
        } catch (err: unknown) {
          unavailableKinds.add(kind);
          console.warn(`[plate-solver] Skipping ${kind} index during probe:`, err);
          continue;
        }
        loadedBundles.set(kind, bundle);
        if (!primaryBundle) primaryBundle = bundle;
        emitProgress(req.requestId, "solving");
        const probe = solveSkyPhotoFromDetections(extraction.stars, bundle.index, {
          width: req.width,
          height: req.height,
          hintedVerticalFovDeg: req.hintedVerticalFovDeg,
          fovHintSource: req.fovHintSource,
          parityMode: req.parityMode,
          indexSource: bundle.source,
          extraReferenceBodies: req.extraReferenceBodies,
          starNamesById: names,
          timeoutMs: 420,
          maxImageQuadsOverride: 160,
          skipWasmLoad: bundle.index.stars.length >= 400_000
        });
        if (probe.ok) {
          attemptedSources.push(kind);
          finalOutcome = probe;
          solvedBundle = bundle;
          break;
        }
        const pScore = probe.diagnostics?.bestScore ?? -1;
        const pInl = probe.diagnostics?.bestInliers ?? 0;
        probeScores.push({ kind, rank: pScore * 10 + pInl * 2, idx: pi });
      }
      if (!solvedBundle && probeScores.length > 0) {
        probeScores.sort((a, b) => (b.rank !== a.rank ? b.rank - a.rank : a.idx - b.idx));
        order = probeScores.map((p) => p.kind);
      }
    }

    for (const kind of solvedBundle ? [] : order) {
      if (unavailableKinds.has(kind)) continue;
      if (req.requestId < latestSolveRequestId) return;
      let bundle = loadedBundles.get(kind);
      if (!bundle) {
        try {
          bundle = await ensureIndexPack(kind, urlsByKind[kind], req.starsBinUrl, req.requestId, req.packBaseUrl);
        } catch (err: unknown) {
          console.warn(`[plate-solver] Skipping ${kind} index:`, err);
          continue;
        }
        loadedBundles.set(kind, bundle);
      }
      if (req.requestId < latestSolveRequestId) return;
      if (!primaryBundle) primaryBundle = bundle;
      attemptedSources.push(kind);
      emitProgress(req.requestId, "solving");
      const attempt = solveSkyPhotoFromDetections(extraction.stars, bundle.index, {
        width: req.width,
        height: req.height,
        hintedVerticalFovDeg: req.hintedVerticalFovDeg,
        fovHintSource: req.fovHintSource,
        parityMode: req.parityMode,
        indexSource: bundle.source,
        extraReferenceBodies: req.extraReferenceBodies,
        starNamesById: names,
        timeoutMs: timeoutByKind[kind],
        ...(isDeepSearch ? { deepSearch: true } : {})
      });
      finalOutcome = attempt;
      if (attempt.ok) {
        solvedBundle = bundle;
        break;
      }
      if (attempt.diagnostics?.timedOut) {
        timedOutSources.push(kind);
      }
      console.info("[plate-solver] miss", {
        index: kind,
        reason: attempt.reason,
        bestScore: attempt.diagnostics?.bestScore ?? null,
        scaleRatio: attempt.diagnostics?.scaleRatio ?? null,
        bestInliers: attempt.diagnostics?.bestInliers ?? 0,
        bestFovDeg: attempt.diagnostics?.bestFovDeg ?? null,
        testedQuads: attempt.diagnostics?.testedImageQuads ?? 0,
        testedCandidates: attempt.diagnostics?.testedCandidates ?? 0,
        timedOut: attempt.diagnostics?.timedOut ?? false,
        usedNmsFallback: attempt.diagnostics?.usedNmsFallback ?? false
      });
      const prevScore = bestMissOutcome?.diagnostics?.bestScore ?? -Infinity;
      const curScore = attempt.diagnostics?.bestScore ?? -Infinity;
      if (!bestMissOutcome || (curScore > 0 && curScore > prevScore)) {
        bestMissOutcome = attempt;
        bestMissBundle = bundle;
      }
      // Avoid burning 30s cascading narrow Tycho packs once a wide pack already found 30+ aligned stars.
      if (
        attempt.reason === "low_confidence" &&
        (attempt.diagnostics?.bestScore ?? 0) >= 80 &&
        (attempt.diagnostics?.bestInliers ?? 0) >= 30
      ) {
        break;
      }
    }

    if (req.requestId < latestSolveRequestId) return;
    // Prefer the solved pack, else the pack that achieved a positive score, else the primary bundle.
    const bestPositiveScore = (bestMissOutcome?.diagnostics?.bestScore ?? 0) > 0;
    const reportBundle = solvedBundle ?? (bestPositiveScore ? bestMissBundle : null) ?? primaryBundle;
    if (!finalOutcome.ok && bestPositiveScore && bestMissOutcome) {
      finalOutcome = bestMissOutcome;
    }
    if (!finalOutcome.ok && finalOutcome.reason === "no_pattern_match") {
      const notes: string[] = [];
      if (attemptedSources.length > 1) notes.push(`Checked: ${attemptedSources.join(" → ")}`);
      if (!bestPositiveScore && timedOutSources.length > 0) {
        notes.push(`Timed out on: ${timedOutSources.join(", ")} — pick an FOV hint for faster lock`);
      }
      if (notes.length > 0) {
        finalOutcome = {
          ...finalOutcome,
          message: `${finalOutcome.message} (${notes.join("; ")})`
        };
      }
    }

    let annotations = null;
    if (finalOutcome.ok) {
      // Cross-check candidate transients against deeper loaded packs (plus bundled deep) and known DSOs.
      if ((finalOutcome.solution.unmatchedTransients?.length ?? 0) > 0) {
        if (!loadedBundles.has("deep") && solvedBundle?.source !== "deep") {
          try {
            const deepBundle = await ensureIndexPack("deep", req.deepIndexUrl, req.starsBinUrl, null, req.packBaseUrl);
            loadedBundles.set("deep", deepBundle);
          } catch {
            // Skip deep cross-check if unavailable offline.
          }
        }
        const checkIndices: StarQuadIndex[] = [];
        for (const [k, b] of loadedBundles) {
          if (k !== solvedBundle?.source) checkIndices.push(b.index);
        }
        const filteredTr = filterTransientsAgainstCatalogs(
          finalOutcome.solution,
          checkIndices,
          req.dsos
        );
        finalOutcome = {
          ok: true,
          solution: {
            ...finalOutcome.solution,
            unmatchedTransients: filteredTr.kept
          }
        };
      }
      emitProgress(req.requestId, "projecting");
      annotations = projectOverlayAnnotations(
        finalOutcome.solution.projection,
        req.constellations,
        req.dsos,
        MAX_OVERLAY_DSOS
      );
    }

    scope.postMessage({
      type: "SOLVE_RESULT",
      requestId: req.requestId,
      extraction,
      outcome: finalOutcome,
      annotations,
      indexSource: reportBundle?.source ?? "wide",
      indexQuadCount: reportBundle?.index.quadCount ?? 0,
      indexStarCount: reportBundle?.index.stars.length ?? 0,
      attemptedPacksCount: attemptedSources.length,
      bestNearMissSource: bestPositiveScore ? (bestMissBundle?.source ?? null) : null,
      bestNearMissScore: bestPositiveScore ? (bestMissOutcome?.diagnostics?.bestScore ?? null) : null
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Plate solving failed unexpectedly.";
    scope.postMessage({
      type: "WORKER_ERROR",
      requestId: req.requestId,
      message
    });
  }
}

scope.addEventListener("message", (event) => {
  const msg = event.data;
  if (msg.type === "SOLVE_PHOTO") {
    latestSolveRequestId = Math.max(latestSolveRequestId, msg.requestId);
  }
  pendingQueue = pendingQueue.then(async () => {
    if (msg.type === "WARM_INDEX") {
      await processWarmIndex(msg);
    } else if (msg.type === "INVALIDATE_PACKS") {
      for (const key of Array.from(indexCache.keys())) {
        if (
          key.startsWith("tycho_20|") ||
          key.startsWith("tycho_10|") ||
          key.startsWith("tycho_05|") ||
          key.startsWith("gaia_03|")
        ) {
          indexCache.delete(key);
        }
      }
    } else {
      await processSolvePhoto(msg);
    }
  });
});
