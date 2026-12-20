import assert from "node:assert/strict";
import test from "node:test";
import { createApiApp } from "./app.ts";
import { MemoryGalleryStore } from "./lib/galleryStore.ts";
import { signPublishTicket, verifyPublishTicket } from "./lib/publishTicket.ts";
import { validateCleanWebp } from "./lib/webpGuard.ts";
import { createGalleryRouter } from "./routes/gallery.ts";

const TEST_SECRET = "test-publish-secret-key-0123456789abcdef";
const TEST_ENV = {
  PORT: 8787,
  CELESTRAK_CACHE_TTL_SECONDS: 3600,
  SKYRA_PACK_LRU_MAX: 1,
  SKYRA_PUBLISH_SECRET: TEST_SECRET,
  FIREBASE_PROJECT_ID: "skyra-2c428"
};

function makeMinimalWebp(extraChunkFourCc?: string): Uint8Array {
  const extraLen = extraChunkFourCc ? 12 : 0;
  const totalLen = 20 + extraLen;
  const buf = new Uint8Array(totalLen);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i += 1) buf[offset + i] = str.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  new DataView(buf.buffer).setUint32(4, totalLen - 8, true);
  writeAscii(8, "WEBP");
  writeAscii(12, "VP8 ");
  new DataView(buf.buffer).setUint32(16, 0, true);
  if (extraChunkFourCc) {
    writeAscii(20, extraChunkFourCc);
    new DataView(buf.buffer).setUint32(24, 4, true);
  }
  return buf;
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}

void test("publishTicket signs, verifies, rejects tampering, expiry, and weak solves", async () => {
  const ticket = await signPublishTicket(
    {
      raDeg: 83.82,
      decDeg: -5.39,
      fovWDeg: 2.5,
      fovHDeg: 1.7,
      rollDeg: 14,
      parity: 1,
      scaleArcsec: 4.5,
      inliers: 28,
      score: 96,
      rmsPx: 0.7,
      indexSource: "tycho_20"
    },
    TEST_SECRET,
    1_000_000
  );
  const ok = await verifyPublishTicket(ticket, TEST_SECRET, 1_000_100);
  assert.equal(ok.ok, true);

  const expired = await verifyPublishTicket(ticket, TEST_SECRET, 1_000_000 + 20 * 60_000);
  assert.equal(expired.ok, false);

  const tampered = await verifyPublishTicket(`${ticket}x`, TEST_SECRET, 1_000_100);
  assert.equal(tampered.ok, false);

  const weak = await signPublishTicket(
    {
      raDeg: 83.82,
      decDeg: -5.39,
      fovWDeg: 2.5,
      fovHDeg: 1.7,
      rollDeg: 0,
      parity: 1,
      scaleArcsec: 4.5,
      inliers: 6,
      score: 18,
      rmsPx: 1.2,
      indexSource: "wide"
    },
    TEST_SECRET
  );
  const weakCheck = await verifyPublishTicket(weak, TEST_SECRET);
  assert.equal(weakCheck.ok, false);
});

void test("validateCleanWebp accepts clean WebP and rejects EXIF/XMP/non-WebP payloads", () => {
  assert.equal(validateCleanWebp(makeMinimalWebp(), 1024).ok, true);
  assert.equal(validateCleanWebp(makeMinimalWebp("EXIF"), 1024).ok, false);
  assert.equal(validateCleanWebp(makeMinimalWebp("XMP "), 1024).ok, false);
  assert.equal(validateCleanWebp(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 1024).ok, false);
});

void test("Gallery lifecycle: publish, replay block, list, atlas, report auto-hide, and token delete", async () => {
  const store = new MemoryGalleryStore();
  const app = createApiApp(TEST_ENV, { galleryStore: store });
  const ticket = await signPublishTicket(
    {
      raDeg: 83.822,
      decDeg: -5.391,
      fovWDeg: 3.0,
      fovHDeg: 2.0,
      rollDeg: 0,
      parity: 1,
      scaleArcsec: 5.2,
      inliers: 32,
      score: 110,
      rmsPx: 0.65,
      indexSource: "mid"
    },
    TEST_SECRET
  );
  const webpB64 = toBase64(makeMinimalWebp());

  // 1. Publish succeeds and issues one-time deleteToken
  const pubRes = await app.request("http://localhost/api/gallery/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.1" },
    body: JSON.stringify({
      publishTicket: ticket,
      title: "M42 Orion Nebula",
      license: "cc-by-4.0",
      consentAccepted: true,
      dsoTags: ["M 42"],
      displayWebpBase64: webpB64,
      thumbWebpBase64: webpB64
    })
  });
  assert.equal(pubRes.status, 201);
  const pubJson = (await pubRes.json()) as {
    readonly ok: boolean;
    readonly plate: { readonly id: string; readonly displayUrl: string };
    readonly deleteToken: string;
  };
  assert.equal(pubJson.ok, true);
  assert.ok(pubJson.deleteToken.length >= 24);

  // 2. Replaying same publishTicket returns 409
  const replayRes = await app.request("http://localhost/api/gallery/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "1.1.1.1" },
    body: JSON.stringify({
      publishTicket: ticket,
      title: "Duplicate Attempt",
      license: "cc-by-4.0",
      consentAccepted: true,
      displayWebpBase64: webpB64,
      thumbWebpBase64: webpB64
    })
  });
  assert.equal(replayRes.status, 409);

  // 3. Public feed, atlas query, and media streaming work
  const listRes = await app.request("http://localhost/api/gallery?dso=M+42");
  assert.equal(listRes.status, 200);
  const listJson = (await listRes.json()) as { readonly items: readonly { readonly id: string }[] };
  assert.equal(listJson.items.length, 1);

  const atlasRes = await app.request("http://localhost/api/gallery/atlas?ra=83.8&dec=-5.4&radiusDeg=5");
  assert.equal(atlasRes.status, 200);
  const atlasJson = (await atlasRes.json()) as { readonly items: readonly { readonly id: string }[] };
  assert.equal(atlasJson.items.length, 1);

  const mediaRes = await app.request(`http://localhost${pubJson.plate.displayUrl}`);
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get("content-type"), "image/webp");

  // 4. Three distinct IP reports auto-hide plate
  for (const ip of ["2.2.2.2", "3.3.3.3", "4.4.4.4"]) {
    const r = await app.request(`http://localhost/api/gallery/${pubJson.plate.id}/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
      body: JSON.stringify({ reason: "spam" })
    });
    assert.equal(r.status, 200);
  }
  const hiddenList = (await (await app.request("http://localhost/api/gallery")).json()) as { readonly items: readonly unknown[] };
  assert.equal(hiddenList.items.length, 0);

  // 5. Wrong delete token rejected (403); valid token deletes (200)
  const badDel = await app.request(`http://localhost/api/gallery/${pubJson.plate.id}`, {
    method: "DELETE",
    headers: { "X-Delete-Token": "wrong-token" }
  });
  assert.equal(badDel.status, 403);

  const goodDel = await app.request(`http://localhost/api/gallery/${pubJson.plate.id}`, {
    method: "DELETE",
    headers: { "X-Delete-Token": pubJson.deleteToken }
  });
  assert.equal(goodDel.status, 200);
});

