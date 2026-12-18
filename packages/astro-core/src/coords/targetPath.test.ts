import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeSolarAnalemmaPath, computeTargetSkyPath } from "./targetPath.ts";

const MUMBAI = {
  latitudeDeg: 19.076,
  longitudeDeg: 72.8777,
  elevationMeters: 14
};

void describe("computeTargetSkyPath", () => {
  void it("samples 97 unit horizontal vectors spanning -6h to +18h for Mars", () => {
    const centerTimeMs = Date.UTC(2026, 11, 18, 20, 0, 0);
    const points = computeTargetSkyPath({
      targetId: "mars",
      unitPosition: { x: 1, y: 0, z: 0 },
      centerTimeMs,
      observer: MUMBAI
    });

    assert.equal(points.length, 97);
    assert.equal(points[0]?.offsetHours, -6);
    assert.equal(points[24]?.offsetHours, 0);
    assert.equal(points[96]?.offsetHours, 18);

    for (const p of points) {
      const norm = Math.hypot(p.unitHorizontal.x, p.unitHorizontal.y, p.unitHorizontal.z);
      assert.ok(Math.abs(norm - 1) < 1e-6, `Expected unit vector, got norm ${String(norm)}`);
      assert.equal(p.aboveHorizon, p.unitHorizontal.y >= 0);
    }
  });

  void it("moves solar bodies smoothly while keeping fixed deep-sky coordinates rotating across 24h", () => {
    const centerTimeMs = Date.UTC(2026, 11, 18, 20, 0, 0);
    const moonPath = computeTargetSkyPath({
      targetId: "moon",
      unitPosition: { x: 1, y: 0, z: 0 },
      centerTimeMs,
      observer: MUMBAI
    });
    const starPath = computeTargetSkyPath({
      targetId: "star-sirius",
      unitPosition: { x: -0.2, y: 0.9, z: -0.38 },
      centerTimeMs,
      observer: MUMBAI
    });

    const firstMoon = moonPath[0]?.unitHorizontal;
    const lastMoon = moonPath[moonPath.length - 1]?.unitHorizontal;
    assert.ok(firstMoon && lastMoon);
    const moonDelta24h = Math.hypot(
      lastMoon.x - firstMoon.x,
      lastMoon.y - firstMoon.y,
      lastMoon.z - firstMoon.z
    );
    assert.ok(moonDelta24h > 0.1, "Moon position should drift noticeably over 24 hours");

    const firstStar = starPath[0]?.unitHorizontal;
    const lastStar = starPath[starPath.length - 1]?.unitHorizontal;
    assert.ok(firstStar && lastStar);
    assert.ok(starPath.some((p) => p.aboveHorizon));
  });

  void it("samples 53 weekly points for 1-year solar analemma figure-8", () => {
    const noonUtc = Date.UTC(2026, 5, 21, 7, 0, 0);
    const analemma = computeSolarAnalemmaPath({
      centerTimeMs: noonUtc,
      observer: MUMBAI
    });
    assert.equal(analemma.length, 53);
    const altsDeg = analemma.map((p) => (Math.asin(Math.max(-1, Math.min(1, p.unitHorizontal.y))) * 180) / Math.PI);
    assert.ok(Math.max(...altsDeg) - Math.min(...altsDeg) > 30, "Analemma should span seasonal solar declination");
  });
});
