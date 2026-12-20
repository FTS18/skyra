const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const HOURS_TO_RAD = Math.PI / 12;
const RAD_TO_HOURS = 12 / Math.PI;

export interface CartesianVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface EquatorialCoords {
  readonly raHours: number;
  readonly decDeg: number;
}

export function raDecToUnitCartesian(
  raHours: number,
  decDegrees: number
): CartesianVec3 {
  const raRad = raHours * HOURS_TO_RAD;
  const decRad = decDegrees * DEG_TO_RAD;
  const cosDec = Math.cos(decRad);

  return {
    x: cosDec * Math.cos(raRad),
    y: Math.sin(decRad),
    z: -cosDec * Math.sin(raRad)
  };
}

export function unitCartesianToRaDec(vec: CartesianVec3): EquatorialCoords {
  const len = Math.hypot(vec.x, vec.y, vec.z) || 1;
  const ny = Math.max(-1, Math.min(1, vec.y / len));
  const decDeg = Math.asin(ny) * RAD_TO_DEG;
  const raRad = Math.atan2(-vec.z / len, vec.x / len);
  const raHours = ((raRad * RAD_TO_HOURS) % 24 + 24) % 24;
  return { raHours, decDeg };
}

export function computeSpatialBucketKey(
  raHours: number,
  decDegrees: number,
  raBuckets = 36,
  decBuckets = 18
): string {
  const normalizedRa = ((raHours % 24) + 24) % 24;
  const clampedDec = Math.max(-90, Math.min(89.999999, decDegrees));
  const raIdx = Math.floor((normalizedRa / 24) * raBuckets);
  const decIdx = Math.floor(((clampedDec + 90) / 180) * decBuckets);
  return `${String(raIdx)}_${String(decIdx)}`;
}

export function queryVisibleBucketKeys(
  centerUnitEq: CartesianVec3,
  radiusDeg: number,
  raBuckets = 36,
  decBuckets = 18
): string[] {
  const { raHours, decDeg } = unitCartesianToRaDec(centerUnitEq);
  const minRadiusDeg = decBuckets >= 90 ? 0.15 : 1;
  const clampedRadius = Math.min(89, Math.max(minRadiusDeg, radiusDeg));
  const minDec = Math.max(-90, decDeg - clampedRadius);
  const maxDec = Math.min(89.999999, decDeg + clampedRadius);

  const minDecIdx = Math.floor(((minDec + 90) / 180) * decBuckets);
  const maxDecIdx = Math.floor(((maxDec + 90) / 180) * decBuckets);

  const keys: string[] = [];
  const cosMinDec = Math.cos(Math.max(Math.abs(minDec), Math.abs(maxDec)) * DEG_TO_RAD);
  const nearPole = cosMinDec < 0.15;

  if (nearPole) {
    for (let d = minDecIdx; d <= maxDecIdx; d += 1) {
      for (let r = 0; r < raBuckets; r += 1) {
        keys.push(`${String(r)}_${String(d)}`);
      }
    }
    return keys;
  }

  // Pad by ~1 bucket width in RA (10.5 deg at 36x18, ~1 deg at 360x180) so narrow grids don't scan 25 deg wide.
  const bucketPadDeg = Math.min(10.5, 360 / Math.max(1, raBuckets) * 1.05);
  const raSpanHours = Math.min(12, (clampedRadius / Math.max(0.15, cosMinDec) + bucketPadDeg) / 15);
  const bucketSpan = Math.ceil((raSpanHours / 24) * raBuckets);
  const centerRaIdx = Math.floor((raHours / 24) * raBuckets);

  for (let d = minDecIdx; d <= maxDecIdx; d += 1) {
    for (let dr = -bucketSpan; dr <= bucketSpan; dr += 1) {
      const r = ((centerRaIdx + dr) % raBuckets + raBuckets) % raBuckets;
      keys.push(`${String(r)}_${String(d)}`);
    }
  }

  return keys;
}
