import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeNightDarknessSummary,
  computeTargetImagingWindow
} from "./darknessWindow.ts";

const MUMBAI = {
  latitudeDeg: 19.076,
  longitudeDeg: 72.8777,
  elevationMeters: 14
};

void describe("computeNightDarknessSummary", () => {
  void it("returns ordered twilight milestones and moonless windows for a mid-latitude night", () => {
    const refMs = Date.UTC(2026, 11, 18, 16, 0, 0);
    const summary = computeNightDarknessSummary(MUMBAI, refMs);

    assert.ok(summary.sunsetMs !== null);
    assert.ok(summary.civilDuskMs !== null);
    assert.ok(summary.nauticalDuskMs !== null);
    assert.ok(summary.astroDarkStartMs !== null);
    assert.ok(summary.astroDarkEndMs !== null);
    assert.ok(summary.sunriseMs !== null);

    assert.ok(summary.sunsetMs < summary.civilDuskMs);
    assert.ok(summary.civilDuskMs < summary.nauticalDuskMs);
    assert.ok(summary.nauticalDuskMs < summary.astroDarkStartMs);
    assert.ok(summary.astroDarkStartMs < summary.astroDarkEndMs);
    assert.ok(summary.astroDarkEndMs < summary.sunriseMs);
    assert.ok(summary.astroDarkMinutes > 400);
    assert.ok(summary.moonlessDarkMinutes <= summary.astroDarkMinutes);
  });

  void it("computes target imaging window inside dark hours above 30 deg", () => {
    const refMs = Date.UTC(2026, 11, 18, 16, 0, 0);
    const summary = computeNightDarknessSummary(MUMBAI, refMs);
    const curve = Array.from({ length: 24 }, (_, idx) => ({
      timeMs: refMs + idx * 1_800_000,
      altitudeDeg: 15 + Math.sin((idx / 23) * Math.PI) * 55,
      azimuthDeg: 120,
      airmass: 1.5
    }));
    const win = computeTargetImagingWindow(curve, summary, 30);
    assert.ok(win !== null);
    assert.ok(win.durationMinutes > 60);
    assert.equal(win.thresholdDeg, 30);
  });
});
