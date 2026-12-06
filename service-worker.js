// Bump this version whenever you want to force refresh
const CACHE = "orders-cache-v5";

const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./service-worker.js",
  "./orders-core.js"
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

// Network-first per tutto (HTML, orders-core.js, data/orders.json): così le
// modifiche fatte da Copilot/Claude o da un nuovo deploy arrivano subito.
// Se sei offline uso la copia in cache.
self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isHtml = url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
  const key = isHtml ? "./index.html" : event.request;

  event.respondWith((async () => {
    try {
      const fresh = await fetch(event.request, { cache: "no-store" });
      if (fresh.ok) {
        const cache = await caches.open(CACHE);
        cache.put(key, fresh.clone());
      }
      return fresh;
    } catch (e) {
      const cached = await caches.match(key);
      return cached || new Response("Offline", { status: 503 });
    }
  })());
});
