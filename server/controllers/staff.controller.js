const { Op, fn, col, literal } = require('sequelize');
const Order = require('../models/Order');
const User = require('../models/User');
const ApiResponse = require('../utils/ApiResponse');
const { emitOrderStatusUpdate } = require('../admin/admin.socket');
const { notifyCustomerOrderCompleted, notifyCustomerOrderProgress } = require('../services/push');

const ACTIVE_STATUSES = ['pending', 'confirmed', 'preparing', 'ready'];
const COMPLETED_STATUSES = ['delivered', 'handed_over'];
const HISTORY_ALLOWED_TYPES = ['takeaway', 'dine-in', 'delivery'];
const HISTORY_ALLOWED_STATUSES = ['all', 'open', 'completed', 'cancelled'];
const MAX_HISTORY_DAYS = 92;

/**
 * Helper to compute start & end of day in Asia/Kolkata timezone
 */
const getKolkataDayBounds = (dateStr) => {
  let targetDate = dateStr;
  if (!targetDate) {
    const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
    targetDate = formatter.format(new Date()); // YYYY-MM-DD
  }
  const startOfDay = new Date(`${targetDate}T00:00:00+05:30`);
  const endOfDay = new Date(`${targetDate}T23:59:59.999+05:30`);
  return { startOfDay, endOfDay, dateStr: targetDate };
};

const escapeLike = (str) => String(str || '').replace(/[\\%_]/g, '\\$&');

const isValidIstDateStr = (str) => {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

const validateHistoryParams = (query = {}) => {
  const type = typeof query.type === 'string' ? query.type.trim() : '';
  if (!HISTORY_ALLOWED_TYPES.includes(type)) {
    return { error: 'Query param "type" is required and must be takeaway, dine-in, or delivery.' };
  }

  const todayStr = getKolkataDayBounds().dateStr;
  const from = query.from ? String(query.from).trim() : todayStr;
  const to = query.to ? String(query.to).trim() : todayStr;

  if (!isValidIstDateStr(from) || !isValidIstDateStr(to)) {
    return { error: 'Invalid date format. "from" and "to" must be YYYY-MM-DD.' };
  }

  const fromMs = Date.parse(`${from}T00:00:00+05:30`);
  const toMs = Date.parse(`${to}T00:00:00+05:30`);
  if (fromMs > toMs) {
    return { error: '"from" date cannot be after "to" date.' };
  }

  const daySpan = Math.round((toMs - fromMs) / (24 * 60 * 60 * 1000)) + 1;
  if (daySpan > MAX_HISTORY_DAYS) {
    return { error: `Date range cannot exceed ${MAX_HISTORY_DAYS} days.` };
  }

  const status = query.status ? String(query.status).trim().toLowerCase() : 'all';
  if (!HISTORY_ALLOWED_STATUSES.includes(status)) {
    return { error: 'Invalid "status". Allowed: all, open, completed, cancelled.' };
  }

  const rawPage = query.page !== undefined ? Number(query.page) : 1;
  if (!Number.isInteger(rawPage) || rawPage < 1) {
    return { error: '"page" must be an integer >= 1.' };
  }

  const rawLimit = query.limit !== undefined ? Number(query.limit) : 25;
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 100) {
    return { error: '"limit" must be an integer between 1 and 100.' };
  }

  const { startOfDay } = getKolkataDayBounds(from);
  const { endOfDay } = getKolkataDayBounds(to);
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 100) : '';

  return {
    type,
    from,
    to,
    startOfDay,
    endOfDay,
    status,
    q,
    page: rawPage,
    limit: rawLimit,
  };
};

