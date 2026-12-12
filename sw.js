const CACHE_NAME = 'ashour-pos-v51'; // درع المخزون + أرشيف محلي + واجهة الزبائن والتقارير
const ASSETS = [
  './', './index.html', './app.js', './db.js', './firebase-sync.js', './updates.js', './manifest.json',
  './tailwind.js', './sweetalert2.js', './fontawesome.css', './logo.png'
];
const SKIP_HOSTS = /firestore\.googleapis\.com|identitytoolkit|securetoken\.googleapis|firebaseinstallations/;

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => Promise.allSettled(ASSETS.map(a => cache.add(a))))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.map(k => (k !== CACHE_NAME ? caches.delete(k) : null))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (!req.url.startsWith('http') || SKIP_HOSTS.test(req.url)) return; // Firebase يبقى مباشراً

  event.respondWith((async () => {
    try {
      const res = await Promise.race([
        fetch(req),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))
      ]);
      if (res && res.status === 200) {
        const clone = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, clone)).catch(() => {});
      }
      return res;
    } catch (_) {
      const cached = await caches.match(req);
      if (cached) return cached;
      if (req.mode === 'navigate') {
        const idx = await caches.match('./index.html');
        if (idx) return idx;
      }
      return new Response('', { status: 504 });
    }
  })());
});
