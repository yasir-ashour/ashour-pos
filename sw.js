const CACHE_NAME = 'ashour-pos-v34'; // ⚠️ غير الرقم هذا في كل مرة ترفع فيها تحديث
const ASSETS = ['./', './index.html', './app.js', './db.js', './firebase-sync.js', './updates.js', './manifest.json'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.map(k => k !== CACHE_NAME ? caches.delete(k) : null))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return; // حماية من تخزين طلبات POST
  event.respondWith(
    fetch(event.request).then(response => {
      if (response && response.status === 200) {
        const clone = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, clone));
      }
      return response;
    }).catch(() => caches.match(event.request)) // يعيد الكاش، وإذا لم يوجد سيعيد undefined بأمان بدون كسر الواجهة
  );
});
