import assert from "node:assert/strict";
import test from "node:test";
import { createApiApp } from "./app.ts";
import { MemoryGalleryStore } from "./lib/galleryStore.ts";
import { deriveDomainSecret, sha256Hex, signPublishTicket } from "./lib/publishTicket.ts";
import { validateCleanWebp } from "./lib/webpGuard.ts";
import { createGalleryRouter } from "./routes/gallery.ts";

const TEST_SECRET = "test-security-secret-key-0123456789abcdef";
const TEST_ENV = {
  PORT: 8787,
  CELESTRAK_CACHE_TTL_SECONDS: 3600,
  SKYRA_PACK_LRU_MAX: 1,
  SKYRA_PUBLISH_SECRET: TEST_SECRET
};

void test("validateCleanWebp rejects truncated chunks and missing VP8/VP8L payload", () => {
  const truncated = new Uint8Array(24);
  const enc = new TextEncoder();
  truncated.set(enc.encode("RIFF"), 0);
  new DataView(truncated.buffer).setUint32(4, 16, true);
  truncated.set(enc.encode("WEBP"), 8);
  truncated.set(enc.encode("VP8 "), 12);
  new DataView(truncated.buffer).setUint32(16, 9999, true);
  assert.equal(validateCleanWebp(truncated, 1024).ok, false);

  const noPayload = new Uint8Array(28);
  noPayload.set(enc.encode("RIFF"), 0);
  new DataView(noPayload.buffer).setUint32(4, 20, true);
  noPayload.set(enc.encode("WEBP"), 8);
  noPayload.set(enc.encode("ICCP"), 12);
  new DataView(noPayload.buffer).setUint32(16, 4, true);
  assert.equal(validateCleanWebp(noPayload, 1024).ok, false);
});

void test("deriveDomainSecret produces distinct domain-separated keys", async () => {
  const mediaKey = await deriveDomainSecret(TEST_SECRET, "media-sign");
  const galleryKey = await deriveDomainSecret(TEST_SECRET, "gallery-hash");
  const viewsKey = await deriveDomainSecret(TEST_SECRET, "site-views");
  assert.notEqual(mediaKey, galleryKey);
  assert.notEqual(mediaKey, viewsKey);
  assert.notEqual(galleryKey, viewsKey);
  assert.equal(mediaKey.length, 64);
});

void test("API sets HSTS header, rejects unsafe alert endpoints, and caps report payload size", async () => {
  const app = createApiApp(TEST_ENV, { galleryStore: new MemoryGalleryStore() });

  const health = await app.request("http://localhost/health");
  assert.equal(health.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");

  for (const badEndpoint of [
    "http://example.com/push",
    "https://127.0.0.1/push",
    "https://localhost/push",
    "https://169.254.169.254/latest/meta-data"
  ]) {
    const res = await app.request("http://localhost/api/alerts/subscribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        latitudeDeg: 19.076,
        longitudeDeg: 72.8777,
        endpoint: badEndpoint
      })
    });
    assert.equal(res.status, 400, `Expected 400 for endpoint ${badEndpoint}`);
  }

  const bigReport = await app.request("http://localhost/api/gallery/abc123/report", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "spam", details: "x".repeat(5000) })
  });
  assert.equal(bigReport.status, 413);
});

