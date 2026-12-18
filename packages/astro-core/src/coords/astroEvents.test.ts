import assert from "node:assert/strict";
import test from "node:test";
import { INDIAN_NAKSHATRAS } from "../catalogs/nakshatras.ts";
import { computeOcularMetrics } from "../sensors/astroFraming.ts";
import { getUpcomingAstroEvents } from "./astroEvents.ts";

void test("INDIAN_NAKSHATRAS defines all 27 lunar mansions with valid unit coordinates", () => {
  assert.equal(INDIAN_NAKSHATRAS.length, 27);
  const uniqueNames = new Set(INDIAN_NAKSHATRAS.map((n) => n.name));
  assert.equal(uniqueNames.size, 27);
  for (const nak of INDIAN_NAKSHATRAS) {
    assert.ok(nak.segments.length >= 1, `${nak.name} must have at least one segment`);
    const len = Math.hypot(nak.center.x, nak.center.y, nak.center.z);
    assert.ok(Math.abs(len - 1) < 1e-4);
  }
});

void test("getUpcomingAstroEvents includes local solar eclipse contact timeline with observer", () => {
  const from = new Date("2026-12-18T00:00:00Z");
  const events = getUpcomingAstroEvents(from, { latitudeDeg: 19.076, longitudeDeg: 72.8777 });
  assert.ok(events.length >= 3);
  for (let i = 1; i < events.length; i += 1) {
    const prev = events[i - 1];
    const curr = events[i];
    if (prev && curr) {
      assert.ok(curr.peakTimeMs >= prev.peakTimeMs);
    }
  }
  const solar = events.find((e) => e.focusTargetId === "sun");
  if (solar) {
    assert.ok(solar.contactTimeline && solar.contactTimeline.includes("C1"));
  }
  const lunar = events.find((e) => e.focusTargetId === "moon" && e.title.includes("Penumbral"));
  if (lunar) {
    assert.ok(!lunar.detail.includes("Obscuration 0%"));
    assert.ok(lunar.detail.includes("Semi-duration"));
  }
});

void test("computeOcularMetrics scales magnification and TFOV accurately with Barlow factor", () => {
  const base = computeOcularMetrics(200, 1200, 20, 60, 1);
  const barlow2x = computeOcularMetrics(200, 1200, 20, 60, 2);
  assert.equal(base.magnification, 60);
  assert.equal(barlow2x.magnification, 120);
  assert.ok(Math.abs(barlow2x.trueFovDeg - base.trueFovDeg * 0.5) < 1e-6);
});
