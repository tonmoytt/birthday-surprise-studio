// Service worker: shows reminder notifications (even when the site is closed), handles Snooze / Dismiss buttons, offline fallback.
const CACHE = 'bss-v1';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add('/offline.html')).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => { if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html'))); });
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'Reminder', body: e.data && e.data.text() }; }
  const opts = { body: d.body || '', tag: d.tag || 'reminder', renotify: true, requireInteraction: !!d.alarm, vibrate: d.alarm ? [400, 200, 400, 200, 800] : [200, 100, 200], icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: d,
    actions: d.snooze ? [{ action: 'open', title: 'Open' }, { action: 'snooze', title: 'Snooze 10 min' }, { action: 'dismiss', title: 'Dismiss' }] : [] };
  e.waitUntil(Promise.all([self.registration.showNotification(d.title || 'Reminder', opts), self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => cs.forEach((c) => c.postMessage({ type: 'alarm', id: d.id, title: d.title, body: d.body, alarm: d.alarm })))]));
});
self.addEventListener('notificationclick', (e) => {
  const d = e.notification.data || {}; e.notification.close();
  const call = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).catch(() => {});
  if (e.action === 'snooze' && d.snooze) return e.waitUntil(call('/r/snooze', d.snooze));
  if (e.action === 'dismiss' && d.dismiss) return e.waitUntil(call('/r/dismiss', d.dismiss));
  const url = d.url || '/my-reminders';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => { for (const c of cs) if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); } return self.clients.openWindow(url); }));
});
