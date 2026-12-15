/* sw.js — النسخة النهائية المحصنة للأوفلاين والمزامنة (المرحلة 4) */
const CACHE_NAME = 'ashour-pos-v90';
const V = '?v=90';
const FB = 'https://www.gstatic.com/firebasejs/8.10.1/firebase-';

const ASSETS = [
  './index.html', './manifest.json', './logo.png', './icon-192.png', './icon-512.png',
  './tailwind.js', './sweetalert2.js', './fontawesome.css',
  './auth-login.js?v=90',
  './firebase-sync.js' + V, './db.js' + V, './app.js' + V, './updates.js' + V, './upgrade.js' + V,
  './vendor/html5-qrcode.min.js',
  './vendor/html2canvas.min.js',
  './vendor/qrcode.min.js',
  './vendor/jspdf.umd.min.js',
  FB + 'app.js', FB + 'auth.js', FB + 'firestore.js',
  'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
  'https://cdn.jsdelivr.net/npm/qrcode@1.5.3/build/qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js'
];

const SKIP = /firestore\.googleapis|identitytoolkit|securetoken|firebaseinstallations|accounts\.google\.com|\/__\/auth/;

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return Promise.all(
        ASSETS.map(url => {
          return cache.add(new Request(url, { cache: 'reload' })).catch(() => {
            console.warn('تخطي ملف غير متوفر في الكاش:', url);
          });
        })
      );
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
    .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith('http') || SKIP.test(req.url)) return;

  e.respondWith((async () => {
    const page = req.mode === 'navigate';
    const hit = await caches.match(req, { ignoreVary: true });
    if (hit && !page) return hit;

    try {
      const fetchPromise = fetch(req);
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000));
      const res = await (page ? Promise.race([fetchPromise, timeoutPromise]) : fetchPromise);

      if (res.status === 200) {
        const copy = res.clone();
        caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      return hit || (page && await caches.match('./index.html')) || new Response('انقطع الاتصال', { status: 504 });
    }
  })());
});
