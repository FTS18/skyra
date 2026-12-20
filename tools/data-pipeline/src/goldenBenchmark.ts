import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readChunkedBinarySync } from "./cloudflareChunks.ts";
import {
  decodeBinaryQuadIndex,
  extractStarsFromRgba,
  focalPxFromFovDeg,
  projectEqToImagePixel,
  raDecToUnitCartesian,
  solveSkyPhotoFromDetections,
  type CameraProjectionModel,
  type DetectedStarBlob,
  type ProjectionKind,
  type SipCoefficients,
  type StarQuadIndex
} from "@skyra/astro-core";

interface BenchRecord {
  readonly group: string;
  readonly name: string;
  readonly expectedSolve: boolean;
  readonly solved: boolean;
  readonly ok: boolean;
  readonly ms: number;
  readonly rmsPx: number | null;
  readonly centerErrDeg: number | null;
  readonly fovErrPct: number | null;
  readonly inliers: number;
  readonly note: string;
}

interface UrbanMeta {
  readonly width: number;
  readonly height: number;
  readonly exifFov?: number | null;
}

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ASTRO_DIR = path.resolve(SCRIPT_DIR, "../../../apps/web/public/data/astrometry");
const DEFAULT_URBAN_DIR =
  "C:/Users/dubey/.gemini/antigravity/brain/404a4e75-e7a4-4566-a119-87ea30cf247e/scratch/urban_sky_tests/rgba";
const DEFAULT_REAL_DIR =
  "C:/Users/dubey/.gemini/antigravity/brain/404a4e75-e7a4-4566-a119-87ea30cf247e/scratch/dl_rgba";

function loadIndex(filename: string): StarQuadIndex {
  return decodeBinaryQuadIndex(readChunkedBinarySync(path.join(ASTRO_DIR, filename)));
}

function buildModel(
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
    focalLengthPx: focalPxFromFovDeg(height, fovDeg, extras?.projectionKind ?? "tan-sip"),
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

function synthesizeDetections(
  index: StarQuadIndex,
  model: CameraProjectionModel,
  maxMag: number,
  noisePx: number,
  seedInit: number
): DetectedStarBlob[] {
  let seed = seedInit >>> 0;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296 - 0.5;
  };
  const out: DetectedStarBlob[] = [];
  for (const st of index.stars) {
    if (st.magnitude > maxMag) break;
    const p = projectEqToImagePixel(st.unitEq, model);
    if (!p.inFront || p.x < 12 || p.x > model.width - 12 || p.y < 12 || p.y > model.height - 12) {
      continue;
    }
    out.push({
      x: p.x + rand() * 2 * noisePx,
      y: p.y + rand() * 2 * noisePx,
      peak: 220,
      flux: 1000 * Math.pow(10, -0.4 * st.magnitude),
      fwhmPx: 2.2,
      eccentricity: 0.1,
      snr: Math.max(8, 45 - st.magnitude * 2.5),
      trailAngleRad: 0,
      areaPx: 6
    });
    if (out.length >= 110) break;
  }
  return out;
}

function median(vals: readonly number[]): number {
  if (vals.length === 0) return 0;
  const sorted = [...vals].sort((a, b) => a - b);
  return sorted[sorted.length >> 1] ?? 0;
}

function angularErrDeg(
  a: { readonly x: number; readonly y: number; readonly z: number },
  b: { readonly x: number; readonly y: number; readonly z: number }
): number {
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
  return (Math.acos(dot) * 180) / Math.PI;
}

