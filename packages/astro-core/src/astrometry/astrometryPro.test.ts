import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyFisheyeForward,
  buildKdTree4D,
  buildMultiPassQuadIndex,
  cameraPixelToEqUnit,
  computeBayesianLogOdds,
  computeMagnitudeRankCorrelation,
  computeMatchedGaussianMap,
  deblendSaddleBlob,
  decodeBinaryQuadIndex,
  encodeBinaryQuadIndex,
  encodeStarCatalog,
  estimateObservingWindow,
  evalSipPoly,
  extractStarsFromRgba,
  filterTransientsAgainstCatalogs,
  fitCameraModelFromMatches,
  focalPxFromFovDeg,
  formatFitsWcsHeader,
  formatSolutionJson,
  invertFisheyeRay,
  isFitsBuffer,
  parseFitsBuffer,
  parsePhotoExifMetadata,
  projectEqToImagePixel,
  queryKdTree4DRadius,
  raDecToUnitCartesian,
  refineWindowedCentroid,
  renderAnnotatedSvg,
  solveSkyPhotoFromDetections,
  type CameraProjectionModel,
  type DetectedStarBlob,
  type SipCoefficients
} from "../index.ts";

function buildBasisModel(
  raHours: number,
  decDeg: number,
  rollDeg: number,
  width: number,
  height: number,
  fovDeg: number,
  extras?: Partial<CameraProjectionModel>
): CameraProjectionModel {
  const c = raDecToUnitCartesian(raHours, decDeg);
  const upWorld = Math.abs(c.y) < 0.92 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const ex = c.y * upWorld.z - c.z * upWorld.y;
  const ey = c.z * upWorld.x - c.x * upWorld.z;
  const ez = c.x * upWorld.y - c.y * upWorld.x;
  const eLen = Math.hypot(ex, ey, ez) || 1;
  const r0 = { x: ex / eLen, y: ey / eLen, z: ez / eLen };
  const dx = c.y * r0.z - c.z * r0.y;
  const dy = c.z * r0.x - c.x * r0.z;
  const dz = c.x * r0.y - c.y * r0.x;
  const dLen = Math.hypot(dx, dy, dz) || 1;
  const d0 = { x: dx / dLen, y: dy / dLen, z: dz / dLen };
  const rad = (rollDeg * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  return {
    width,
    height,
    focalLengthPx: focalPxFromFovDeg(height, fovDeg),
    radialK1: 0,
    parity: 1,
    centerEq: c,
    rightEq: {
      x: r0.x * cosR + d0.x * sinR,
      y: r0.y * cosR + d0.y * sinR,
      z: r0.z * cosR + d0.z * sinR
    },
    downEq: {
      x: -r0.x * sinR + d0.x * cosR,
      y: -r0.y * sinR + d0.y * cosR,
      z: -r0.z * sinR + d0.z * cosR
    },
    ...extras
  };
}

function buildMinimalTiffExif(focal35mm: number): Uint8Array {
  const buf = new ArrayBuffer(64);
  const view = new DataView(buf);
  view.setUint16(0, 0x4949, false); // "II" LE
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true); // IFD0 offset
  view.setUint16(8, 1, true);
  view.setUint16(10, 0x8769, true); // ExifIFD pointer
  view.setUint16(12, 4, true);
  view.setUint32(14, 1, true);
  view.setUint32(18, 26, true);
  view.setUint32(22, 0, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 0xa405, true); // FocalLengthIn35mmFilm
  view.setUint16(30, 3, true);
  view.setUint32(32, 1, true);
  view.setUint16(36, focal35mm, true);
  return new Uint8Array(buf);
}

