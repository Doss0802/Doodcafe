const { validationResult } = require('express-validator');
const { Op } = require('sequelize');
const sequelize = require('../src/config/db');
const Order = require('../models/Order');
const MenuItem = require('../models/MenuItem');
const Category = require('../models/Category');
const ApiResponse = require('../utils/ApiResponse');
const { emitNewOrder, emitOrderStatusUpdate } = require('../admin/admin.socket');
const { notifyStaffNewOrder, notifyStaffOrderCancelled } = require('../services/push');
const { computeTotals } = require('../utils/gst');
const { resolveValidOffer } = require('../utils/offerHelper');

// @desc   Place a new order with stock & availability validation
// @route  POST /api/v1/orders
// @access Private
const placeOrder = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Validation failed',
        errors: errors.array().map((e) => e.msg),
      });
    }

    let { items, paymentMode, paymentSplit, customerName, customerPhone, specialInstructions, orderType, customer_location, deliveryAddress, coordinates, tableNumber, tableNo, idempotencyKey, offerId } = req.body;

    // Idempotency: return existing order for duplicate requests with the same key
    if (idempotencyKey && typeof idempotencyKey === 'string' && idempotencyKey.trim()) {
      const existing = await Order.findOne({ where: { idempotencyKey: idempotencyKey.trim() } });
      if (existing) {
        return ApiResponse.success(res, {
          statusCode: 200,
          message: 'Order already placed (idempotent)',
          data: existing.toJSON(),
        });
      }
    }

    // Check if online payment (UPI) is disabled
    const isOnlinePaymentEnabled = process.env.ENABLE_ONLINE_PAYMENT === 'true';
    if (paymentMode === 'upi' && !isOnlinePaymentEnabled) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Online payment (UPI) is currently disabled. Please choose Pay at Counter or Cash on Delivery.',
      });
    }

    const resolvedOrderType = ['takeaway', 'delivery', 'dine-in'].includes(orderType) ? orderType : 'takeaway';
    const DISABLED_CUSTOMER_ORDER_TYPES = ['takeaway', 'delivery'];
    const isStaffOrAdmin = ['admin', 'manager', 'staff'].includes(req.user?.role);
    if (!isStaffOrAdmin && DISABLED_CUSTOMER_ORDER_TYPES.includes(resolvedOrderType)) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: `${resolvedOrderType === 'delivery' ? 'Online Delivery' : 'Takeaway'} is coming soon. Please choose Dine-in.`,
      });
    }
    const rawTable = tableNumber || tableNo;
    const resolvedTableNumber = resolvedOrderType === 'dine-in' && rawTable ? String(rawTable).trim() : null;
    const initialStatus = 'pending';
    const allowedModes = isStaffOrAdmin ? ['cash', 'upi', 'card', 'split'] : ['cash', 'upi'];
    const resolvedPaymentMode = (paymentMode && allowedModes.includes(paymentMode)) ? paymentMode : 'cash';

    const resolvedCustomerName = customerName ? customerName.trim() : (req.user?.name || 'Customer');
    const resolvedCustomerPhone = customerPhone ? customerPhone.trim() : (req.user?.phone || '');

    // Server-enforced payment status: never trust client-sent paymentStatus
    let resolvedPaymentStatus = 'pending';
    if (['cash', 'card', 'split'].includes(resolvedPaymentMode)) {
      resolvedPaymentStatus = 'cod';
    } else if (resolvedPaymentMode === 'upi') {
      resolvedPaymentStatus = 'pending';
    }

    // Delivery Geofence: Enforce Coimbatore boundary check for delivery orders only
    if (resolvedOrderType === 'delivery') {
      const locCheck = `${deliveryAddress || ''} ${customer_location || ''}`.toLowerCase();
      if (locCheck && !locCheck.includes('coimbatore')) {
        return ApiResponse.error(res, {
          statusCode: 400,
          message: 'Delivery currently available in Coimbatore city limits only',
        });
      }
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Order must contain at least one item',
      });
    }

    const enrichedItems = [];

    for (const item of items) {
      const itemId = item.menuItemId || item.id || item._id;
      let menuItem = null;

      // Find item strictly in database
      if (itemId && typeof itemId === 'string' && itemId.trim()) {
        menuItem = await MenuItem.findByPk(itemId.trim());
      } else if (item.name && typeof item.name === 'string' && item.name.trim()) {
        menuItem = await MenuItem.findOne({
          where: { name: { [Op.iLike]: item.name.trim() } },
        });
      }

      if (!menuItem) {
        return ApiResponse.error(res, {
          statusCode: 400,
          message: `Menu item not found: ${itemId || item.name || 'Unknown item'}`,
        });
      }

      if (!menuItem.available) {
        return ApiResponse.error(res, {
          statusCode: 400,
          message: `Item "${menuItem.name}" is currently unavailable`,
        });
      }

      const qty = item.quantity && Number(item.quantity) > 0 ? parseInt(item.quantity, 10) : 1;
      if (isNaN(qty) || qty < 1 || qty > 99) {
        return ApiResponse.error(res, {
          statusCode: 400,
          message: `Invalid quantity for item "${menuItem.name}"`,
        });
      }

      // Always use server database price - never trust client-sent price or total
      const dbPrice = Number(menuItem.price);

      enrichedItems.push({
        menuItemId: menuItem.id,
        name: menuItem.name,
        price: dbPrice,
        quantity: qty,
      });
    }

    const validOffer = await resolveValidOffer(offerId, resolvedOrderType);
    const totals = computeTotals(enrichedItems, validOffer);
    const appliedOffer = validOffer && totals.discountAmount > 0 ? validOffer : null;

    const fallbackLocation = 'Coimbatore, Tamil Nadu';
    const fallbackCoords = { lat: 11.0168, lng: 76.9558 };

    // Wrap creation in a transaction for race-condition-safe orderNumber assignment
    const order = await sequelize.transaction(async (t) => {
      // Advisory transaction lock guarantees strictly serialized orderNumber allocation across concurrent requests
      try {
        await sequelize.query('SELECT pg_advisory_xact_lock(987654321);', { transaction: t });
      } catch (_) {
        // Fallback for non-postgres dialects
      }

      const [maxResult] = await sequelize.query(
        'SELECT COALESCE(MAX("orderNumber"), 1000) + 1 AS next FROM orders',
        { type: sequelize.constructor.QueryTypes.SELECT, transaction: t }
      );
      const nextOrderNumber = (maxResult && maxResult.next) ? Number(maxResult.next) : 1001;
      const billNumber = `ORD-${nextOrderNumber}`;

      return await Order.create({
        userId: req.user.id,
        items: enrichedItems,
        offerId: appliedOffer ? appliedOffer.id : null,
        offerTitle: appliedOffer ? String(appliedOffer.title || '').slice(0, 120) : null,
        discountPercent: appliedOffer ? totals.discountPercent : null,
        discountAmount: appliedOffer ? totals.discountAmount : null,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        taxRate: totals.taxRate,
        totalAmount: totals.totalAmount,
        orderType: resolvedOrderType,
        paymentMode: resolvedPaymentMode,
        paymentSplit: resolvedPaymentMode === 'split' && paymentSplit && typeof paymentSplit === 'object' ? paymentSplit : null,
        paymentStatus: resolvedPaymentStatus,
        tableNumber: resolvedTableNumber,
        customerName: resolvedCustomerName,
        customerPhone: resolvedCustomerPhone,
        customer_location: (customer_location || deliveryAddress || (resolvedOrderType === 'dine-in' ? `Dood Cafe — Dine-in${resolvedTableNumber ? ` (Table ${resolvedTableNumber})` : ''}` : fallbackLocation)).substring(0, 200),
        deliveryAddress: (deliveryAddress || customer_location || (resolvedOrderType === 'dine-in' ? `Dood Cafe — Dine-in${resolvedTableNumber ? ` (Table ${resolvedTableNumber})` : ''}` : fallbackLocation)).substring(0, 250),
        coordinates: (coordinates && typeof coordinates.lat === 'number' && typeof coordinates.lng === 'number')
          ? coordinates
          : fallbackCoords,
        specialInstructions: specialInstructions || '',
        status: initialStatus,
        orderNumber: nextOrderNumber,
        billNumber,
        idempotencyKey: (idempotencyKey && typeof idempotencyKey === 'string' && idempotencyKey.trim()) ? idempotencyKey.trim() : null,
      }, { transaction: t });
    });

    const newOrder = {
      ...order.toJSON(),
      customerName: resolvedCustomerName,
      customerPhone: resolvedCustomerPhone,
      paymentStatus: resolvedPaymentStatus,
      billNumber: order.billNumber,
      user: {
        id: req.user.id,
        name: resolvedCustomerName,
        email: req.user.email,
        phone: resolvedCustomerPhone,
      },
    };

    // Real-time live-sync: Broadcast visible new order to Admin / Staff Panel once
    if (newOrder.paymentMode !== 'upi' || newOrder.paymentStatus === 'paid') {
      try {
        emitNewOrder(newOrder);
        notifyStaffNewOrder(newOrder);
      } catch (socketErr) {
        // Socket emission / push error is non-fatal
      }
    }

    return ApiResponse.success(res, {
      statusCode: 201,
      message: 'Order placed successfully',
      data: order.toJSON(),
    });
  } catch (error) {
    // If a duplicate key race condition occurred and was caught by the unique index, return the existing order
    const idempotencyKey = req.body && req.body.idempotencyKey;
    if (idempotencyKey && (error.name === 'SequelizeUniqueConstraintError' || error.name === 'UniqueConstraintError')) {
      try {
        const existing = await Order.findOne({ where: { idempotencyKey: String(idempotencyKey).trim() } });
        if (existing) {
          return ApiResponse.success(res, {
            statusCode: 200,
            message: 'Order already placed (idempotent)',
            data: existing.toJSON(),
          });
        }
      } catch (_) {}
    }
    next(error);
  }
};

