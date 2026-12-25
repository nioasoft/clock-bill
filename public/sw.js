/* ClockBill service worker — manual (Turbopack-safe, no build plugin).
 *
 * Strategy:
 *  - Navigations (HTML): network-first, fall back to cache, then the offline page.
 *  - Same-origin static assets (_next/static, icons, fonts): cache-first.
 *  - API requests (/api/*): always network (never cache user/tenant data).
 *  - Web Push: `push` shows the notification; `notificationclick` focuses/opens.
 * Bump CACHE_VERSION to invalidate old caches on deploy.
 */
const CACHE_VERSION = "clockbill-v4";
const STATIC_CACHE = `${CACHE_VERSION}-static`;
const PAGE_CACHE = `${CACHE_VERSION}-pages`;
const OFFLINE_URL = "/offline";

const PRECACHE = [OFFLINE_URL, "/favicon.svg", "/web-app-manifest-192x192.png"];

const precache = () => caches.open(STATIC_CACHE).then((cache) => cache.addAll(PRECACHE));

// Store only successful responses: a cached 5xx would be served until the next
// CACHE_VERSION bump.
function cacheIfOk(cacheName, request, response) {
  if (!response.ok) return;
  const copy = response.clone();
  caches.open(cacheName).then((cache) => cache.put(request, copy));
}

// For English users /offline is precached through a redirect, and browsers refuse
// a redirected response for a navigation, so hand over a clean copy.
async function offlinePage() {
  const page = await caches.match(OFFLINE_URL);
  return page?.redirected ? new Response(page.body, { headers: page.headers }) : page;
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache API/auth responses (tenant data, sessions) or user uploads
  // (signatures/logos) — these can be user-specific and must not persist in a
  // shared-device cache after logout.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/uploads/")) return;

  // HTML navigations: network-first, fall back to cache, then offline page.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          cacheIfOk(PAGE_CACHE, request, response);
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request);
          return cached || offlinePage();
        })
    );
    return;
  }

  // Static assets: cache-first.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/_next/image") ||
    /\.(?:js|css|woff2?|png|jpg|jpeg|svg|ico|webp|avif)$/.test(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            cacheIfOk(STATIC_CACHE, request, response);
            return response;
          })
      )
    );
  }
});

// Allow the page to trigger an immediate activation after an update, and to
// purge cached navigations/assets on logout (so a shared device doesn't keep a
// previous user's cached app shell). The offline page is restored right away.
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
  if (event.data === "CLEAR_CACHE") {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .then(precache)
    );
  }
});

// Web Push: show the notification carried in the push payload.
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "ClockBill", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "ClockBill";
  const options = {
    body: data.body || "",
    icon: "/web-app-manifest-192x192.png",
    badge: "/notification-icon.svg",
    dir: data.lang === "en" ? "ltr" : "rtl",
    lang: data.lang || "he",
    tag: data.tag,
    data: { url: data.url || "/dashboard" },
    requireInteraction: false,
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

// Focus an existing app window for the target URL, or open a new one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/dashboard";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(targetUrl) && "focus" in client) return client.focus();
      }
      if (clientList.length > 0 && "focus" in clientList[0]) {
        return clientList[0].focus().then((c) => (c && c.navigate ? c.navigate(targetUrl) : c));
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
