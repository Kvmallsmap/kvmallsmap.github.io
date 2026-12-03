/* Offline-capable Service Worker for Klang Valley Malls Map PWA
 * - During `vite build`, vite.config.ts stamps the versioned precache name & core asset URLs.
 * - Uses Network-First with HTTP cache revalidation (`cache: "no-cache"`) for HTML and
 *   transit JSON/GeoJSON datasets so returning users never mix new JS with stale data.
 * - Activates immediately via skipWaiting() + clients.claim() and purges old caches.
 * - Explicitly bypasses analytics and external API endpoints.
 */
const CACHE_NAME = "__PWA_CACHE_NAME__";
const PRECACHE_URLS = [/* __PWA_PRECACHE_URLS__ */];
const RUNTIME_CACHE = "kv-malls-runtime-v3";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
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

function isBypassHost(hostname) {
  return (
    hostname.includes("googletagmanager.com") ||
    hostname.includes("google-analytics.com") ||
    hostname.includes("analytics.google.com") ||
    hostname.includes("doubleclick.net")
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Never intercept or cache analytics / tracking endpoints
  if (isBypassHost(url.hostname)) return;

  // 1. Navigation requests: Network-first (revalidating HTTP cache), fallback to cached ./index.html offline
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req, { cache: "no-cache" })
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put("./index.html", clone));
          }
          return res;
        })
        .catch(() => caches.match("./index.html").then((r) => r || caches.match("./")))
    );
    return;
  }

  // 2. Same-origin JSON / GeoJSON datasets: Network-first (revalidating HTTP cache) with offline cache fallback
  if (
    url.origin === self.location.origin &&
    (url.pathname.endsWith(".json") || url.pathname.endsWith(".geojson"))
  ) {
    event.respondWith(
      fetch(req, { cache: "no-cache" })
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // 3. Same-origin app shell, hashed lazy chunks (e.g. MapLibre), and RapidKL HD map:
  //    Cache-first with background refresh into runtime/precache
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(RUNTIME_CACHE).then((c) => c.put(req, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // 4. External fonts & OpenFreeMap vector tiles: Runtime cache-first (optional when online)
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
