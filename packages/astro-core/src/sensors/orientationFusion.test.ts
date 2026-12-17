import assert from "node:assert/strict";
import test from "node:test";
import {
  cameraQuaternionToHorizontal,
  complementaryFilterStep,
  deviceOrientationToWorldQuaternion,
  slerpQuaternion
} from "./orientationFusion.ts";

void test("deviceOrientationToWorldQuaternion aligns upright portrait North & East", () => {
  const north = deviceOrientationToWorldQuaternion({ alphaDeg: 0, betaDeg: 90, gammaDeg: 0 });
  const horNorth = cameraQuaternionToHorizontal(north);
  assert.ok(Math.abs(horNorth.altitudeDeg) < 0.01);
  assert.ok(horNorth.azimuthDeg < 0.01 || horNorth.azimuthDeg > 359.99);

  // alpha = 270 deg points phone back East (+90 deg Azimuth)
  const east = deviceOrientationToWorldQuaternion({ alphaDeg: 270, betaDeg: 90, gammaDeg: 0 });
  const horEast = cameraQuaternionToHorizontal(east);
  assert.ok(Math.abs(horEast.altitudeDeg) < 0.01);
  assert.ok(Math.abs(horEast.azimuthDeg - 90) < 0.01);
});

void test("deviceOrientationToWorldQuaternion remains lock-free pointing straight overhead", () => {
  const zenith = deviceOrientationToWorldQuaternion({ alphaDeg: 45, betaDeg: 180, gammaDeg: 0 });
  const horZenith = cameraQuaternionToHorizontal(zenith);
  assert.ok(horZenith.altitudeDeg > 89.9);
  assert.ok(Number.isFinite(horZenith.azimuthDeg));
});

void test("slerpQuaternion and complementaryFilterStep converge smoothly", () => {
  const a = deviceOrientationToWorldQuaternion({ alphaDeg: 0, betaDeg: 90, gammaDeg: 0 });
  const b = deviceOrientationToWorldQuaternion({ alphaDeg: 350, betaDeg: 90, gammaDeg: 0 });
  const mid = slerpQuaternion(a, b, 0.5);
  const horMid = cameraQuaternionToHorizontal(mid);
  assert.ok(Math.abs(horMid.azimuthDeg - 5) < 0.5);

  const filtered = complementaryFilterStep(a, b, { x: 0, y: 0, z: 0 }, 0.016, 0.5);
  const horFiltered = cameraQuaternionToHorizontal(filtered);
  assert.ok(horFiltered.azimuthDeg > 3 && horFiltered.azimuthDeg < 7);
});
