import assert from "node:assert/strict";
import test from "node:test";
import {
  computeHealpixTileCenter,
  decodeNestedPixel,
  encodeNestedPixel,
  queryVisibleHealpixTiles,
  vecToHealpixNest
} from "./healpix.ts";
import { raDecToUnitCartesian } from "./spatialGrid.ts";

void test("HEALPix NESTED encode/decode and vecToHealpixNest round-trip across faces", () => {
  const nside = 8;
  const totalPixels = 12 * nside * nside;
  for (let ipix = 0; ipix < totalPixels; ipix += 17) {
    const decoded = decodeNestedPixel(3, ipix);
    assert.equal(encodeNestedPixel(3, decoded.face, decoded.ix, decoded.iy), ipix);
    const center = computeHealpixTileCenter(3, ipix);
    assert.equal(vecToHealpixNest(3, center), ipix);
  }
});

void test("queryVisibleHealpixTiles returns tiles surrounding Orion M42", () => {
  const m42 = raDecToUnitCartesian(5 + 35.29 / 60, -5.391);
  const centerPix = vecToHealpixNest(4, m42);
  const tiles = queryVisibleHealpixTiles(4, m42, 12, 1.5);
  assert.ok(tiles.length > 0);
  assert.equal(tiles[0], centerPix);
});
