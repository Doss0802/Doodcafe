const { validationResult } = require('express-validator');
const { Op } = require('sequelize');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const ApiResponse = require('../utils/ApiResponse');
const AppError = require('../utils/AppError');
const {
  TEN_DAYS_MS,
  generateAccessToken,
  generateRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
} = require('../utils/generateToken');

// @desc   Register a new user
// @route  POST /api/v1/auth/register
// @access Public
const register = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Validation failed',
        errors: errors.array().map((e) => e.msg),
      });
    }

    const { name, username, email, password, phone } = req.body;
    const cleanUsername = username ? String(username).trim().toLowerCase() : null;
    const cleanEmail = email ? String(email).trim().toLowerCase() : null;

    if (cleanUsername) {
      const existingUsername = await User.findOne({ where: { username: cleanUsername } });
      if (existingUsername) {
        return ApiResponse.error(res, {
          statusCode: 409,
          message: 'Username is already taken',
        });
      }
    }

    if (cleanEmail) {
      const existingUser = await User.findOne({ where: { email: cleanEmail } });
      if (existingUser) {
        return ApiResponse.error(res, {
          statusCode: 409,
          message: 'Email address is already registered',
        });
      }
    }

    // Convert old MongoDB hash triggers to use strict bcrypt.hash(password, 10)
    const hashedPassword = await bcrypt.hash(password, 10);

    // Initialization workflow: Only auto-grant 'admin' if zero admins exist AND email matches ADMIN_EMAIL
    const adminCount = await User.count({ where: { role: 'admin' } });
    const configuredAdminEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const isDesignatedAdmin = Boolean(configuredAdminEmail && cleanEmail && cleanEmail === configuredAdminEmail);
    const assignedRole = adminCount === 0 && isDesignatedAdmin ? 'admin' : 'customer';

    // Create user cleanly via Sequelize
    const newUser = await User.create({
      name,
      username: cleanUsername,
      email: cleanEmail,
      password: hashedPassword,
      role: 'customer',
    });
    if (phone) {
      newUser.phone = phone;
    }
    if (assignedRole === 'admin') {
      newUser.role = 'admin';
    }

    const sessionExpiresAt = Date.now() + TEN_DAYS_MS;
    const accessToken  = generateAccessToken(newUser);
    const refreshToken = generateRefreshToken(newUser, newUser.tokenVersion, newUser.role, {
      sessionExpiresAt,
      expiresIn: '10d',
    });

    newUser.refreshToken = refreshToken;
    await newUser.save();

    setRefreshCookie(res, refreshToken, TEN_DAYS_MS);

    return ApiResponse.success(res, {
      statusCode: 201,
      message: 'Registration successful',
      data: {
        accessToken,
        refreshToken,
        user: {
          id: newUser.id,
          name: newUser.name,
          username: newUser.username || null,
          email: newUser.email,
          phone: newUser.phone || null,
          role: newUser.role,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc   Login user with lockout protection
// @route  POST /api/v1/auth/login
// @access Public
const login = async (req, res, next) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Validation failed',
        errors: errors.array().map((e) => e.msg),
      });
    }

    const { email, identifier, password } = req.body;
    const loginId = String(identifier || email || '').trim().toLowerCase();

    const user = await User.findOne({
      where: {
        [Op.or]: [{ email: loginId }, { username: loginId }],
      },
      attributes: ['id', 'name', 'email', 'username', 'phone', 'password', 'role'],
    });
    if (!user) {
      return ApiResponse.error(res, {
        statusCode: 401,
        message: 'Invalid email/username or password',
      });
    }

    // Check account lockout
    if (user.isLocked) {
      const remainingMinutes = Math.ceil((new Date(user.lockUntil).getTime() - Date.now()) / 60000);
      return ApiResponse.error(res, {
        statusCode: 423, // Locked
        message: `Account is temporarily locked due to multiple failed login attempts. Try again in ${remainingMinutes} minute(s).`,
      });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      await user.incFailedLogin();
      return ApiResponse.error(res, {
        statusCode: 401,
        message: 'Invalid email or password',
      });
    }

    // Reset failed login count on success
    if (user.failedLoginAttempts > 0) {
      await user.resetFailedLogin();
    }

    const sessionExpiresAt = Date.now() + TEN_DAYS_MS;
    const accessToken  = generateAccessToken(user);
    const refreshToken = generateRefreshToken(user, user.tokenVersion, user.role, {
      sessionExpiresAt,
      expiresIn: '10d',
    });

    user.refreshToken = refreshToken;
    await user.save();

    setRefreshCookie(res, refreshToken, TEN_DAYS_MS);

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Login successful',
      data: {
        accessToken,
        refreshToken,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          username: user.username || null,
          phone: user.phone || null,
          role: user.role,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc   Refresh access token with token versioning
// @route  POST /api/v1/auth/refresh
// @access Public (Requires refresh cookie)
const refreshToken = async (req, res, next) => {
  try {
    const token = req.cookies?.refreshToken || req.body?.refreshToken;
    if (!token) {
      return ApiResponse.error(res, {
        statusCode: 401,
        message: 'No refresh token provided',
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET);
    const user = await User.findByPk(decoded.id);

    // Multi-device safe: validate user & tokenVersion (only logoutAllDevices / user deletion revokes)
    if (!user || (decoded.tokenVersion !== undefined && decoded.tokenVersion !== user.tokenVersion)) {
      clearRefreshCookie(res);
      return ApiResponse.error(res, {
        statusCode: 403,
        message: 'Invalid or revoked refresh token',
      });
    }

    // 10-day sliding inactivity check
    const sessionExpiresAt = decoded.sessionExpiresAt || (decoded.exp ? decoded.exp * 1000 : Date.now());
    if (sessionExpiresAt <= Date.now()) {
      clearRefreshCookie(res);
      return ApiResponse.error(res, {
        statusCode: 403,
        message: 'Session expired after 10 days of inactivity. Please log in again.',
      });
    }

    const nextExpiresAt = Date.now() + TEN_DAYS_MS;
    const newAccessToken  = generateAccessToken(user);
    const newRefreshToken = generateRefreshToken(user, user.tokenVersion, user.role, {
      sessionExpiresAt: nextExpiresAt,
      expiresIn: '10d',
    });

    user.refreshToken = newRefreshToken;
    await user.save();

    setRefreshCookie(res, newRefreshToken, TEN_DAYS_MS);

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Token refreshed',
      data: { accessToken: newAccessToken, refreshToken: newRefreshToken },
    });
  } catch (error) {
    clearRefreshCookie(res);
    if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
      return ApiResponse.error(res, {
        statusCode: 403,
        message: 'Expired or invalid refresh token',
      });
    }
    next(error);
  }
};

// @desc   Logout current device
// @route  POST /api/v1/auth/logout
// @access Private
const logout = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?._id;
    if (userId) {
      const user = await User.findByPk(userId);
      if (user) {
        user.refreshToken = null;
        await user.save();
      }
    }
    clearRefreshCookie(res);
    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Logged out successfully',
    });
  } catch (error) {
    next(error);
  }
};

