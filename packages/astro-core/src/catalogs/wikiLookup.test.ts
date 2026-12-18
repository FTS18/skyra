import assert from "node:assert/strict";
import test from "node:test";
import { buildWikiSearchCandidates, isAstronomicalWikiSummary } from "./wikiLookup.ts";

void test("buildWikiSearchCandidates disambiguates Mercury, Capella, DSOs, and ISS", () => {
  const mercury = buildWikiSearchCandidates({ name: "Mercury", kind: "planet" });
  assert.equal(mercury[0], "Mercury_(planet)");

  const capella = buildWikiSearchCandidates({ name: "Capella", kind: "star", hdId: 34029 });
  assert.ok(capella.includes("Capella_(star)"));
  assert.ok(capella.includes("Capella"));
  assert.ok(capella.includes("HD_34029"));

  const m31 = buildWikiSearchCandidates({ name: "M 031", kind: "dso" });
  assert.equal(m31[0], "Messier_31");

  const m42 = buildWikiSearchCandidates({ name: "M 42 (Orion Nebula)", kind: "dso" });
  assert.ok(m42.includes("Messier_42"));
  assert.ok(m42.includes("Orion_Nebula"));

  const lmc = buildWikiSearchCandidates({ name: "LMC (Large Magellanic Cloud)", kind: "dso" });
  assert.ok(lmc.includes("Large_Magellanic_Cloud"));

  const iss = buildWikiSearchCandidates({ name: "ISS (ZARYA)", kind: "satellite", noradId: 25544 });
  assert.equal(iss[0], "International_Space_Station");
});

void test("isAstronomicalWikiSummary rejects disambiguation pages and non-astro bios", () => {
  assert.equal(
    isAstronomicalWikiSummary({
      type: "disambiguation",
      extract: "Uranus is a Greek god or planet in astronomy."
    }),
    false
  );
  assert.equal(
    isAstronomicalWikiSummary({
      type: "standard",
      description: "German automobile manufacturer",
      extract: "Opel Astra is a compact car sold since 1991."
    }),
    false
  );
  assert.equal(
    isAstronomicalWikiSummary({
      type: "standard",
      description: "Seventh planet from the Sun",
      extract: "Uranus is the seventh planet from the Sun and an ice giant."
    }),
    true
  );
});
