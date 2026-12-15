const CACHE_VERSION = '1.5.5';
const CACHE_NAME = `vokabelmonster-v${CACHE_VERSION}`;

const PRECACHE_PATHS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './css/screens/words.css',
  './css/screens/lists.css',
  './css/screens/search.css',
  './css/screens/review.css',
  './css/screens/stats.css',
  './css/screens/settings.css',
  './css/screens/mockup-ui.css',
  './css/screens/reminders.css',
  './assets/monster-brand.png',
  './assets/paper-grain.svg',
  './assets/fonts/noto-naskh-arabic-regular.woff2',
  './assets/fonts/noto-naskh-arabic-bold.woff2',
  './assets/monster-hungry.png',
  './assets/monster-full.png',
  './js/app.js',
  './js/version.js',
  './js/ics.js',
  './js/reminders.js',
  './js/db.js',
  './js/srs.js',
  './js/tts.js',
  './js/csv.js',
  './js/morphology.js',
  './js/dictionary.js',
  './js/ui/search.js',
  './js/ui/review.js',
  './js/ui/words.js',
  './js/ui/lists.js',
  './js/word-lists.js',
  './js/ui/stats.js',
  './js/ui/settings.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon-180.png',
];

const OPTIONAL_PATHS = ['./data/de-dict.json'];

function resolveAssetUrls(paths) {
  const scope = self.registration ? self.registration.scope : self.location.href;
  return paths.map((path) => new URL(path, scope).toString());
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(resolveAssetUrls(PRECACHE_PATHS).map(async (assetUrl) => {
        try {
          await cache.add(assetUrl);
        } catch {
          // A single missing asset must not prevent the rest of the app from installing.
        }
      }));
      for (const optUrl of resolveAssetUrls(OPTIONAL_PATHS)) {
        try {
          await cache.add(optUrl);
        } catch {
          // Optional file (e.g. data/de-dict.json) may not exist; ignore
        }
      }
    })
  );
  self.skipWaiting();
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (event.data?.type === 'GET_VERSION') {
    event.ports?.[0]?.postMessage({ version: CACHE_VERSION });
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith('vokabelmonster-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match(new URL('./index.html', self.registration.scope).toString()).then(
        (cached) => cached || fetch(request)
      )
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (!response || response.status !== 200 || response.type !== 'basic') {
          return response;
        }
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        return response;
      });
    })
  );
});