void describe("astrometry pro upgrades", () => {
  void it("4D KD-tree ball queries match brute force exactly", () => {
    const count = 400;
    const coords = new Float32Array(count * 4);
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < count; i += 1) {
      coords[i * 4] = rand();
      coords[i * 4 + 1] = (rand() - 0.5) * 0.9;
      coords[i * 4 + 2] = rand();
      coords[i * 4 + 3] = (rand() - 0.5) * 0.9;
    }
    const tree = buildKdTree4D(coords, [0], [count]);
    const out = new Int32Array(count);
    const stack = new Int32Array(128);
    const radius = 0.22;

    for (let q = 0; q < 20; q += 1) {
      const q0 = rand();
      const q1 = (rand() - 0.5) * 0.8;
      const q2 = rand();
      const q3 = (rand() - 0.5) * 0.8;
      const kdCount = queryKdTree4DRadius(tree, coords, 0, q0, q1, q2, q3, radius, out, count, stack);
      const kdSet = new Set<number>(Array.from(out.subarray(0, kdCount)));

      const brute = new Set<number>();
      for (let i = 0; i < count; i += 1) {
        const d0 = q0 - (coords[i * 4] ?? 0);
        const d1 = q1 - (coords[i * 4 + 1] ?? 0);
        const d2 = q2 - (coords[i * 4 + 2] ?? 0);
        const d3 = q3 - (coords[i * 4 + 3] ?? 0);
        if (d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3 <= radius * radius) brute.add(i);
      }
      assert.equal(kdSet.size, brute.size);
      for (const idx of brute) assert.ok(kdSet.has(idx));
    }
  });

  void it("round-trips binary SKQI quad index with KD-tree and metadata", () => {
    const stars = [];
    for (let i = 0; i < 60; i += 1) {
      const ra = 5.0 + (i % 10) * 0.14;
      const dec = -10 + Math.floor(i / 10) * 3.5;
      const v = raDecToUnitCartesian(ra, dec);
      stars.push({
        index: i,
        id: 1000 + i,
        unitEq: v,
        magnitude: 2.0 + i * 0.04,
        bvColor: 0.2
      });
    }
    const encodedCat = encodeStarCatalog(
      stars.map((s) => ({
        id: s.id,
        x: s.unitEq.x,
        y: s.unitEq.y,
        z: s.unitEq.z,
        pmx: 0,
        pmy: 0,
        pmz: 0,
        magnitude: s.magnitude,
        bvColor: s.bvColor
      }))
    );
    assert.ok(encodedCat.byteLength > 0);
    const built = buildMultiPassQuadIndex(stars, [
      {
        name: "test-wide",
        healpixOrder: 2,
        maxPerCell: 20,
        maxMagnitude: 6,
        minDiamDeg: 3,
        maxDiamDeg: 25,
        maxQuadsPerStar: 12,
        passes: 2
      }
    ]);
    assert.ok(built.quadCount > 0);
    const packed = encodeBinaryQuadIndex(built);
    const decoded = decodeBinaryQuadIndex(packed);
    assert.equal(decoded.stars.length, built.stars.length);
    assert.equal(decoded.quadCount, built.quadCount);
    assert.equal(decoded.tierCount, built.tierCount);
    assert.ok(decoded.kdTree !== undefined);
    assert.ok(decoded.spatialBuckets.size > 0);
    assert.equal(decoded.tierMeta?.[0]?.count, built.tierMeta?.[0]?.count);

    // SKQI v2 compact octahedral encoding cuts star payload in half with sub-milliarcsecond precision.
    const compact = encodeBinaryQuadIndex(built, { compact: true });
    assert.ok(compact.byteLength < packed.byteLength, "Expected SKQI v2 payload smaller than v1");
    const decodedV2 = decodeBinaryQuadIndex(compact);
    assert.equal(decodedV2.stars.length, built.stars.length);
    assert.equal(decodedV2.quadCount, built.quadCount);
    for (let i = 0; i < built.stars.length; i += 1) {
      const a = built.stars[i];
      const b = decodedV2.stars[i];
      assert.ok(a && b);
      const dot = Math.min(1, a.unitEq.x * b.unitEq.x + a.unitEq.y * b.unitEq.y + a.unitEq.z * b.unitEq.z);
      const errArcsec = (Math.acos(dot) * 180 * 3600) / Math.PI;
      assert.ok(errArcsec < 0.05, `Octahedral error too large: ${String(errArcsec)}"`);
      assert.ok(Math.abs(a.magnitude - b.magnitude) < 0.002);
    }
  });

  void it("recovers TAN-SIP order-2 distortion, off-center CRPIX, and fisheye roundtrips", () => {
    const trueSip: SipCoefficients = {
      order: 2,
      a: [0.03, -0.015, 0.02, 0, 0, 0, 0],
      b: [-0.02, 0.025, 0.018, 0, 0, 0, 0],
      ap: [-0.03, 0.015, -0.02, 0, 0, 0, 0],
      bp: [0.02, -0.025, -0.018, 0, 0, 0, 0]
    };
    const model = buildBasisModel(5.58, -1.2, 20, 1000, 750, 56, {
      projectionKind: "tan-sip",
      crpixX: 540,
      crpixY: 345,
      sip: trueSip
    });
    const matches = [];
    for (let i = 0; i < 24; i += 1) {
      const ra = 4.9 + (i % 6) * 0.28;
      const dec = -14 + Math.floor(i / 6) * 9.0;
      const sky = raDecToUnitCartesian(ra, dec);
      const p = projectEqToImagePixel(sky, model);
      assert.ok(p.inFront);
      matches.push({ px: p.x, py: p.y, sky });
    }
    const fitted = fitCameraModelFromMatches(
      matches,
      1000,
      750,
      1,
      model.focalLengthPx,
      true,
      "tan-sip",
      true
    );
    let sumErr2 = 0;
    for (const m of matches) {
      const p = projectEqToImagePixel(m.sky, fitted);
      sumErr2 += (p.x - m.px) ** 2 + (p.y - m.py) ** 2;
    }
    const rms = Math.sqrt(sumErr2 / matches.length);
    assert.ok(rms < 0.8, `Expected TAN-SIP fit RMS < 0.8px, got ${String(rms)}`);
    assert.ok(Math.abs(evalSipPoly(trueSip.a, 0.2, -0.1, 2) - 0.0017) < 0.001);

    for (const kind of ["equidistant", "equisolid", "stereographic"] as const) {
      const u = 0.45;
      const v = -0.32;
      const ray = invertFisheyeRay(kind, u, v);
      const proj = applyFisheyeForward(kind, ray.z, ray.x, ray.y);
      assert.ok(proj !== null);
      assert.ok(Math.hypot(proj[0] - u, proj[1] - v) < 1e-6);
    }
  });

  void it("rewards coherent magnitude rank and penalizes inverted ranks in Bayesian log-odds", () => {
    const fluxes = [900, 600, 420, 300, 180, 120, 80, 50];
    const goodMags = [0.2, 0.8, 1.4, 2.0, 2.7, 3.3, 4.0, 4.6];
    const badMags = [...goodMags].reverse();
    const rGood = computeMagnitudeRankCorrelation(fluxes, goodMags);
    const rBad = computeMagnitudeRankCorrelation(fluxes, badMags);
    assert.ok(rGood !== null && rGood > 0.99);
    assert.ok(rBad !== null && rBad < -0.99);

    const common = {
      checkCount: 16,
      catalogCountInFrame: 120,
      frameAreaPx: 1000 * 750,
      matchRadiusPx: 8,
      matchedDetIndices: [0, 1, 2, 3, 4, 5, 6, 7],
      matchedDistSqPx: [0.4, 0.8, 1.0, 0.5, 1.2, 0.7, 0.6, 0.9],
      extraBodyHits: 0
    };
    const scoreGood = computeBayesianLogOdds({ ...common, magnitudeRankCorr: rGood });
    const scoreBad = computeBayesianLogOdds({ ...common, magnitudeRankCorr: rBad });
    assert.ok(scoreGood.logOdds > scoreBad.logOdds + 15);
  });

  void it("deblends tight double blobs, smooths noise, and refines Gaussian windowed centroid", () => {
    const width = 48;
    const height = 48;
    const net = new Float32Array(width * height);
    const trueX = 24.37;
    const trueY = 23.68;
    for (let y = 16; y <= 32; y += 1) {
      for (let x = 16; x <= 32; x += 1) {
        net[y * width + x] = 180 * Math.exp(-((x - trueX) ** 2 + (y - trueY) ** 2) / 3.6);
      }
    }
    const smoothed = computeMatchedGaussianMap(net, width, height);
    assert.ok((smoothed[24 * width + 24] ?? 0) > 40);
    const [wx, wy] = refineWindowedCentroid(net, width, height, 25.0, 23.0, 2.8);
    assert.ok(Math.hypot(wx - trueX, wy - trueY) < 0.12);

    // Build two overlapping peaks separated by 6px with a deep saddle dip between them.
    const xs: number[] = [];
    const ys: number[] = [];
    const vals: number[] = [];
    for (let y = 18; y <= 24; y += 1) {
      for (let x = 16; x <= 28; x += 1) {
        const v =
          180 * Math.exp(-((x - 19) ** 2 + (y - 21) ** 2) / 2.2) +
          165 * Math.exp(-((x - 25) ** 2 + (y - 21) ** 2) / 2.2);
        if (v >= 20) {
          xs.push(x);
          ys.push(y);
          vals.push(v);
        }
      }
    }
    const comps = deblendSaddleBlob(
      Int32Array.from(xs),
      Int32Array.from(ys),
      Float32Array.from(vals),
      xs.length,
      20
    );
    assert.ok(comps !== null && comps.length === 2);
  });

  void it("parses 16-bit synthetic FITS frame and preserves header focal/date metadata", () => {
    const w = 32;
    const h = 32;
    const headerBytes = 2880;
    const dataBytes = w * h * 2;
    const paddedDataBytes = Math.ceil(dataBytes / 2880) * 2880;
    const buf = new ArrayBuffer(headerBytes + paddedDataBytes);
    const u8 = new Uint8Array(buf);
    u8.fill(32, 0, headerBytes);
    const cards = [
      "SIMPLE  =                    T",
      "BITPIX  =                   16",
      "NAXIS   =                    2",
      `NAXIS1  =                   ${String(w)}`,
      `NAXIS2  =                   ${String(h)}`,
      "BSCALE  =                    1",
      "BZERO   =                32768",
      "FOCALLEN=                200.0",
      "XPIXSZ  =                 3.76",
      "DATE-OBS= '2026-12-19T20:15:00Z'",
      "END"
    ];
    cards.forEach((card, idx) => {
      const padded = card.padEnd(80, " ");
      for (let i = 0; i < 80; i += 1) {
        u8[idx * 80 + i] = padded.charCodeAt(i);
      }
    });
    const view = new DataView(buf);
    for (let i = 0; i < w * h; i += 1) {
      view.setInt16(headerBytes + i * 2, i === 500 ? -1000 : -32700, false);
    }

    assert.equal(isFitsBuffer(buf), true);
    const parsed = parseFitsBuffer(buf);
    assert.equal(parsed.width, w);
    assert.equal(parsed.height, h);
    assert.equal(parsed.linearLum.length, w * h);
    assert.equal(parsed.previewRgba.length, w * h * 4);
    assert.ok(parsed.exif.dateTimeMs !== null);
    assert.ok(parsed.exif.estimatedVerticalFovDeg !== null);
  });

  void it("parses EXIF focal length from raw TIFF, PNG eXIf, and WebP EXIF containers", () => {
    const tiff = buildMinimalTiffExif(35);
    assert.equal(parsePhotoExifMetadata(tiff.buffer as ArrayBuffer, 1200, 800).focalLength35mm, 35);

    // PNG eXIf container
    const png = new Uint8Array(8 + 12 + tiff.length + 12);
    const pv = new DataView(png.buffer);
    pv.setUint32(0, 0x89504e47, false);
    pv.setUint32(4, 0x0d0a1a0a, false);
    pv.setUint32(8, tiff.length, false);
    png.set([0x65, 0x58, 0x49, 0x66], 12); // eXIf
    png.set(tiff, 16);
    png.set([0x49, 0x45, 0x4e, 0x44], 20 + tiff.length); // IEND
    assert.equal(parsePhotoExifMetadata(png.buffer, 1200, 800).focalLength35mm, 35);

    // WebP RIFF/EXIF container
    const webp = new Uint8Array(12 + 8 + tiff.length);
    const wv = new DataView(webp.buffer);
    webp.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
    wv.setUint32(4, webp.length - 8, true);
    webp.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
    webp.set([0x45, 0x58, 0x49, 0x46], 12); // EXIF
    wv.setUint32(16, tiff.length, true);
    webp.set(tiff, 20);
    assert.equal(parsePhotoExifMetadata(webp.buffer, 1200, 800).focalLength35mm, 35);
  });

  void it("flags unmatched bright transients and exports FITS WCS, JSON, and annotated SVG", () => {
    const stars = [];
    for (let i = 0; i < 42; i += 1) {
      const ra = 5.1 + (i % 7) * 0.16;
      const dec = -8 + Math.floor(i / 7) * 3.1;
      const v = raDecToUnitCartesian(ra, dec);
      stars.push({
        index: i,
        id: 2000 + i,
        unitEq: v,
        magnitude: 1.5 + i * 0.08,
        bvColor: 0.15
      });
    }
    const idx = buildMultiPassQuadIndex(stars, [
        {
          name: "trans-tier",
          healpixOrder: 2,
          maxPerCell: 25,
          maxMagnitude: 6,
          minDiamDeg: 4,
          maxDiamDeg: 26,
          maxQuadsPerStar: 12,
          passes: 2
        }
      ]
    );
    const m = buildBasisModel(5.55, -1.0, 12, 1000, 750, 26, {
      projectionKind: "tan-sip",
      sip: {
        order: 2,
        a: [0.01, 0, 0.01, 0, 0, 0, 0],
        b: [0, 0.01, 0, 0, 0, 0, 0],
        ap: [-0.01, 0, -0.01, 0, 0, 0, 0],
        bp: [0, -0.01, 0, 0, 0, 0, 0]
      }
    });
    const dets: DetectedStarBlob[] = [];
    for (const st of idx.stars) {
      const p = projectEqToImagePixel(st.unitEq, m);
      if (p.inFront && p.x > 16 && p.x < 984 && p.y > 16 && p.y < 734) {
        dets.push({
          x: p.x,
          y: p.y,
          peak: 220,
          flux: 1000 * Math.pow(10, -0.4 * st.magnitude),
          fwhmPx: 2.2,
          eccentricity: 0.1,
          snr: 30,
          trailAngleRad: 0,
          areaPx: 6
        });
      }
    }
    // Inject one bright uncataloged transient far from any grid star.
    dets.unshift({
      x: 135,
      y: 125,
      peak: 235,
      flux: 350,
      fwhmPx: 2.4,
      eccentricity: 0.08,
      snr: 42,
      trailAngleRad: 0,
      areaPx: 8
    });

    const outcome = solveSkyPhotoFromDetections(dets, idx, {
      width: 1000,
      height: 750,
      hintedVerticalFovDeg: 26,
      fovHintSource: "manual",
      indexSource: "core"
    });
    if (!outcome.ok) {
      assert.fail(outcome.message);
    }
    assert.equal(outcome.solution.indexSource, "core");
    assert.ok((outcome.solution.unmatchedTransients?.length ?? 0) >= 1);
    assert.ok(
      Math.abs((outcome.solution.photometricZeropoint ?? 0) - 7.5) < 0.15,
      `Expected ZP ~7.5, got ${String(outcome.solution.photometricZeropoint)} (inliers=${String(outcome.solution.matchedPairs.length)})`
    );
    const estMag = outcome.solution.unmatchedTransients?.[0]?.estimatedMag ?? 0;
    assert.ok(Math.abs(estMag - 1.14) < 0.25, `Expected transient mag ~1.14, got ${String(estMag)}`);

    const wcs = formatFitsWcsHeader(outcome.solution, "test.fits");
    assert.ok(wcs.includes("CTYPE1"));
    assert.ok(wcs.includes("CD1_1"));
    assert.ok(wcs.includes("END"));

    const json = formatSolutionJson(outcome.solution, "test.fits", null);
    assert.ok(json.includes('"unmatchedTransients"'));

    const svg = renderAnnotatedSvg(outcome.solution, null, "test.fits");
    assert.ok(svg.startsWith("<svg"));
    assert.ok(svg.includes("<polygon"));
  });

  void it("respects off-center CRPIX in cameraPixelToEqUnit and computes observing window", () => {
    const model = buildBasisModel(5.58, -1.2, 0, 1000, 750, 40, {
      crpixX: 620,
      crpixY: 310
    });
    const ray = cameraPixelToEqUnit(model, 620, 310);
    const dot = Math.min(1, ray.x * model.centerEq.x + ray.y * model.centerEq.y + ray.z * model.centerEq.z);
    assert.ok((Math.acos(dot) * 180) / Math.PI < 0.05, "Expected CRPIX pixel to map to optical center");

    const win = estimateObservingWindow(
      model,
      { latitudeDeg: 26.45, longitudeDeg: 80.33 },
      Date.UTC(2026, 11, 20, 12, 0, 0),
      20
    );
    assert.equal(win.status, "window");
    assert.equal(win.bestMonthLabel, "Dec");
    assert.ok(win.durationHours >= 3 && win.maxAltDeg > 55);
  });

  void it("suppresses transients matching deeper catalog stars or known DSOs while keeping true unknowns", () => {
    const model = buildBasisModel(12.456, 13.04, 0, 1280, 850, 1.8);
    const knownStarEq = raDecToUnitCartesian(12.456, 13.04);
    const knownStarPx = projectEqToImagePixel(knownStarEq, model);
    const dsoEq = raDecToUnitCartesian(12.47, 13.12);
    const dsoPx = projectEqToImagePixel(dsoEq, model);
    const unknownEq = raDecToUnitCartesian(12.42, 12.88);
    const unknownPx = projectEqToImagePixel(unknownEq, model);

    const deeperIdx = buildMultiPassQuadIndex([
      { index: 0, id: 1, magnitude: 10.9, bvColor: 0.4, unitEq: knownStarEq }
    ]);
    const filtered = filterTransientsAgainstCatalogs(
      {
        centerRaHours: 12.456,
        centerDecDeg: 13.04,
        fovHeightDeg: 1.8,
        fovWidthDeg: 2.7,
        rollDeg: 0,
        parity: 1,
        focalLengthPx: model.focalLengthPx,
        radialK1: 0,
        matchedInliers: 24,
        checkedDetectedStars: 30,
        residualRmsPx: 0.4,
        logOddsScore: 100,
        solveTimeMs: 120,
        confidenceTier: "high",
        fovHintSourceUsed: "none",
        projection: model,
        matchedPairs: [],
        visibleCatalogStars: [],
        referenceBodies: [],
        unmatchedTransients: [
          { x: knownStarPx.x + 0.5, y: knownStarPx.y - 0.5, snr: 80, flux: 5000, raHours: 12.456, decDeg: 13.04 },
          { x: dsoPx.x, y: dsoPx.y, snr: 45, flux: 3200, raHours: 12.47, decDeg: 13.12 },
          { x: unknownPx.x, y: unknownPx.y, snr: 35, flux: 2400, raHours: 12.42, decDeg: 12.88 }
        ]
      },
      [deeperIdx],
      [
        {
          id: "M 87",
          name: "M 87",
          dsoType: "e",
          dim: "8x6",
          magnitude: 8.6,
          raHours: 12.47,
          decDeg: 13.12,
          unitPosition: { x: 0, y: 0, z: 1 }
        }
      ]
    );
    assert.equal(filtered.suppressedByCatalog, 1);
    assert.equal(filtered.suppressedByDso, 1);
    assert.equal(filtered.kept.length, 1);
    assert.ok(Math.abs((filtered.kept[0]?.raHours ?? 0) - 12.42) < 1e-4);
  });

  void it("recovers a saturated bright star embedded inside a large reflection halo", () => {
    const w = 768;
    const h = 768;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const d = Math.hypot(x - 384, y - 384);
        // Oversized reflection halo (> maxBlobArea) around a clipped star smaller than Moon glare disks.
        const halo = 115 * Math.exp(-(d * d) / (2 * 22 * 22));
        const core = d <= 4.5 ? 255 : 255 * Math.exp(-((d - 4.5) * (d - 4.5)) / (2 * 4.5 * 4.5));
        const lum = Math.min(255, Math.round(14 + Math.max(halo, core)));
        const off = (y * w + x) * 4;
        rgba[off] = lum;
        rgba[off + 1] = lum;
        rgba[off + 2] = Math.min(255, lum + 12);
        rgba[off + 3] = 255;
      }
    }
    const ext = extractStarsFromRgba(rgba, w, h, { maxStars: 40, autoMaskHorizon: false });
    assert.ok(ext.stars.length >= 1, "Expected saturated halo star to be recovered");
    const hit = ext.stars.find((s) => Math.hypot(s.x - 384, s.y - 384) < 4);
    assert.ok(hit !== undefined, "Expected recovered centroid near (384, 384)");
    assert.ok(hit.peak >= 180, "Expected recovered bright star peak to stay unattenuated");
  });

  void it("builds unique 16-pass uniform spatial quads across crowded and sparse cells", () => {
    const stars = Array.from({ length: 65 }, (_, i) => {
      const raHours = i < 45 ? 10 + ((i % 9) - 4) * 0.08 : (i * 1.13) % 24;
      const decDeg = i < 45 ? 20 + (Math.floor(i / 9) - 2) * 0.8 : -40 + ((i * 7) % 80);
      return {
        index: i,
        id: i + 1,
        unitEq: raDecToUnitCartesian(raHours, decDeg),
        magnitude: 4.5 + (i % 6) * 0.4,
        bvColor: 0.5
      };
    });
    const index = buildMultiPassQuadIndex(
      stars,
      [
        {
          name: "wide",
          healpixOrder: 3,
          maxPerCell: 3,
          maxMagnitude: 9.0,
          minDiamDeg: 0.4,
          maxDiamDeg: 18,
          maxQuadsPerStar: 12,
          passes: 16
        }
      ],
      true
    );
    assert.ok(index.quadCount >= 20, `Expected >= 20 unique quads across 16 passes, got ${String(index.quadCount)}`);
    const packedSet = new Set<string>();
    for (let q = 0; q < index.quadCount; q += 1) {
      const base = q * 4;
      const key = [
        index.quadStarIds[base] ?? 0,
        index.quadStarIds[base + 1] ?? 0,
        index.quadStarIds[base + 2] ?? 0,
        index.quadStarIds[base + 3] ?? 0
      ]
        .sort((a, b) => a - b)
        .join(",");
      assert.equal(packedSet.has(key), false, `Duplicate quad star set ${key}`);
      packedSet.add(key);
    }
  });
});
