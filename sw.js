const CACHE_NAME = 'esm-messelmoun-v275';
const ASSETS = [
  './',
  './index.html',
  './logos.js',
  './league-logo.png',
  './card-bg.jpg',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './favicon.png',
  './dawri-192.png',
  './dawri-512.png',
  './dawri-favicon.png',
  './dawri-apple-180.png'
];

// المتصفح (سفاري) يرفض تسليم استجابة «معاد توجيهها» لطلب تنقّل من الـ Service Worker → «Response served by service worker has redirections».
// نُعيد تغليفها كاستجابة عادية قبل التخزين وقبل التسليم.
const clean = async (r) => {
  try { if (r && (r.redirected || r.type === 'opaqueredirect')) { if (r.type === 'opaqueredirect') return r; const b = await r.clone().blob(); return new Response(b, { status: r.status, statusText: r.statusText, headers: r.headers }); } } catch (e) {}
  return r;
};
const putClean = async (cache, req, res) => { try { await cache.put(req, await clean(res.clone())); } catch (e) {} };

const STATIC_CACHE = 'esm-static-v1'; // لا يُحذف عند كل إصدار: الشعارات وlogos.js تبقى محفوظة

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(Promise.all([
    caches.open(CACHE_NAME).then((cache) => Promise.all(['./', './index.html', './manifest.json'].map((u) => fetch(u).then((res) => (res && res.status === 200) ? putClean(cache, u, res) : null).catch((err) => console.warn('Cache add:', err))))),
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(ASSETS.filter((u) => !/(^\.\/$|index\.html|manifest\.json)/.test(u))).catch((err) => console.warn('Static addAll:', err)))
  ]));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const hadOld = keys.some((k) => k !== CACHE_NAME && k !== STATIC_CACHE && k.indexOf('esm-messelmoun-') === 0);
    await Promise.all(keys.map((k) => (k !== CACHE_NAME && k !== STATIC_CACHE) ? caches.delete(k) : null));
    await self.clients.claim();
    if (hadOld) {
      const cs = await self.clients.matchAll({ type: 'window' });
      cs.forEach((c) => c.postMessage({ type: 'sw-updated' }));
    }
  })());
});

// الصفحة: تُعرض فوراً من الذاكرة المحلية ثم تُحدَّث في الخلفية (تفتح بسرعة حتى مع إنترنت ضعيف)
// الملفات الأخرى: من الذاكرة المحلية أولاً مع تحديث صامت
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  const isHtml = event.request.mode === 'navigate' || (event.request.headers.get('accept') || '').includes('text/html');

  if (isHtml) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await clean((await cache.match(event.request, { ignoreSearch: true })) || (await cache.match('./index.html')));
      const refresh = fetch(event.request).then(async (res) => {
        if (res && res.status === 200) {
          const sig = (r) => (r && (r.headers.get('etag') || r.headers.get('last-modified') || r.headers.get('content-length'))) || '';
          const changed = !cached || sig(cached) !== sig(res);
          await putClean(cache, event.request, res);
          if (cached && changed) {
            const cs = await self.clients.matchAll({ type: 'window' });
            cs.forEach((c) => c.postMessage({ type: 'sw-updated' }));
          }
        }
        return (res && res.redirected) ? await clean(res) : res;
      }).catch(() => null);
      if (cached) { event.waitUntil(refresh); return cached; }
      const net = await refresh;
      return net || (await clean(await caches.match('./index.html'))) || Response.error();
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(STATIC_CACHE);
    const cached = await cache.match(event.request);
    const fetchPromise = fetch(event.request).then((res) => {
      if (res && res.status === 200) cache.put(event.request, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { event.waitUntil(fetchPromise); return cached; }
    return (await fetchPromise) || Response.error();
  })());
});

// Handling Notification Click (Focus window or open app)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const d = event.notification.data || {};
  const urlToOpen = d.url ? d.url : './index.html';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let client of windowClients) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          if ((d.url || '').includes('#edits')) client.postMessage({ type: 'open-edits' });
          else if ((d.url || '').includes('#cc')) client.postMessage({ type: 'open-cc' });
          else if (d.kind === 'message') client.postMessage({ type: 'open-message', teamId: d.teamId, key: d.key });
          return client.focus();
        }
      }
      if (clients.openWindow) {
        return clients.openWindow(urlToOpen);
      }
    })
  );
});

// Push notification listener with Badge count support
self.addEventListener('push', (event) => {
  let data = { title: 'منصة مباريات رابطة تيبازة', body: 'تنبيه جديد بخصوص المباريات' };
  if (event.data) {
    try { data = event.data.json(); } catch(e) { data.body = event.data.text(); }
  }
  const options = {
    body: data.body,
    icon: 'dawri-192.png',
    badge: 'icon-192.png',
    vibrate: [200, 100, 200],
    tag: data.tag || (data.kind === 'message' ? ((data.url || '').includes('#edits') ? 'esm-edit' : (data.url || '').includes('#cc') ? 'esm-cc' : 'esm-msg') : undefined),
    renotify: !!(data.tag || data.kind === 'message'),
    data: { url: data.url || (data.kind === 'message' ? './index.html#msg' : './index.html'), kind: data.kind, teamId: data.teamId, key: data.key, dateOfArrival: Date.now() },
    actions: [{ action: 'open', title: 'فتح التطبيق' }]
  };
  
  const promiseChain = self.registration.showNotification(data.title, options).then(() => {
    if ('setAppBadge' in navigator) {
      const count = data.badge || 1;
      return navigator.setAppBadge(count).catch(() => {});
    }
  });

  event.waitUntil(promiseChain);
});
