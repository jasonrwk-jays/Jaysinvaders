const CACHE = 'jays-invaders-v6';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];
const WAIT_MS = 4000;   // how long to wait for the server before using the saved copy

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('jays-invaders-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Auto updates switch (hold the OPTIONS heading in the game). The settings cache survives new versions.
const SETTINGS = 'jays-settings';
const LAST_PAGE = './last-page';   // the page as it was last served: this is what "updates off" keeps

// Server first: players get the newest version as soon as they open the game.
// If they are offline or the server is slow, the saved copy is used instead.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (new URL(req.url).searchParams.has('check')) return;   // version check always goes to the server

  // Every address of the game (./, ./index.html, ?v=...) shares one saved copy, so it cannot go stale.
  const url = new URL(req.url);
  url.search = '';
  if (url.pathname.endsWith('.apk')) return;   // app downloads go straight to the server
  const key = req.mode === 'navigate' ? './index.html' : url.href;

  const off = caches.open(SETTINGS).then(c => c.match('./auto-updates-off')).then(Boolean).catch(() => false);
  const remember = async res => {
    if (req.mode === 'navigate' && res && res.ok) {
      const copy = res.clone();
      await (await caches.open(SETTINGS)).put(LAST_PAGE, copy).catch(() => {});
    }
  };

  const update = (async () => {
    if (await off) return null;   // updates off: leave the saved copy alone
    try {
      const res = await fetch(req.url, { cache: 'no-cache' });   // always check for a newer file
      if (res.status === 200) {
        const cache = await caches.open(CACHE);
        await cache.put(key, res.clone()).catch(() => {});
      }
      return res;
    } catch (err) {
      return null;
    }
  })();
  e.waitUntil(update);

  e.respondWith((async () => {
    if (await off) {
      const saved = req.mode === 'navigate' && await (await caches.open(SETTINGS)).match(LAST_PAGE);
      if (saved) return saved;
      const store = await caches.open(CACHE);
      const copy = await store.match(key);
      const res = copy || await fetch(req);
      await remember(res);
      return res;
    }
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key);
    if (!cached) {
      const first = await update;
      await remember(first);
      return first || new Response('Offline', { status: 503 });
    }

    const slow = new Promise(done => setTimeout(() => done(null), WAIT_MS));
    const fresh = await Promise.race([update, slow]);
    const res = fresh && fresh.ok ? fresh : cached;
    await remember(res);
    return res;
  })());
});
