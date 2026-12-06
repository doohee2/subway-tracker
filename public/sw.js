const APP_SHELL_CACHE = "app-shell-v2";
const STATIC_CACHE = "internal-static-immutable-assets";
const FONT_CACHE = "google-fonts-cache";
const EXTERNAL_IMG_CACHE = "external-cross-origin-images";

const ALLOWED_CACHES = new Set([
  APP_SHELL_CACHE,
  STATIC_CACHE,
  FONT_CACHE,
  EXTERNAL_IMG_CACHE,
]);

const PRECACHE_SHELL_URLS = ["/", "/alarms", "/manifest.json"];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(APP_SHELL_CACHE);
      await Promise.allSettled(
        PRECACHE_SHELL_URLS.map(async (url) => {
          try {
            const response = await fetch(url, { cache: "reload" });
            if (response && response.ok && response.status === 200) {
              await cache.put(url, response);
            }
          } catch {
            // Best-effort precache; do not block SW installation
          }
        })
      );
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const cacheNames = await caches.keys();
      await Promise.allSettled(
        cacheNames
          .filter((name) => !ALLOWED_CACHES.has(name))
          .map((name) => caches.delete(name))
      );

      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch {
          // Ignore if unsupported
        }
      }

      await self.clients.claim();
    })()
  );
});

function isCacheableResponse(response, allowOpaque) {
  if (!response) return false;
  if (response.status === 200) return true;
  if (allowOpaque && response.type === "opaque") return true;
  return false;
}

function respondStaleWhileRevalidate(event, cacheName, cacheKey, { allowOpaque = false, usePreload = false } = {}) {
  let settleBg;
  const bgDone = new Promise((resolve) => {
    settleBg = resolve;
  });
  event.waitUntil(bgDone);

  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(cacheKey);

      const networkTask = (async () => {
        try {
          const preload = usePreload && event.preloadResponse ? await event.preloadResponse : null;
          const response = preload || (await fetch(event.request));
          if (isCacheableResponse(response, allowOpaque)) {
            await cache.put(cacheKey, response.clone());
          }
          return response;
        } catch {
          return null;
        } finally {
          settleBg();
        }
      })();

      if (cached) {
        return cached;
      }

      const fresh = await networkTask;
      if (fresh) return fresh;

      if (cacheName === APP_SHELL_CACHE) {
        const fallback = await cache.match("/");
        if (fallback) return fallback;
      }

      return Response.error();
    })()
  );
}

function respondCacheFirst(event, cacheName, { allowOpaque = false } = {}) {
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      const cached = await cache.match(event.request);
      if (cached) {
        return cached;
      }

      try {
        const response = await fetch(event.request);
        if (isCacheableResponse(response, allowOpaque)) {
          await cache.put(event.request, response.clone());
        }
        return response;
      } catch {
        return Response.error();
      }
    })()
  );
}

function respondNetworkFirstNavigate(event) {
  let settleBg;
  const bgDone = new Promise((resolve) => {
    settleBg = resolve;
  });
  event.waitUntil(bgDone);

  event.respondWith(
    (async () => {
      const cache = await caches.open(APP_SHELL_CACHE);
      let timeoutId;

      const networkTask = (async () => {
        try {
          const preload = event.preloadResponse ? await event.preloadResponse : null;
          const response = preload || (await fetch(event.request));
          if (isCacheableResponse(response, false)) {
            await cache.put(event.request, response.clone());
          }
          return response;
        } finally {
          settleBg();
        }
      })();

      const timeoutTask = new Promise((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error("NAVIGATION_TIMEOUT")), 2000);
      });

      try {
        const response = await Promise.race([networkTask, timeoutTask]);
        clearTimeout(timeoutId);
        return response;
      } catch {
        clearTimeout(timeoutId);
        const cached = (await cache.match(event.request)) || (await cache.match("/"));
        if (cached) {
          networkTask.catch(() => {});
          return cached;
        }
        try {
          return await networkTask;
        } catch {
          return Response.error();
        }
      }
    })()
  );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return;

  // Never intercept same-origin real-time API calls or service worker script
  if (url.origin === self.location.origin && (url.pathname.startsWith("/api/") || url.pathname === "/sw.js")) {
    return;
  }

  // 1. HTML App Shell & Navigations
  if (request.mode === "navigate" && url.origin === self.location.origin) {
    if (url.pathname === "/" || url.pathname === "/alarms") {
      respondStaleWhileRevalidate(event, APP_SHELL_CACHE, url.pathname, {
        allowOpaque: false,
        usePreload: true,
      });
      return;
    }
    respondNetworkFirstNavigate(event);
    return;
  }

  // 2. Same-origin immutable static assets
  if (
    url.origin === self.location.origin &&
    (url.pathname.startsWith("/_next/static/") ||
      url.pathname.startsWith("/_next/image") ||
      ["style", "script", "font", "image", "manifest"].includes(request.destination))
  ) {
    respondCacheFirst(event, STATIC_CACHE, { allowOpaque: false });
    return;
  }

  // 3. Google Fonts CSS & font binaries
  if (url.origin === "https://fonts.googleapis.com") {
    respondStaleWhileRevalidate(event, FONT_CACHE, event.request, { allowOpaque: true });
    return;
  }
  if (url.origin === "https://fonts.gstatic.com") {
    respondCacheFirst(event, FONT_CACHE, { allowOpaque: true });
    return;
  }

  // 4. External cross-origin images
  if (request.destination === "image" && url.origin !== self.location.origin) {
    respondStaleWhileRevalidate(event, EXTERNAL_IMG_CACHE, event.request, { allowOpaque: true });
  }
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload = {};
  try {
    payload = event.data.json();
  } catch {
    payload = { title: "지하철 알림", body: "도착 알림이 도착했습니다." };
  }

  const title = payload.title || "지하철 알림";
  const options = {
    body: payload.body || "곧 도착 예정입니다.",
    icon: "/favicon.ico",
    badge: "/favicon.ico",
    data: payload,
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.openWindow("/alarms"));
});
