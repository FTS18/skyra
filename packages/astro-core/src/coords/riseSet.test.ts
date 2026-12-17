import assert from "node:assert/strict";
import test from "node:test";
import { buildAstroSummary, spectralColorHex } from "../catalogs/astroNotes.ts";
import { computeVisibilitySchedule } from "./riseSet.ts";

void test("computeVisibilitySchedule classifies circumpolar Polaris in Mumbai", () => {
  const date = new Date("2026-12-17T14:40:00Z");
  const mumbai = { latitudeDeg: 19.076, longitudeDeg: 72.8777 };

  const polaris = computeVisibilitySchedule(2.5303, 89.2641, mumbai, date);
  assert.equal(polaris.status, "circumpolar");

  const sirius = computeVisibilitySchedule(6.7525, -16.7161, mumbai, date);
  assert.equal(sirius.status, "rises_and_sets");
  assert.ok(sirius.riseTimeMs > date.getTime());
  assert.ok(sirius.setTimeMs > date.getTime());
});

void test("buildAstroSummary and spectralColorHex return non-empty descriptions", () => {
  const summary = buildAstroSummary({
    name: "HIP 15006",
    kind: "star",
    magnitude: 8.51,
    constellation: "Per",
    spectralType: "K2V",
    distanceLy: 210
  });
  assert.ok(summary.includes("Perseus"));
  assert.ok(summary.includes("210"));
  assert.equal(spectralColorHex("M1III"), "#fca5a5");
});
