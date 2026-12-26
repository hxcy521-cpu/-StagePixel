const prefix = 'stagepixel:' + self.registration.scope + ':';
const key = prefix + 'v35.1';
const assets = ['./','./index.html','./styles.css?v=49','./pixel-math.js?v=33','./app.js?v=33','./layer.js?v=52'];
const urls = new Set(assets.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => event.waitUntil(
  caches.open(key).then(cache => cache.addAll(assets)).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith(prefix) && k !== key).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || !urls.has(req.url)) return;
  event.respondWith(caches.open(key).then(async cache => {
    if (req.mode === 'navigate') {
      try { return await fetch(req); } catch { return cache.match('./index.html'); }
    }
    return (await cache.match(req)) || fetch(req);
  }));
});
