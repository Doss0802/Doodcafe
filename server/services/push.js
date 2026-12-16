const webpush = require('web-push');
const { Op } = require('sequelize');
const PushSubscription = require('../models/PushSubscription');
const logger = require('../utils/logger');

let pushEnabled = false;

const publicKey = process.env.VAPID_PUBLIC_KEY;
const privateKey = process.env.VAPID_PRIVATE_KEY;
const subject = process.env.VAPID_SUBJECT || 'mailto:admin@doodcafe.com';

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
 * Automatically cleans up expired/unregistered subscriptions (HTTP 404/410).
 */
const sendToSubscription = async (sub, payloadStr) => {
  if (!pushEnabled || !sub) return;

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
    if (err.statusCode === 404 || err.statusCode === 410) {
      // Endpoint is no longer valid; delete subscription
      try {
        await sub.destroy();
        logger.info(`[Push] Removed expired subscription ${sub.endpoint?.slice(0, 30)}...`);
      } catch (_) {}
    } else {
      logger.warn(`[Push] Delivery error for ${sub.endpoint?.slice(0, 30)}...: ${err.message}`);
    }
  }
};

/**
 * Send push notification to all subscribers having any of the given roles.
 * @param {string[]} roles - e.g. ['admin', 'manager', 'staff']
 * @param {Object} payload - Notification payload object
 */
const sendToRoles = async (roles = ['admin', 'manager', 'staff'], payload = {}) => {
  if (!pushEnabled) return;

  try {
    const payloadStr = JSON.stringify(payload);
    const subscriptions = await PushSubscription.findAll({
      where: {
        role: { [Op.in]: roles },
      },
    });

    if (!subscriptions || subscriptions.length === 0) return;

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
  if (!pushEnabled) return;

  try {
    const payloadStr = JSON.stringify(payload);
    const whereConditions = [];

    if (userId) {
      whereConditions.push({ userId });
    }
    if (orderId) {
      whereConditions.push({ orderId: String(orderId) });
    }

    if (whereConditions.length === 0) return;

    const subscriptions = await PushSubscription.findAll({
      where: {
        [Op.or]: whereConditions,
      },
    });

    if (!subscriptions || subscriptions.length === 0) return;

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
      } catch (_) {}
    }
    const itemCount = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0) || 1;

    const payload = {
      title: 'Dood Cafe — New Order',
      body: `New order ${orderNum} · ${typeLabel} · ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`,
      icon: '/cafe_logo.png',
      badge: '/cafe_logo.png',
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
 * Helper to notify customer when order becomes ready or is completed.
 * Allows separate pushes for 'ready' and final completion ('delivered' / 'handed_over'),
 * while preventing duplicate pushes for the same status or delivered<->handed_over.
 */
const notifyCustomerOrderCompleted = async (order, previousStatus = null) => {
  if (!order) return;
  const newStatus = String(order.status || '').trim().toLowerCase();
  const oldStatus = String(previousStatus || '').trim().toLowerCase();

  const notifiableStatuses = ['ready', 'delivered', 'handed_over'];
  const completedStatuses = ['delivered', 'handed_over'];
  const isNotifiable = notifiableStatuses.includes(newStatus);
  const alreadyCompleted =
    completedStatuses.includes(oldStatus) && completedStatuses.includes(newStatus);

  if (!isNotifiable || oldStatus === newStatus || (previousStatus && alreadyCompleted)) {
    return;
  }

  try {
    const orderNum = order.billNumber || (order.orderNumber ? `ORD-${order.orderNumber}` : 'ORD');
    const rawType = (order.orderType || '').toLowerCase();
    let body = `Order ${orderNum} is ready for pickup!`;
    if (newStatus === 'ready') {
      body =
        rawType === 'takeaway'
          ? `Order ${orderNum} is ready for pickup at the counter!`
          : `Order ${orderNum} is ready for pickup!`;
    } else if (rawType === 'takeaway') {
      body = `Order ${orderNum} has been handed over. Thank you!`;
    } else if (rawType === 'delivery') {
      body = `Order ${orderNum} has been completed!`;
    } else if (rawType === 'dine-in') {
      body = `Order ${orderNum} has been completed!`;
    } else {
      body = `Order ${orderNum} has been completed!`;
    }

    const phase = newStatus === 'ready' ? 'ready' : 'completed';
    const orderKey = order.id || order.orderNumber;
    const payload = {
      title: newStatus === 'ready' ? 'Dood Cafe — Order Ready' : 'Dood Cafe — Order Completed',
      body,
      icon: '/cafe_logo.png',
      badge: '/cafe_logo.png',
      tag: `${orderKey}-${phase}`,
      data: {
        url: `/orders/${orderKey}`,
      },
      orderId: orderKey,
      kind: phase,
    };

    await sendToUser(order.userId, payload, order.id);
  } catch (err) {
    logger.warn(`[Push] notifyCustomerOrderCompleted failed: ${err.message}`);
  }
};

module.exports = {
  isPushEnabled: () => pushEnabled,
  getPublicKey: () => publicKey || null,
  sendToRoles,
  sendToUser,
  notifyStaffNewOrder,
  notifyCustomerOrderCompleted,
};
