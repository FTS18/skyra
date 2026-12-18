import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCustomCatalogText } from "./customCatalog.ts";

void describe("parseCustomCatalogText", () => {
  void it("parses HMS/DMS, CSV headers, and decimal coordinates accurately", () => {
    const raw = [
      "# Astrophotography targets",
      "Name,RA,Dec,Mag,Type",
      "NGC 7000 North America, 20h 58m 54s, +44° 19' 48\", 4.0, EN",
      "3C 273 Quasar; 12:29:06.7; +02:03:08.6; 12.9; QSO",
      "Comet Test\t18.5\t-22.25\t9.2\tComet",
      "bad-row-only-two, 12.0"
    ].join("\n");

    const parsed = parseCustomCatalogText(raw);
    assert.equal(parsed.entries.length, 3);
    assert.equal(parsed.skippedLines, 1);
    const first = parsed.entries[0];
    assert.ok(first);
    assert.equal(first.name, "NGC 7000 North America");
    assert.ok(Math.abs(first.raHours - 20.98166) < 1e-3);
    assert.ok(Math.abs(first.decDeg - 44.33) < 1e-2);
    assert.equal(parsed.entries[1]?.type, "QSO");
    assert.equal(parsed.entries[2]?.mag, 9.2);
  });
});
