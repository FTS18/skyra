import {
  filterTransientsAgainstCatalogs,
  isWasmAstrometryActive,
  solveSkyPhotoFromDetections,
  type DetectedStarBlob,
  type ExtraReferenceBody,
  type PlateFovHintSource,
  type PlateParityMode,
  type PlateSolveOutcome,
  type StarQuadIndex
} from "@skyra/astro-core";
import type { CloudPackId, CloudPackManager } from "./cloudPackManager.ts";
import { ensureNodeWasmKernel } from "./nodeWasmInit.ts";

export interface CloudSolveRequestInput {
  readonly width: number;
  readonly height: number;
  readonly stars: readonly DetectedStarBlob[];
  readonly hintedVerticalFovDeg: number | null;
  readonly fovHintSource: PlateFovHintSource;
  readonly parityMode: PlateParityMode;
  readonly useDeepIndex?: boolean | undefined;
  readonly deepSearch?: boolean | undefined;
  readonly preferCloudPacksOnly?: boolean | undefined;
  readonly extraReferenceBodies?: readonly ExtraReferenceBody[] | undefined;
}

export interface CloudSolveResponsePayload {
  readonly ok: boolean;
  readonly solvedOn: "cloud";
  readonly elapsedMs: number;
  readonly indexSource?: CloudPackId;
  readonly indexQuadCount?: number;
  readonly indexStarCount?: number;
  readonly attemptedPacksCount: number;
  readonly bestNearMissSource?: CloudPackId | null;
  readonly bestNearMissScore?: number | null;
  readonly outcome: PlateSolveOutcome;
}

export type CloudSolverStatus = {
  readonly available: boolean;
  readonly wasmActive: boolean;
  readonly queuedCount: number;
  readonly heapUsedMb: number;
  readonly rssMb: number;
} & ReturnType<CloudPackManager["getStatus"]>;

export interface CloudSolverService {
  warmBaseline(): Promise<void>;
  getStatus(): CloudSolverStatus;
  solve(input: CloudSolveRequestInput): Promise<CloudSolveResponsePayload>;
}

const MAX_QUEUE_DEPTH = 12;

export class CloudSolverBusyError extends Error {
  public constructor() {
    super("Cloud plate solver queue is busy; please retry in a few seconds.");
  }
}

export class CloudPlateSolver implements CloudSolverService {
  public readonly packs: CloudPackManager;
  private queueTail: Promise<void> = Promise.resolve();
  private queuedCount = 0;
  private wasmReady = false;

  public constructor(packs: CloudPackManager) {
    this.packs = packs;
  }

  public async warmBaseline(): Promise<void> {
    this.wasmReady = await ensureNodeWasmKernel(this.packs.wasmPkgDir);
    await Promise.allSettled([
      this.packs.loadStarNames(),
      this.packs.loadDsos(),
      this.packs.getIndex("wide"),
      this.packs.getIndex("mid"),
      this.packs.getIndex("deep"),
      this.packs.getIndex("tycho_20")
    ]);
  }

  public getStatus(): CloudSolverStatus {
    const mem = process.memoryUsage();
    return {
      available: true,
      wasmActive: this.wasmReady || isWasmAstrometryActive(),
      queuedCount: this.queuedCount,
      heapUsedMb: Math.round(mem.heapUsed / (1024 * 1024)),
      rssMb: Math.round(mem.rss / (1024 * 1024)),
      ...this.packs.getStatus()
    };
  }

  public solve(input: CloudSolveRequestInput): Promise<CloudSolveResponsePayload> {
    if (this.queuedCount >= MAX_QUEUE_DEPTH) {
      return Promise.reject(new CloudSolverBusyError());
    }
    this.queuedCount += 1;
    const job = this.queueTail.then(async () => {
      try {
        return await this.runSolve(input);
      } finally {
        this.queuedCount = Math.max(0, this.queuedCount - 1);
      }
    });
    this.queueTail = job.then(
      () => undefined,
      () => undefined
    );
    return job;
  }

