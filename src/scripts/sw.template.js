/* Service worker. The build fills in the cache version and the precache list, then writes
 * the result to /sw.js. (Keep the placeholders out of comments: a single replace would
 * otherwise substitute the comment and leave the code broken.)
 *
 * Strategy, deliberately simple:
 *   - install: cache the shell (pages, CSS, JS, fonts) so a returning visit works offline;
 *   - hashed assets under /assets and /fonts: cache-first, because the name changes when the
 *     content does;
 *   - navigations: network-first with the cached page (or the home page) as the fallback, so
 *     a reader offline still gets a usable page instead of the browser's error screen.
 */
var CACHE = '__VERSION__';
var PRECACHE = __PRECACHE__;

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (key) { return key !== CACHE; })
          .map(function (key) { return caches.delete(key); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try { url = new URL(request.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  var hashed = url.pathname.indexOf('/assets/') === 0 || url.pathname.indexOf('/fonts/') === 0;

  if (hashed) {
    event.respondWith(
      caches.match(request).then(function (hit) {
        if (hit) return hit;
        return fetch(request).then(function (response) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
          return response;
        });
      })
    );
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(function (response) {
          var copy = response.clone();
          caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
          return response;
        })
        .catch(function () {
          return caches.match(request).then(function (hit) {
            return hit || caches.match('/');
          });
        })
    );
  }
});