const serializeStaffOrder = (o, resolvedType) => {
  const plain = typeof o?.toJSON === 'function' ? o.toJSON() : o;
  const customerName = plain.customerName || plain.user?.name || 'Customer';
  const customerPhone = plain.customerPhone || plain.user?.phone || '';
  const billNumber = plain.billNumber || `ORD-${plain.orderNumber || String(plain.id).slice(-5)}`;
  const orderType = resolvedType || plain.orderType;

  const base = {
    id: plain.id,
    orderNumber: plain.orderNumber,
    billNumber,
    customerName,
    customerPhone,
    items: Array.isArray(plain.items) ? plain.items : [],
    specialInstructions: plain.specialInstructions || '',
    offerId: plain.offerId ?? null,
    offerTitle: plain.offerTitle ?? null,
    discountPercent: plain.discountPercent ?? null,
    discountAmount: plain.discountAmount ?? null,
    subtotal: plain.subtotal ?? null,
    taxAmount: plain.taxAmount ?? null,
    taxRate: plain.taxRate ?? null,
    totalAmount: plain.totalAmount,
    paymentMode: plain.paymentMode,
    paymentSplit: plain.paymentSplit || null,
    paymentStatus: plain.paymentStatus || (plain.paymentMode === 'cash' ? 'cod' : 'paid'),
    status: plain.status,
    handedOverAt: plain.handedOverAt || null,
    kotCount: Number(plain.kotCount) || 0,
    kotPrintedAt: plain.kotPrintedAt || null,
    createdAt: plain.createdAt,
  };

  if (orderType === 'takeaway') {
    return {
      ...base,
      locationDetails: plain.customer_location || plain.deliveryAddress || 'Dood Cafe Counter',
    };
  }

  if (orderType === 'dine-in') {
    return {
      ...base,
      tableNumber: plain.tableNumber || null,
      tableNo: plain.tableNumber || plain.tableNo || null,
      deliveryAddress: plain.deliveryAddress || null,
      customer_location: plain.customer_location || null,
    };
  }

  // Delivery order view (includes address)
  return {
    ...base,
    orderType: 'delivery',
    deliveryAddress: plain.deliveryAddress || plain.customer_location || null,
    customer_location: plain.customer_location || plain.deliveryAddress || null,
  };
};

const buildHistorySummary = (aggRows = [], role = 'staff') => {
  let totalOrders = 0;
  let completed = 0;
  let cancelled = 0;
  let open = 0;
  let completedSales = 0;

  for (const row of aggRows) {
    const cnt = Number(row.count) || 0;
    const amt = Number(row.sales) || 0;
    const st = String(row.status || '');
    totalOrders += cnt;
    if (COMPLETED_STATUSES.includes(st)) {
      completed += cnt;
      completedSales += amt;
    } else if (st === 'cancelled') {
      cancelled += cnt;
    } else if (ACTIVE_STATUSES.includes(st)) {
      open += cnt;
    }
  }

  const summary = {
    totalOrders,
    completed,
    cancelled,
    open,
  };

  if (['admin', 'manager'].includes(role)) {
    summary.sales = Number(completedSales.toFixed(2));
  }

  return summary;
};

/**
 * ─── 1. Get Staff Orders (Takeaway or Dine-in for Today) ───────────────────────
 * @route GET /api/v1/staff/orders?type=takeaway|dine-in&status=...&paymentStatus=...
 * @access Private (admin, manager, staff)
 */
