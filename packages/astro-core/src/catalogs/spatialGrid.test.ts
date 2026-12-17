import assert from "node:assert/strict";
import test from "node:test";
import {
  computeSpatialBucketKey,
  queryVisibleBucketKeys,
  raDecToUnitCartesian,
  unitCartesianToRaDec
} from "./spatialGrid.ts";

void test("unitCartesianToRaDec round-trips RA and Dec accurately", () => {
  const samples = [
    { ra: 0.25, dec: 0 },
    { ra: 6.7525, dec: -16.7161 },
    { ra: 18.6156, dec: 38.7837 },
    { ra: 23.85, dec: -62.4 }
  ];

  for (const s of samples) {
    const vec = raDecToUnitCartesian(s.ra, s.dec);
    const out = unitCartesianToRaDec(vec);
    assert.ok(Math.abs(out.raHours - s.ra) < 1e-6);
    assert.ok(Math.abs(out.decDeg - s.dec) < 1e-6);
  }
});

void test("queryVisibleBucketKeys includes center bucket across 24h wrap", () => {
  const wrapVec = raDecToUnitCartesian(23.95, 12.0);
  const keys = queryVisibleBucketKeys(wrapVec, 8);
  const centerKey = computeSpatialBucketKey(23.95, 12.0);
  const neighborKey = computeSpatialBucketKey(0.05, 12.0);

  assert.ok(keys.includes(centerKey));
  assert.ok(keys.includes(neighborKey));
});
