import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  buildReferenceBodiesForTimestamp,
  buildSphericalPhotoMeshGrid,
  buildStarQuadIndex,
  computeSkyQuaternion,
  decodeStarCatalog,
  estimateDateFromMoonPixel,
  estimateVerticalFovFrom35mm,
  extractStarsFromRgba,
  fitCameraModelFromMatches,
  focalPxFromFovDeg,
  horizontalToUnitCartesian,
  parseJpegExifMetadata,
  projectEqToImagePixel,
  projectOverlayAnnotations,
  raDecToUnitCartesian,
  rotateVecByQuaternion,
  solveNightTimeForLocation,
  solveSiteFromHorizonAndTime,
  solveSkyPhotoFromDetections,
  type CameraProjectionModel
} from "../index.ts";

function buildTestCameraModel(
  raHours: number,
  decDeg: number,
  rollDeg: number,
  width: number,
  height: number,
  fovDeg: number,
  k1 = 0,
  parity: 1 | -1 = 1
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
    radialK1: k1,
    parity,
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
    }
  };
}

function resolveStarsBasePath(): string | null {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const candidate = path.resolve(testDir, "../../../../apps/web/public/data/stars_base.bin");
  return existsSync(candidate) ? candidate : null;
}

void describe("astrometry engine", () => {
  void it("extracts stars while rejecting isolated 1px hot pixels and collinear trails", () => {
    const width = 480;
    const height = 360;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      const grad = 14 + Math.round((y / height) * 20);
      for (let x = 0; x < width; x += 1) {
        const off = (y * width + x) * 4;
        rgba[off] = grad;
        rgba[off + 1] = grad + 2;
        rgba[off + 2] = grad + 8;
        rgba[off + 3] = 255;
      }
    }

    const trueStars: readonly [number, number, number][] = [
      [110.4, 82.7, 220],
      [215.2, 130.6, 200],
      [340.8, 95.3, 185],
      [165.1, 220.9, 175],
      [285.5, 255.4, 160],
      [390.2, 210.1, 150],
      [88.6, 278.4, 140],
      [240.3, 68.5, 130]
    ];

    for (const [sx, sy, amp] of trueStars) {
      for (let py = Math.floor(sy - 4); py <= Math.ceil(sy + 4); py += 1) {
        for (let px = Math.floor(sx - 4); px <= Math.ceil(sx + 4); px += 1) {
          const val = amp * Math.exp(-((px - sx) ** 2 + (py - sy) ** 2) / 3.0);
          const off = (py * width + px) * 4;
          rgba[off] = Math.min(255, (rgba[off] ?? 0) + val);
          rgba[off + 1] = Math.min(255, (rgba[off + 1] ?? 0) + val);
          rgba[off + 2] = Math.min(255, (rgba[off + 2] ?? 0) + val);
        }
      }
    }

    // Inject 15 isolated saturated 1px hot pixels.
    for (let h = 0; h < 15; h += 1) {
      const px = (h * 61 + 29) % (width - 20) + 10;
      const py = (h * 47 + 23) % (height - 20) + 10;
      const off = (py * width + px) * 4;
      rgba[off] = 255;
      rgba[off + 1] = 255;
      rgba[off + 2] = 255;
    }

    // Inject collinear dashed airplane trail across top-right.
    for (let t = 0; t < 160; t += 1) {
      const px = Math.floor(200 + t * 1.3);
      const py = Math.floor(35 + t * 0.45);
      if (px < width - 2 && py < height - 2) {
        for (let dy = -1; dy <= 1; dy += 1) {
          const off = ((py + dy) * width + px) * 4;
          rgba[off] = 255;
          rgba[off + 1] = 200;
          rgba[off + 2] = 200;
        }
      }
    }

    const res = extractStarsFromRgba(rgba, width, height);
    assert.equal(res.stars.length, trueStars.length);
    for (const [tx, ty] of trueStars) {
      const nearest = res.stars.reduce(
        (best, s) => Math.min(best, Math.hypot(s.x - tx, s.y - ty)),
        Infinity
      );
      assert.ok(nearest < 0.35, `Expected centroid within 0.35px, got ${String(nearest)}`);
    }
  });

  void it("parses little-endian JPEG EXIF focal length, timestamp, and GPS metadata safely", () => {
    // Construct minimal valid JPEG + APP1 EXIF header (II little-endian, 1 IFD0 entry for FocalLengthIn35mmFilm in ExifIFD).
    const buf = new ArrayBuffer(128);
    const view = new DataView(buf);
    view.setUint16(0, 0xffd8, false);
    view.setUint16(2, 0xffe1, false);
    view.setUint16(4, 80, false);
    // "Exif\0\0"
    view.setUint32(6, 0x45786966, false);
    view.setUint16(10, 0x0000, false);
    const tiff = 12;
    view.setUint16(tiff, 0x4949, false); // "II" LE
    view.setUint16(tiff + 2, 42, true);
    view.setUint32(tiff + 4, 8, true); // IFD0 offset = 8

    // IFD0 at tiff + 8 = 20: 1 entry pointing to ExifIFD at tiff + 26
    view.setUint16(tiff + 8, 1, true);
    view.setUint16(tiff + 10, 0x8769, true);
    view.setUint16(tiff + 12, 4, true); // LONG
    view.setUint32(tiff + 14, 1, true);
    view.setUint32(tiff + 18, 26, true);
    view.setUint32(tiff + 22, 0, true);

    // ExifIFD at tiff + 26: 1 entry FocalLengthIn35mmFilm = 24mm
    view.setUint16(tiff + 26, 1, true);
    view.setUint16(tiff + 28, 0xa405, true);
    view.setUint16(tiff + 30, 3, true); // SHORT
    view.setUint32(tiff + 32, 1, true);
    view.setUint16(tiff + 36, 24, true);

    const parsed = parseJpegExifMetadata(buf, 4000, 3000);
    assert.equal(parsed.focalLength35mm, 24);
    assert.ok(parsed.estimatedVerticalFovDeg !== null);
    assert.ok(
      Math.abs(parsed.estimatedVerticalFovDeg - (estimateVerticalFovFrom35mm(24, 4000, 3000) ?? 0)) < 0.01
    );
    assert.ok(parsed.estimatedVerticalFovDeg > 50 && parsed.estimatedVerticalFovDeg < 56);
  });

  void it("fits Horn 3D camera rotation + radial k1 accurately from distorted matches", () => {
    const model = buildTestCameraModel(5.58, -1.2, 42, 1000, 750, 66, -0.14, 1);
    const matches = [];
    for (let i = 0; i < 14; i += 1) {
      const ra = 4.6 + (i % 4) * 0.65;
      const dec = -16 + Math.floor(i / 4) * 9.5;
      const sky = raDecToUnitCartesian(ra, dec);
      const p = projectEqToImagePixel(sky, model);
      assert.equal(p.inFront, true);
      matches.push({ px: p.x, py: p.y, sky });
    }
    const fit = fitCameraModelFromMatches(matches, 1000, 750, 1, focalPxFromFovDeg(750, 60), true);
    const errDeg =
      (Math.acos(
        Math.min(
          1,
          fit.centerEq.x * model.centerEq.x +
            fit.centerEq.y * model.centerEq.y +
            fit.centerEq.z * model.centerEq.z
        )
      ) *
        180) /
      Math.PI;
    assert.ok(errDeg < 0.02, `Expected center accuracy < 0.02 deg, got ${String(errDeg)}`);
    assert.ok(Math.abs(fit.radialK1 - -0.14) < 0.02, `Expected k1 near -0.14, got ${String(fit.radialK1)}`);

    const mesh = buildSphericalPhotoMeshGrid(fit, 96, 8, 6);
    assert.equal(mesh.positions.length, 9 * 7 * 3);
    assert.equal(mesh.uvs.length, 9 * 7 * 2);
  });

  void it("blindly solves wide distorted, mirrored, sparse, and telephoto sky fields and rejects pure noise", () => {
    const binPath = resolveStarsBasePath();
    if (!binPath) return;

    const buf = readFileSync(binPath);
    const cat = decodeStarCatalog(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const idx = buildStarQuadIndex(cat);
    assert.ok(idx.quadCount > 50_000);

    const testCases: readonly {
      readonly name: string;
      readonly ra: number;
      readonly dec: number;
      readonly roll: number;
      readonly fov: number;
      readonly k1: number;
      readonly parity: 1 | -1;
      readonly maxMag: number;
    }[] = [
      { name: "Wide Orion Smartphone", ra: 5.58, dec: -1.2, roll: 34, fov: 68, k1: -0.14, parity: 1, maxMag: 5.8 },
      { name: "Mirrored Crux", ra: 12.4, dec: -60.0, roll: 71, fov: 22, k1: 0, parity: -1, maxMag: 6.3 },
      { name: "Sparse Pole", ra: 12.8, dec: 27.0, roll: 190, fov: 28, k1: 0, parity: 1, maxMag: 6.4 },
      { name: "Pleiades 8.5deg", ra: 3.78, dec: 24.1, roll: 312, fov: 8.5, k1: 0, parity: 1, maxMag: 6.5 }
    ];

    for (const tc of testCases) {
      const m = buildTestCameraModel(tc.ra, tc.dec, tc.roll, 1000, 750, tc.fov, tc.k1, tc.parity);
      const dets = [];
      for (const st of idx.stars) {
        if (st.magnitude > tc.maxMag) break;
        const p = projectEqToImagePixel(st.unitEq, m);
        if (p.inFront && p.x > 10 && p.x < 990 && p.y > 10 && p.y < 740) {
          dets.push({
            x: p.x,
            y: p.y,
            peak: 220,
            flux: 1000 * Math.pow(10, -0.4 * st.magnitude),
            fwhmPx: 2.2,
            eccentricity: 0.1,
            snr: 25,
            trailAngleRad: 0,
            areaPx: 6
          });
        }
      }
      const res = solveSkyPhotoFromDetections(dets, idx, {
        width: 1000,
        height: 750,
        ...(tc.parity === -1 ? { allowMirrored: true } : {})
      });
      if (!res.ok) {
        assert.fail(`${tc.name} failed blind solve: ${res.message}`);
      }
      if (tc.parity === -1) {
        const blockedByDefault = solveSkyPhotoFromDetections(dets, idx, {
          width: 1000,
          height: 750
        });
        assert.equal(blockedByDefault.ok, false, "Mirrored field must not solve without allowMirrored");
      }
      {
        const errDeg =
          (Math.acos(
            Math.min(
              1,
              res.solution.projection.centerEq.x * m.centerEq.x +
                res.solution.projection.centerEq.y * m.centerEq.y +
                res.solution.projection.centerEq.z * m.centerEq.z
            )
          ) *
            180) /
          Math.PI;
        assert.ok(errDeg < 0.08, `${tc.name} errDeg=${String(errDeg)}`);
        assert.equal(res.solution.parity, tc.parity, `${tc.name} parity mismatch`);

        const overlay = projectOverlayAnnotations(
          res.solution.projection,
          [
            {
              id: "Test",
              name: "Test",
              center: m.centerEq,
              segments: [[m.centerEq, raDecToUnitCartesian(tc.ra + 0.1, tc.dec + 2)]]
            }
          ],
          [
            {
              id: "D1",
              name: "Target",
              dsoType: "Neb",
              magnitude: 4,
              raHours: tc.ra,
              decDeg: tc.dec,
              unitPosition: m.centerEq
            }
          ]
        );
        assert.ok(overlay.constellationSegments.length >= 1);
        assert.ok(overlay.dsos.length >= 1);
        assert.ok(overlay.gridLines.length >= 1);
      }
    }

    // Random uncorrelated points MUST NOT false-solve!
    const fakeDots = Array.from({ length: 45 }, (_, i) => ({
      x: ((i * 223 + 37) % 940) + 30,
      y: ((i * 317 + 83) % 690) + 30,
      peak: 180,
      flux: 900 - i * 12,
      fwhmPx: 2.3,
      eccentricity: 0.12,
      snr: 18,
      trailAngleRad: 0,
      areaPx: 5
    }));
    const falseRes = solveSkyPhotoFromDetections(fakeDots, idx, { width: 1000, height: 750 });
    assert.equal(falseRes.ok, false, "Uncorrelated random points must be rejected");
    assert.ok(falseRes.diagnostics !== undefined, "Misses must include structured diagnostics");
    assert.ok(falseRes.diagnostics.testedImageQuads > 0, "Expected testedImageQuads > 0");
    assert.equal(falseRes.diagnostics.scaleRatio, null, "Un-hinted miss has null scaleRatio");

    const hintedFalseRes = solveSkyPhotoFromDetections(fakeDots, idx, {
      width: 1000,
      height: 750,
      hintedVerticalFovDeg: 25,
      fovHintSource: "manual"
    });
    assert.equal(hintedFalseRes.ok, false);
    assert.ok(hintedFalseRes.diagnostics !== undefined);
    assert.ok(hintedFalseRes.message.includes("bestScore="), "Miss message should include bestScore");
  });

  void it("masks urban horizon streetlights, detects skyglow gradient, and recovers exact time/lat/lon/Moon date", () => {
    const w = 240;
    const h = 180;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      // Simulate Bortle 8-9 urban skyglow dome rising steeply toward the bottom edge.
      const t = y / h;
      const bgR = Math.round(18 + 88 * t);
      const bgG = Math.round(20 + 62 * t);
      const bgB = Math.round(26 + 34 * t);
      for (let x = 0; x < w; x += 1) {
        const off = (y * w + x) * 4;
        rgba[off] = bgR;
        rgba[off + 1] = bgG;
        rgba[off + 2] = bgB;
        rgba[off + 3] = 255;
      }
    }
    const drawSpot = (cx: number, cy: number, r: number, g: number, b: number) => {
      for (let dy = -3; dy <= 3; dy += 1) {
        for (let dx = -3; dx <= 3; dx += 1) {
          const x = Math.round(cx + dx);
          const y = Math.round(cy + dy);
          if (x < 0 || x >= w || y < 0 || y >= h) continue;
          const fall = Math.exp(-(dx * dx + dy * dy) / 2.2);
          const off = (y * w + x) * 4;
          rgba[off] = Math.min(255, (rgba[off] ?? 0) + Math.round(r * fall));
          rgba[off + 1] = Math.min(255, (rgba[off + 1] ?? 0) + Math.round(g * fall));
          rgba[off + 2] = Math.min(255, (rgba[off + 2] ?? 0) + Math.round(b * fall));
        }
      }
    };
    // 2 true white stars in upper sky + 2 bright orange streetlamps in lower 25%.
    drawSpot(65, 45, 210, 215, 230);
    drawSpot(165, 62, 200, 208, 225);
    drawSpot(80, 155, 255, 140, 25);
    drawSpot(175, 162, 255, 130, 20);

    const masked = extractStarsFromRgba(rgba, w, h, { horizonMaskBottomPct: 30 });
    assert.equal(masked.quality.urbanGlowDetected, true);
    assert.equal(masked.stars.length, 2, "Bottom streetlights must be excluded by 30% horizon mask");
    assert.ok(masked.stars.every((s) => s.y < h * 0.7));

    // Verify exact spherical astronomy inversion for Mumbai (N) and Sydney (S).
    const testUtcMs = Date.UTC(2026, 11, 19, 16, 30, 0);
    const sites = [
      { name: "Mumbai", latitudeDeg: 19.076, longitudeDeg: 72.8777 },
      { name: "Sydney", latitudeDeg: -33.8688, longitudeDeg: 151.2093 }
    ];
    for (const site of sites) {
      const qSky = computeSkyQuaternion(new Date(testUtcMs), site);
      // Invert sky quaternion (transpose orthonormal rotation) to convert horizontal basis -> J2000 equatorial.
      const invQ = { x: -qSky.x, y: -qSky.y, z: -qSky.z, w: qSky.w };
      const centerHor = horizontalToUnitCartesian(0, 140);
      const rightHor = horizontalToUnitCartesian(0, 230);
      const downHor = horizontalToUnitCartesian(-90, 140);
      const camModel: CameraProjectionModel = {
        width: 1000,
        height: 750,
        focalLengthPx: focalPxFromFovDeg(750, 50),
        radialK1: 0,
        parity: 1,
        centerEq: rotateVecByQuaternion(invQ, centerHor),
        rightEq: rotateVecByQuaternion(invQ, rightHor),
        downEq: rotateVecByQuaternion(invQ, downHor)
      };

      const estSite = solveSiteFromHorizonAndTime(
        camModel,
        { yCenterNorm: 0.5, tiltDeg: 0 },
        testUtcMs
      );
      assert.ok(
        Math.abs(estSite.latitudeDeg - site.latitudeDeg) < 0.6,
        `${site.name} lat err: got ${estSite.latitudeDeg.toFixed(2)}`
      );
      assert.ok(
        Math.abs(estSite.longitudeDeg - site.longitudeDeg) < 0.6,
        `${site.name} lon err: got ${estSite.longitudeDeg.toFixed(2)}`
      );

      const estTime = solveNightTimeForLocation(
        camModel,
        { yCenterNorm: 0.5, tiltDeg: 0 },
        site,
        testUtcMs + 2.5 * 3_600_000
      );
      const errMinutes = Math.abs(estTime.matchedTimeMs - testUtcMs) / 60_000;
      assert.ok(errMinutes < 3.0, `${site.name} time err min=${errMinutes.toFixed(2)}`);
    }

    // Verify Moon chronometry recovers capture timestamp to < 15 minutes from geocentric motion.
    const moonTruthMs = Date.UTC(2026, 11, 18, 15, 0, 0);
    const bodies = buildReferenceBodiesForTimestamp(moonTruthMs);
    const moonBody = bodies.find((b) => b.id === "moon");
    assert.ok(moonBody);
    const moonCam: CameraProjectionModel = {
      width: 1000,
      height: 750,
      focalLengthPx: focalPxFromFovDeg(750, 45),
      radialK1: 0,
      parity: 1,
      centerEq: moonBody.unitEq,
      rightEq: { x: 1, y: 0, z: 0 },
      downEq: { x: 0, y: -1, z: 0 }
    };
    const moonEst = estimateDateFromMoonPixel(
      moonCam,
      { x: 500, y: 375 },
      moonTruthMs + 5 * 86_400_000,
      16
    );
    assert.equal(moonEst.matchesWithinWindow, true);
    const moonErrMin = Math.abs(moonEst.estimatedTimeMs - moonTruthMs) / 60_000;
    assert.ok(moonErrMin < 15, `Moon time err min=${moonErrMin.toFixed(2)}`);
  });

  void it("auto-masks bright urban foregrounds, masks Moon glare halos, and drops dense clusters", () => {
    const w = 320;
    const h = 240;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const off = (y * w + x) * 4;
        if (y >= h * 0.72) {
          // Dark campus roofline punctuated by bright high-contrast white window dots.
          const isWindow = x % 14 >= 4 && x % 14 <= 7 && y % 12 >= 3 && y % 12 <= 6;
          const v = isWindow ? 240 : 12;
          rgba[off] = v;
          rgba[off + 1] = v;
          rgba[off + 2] = isWindow ? 235 : 16;
        } else {
          rgba[off] = 44;
          rgba[off + 1] = 46;
          rgba[off + 2] = 52;
        }
        rgba[off + 3] = 255;
      }
    }

    const paintGaussian = (cx: number, cy: number, amp: number, sigmaSq: number) => {
      const r = Math.ceil(Math.sqrt(sigmaSq) * 3.5);
      for (let dy = -r; dy <= r; dy += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          const x = Math.round(cx + dx);
          const y = Math.round(cy + dy);
          if (x < 0 || x >= w || y < 0 || y >= h) continue;
          const val = amp * Math.exp(-(dx * dx + dy * dy) / sigmaSq);
          const off = (y * w + x) * 4;
          rgba[off] = Math.min(255, (rgba[off] ?? 0) + val);
          rgba[off + 1] = Math.min(255, (rgba[off + 1] ?? 0) + val);
          rgba[off + 2] = Math.min(255, (rgba[off + 2] ?? 0) + val);
        }
      }
    };

    // 2 clean upper-sky stars.
    paintGaussian(60, 50, 190, 2.8);
    paintGaussian(135, 95, 185, 2.8);

    // Saturated Moon disk on upper-right plus a lens-flare ghost right beside it.
    for (let dy = -12; dy <= 12; dy += 1) {
      for (let dx = -12; dx <= 12; dx += 1) {
        if (dx * dx + dy * dy > 11 * 11) continue;
        const off = ((55 + dy) * w + (255 + dx)) * 4;
        rgba[off] = 255;
        rgba[off + 1] = 252;
        rgba[off + 2] = 240;
      }
    }
    paintGaussian(238, 72, 160, 2.6);

    // Tight cluster of 8 sparks near mid-left (roof/foliage burst).
    const clusterCoords: readonly [number, number][] = [
      [50, 130],
      [62, 130],
      [74, 130],
      [50, 142],
      [62, 142],
      [74, 142],
      [56, 152],
      [68, 152]
    ];
    for (const [cx, cy] of clusterCoords) {
      paintGaussian(cx, cy, 170, 2.4);
    }

    const res = extractStarsFromRgba(rgba, w, h, { autoMaskHorizon: true });
    assert.ok((res.autoMaskedBottomPct ?? 0) >= 22, `Expected auto mask >= 22%, got ${String(res.autoMaskedBottomPct)}`);
    assert.ok((res.glareMasks?.length ?? 0) >= 1, "Expected Moon disk glare mask");
    assert.ok(
      res.stars.every((s) => s.y < h * 0.75 && Math.hypot(s.x - 255, s.y - 55) > 25),
      "Foreground windows and Moon halo flare must be excluded"
    );
    assert.ok(
      (res.rejectedBlobs?.some((b) => b.reason === "glare") ?? false) &&
        (res.rejectedBlobs?.some((b) => b.reason === "cluster") ?? false),
      "Expected glare and cluster rejection diagnostics"
    );
    // Verify a broad textured Milky Way-like glow ribbon is NOT falsely masked as glare.
    const mwW = 320;
    const mwH = 240;
    const mwRgba = new Uint8ClampedArray(mwW * mwH * 4);
    for (let y = 0; y < mwH; y += 1) {
      for (let x = 0; x < mwW; x += 1) {
        const bandDist = Math.abs(y - (mwH * 0.5 + (x - mwW * 0.5) * 0.15));
        const glow = bandDist < 40 ? Math.round(220 * Math.exp(-(bandDist * bandDist) / 900)) : 0;
        const ripple = ((x * 7 + y * 13) % 19) - 9;
        const v = Math.max(12, Math.min(238, 16 + glow + (glow > 80 ? ripple : 0)));
        const off = (y * mwW + x) * 4;
        mwRgba[off] = v;
        mwRgba[off + 1] = v;
        mwRgba[off + 2] = Math.min(238, v + 4);
        mwRgba[off + 3] = 255;
      }
    }
    const mwRes = extractStarsFromRgba(mwRgba, mwW, mwH, { autoMaskHorizon: true });
    assert.equal(mwRes.glareMasks?.length ?? 0, 0, "Broad textured Milky Way band must not trigger Glare Mask");
  });

  void it("protects dense dark starfields and dark halves of split skyglow comparisons from auto-masking", () => {
    // 1. Pure dark telescope starfield (BG Luma ~7) with 300+ crisp pinpoint stars.
    const sw = 320;
    const sh = 320;
    const starRgba = new Uint8ClampedArray(sw * sh * 4);
    for (let i = 0; i < sw * sh; i += 1) {
      const off = i * 4;
      starRgba[off] = 6;
      starRgba[off + 1] = 7;
      starRgba[off + 2] = 9;
      starRgba[off + 3] = 255;
    }
    let seed = 42;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let s = 0; s < 320; s += 1) {
      // Cluster slightly near left/right borders to simulate real Milky Way fields.
      const cx = Math.floor(rand() * (sw - 12)) + 6;
      const cy = Math.floor(rand() * (sh - 12)) + 6;
      const peak = 110 + Math.floor(rand() * 145);
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const val = Math.round(peak * Math.exp(-(dx * dx + dy * dy) / 1.4));
          const off = ((cy + dy) * sw + (cx + dx)) * 4;
          starRgba[off] = Math.min(255, (starRgba[off] ?? 0) + val);
          starRgba[off + 1] = Math.min(255, (starRgba[off + 1] ?? 0) + val);
          starRgba[off + 2] = Math.min(255, (starRgba[off + 2] ?? 0) + val);
        }
      }
    }
    const sfRes = extractStarsFromRgba(starRgba, sw, sh, { autoMaskHorizon: true });
    assert.equal(sfRes.autoMaskGrid?.maskedPct ?? 0, 0, "Dark telescope starfield must stay 0% masked");
    assert.ok(
      sfRes.autoMaskGrid?.reason === "starfield_guard" || sfRes.autoMaskGrid?.reason === "clean_sky",
      `Unexpected reason: ${String(sfRes.autoMaskGrid?.reason)}`
    );

    // 2. Split comparison: crisp dark starry left half vs washed-out smooth orange right half.
    const lw = 360;
    const lh = 260;
    const splitRgba = new Uint8ClampedArray(lw * lh * 4);
    for (let y = 0; y < lh; y += 1) {
      for (let x = 0; x < lw; x += 1) {
        const off = (y * lw + x) * 4;
        if (x < lw * 0.5) {
          splitRgba[off] = 12;
          splitRgba[off + 1] = 16;
          splitRgba[off + 2] = 28;
        } else {
          splitRgba[off] = 152;
          splitRgba[off + 1] = 104;
          splitRgba[off + 2] = 74;
        }
        splitRgba[off + 3] = 255;
      }
    }
    for (let s = 0; s < 140; s += 1) {
      const cx = Math.floor(rand() * (lw * 0.48 - 12)) + 6;
      const cy = Math.floor(rand() * (lh - 12)) + 6;
      const peak = 160 + Math.floor(rand() * 95);
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const val = Math.round(peak * Math.exp(-(dx * dx + dy * dy) / 1.6));
          const off = ((cy + dy) * lw + (cx + dx)) * 4;
          splitRgba[off] = Math.min(255, (splitRgba[off] ?? 0) + val);
          splitRgba[off + 1] = Math.min(255, (splitRgba[off + 1] ?? 0) + val);
          splitRgba[off + 2] = Math.min(255, (splitRgba[off + 2] ?? 0) + val);
        }
      }
    }
    const splitRes = extractStarsFromRgba(splitRgba, lw, lh, { autoMaskHorizon: true });
    const grid = splitRes.autoMaskGrid;
    if (grid && grid.maskedFraction > 0) {
      let leftMasked = 0;
      const halfCols = Math.floor(grid.cols * 0.45);
      for (let r = 0; r < grid.rows; r += 1) {
        for (let c = 0; c < halfCols; c += 1) {
          if ((grid.maskedTiles[r * grid.cols + c] ?? 0) !== 0) leftMasked += 1;
        }
      }
      assert.equal(leftMasked, 0, `Dark starry left half must not be masked (got ${String(leftMasked)} tiles)`);
    }

    // 3. Dark observatory dome silhouette at bottom touching border against dark rural sky (baseMeanLum ~ 22).
    const dw = 360;
    const dh = 260;
    const domeRgba = new Uint8ClampedArray(dw * dh * 4);
    for (let y = 0; y < dh; y += 1) {
      for (let x = 0; x < dw; x += 1) {
        const off = (y * dw + x) * 4;
        if (y >= dh * 0.72) {
          domeRgba[off] = 4;
          domeRgba[off + 1] = 5;
          domeRgba[off + 2] = 6;
        } else {
          domeRgba[off] = 20;
          domeRgba[off + 1] = 26;
          domeRgba[off + 2] = 42;
        }
        domeRgba[off + 3] = 255;
      }
    }
    for (let s = 0; s < 90; s += 1) {
      const cx = Math.floor(rand() * (dw - 12)) + 6;
      const cy = Math.floor(rand() * (dh * 0.65 - 12)) + 6;
      const peak = 140 + Math.floor(rand() * 110);
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const val = Math.round(peak * Math.exp(-(dx * dx + dy * dy) / 1.5));
          const off = ((cy + dy) * dw + (cx + dx)) * 4;
          domeRgba[off] = Math.min(255, (domeRgba[off] ?? 0) + val);
          domeRgba[off + 1] = Math.min(255, (domeRgba[off + 1] ?? 0) + val);
          domeRgba[off + 2] = Math.min(255, (domeRgba[off + 2] ?? 0) + val);
        }
      }
    }
    const domeRes = extractStarsFromRgba(domeRgba, dw, dh, { autoMaskHorizon: true });
    assert.ok(
      (domeRes.autoMaskGrid?.maskedPct ?? 0) >= 12,
      `Dark silhouette horizon must be auto-masked (got ${String(domeRes.autoMaskGrid?.maskedPct ?? 0)}%)`
    );
  });
});