function runCatalogBenchmark(
  wide: StarQuadIndex,
  mid: StarQuadIndex,
  deep: StarQuadIndex
): BenchRecord[] {
  const records: BenchRecord[] = [];
  const sipO2: SipCoefficients = {
    order: 2,
    a: [0.022, -0.01, 0.018, 0, 0, 0, 0],
    b: [-0.014, 0.016, 0.012, 0, 0, 0, 0],
    ap: [-0.022, 0.01, -0.018, 0, 0, 0, 0],
    bp: [0.014, -0.016, -0.012, 0, 0, 0, 0]
  };

  const cases: readonly {
    readonly group: string;
    readonly name: string;
    readonly index: StarQuadIndex;
    readonly indexName: "wide" | "mid" | "deep";
    readonly ra: number;
    readonly dec: number;
    readonly roll: number;
    readonly fov: number;
    readonly maxMag: number;
    readonly hint?: number | null;
    readonly k1?: number;
    readonly parity?: 1 | -1;
    readonly allowMirrored?: boolean;
    readonly proj?: ProjectionKind;
    readonly crpixX?: number;
    readonly crpixY?: number;
    readonly sip?: SipCoefficients;
    readonly expectSolve: boolean;
  }[] = [
    { group: "deep", name: "M51 0.8deg (sparse HYG)", index: deep, indexName: "deep", ra: 13.498, dec: 47.195, roll: 24, fov: 0.8, maxMag: 12.8, hint: 0.8, expectSolve: false },
    { group: "deep", name: "M51 2.0deg", index: deep, indexName: "deep", ra: 13.498, dec: 47.195, roll: 24, fov: 2.0, maxMag: 11.4, hint: 2.0, expectSolve: true },
    { group: "deep", name: "M42 1.4deg", index: deep, indexName: "deep", ra: 5.588, dec: -5.39, roll: 130, fov: 1.4, maxMag: 11.4, hint: 1.4, expectSolve: true },
    { group: "deep", name: "M31 2.5deg", index: deep, indexName: "deep", ra: 0.712, dec: 41.27, roll: 48, fov: 2.5, maxMag: 9.8, hint: 2.5, expectSolve: true },
    { group: "mid", name: "M13 3.4deg", index: mid, indexName: "mid", ra: 16.695, dec: 36.46, roll: 215, fov: 3.4, maxMag: 9.4, hint: 3.4, expectSolve: true },
    { group: "tele", name: "Pleiades 8.5deg", index: mid, indexName: "mid", ra: 3.78, dec: 24.1, roll: 312, fov: 8.5, maxMag: 8.4, hint: 8.5, expectSolve: true },
    { group: "tele", name: "Orion Belt 15deg", index: wide, indexName: "wide", ra: 5.6, dec: -1.2, roll: 18, fov: 15, maxMag: 7.0, hint: null, expectSolve: true },
    { group: "tele", name: "Crux 22deg", index: wide, indexName: "wide", ra: 12.4, dec: -60.0, roll: 71, fov: 22, maxMag: 6.4, hint: null, expectSolve: true },
    { group: "wide", name: "Cygnus 50deg", index: wide, indexName: "wide", ra: 20.6, dec: 40.0, roll: 14, fov: 50, maxMag: 6.0, hint: null, expectSolve: true },
    { group: "wide", name: "Orion Phone k1=-0.14 68deg", index: wide, indexName: "wide", ra: 5.58, dec: -1.2, roll: 34, fov: 68, maxMag: 5.8, k1: -0.14, hint: null, expectSolve: true },
    { group: "wide", name: "TAN-SIP o2 52deg", index: wide, indexName: "wide", ra: 5.58, dec: -1.2, roll: 17, fov: 52, maxMag: 6.1, sip: sipO2, hint: 52, expectSolve: true },
    { group: "wide", name: "Off-center CRPIX 44deg", index: wide, indexName: "wide", ra: 19.8, dec: 12.0, roll: 8, fov: 44, maxMag: 6.2, crpixX: 610, crpixY: 310, hint: 44, expectSolve: true },
    { group: "fisheye", name: "Equisolid 92deg", index: wide, indexName: "wide", ra: 5.58, dec: 5.0, roll: 10, fov: 92, maxMag: 5.3, proj: "equisolid", hint: 92, expectSolve: true },
    { group: "fisheye", name: "Equidistant 90deg", index: wide, indexName: "wide", ra: 20.0, dec: 35.0, roll: 22, fov: 90, maxMag: 5.3, proj: "equidistant", hint: 90, expectSolve: true },
    { group: "parity", name: "Mirrored Crux (allowed)", index: wide, indexName: "wide", ra: 12.4, dec: -60.0, roll: 71, fov: 22, maxMag: 6.3, parity: -1, allowMirrored: true, hint: null, expectSolve: true },
    { group: "parity", name: "Mirrored Crux (blocked)", index: wide, indexName: "wide", ra: 12.4, dec: -60.0, roll: 71, fov: 22, maxMag: 6.3, parity: -1, allowMirrored: false, hint: null, expectSolve: false }
  ];

  cases.forEach((tc, i) => {
    const model = buildModel(tc.ra, tc.dec, tc.roll, 1000, 750, tc.fov, {
      radialK1: tc.k1 ?? 0,
      parity: tc.parity ?? 1,
      projectionKind: tc.proj ?? "tan-sip",
      ...(tc.crpixX !== undefined ? { crpixX: tc.crpixX } : {}),
      ...(tc.crpixY !== undefined ? { crpixY: tc.crpixY } : {}),
      ...(tc.sip ? { sip: tc.sip } : {})
    });
    const dets = synthesizeDetections(tc.index, model, tc.maxMag, 0.35, 100 + i * 37);
    const t0 = performance.now();
    const res = solveSkyPhotoFromDetections(dets, tc.index, {
      width: 1000,
      height: 750,
      indexSource: tc.indexName,
      hintedVerticalFovDeg: tc.hint ?? null,
      fovHintSource: tc.hint ? "manual" : "none",
      allowMirrored: tc.allowMirrored ?? false,
      timeoutMs: 6500
    });
    const ms = performance.now() - t0;
    const solved = res.ok;
    const centerErrDeg = res.ok ? angularErrDeg(res.solution.projection.centerEq, model.centerEq) : null;
    const fovErrPct = res.ok ? (Math.abs(res.solution.fovHeightDeg - tc.fov) / tc.fov) * 100 : null;
    const correct = solved === tc.expectSolve && (!tc.expectSolve || (centerErrDeg ?? 99) < 1.2);
    console.log(`[bench] ${tc.group}/${tc.name}: ${solved ? "SOLVED" : "NO"} (${String(Math.round(ms))}ms)`);
    records.push({
      group: tc.group,
      name: tc.name,
      expectedSolve: tc.expectSolve,
      solved,
      ok: correct,
      ms,
      rmsPx: res.ok ? res.solution.residualRmsPx : null,
      centerErrDeg,
      fovErrPct,
      inliers: res.ok ? res.solution.matchedInliers : 0,
      note: res.ok ? `${res.solution.projection.sip?.order ? `SIP-o${String(res.solution.projection.sip.order)}` : res.solution.projection.projectionKind ?? "TAN"} det=${String(dets.length)}` : `${res.reason} det=${String(dets.length)}`
    });
  });

  // 12 false-positive negative stress frames: random star clouds, clusters, lines.
  for (let n = 0; n < 12; n += 1) {
    let seed = (999 + n * 7919) >>> 0;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const count = 25 + (n % 5) * 20;
    const noise: DetectedStarBlob[] = [];
    for (let k = 0; k < count; k += 1) {
      noise.push({
        x: 15 + rand() * 970,
        y: 15 + rand() * 720,
        peak: 90 + rand() * 140,
        flux: 40 + rand() * 900,
        fwhmPx: 2.0 + rand() * 2.5,
        eccentricity: 0.05 + rand() * 0.4,
        snr: 10 + rand() * 30,
        trailAngleRad: 0,
        areaPx: 5 + Math.floor(rand() * 8)
      });
    }
    const t0 = performance.now();
    const res = solveSkyPhotoFromDetections(noise, wide, {
      width: 1000,
      height: 750,
      indexSource: "wide",
      parityMode: "both",
      timeoutMs: 3600
    });
    const ms = performance.now() - t0;
    console.log(`[bench] neg/#${String(n + 1)}: ${res.ok ? "FP" : "NO"} (${String(Math.round(ms))}ms)`);
    records.push({
      group: "neg",
      name: `Random noise #${String(n + 1)} (${String(count)})`,
      expectedSolve: false,
      solved: res.ok,
      ok: !res.ok,
      ms,
      rmsPx: res.ok ? res.solution.residualRmsPx : null,
      centerErrDeg: null,
      fovErrPct: null,
      inliers: res.ok ? res.solution.matchedInliers : 0,
      note: res.ok ? "FALSE POSITIVE!" : res.reason
    });
  }

  return records;
}

