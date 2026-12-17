import assert from "node:assert/strict";
import test from "node:test";
import { LUNAR_FEATURES, selenographicToMoonLocal } from "../catalogs/lunarFeatures.ts";
import { CHINESE_MANSIONS, CLASSICAL_GREEK_ASTERISMS } from "../catalogs/nakshatras.ts";
import { FALLBACK_TLE_RECORDS } from "../satellites/fallbackTle.ts";
import { computeOrbitalTrackWithShadow } from "../satellites/tleParser.ts";
import { getUpcomingConjunctions, getUpcomingSunlitFlares } from "./astroEvents.ts";
import { computeMosaicPanels } from "../sensors/astroFraming.ts";
import {
  buildLx200SlewCommands,
  buildLx200SyncCommands,
  formatLx200Dec,
  formatLx200Ra,
  parseLx200Dec,
  parseLx200Ra
} from "../sensors/telescopeBridge.ts";
import {
  computeAirmass,
  computeMeridianCountdown,
  computeMoonSeparationDeg,
  computeNightAltitudeCurve,
  computePolarScopeAlignment,
  getOrreryState
} from "./mountAlignment.ts";

void test("computeMeridianCountdown distinguishes east approach vs west past-transit", () => {
  const east = computeMeridianCountdown(12.0, 10.0);
  assert.equal(east.side, "east");
  assert.ok(east.minutesToTransit > 110 && east.minutesToTransit < 125);

  const west = computeMeridianCountdown(12.0, 13.0);
  assert.equal(west.side, "west");
  assert.ok(west.minutesToTransit < -50 && west.minutesToTransit > -65);
});

void test("computeMoonSeparationDeg returns exact angular separation bounds", () => {
  const same = computeMoonSeparationDeg({ x: 1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
  const ortho = computeMoonSeparationDeg({ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  const opp = computeMoonSeparationDeg({ x: 1, y: 0, z: 0 }, { x: -1, y: 0, z: 0 });
  assert.ok(Math.abs(same) < 1e-6);
  assert.ok(Math.abs(ortho - 90) < 1e-6);
  assert.ok(Math.abs(opp - 180) < 1e-6);
});

void test("computePolarScopeAlignment selects hemisphere pole and bounded clock angle", () => {
  const d = new Date("2026-12-18T18:00:00Z");
  const north = computePolarScopeAlignment(6.0, d, 26.4);
  assert.equal(north.hemisphere, "north");
  assert.equal(north.poleName, "Polaris");
  assert.ok(north.clockAngleDeg >= 0 && north.clockAngleDeg < 360);
  assert.ok(Math.abs(north.poleAltitudeDeg - 26.4) < 1e-6);

  const south = computePolarScopeAlignment(6.0, d, -33.9);
  assert.equal(south.hemisphere, "south");
  assert.equal(south.poleName, "Sigma Octantis");
});

void test("getOrreryState provides 8 planets, Moon, and heliocentric comets", () => {
  const state = getOrreryState(new Date("2026-12-18T00:00:00Z"));
  assert.equal(state.bodies.length, 8);
  const earth = state.bodies.find((b) => b.id === "earth");
  assert.ok(earth);
  assert.ok(Math.abs(earth.distanceAu - 1.0) < 0.05);
  assert.ok(earth.orbitPoints.length >= 60);
  assert.ok(state.comets.length >= 1);
});

void test("CHINESE_MANSIONS defines 28 Xiu mansions and CLASSICAL_GREEK_ASTERISMS has valid geometry", () => {
  assert.equal(CHINESE_MANSIONS.length, 28);
  for (const xiu of CHINESE_MANSIONS) {
    assert.ok(xiu.segments.length >= 1);
    const len = Math.hypot(xiu.center.x, xiu.center.y, xiu.center.z);
    assert.ok(Math.abs(len - 1) < 1e-4);
  }
  assert.ok(CLASSICAL_GREEK_ASTERISMS.length >= 10);
});

void test("LUNAR_FEATURES map to unit selenographic vectors on Moon surface", () => {
  assert.ok(LUNAR_FEATURES.length >= 10);
  for (const feat of LUNAR_FEATURES) {
    const v = selenographicToMoonLocal(feat.latDeg, feat.lonDeg);
    const len = Math.hypot(v.x, v.y, v.z);
    assert.ok(Math.abs(len - 1) < 1e-6);
    assert.ok(v.x > 0, `${feat.name} should lie on Earth-facing near side`);
  }
});

void test("LX200 telescope protocol formatting generates compliant strings", () => {
  assert.equal(formatLx200Ra(12.5), "12:30:00");
  assert.equal(formatLx200Dec(-45.5), "-45*30");
  const cmds = buildLx200SlewCommands(5.58, -5.39);
  assert.equal(cmds.length, 3);
  assert.equal(cmds[2], ":MS#");
});

void test("computeOrbitalTrackWithShadow keeps matching sunlit flags per point", () => {
  const iss = FALLBACK_TLE_RECORDS[0];
  assert.ok(iss);
  const track = computeOrbitalTrackWithShadow(
    iss,
    new Date("2026-12-18T18:00:00Z"),
    { latitudeDeg: 19.076, longitudeDeg: 72.8777 },
    90,
    60,
    -90
  );
  assert.equal(track.points.length, track.sunlitFlags.length);
  assert.ok(track.points.length > 50);
});

void test("computeMosaicPanels builds tiled multi-panel sky centers with overlap", () => {
  const panels = computeMosaicPanels(5.58, -5.39, {
    enabled: true,
    mode: "sensor",
    sensorId: "full-frame",
    sensorWidthMm: 36,
    sensorHeightMm: 24,
    focalLengthMm: 200,
    rotationDeg: 0,
    mosaicCols: 2,
    mosaicRows: 2,
    mosaicOverlapPct: 15
  });
  assert.equal(panels.length, 4);
  assert.equal(panels[0]?.label, "R1C1");
  assert.equal(panels[3]?.label, "R2C2");
});

void test("computeAirmass and computeNightAltitudeCurve compute valid zenith airmass and curve", () => {
  const zenithAm = computeAirmass(90);
  assert.ok(zenithAm !== null && Math.abs(zenithAm - 1.0) < 0.01);
  assert.equal(computeAirmass(-5), null);
  const curve = computeNightAltitudeCurve(
    2.53,
    89.26,
    { latitudeDeg: 26.4, longitudeDeg: 80.3 },
    new Date("2026-12-18T18:00:00Z"),
    12
  );
  assert.equal(curve.length, 13);
});

void test("LX200 sync and coordinate parsers round-trip RA and Dec", () => {
  assert.deepEqual(buildLx200SyncCommands(5.5, -10.5), [":Sr05:30:00#", ":Sd-10*30#", ":CM#"]);
  const ra = parseLx200Ra("18:45:00");
  const dec = parseLx200Dec("-22*30");
  assert.ok(ra !== null && Math.abs(ra - 18.75) < 1e-4);
  assert.ok(dec !== null && Math.abs(dec + 22.5) < 1e-4);
});

void test("conjunctions and bright sunlit flares helpers execute cleanly", () => {
  const d = new Date("2026-12-18T00:00:00Z");
  const conj = getUpcomingConjunctions(d, 28);
  assert.ok(Array.isArray(conj));
  const flares = getUpcomingSunlitFlares(FALLBACK_TLE_RECORDS, d, {
    latitudeDeg: 19.076,
    longitudeDeg: 72.8777
  });
  assert.ok(Array.isArray(flares));
});
