import assert from "node:assert/strict";
import test from "node:test";
import {
  focalPxFromFovDeg,
  projectEqToImagePixel,
  raDecToUnitCartesian,
  type CameraProjectionModel,
  type DetectedStarBlob
} from "@skyra/astro-core";
import { createApiApp } from "./app.ts";
import { CloudPackManager } from "./lib/cloudPackManager.ts";
import { CloudPlateSolver } from "./lib/cloudSolver.ts";
import { ThreadedCloudPlateSolver } from "./lib/cloudSolverHost.ts";

const TEST_ENV = {
  PORT: 8787,
  CELESTRAK_CACHE_TTL_SECONDS: 3600,
  SKYRA_PACK_LRU_MAX: 1,
  SKYRA_ENABLED_PACKS: "wide"
};

function buildCameraModel(raHours: number, decDeg: number, fovDeg: number, width: number, height: number): CameraProjectionModel {
  const c = raDecToUnitCartesian(raHours, decDeg);
  const upWorld = Math.abs(c.y) < 0.92 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const ex = c.y * upWorld.z - c.z * upWorld.y;
  const ey = c.z * upWorld.x - c.x * upWorld.z;
  const ez = c.x * upWorld.y - c.y * upWorld.x;
  const eLen = Math.hypot(ex, ey, ez) || 1;
  const rightEq = { x: ex / eLen, y: ey / eLen, z: ez / eLen };
  const dx = c.y * rightEq.z - c.z * rightEq.y;
  const dy = c.z * rightEq.x - c.x * rightEq.z;
  const dz = c.x * rightEq.y - c.y * rightEq.x;
  const dLen = Math.hypot(dx, dy, dz) || 1;
  const downEq = { x: dx / dLen, y: dy / dLen, z: dz / dLen };
  return {
    width,
    height,
    focalLengthPx: focalPxFromFovDeg(height, fovDeg, "tan-sip"),
    radialK1: 0,
    parity: 1,
    centerEq: c,
    rightEq,
    downEq,
    projectionKind: "tan-sip"
  };
}

void test("GET /health returns ok status", async () => {
  const app = createApiApp(TEST_ENV);
  const res = await app.request("http://localhost/health");
  assert.equal(res.status, 200);
  const body = (await res.json()) as { readonly status: string };
  assert.equal(body.status, "ok");
});

void test("POST /api/alerts/subscribe and GET /api/alerts/upcoming return station pass windows", async () => {
  const app = createApiApp(TEST_ENV);
  const postRes = await app.request("http://localhost/api/alerts/subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      latitudeDeg: 19.076,
      longitudeDeg: 72.8777,
      minAltitudeDeg: 10
    })
  });
  assert.equal(postRes.status, 201);
  const sub = (await postRes.json()) as {
    readonly subscriptionId: string;
    readonly upcomingPasses: readonly unknown[];
  };
  assert.ok(sub.subscriptionId.length > 10);
  assert.ok(Array.isArray(sub.upcomingPasses));

  const getRes = await app.request(
    "http://localhost/api/alerts/upcoming?lat=19.076&lon=72.8777&minAlt=10"
  );
  assert.equal(getRes.status, 200);
  const upcoming = (await getRes.json()) as { readonly passes: readonly unknown[] };
  assert.ok(Array.isArray(upcoming.passes));
});

