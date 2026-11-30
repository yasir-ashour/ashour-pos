/* sw.js — Service Worker لتحديث فوري */
const CACHE_NAME = 'ashour-pos-v15'; // تحديث رقم الكاش يمسح القديم
const ASSETS = [
  './',
  './index.html',
  './app.js',
  './db.js',
  './firebase-sync.js',
  './updates.js',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  self.skipWaiting(); // تفعيل فوري
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cache) => {
          if (cache !== CACHE_NAME) return caches.delete(cache);
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  // استراتيجية Network-First (الشبكة أولاً، ثم الكاش)
  event.respondWith(
    fetch(event.request).then((response) => {
      if (response && response.status === 200) {
        const responseClone = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, responseClone));
      }
      return response;
    }).catch(() => {
      return caches.match(event.request);
    })
  );
});
