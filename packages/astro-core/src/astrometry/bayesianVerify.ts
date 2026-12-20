function computeRanks(values: readonly number[], descending: boolean): number[] {
  const n = values.length;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) =>
    descending ? (values[b] ?? 0) - (values[a] ?? 0) : (values[a] ?? 0) - (values[b] ?? 0)
  );
  const ranks = new Array<number>(n).fill(0);
  let i = 0;
  while (i < n) {
    let j = i + 1;
    const val = values[order[i] ?? 0] ?? 0;
    while (j < n && (values[order[j] ?? 0] ?? 0) === val) j += 1;
    const avgRank = (i + j - 1) * 0.5;
    for (let k = i; k < j; k += 1) {
      ranks[order[k] ?? 0] = avgRank;
    }
    i = j;
  }
  return ranks;
}

/**
 * Computes Spearman rank correlation between matched image flux (brightest first) and
 * catalog magnitude (brightest first). Returns null for fewer than 6 matched stars.
 */
export function computeMagnitudeRankCorrelation(
  fluxes: readonly number[],
  catalogMagnitudes: readonly number[]
): number | null {
  const n = Math.min(fluxes.length, catalogMagnitudes.length);
  if (n < 6) return null;

  const rFlux = computeRanks(fluxes.slice(0, n), true);
  const rMag = computeRanks(catalogMagnitudes.slice(0, n), false);
  const mean = (n - 1) * 0.5;

  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i += 1) {
    const da = (rFlux[i] ?? 0) - mean;
    const db = (rMag[i] ?? 0) - mean;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  const denom = Math.sqrt(varA * varB);
  if (denom < 1e-9) return 0;
  return Math.max(-1, Math.min(1, cov / denom));
}

export interface BayesianVerificationInput {
  readonly checkCount: number;
  readonly catalogCountInFrame: number;
  readonly frameAreaPx: number;
  readonly matchRadiusPx: number;
  readonly matchedDetIndices: readonly number[];
  readonly matchedDistSqPx: readonly number[];
  readonly extraBodyHits: number;
  readonly magnitudeRankCorr: number | null;
}

export interface BayesianVerificationResult {
  readonly logOdds: number;
  readonly falseProb: number;
  readonly checkedCount: number;
  readonly prefixHits: number;
}

/**
 * verify.c-inspired cumulative Bayesian log-odds combining a 2D Gaussian positional likelihood,
 * distractor mixture model, and magnitude-rank coherence across brightness-ordered detections.
 */
export function computeBayesianLogOdds(
  input: BayesianVerificationInput
): BayesianVerificationResult {
  const {
    checkCount,
    catalogCountInFrame,
    frameAreaPx,
    matchRadiusPx,
    matchedDetIndices,
    matchedDistSqPx,
    extraBodyHits,
    magnitudeRankCorr
  } = input;

  const totalHits = matchedDetIndices.length + extraBodyHits;
  const safeArea = Math.max(1, frameAreaPx);
  const circleArea = Math.PI * matchRadiusPx * matchRadiusPx;
  const lambda = (catalogCountInFrame * circleArea) / safeArea;
  const falseProb = Math.min(0.95, Math.max(1e-5, 1 - Math.exp(-lambda)));

  if (totalHits < 4 || falseProb >= 0.72 || checkCount <= 0) {
    return { logOdds: 0, falseProb, checkedCount: checkCount, prefixHits: totalHits };
  }

  // Gaussian foreground sigma ~= 0.36 * matchRadiusPx; uniform background density = lambda / circleArea.
  const sigma = Math.max(0.85, matchRadiusPx * 0.36);
  const invTwoSigmaSq = 1 / (2 * sigma * sigma);
  const bgDensity = Math.max(1e-9, falseProb / circleArea);
  const fgPeakDensity = 0.72 / (2 * Math.PI * sigma * sigma);
  const missTerm = Math.log(0.28 / Math.max(0.05, 1 - falseProb));

  const detErrMap = new Map<number, number>();
  for (let i = 0; i < matchedDetIndices.length; i += 1) {
    const idx = matchedDetIndices[i];
    if (idx !== undefined) detErrMap.set(idx, matchedDistSqPx[i] ?? 0);
  }

  // Stop minimum prefix at catalog density when a narrow pack has fewer stars than checkCount
  // (e.g. galaxy fields where unindexed faint stars outnumber G<=13.2 catalog stars).
  const minPrefixN = Math.min(checkCount, Math.max(8, Math.min(24, catalogCountInFrame)));
  let cumulativeHitLog = extraBodyHits * Math.log(Math.max(1.2, 0.75 / falseProb));
  let prefixHits = extraBodyHits;
  let bestLogOdds = -Infinity;
  let bestPrefixN = checkCount;
  let bestHits = totalHits;

  for (let i = 0; i < checkCount; i += 1) {
    const distSq = detErrMap.get(i);
    if (distSq !== undefined) {
      const gauss = fgPeakDensity * Math.exp(-distSq * invTwoSigmaSq);
      // Cap individual star likelihood ratio so one ultra-tight coincidence cannot mask random scatter.
      const lr = Math.max(0.6, Math.min(85, gauss / bgDensity + 0.25));
      cumulativeHitLog += Math.log(lr);
      prefixHits += 1;
    }
    const prefixN = i + 1;
    if (prefixN < minPrefixN && prefixN < checkCount) continue;
    const misses = Math.max(0, Math.min(prefixN - prefixHits, 36));
    const score = cumulativeHitLog + misses * missTerm;
    if (score > bestLogOdds) {
      bestLogOdds = score;
      bestPrefixN = prefixN;
      bestHits = prefixHits;
    }
  }

  let adjusted = Number.isFinite(bestLogOdds) ? Math.max(0, bestLogOdds) : 0;
  // Reward/penalize brightness ordering so accidental collisions matching bright stars to faint catalog stars fail.
  if (magnitudeRankCorr !== null && adjusted > 0) {
    if (magnitudeRankCorr >= 0.45) {
      adjusted += 6;
    } else if (magnitudeRankCorr < -0.2) {
      adjusted -= 14;
    } else if (magnitudeRankCorr < 0) {
      adjusted -= 5;
    }
  }

  return {
    logOdds: Math.max(0, adjusted),
    falseProb,
    checkedCount: bestPrefixN,
    prefixHits: bestHits
  };
}
