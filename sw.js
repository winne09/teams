// Teams-Generator – Offline-Speicher (Service Worker)
// Legt nur die App-Dateien auf dem Gerät ab. Die Namen liegen getrennt im
// Browser-Speicher des Geräts und werden nie übertragen.
// Bei jeder Änderung an der App: CACHE-Version erhöhen.
const CACHE = 'teams-v2.10';
const FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './lib/qrcode.js'
];
// Texterkennung für „Namen aus Foto“ (ca. 9 MB) liegt in einem eigenen Speicher: Die App lädt sie
// nach dem Start im Hintergrund, und App-Updates müssen sie nicht neu laden.
// Nur hochzählen, wenn sich Dateien in ocr/ ändern (auch in index.html).
const OCR_CACHE = 'teams-ocr-1';
const isOcr = url => new URL(url).pathname.includes('/ocr/');

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))) // nicht aus dem Browser-Zwischenspeicher
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k.startsWith('teams-') && k !== CACHE && k !== OCR_CACHE);
    const ocr = await caches.open(OCR_CACHE);
    for (const k of old) { // schon geladene Texterkennung aus älteren Versionen übernehmen
      if (/^teams-v/.test(k)) {
        const c = await caches.open(k);
        for (const req of await c.keys()) if (isOcr(req.url) && !await ocr.match(req)) await ocr.put(req, await c.match(req));
      }
      await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

// Erst aus dem Speicher (startet sofort, auch ohne WLAN),
// im Hintergrund still nach einer neuen Version schauen.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (isOcr(req.url)) { // ändert sich nicht: einmal laden, dann immer aus dem Speicher
    e.respondWith(caches.open(OCR_CACHE).then(async c => {
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') e.waitUntil(c.put(req, res.clone()));
      return res;
    }));
    return;
  }
  const isPage = req.mode === 'navigate';
  e.respondWith(
    caches.open(CACHE).then(async cache => {
      const key = isPage ? './index.html' : req;
      const hit = await cache.match(key, { ignoreSearch: true });
      const update = fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic' && !res.redirected) cache.put(key, res.clone());
        return res;
      }).catch(() => null);
      if (hit) { e.waitUntil(update); return hit; }
      const res = await update;
      return res || new Response('Offline – bitte einmal mit Internet öffnen.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })
  );
});