function runUrbanBenchmark(wide: StarQuadIndex, urbanDir: string): BenchRecord[] {
  if (!existsSync(urbanDir)) return [];
  const expectation: Readonly<Record<string, boolean>> = {
    Orion_and_Aldebaran__2018_03_03: true,
    "Orion_and_Aldebaran__2018-03-03": true,
    Orion_Bortle8_RightHalf: true,
    Jaipur_full_moon_night: false,
    Main_building_and_the_night_sky: false,
    Night_sky_in_IIT_delhi: false,
    "Orion-Light_Pollution_12.11.17": false
  };
  const records: BenchRecord[] = [];
  for (const stem of Object.keys(expectation)) {
    const metaPath = path.join(urbanDir, `${stem}.json`);
    const rgbaPath = path.join(urbanDir, `${stem}.rgba`);
    if (!existsSync(metaPath) || !existsSync(rgbaPath)) continue;
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as UrbanMeta;
    const raw = readFileSync(rgbaPath);
    const rgba = new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
    const t0 = performance.now();
    const ext = extractStarsFromRgba(rgba, meta.width, meta.height, {
      maxStars: 480,
      autoMaskHorizon: true
    });
    const res = solveSkyPhotoFromDetections(ext.stars, wide, {
      width: meta.width,
      height: meta.height,
      indexSource: "wide",
      parityMode: "both",
      hintedVerticalFovDeg: meta.exifFov ?? null,
      fovHintSource: meta.exifFov ? "exif" : "none",
      timeoutMs: 6500
    });
    const ms = performance.now() - t0;
    const expectSolve = expectation[stem] ?? false;
    console.log(`[bench] urban/${stem}: ${res.ok ? "SOLVED" : "NO"} (${String(Math.round(ms))}ms)`);
    records.push({
      group: "urban",
      name: stem,
      expectedSolve: expectSolve,
      solved: res.ok,
      ok: res.ok === expectSolve || (!expectSolve && !res.ok),
      ms,
      rmsPx: res.ok ? res.solution.residualRmsPx : null,
      centerErrDeg: null,
      fovErrPct: null,
      inliers: res.ok ? res.solution.matchedInliers : 0,
      note: `ext=${String(ext.stars.length)} mask=${String(Math.round(ext.autoMaskedBottomPct ?? 0))}% ${res.ok ? `fovH=${res.solution.fovHeightDeg.toFixed(1)}` : res.reason}`
    });
  }
  return records;
}

