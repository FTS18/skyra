import assert from "node:assert/strict";
import test from "node:test";
import { createApiApp } from "./app.ts";
import {
  buildDossierQuery,
  normalizeApodPayload,
  normalizeEpicFrames,
  normalizeNasaSearchItems,
  sanitizeMediaUrl,
  selectAssetUrls
} from "./lib/spaceMediaData.ts";

const TEST_ENV = {
  PORT: 8787,
  CELESTRAK_CACHE_TTL_SECONDS: 3600,
  SKYRA_PACK_LRU_MAX: 1,
  NASA_API_KEY: "test-nasa-key"
};

void test("sanitizeMediaUrl enforces HTTPS and NASA host allowlist", () => {
  assert.equal(
    sanitizeMediaUrl("http://images-assets.nasa.gov/image/m42/m42~thumb.jpg"),
    "https://images-assets.nasa.gov/image/m42/m42~thumb.jpg"
  );
  assert.equal(sanitizeMediaUrl("https://evil.example.com/steal.jpg"), null);
  assert.equal(sanitizeMediaUrl("javascript:alert(1)"), null);
  assert.equal(sanitizeMediaUrl("https://www.youtube.com/embed/abc", false), null);
  assert.equal(
    sanitizeMediaUrl("https://www.youtube.com/embed/abc", true),
    "https://www.youtube.com/embed/abc"
  );
});

void test("normalizeApodPayload gates copyrighted third-party photos strictly", () => {
  const copyrighted = normalizeApodPayload({
    date: "2026-12-20",
    title: "Orion Over Alps",
    explanation: "Night sky photo",
    media_type: "image",
    url: "https://apod.nasa.gov/apod/image/2612/orion.jpg",
    hdurl: "https://apod.nasa.gov/apod/image/2612/orion_hd.jpg",
    copyright: "Jane Doe"
  });
  assert.ok(copyrighted);
  assert.equal(copyrighted.copyrightFree, false);
  assert.equal(copyrighted.copyrightHolder, "Jane Doe");
  assert.equal(copyrighted.hdUrl, null);
  assert.equal(copyrighted.sourcePageUrl, "https://apod.nasa.gov/apod/ap261220.html");

  const publicDomain = normalizeApodPayload({
    date: "2026-12-21",
    title: "Webb Deep Field",
    explanation: "Galaxy cluster",
    media_type: "image",
    url: "https://apod.nasa.gov/apod/image/2612/webb.jpg",
    hdurl: "https://apod.nasa.gov/apod/image/2612/webb_hd.jpg"
  });
  assert.ok(publicDomain);
  assert.equal(publicDomain.copyrightFree, true);
  assert.equal(publicDomain.hdUrl, "https://apod.nasa.gov/apod/image/2612/webb_hd.jpg");
});

void test("normalizeEpicFrames constructs GSFC archive URLs and skips malformed names", () => {
  const frames = normalizeEpicFrames([
    {
      image: "epic_1b_20261224010000",
      date: "2026-12-24 01:00:00",
      caption: "Sunlit Earth",
      centroid_coordinates: { lat: 12.5, lon: 77.2 },
      sun_j2000_position: { x: 147_000_000, y: 0, z: 0 },
      lunar_j2000_position: { x: 384_400, y: 0, z: 0 }
    },
    {
      image: "../bad/path",
      date: "2026-12-24 02:00:00"
    }
  ]);
  assert.equal(frames.length, 1);
  assert.ok(frames[0]);
  assert.equal(
    frames[0].imageUrl,
    "https://epic.gsfc.nasa.gov/archive/natural/2026/12/24/jpg/epic_1b_20261224010000.jpg"
  );
  assert.equal(frames[0].sunDistanceKm, 147_000_000);
});

void test("normalizeNasaSearchItems and selectAssetUrls normalize media safely", () => {
  const items = normalizeNasaSearchItems({
    collection: {
      items: [
        {
          data: [
            {
              nasa_id: "PIA00001",
              title: "Saturn Rings",
              description: "Cassini view",
              media_type: "image",
              date_created: "2024-05-01T00:00:00Z",
              center: "JPL"
            }
          ],
          links: [{ href: "https://images-assets.nasa.gov/image/PIA00001/PIA00001~thumb.jpg", rel: "preview" }]
        },
        {
          data: [
            {
              nasa_id: "PIA00001",
              title: "Duplicate Saturn",
              media_type: "image"
            }
          ],
          links: [{ href: "https://images-assets.nasa.gov/image/PIA00001/PIA00001~thumb.jpg", rel: "preview" }]
        },
        {
          data: [
            {
              nasa_id: "BAD_HOST",
              title: "Blocked Host",
              media_type: "image"
            }
          ],
          links: [{ href: "https://untrusted.example/img.jpg", rel: "preview" }]
        }
      ]
    }
  });
  assert.equal(items.length, 1);
  assert.equal(items[0]?.credit, "NASA / JPL");

  const asset = selectAssetUrls("CLIP1", {
    collection: {
      items: [
        { href: "https://images-assets.nasa.gov/video/CLIP1/CLIP1~orig.mp4" },
        { href: "https://images-assets.nasa.gov/video/CLIP1/CLIP1~medium.mp4" },
        { href: "https://images-assets.nasa.gov/video/CLIP1/CLIP1~thumb.jpg" }
      ]
    }
  });
  assert.equal(asset.videoUrl, "https://images-assets.nasa.gov/video/CLIP1/CLIP1~medium.mp4");
  assert.equal(asset.videoHdUrl, "https://images-assets.nasa.gov/video/CLIP1/CLIP1~orig.mp4");
  assert.equal(asset.posterUrl, "https://images-assets.nasa.gov/video/CLIP1/CLIP1~thumb.jpg");
});

