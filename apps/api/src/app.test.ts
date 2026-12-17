import assert from "node:assert/strict";
import test from "node:test";
import { createApiApp } from "./app.ts";

const TEST_ENV = {
  PORT: 8787,
  CELESTRAK_CACHE_TTL_SECONDS: 3600
};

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