function runRealBenchmark(
  wide: StarQuadIndex,
  deep: StarQuadIndex,
  realDir: string
): BenchRecord[] {
  if (!existsSync(realDir)) return [];
  const cases: readonly {
    readonly stem: string;
    readonly index: StarQuadIndex;
    readonly indexName: "wide" | "deep";
    readonly expectSolve: boolean;
    readonly maxStars: number;
    readonly hint: number | null;
    readonly parity: "normal" | "both";
  }[] = [
    { stem: "Light_pollution_It_s_not_pretty", index: wide, indexName: "wide", expectSolve: true, maxStars: 480, hint: null, parity: "both" },
    { stem: "Orion-Light_Pollution_12.11.17", index: wide, indexName: "wide", expectSolve: true, maxStars: 480, hint: 72, parity: "normal" },
    { stem: "17515981", index: deep, indexName: "deep", expectSolve: true, maxStars: 800, hint: 2.0, parity: "both" }
  ];
  const records: BenchRecord[] = [];
  for (const tc of cases) {
    const metaPath = path.join(realDir, `${tc.stem}.json`);
    const rgbaPath = path.join(realDir, `${tc.stem}.rgba`);
    if (!existsSync(metaPath) || !existsSync(rgbaPath)) continue;
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as UrbanMeta;
    const raw = readFileSync(rgbaPath);
    const rgba = new Uint8ClampedArray(raw.buffer, raw.byteOffset, raw.byteLength);
    const t0 = performance.now();
    const ext = extractStarsFromRgba(rgba, meta.width, meta.height, {
      maxStars: tc.maxStars,
      autoMaskHorizon: true
    });
    const res = solveSkyPhotoFromDetections(ext.stars, tc.index, {
      width: meta.width,
      height: meta.height,
      indexSource: tc.indexName,
      parityMode: tc.parity,
      hintedVerticalFovDeg: tc.hint,
      fovHintSource: tc.hint !== null ? "manual" : "none",
      timeoutMs: 8500
    });
    const ms = performance.now() - t0;
    console.log(`[bench] real/${tc.stem}: ${res.ok ? "SOLVED" : "NO"} (${String(Math.round(ms))}ms)`);
    records.push({
      group: "real",
      name: tc.stem.slice(0, 31),
      expectedSolve: tc.expectSolve,
      solved: res.ok,
      ok: res.ok === tc.expectSolve,
      ms,
      rmsPx: res.ok ? res.solution.residualRmsPx : null,
      centerErrDeg: null,
      fovErrPct: null,
      inliers: res.ok ? res.solution.matchedInliers : 0,
      note: `ext=${String(ext.stars.length)} mask=${String(Math.round(ext.autoMaskedBottomPct ?? 0))}% ${res.ok ? `fovH=${res.solution.fovHeightDeg.toFixed(1)}` : res.reason}`
    });
  }
  return records;
}

