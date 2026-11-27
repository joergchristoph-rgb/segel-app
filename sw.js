// Offline-Unterstützung für das Segel-Logbuch
const APP = 'logbuch-app-v1';
const LIBS = 'logbuch-libs-v1';
const TILES = 'logbuch-tiles-v1';
const MAX_TILES = 4000;

const APP_FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
const LIB_FILES = ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    await (await caches.open(APP)).addAll(APP_FILES);
    const libs = await caches.open(LIBS);
    await Promise.all(LIB_FILES.map(u => fetch(u).then(r => r.ok && libs.put(u, r)).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keep = [APP, LIBS, TILES];
    for (const k of await caches.keys()) if (!keep.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Kartenkacheln: erst aus dem Speicher, sonst laden und merken
  if (url.hostname === 'tile.openstreetmap.org' || url.hostname === 'tiles.openseamap.org') {
    e.respondWith((async () => {
      const c = await caches.open(TILES);
      const hit = await c.match(req);
      if (hit) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) { c.put(req, res.clone()); trimTiles(); }
        return res;
      } catch (err) { return new Response('', { status: 504 }); }
    })());
    return;
  }

  // Leaflet: aus dem Speicher
  if (url.hostname === 'unpkg.com') {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(LIBS).then(c => c.put(req, copy)); }
      return res;
    })));
    return;
  }

  // App selbst: erst Netz (für Updates), ohne Netz aus dem Speicher
  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) { const copy = res.clone(); caches.open(APP).then(c => c.put(req.mode === 'navigate' ? './index.html' : req, copy)); }
        return res;
      } catch (err) {
        return (await caches.match(req.mode === 'navigate' ? './index.html' : req)) || (await caches.match('./index.html'));
      }
    })());
  }
});