void test("Turnstile blocks anonymous publish/report without valid token and lets signed-in users bypass", async () => {
  const store = new MemoryGalleryStore();
  const app = createApiApp(TEST_ENV);
  app.route(
    "/api/ts-test",
    createGalleryRouter({
      store,
      publishSecret: TEST_SECRET,
      turnstileSecretKey: "cf-turnstile-test-secret",
      firebaseProjectId: "skyra-2c428",
      verifyIdToken: (tok) =>
        tok === "valid-user"
          ? Promise.resolve({ uid: "u1", name: "User", email: "u@skyra.test" })
          : Promise.resolve(null),
      verifyTurnstile: (tok) => Promise.resolve(tok === "good-token")
    })
  );

  const webp = new Uint8Array(20);
  const enc = new TextEncoder();
  webp.set(enc.encode("RIFF"), 0);
  new DataView(webp.buffer).setUint32(4, 12, true);
  webp.set(enc.encode("WEBP"), 8);
  webp.set(enc.encode("VP8 "), 12);
  new DataView(webp.buffer).setUint32(16, 0, true);
  const webpB64 = Buffer.from(webp).toString("base64");

  const mkTicket = () =>
    signPublishTicket(
      {
        raDeg: 83.8, decDeg: -5.4, fovWDeg: 2, fovHDeg: 1.5, rollDeg: 0,
        parity: 1, scaleArcsec: 3, inliers: 28, score: 98, rmsPx: 0.5, indexSource: "wide"
      },
      TEST_SECRET
    );

  const anonNoToken = await app.request("http://localhost/api/ts-test/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      publishTicket: await mkTicket(), title: "No Token", license: "cc0",
      consentAccepted: true, displayWebpBase64: webpB64, thumbWebpBase64: webpB64
    })
  });
  assert.equal(anonNoToken.status, 403);

  const anonGoodToken = await app.request("http://localhost/api/ts-test/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Turnstile-Token": "good-token" },
    body: JSON.stringify({
      publishTicket: await mkTicket(), title: "Good Token", license: "cc0",
      consentAccepted: true, displayWebpBase64: webpB64, thumbWebpBase64: webpB64
    })
  });
  assert.equal(anonGoodToken.status, 201);

  const signedInBypass = await app.request("http://localhost/api/ts-test/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer valid-user" },
    body: JSON.stringify({
      publishTicket: await mkTicket(), title: "Signed In", license: "cc0",
      consentAccepted: true, displayWebpBase64: webpB64, thumbWebpBase64: webpB64
    })
  });
  assert.equal(signedInBypass.status, 201);

  const plateId = ((await anonGoodToken.json()) as { readonly plate: { readonly id: string } }).plate.id;
  const anonBadReport = await app.request(`http://localhost/api/ts-test/${plateId}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ reason: "spam", turnstileToken: "bad-token" })
  });
  assert.equal(anonBadReport.status, 403);
});

void test("publishTicket rejects mismatched display WebP when imageSha256 is bound", async () => {
  const store = new MemoryGalleryStore();
  const app = createApiApp(TEST_ENV, { galleryStore: store });

  const makeWebp = (marker: number) => {
    const buf = new Uint8Array(24);
    const enc = new TextEncoder();
    buf.set(enc.encode("RIFF"), 0);
    new DataView(buf.buffer).setUint32(4, 16, true);
    buf.set(enc.encode("WEBP"), 8);
    buf.set(enc.encode("VP8 "), 12);
    new DataView(buf.buffer).setUint32(16, 4, true);
    buf[20] = marker;
    return buf;
  };

  const goodBytes = makeWebp(1);
  const badBytes = makeWebp(2);
  const boundHash = await sha256Hex(goodBytes);
  const ticket = await signPublishTicket(
    {
      raDeg: 83.8, decDeg: -5.4, fovWDeg: 2, fovHDeg: 1.5, rollDeg: 0,
      parity: 1, scaleArcsec: 3, inliers: 28, score: 98, rmsPx: 0.5, indexSource: "wide",
      imageSha256: boundHash
    },
    TEST_SECRET
  );

  const mismatchRes = await app.request("http://localhost/api/gallery/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      publishTicket: ticket, title: "Swapped Image", license: "cc0",
      consentAccepted: true,
      displayWebpBase64: Buffer.from(badBytes).toString("base64"),
      thumbWebpBase64: Buffer.from(badBytes).toString("base64")
    })
  });
  assert.equal(mismatchRes.status, 403);

  const validRes = await app.request("http://localhost/api/gallery/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      publishTicket: ticket, title: "Bound Image", license: "cc0",
      consentAccepted: true,
      displayWebpBase64: Buffer.from(goodBytes).toString("base64"),
      thumbWebpBase64: Buffer.from(goodBytes).toString("base64")
    })
  });
  assert.equal(validRes.status, 201);
});
