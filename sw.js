/* Roxfort védelmében — offline service worker (cache first).
   Raise VERSION whenever any game file changes: the browser then installs this worker
   again, downloads every file into a new cache and deletes the old caches, so the
   update arrives on the next start. tools/make-upload.py reads VERSION from this line
   and adds it as ?v=VERSION to the script/css links of the uploaded index.html. */
const VERSION = 23;
const CACHE = 'roxfort-vedelem-v' + VERSION;
const CACHE_PREFIX = 'roxfort-vedelem-v';

/* Every file the game needs. tools/make-upload.py rewrites the list between the
   FILES markers in the uploaded copy from the files it actually copies. */
const FILES = [
  /* FILES-BEGIN */
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './css/base.css',
  './css/campaign.css',
  './css/cards.css',
  './css/gamepad.css',
  './css/mobile.css',
  './css/polish.css',
  './css/progress.css',
  './css/tree.css',
  './css/unitui.css',
  './js/art-allies2.js',
  './js/art-themes2.js',
  './js/art.js',
  './js/audio.js',
  './js/avatar.js',
  './js/base-art.js',
  './js/base-ui.js',
  './js/base.js',
  './js/campaign-ui.js',
  './js/campaign.js',
  './js/cards.js',
  './js/gamepad.js',
  './js/icons.js',
  './js/menu-art.js',
  './js/meta.js',
  './js/mobile.js',
  './js/progress.js',
  './js/saveio.js',
  './js/tree-ui.js',
  './js/unitui.js',
  /* FILES-END */
];

self.addEventListener('install', e => {
  // cache: 'reload' skips the HTTP cache, so a new VERSION never stores a stale copy
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // ?v=… cache-busters and ?sw=1 do not matter for the stored copy
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && res.status === 200 && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      if (req.mode === 'navigate') {
        const page = await cache.match('./index.html');
        if (page) return page;
      }
      return Response.error();
    }
  })());
});
