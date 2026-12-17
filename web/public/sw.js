/* 28-MAKTAB service worker.
 * Security rule: only static, public files are cached. Requests to /api/ are never
 * intercepted or stored, so grades, attendance and other private records never end up
 * in the device cache and are never shown stale offline. */
const VERSION = 'm28-v2';
const SHELL = ['/', '/manifest.webmanifest', '/icon.svg', '/theme-init.js'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return; // private data: always network, never cached

  // Page navigations: network first so users always get the latest app; offline -> cached shell.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/').then((r) => r || Response.error())),
    );
    return;
  }

  // Fingerprinted build assets never change: cache first.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

// The chat's private folder closes when the person leaves the page (chat ULTIMATE §1). A page this worker controls
// cannot count on its own request while it is going away — Chromium holds it back until the worker stops — so the
// page asks the worker, which outlives it, to send it (TEST_REPORT 49). Closing the folder is all this can do.
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'chat-lock') return;
  event.waitUntil(
    fetch('/api/chat/hidden/lock', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-m28-csrf': '1' }, body: '{}' }).catch(() => undefined),
  );
});
