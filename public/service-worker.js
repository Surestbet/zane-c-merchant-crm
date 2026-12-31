self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) {}
  const title = data.title || 'ZANE C MERCHANT ENTERPRISE';
  const options = { body: data.body || 'You have a new business alert.', icon: '/zane-c-merchant-crm/icon.svg', badge: '/zane-c-merchant-crm/icon.svg', data: { url: data.url || '/zane-c-merchant-crm/' } };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/zane-c-merchant-crm/', self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const existing = list.find(client => client.url.startsWith(self.location.origin + '/zane-c-merchant-crm/'));
    return existing ? existing.focus() : clients.openWindow(target);
  }));
});