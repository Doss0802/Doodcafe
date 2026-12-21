// Service Worker for Dood Cafe Web Push Notifications
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  const defaultBody = 'You have an update from Dood Cafe.';
  let data = {};
  if (event.data) {
    try {
      const parsed = event.data.json();
      data = parsed && typeof parsed === 'object' ? parsed : { body: String(parsed ?? '') };
    } catch (_) {
      let textBody = defaultBody;
      try {
        textBody = event.data.text() || defaultBody;
      } catch (__) {
        textBody = defaultBody;
      }
      data = {
        title: 'Dood Cafe',
        body: textBody,
      };
    }
  }

  const title = data.title || 'Dood Cafe';
  const body = data.body || defaultBody;
  const orderId = data.orderId || data.id || '';
  const orderType = data.orderType || '';
  const kind = data.kind || 'alert';
  const tag = data.tag || (orderId ? `${orderId}-${kind}` : 'doodcafe-order-alert');
  const url = data.url || (data.data && data.data.url) || '/';

  const options = {
    body,
    icon: data.icon || '/icon-192.png',
    badge: data.badge || '/badge-96.png',
    vibrate: [200, 100, 200],
    requireInteraction: true,
    tag,
    renotify: true,
    data: {
      url,
      orderId,
      orderType,
      kind,
    },
  };

  // Safari and Chrome require showNotification to be called inside waitUntil;
  // retry with text-only options if icon/badge fetch fails so waitUntil never rejects.
  const showNotificationPromise = self.registration
    .showNotification(title, options)
    .catch(() =>
      self.registration
        .showNotification(title, {
          body: options.body,
          vibrate: options.vibrate,
          requireInteraction: options.requireInteraction,
          tag: options.tag,
          renotify: true,
          data: options.data,
        })
        .catch(() => {})
    );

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