  private choosePackOrder(input: CloudSolveRequestInput): readonly CloudPackId[] {
    const enabled = (id: CloudPackId) => this.packs.enabledPacks.has(id);
    const hint = input.hintedVerticalFovDeg;
    const pickDeepTiers = (fovDeg: number | null): CloudPackId[] => {
      const out: CloudPackId[] = [];
      // Include Gaia DR3 up to 1.8 deg vertical hints because deep narrowband fields (e.g. 1.5x0.95 deg Veil) need G<=13 stars.
      if (fovDeg !== null && fovDeg <= 0.85 && enabled("gaia_03")) out.push("gaia_03");
      if (fovDeg !== null && fovDeg <= 2.2 && enabled("tycho_05")) out.push("tycho_05");
      if (fovDeg !== null && fovDeg <= 2.8 && enabled("tycho_10")) out.push("tycho_10");
      if (fovDeg !== null && fovDeg <= 3.8 && enabled("tycho_20")) out.push("tycho_20");
      if (fovDeg !== null && fovDeg > 0.85 && fovDeg <= 1.8 && enabled("gaia_03")) out.push("gaia_03");
      if (out.length === 0) {
        for (const id of ["tycho_20", "tycho_10", "tycho_05", "gaia_03"] as const) {
          if (enabled(id)) out.push(id);
        }
      }
      return out;
    };

    if (input.preferCloudPacksOnly) {
      return pickDeepTiers(input.fovHintSource !== "none" ? hint : null);
    }
    if (input.useDeepIndex) {
      return ([...pickDeepTiers(hint), "deep", "mid", "wide"] as readonly CloudPackId[]).filter(enabled);
    }
    if (input.fovHintSource !== "none" && hint !== null) {
      if (hint <= 3.8) return ([...pickDeepTiers(hint), "deep", "mid"] as readonly CloudPackId[]).filter(enabled);
      if (hint <= 8.5) return (["mid", "deep", "wide"] as readonly CloudPackId[]).filter(enabled);
      return (["wide", "mid"] as readonly CloudPackId[]).filter(enabled);
    }
    return (["wide", "mid", "deep", "tycho_20", "tycho_10", "tycho_05", "gaia_03"] as readonly CloudPackId[]).filter(enabled);
  }

