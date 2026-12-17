import assert from "node:assert/strict";
import test from "node:test";
import {
  HorizonFromVector,
  MakeTime,
  RotateVector,
  Rotation_EQJ_HOR,
  Vector
} from "astronomy-engine";
import { raDecToUnitCartesian } from "../catalogs/spatialGrid.ts";
import {
  computeSkyQuaternion,
  horizontalToUnitCartesian,
  localSiderealTimeHours,
  rotateVecByQuaternion,
  toAstroObserver,
  unitCartesianToHorizontal,
  type ObserverLocation
} from "./skyTransforms.ts";
import { getSolarSystemTargets } from "./solarSystem.ts";

const CITIES: readonly { readonly name: string; readonly loc: ObserverLocation }[] = [
  { name: "Mumbai", loc: { latitudeDeg: 19.076, longitudeDeg: 72.8777 } },
  { name: "London", loc: { latitudeDeg: 51.5074, longitudeDeg: -0.1278 } },
  { name: "Sydney", loc: { latitudeDeg: -33.8688, longitudeDeg: 151.2093 } },
  { name: "Quito", loc: { latitudeDeg: -0.1807, longitudeDeg: -78.4678 } },
  { name: "Tokyo", loc: { latitudeDeg: 35.6762, longitudeDeg: 139.6503 } }
];

const TEST_DATES: readonly Date[] = [
  new Date("2026-03-21T18:30:00Z"),
  new Date("2026-06-21T22:15:00Z"),
  new Date("2026-12-17T14:00:00Z")
];

const SAMPLE_STARS: readonly { readonly ra: number; readonly dec: number }[] = [
  { ra: 6.7525, dec: -16.7161 },
  { ra: 18.6156, dec: 38.7837 },
  { ra: 2.5303, dec: 89.2641 },
  { ra: 14.261, dec: 19.1824 },
  { ra: 12.4433, dec: -63.099 }
];

void test("sky quaternion matches J2000 Rotation_EQJ_HOR across global cities", () => {
  const deg2rad = Math.PI / 180;
  const hour2rad = Math.PI / 12;

  for (const city of CITIES) {
    const obs = toAstroObserver(city.loc);
    for (const date of TEST_DATES) {
      const qSky = computeSkyQuaternion(date, city.loc);
      const rot = Rotation_EQJ_HOR(date, obs);
      const astroTime = MakeTime(date);

      for (const star of SAMPLE_STARS) {
        const eqVec = raDecToUnitCartesian(star.ra, star.dec);
        const horVec = rotateVecByQuaternion(qSky, eqVec);
        const derived = unitCartesianToHorizontal(horVec);

        const raRad = star.ra * hour2rad;
        const decRad = star.dec * deg2rad;
        const aeVec = new Vector(
          Math.cos(decRad) * Math.cos(raRad),
          Math.cos(decRad) * Math.sin(raRad),
          Math.sin(decRad),
          astroTime
        );
        const aeHor = HorizonFromVector(RotateVector(rot, aeVec), "");

        const altDiff = Math.abs(derived.altitudeDeg - aeHor.lat);
        let azDiff = Math.abs(derived.azimuthDeg - aeHor.lon);
        if (azDiff > 180) azDiff = 360 - azDiff;

        assert.ok(
          altDiff < 1e-4,
          `${city.name} alt mismatch: ${String(altDiff)} deg`
        );
        if (Math.abs(aeHor.lat) < 88) {
          assert.ok(
            azDiff < 1e-3,
            `${city.name} az mismatch: ${String(azDiff)} deg`
          );
        }
      }
    }
  }
});

void test("horizontalToUnitCartesian round-trips North, East, South, West, Zenith", () => {
  const cases = [
    { alt: 0, az: 0, expected: { x: 0, y: 0, z: -1 } },
    { alt: 0, az: 90, expected: { x: 1, y: 0, z: 0 } },
    { alt: 0, az: 180, expected: { x: 0, y: 0, z: 1 } },
    { alt: 0, az: 270, expected: { x: -1, y: 0, z: 0 } },
    { alt: 90, az: 0, expected: { x: 0, y: 1, z: 0 } }
  ];

  for (const item of cases) {
    const vec = horizontalToUnitCartesian(item.alt, item.az);
    assert.ok(Math.abs(vec.x - item.expected.x) < 1e-6);
    assert.ok(Math.abs(vec.y - item.expected.y) < 1e-6);
    assert.ok(Math.abs(vec.z - item.expected.z) < 1e-6);
  }
});

void test("localSiderealTimeHours and solar system ephemeris return bounded values", () => {
  const date = new Date("2026-12-17T14:00:00Z");
  const lst = localSiderealTimeHours(date, 72.8777);
  assert.ok(lst >= 0 && lst < 24);

  const bodies = getSolarSystemTargets(date, { latitudeDeg: 19.076, longitudeDeg: 72.8777 });
  assert.equal(bodies.length, 7);
  const sun = bodies.find((b) => b.id === "sun");
  assert.ok(sun !== undefined);
  assert.ok(sun.magnitude < -25);
});
