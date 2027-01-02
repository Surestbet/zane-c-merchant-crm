self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) {}
  const title = data.title || 'ZANE C MERCHANT ENTERPRISE';
  const options = {
    body: data.body || 'You have a new business alert.',
    icon: '/icon.svg?v=1.2.2',
    badge: '/icon.svg?v=1.2.2',
    data: { url: data.url || '/' }
  };
  event.waitUntil(Promise.all([
    self.registration.showNotification(title, options),
    self.registration.setAppBadge ? self.registration.setAppBadge(Number(data.badgeCount || 1)).catch(() => {}) : Promise.resolve()
  ]));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const existing = list.find(client => client.url.startsWith(self.location.origin + '/'));
    return existing ? existing.focus() : clients.openWindow(target);
  }));
});