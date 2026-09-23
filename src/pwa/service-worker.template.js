/* Meridian's generated application-shell service worker.
 *
 * The Vite build plugin replaces the two placeholders below with the exact
 * current build cache name and output URL list. Keep this worker narrow: the
 * OPFS database is the financial store, never Cache Storage.
 */
const CACHE_PREFIX = 'meridian-shell-';
const CACHE_NAME = '__MERIDIAN_CACHE_NAME__';
const PRECACHE_URLS = __MERIDIAN_PRECACHE_URLS__;
const APP_SHELL_URL = '/index.html';
const HARNESS_URL = '/src/spike/harness.html';
const OFFLINE_URL = '/offline.html';
const OFFLINE_MESSAGE =
  'Meridian is offline and the cached application shell is not available. Reconnect to load the app. Your local OPFS data was not changed by this response.';

self.addEventListener('install', (event) => {
  // Do not call skipWaiting here. A complete new shell waits for the user's
  // explicit update action so an active financial session is not interrupted.
  // `cache: 'reload'` bypasses the HTTP cache so the unhashed shell files
  // (index.html, manifest, offline page) always match this build's hashed assets.
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' })))),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    const shell = url.pathname === HARNESS_URL ? HARNESS_URL : APP_SHELL_URL;
    event.respondWith(navigationResponse(shell, request));
    return;
  }

  if (PRECACHE_URLS.includes(url.pathname)) {
    event.respondWith(precachedResponse(url.pathname, request));
  }
});

async function navigationResponse(shell, request) {
  try {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(shell);
    if (cached) return cached;
  } catch {
    // Fall through to the honest network/fallback path below.
  }

  try {
    return await fetch(request);
  } catch {
    return offlineResponse();
  }
}

async function precachedResponse(pathname, request) {
  try {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(pathname);
    if (cached) return cached;
  } catch {
    // A cache failure must not be presented as financial-data loss.
  }
  return fetch(request);
}

async function offlineResponse() {
  try {
    const cache = await caches.open(CACHE_NAME);
    const fallback = await cache.match(OFFLINE_URL);
    if (fallback) return fallback;
  } catch {
    // Use the final inline response if even the fallback cache is unavailable.
  }
  return new Response(OFFLINE_MESSAGE, {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
