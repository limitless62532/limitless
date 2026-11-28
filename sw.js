// Limitless Dashboard service worker: works offline and shows phone notifications.
const SHELL = 'limitless-shell-v2';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-gold-192.png', './icon-white-192.png', './icon-min-192.png'];

self.addEventListener('install', e => { e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });

// App files: try the network first (so updates arrive), fall back to the saved copy offline.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    const copy = r.clone();
    caches.open(SHELL).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});

// The app tells us where to fetch notification text from.
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'pushConfig') e.waitUntil(saveCfg(e.data.cfg));
  if (e.data && e.data.type === 'pushPrefs') e.waitUntil(loadCfg().then(c => { c.silent = e.data.silent || []; if (e.data.icon) c.icon = e.data.icon; return saveCfg(c); }));
});
async function loadCfg() { try { const r = await (await caches.open('limitless-cfg')).match('cfg'); return r ? await r.json() : {}; } catch (x) { return {}; } }
async function saveCfg(cfg) { await (await caches.open('limitless-cfg')).put('cfg', new Response(JSON.stringify(cfg))); }

// Pushes arrive empty; fetch the new messages from the sheet and show them.
self.addEventListener('push', e => { e.waitUntil(showNew()); });
async function showNew() {
  const cfg = await loadCfg();
  let msgs = [];
  try {
    const r = await fetch(cfg.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'pushInbox', token: cfg.token, since: cfg.since || 0 }) });
    msgs = (await r.json()).messages || [];
  } catch (x) {}
  if (!msgs.length) return self.registration.showNotification('Limitless Dashboard', { body: 'New alert. Open the app to see it.', icon: 'icon-192.png', tag: 'limitless' });
  cfg.since = Math.max(...msgs.map(m => m.t));
  await saveCfg(cfg);
  const last = msgs[msgs.length - 1];
  // Tell the open app (it plays its own sound for each type).
  (await clients.matchAll({ type: 'window' })).forEach(c => c.postMessage({ type: 'alerts', msgs }));
  const silent = cfg.silent || [], loud = msgs.filter(m => silent.indexOf(m.type) < 0);
  const kind = (loud[loud.length - 1] || last).type;
  const vib = { rules: [220, 90, 220], goal: [60, 40, 60, 40, 140], news: [90, 60, 90] }[kind] || [120];
  const title = msgs.length > 1 ? msgs.length + ' alerts' : (last.text.split(/ \[|\n/)[0] || 'Limitless');
  const body = msgs.slice(-4).map(m => m.text).join('\n');
  return self.registration.showNotification(title, { body, icon: cfg.icon || 'icon-192.png', badge: 'icon-192.png', tag: 'limitless-' + last.t, silent: !loud.length, vibrate: loud.length ? vib : undefined });
}

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(ws => ws.length ? ws[0].focus() : clients.openWindow('./')));
});