// @desc   Get authenticated user's orders
// @route  GET /api/v1/orders/my
// @access Private
const getMyOrders = async (req, res, next) => {
  try {
    const { page = 1, limit = 10 } = req.query;
    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const offset = (pageNum - 1) * limitNum;

    const { count: total, rows: orders } = await Order.findAndCountAll({
      where: { userId: req.user.id },
      order: [['createdAt', 'DESC']],
      limit: limitNum,
      offset,
    });

    // Normalize sequential order numbers for history display while preserving actual status
    const normalizedOrders = orders.map((o, idx) => {
      const plain = o.toJSON();
      const computedNumber = plain.orderNumber || (total - (offset + idx));
      return { ...plain, orderNumber: computedNumber };
    });

    return ApiResponse.success(res, {
      statusCode: 200,
      data: normalizedOrders,
      meta: {
        pagination: {
          total,
          page: pageNum,
          pages: Math.ceil(total / limitNum),
          limit: limitNum,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc   Get single order by ID
// @route  GET /api/v1/orders/:id
// @access Private
const getOrderById = async (req, res, next) => {
  try {
    const order = await Order.findOne({
      where: { id: req.params.id, userId: req.user.id },
    });

    if (!order) {
      return ApiResponse.error(res, { statusCode: 404, message: 'Order not found' });
    }

    const plain = order.toJSON();

    if (!plain.orderNumber) {
      const earlierOrdersCount = await Order.count({
        where: {
          userId: req.user.id,
          createdAt: { [Op.lt]: plain.createdAt },
        },
      });
      plain.orderNumber = earlierOrdersCount + 1;
    }

    return ApiResponse.success(res, { statusCode: 200, data: plain });
  } catch (error) {
    next(error);
  }
};

// @desc   Cancel order (only if pending/confirmed)
// @route  PATCH /api/v1/orders/:id/cancel
// @access Private
const cancelOrder = async (req, res, next) => {
  try {
    const order = await Order.findOne({
      where: { id: req.params.id, userId: req.user.id },
    });

    if (!order) {
      return ApiResponse.error(res, { statusCode: 404, message: 'Order not found' });
    }

    if (!['pending', 'confirmed'].includes(order.status)) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Order cannot be cancelled at its current status stage',
      });
    }

    order.status = 'cancelled';
    await order.save();

    const plain = order.toJSON();
    try {
      emitOrderStatusUpdate(plain);
      notifyStaffOrderCancelled(plain);
    } catch (_) {
      // Socket / push notification error is non-fatal
    }

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Order cancelled successfully',
      data: plain,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = { placeOrder, getMyOrders, getOrderById, cancelOrder };
