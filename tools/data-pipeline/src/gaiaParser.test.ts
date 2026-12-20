import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseGaiaCsvLine } from "./gaiaParser.ts";

// Real Gaia DR3 rows returned by ESA TAP sync query (`gaiadr3.gaia_source`).
const GAIA_ROW_1 = "138826129125942656,45.81526077306861,35.717544401556836,13.0293,1.2519922";
const GAIA_ROW_2 = "138862378649972096,45.21423201277587,35.76056927496913,9.91002,1.5068789";

void describe("Gaia DR3 CSV parser", () => {
  void it("parses real ESA Gaia DR3 rows with photometric V conversion and unit vectors", () => {
    const star = parseGaiaCsvLine(GAIA_ROW_1, 14.0);
    assert.ok(star, "Expected real Gaia DR3 row to parse");
    // V = 13.0293 - (-0.0176 - 0.00686*1.252 - 0.1732*1.252^2) ~= 13.327
    assert.ok(star.magnitude > 13.2 && star.magnitude < 13.5, `Unexpected V mag: ${String(star.magnitude)}`);
    assert.ok(star.bvColor > 0.8 && star.bvColor < 1.0);
    assert.equal((star.id & 0xc0000000) >>> 0, 0xc0000000);
    const len = Math.hypot(star.unitEq.x, star.unitEq.y, star.unitEq.z);
    assert.ok(Math.abs(len - 1) < 1e-6);
  });

  void it("filters header, malformed rows, and stars fainter than cutoff", () => {
    assert.equal(parseGaiaCsvLine("source_id,ra,dec,phot_g_mean_mag,bp_rp", 14.0), null);
    assert.equal(parseGaiaCsvLine(GAIA_ROW_1, 12.0), null);
    assert.equal(parseGaiaCsvLine("bad,999,0,10.0,0.5", 14.0), null);
    const star = parseGaiaCsvLine(GAIA_ROW_2, 11.0);
    assert.ok(star !== null);
  });
});
