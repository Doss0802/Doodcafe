/**
 * Order Notification Configuration
 *
 * Trigger customer alert as soon as staff marks an order 'ready' (or 'delivered' / 'handed_over').
 */
export const NOTIFY_ON_STATUS = 'ready';

// Real-time polling frequency for customer active order tracking (in milliseconds)
export const CUSTOMER_ORDER_POLL_INTERVAL_MS = 10000; // 10 seconds

// ── Notification Sound Loading ───────────────────────────────────────────────
// Vite eager glob for audio file discovery in client/src/notification
const audioModules = import.meta.glob(
  '/src/notification/*.{mp3,wav,ogg,m4a,MP3,WAV,OGG,M4A}',
  { eager: true, query: '?url', import: 'default' }
);
const audioPaths = Object.values(audioModules);
export const BELL_SOUND_URL = audioPaths.length > 0 ? audioPaths[0] : null;

/**
 * Checks whether an order's status should trigger the customer "Order Ready" notification.
 * Matches 'ready', 'delivered', and 'handed_over' case-insensitively.
 */
export const isNotificationStatus = (status) => {
  if (!status) return false;
  const s = String(status).trim().toLowerCase();
  return ['ready', 'delivered', 'handed_over'].includes(s);
};

/**
 * Get the in-page toast text based on order number.
 */
export const getOrderCompletedToastMessage = (order) => {
  const orderNum =
    order?.billNumber || (order?.orderNumber ? `ORD-${order.orderNumber}` : null);
  return orderNum ? `Order ${orderNum} is ready!` : 'Your order is ready!';
};
