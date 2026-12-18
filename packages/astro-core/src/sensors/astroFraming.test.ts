import assert from "node:assert/strict";
import test from "node:test";
import { computeFramingMetrics, estimateBortleSubExposure } from "./astroFraming.ts";

void test("computeFramingMetrics computes standard 200mm full-frame angular FOV and plate scale", () => {
  const ff = computeFramingMetrics(36, 24, 200, 4.5);
  assert.ok(Math.abs(ff.fovWidthDeg - 10.285) < 0.05);
  assert.ok(Math.abs(ff.fovHeightDeg - 6.867) < 0.05);
  assert.ok(Math.abs(ff.imageScaleArcsecPx - 4.64) < 0.05);
});

void test("estimateBortleSubExposure increases recommended sub duration in darker skies", () => {
  const urban = estimateBortleSubExposure({ bortleClass: 8, focalLengthMm: 400, apertureMm: 80 });
  const dark = estimateBortleSubExposure({ bortleClass: 2, focalLengthMm: 400, apertureMm: 80 });
  assert.equal(Math.round(urban.fRatio * 10) / 10, 5);
  assert.ok(dark.broadbandMaxSec > urban.broadbandMaxSec);
  assert.ok(dark.narrowbandMaxSec > dark.broadbandMaxSec);
});
