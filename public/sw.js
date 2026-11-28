/* Offline-first Service Worker for Klang Valley RapidKL Malls PWA
 * Note: During `vite build`, vite.config.ts injects the exact hashed bundle list & version hash into dist/sw.js.
 */
const CACHE_NAME = "__PWA_CACHE_NAME__";
const PRECACHE_URLS = [/* __PWA_PRECACHE_URLS__ */];
const RUNTIME_CACHE = "kv-malls-runtime-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME && k !== RUNTIME_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // 1. Navigation requests: Network-first, fallback to cached ./index.html offline
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put("./index.html", clone));
          return res;
        })
        .catch(() => caches.match("./index.html") || caches.match("./"))
    );
    return;
  }

  // 2. Same-origin app shell, RapidKL HD map & JSON dataset: Cache-first with background refresh
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const clone = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, clone));
            }
            return res;
          })
          .catch(() => cached);
        return cached || net;
      })
    );
    return;
  }

  // 3. External fonts & OpenFreeMap vector tiles: Runtime cache-first (optional when online)
  if (
    url.hostname.includes("fonts.googleapis.com") ||
    url.hostname.includes("fonts.gstatic.com") ||
    url.hostname.includes("tiles.openfreemap.org")
  ) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req)
            .then((res) => {
              if (res && res.ok) cache.put(req, res.clone());
              return res;
            })
            .catch(() => new Response("", { status: 503 }));
        })
      )
    );
  }
});
