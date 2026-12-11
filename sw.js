// Guide Me – работа без интернета. При обновлении приложения меняйте VERSION.
const VERSION = 'guide-me-v1';
const CORE = ['./', 'index.html', 'manifest.webmanifest', 'lib/parse.js', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'fonts/montserrat-cyrillic-300-normal.woff2', 'fonts/montserrat-cyrillic-400-normal.woff2', 'fonts/montserrat-cyrillic-500-normal.woff2', 'fonts/montserrat-cyrillic-600-normal.woff2', 'fonts/montserrat-cyrillic-700-normal.woff2', 'fonts/montserrat-latin-300-normal.woff2', 'fonts/montserrat-latin-400-normal.woff2', 'fonts/montserrat-latin-500-normal.woff2', 'fonts/montserrat-latin-600-normal.woff2', 'fonts/montserrat-latin-700-normal.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  if (r.mode === 'navigate') {
    // страница – сначала из сети (чтобы приходили обновления), без сети – из памяти
    e.respondWith(fetch(r).then(res => { const c = res.clone(); caches.open(VERSION).then(x => x.put('index.html', c)); return res; }).catch(() => caches.match('index.html')));
    return;
  }
  // остальное – из памяти, а при первом обращении – из сети с сохранением
  e.respondWith(caches.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok) { const c = res.clone(); caches.open(VERSION).then(x => x.put(r, c)); } return res; })));
});
