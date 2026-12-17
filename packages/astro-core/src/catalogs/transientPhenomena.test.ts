import assert from "node:assert/strict";
import test from "node:test";
import { applyAtmosphericRefractionDeg } from "../coords/skyTransforms.ts";
import { getGalileanMoons, getSolarSystemTargets } from "../coords/solarSystem.ts";
import { parseMpcComets, propagateComets, type CometSeed } from "./transientPhenomena.ts";

void test("parseMpcComets parses MPC 1-line elliptic and hyperbolic comet elements", () => {
  const sample = [
    "    CJ42E00A  2028 09 13.9869  1.277162  0.934842  335.5749  172.3197   37.8720  20261217  13.5  4.0  C/1942 EA (Vaisala)                                      MPEC 2026-K60",
    "    CK24G030  2025 01 13.4321  0.094120  1.000120  108.1200  220.4100  116.8200  20261217   5.5  3.2  C/2024 G3 (ATLAS)                                       MPEC 2026-A12"
  ].join("\n");

  const seeds = parseMpcComets(sample);
  const [first, second] = seeds;
  assert.equal(seeds.length, 2);
  assert.ok(first !== undefined && second !== undefined);
  assert.equal(first.name, "C/1942 EA (Vaisala)");
  assert.equal(first.qAu, 1.277162);
  assert.equal(second.e, 1.00012);
});

void test("propagateComets handles elliptic, parabolic, and hyperbolic orbits without NaN", () => {
  const seeds: readonly CometSeed[] = [
    {
      id: "elliptic",
      name: "Elliptic Test",
      qAu: 0.78,
      e: 0.92,
      incDeg: 45,
      omegaDeg: 120,
      nodeDeg: 210,
      tpJd: 2461000,
      absMagH: 6,
      slopeG: 3.5,
      orbitPeriodYears: 30
    },
    {
      id: "parabolic",
      name: "Parabolic Test",
      qAu: 0.55,
      e: 1.0,
      incDeg: 65,
      omegaDeg: 90,
      nodeDeg: 180,
      tpJd: 2461050,
      absMagH: 5.5,
      slopeG: 4.0,
      orbitPeriodYears: 10000
    },
    {
      id: "hyperbolic",
      name: "Hyperbolic Test",
      qAu: 0.35,
      e: 1.0025,
      incDeg: 112,
      omegaDeg: 240,
      nodeDeg: 40,
      tpJd: 2461100,
      absMagH: 5.0,
      slopeG: 3.2,
      orbitPeriodYears: 10000
    }
  ];

  const results = propagateComets(new Date("2026-12-18T00:00:00Z"), seeds);
  assert.equal(results.length, 3);
  for (const comet of results) {
    assert.ok(Number.isFinite(comet.magnitude));
    assert.ok(Number.isFinite(comet.distanceAu) && comet.distanceAu >= 0.05);
    const len = Math.hypot(comet.unitPosition.x, comet.unitPosition.y, comet.unitPosition.z);
    assert.ok(Math.abs(len - 1) < 1e-4);
  }
});

void test("getSolarSystemTargets includes Uranus, Neptune, and Saturn ringTiltDeg", () => {
  const date = new Date("2026-12-18T00:00:00Z");
  const targets = getSolarSystemTargets(date, { latitudeDeg: 19.076, longitudeDeg: 72.8777 });
  const ids = targets.map((t) => t.id);
  assert.ok(ids.includes("uranus"));
  assert.ok(ids.includes("neptune"));
  const saturn = targets.find((t) => t.id === "saturn");
  assert.ok(saturn && typeof saturn.ringTiltDeg === "number");
});

void test("getGalileanMoons returns all four Jovian moons in realistic Jupiter-radii orbits", () => {
  const moons = getGalileanMoons(new Date("2026-12-18T00:00:00Z"));
  assert.equal(moons.length, 4);
  for (const moon of moons) {
    const distRj = Math.hypot(
      moon.jupiterRadiiOffset.x,
      moon.jupiterRadiiOffset.y,
      moon.jupiterRadiiOffset.z
    );
    assert.ok(distRj > 4.5 && distRj < 30, `Unexpected Galilean orbit ${String(distRj)} Rj`);
  }
});

void test("applyAtmosphericRefractionDeg lifts horizon stars by ~0.57 deg and ignores deep negative alt", () => {
  const refractedHorizon = applyAtmosphericRefractionDeg(0);
  assert.ok(refractedHorizon > 0.5 && refractedHorizon < 0.65);
  assert.equal(applyAtmosphericRefractionDeg(-8), -8);
});
