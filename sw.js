const CACHE_NAME = 'cleardue-pwa-v3';
const BASE_PATH = new URL('./', self.location.href).pathname;
const APP_SHELL = [
  BASE_PATH,
  `${BASE_PATH}manifest.webmanifest`,
  `${BASE_PATH}icon.svg`,
  `${BASE_PATH}pwa-192x192.png`,
  `${BASE_PATH}pwa-512x512.png`,
  `${BASE_PATH}apple-touch-icon.png`,
];

const SCRIPT_OR_STYLE_RE = /\.(?:js|mjs|css)$/i;
const DEV_INTERNAL_RE = /^\/(?:@fs|@vite|@id|__vite|node_modules)\//;

function isHtmlResponse(response) {
  const ct = response.headers.get('content-type') || '';
  return ct.toLowerCase().includes('text/html');
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) {
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      event.respondWith(
        caches.match(request).then(
          (cached) =>
            cached ||
            fetch(request)
              .then((response) => {
                if (response && response.ok && !isHtmlResponse(response)) {
                  const clone = response.clone();
                  caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
                }
                return response;
              })
              .catch(() => cached)
        )
      );
    }
    return;
  }

  // Never intercept or cache dev-server internal module paths or the service worker itself
  if (DEV_INTERNAL_RE.test(url.pathname) || url.pathname === `${BASE_PATH}sw.js`) {
    return;
  }

  // Network-first for HTML navigations so fresh builds load cleanly, falling back to cache offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && isHtmlResponse(response)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request).then((res) => res || caches.match(BASE_PATH)))
    );
    return;
  }

  // Network-first for JS and CSS bundles so entry scripts and lazy chunks never go out of sync,
  // and never cache HTML fallback responses under script/style URLs.
  if (
    request.destination === 'script' ||
    request.destination === 'style' ||
    SCRIPT_OR_STYLE_RE.test(url.pathname)
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && !isHtmlResponse(response)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Stale-while-revalidate for icons, manifest, and other static assets
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((response) => {
          if (response && response.ok && !isHtmlResponse(response)) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => cached);
      return cached || fetchPromise;
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      if (clients.length > 0) {
        return clients[0].focus();
      }
      return self.clients.openWindow(BASE_PATH);
    })
  );
});
