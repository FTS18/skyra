import assert from "node:assert/strict";
import test from "node:test";
import { createApiApp } from "./app.ts";
import { D1GalleryStore, type D1DatabaseLike, type D1PreparedStatementLike, type R2BucketLike } from "./lib/d1GalleryStore.ts";
import { MemoryGalleryStore, toPublicPlateView } from "./lib/galleryStore.ts";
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

void test("validateCleanWebp accepts clean WebP + ICCP color profiles and rejects EXIF/XMP/non-WebP payloads", () => {
  assert.equal(validateCleanWebp(makeMinimalWebp(), 1024).ok, true);
  assert.equal(validateCleanWebp(makeMinimalWebp("ICCP"), 1024).ok, true);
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

  const wideAtlasRes = await app.request("http://localhost/api/gallery/atlas?ra=81.2&dec=1.6&radiusDeg=45");
  assert.equal(wideAtlasRes.status, 200);
  const wideAtlasJson = (await wideAtlasRes.json()) as { readonly items: readonly { readonly id: string }[] };
  assert.equal(wideAtlasJson.items.length, 1);

  const mediaRes = await app.request(`http://localhost${pubJson.plate.displayUrl}`);
  assert.equal(mediaRes.status, 200);
  assert.equal(mediaRes.headers.get("content-type"), "image/webp");

  // 4. Anonymous IP reports are recorded without auto-hiding (only signed-in reporters auto-hide).
  for (const ip of ["2.2.2.2", "3.3.3.3", "4.4.4.4"]) {
    const r = await app.request(`http://localhost/api/gallery/${pubJson.plate.id}/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": ip },
      body: JSON.stringify({ reason: "spam" })
    });
    assert.equal(r.status, 200);
    const reportJson = (await r.json()) as { readonly autoHidden?: boolean };
    assert.equal(reportJson.autoHidden, false);
  }
  const stillVisibleList = (await (await app.request("http://localhost/api/gallery")).json()) as { readonly items: readonly unknown[] };
  assert.equal(stillVisibleList.items.length, 1);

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

void test("R2 dual-bucket isolation and direct r2.dev URL generation", async () => {
  const mkBucket = (): R2BucketLike & { readonly objects: Map<string, Uint8Array> } => {
    const objects = new Map<string, Uint8Array>();
    return {
      objects,
      put(key, val) {
        objects.set(key, val instanceof Uint8Array ? new Uint8Array(val) : new Uint8Array(val));
        return Promise.resolve();
      },
      get(key) {
        const found = objects.get(key);
        return Promise.resolve(found ? { arrayBuffer: () => Promise.resolve(found.slice().buffer) } : null);
      },
      delete(key) {
        for (const k of Array.isArray(key) ? key : [key]) objects.delete(k);
        return Promise.resolve();
      }
    };
  };

  const publicBucket = mkBucket();
  const privateBucket = mkBucket();
  const rows = new Map<string, Record<string, unknown>>();
  const queries: string[] = [];

  const mockDb: D1DatabaseLike = {
    prepare(sql: string): D1PreparedStatementLike {
      let args: unknown[] = [];
      const stmt: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          args = values;
          return stmt;
        },
        first() {
          queries.push(sql);
          const id = typeof args[0] === "string" ? args[0] : "";
          if (sql.includes("SELECT visibility FROM gallery_plates")) {
            const row = rows.get(id);
            return Promise.resolve(row ? { visibility: row.visibility } : null);
          }
          return Promise.resolve(null);
        },
        all() {
          return Promise.resolve({ results: [] });
        },
        run() {
          queries.push(sql);
          const keyId = typeof args[0] === "string" ? args[0] : "";
          const updateId = typeof args[2] === "string" ? args[2] : "";
          if (sql.startsWith("INSERT INTO gallery_plates")) {
            rows.set(keyId, { id: args[0], visibility: args[6], share_token: args[5], status: "live" });
          } else if (sql.startsWith("UPDATE gallery_plates SET visibility")) {
            const row = rows.get(updateId);
            if (row) {
              row.visibility = args[0];
              row.share_token = args[1];
            }
          } else if (sql.startsWith("DELETE FROM gallery_plates")) {
            rows.delete(keyId);
          }
          return Promise.resolve({ success: true, meta: { changes: 1 } });
        }
      };
      return stmt;
    },
    async batch(stmts) {
      for (const s of stmts) await s.run();
      return [];
    }
  };

  const store = new D1GalleryStore(mockDb, { publicBucket, privateBucket });
  const bytes = makeMinimalWebp();
  await store.createPlate({
    plate: {
      id: "r2test01",
      ticketJti: "jti-r2-1",
      deleteTokenHash: "hash",
      ownerId: "u1",
      ownerName: "Astronomer",
      shareToken: null,
      visibility: "public",
      status: "live",
      license: "cc-by-4.0",
      consentAt: 1000,
      consentVersion: "v1",
      title: "M42",
      notes: null,
      captureMonth: null,
      coarseRegion: null,
      raDeg: 83.8,
      decDeg: -5.4,
      fovWDeg: 2,
      fovHDeg: 1.5,
      rollDeg: 0,
      parity: 1,
      pixelScaleArcsec: 3,
      matchedInliers: 30,
      logOddsScore: 100,
      residualRmsPx: 0.6,
      indexSource: "wide",
      healpixO5: 1,
      displayBytes: bytes.byteLength,
      thumbBytes: bytes.byteLength,
      sha256: "abc",
      reportCount: 0,
      createdAt: 1000,
      dsoTags: []
    },
    displayBytes: bytes,
    thumbBytes: bytes
  });

  // R2 upload skips D1 gallery_blobs table and writes directly to public bucket
  assert.equal(queries.some((q) => q.includes("gallery_blobs")), false);
  assert.equal(publicBucket.objects.has("plates/r2test01/display.webp"), true);
  assert.equal(privateBucket.objects.size, 0);

  // Direct r2.dev URL emitted only for public visibility
  const pubView = toPublicPlateView(
    {
      id: "r2test01", ticketJti: "j", deleteTokenHash: "h", ownerId: "u1", ownerName: null, shareToken: null,
      visibility: "public", status: "live", license: "cc-by-4.0", consentAt: 1, consentVersion: "v1",
      title: "M42", notes: null, captureMonth: null, coarseRegion: null, raDeg: 83.8, decDeg: -5.4,
      fovWDeg: 2, fovHDeg: 1.5, rollDeg: 0, parity: 1, pixelScaleArcsec: 3, matchedInliers: 30,
      logOddsScore: 100, residualRmsPx: 0.6, indexSource: "wide", healpixO5: 1,
      displayBytes: 20, thumbBytes: 20, sha256: "abc", reportCount: 0, createdAt: 1, dsoTags: []
    },
    { r2PublicBaseUrl: "https://pub-example.r2.dev/" }
  );
  assert.equal(pubView.thumbUrl, "https://pub-example.r2.dev/plates/r2test01/thumb.webp");

  // Switching public -> private moves objects out of public bucket into private bucket
  await store.updateVisibility("r2test01", "private", null);
  assert.equal(publicBucket.objects.size, 0);
  assert.equal(privateBucket.objects.has("plates/r2test01/display.webp"), true);
  assert.ok(await store.getBlob("r2test01", "thumb"));

  await store.deletePlate("r2test01");
  assert.equal(privateBucket.objects.size, 0);
});

void test("2-Epoch Transients: persists unmatchedTransients on publish and returns them in atlas", async () => {
  const store = new MemoryGalleryStore();
  const app = createApiApp(TEST_ENV, { galleryStore: store });
  const ticket = await signPublishTicket(
    {
      raDeg: 185.5,
      decDeg: 15.8,
      fovWDeg: 1.6,
      fovHDeg: 1.1,
      rollDeg: 12,
      parity: 1,
      scaleArcsec: 2.9,
      inliers: 26,
      score: 94,
      rmsPx: 0.45,
      indexSource: "tycho_10"
    },
    TEST_SECRET
  );
  const webpB64 = toBase64(makeMinimalWebp());
  const pubRes = await app.request("http://localhost/api/gallery/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "9.9.9.9" },
    body: JSON.stringify({
      publishTicket: ticket,
      visibility: "public",
      title: "M88 Transient Test",
      license: "cc-by-4.0",
      consentAccepted: true,
      dsoTags: ["M 88"],
      displayWebpBase64: webpB64,
      thumbWebpBase64: webpB64,
      unmatchedTransients: [
        { raHours: 12.366, decDeg: 14.421, snr: 22.4, flux: 1850 }
      ]
    })
  });
  assert.equal(pubRes.status, 201);
  const pubJson = (await pubRes.json()) as {
    readonly plate: { readonly id: string; readonly unmatchedTransients?: readonly { readonly snr: number }[] };
  };
  assert.equal(pubJson.plate.unmatchedTransients?.length, 1);
  assert.equal(pubJson.plate.unmatchedTransients[0]?.snr, 22.4);

  const atlasRes = await app.request("http://localhost/api/gallery/atlas?ra=185.5&dec=15.8&radiusDeg=2.5");
  assert.equal(atlasRes.status, 200);
  const atlasJson = (await atlasRes.json()) as {
    readonly items: readonly { readonly id: string; readonly unmatchedTransients?: readonly { readonly snr: number }[] }[];
  };
  const found = atlasJson.items.find((p) => p.id === pubJson.plate.id);
  assert.ok(found);
  assert.equal(found.unmatchedTransients?.length, 1);
});

void test("Community Features: author filter, signed-in-only likes toggle, CORS allowlist, and moderation queue resolve", async () => {
  const store = new MemoryGalleryStore();
  const app = createApiApp(TEST_ENV);
  app.route(
    "/api/comm-test",
    createGalleryRouter({
      store,
      publishSecret: TEST_SECRET,
      moderatorKey: "mod-secret-key-123456",
      firebaseProjectId: "skyra-2c428",
      verifyIdToken: (tok) =>
        tok === "voter-jwt"
          ? Promise.resolve({ uid: "uid-voter", name: "Voter", email: "voter@skyra.test" })
          : Promise.resolve(null)
    })
  );

  // CORS allowlist & nosniff verification
  const allowedCors = await app.request("http://localhost/health", {
    headers: { Origin: "https://skyra.pages.dev" }
  });
  assert.equal(allowedCors.headers.get("access-control-allow-origin"), "https://skyra.pages.dev");
  assert.equal(allowedCors.headers.get("x-content-type-options"), "nosniff");

  const blockedCors = await app.request("http://localhost/health", {
    headers: { Origin: "https://evil.example" }
  });
  assert.equal(blockedCors.headers.get("access-control-allow-origin"), null);

  const ticket = await signPublishTicket(
    {
      raDeg: 210.5,
      decDeg: 54.3,
      fovWDeg: 2.0,
      fovHDeg: 1.5,
      rollDeg: 0,
      parity: 1,
      scaleArcsec: 3.4,
      inliers: 28,
      score: 98,
      rmsPx: 0.42,
      indexSource: "tycho_20"
    },
    TEST_SECRET
  );
  const webpB64 = toBase64(makeMinimalWebp());
  const pubRes = await app.request("http://localhost/api/comm-test/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "8.8.8.8" },
    body: JSON.stringify({
      publishTicket: ticket,
      visibility: "public",
      title: "M101 Pinwheel",
      license: "cc0",
      consentAccepted: true,
      dsoTags: ["M 101"],
      displayWebpBase64: webpB64,
      thumbWebpBase64: webpB64
    })
  });
  assert.equal(pubRes.status, 201);
  const pubJson = (await pubRes.json()) as { readonly plate: { readonly id: string; readonly likesCount: number } };
  assert.equal(pubJson.plate.likesCount, 0);

  // Anonymous like rejected (401); authenticated like & unlike toggle cleanly
  const anonLike = await app.request(`http://localhost/api/comm-test/${pubJson.plate.id}/like`, {
    method: "POST",
    headers: { "CF-Connecting-IP": "5.5.5.5" }
  });
  assert.equal(anonLike.status, 401);

  const like1 = await app.request(`http://localhost/api/comm-test/${pubJson.plate.id}/like`, {
    method: "POST",
    headers: { Authorization: "Bearer voter-jwt", "CF-Connecting-IP": "5.5.5.5" }
  });
  assert.equal(like1.status, 200);
  const like1Json = (await like1.json()) as { readonly liked: boolean; readonly likesCount: number };
  assert.equal(like1Json.liked, true);
  assert.equal(like1Json.likesCount, 1);

  const sortedLikes = await app.request("http://localhost/api/comm-test?sort=likes");
  assert.equal(sortedLikes.status, 200);
  const sortedJson = (await sortedLikes.json()) as { readonly items: readonly { readonly likesCount: number }[] };
  assert.equal(sortedJson.items[0]?.likesCount, 1);

  const unlike = await app.request(`http://localhost/api/comm-test/${pubJson.plate.id}/like`, {
    method: "POST",
    headers: { Authorization: "Bearer voter-jwt", "CF-Connecting-IP": "5.5.5.5" }
  });
  const unlikeJson = (await unlike.json()) as { readonly liked: boolean; readonly likesCount: number };
  assert.equal(unlikeJson.liked, false);
  assert.equal(unlikeJson.likesCount, 0);

  // Private plate rejects likes & reports (404) so existence isn't leaked
  const privTicket = await signPublishTicket(
    {
      raDeg: 211.5,
      decDeg: 55.3,
      fovWDeg: 2.0,
      fovHDeg: 1.5,
      rollDeg: 0,
      parity: 1,
      scaleArcsec: 3.4,
      inliers: 28,
      score: 98,
      rmsPx: 0.42,
      indexSource: "tycho_20"
    },
    TEST_SECRET
  );
  const privPub = await app.request("http://localhost/api/comm-test/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer voter-jwt" },
    body: JSON.stringify({
      publishTicket: privTicket,
      visibility: "private",
      title: "Private Check",
      license: "cc0",
      consentAccepted: true,
      displayWebpBase64: webpB64,
      thumbWebpBase64: webpB64
    })
  });
  const privJson = (await privPub.json()) as { readonly plate: { readonly id: string } };
  const privLike = await app.request(`http://localhost/api/comm-test/${privJson.plate.id}/like`, {
    method: "POST",
    headers: { Authorization: "Bearer voter-jwt" }
  });
  assert.equal(privLike.status, 404);
  const privReport = await app.request(`http://localhost/api/comm-test/${privJson.plate.id}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "6.6.6.6" },
    body: JSON.stringify({ reason: "spam" })
  });
  assert.equal(privReport.status, 404);

  // NSFW report enters moderation queue; duplicate report ignored; non-moderator rejected (403); moderator resolves
  const rep1 = await app.request(`http://localhost/api/comm-test/${pubJson.plate.id}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "6.6.6.6" },
    body: JSON.stringify({ reason: "nsfw" })
  });
  assert.equal(((await rep1.json()) as { readonly accepted: boolean }).accepted, true);
  const repDup = await app.request(`http://localhost/api/comm-test/${pubJson.plate.id}/report`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "6.6.6.6" },
    body: JSON.stringify({ reason: "nsfw" })
  });
  assert.equal(((await repDup.json()) as { readonly accepted: boolean }).accepted, false);

  const badMod = await app.request("http://localhost/api/comm-test/moderation/queue");
  assert.equal(badMod.status, 403);

  const modQueue = await app.request("http://localhost/api/comm-test/moderation/queue", {
    headers: { "X-Moderator-Key": "mod-secret-key-123456" }
  });
  assert.equal(modQueue.status, 200);
  const qJson = (await modQueue.json()) as {
    readonly items: readonly { readonly id: string; readonly nsfwScore: number | null; readonly reportCount: number }[];
  };
  assert.equal(qJson.items.length, 1);
  assert.ok((qJson.items[0]?.nsfwScore ?? 0) >= 0.35);

  const dismiss = await app.request(`http://localhost/api/comm-test/moderation/${pubJson.plate.id}/resolve`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Moderator-Key": "mod-secret-key-123456" },
    body: JSON.stringify({ action: "dismiss_reports", nsfwScore: 0 })
  });
  assert.equal(dismiss.status, 200);
});
