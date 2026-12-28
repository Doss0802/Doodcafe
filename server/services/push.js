const webpush = require('web-push');
const { Op } = require('sequelize');
const PushSubscription = require('../models/PushSubscription');
const logger = require('../utils/logger');

let pushEnabled = false;

const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
const rawSubject = (process.env.VAPID_SUBJECT || 'mailto:admin@doodcafe.com').trim();
const subject = /^(mailto:|https:\/\/)/i.test(rawSubject)
  ? rawSubject
  : /^http:\/\//i.test(rawSubject)
    ? rawSubject.replace(/^http:\/\//i, 'https://')
    : `mailto:${rawSubject}`;

if (publicKey && privateKey) {
  try {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    pushEnabled = true;
    logger.info('✅ Web Push initialized with VAPID keys');
  } catch (err) {
    logger.warn(`[Push] Failed to configure VAPID details: ${err.message}. Push notifications disabled.`);
  }
} else {
  logger.warn('[Push] VAPID keys missing (VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY); Web Push notifications disabled.');
}

/**
 * Send a notification payload to a single PushSubscription record.
 * Automatically cleans up expired/unregistered (404/410) or VAPID-mismatched (400/401/403) subscriptions.
 */
const sendToSubscription = async (sub, payloadStr) => {
  if (!pushEnabled) {
    logger.warn('[Push] sendToSubscription skipped because Web Push is disabled (missing/invalid VAPID keys).');
    return;
  }
  if (!sub) return;

  try {
    const pushSub = {
      endpoint: sub.endpoint,
      keys: {
        p256dh: sub.p256dh,
        auth: sub.auth,
      },
    };

    await webpush.sendNotification(pushSub, payloadStr, {
      TTL: 3600, // 1 hour TTL
      urgency: 'high',
    });
  } catch (err) {
    const statusCode = err?.statusCode;
    const bodyText = typeof err?.body === 'string' ? err.body : JSON.stringify(err?.body || '');
    const isStaleOrVapidMismatch =
      statusCode === 404 ||
      statusCode === 410 ||
      statusCode === 400 ||
      statusCode === 401 ||
      statusCode === 403;

    if (isStaleOrVapidMismatch) {
      logger.warn(
        `[Push] Removing stale/mismatched subscription (status=${statusCode}) ${sub.endpoint?.slice(0, 40)}...: ${err.message} | body=${bodyText}`
      );
      try {
        await sub.destroy();
      } catch (_) {}
    } else {
      logger.warn(
        `[Push] Delivery error (status=${statusCode || 'unknown'}) for ${sub.endpoint?.slice(0, 40)}...: ${err.message} | body=${bodyText}`
      );
    }
  }
};

/**
 * Send push notification to all subscribers having any of the given roles.
 * @param {string[]} roles - e.g. ['admin', 'manager', 'staff']
 * @param {Object} payload - Notification payload object
 */
const sendToRoles = async (roles = ['admin', 'manager', 'staff'], payload = {}) => {
  if (!pushEnabled) {
    logger.warn('[Push] sendToRoles skipped because Web Push is disabled (missing/invalid VAPID keys).');
    return;
  }

  try {
    const payloadStr = JSON.stringify(payload);
    const subscriptions = await PushSubscription.findAll({
      where: {
        role: { [Op.in]: roles },
      },
    });

    if (!subscriptions || subscriptions.length === 0) {
      logger.warn(`[Push] sendToRoles: 0 subscriptions matched roles [${roles.join(', ')}].`);
      return;
    }

    await Promise.allSettled(
      subscriptions.map((sub) => sendToSubscription(sub, payloadStr))
    );
  } catch (err) {
    logger.warn(`[Push] sendToRoles failed: ${err.message}`);
  }
};

/**
 * Send push notification to a specific customer/user by userId.
 * Also checks orderId if provided in payload or options.
 * @param {string} userId - User ID
 * @param {Object} payload - Notification payload object
 * @param {string} [orderId] - Optional order ID for guest orders
 */
const sendToUser = async (userId, payload = {}, orderId = null) => {
  if (!pushEnabled) {
    logger.warn('[Push] sendToUser skipped because Web Push is disabled (missing/invalid VAPID keys).');
    return;
  }

  try {
    const payloadStr = JSON.stringify(payload);
    const whereConditions = [];

    if (userId) {
      whereConditions.push({ userId });
    }
    if (orderId) {
      whereConditions.push({ orderId: String(orderId) });
    }

    if (whereConditions.length === 0) {
      logger.warn('[Push] sendToUser skipped: neither userId nor orderId provided.');
      return;
    }

    const subscriptions = await PushSubscription.findAll({
      where: {
        [Op.or]: whereConditions,
      },
    });

    if (!subscriptions || subscriptions.length === 0) {
      logger.warn(`[Push] sendToUser: 0 subscriptions matched userId=${userId || 'none'} orderId=${orderId || 'none'}.`);
      return;
    }

    await Promise.allSettled(
      subscriptions.map((sub) => sendToSubscription(sub, payloadStr))
    );
  } catch (err) {
    logger.warn(`[Push] sendToUser failed: ${err.message}`);
  }
};

/**
 * Helper to notify staff of a new order when it becomes visible.
 */
const notifyStaffNewOrder = async (order) => {
  if (!order) return;
  // Rule: upi orders with pending/failed payment never notify
  if (order.paymentMode === 'upi' && order.paymentStatus !== 'paid') {
    return;
  }

  try {
    const orderNum = order.billNumber || (order.orderNumber ? `ORD-${order.orderNumber}` : 'ORD');
    const rawType = (order.orderType || '').toLowerCase();
    const typeLabel =
      rawType === 'dine-in'
        ? order.tableNumber
          ? `Dine-in (Table ${order.tableNumber})`
          : 'Dine-in'
        : rawType === 'delivery'
          ? 'Online Delivery'
          : 'Takeaway';

    let items = [];
    if (Array.isArray(order.items)) {
      items = order.items;
    } else if (typeof order.items === 'string') {
      try {
        items = JSON.parse(order.items);
      } catch (_) { }
    }
    const itemCount = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0) || 1;

    const payload = {
      title: 'Dood Cafe — New Order',
      body: `New order ${orderNum} · ${typeLabel} · ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: `${order.id || order.orderNumber}-new_order`,
      data: {
        url: '/staff/orders',
      },
      orderId: order.id || order.orderNumber,
      orderType: rawType,
      kind: 'new_order',
    };

    await sendToRoles(['admin', 'manager', 'staff'], payload);
  } catch (err) {
    logger.warn(`[Push] notifyStaffNewOrder failed: ${err.message}`);
  }
};

/**
 * Helper to notify customer ONLY when order is marked completed ('delivered', 'handed_over', 'completed').
 * Strictly excludes 'ready' so customers never receive duplicate alerts.
 */
const notifyCustomerOrderCompleted = async (order, previousStatus = null) => {
  if (!order) return;
  const newStatus = String(order.status || '').trim().toLowerCase();
  const oldStatus = String(previousStatus || '').trim().toLowerCase();

  const completedStatuses = ['delivered', 'handed_over', 'completed'];
  const isCompleted = completedStatuses.includes(newStatus);
  const alreadyCompleted = completedStatuses.includes(oldStatus);

  if (!isCompleted || oldStatus === newStatus || (previousStatus && alreadyCompleted)) {
    return;
  }

  try {
    const orderNum = order.billNumber || (order.orderNumber ? `ORD-${order.orderNumber}` : 'ORD');
    const rawType = (order.orderType || '').toLowerCase();
    let body = `Order ${orderNum} has been completed!`;
    if (rawType === 'takeaway') {
      body = `Order ${orderNum} has been handed over. Thank you!`;
    } else if (rawType === 'delivery') {
      body = `Order ${orderNum} has been completed!`;
    } else if (rawType === 'dine-in') {
      body = `Order ${orderNum} has been completed!`;
    }

    const orderKey = order.id || order.orderNumber;
    const payload = {
      title: 'Dood Cafe — Order Completed',
      body,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: `${orderKey}-completed`,
      data: {
        url: `/orders/${orderKey}`,
      },
      orderId: orderKey,
      kind: 'completed',
    };

    await sendToUser(order.userId, payload, order.id);
  } catch (err) {
    logger.warn(`[Push] notifyCustomerOrderCompleted failed: ${err.message}`);
  }
};

/**
 * Send a silent Web Push progress update to a customer when their order
 * enters 'preparing' or 'ready' (no sound/vibration; completion uses notifyCustomerOrderCompleted).
 * @param {object} order - Order record or plain JSON
 * @param {string} previousStatus - Previous order status
 */
const notifyCustomerOrderProgress = async (order, previousStatus) => {
  if (!pushEnabled || !order || !order.userId) return;
  const newStatus = String(order.status || '').toLowerCase();
  const prev = String(previousStatus || '').toLowerCase();
  if (newStatus === prev) return;
  if (newStatus !== 'preparing' && newStatus !== 'ready') return;

  const orderLabel = order.orderNumber || order.billNumber || `#${String(order.id).slice(0, 8)}`;
  const isPreparing = newStatus === 'preparing';

  const payload = {
    title: isPreparing ? 'Dood Cafe — Preparing Your Order' : 'Dood Cafe — Order Ready',
    body: isPreparing
      ? `Order #${orderLabel} is now being prepared in the kitchen!`
      : `Order #${orderLabel} is ready for pickup!`,
    icon: '/icon-192.png',
    badge: '/badge-96.png',
    tag: `customer-order-${order.id}-${newStatus}`,
    silent: true,
    url: '/orders',
    orderId: order.id,
    orderType: order.orderType || '',
    kind: 'status_progress',
    data: {
      url: '/orders',
      orderId: order.id,
      kind: 'status_progress',
      status: newStatus,
      silent: true,
    },
  };

  try {
    await sendToUser(order.userId, payload, order.id);
  } catch (err) {
    logger.warn(`[Push] notifyCustomerOrderProgress failed: ${err.message}`);
  }
};

/**
 * Notify a logged-in customer when their event booking is cancelled by the cafe,
 * including the cancellation reason in the notification body.
 */
const notifyCustomerEventCancelled = async (booking) => {
  if (!booking || !booking.userId) return;

  try {
    const reason = typeof booking.cancellationReason === 'string' ? booking.cancellationReason.trim() : '';
    const eventLabel = booking.eventName || 'your event';
    const dateLabel = booking.eventDate || '';
    const body = reason
      ? `Your event booking "${eventLabel}"${dateLabel ? ` (${dateLabel})` : ''} was cancelled: ${reason}`
      : `Your event booking "${eventLabel}"${dateLabel ? ` (${dateLabel})` : ''} was cancelled by Dood Cafe.`;

    const payload = {
      title: 'Dood Cafe — Event Booking Cancelled',
      body,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: `event-${booking.id}-cancelled`,
      data: {
        url: '/book-events',
      },
      orderId: booking.id,
      kind: 'event_cancelled',
    };

    await sendToUser(booking.userId, payload, null);
  } catch (err) {
    logger.warn(`[Push] notifyCustomerEventCancelled failed: ${err.message}`);
  }
};

/**
 * Notify staff/admin when a customer cancels an active order.
 */
const notifyStaffOrderCancelled = async (order) => {
  if (!order) return;

  try {
    const orderNum = order.billNumber || (order.orderNumber ? `ORD-${order.orderNumber}` : 'ORD');
    const orderKey = order.id || order.orderNumber;
    const payload = {
      title: 'Order Cancelled',
      body: `Order #${orderNum} was cancelled by customer`,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: `${orderKey}-cancelled`,
      data: {
        url: '/staff/orders',
      },
      orderId: orderKey,
      orderType: (order.orderType || '').toLowerCase(),
      kind: 'cancelled',
    };

    await sendToRoles(['admin', 'manager', 'staff'], payload);
  } catch (err) {
    logger.warn(`[Push] notifyStaffOrderCancelled failed: ${err.message}`);
  }
};

/**
 * Notify admin/manager when a new event booking is submitted.
 */
const notifyAdminNewEventBooking = async (booking) => {
  if (!booking) return;

  try {
    const eventLabel = booking.eventName || 'Event';
    const dateLabel = booking.eventDate || '';
    const timeLabel =
      booking.startTime && booking.endTime ? ` (${booking.startTime}–${booking.endTime})` : '';
    const byLabel = booking.name ? ` by ${booking.name}` : '';
    const payload = {
      title: 'Dood Cafe — New Event Booking',
      body: `${eventLabel} · ${dateLabel}${timeLabel}${byLabel}`,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: `event-${booking.id}-new`,
      data: {
        url: '/admin/event-bookings',
      },
      orderId: booking.id,
      kind: 'new_event_booking',
    };

    await sendToRoles(['admin', 'manager'], payload);
  } catch (err) {
    logger.warn(`[Push] notifyAdminNewEventBooking failed: ${err.message}`);
  }
};

/**
 * Notify a logged-in customer 10 minutes before their event slot ends.
 */
const notifyCustomerEventReminder = async (booking) => {
  if (!booking || !booking.userId) return;

  try {
    const eventLabel = booking.eventName || 'your event';
    const payload = {
      title: 'Dood Cafe — Event Reminder',
      body: `Your event slot "${eventLabel}" ends in 10 minutes`,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: `event-${booking.id}-reminder-10m`,
      data: {
        url: '/book-events',
      },
      orderId: booking.id,
      kind: 'event_reminder_10m',
    };

    await sendToUser(booking.userId, payload, null);
  } catch (err) {
    logger.warn(`[Push] notifyCustomerEventReminder failed: ${err.message}`);
  }
};

/**
 * Notify a logged-in customer when their event slot completes.
 */
const notifyCustomerEventCompleted = async (booking) => {
  if (!booking || !booking.userId) return;

  try {
    const payload = {
      title: 'Dood Cafe — Event Completed',
      body: 'Thank you for hosting your event at Dood Cafe! We hope you had a wonderful time.',
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      tag: `event-${booking.id}-completed`,
      data: {
        url: '/book-events',
      },
      orderId: booking.id,
      kind: 'event_completed',
    };

    await sendToUser(booking.userId, payload, null);
  } catch (err) {
    logger.warn(`[Push] notifyCustomerEventCompleted failed: ${err.message}`);
  }
};

module.exports = {
  isPushEnabled: () => pushEnabled,
  getPublicKey: () => publicKey || null,
  sendToRoles,
  sendToUser,
  notifyStaffNewOrder,
  notifyStaffOrderCancelled,
  notifyCustomerOrderCompleted,
  notifyCustomerOrderProgress,
  notifyCustomerEventCancelled,
  notifyAdminNewEventBooking,
  notifyCustomerEventReminder,
  notifyCustomerEventCompleted,
};
