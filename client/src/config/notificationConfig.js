/**
 * Order Notification Configuration
 *
 * Trigger customer alert ONLY when staff marks an order Completed ('delivered', 'handed_over', 'completed').
 * Excludes 'ready' so the customer receives Bell.mp3 + toast only once.
 */
export const NOTIFY_ON_STATUS = 'delivered';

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
 * Checks whether an order's status should trigger the customer completion notification.
 * Strictly matches 'delivered', 'handed_over', and 'completed' (case-insensitive), excluding 'ready'.
 */
export const isNotificationStatus = (status) => {
  if (!status) return false;
  const s = String(status).trim().toLowerCase();
  return ['delivered', 'handed_over', 'completed'].includes(s);
};

/**
 * Get the in-page toast text based on order number.
 */
export const getOrderCompletedToastMessage = (order) => {
  const orderNum =
    order?.billNumber || (order?.orderNumber ? `ORD-${order.orderNumber}` : null);
  return orderNum ? `Order ${orderNum} is ready!` : 'Your order is ready!';
};