const getStaffOrders = async (req, res, next) => {
  try {
    const { type = 'takeaway', status, paymentStatus, allDates } = req.query;
    const resolvedType = ['takeaway', 'dine-in'].includes(type) ? type : 'takeaway';

    const where = {
      orderType: resolvedType,
    };
    where[Op.and] = [];

    // Filter by today in Asia/Kolkata OR active orders (<24h old) unless allDates=true is explicitly requested
    if (allDates !== 'true') {
      const { startOfDay, endOfDay } = getKolkataDayBounds();
      const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      where[Op.and].push({
        [Op.or]: [
          { createdAt: { [Op.between]: [startOfDay, endOfDay] } },
          {
            status: { [Op.in]: ['pending', 'confirmed', 'preparing', 'ready'] },
            createdAt: { [Op.gte]: twentyFourHoursAgo },
          },
        ],
      });
    }

    // Status filter for takeaway
    if (resolvedType === 'takeaway' && status && status !== 'all') {
      if (status === 'handed_over') {
        where.status = 'handed_over';
      } else if (status === 'pending') {
        where.status = { [Op.ne]: 'handed_over' };
      } else {
        where.status = status;
      }
    }

    // Payment status filter & online pending/failed order exclusion
    // Online orders (paymentMode: 'upi') whose paymentStatus is pending or failed are excluded
    // from the staff/kitchen board query. Orders become visible only after paymentStatus is paid.
    // COD and Pay at Counter orders stay unaffected.
    if (paymentStatus === 'failed') {
      where.paymentStatus = 'failed';
    } else {
      where[Op.and] = where[Op.and] || [];
      where[Op.and].push({
        [Op.or]: [
          { paymentMode: { [Op.or]: [{ [Op.ne]: 'upi' }, null] } },
          {
            paymentMode: 'upi',
            paymentStatus: 'paid',
          },
        ],
      });

      if (paymentStatus && paymentStatus !== 'all') {
        where.paymentStatus = paymentStatus;
      }
    }

    const orders = await Order.findAll({
      where,
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'phone'],
        },
      ],
      order: [['createdAt', 'DESC']],
      limit: 100,
    });

    // Sanitize and format outputs specific to staff view
    const formattedOrders = orders.map((o) => serializeStaffOrder(o, resolvedType));

    return ApiResponse.success(res, {
      statusCode: 200,
      data: formattedOrders,
      meta: {
        total: formattedOrders.length,
        type: resolvedType,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ─── 2. Lookup Order by Bill Number (Exact Match, Takeaway Only) ───────────────
 * @route GET /api/v1/staff/orders/lookup/:billNumber
 * @access Private (admin, manager, staff)
 */
const lookupTakeawayOrder = async (req, res, next) => {
  try {
    const rawBill = (req.params.billNumber || '').trim();
    if (!rawBill) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Bill number is required',
      });
    }

    // Strip leading hash if customer entered #ORD-1001 or #1001
    const cleanBill = rawBill.replace(/^#/, '').trim();
    const numericPart = parseInt(cleanBill.replace(/\D/g, ''), 10);

    // Build flexible match conditions: billNumber = 'ORD-1001' or '1001' or orderNumber = 1001
    const matchConditions = [
      { billNumber: { [Op.iLike]: cleanBill } },
      { billNumber: { [Op.iLike]: `ORD-${cleanBill}` } },
    ];

    if (!isNaN(numericPart)) {
      matchConditions.push({ orderNumber: numericPart });
      matchConditions.push({ billNumber: `ORD-${numericPart}` });
    }

    const order = await Order.findOne({
      where: {
        orderType: 'takeaway',
        [Op.or]: matchConditions,
      },
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'phone'],
        },
      ],
      order: [['createdAt', 'DESC']],
    });

    if (!order) {
      return ApiResponse.error(res, {
        statusCode: 404,
        message: 'No order found for this bill number',
      });
    }

    // Block takeaway lookup/processing for unpaid online orders
    if (order.paymentMode === 'upi' && order.paymentStatus !== 'paid') {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: `Online order payment is ${order.paymentStatus || 'unverified'}. Only paid online orders can be fulfilled at counter.`,
      });
    }

    const plain = order.toJSON();
    const customerName = plain.customerName || plain.user?.name || 'Customer';
    const customerPhone = plain.customerPhone || plain.user?.phone || '';
    const billNumber = plain.billNumber || `ORD-${plain.orderNumber || String(plain.id).slice(-5)}`;

    const data = {
      id: plain.id,
      orderNumber: plain.orderNumber,
      billNumber,
      customerName,
      customerPhone,
      locationDetails: plain.customer_location || plain.deliveryAddress || 'Dood Cafe Counter',
      items: Array.isArray(plain.items) ? plain.items : [],
      specialInstructions: plain.specialInstructions || '',
      totalAmount: plain.totalAmount,
      paymentMode: plain.paymentMode,
      paymentStatus: plain.paymentStatus || (plain.paymentMode === 'cash' ? 'cod' : 'paid'),
      status: plain.status,
      handedOverAt: plain.handedOverAt,
      createdAt: plain.createdAt,
    };

    return ApiResponse.success(res, {
      statusCode: 200,
      data,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ─── 3. Mark Takeaway Order as Handed Over ─────────────────────────────────────
 * @route PATCH /api/v1/staff/orders/:id/handover
 * @access Private (admin, manager, staff)
 */
const markOrderHandedOver = async (req, res, next) => {
  try {
    const { id } = req.params;

    const order = await Order.findByPk(id, {
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'phone'],
        },
      ],
    });

    if (!order) {
      return ApiResponse.error(res, {
        statusCode: 404,
        message: 'Order not found',
      });
    }

    if (order.orderType !== 'takeaway') {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Handover is only applicable to takeaway orders',
      });
    }

    // Block handover if online order payment is pending or failed
    if (order.paymentMode === 'upi' && order.paymentStatus !== 'paid') {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Cannot hand over online order until payment is verified as paid',
      });
    }

    // Double handover check: return 409 Conflict if already handed over
    if (order.status === 'handed_over' || order.handedOverAt) {
      return ApiResponse.error(res, {
        statusCode: 409,
        message: `Order was already handed over at ${new Date(order.handedOverAt || order.updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`,
        data: {
          id: order.id,
          billNumber: order.billNumber,
          handedOverAt: order.handedOverAt,
          status: order.status,
        },
      });
    }

    const previousStatus = order.status;
    const now = new Date();
    order.status = 'handed_over';
    order.handedOverAt = now;
    order.handedOverBy = req.user?.id || null;
    await order.save();

    const plain = order.toJSON();
    const orderData = {
      ...plain,
      status: 'handed_over',
      handedOverAt: now,
    };

    // Broadcast live update across sockets
    try {
      emitOrderStatusUpdate(orderData);
      if (req.io) {
        req.io.emit('order-status-updated', orderData);
        req.io.emit('order-handed-over', orderData);
        req.io.emit('orderStatusUpdated', orderData);
      }
    } catch (sockErr) {
      // Non-fatal
    }

    try {
      notifyCustomerOrderCompleted(orderData, previousStatus);
    } catch (_) {}

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Order successfully marked as handed over',
      data: orderData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ─── 4. Mark Order as Paid ─────────────────────────────────────────────────────
 * @route PATCH /api/v1/staff/orders/:id/pay
 * @access Private (admin, manager, staff)
 */
