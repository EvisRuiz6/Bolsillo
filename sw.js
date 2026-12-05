/* Service worker: guarda los archivos de la app para usarla sin conexión. */
const CACHE = 'bolsillo-v12';
const FILES = ['./', 'index.html', 'css/styles.css', 'js/calc.js', 'js/store.js', 'js/charts.js', 'js/app.js',
  'js/emoji.js', 'js/supabase-transport.js', 'js/shared-auth.js', 'js/shared-sync.js', 'js/shared-realtime.js',
  'js/shared-workspace.js', 'js/shared-commit.js', 'manifest.webmanifest', 'icons/icon-192.png',
  'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('bolsillo-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then((cache) => cache.match(e.request)).then((hit) => hit || fetch(e.request)));
});
