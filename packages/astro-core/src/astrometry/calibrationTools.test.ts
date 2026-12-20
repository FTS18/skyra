import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { raDecToUnitCartesian } from "../catalogs/spatialGrid.ts";
import { compareTwoSolveCatalogs } from "./catalogBlink.ts";
import {
  computeDistortionDiagnostics,
  computeRealFocalLengthMm,
  formatObjsCsv,
  formatRdlsCsv
} from "./calibrationDiagnostics.ts";
import {
  focalPxFromFovDeg,
  projectEqToImagePixel
} from "./quaternionSolver.ts";
import { parseSourceListText } from "./sourceListParser.ts";
import type { CameraProjectionModel, PlateSolveSolution, StarExtractionResult } from "./types.ts";

void describe("calibration, source list, exports, and catalog blink", () => {
  void it("parses CSV and JSON source lists and sorts brightest-first", () => {
    const csv = [
      "x,y,flux,fwhm",
      "120.5,240.0,300,2.2",
      "500.2,310.8,1800,3.1",
      "810.0,150.4,950,2.5",
      "300.1,420.9,620,2.4"
    ].join("\n");
    const parsedCsv = parseSourceListText(csv);
    assert.equal(parsedCsv.format, "csv");
    assert.equal(parsedCsv.inferredDimensions, true);
    assert.equal(parsedCsv.extraction.stars.length, 4);
    assert.equal(parsedCsv.extraction.stars[0]?.flux, 1800);
    assert.ok(parsedCsv.extraction.width > 810);

    const json = JSON.stringify({
      width: 1000,
      height: 800,
      stars: [
        { x: 100, y: 100, flux: 400 },
        { x: 200, y: 200, flux: 900 },
        { x: 300, y: 150, flux: 1500 },
        { x: 400, y: 500, flux: 700 }
      ]
    });
    const parsedJson = parseSourceListText(json);
    assert.equal(parsedJson.format, "json");
    assert.equal(parsedJson.inferredDimensions, false);
    assert.equal(parsedJson.extraction.width, 1000);
    assert.equal(parsedJson.extraction.stars[0]?.x, 300);

    assert.throws(() => parseSourceListText("x,y\n1,2\n3,4"), /at least 4/i);
  });

  void it("computes TAN vs distorted RMS, real focal length, and objs/rdls CSV exports", () => {
    const width = 1200;
    const height = 800;
    const f = focalPxFromFovDeg(height, 45);
    const centerEq = raDecToUnitCartesian(5.5, 0);
    const rightEq = raDecToUnitCartesian(5.5 - 6, 0);
    const downEq = raDecToUnitCartesian(5.5, -90);
    const model: CameraProjectionModel = {
      width,
      height,
      focalLengthPx: f,
      radialK1: -0.12,
      parity: 1,
      centerEq,
      rightEq,
      downEq,
      projectionKind: "tan-sip"
    };
    const offsets: readonly (readonly [number, number])[] = [
      [-1.0, -14], [-0.5, -8], [0.5, -10], [1.1, -15],
      [-0.8, 0], [0.0, 2], [0.9, 1],
      [-1.0, 14], [-0.4, 9], [0.6, 12], [1.0, 15]
    ];
    const stars = [];
    const matchedPairs = [];
    for (let i = 0; i < offsets.length; i += 1) {
      const [dRaH, dDec] = offsets[i] ?? [0, 0];
      const ra = 5.5 + dRaH;
      const dec = dDec;
      const p = projectEqToImagePixel(raDecToUnitCartesian(ra, dec), model);
      stars.push({
        x: p.x,
        y: p.y,
        peak: 200,
        flux: 1000 - i * 30,
        fwhmPx: 2.4,
        eccentricity: 0.1,
        snr: 20,
        trailAngleRad: 0,
        areaPx: 8
      });
      matchedPairs.push({
        detectedIndex: i,
        catalogId: 100 + i,
        name: i === 0 ? "TestStar" : null,
        raHours: ra,
        decDeg: dec,
        magnitude: 2 + i * 0.2,
        bvColor: 0.4,
        catalogX: p.x,
        catalogY: p.y,
        errorPx: 0,
        inFrame: true
      });
    }
    const extraction: StarExtractionResult = {
      width,
      height,
      stars,
      quality: {
        rating: "sharp",
        starCount: stars.length,
        medianFwhmPx: 2.4,
        medianEccentricity: 0.1,
        backgroundLevel: 10,
        backgroundNoise: 2,
        trailingDetected: false,
        urbanGlowDetected: false,
        maskedBottomPct: 0,
        summary: "Sharp test frame"
      },
      thresholdSigmaUsed: 5
    };
    const solution: PlateSolveSolution = {
      centerRaHours: 5.5,
      centerDecDeg: 0,
      fovHeightDeg: 45,
      fovWidthDeg: 63,
      rollDeg: 0,
      parity: 1,
      focalLengthPx: f,
      radialK1: -0.12,
      matchedInliers: matchedPairs.length,
      checkedDetectedStars: matchedPairs.length,
      residualRmsPx: 0,
      logOddsScore: 100,
      solveTimeMs: 10,
      confidenceTier: "high",
      fovHintSourceUsed: "none",
      projection: model,
      matchedPairs,
      visibleCatalogStars: matchedPairs.map((p) => ({
        catalogId: p.catalogId,
        name: p.name,
        raHours: p.raHours,
        decDeg: p.decDeg,
        magnitude: p.magnitude,
        bvColor: p.bvColor,
        x: p.catalogX,
        y: p.catalogY
      })),
      referenceBodies: []
    };

    const diag = computeDistortionDiagnostics(solution, extraction);
    assert.ok(diag !== null);
    assert.ok(diag.tanRmsPx > 1.0, `Expected measurable undistorted TAN RMS, got ${String(diag.tanRmsPx)}`);
    assert.ok(diag.modelRmsPx < 0.01);
    assert.ok(diag.improvementPct > 99);

    const focal = computeRealFocalLengthMm(solution, 36, 24);
    assert.ok(focal !== null);
    assert.ok(focal.focalLengthMm > 20 && focal.focalLengthMm < 40);
    assert.equal(focal.pixelPitchUm, 30);

    const objs = formatObjsCsv(extraction);
    assert.equal(objs.split("\n").length, stars.length + 1);
    const rdls = formatRdlsCsv(solution);
    assert.equal(rdls.split("\n").length, matchedPairs.length + 1);
    assert.ok(rdls.includes("TestStar"));
  });

  void it("classifies stationary, moved, only_a, and only_b objects across two frames", () => {
    const t0 = 1_700_000_000_000;
    const res = compareTwoSolveCatalogs(
      {
        id: "a",
        label: "Epoch A",
        savedAtMs: t0,
        centerRaHours: 10,
        centerDecDeg: 20,
        fovWidthDeg: 2,
        fovHeightDeg: 2,
        transients: [
          { x: 100, y: 100, snr: 20, flux: 500, raHours: 10.0, decDeg: 20.0 },
          { x: 200, y: 200, snr: 25, flux: 800, raHours: 10.01, decDeg: 20.01 },
          { x: 300, y: 300, snr: 15, flux: 300, raHours: 10.2, decDeg: 20.2 }
        ]
      },
      {
        id: "b",
        label: "Epoch B",
        savedAtMs: t0 + 3_600_000,
        centerRaHours: 10,
        centerDecDeg: 20,
        fovWidthDeg: 2,
        fovHeightDeg: 2,
        transients: [
          { x: 101, y: 100, snr: 21, flux: 510, raHours: 10.0 + 2 / 54000, decDeg: 20.0 },
          { x: 210, y: 205, snr: 26, flux: 820, raHours: 10.01, decDeg: 20.01 + 60 / 3600 },
          { x: 400, y: 400, snr: 30, flux: 1200, raHours: 10.3, decDeg: 19.8 }
        ]
      },
      15,
      300
    );
    assert.equal(res.overlapping, true);
    assert.equal(res.stationaryCount, 1);
    assert.equal(res.movedCount, 1);
    assert.equal(res.onlyACount, 1);
    assert.equal(res.onlyBCount, 1);
    const moved = res.entries.find((e) => e.kind === "moved");
    assert.ok(moved?.sepArcsec !== null && moved?.sepArcsec !== undefined && Math.abs(moved.sepArcsec - 60) < 1);
    assert.ok(
      moved.rateArcsecPerHour !== null && Math.abs(moved.rateArcsecPerHour - 60) < 1
    );
  });
});