void test("buildDossierQuery skips noisy bare catalog IDs and satellites", () => {
  assert.equal(buildDossierQuery("HIP 12345", "star"), null);
  assert.equal(buildDossierQuery("ISS (ZARYA)", "satellite"), null);
  assert.equal(buildDossierQuery("Perseids", "meteor"), null);
  assert.equal(buildDossierQuery("M 42 (Orion Nebula)", "dso"), "Messier 42 nebula galaxy telescope");
  assert.equal(buildDossierQuery("Saturn", "planet"), "Saturn planet NASA");
});

void test("space-media routes validate params and degrade gracefully on upstream 429", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes("/planetary/apod")) {
      return Promise.resolve(new Response("Too Many Requests", { status: 429 }));
    }
    if (url.includes("epic.gsfc.nasa.gov/api/natural")) {
      return Promise.resolve(
        Response.json([
          {
            image: "epic_1b_20261224010000",
            date: "2026-12-24 01:00:00",
            caption: "Earth",
            centroid_coordinates: { lat: 10, lon: 20 }
          }
        ])
      );
    }
    if (url.includes("images-api.nasa.gov/search")) {
      return Promise.resolve(
        Response.json({
          collection: {
            items: [
              {
                data: [
                  {
                    nasa_id: url.includes("video") ? "VID1" : "IMG1",
                    title: url.includes("video") ? "Jupiter Flyby" : "Jupiter Storms",
                    media_type: url.includes("video") ? "video" : "image",
                    center: "JPL"
                  }
                ],
                links: [
                  {
                    href: "https://images-assets.nasa.gov/image/IMG1/IMG1~thumb.jpg",
                    rel: "preview"
                  }
                ]
              }
            ]
          }
        })
      );
    }
    if (url.includes("images-api.nasa.gov/asset/")) {
      return Promise.resolve(
        Response.json({
          collection: {
            items: [
              { href: "https://images-assets.nasa.gov/image/IMG1/IMG1~large.jpg" },
              { href: "https://images-assets.nasa.gov/image/IMG1/IMG1~orig.jpg" }
            ]
          }
        })
      );
    }
    return Promise.resolve(new Response("Not Found", { status: 404 }));
  };

  try {
    const app = createApiApp(TEST_ENV);

    const apodRes = await app.request("http://localhost/api/space-media/apod");
    assert.equal(apodRes.status, 200);
    const apod = (await apodRes.json()) as { readonly source: string; readonly copyrightFree: boolean };
    assert.equal(apod.source, "nasa-library-fallback");
    assert.equal(apod.copyrightFree, true);

    const epicRes = await app.request("http://localhost/api/space-media/epic");
    assert.equal(epicRes.status, 200);
    const epic = (await epicRes.json()) as { readonly frames: readonly unknown[] };
    assert.equal(epic.frames.length, 1);

    const badSearch = await app.request("http://localhost/api/space-media/search?type=audio");
    assert.equal(badSearch.status, 400);

    const badAsset = await app.request("http://localhost/api/space-media/asset?nasaId=../secret");
    assert.equal(badAsset.status, 400);

    const assetRes = await app.request("http://localhost/api/space-media/asset?nasaId=IMG1");
    assert.equal(assetRes.status, 200);
    const asset = (await assetRes.json()) as { readonly originalImageUrl: string | null };
    assert.equal(asset.originalImageUrl, "https://images-assets.nasa.gov/image/IMG1/IMG1~orig.jpg");

    const skipDossier = await app.request("http://localhost/api/space-media/dossier?name=ISS&kind=satellite");
    assert.equal(skipDossier.status, 200);
    const skipped = (await skipDossier.json()) as { readonly source: string; readonly items: readonly unknown[] };
    assert.equal(skipped.source, "skipped");
    assert.equal(skipped.items.length, 0);

    const dossierRes = await app.request("http://localhost/api/space-media/dossier?name=Jupiter&kind=planet");
    assert.equal(dossierRes.status, 200);
    const dossier = (await dossierRes.json()) as { readonly items: readonly unknown[] };
    assert.equal(dossier.items.length, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
