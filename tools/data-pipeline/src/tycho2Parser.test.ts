import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTycho2Line } from "./tycho2Parser.ts";

// Real pipe-delimited rows sampled from VizieR CDS I/259 tyc2.dat.00.gz.
const REAL_ROW_1 =
  "0001 00008 1| |  2.31750494|  2.23184345|  -16.3|   -9.0| 68| 73| 1.7| 1.8|1958.89|1951.94| 4|1.0|1.0|0.9|1.0|12.146|0.158|12.146|0.223|999| |         |  2.31754222|  2.23186444|1.67|1.54| 88.0|100.8| |-0.2";
const REAL_ROW_2 =
  "0001 00013 1| |  1.12558209|  2.26739400|   27.7|   -0.5|  9| 12| 1.2| 1.2|1990.76|1989.25| 8|1.0|0.8|1.0|0.7|10.488|0.038| 8.670|0.015|999|T|         |  1.12551889|  2.26739556|1.81|1.52|  9.3| 12.7| |-0.2";
const REAL_ROW_3_MISSING_BT =
  "0001 00016 1| |  1.05686490|  1.89782870|  -25.9|  -44.4| 85| 99| 2.1| 2.4|1959.29|1945.16| 3|0.4|0.5|0.4|0.5|      |     |11.100|0.243|999| |         |  1.05692417|  1.89793306|1.81|1.54|108.5|150.2| |-0.1";

void describe("Tycho-2 I/259 parser", () => {
  void it("parses real CDS I/259 rows with official V and B-V transforms and high-bit IDs", () => {
    const star = parseTycho2Line(REAL_ROW_2, 11.8);
    assert.ok(star, "Expected real row TYC 1-13-1 to parse");
    // V = 8.670 - 0.09*(10.488 - 8.670) = 8.50638
    assert.ok(Math.abs(star.magnitude - 8.50638) < 1e-4, `Unexpected V mag: ${String(star.magnitude)}`);
    // B-V = 0.85*(10.488 - 8.670) = 1.5453
    assert.ok(Math.abs(star.bvColor - 1.5453) < 1e-3, `Unexpected B-V: ${String(star.bvColor)}`);
    assert.ok((star.id & 0x80000000) !== 0, "Expected high bit set to avoid HYG ID collisions");
    const len = Math.hypot(star.unitEq.x, star.unitEq.y, star.unitEq.z);
    assert.ok(Math.abs(len - 1) < 1e-6);
  });

  void it("respects magnitude cutoff and falls back to VT when BT is missing", () => {
    assert.equal(parseTycho2Line(REAL_ROW_1, 11.8), null, "Row fainter than cutoff should be filtered");
    const star = parseTycho2Line(REAL_ROW_3_MISSING_BT, 11.8);
    assert.ok(star, "VT-only row should still parse");
    assert.ok(Math.abs(star.magnitude - 11.1) < 1e-4);
    assert.equal(star.bvColor, 0.6);
  });

  void it("rejects short or malformed rows cleanly", () => {
    assert.equal(parseTycho2Line("", 11.8), null);
    assert.equal(parseTycho2Line("invalid|row|only", 11.8), null);
    assert.equal(
      parseTycho2Line("0001 00001 1| |  999.0|  0.0|0|0|0|0|0|0|0|0|0|0|0|0|0|10.0|0|10.0|0|0| | |0|0|0|0|0|0| |0", 11.8),
      null
    );
  });
});