void test("Authenticated Vault: Private/Unlisted access guards, visibility switch, and owner delete", async () => {
  const store = new MemoryGalleryStore();
  const app = createApiApp(TEST_ENV);
  app.route(
    "/api/vault-test",
    createGalleryRouter({
      store,
      publishSecret: TEST_SECRET,
      firebaseProjectId: "skyra-2c428",
      verifyIdToken: (tok) => {
        if (tok === "user-a-jwt") return Promise.resolve({ uid: "uid-a", name: "Alice", email: "alice@skyra.test" });
        if (tok === "user-b-jwt") return Promise.resolve({ uid: "uid-b", name: "Bob", email: "bob@skyra.test" });
        return Promise.resolve(null);
      }
    })
  );

  const ticket = await signPublishTicket(
    {
      raDeg: 200.1,
      decDeg: 47.2,
      fovWDeg: 1.5,
      fovHDeg: 1.0,
      rollDeg: 5,
      parity: 1,
      scaleArcsec: 3.1,
      inliers: 25,
      score: 88,
      rmsPx: 0.5,
      indexSource: "tycho_10"
    },
    TEST_SECRET
  );
  const webpB64 = toBase64(makeMinimalWebp());

  // 1. Anonymous user cannot save private plate
  const anonPriv = await app.request("http://localhost/api/vault-test/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      publishTicket: ticket,
      visibility: "private",
      title: "M51 Private",
      license: "cc-by-4.0",
      consentAccepted: true,
      displayWebpBase64: webpB64,
      thumbWebpBase64: webpB64
    })
  });
  assert.equal(anonPriv.status, 401);

  // 2. Signed-in user A saves private plate
  const authPriv = await app.request("http://localhost/api/vault-test/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer user-a-jwt" },
    body: JSON.stringify({
      publishTicket: ticket,
      visibility: "private",
      title: "M51 Private",
      license: "cc-by-4.0",
      consentAccepted: true,
      displayWebpBase64: webpB64,
      thumbWebpBase64: webpB64
    })
  });
  assert.equal(authPriv.status, 201);
  const saved = (await authPriv.json()) as { readonly plate: { readonly id: string } };

  // 3. Private plate hidden from public feed and user B, visible to user A vault
  const pubFeed = (await (await app.request("http://localhost/api/vault-test")).json()) as { readonly items: readonly unknown[] };
  assert.equal(pubFeed.items.length, 0);

  const bobMedia = await app.request(`http://localhost/api/vault-test/${saved.plate.id}/media/display`, {
    headers: { Authorization: "Bearer user-b-jwt" }
  });
  assert.equal(bobMedia.status, 404);

  const aliceMedia = await app.request(`http://localhost/api/vault-test/${saved.plate.id}/media/display`, {
    headers: { Authorization: "Bearer user-a-jwt" }
  });
  assert.equal(aliceMedia.status, 200);

  // 4. User A switches visibility to unlisted -> shareToken allows token access
  const patchRes = await app.request(`http://localhost/api/vault-test/${saved.plate.id}/visibility`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: "Bearer user-a-jwt" },
    body: JSON.stringify({ visibility: "unlisted" })
  });
  assert.equal(patchRes.status, 200);
  const patched = (await patchRes.json()) as { readonly plate: { readonly shareToken?: string } };
  assert.ok(patched.plate.shareToken);

  const unlistedRes = await app.request(
    `http://localhost/api/vault-test/${saved.plate.id}/media/display?token=${patched.plate.shareToken}`
  );
  assert.equal(unlistedRes.status, 200);

  // 5. User A deletes via Bearer auth without X-Delete-Token
  const delRes = await app.request(`http://localhost/api/vault-test/${saved.plate.id}`, {
    method: "DELETE",
    headers: { Authorization: "Bearer user-a-jwt" }
  });
  assert.equal(delRes.status, 200);
});
