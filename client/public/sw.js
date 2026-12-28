// Service Worker for Dood Cafe Web Push Notifications
const BADGE_CACHE_NAME = 'doodcafe-badge-v1';
const BADGE_CACHE_KEY = '/__doodcafe_badge_count__';

async function getStoredBadgeCount() {
  try {
    const cache = await caches.open(BADGE_CACHE_NAME);
    const res = await cache.match(BADGE_CACHE_KEY);
    if (!res) return 0;
    const text = await res.text();
    const parsed = parseInt(text, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch (_) {
    return 0;
  }
}

async function setStoredBadgeCount(count) {
  try {
    const safeCount = Math.max(0, Number(count) || 0);
    const cache = await caches.open(BADGE_CACHE_NAME);
    await cache.put(
      BADGE_CACHE_KEY,
      new Response(String(safeCount), {
        headers: { 'Content-Type': 'text/plain' },
      })
    );
  } catch (_) {}
}

async function incrementAndApplyAppBadge() {
  try {
    const current = await getStoredBadgeCount();
    const nextCount = current + 1;
    await setStoredBadgeCount(nextCount);
    if (self.navigator && typeof self.navigator.setAppBadge === 'function') {
      await Promise.resolve(self.navigator.setAppBadge(nextCount)).catch(() => {});
    }
  } catch (_) {}
}

async function resetAndClearAppBadge() {
  try {
    await setStoredBadgeCount(0);
    if (self.navigator && typeof self.navigator.clearAppBadge === 'function') {
      await Promise.resolve(self.navigator.clearAppBadge()).catch(() => {});
    }
  } catch (_) {}
}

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
  const status = data.status || (data.data && data.data.status) || kind;
  const isSilent = Boolean(data.silent || (data.data && data.data.silent));
  const tag = orderId ? `doodcafe-${orderId}-${status}` : (data.tag || 'doodcafe-order-alert');
  const url = data.url || (data.data && data.data.url) || '/';

  const options = {
    body,
    icon: data.icon || '/icon-192.png',
    badge: data.badge || '/badge-96.png',
    ...(isSilent ? { silent: true } : { vibrate: [250, 100, 250], requireInteraction: true }),
    tag,
    renotify: !isSilent,
    data: {
      url,
      orderId,
      orderType,
      kind,
      status,
      silent: isSilent,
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
          ...(isSilent
            ? { silent: true }
            : { vibrate: options.vibrate, requireInteraction: options.requireInteraction }),
          tag: options.tag,
          renotify: !isSilent,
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
          silent: isSilent,
          title,
          body: options.body,
          url,
        });
      });
    })
    .catch(() => {});

  const badgePromise = incrementAndApplyAppBadge();

  event.waitUntil(Promise.all([showNotificationPromise, broadcastPromise, badgePromise]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';

  const focusOrOpenPromise = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientList) => {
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
    });

  event.waitUntil(Promise.all([resetAndClearAppBadge(), focusOrOpenPromise]));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_APP_BADGE') {
    event.waitUntil(resetAndClearAppBadge());
  }
});
