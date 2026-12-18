import assert from "node:assert/strict";
import test from "node:test";
import { INDIAN_NAKSHATRAS } from "./nakshatras.ts";
import {
  computeLahiriAyanamsaDeg,
  computeVedicPanchang,
  isIndiaLocation,
  isIndianSpacecraft
} from "./panchang.ts";

void test("computeLahiriAyanamsaDeg computes ~24.22 deg in late 2026", () => {
  const ayan = computeLahiriAyanamsaDeg(new Date("2026-12-19T00:00:00Z"));
  assert.ok(ayan > 24.15 && ayan < 24.3, `Expected ~24.22, got ${String(ayan)}`);
});

void test("computeVedicPanchang produces valid Tithi, Karana, Nakshatra, Shani Sade Sati, and opposite Lunar Nodes", () => {
  const snap = computeVedicPanchang(new Date("2026-12-19T00:00:00Z"));
  assert.ok(["Shukla", "Krishna"].includes(snap.paksha));
  assert.ok(snap.tithiName.length > 0 && snap.karanaName.length > 0);
  assert.ok(snap.tithiNumber >= 1 && snap.tithiNumber <= 15);
  assert.ok(snap.moonPada >= 1 && snap.moonPada <= 4);
  assert.ok(INDIAN_NAKSHATRAS.some((n) => n.name === snap.moonNakshatra.name));
  assert.equal(snap.sadeSati.peakRashi.index, snap.shaniRashi.index);

  const deltaLon = Math.abs(((snap.ketu.siderealLonDeg - snap.rahu.siderealLonDeg + 360) % 360) - 180);
  assert.ok(deltaLon < 0.001, `Rahu/Ketu should be 180 deg apart, delta=${String(deltaLon)}`);
  const dot =
    snap.rahu.unitPosition.x * snap.ketu.unitPosition.x +
    snap.rahu.unitPosition.y * snap.ketu.unitPosition.y +
    snap.rahu.unitPosition.z * snap.ketu.unitPosition.z;
  assert.ok(Math.abs(dot + 1) < 0.001, `Rahu/Ketu sky vectors should be antipodal, dot=${String(dot)}`);
  assert.ok(Number.isFinite(snap.rahu.raHours) && Number.isFinite(snap.rahu.decDeg));
});

void test("isIndiaLocation and isIndianSpacecraft classify Indian cities and ISRO satellites accurately", () => {
  assert.equal(isIndiaLocation({ latitudeDeg: 19.076, longitudeDeg: 72.8777 }, "Mumbai"), true);
  assert.equal(isIndiaLocation({ latitudeDeg: 32.7794, longitudeDeg: 78.9642 }, "Hanle"), true);
  assert.equal(isIndiaLocation({ latitudeDeg: 51.5074, longitudeDeg: -0.1278 }, "London"), false);
  assert.equal(isIndianSpacecraft("CARTOSAT-2F"), true);
  assert.equal(isIndianSpacecraft("ASTROSAT"), true);
  assert.equal(isIndianSpacecraft("ISS (ZARYA)"), false);
});