  private async runSolve(input: CloudSolveRequestInput): Promise<CloudSolveResponsePayload> {
    const t0 = performance.now();
    this.wasmReady = await ensureNodeWasmKernel(this.packs.wasmPkgDir);
    const [names, dsos] = await Promise.all([
      this.packs.loadStarNames(),
      this.packs.loadDsos()
    ]);

    const initialOrder = this.choosePackOrder(input);
    const isDeepSearch = input.deepSearch === true;
    const isAutoCascade = input.fovHintSource === "none" && !input.useDeepIndex && !isDeepSearch && initialOrder.length > 2;
    const smallIds = new Set<CloudPackId>(["wide", "mid", "deep", "tycho_20"]);
    const unavailable = new Set<CloudPackId>();
    const attempted: CloudPackId[] = [];
    let order: readonly CloudPackId[] = initialOrder;
    let solvedId: CloudPackId | null = null;
    let solvedStats: { readonly quadCount: number; readonly starCount: number } | null = null;
    let bestMissId: CloudPackId | null = null;
    let bestMissStats: { readonly quadCount: number; readonly starCount: number } | null = null;
    let bestMissOutcome: Extract<PlateSolveOutcome, { readonly ok: false }> | null = null;
    let firstAttemptStats: { readonly quadCount: number; readonly starCount: number } | null = null;
    let finalOutcome: PlateSolveOutcome = {
      ok: false,
      reason: "no_pattern_match",
      message: "No catalog star pattern matched on cloud index."
    };

    if (isAutoCascade) {
      // Probe resident small packs first (280 quads) so wide/midfield frames solve in < 1s without downloading 200-600 MB heavy packs.
      const smallProbeIds = initialOrder.filter((id) => smallIds.has(id));
      const probeScores: { readonly id: CloudPackId; readonly rank: number; readonly idx: number }[] = [];
      for (let i = 0; i < smallProbeIds.length; i += 1) {
        const id = smallProbeIds[i];
        if (!id) continue;
        let idx: StarQuadIndex;
        try {
          idx = await this.packs.getIndex(id);
        } catch (err: unknown) {
          unavailable.add(id);
          console.warn(`[skyra-api] Skipping cloud pack ${id} during probe:`, err);
          continue;
        }
        if (!firstAttemptStats) firstAttemptStats = { quadCount: idx.quadCount, starCount: idx.stars.length };
        const probe = solveSkyPhotoFromDetections(input.stars, idx, {
          width: input.width,
          height: input.height,
          hintedVerticalFovDeg: input.hintedVerticalFovDeg,
          fovHintSource: input.fovHintSource,
          parityMode: input.parityMode,
          indexSource: id,
          extraReferenceBodies: input.extraReferenceBodies ?? [],
          starNamesById: names,
          timeoutMs: 650,
          maxImageQuadsOverride: 280,
          skipWasmLoad: idx.stars.length >= 400_000
        });
        if (probe.ok) {
          attempted.push(id);
          solvedId = id;
          solvedStats = { quadCount: idx.quadCount, starCount: idx.stars.length };
          finalOutcome = probe;
          break;
        }
        const pScore = probe.diagnostics?.bestScore ?? -1;
        const pInl = probe.diagnostics?.bestInliers ?? 0;
        probeScores.push({ id, rank: pScore * 10 + pInl * 2, idx: i });
      }
      if (!solvedStats && probeScores.length > 0) {
        probeScores.sort((a, b) => (b.rank !== a.rank ? b.rank - a.rank : a.idx - b.idx));
        const heavyRemainder = initialOrder.filter((id) => !smallIds.has(id));
        order = [...probeScores.map((p) => p.id), ...heavyRemainder];
      }
    }

    const timeoutFor = (id: CloudPackId): number => {
      if (isDeepSearch) {
        return id === "gaia_03" || id === "tycho_05" ? 30_000 : 20_000;
      }
      if (isAutoCascade) {
        // Keep full 7-pack auto cascade under the client 75s budget so gaia_03 still runs on dense nebulae.
        if (id === "gaia_03") return 20_000;
        if (id === "tycho_05") return 9_500;
        if (id === "tycho_10") return 8_500;
        if (id === "tycho_20") return 6_500;
        if (id === "deep") return 6_000;
        if (id === "mid") return 5_000;
        return 4_500;
      }
      if (id === "gaia_03") return 20_000;
      if (id === "tycho_05") return 12_000;
      if (id === "tycho_10" || id === "tycho_20") return 9_500;
      return 7_500;
    };

    for (const id of solvedStats ? [] : order) {
      if (unavailable.has(id)) continue;
      let idx: StarQuadIndex;
      try {
        idx = await this.packs.getIndex(id);
      } catch (err: unknown) {
        console.warn(`[skyra-api] Skipping cloud pack ${id}:`, err);
        continue;
      }
      if (!firstAttemptStats) firstAttemptStats = { quadCount: idx.quadCount, starCount: idx.stars.length };
      attempted.push(id);
      const attempt = solveSkyPhotoFromDetections(input.stars, idx, {
        width: input.width,
        height: input.height,
        hintedVerticalFovDeg: input.hintedVerticalFovDeg,
        fovHintSource: input.fovHintSource,
        parityMode: input.parityMode,
        indexSource: id,
        extraReferenceBodies: input.extraReferenceBodies ?? [],
        starNamesById: names,
        timeoutMs: timeoutFor(id),
        ...(isDeepSearch ? { deepSearch: true } : {})
      });
      finalOutcome = attempt;
      if (attempt.ok) {
        solvedId = id;
        solvedStats = { quadCount: idx.quadCount, starCount: idx.stars.length };
        break;
      }
      const prevScore = bestMissOutcome?.diagnostics?.bestScore ?? -Infinity;
      const curScore = attempt.diagnostics?.bestScore ?? -Infinity;
      if (!bestMissOutcome || (curScore > 0 && curScore > prevScore)) {
        bestMissOutcome = attempt;
        bestMissId = id;
        bestMissStats = { quadCount: idx.quadCount, starCount: idx.stars.length };
      }
      if (
        attempt.reason === "low_confidence" &&
        (attempt.diagnostics?.bestScore ?? 0) >= 80 &&
        (attempt.diagnostics?.bestInliers ?? 0) >= 30
      ) {
        break;
      }
    }

    if (finalOutcome.ok && solvedId && (finalOutcome.solution.unmatchedTransients?.length ?? 0) > 0) {
      const checkIndices = this.packs.getLoadedOtherIndices(solvedId);
      const filteredTr = filterTransientsAgainstCatalogs(
        finalOutcome.solution,
        checkIndices,
        dsos
      );
      finalOutcome = {
        ok: true,
        solution: {
          ...finalOutcome.solution,
          unmatchedTransients: filteredTr.kept
        }
      };
    }

    const bestPositive = (bestMissOutcome?.diagnostics?.bestScore ?? 0) > 0;
    if (!finalOutcome.ok && bestPositive && bestMissOutcome) {
      finalOutcome = bestMissOutcome;
    }
    const reportId = solvedId ?? (bestPositive ? bestMissId : attempted[0]) ?? undefined;
    const reportStats = solvedStats ?? (bestPositive ? bestMissStats : firstAttemptStats);

    return {
      ok: finalOutcome.ok,
      solvedOn: "cloud",
      elapsedMs: Math.round(performance.now() - t0),
      ...(reportId ? { indexSource: reportId } : {}),
      ...(reportStats
        ? { indexQuadCount: reportStats.quadCount, indexStarCount: reportStats.starCount }
        : {}),
      attemptedPacksCount: attempted.length,
      bestNearMissSource: !finalOutcome.ok && bestPositive ? bestMissId : null,
      bestNearMissScore: !finalOutcome.ok && bestPositive ? (bestMissOutcome?.diagnostics?.bestScore ?? null) : null,
      outcome: finalOutcome
    };
  }
}
