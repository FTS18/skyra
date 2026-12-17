import assert from "node:assert/strict";
import test from "node:test";
import { computeFramingMetrics } from "./astroFraming.ts";

void test("computeFramingMetrics computes standard 200mm full-frame angular FOV and plate scale", () => {
  const ff = computeFramingMetrics(36, 24, 200, 4.5);
  assert.ok(Math.abs(ff.fovWidthDeg - 10.285) < 0.05);
  assert.ok(Math.abs(ff.fovHeightDeg - 6.867) < 0.05);
  assert.ok(Math.abs(ff.imageScaleArcsecPx - 4.64) < 0.05);
});
