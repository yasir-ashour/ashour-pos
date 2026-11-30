// sw.js — v15 — Cache-first + تخزين مكتبات CDN مسبقاً
const CACHE_NAME = 'ashour-pos-v15';
const CORE = ['./', './index.html', './db.js', './app.js', './firebase-sync.js', './updates.js', './manifest.json', './icon-192.png', './icon-512.png'];
const CDN = [
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net/npm/sweetalert2@11',
  'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
  'https://cdn.jsdelivr.net/npm/qrcode@1.5.3/build/qrcode.min.js',
  'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
  'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Inter:wght@500;600;700&family=Cairo:wght@600;800&family=Montserrat:wght@700;800&display=swap'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then(async (cache) => {
    await Promise.allSettled(CORE.map(async (u) => { try { const r = await fetch(u, { cache: 'reload' }); if (r && r.ok) await cache.put(u, r); } catch (_) {} }));
    CDN.forEach(async (u) => { try { const r = await fetch(u, { mode: 'cors' }); if (r && (r.ok || r.type === 'opaque')) await cache.put(u, r); } catch (_) {} });
  }));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.map(k => k !== CACHE_NAME ? caches.delete(k) : null))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = req.url || '';
  if (url.includes('firestore.googleapis.com') || url.includes('identitytoolkit.googleapis.com') || url.includes('securetoken.googleapis.com') || url.includes('firebaseinstallations.googleapis.com')) return;

  if (url.startsWith(self.location.origin)) {
    event.respondWith(caches.match(req).then(cached => {
      if (cached) return cached;
      return fetch(req).then(res => {
        if (res && res.status === 200) { const c = res.clone(); caches.open(CACHE_NAME).then(cc => cc.put(req, c)).catch(() => {}); }
        return res;
      }).catch(() => req.mode === 'navigate' ? caches.match('./index.html') : new Response('Offline', { status: 503 }));
    }));
    return;
  }

  event.respondWith(caches.match(req).then(cached => {
    if (cached) return cached;
    return fetch(req).then(res => {
      if (res && (res.status === 200 || res.type === 'opaque')) { const c = res.clone(); caches.open(CACHE_NAME).then(cc => cc.put(req, c)).catch(() => {}); }
      return res;
    }).catch(() => new Response('', { status: 503 }));
  }));
});
