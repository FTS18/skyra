import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeAllSkyCoverageStats,
  isPointInsidePlate,
  samplePlateFootprintSegments
} from "./allSkyCoverage.ts";
import {
  eqToGalacticDeg,
  galacticToEqDeg,
  projectMollweide,
  unprojectMollweide
} from "./allSkyMap.ts";

void describe("allSkyMap projection and coverage", () => {
  void it("maps North Galactic Pole and Galactic Center accurately", () => {
    const ngp = eqToGalacticDeg(192.85948, 27.12825);
    assert.ok(ngp.bDeg > 89.9);

    const gc = eqToGalacticDeg(266.4051, -28.93617);
    assert.ok(Math.abs(gc.bDeg) < 0.1);
    assert.ok(gc.lDeg < 0.1 || gc.lDeg > 359.9);
  });

  void it("round-trips equatorial <-> galactic coordinates", () => {
    const gal = eqToGalacticDeg(83.8221, -5.3911);
    const eq = galacticToEqDeg(gal.lDeg, gal.bDeg);
    assert.ok(Math.abs(eq.raDeg - 83.8221) < 1e-3);
    assert.ok(Math.abs(eq.decDeg - -5.3911) < 1e-3);
  });

  void it("round-trips Mollweide projection and rejects points outside ellipse", () => {
    const samples: readonly (readonly [number, number])[] = [
      [180, 0],
      [90, 45],
      [270, -60],
      [10, 15],
      [350, -30]
    ];
    for (const [lon, lat] of samples) {
      const p = projectMollweide(lon, lat, 180);
      assert.ok(p.x * p.x + p.y * p.y <= 1.0001);
      const back = unprojectMollweide(p.x, p.y, 180);
      assert.notEqual(back, null);
      assert.ok(Math.abs((back?.lonDeg ?? 0) - lon) < 1e-4);
      assert.ok(Math.abs((back?.latDeg ?? 0) - lat) < 1e-4);
    }
    assert.equal(unprojectMollweide(0.95, 0.95, 180), null);
  });

  void it("splits footprint segments across the RA=0/360 seam in equatorial view", () => {
    const sampled = samplePlateFootprintSegments(
      { id: "seam", raDeg: 0.2, decDeg: 10, fovWDeg: 12, fovHDeg: 8, rollDeg: 0, parity: 1 },
      "equatorial"
    );
    assert.ok(sampled.segments.length >= 2);
    assert.equal(sampled.closedLoop, null);
  });

  void it("detects plate hit containment, overlap hotspots, and unclaimed landmarks", () => {
    const m42A = {
      id: "p1",
      ownerName: "Alice",
      raDeg: 83.82,
      decDeg: -5.39,
      fovWDeg: 4,
      fovHDeg: 3,
      rollDeg: 0,
      parity: 1 as const
    };
    const m42B = { ...m42A, id: "p2", ownerName: "Bob", fovWDeg: 2.5, fovHDeg: 2.5 };
    assert.equal(isPointInsidePlate(83.82, -5.39, m42A), true);
    assert.equal(isPointInsidePlate(10.68, 41.27, m42A), false);

    const stats = computeAllSkyCoverageStats([m42A, m42B]);
    assert.equal(stats.plateCount, 2);
    assert.equal(stats.contributorCount, 2);
    assert.equal(stats.hotspots.length, 1);
    assert.deepEqual(stats.hotspots[0]?.plateIds, ["p1", "p2"]);
    assert.ok(stats.coveredPct > 0);
    assert.ok(stats.coveredPct < 1);
    assert.equal(stats.unclaimedLandmarks.some((l) => l.id === "m42"), false);
    assert.equal(stats.unclaimedLandmarks.some((l) => l.id === "m31"), true);
  });
});
