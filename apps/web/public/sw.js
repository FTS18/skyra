const CACHE_NAME = "skyra-offline-v5";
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
  "./data/textures/milkyway.png",
  "./data/textures/moon.jpg",
  "./data/textures/saturn_ring.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  const isStaticDataOrAsset =
    url.pathname.includes("/data/") ||
    url.pathname.includes("/assets/") ||
    url.pathname.includes("/icons/");

  if (isStaticDataOrAsset) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkPromise = fetch(request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            void caches.open(CACHE_NAME).then((c) => c.put(request, copy));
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
            const copy = res.clone();
            void caches.open(CACHE_NAME).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match("./") || caches.match(request))
    );
  }
});
