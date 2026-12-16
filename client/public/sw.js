// Service Worker for Dood Cafe Web Push Notifications
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (_) {
    data = {
      title: 'Dood Cafe',
      body: event.data ? event.data.text() : 'You have an update from Dood Cafe.',
    };
  }

  const title = data.title || 'Dood Cafe';
  const orderId = data.orderId || data.id || '';
  const orderType = data.orderType || '';
  const kind = data.kind || 'alert';
  const tag = data.tag || (orderId ? `${orderId}-${kind}` : 'doodcafe-order-alert');
  const url = data.url || (data.data && data.data.url) || '/';

  const options = {
    body: data.body || '',
    icon: data.icon || '/cafe_logo.png',
    badge: data.badge || '/cafe_logo.png',
    tag: tag,
    renotify: true,
    data: {
      url,
      orderId,
      orderType,
      kind,
    },
  };

  // Safari and Chrome require showNotification to be called inside waitUntil
  const showNotificationPromise = self.registration.showNotification(title, options);

  // Notify active foreground/background tabs via postMessage so sound & in-page toast can trigger
  const broadcastPromise = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
      clientList.forEach((client) => {
        client.postMessage({
          type: 'push',
          orderId,
          orderType,
          kind,
          title,
          body: options.body,
          url,
        });
      });
    })
    .catch(() => {});

  event.waitUntil(Promise.all([showNotificationPromise, broadcastPromise]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url && 'focus' in client) {
          if ('navigate' in client && targetUrl !== '/') {
            client.navigate(targetUrl);
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