const markOrderPaid = async (req, res, next) => {
  try {
    const { id } = req.params;

    const order = await Order.findByPk(id);
    if (!order) {
      return ApiResponse.error(res, {
        statusCode: 404,
        message: 'Order not found',
      });
    }

    if (order.paymentStatus === 'paid') {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Order is already marked as paid',
      });
    }

    if (!['pending', 'cod'].includes(order.paymentStatus)) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: `Cannot mark order with payment status "${order.paymentStatus}" as paid`,
      });
    }

    const { paymentMode, paymentSplit } = req.body || {};
    const allowedModes = ['cash', 'upi', 'card', 'split'];
    const resolvedMode = paymentMode ? String(paymentMode).toLowerCase().trim() : order.paymentMode;
    if (!allowedModes.includes(resolvedMode)) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Invalid paymentMode. Allowed: cash, upi, card, split',
      });
    }

    let resolvedSplit = null;
    if (resolvedMode === 'split') {
      const cashAmt = Number(Number(paymentSplit?.cash || 0).toFixed(2));
      const upiAmt = Number(Number(paymentSplit?.upi || 0).toFixed(2));
      const cardAmt = Number(Number(paymentSplit?.card || 0).toFixed(2));

      if (
        !Number.isFinite(cashAmt) || cashAmt < 0 ||
        !Number.isFinite(upiAmt) || upiAmt < 0 ||
        !Number.isFinite(cardAmt) || cardAmt < 0
      ) {
        return ApiResponse.error(res, {
          statusCode: 400,
          message: 'Split payment amounts must be valid non-negative numbers',
        });
      }

      const nonZeroCount = [cashAmt, upiAmt, cardAmt].filter((v) => v > 0).length;
      if (nonZeroCount < 2) {
        return ApiResponse.error(res, {
          statusCode: 400,
          message: 'Split payment requires at least 2 non-zero payment methods',
        });
      }

      const splitSum = Number((cashAmt + upiAmt + cardAmt).toFixed(2));
      const orderTotal = Number(Number(order.totalAmount || 0).toFixed(2));
      if (splitSum !== orderTotal) {
        return ApiResponse.error(res, {
          statusCode: 400,
          message: `Split total (₹${splitSum.toFixed(2)}) must equal order total (₹${orderTotal.toFixed(2)})`,
        });
      }

      resolvedSplit = {};
      if (cashAmt > 0) resolvedSplit.cash = cashAmt;
      if (upiAmt > 0) resolvedSplit.upi = upiAmt;
      if (cardAmt > 0) resolvedSplit.card = cardAmt;
    }

    order.paymentMode = resolvedMode;
    order.paymentSplit = resolvedSplit;
    order.paymentStatus = 'paid';
    await order.save();

    const plain = order.toJSON();
    const orderData = {
      ...plain,
      paymentStatus: 'paid',
    };

    // Broadcast live update across sockets
    try {
      emitOrderStatusUpdate(orderData);
      if (req.io) {
        req.io.emit('order-status-updated', orderData);
        req.io.emit('orderStatusUpdated', orderData);
      }
    } catch (sockErr) {
      // Non-fatal
    }

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Order payment status updated to Paid',
      data: orderData,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ─── 5. Update Order Status (Kitchen / Staff Moves) ───────────────────────────
 * @route PATCH /api/v1/staff/orders/:id/status
 * @access Private (admin, manager, staff)
 */
const updateStaffOrderStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const order = await Order.findByPk(id);
    if (!order) {
      return ApiResponse.error(res, {
        statusCode: 404,
        message: 'Order not found',
      });
    }

    // Block "Start Preparing" and any other status moves for unpaid or failed online orders
    if (order.paymentMode === 'upi' && order.paymentStatus !== 'paid') {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Cannot update order status: online order payment is not verified as paid',
      });
    }

    const oldStatus = order.status;
    order.status = status;
    await order.save();

    const plain = order.toJSON();
    try {
      emitOrderStatusUpdate(plain);
      if (req.io) {
        req.io.emit('order-status-updated', plain);
        req.io.emit('orderStatusUpdated', plain);
      }
    } catch (_) {
      // Non-fatal
    }

    try {
      notifyCustomerOrderCompleted(plain, oldStatus);
      notifyCustomerOrderProgress(plain, oldStatus);
    } catch (_) {}

    return ApiResponse.success(res, {
      statusCode: 200,
      message: `Order status updated to "${status}"`,
      data: plain,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ─── 6. Per-Type Order History (Paginated + Date Range + Summary) ────────────
 * @route GET /api/v1/staff/orders/history?type=takeaway|dine-in|delivery&from&to&status&q&page&limit
 * @access Private (admin, manager, staff)
 */
const getStaffOrderHistory = async (req, res, next) => {
  try {
    const parsed = validateHistoryParams(req.query);
    if (parsed.error) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: parsed.error,
      });
    }

    const { type, startOfDay, endOfDay, status, q, page, limit } = parsed;

    const baseAndConditions = [
      {
        [Op.or]: [
          { paymentMode: { [Op.or]: [{ [Op.ne]: 'upi' }, null] } },
          { paymentMode: 'upi', paymentStatus: 'paid' },
        ],
      },
    ];

    const rangeWhere = {
      orderType: type,
      createdAt: { [Op.between]: [startOfDay, endOfDay] },
      [Op.and]: baseAndConditions,
    };

    // DB aggregate summary over the whole date range (ignores q and status filters)
    const aggRows = await Order.findAll({
      where: rangeWhere,
      attributes: [
        'status',
        [fn('COUNT', col('id')), 'count'],
        [fn('COALESCE', fn('SUM', literal('CAST("totalAmount" AS NUMERIC)')), 0), 'sales'],
      ],
      group: ['status'],
      raw: true,
    });
    const summary = buildHistorySummary(aggRows, req.user?.role);

    // List query with status and search filters
    const listAndConditions = [...baseAndConditions];
    if (status === 'open') {
      listAndConditions.push({ status: { [Op.in]: ACTIVE_STATUSES } });
    } else if (status === 'completed') {
      listAndConditions.push({ status: { [Op.in]: COMPLETED_STATUSES } });
    } else if (status === 'cancelled') {
      listAndConditions.push({ status: 'cancelled' });
    }

    if (q) {
      const pattern = `%${escapeLike(q)}%`;
      listAndConditions.push({
        [Op.or]: [
          { billNumber: { [Op.iLike]: pattern } },
          { customerName: { [Op.iLike]: pattern } },
          { customerPhone: { [Op.iLike]: pattern } },
          { tableNumber: { [Op.iLike]: pattern } },
        ],
      });
    }

    const offset = (page - 1) * limit;
    const { count: total, rows } = await Order.findAndCountAll({
      where: {
        orderType: type,
        createdAt: { [Op.between]: [startOfDay, endOfDay] },
        [Op.and]: listAndConditions,
      },
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'phone'],
        },
      ],
      order: [['createdAt', 'DESC']],
      limit,
      offset,
    });

    const orders = rows.map((o) => serializeStaffOrder(o, type));

    return ApiResponse.success(res, {
      statusCode: 200,
      data: {
        orders,
        pagination: {
          page,
          limit,
          total,
          hasMore: offset + orders.length < total,
        },
        summary,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ─── 7. Increment KOT Print Counter & Broadcast Reprint State ─────────────────
 * @route  PATCH /api/v1/staff/orders/:id/kot
 */
const markOrderKotPrinted = async (req, res, next) => {
  try {
    const { id } = req.params;
    const order = await Order.findByPk(id, {
      include: [{ model: User, as: 'user', attributes: ['id', 'name', 'phone'] }],
    });

    if (!order) {
      return ApiResponse.error(res, {
        statusCode: 404,
        message: 'Order not found',
      });
    }

    const nextCount = (Number(order.kotCount) || 0) + 1;
    const printedAt = new Date();
    order.kotCount = nextCount;
    order.kotPrintedAt = printedAt;
    await order.save();

    const plain = order.toJSON();
    try {
      emitOrderStatusUpdate(plain);
    } catch (_) {}

    return ApiResponse.success(res, {
      statusCode: 200,
      message: nextCount > 1 ? `KOT reprinted (#${nextCount})` : 'KOT printed',
      data: {
        id: order.id,
        kotCount: nextCount,
        kotPrintedAt: printedAt,
        isReprint: nextCount > 1,
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getStaffOrders,
  getStaffOrderHistory,
  lookupTakeawayOrder,
  markOrderHandedOver,
  markOrderPaid,
  updateStaffOrderStatus,
  markOrderKotPrinted,
};
