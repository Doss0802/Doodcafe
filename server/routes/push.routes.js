const express = require('express');
const jwt = require('jsonwebtoken');
const PushSubscription = require('../models/PushSubscription');
const User = require('../models/User');
const { getPublicKey } = require('../services/push');
const ApiResponse = require('../utils/ApiResponse');

const router = express.Router();

/**
 * Optional user authentication middleware.
 * Attaches req.user if a valid Bearer token is provided; otherwise proceeds as guest.
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
      const user = await User.findByPk(decoded.id, {
        attributes: { exclude: ['passwordHash', 'refreshToken'] },
      });
      if (user) {
        req.user = user;
      }
    }
  } catch (err) {
    // If client sent an expired access token, return 401 so axiosInstance refreshes and retries with real userId
    if (err?.name === 'TokenExpiredError') {
      return ApiResponse.error(res, {
        statusCode: 401,
        message: 'Access token expired',
      });
    }
    // Guest or non-expired invalid token; proceed gracefully
  }
  next();
};

/**
 * @route GET /api/v1/push/public-key
 * @desc Get VAPID public key for Web Push subscription
 * @access Public
 */
router.get('/public-key', (req, res) => {
  const publicKey = getPublicKey();
  return ApiResponse.success(res, {
    statusCode: 200,
    message: 'Push public key retrieved',
    data: { publicKey },
  });
});

/**
 * @route POST /api/v1/push/subscribe
 * @desc Register or update Web Push subscription
 * @access Public (with optional auth to link to user and role)
 */
router.post('/subscribe', optionalAuth, async (req, res, next) => {
  try {
    const { subscription, endpoint: rawEndpoint, keys: rawKeys, role: bodyRole, orderId } = req.body;

    const endpoint = subscription?.endpoint || rawEndpoint;
    const keys = subscription?.keys || rawKeys;
    const p256dh = keys?.p256dh;
    const auth = keys?.auth;

    if (!endpoint || !p256dh || !auth) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Invalid subscription payload: endpoint, p256dh, and auth keys are required.',
      });
    }

    const userId = req.user ? req.user.id : null;
    const resolvedRole = req.user?.role || bodyRole || 'customer';
    const userAgent = req.headers['user-agent'] || null;

    const [record, created] = await PushSubscription.findOrCreate({
      where: { endpoint },
      defaults: {
        userId,
        role: resolvedRole,
        endpoint,
        p256dh,
        auth,
        userAgent,
        orderId: orderId ? String(orderId) : null,
      },
    });

    if (!created) {
      const userChanged = Boolean(userId && record.userId && record.userId !== userId);
      record.userId = userId || record.userId;
      record.role = resolvedRole || record.role;
      record.p256dh = p256dh;
      record.auth = auth;
      record.userAgent = userAgent || record.userAgent;
      if (orderId) {
        record.orderId = String(orderId);
      } else if (userChanged) {
        record.orderId = null;
      }
      await record.save();
    }

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Push subscription registered successfully',
      data: {
        id: record.id,
        role: record.role,
        isNew: created,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * @route POST /api/v1/push/unsubscribe
 * @desc Delete Web Push subscription by endpoint
 * @access Public
 */
router.post('/unsubscribe', async (req, res, next) => {
  try {
    const { endpoint } = req.body;

    if (!endpoint) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Endpoint is required to unsubscribe.',
      });
    }

    await PushSubscription.destroy({ where: { endpoint } });

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Push subscription removed successfully',
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
