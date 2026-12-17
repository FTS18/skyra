import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeStarCatalog,
  encodeStarCatalog,
  raDecToUnitCartesian
} from "../index.ts";

void test("binary star catalog round-trip preserves attributes", () => {
  const vec = raDecToUnitCartesian(6.7525, -16.7161);
  const input = [
    {
      id: 32349,
      x: vec.x,
      y: vec.y,
      z: vec.z,
      magnitude: -1.46,
      bvColor: 0.0
    }
  ];

  const encoded = encodeStarCatalog(input);
  const decoded = decodeStarCatalog(encoded);

  assert.equal(decoded.count, 1);
  assert.equal(decoded.ids[0], 32349);
  assert.ok(Math.abs((decoded.magnitudes[0] ?? 0) - -1.46) < 1e-5);
  assert.ok(Math.abs((decoded.positions[0] ?? 0) - vec.x) < 1e-5);
});