// @desc   Logout all devices (increments tokenVersion)
// @route  POST /api/v1/auth/logout-all
// @access Private
const logoutAllDevices = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?._id;
    if (userId) {
      const user = await User.findByPk(userId);
      if (user) {
        user.tokenVersion = (user.tokenVersion || 0) + 1;
        user.refreshToken = null;
        await user.save();
      }
    }
    clearRefreshCookie(res);
    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Logged out from all devices successfully',
    });
  } catch (error) {
    next(error);
  }
};

// @desc   Get authenticated user profile
// @route  GET /api/v1/auth/me
// @access Private
const getMe = async (req, res, next) => {
  try {
    const userId = req.user?.id || req.user?._id;
    const user = await User.findByPk(userId, {
      attributes: ['id', 'name', 'email', 'username', 'phone', 'role', 'tokenVersion'],
    });
    if (!user) {
      return ApiResponse.error(res, { statusCode: 404, message: 'User not found.' });
    }

    // Slide the 10-day inactivity window forward when the user opens/uses the app
    const nextExpiresAt = Date.now() + TEN_DAYS_MS;
    const freshRefreshToken = generateRefreshToken(user, user.tokenVersion, user.role, {
      sessionExpiresAt: nextExpiresAt,
      expiresIn: '10d',
    });
    setRefreshCookie(res, freshRefreshToken, TEN_DAYS_MS);

    return ApiResponse.success(res, {
      statusCode: 200,
      data: {
        refreshToken: freshRefreshToken,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          username: user.username || null,
          phone: user.phone ?? null,
          role: user.role || 'customer',
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  login,
  refreshToken,
  logout,
  logoutAllDevices,
  getMe,
};
