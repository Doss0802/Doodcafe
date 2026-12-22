const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Order = require('../models/Order');

let ioInstance = null;

/**
 * Initialize Socket.io with HTTP server and CORS configuration
 */
const initAdminSocket = (io) => {
  ioInstance = io;

  // Root namespace: strictly allow role admin, manager, staff
  io.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.query?.token ||
        socket.handshake.headers?.authorization?.replace(/^Bearer\s+/, '');

      if (!token) {
        return next(new Error('Authentication required for real-time socket'));
      }

      const decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
      const user = await User.findByPk(decoded.id, {
        attributes: ['id', 'name', 'role'],
      });

      if (!user) {
        return next(new Error('User account not found'));
      }

      if (!['admin', 'manager', 'staff'].includes(user.role)) {
        return next(new Error('Forbidden: insufficient permissions for order stream socket'));
      }

      socket.user = user;
      next();
    } catch (err) {
      return next(new Error('Invalid or expired socket credentials'));
    }
  });

  io.on('connection', (socket) => {
    socket.on('join-admin', () => {
      socket.join('admin-room');
    });

    socket.on('leave-admin', () => {
      socket.leave('admin-room');
    });
  });

  // Dedicated customer namespace: any authenticated active user receives their own order updates
  const customerNs = io.of('/customer');
  customerNs.use(async (socket, next) => {
    try {
      const token =
        socket.handshake.auth?.token ||
        socket.handshake.query?.token ||
        socket.handshake.headers?.authorization?.replace(/^Bearer\s+/, '');

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
      const user = await User.findByPk(decoded.id, {
        attributes: ['id', 'name', 'role'],
      });

      if (!user) {
        return next(new Error('User account not found'));
      }

      socket.user = user;
      next();
    } catch (_) {
      return next(new Error('Invalid or expired socket credentials'));
    }
  });

  customerNs.on('connection', (socket) => {
    socket.join(`user:${socket.user.id}`);

    socket.on('join-order', async (orderId) => {
      try {
        if (!orderId || typeof orderId !== 'string') return;
        const owned = await Order.findOne({
          where: { id: orderId, userId: socket.user.id },
          attributes: ['id'],
        });
        if (owned) {
          socket.join(`order:${owned.id}`);
        }
      } catch (_) {}
    });

    socket.on('leave-order', (orderId) => {
      if (orderId && typeof orderId === 'string') {
        socket.leave(`order:${orderId}`);
      }
    });
  });

  // Public read-only namespace for real-time offers (logged-in users & guests)
  io.of('/offers');

  return io;
};

/**
 * Emit a real-time event to all connected authenticated staff/admin clients.
 */
const emitNewOrder = (order) => {
  if (!ioInstance) {
    console.warn('[admin.socket] emitNewOrder called before Socket.io was initialized');
    return;
  }
  ioInstance.emit('new-order', order);
  ioInstance.emit('newOrderNotification', order);
};

const emitOrderStatusUpdate = (order) => {
  if (!ioInstance) return;
  ioInstance.emit('order-status-updated', order);

  // Also notify the order owner in real time on /customer namespace
  if (order) {
    const customerNs = ioInstance.of('/customer');
    if (order.userId) {
      customerNs.to(`user:${order.userId}`).emit('order-status-updated', order);
    }
    if (order.id) {
      customerNs.to(`order:${order.id}`).emit('order-status-updated', order);
    }
  }
};

/**
 * Broadcast newly created live offer to all connected visitors (logged-in & guests).
 */
const emitNewOffer = (offer) => {
  if (!ioInstance || !offer) return;
  ioInstance.of('/offers').emit('new-offer', offer);
};

/**
 * Broadcast offer updates/removals so all visitors refresh live offer lists immediately.
 */
const emitOffersUpdated = (payload = {}) => {
  if (!ioInstance) return;
  ioInstance.of('/offers').emit('offers-updated', payload);
};

/**
 * Notify a logged-in customer on /customer namespace when their event booking updates.
 */
const emitEventBookingUpdated = (booking) => {
  if (!ioInstance || !booking || !booking.userId) return;
  ioInstance.of('/customer').to(`user:${booking.userId}`).emit('event-booking-updated', booking);
};

/**
 * Emit newly created event booking to connected admin/manager/staff clients on root namespace.
 */
const emitNewEventBooking = (booking) => {
  if (!ioInstance || !booking) return;
  ioInstance.emit('new-event-booking', booking);
};

const getIo = () => ioInstance;

module.exports = {
  initAdminSocket,
  emitNewOrder,
  emitOrderStatusUpdate,
  emitNewOffer,
  emitOffersUpdated,
  emitEventBookingUpdated,
  emitNewEventBooking,
  getIo,
};
