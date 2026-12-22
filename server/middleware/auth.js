const jwt = require('jsonwebtoken');
const User = require('../models/User');
const ApiResponse = require('../utils/ApiResponse');

const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    // No token provided — reject with 401
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return ApiResponse.error(res, {
        statusCode: 401,
        message: 'Authentication required. Please log in to continue.',
      });
    }

    // Token is present — verify strictly. Do NOT fall back to guest on failure;
    // return 401 so the client's refresh interceptor can attempt a token refresh.
    const token = authHeader.split(' ')[1];
    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
    } catch (e) {
      return ApiResponse.error(res, {
        statusCode: 401,
        message: 'Access token is expired or invalid. Please log in again.',
      });
    }

    const user = await User.findByPk(decoded.id, {
      attributes: { exclude: ['passwordHash', 'refreshToken'] },
    });
    if (!user) {
      return ApiResponse.error(res, {
        statusCode: 401,
        message: 'User account not found. Please log in again.',
      });
    }

    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * requireRole(...roles) — must be used AFTER protect middleware.
 * Grants access only if req.user.role is in the allowed roles list.
 * Usage: router.get('/endpoint', protect, requireRole('admin', 'manager'), handler)
 */
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return ApiResponse.error(res, {
      statusCode: 403,
      message: `Access denied. Required role: ${roles.join(' or ')}`,
    });
  }
  next();
};

/**
 * isAdmin — Admin role verification middleware guard
 * Usage: router.post('/menu-items', protect, isAdmin, handler)
 */
const isAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return ApiResponse.error(res, {
      statusCode: 403,
      message: 'Access denied. Administrator privileges required.',
    });
  }
  next();
};

/**
 * optionalAuth — Attaches req.user if a valid Bearer token is provided; otherwise proceeds as guest.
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
  } catch (_) {
    // Proceed gracefully as guest if token is absent/expired/invalid
  }
  next();
};

module.exports = { protect, requireRole, isAdmin, optionalAuth };