function main(): void {
  const urbanArg = process.argv.find((a) => a.startsWith("--urban-dir="));
  const urbanDir = urbanArg ? urbanArg.slice("--urban-dir=".length) : DEFAULT_URBAN_DIR;
  const realArg = process.argv.find((a) => a.startsWith("--real-dir="));
  const realDir = realArg ? realArg.slice("--real-dir=".length) : DEFAULT_REAL_DIR;

  const wide = loadIndex("plate_index_wide.bin");
  const mid = loadIndex("plate_index_mid.bin");
  const deep = loadIndex("plate_index_deep.bin");
  console.log(
    `Loaded Wide (${String(wide.stars.length)} stars, ${String(wide.quadCount)} quads) + Mid (${String(mid.stars.length)} stars, ${String(mid.quadCount)} quads) + Deep (${String(deep.stars.length)} stars, ${String(deep.quadCount)} quads)`
  );

  const records = [
    ...runCatalogBenchmark(wide, mid, deep),
    ...runUrbanBenchmark(wide, urbanDir),
    ...runRealBenchmark(wide, deep, realDir)
  ];

  console.log("\nGroup   | Case                            | Exp | Got | Time(ms) | RMS  | Inl | Err°  | Note");
  console.log("--------+---------------------------------+-----+-----+----------+------+-----+-------+-----------------------------");
  for (const r of records) {
    const exp = r.expectedSolve ? "YES" : "NO ";
    const got = r.solved ? "YES" : "NO ";
    const rms = r.rmsPx !== null ? r.rmsPx.toFixed(2) : "  - ";
    const err = r.centerErrDeg !== null ? r.centerErrDeg.toFixed(2) : "  -  ";
    console.log(
      `${r.group.padEnd(7)} | ${r.name.padEnd(31)} | ${exp} | ${got} | ${String(Math.round(r.ms)).padStart(8)} | ${rms.padStart(4)} | ${String(r.inliers).padStart(3)} | ${err.padStart(5)} | ${r.note}`
    );
  }

  const positives = records.filter((r) => r.expectedSolve);
  const negatives = records.filter((r) => !r.expectedSolve);
  const falsePositives = negatives.filter((r) => r.solved);
  const solvedPositives = positives.filter((r) => r.ok);
  const medMs = median(positives.map((r) => r.ms));
  const fpRate = negatives.length > 0 ? (falsePositives.length / negatives.length) * 100 : 0;

  console.log(
    `\nSummary: Positive solve ${String(solvedPositives.length)}/${String(positives.length)} (${((solvedPositives.length / Math.max(1, positives.length)) * 100).toFixed(1)}%) | False positives ${String(falsePositives.length)}/${String(negatives.length)} (${fpRate.toFixed(2)}%) | Median solve ${String(Math.round(medMs))} ms`
  );

  if (falsePositives.length > 0) {
    console.error("BENCHMARK FAILED: false positive detected.");
    process.exit(1);
  }
}

main();