void test("POST /api/solve-sources validates payloads and solves synthetic Orion field from disk wide index", async () => {
  const manager = new CloudPackManager({
    ...TEST_ENV,
    SKYRA_PACK_BASE_URL: ""
  });
  const solver = new CloudPlateSolver(manager);
  const app = createApiApp(TEST_ENV, { cloudSolver: solver });

  const statusRes = await app.request("http://localhost/api/solve-sources/status");
  assert.equal(statusRes.status, 200);
  const statusJson = (await statusRes.json()) as { readonly available: boolean; readonly enabledPacks: string[] };
  assert.equal(statusJson.available, true);
  assert.deepEqual(statusJson.enabledPacks, ["wide"]);

  const badRes = await app.request("http://localhost/api/solve-sources", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ width: 800, height: 600, stars: [{ x: 10, y: 10, flux: 100 }] })
  });
  assert.equal(badRes.status, 400);

  // Project real wide-catalog stars around Orion (RA 5.58h, Dec -1.2 deg, 28 deg FOV) to test end-to-end cloud solve.
  const wideIdx = await manager.getIndex("wide");
  const model = buildCameraModel(5.58, -1.2, 28, 1280, 960);

  const stars: DetectedStarBlob[] = [];
  for (const s of wideIdx.stars) {
    if (s.magnitude > 6.2) continue;
    const px = projectEqToImagePixel(s.unitEq, model);
    if (!px.inFront || px.x < 12 || px.x > 1268 || px.y < 12 || px.y > 948) continue;
    stars.push({
      x: px.x,
      y: px.y,
      peak: Math.min(255, Math.pow(10, -0.4 * s.magnitude) * 600),
      flux: Math.max(20, Math.pow(10, -0.4 * s.magnitude) * 1500),
      fwhmPx: 2.3,
      eccentricity: 0.12,
      snr: 24,
      trailAngleRad: 0,
      areaPx: 9
    });
  }
  stars.sort((a, b) => b.flux - a.flux);

  const solveRes = await app.request("http://localhost/api/solve-sources", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      width: 1280,
      height: 960,
      stars: stars.slice(0, 80),
      hintedVerticalFovDeg: null,
      fovHintSource: "none",
      parityMode: "normal"
    })
  });
  assert.equal(solveRes.status, 200);
  const solved = (await solveRes.json()) as {
    readonly ok: boolean;
    readonly solvedOn: string;
    readonly indexSource?: string;
    readonly outcome: { readonly ok: boolean; readonly solution?: { readonly centerRaHours: number; readonly centerDecDeg: number } };
  };
  assert.equal(solved.ok, true);
  assert.equal(solved.solvedOn, "cloud");
  assert.equal(solved.indexSource, "wide");
  assert.ok(solved.outcome.ok && solved.outcome.solution);
  assert.ok(Math.abs(solved.outcome.solution.centerRaHours - 5.58) < 0.05);
  assert.ok(Math.abs(solved.outcome.solution.centerDecDeg - (-1.2)) < 0.25);
});

void test("ThreadedCloudPlateSolver isolates solving onto worker_threads without blocking /health", async () => {
  const manager = new CloudPackManager({ ...TEST_ENV, SKYRA_PACK_BASE_URL: "" });
  const wideIdx = await manager.getIndex("wide");
  const model = buildCameraModel(5.58, -1.2, 28, 1280, 960);
  const stars: DetectedStarBlob[] = [];
  for (const s of wideIdx.stars) {
    if (s.magnitude > 6.2) continue;
    const px = projectEqToImagePixel(s.unitEq, model);
    if (!px.inFront || px.x < 12 || px.x > 1268 || px.y < 12 || px.y > 948) continue;
    stars.push({
      x: px.x,
      y: px.y,
      peak: Math.min(255, Math.pow(10, -0.4 * s.magnitude) * 600),
      flux: Math.max(20, Math.pow(10, -0.4 * s.magnitude) * 1500),
      fwhmPx: 2.3,
      eccentricity: 0.12,
      snr: 24,
      trailAngleRad: 0,
      areaPx: 9
    });
  }
  stars.sort((a, b) => b.flux - a.flux);

  const threaded = new ThreadedCloudPlateSolver({ ...TEST_ENV, SKYRA_PACK_BASE_URL: "" });
  try {
    const app = createApiApp(TEST_ENV, { cloudSolver: threaded });
    const solvePromise = app.request("http://localhost/api/solve-sources", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        width: 1280,
        height: 960,
        stars: stars.slice(0, 80),
        hintedVerticalFovDeg: null,
        fovHintSource: "none",
        parityMode: "normal"
      })
    });
    // Health endpoint must reply immediately while the worker thread warms/solves.
    const healthRes = await app.request("http://localhost/health");
    assert.equal(healthRes.status, 200);

    const solveRes = await solvePromise;
    assert.equal(solveRes.status, 200);
    const body = (await solveRes.json()) as { readonly ok: boolean; readonly indexSource?: string };
    assert.equal(body.ok, true);
    assert.equal(body.indexSource, "wide");
  } finally {
    await threaded.close();
  }
});
