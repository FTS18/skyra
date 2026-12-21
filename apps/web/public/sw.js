const CACHE_NAME = "skyra-offline-v9";
const REMOTE_MEDIA_CACHE = "skyra-remote-media-v2";
const SHARE_TARGET_CACHE = "skyra-share-target-v1";
const MAX_REMOTE_MEDIA_ENTRIES = 60;
const CORE_SHELL_ASSETS = [
  "./",
  "./manifest.webmanifest",
  "./icons/skyra-icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
  "./data/stars_base.bin",
  "./data/stars_names.json",
  "./data/stars_meta.json",
  "./data/constellations.json",
  "./data/dsos.json",
  "./data/tle_live.json",
  "./data/comets_live.json",
  "./data/textures/milkyway.webp",
  "./data/textures/moon.webp",
  "./data/textures/saturn_ring.png"
];

function safeCachePut(cacheName, request, response, afterPut) {
  caches
    .open(cacheName)
    .then((cache) => cache.put(request, response))
    .then(() => {
      if (afterPut) afterPut();
    })
    .catch(() => {
      // Ignore QuotaExceededError / evicted cache failures so fetches stay resilient.
    });
}

function isCacheableRemoteMedia(url) {
  return (
    url.hostname === "alasky.cds.unistra.fr" ||
    url.hostname === "upload.wikimedia.org"
  );
}

let pruneTimerId = null;
let pruneRunning = false;

async function pruneCache(cacheName, maxEntries) {
  if (pruneRunning) return;
  pruneRunning = true;
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    await Promise.all(keys.slice(0, excess).map((req) => cache.delete(req)));
  } finally {
    pruneRunning = false;
  }
}

function scheduleCachePrune(cacheName, maxEntries) {
  if (pruneTimerId !== null) return;
  pruneTimerId = setTimeout(() => {
    pruneTimerId = null;
    void pruneCache(cacheName, maxEntries);
  }, 2000);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const keep = new Set([CACHE_NAME, REMOTE_MEDIA_CACHE, SHARE_TARGET_CACHE]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === "POST" && url.pathname.endsWith("/share-target")) {
    event.respondWith(
      (async () => {
        try {
          const formData = await request.formData();
          const file = formData.get("image");
          if (file instanceof File) {
            const cache = await caches.open(SHARE_TARGET_CACHE);
            await cache.put(
              "./_shared_image",
              new Response(file, {
                headers: {
                  "Content-Type": file.type || "image/jpeg",
                  "X-Shared-Filename": encodeURIComponent(file.name || "shared-sky.jpg")
                }
              })
            );
          }
        } catch {
          // Ignore malformed share payloads and still open app shell.
        }
        return Response.redirect("./?shared=1", 303);
      })()
    );
    return;
  }
  if (request.method !== "GET") return;

  if (url.origin !== self.location.origin) {
    if (!isCacheableRemoteMedia(url)) return;
    event.respondWith(
      caches.open(REMOTE_MEDIA_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        // Only cache CORS-readable responses; opaque responses inflate Chromium quota estimates.
        if (response.ok && response.type !== "opaque") {
          safeCachePut(REMOTE_MEDIA_CACHE, request, response.clone(), () => {
            scheduleCachePrune(REMOTE_MEDIA_CACHE, MAX_REMOTE_MEDIA_ENTRIES);
          });
        }
        return response;
      })
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) return;

  if (url.pathname.endsWith("/tle_live.json") || url.pathname.endsWith("/comets_live.json")) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            safeCachePut(CACHE_NAME, request, res.clone());
          }
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Skip Cache API for multi-megabyte plate-solver binary indices and chunk parts to avoid duplicating quota.
  if (
    url.pathname.includes("/data/astrometry/") &&
    (url.pathname.endsWith(".bin") || url.pathname.includes(".bin.part") || url.pathname.endsWith(".chunks.json"))
  ) {
    return;
  }

  const isStaticDataOrAsset =
    url.pathname.includes("/data/") ||
    url.pathname.includes("/assets/") ||
    url.pathname.includes("/icons/");

  if (isStaticDataOrAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkPromise = fetch(request).then((res) => {
          if (res.ok) {
            safeCachePut(CACHE_NAME, request, res.clone());
          }
          return res;
        });
        return cached || networkPromise;
      })
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            safeCachePut(CACHE_NAME, request, res.clone());
          }
          return res;
        })
        .catch(() => caches.match("./") || caches.match(request))
    );
  }
});
