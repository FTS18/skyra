import assert from "node:assert/strict";
import test from "node:test";
import { twoline2satrec } from "satellite.js";
import { FALLBACK_TLE_RECORDS } from "./fallbackTle.ts";
import {
  computeOrbitalTrack,
  findNextPass,
  parseTleFeed,
  propagateSatelliteAt
} from "./tleParser.ts";

const SAMPLE_TLE_TEXT = `
ISS (ZARYA)
1 25544U 98067A   26350.50000000  .00016717  00000-0  10270-3 0  9997
2 25544  51.6416 247.4627 0006703 130.5360 325.0288 15.50103472452319
`;

void test("parseTleFeed parses 3-line TLE records and classifies stations", () => {
  const records = parseTleFeed(SAMPLE_TLE_TEXT, "visual");
  assert.equal(records.length, 1);
  const first = records[0];
  assert.ok(first !== undefined);
  assert.equal(first.noradId, 25544);
  assert.equal(first.name, "ISS (ZARYA)");
  assert.equal(first.category, "station");
});

void test("propagateSatelliteAt and findNextPass produce valid ISS orbit metrics", () => {
  const iss = FALLBACK_TLE_RECORDS[0];
  assert.ok(iss !== undefined);
  const satrec = twoline2satrec(iss.line1, iss.line2);
  const date = new Date("2026-12-17T14:40:00Z");
  const mumbai = { latitudeDeg: 19.076, longitudeDeg: 72.8777 };

  const state = propagateSatelliteAt(satrec, date, mumbai);
  assert.ok(state !== null);
  assert.ok(state.orbitHeightKm > 300 && state.orbitHeightKm < 550);
  assert.ok(state.speedKmS > 7.0 && state.speedKmS < 8.2);

  const pass = findNextPass(iss, date, mumbai, 48, 10);
  assert.ok(pass !== null);
  assert.ok(pass.maxAltitudeDeg >= 10);
  assert.ok(pass.endTimeMs > pass.startTimeMs);

  const track = computeOrbitalTrack(iss, new Date(pass.peakTimeMs), mumbai, 8, 20);
  assert.ok(track.length > 2);
});
