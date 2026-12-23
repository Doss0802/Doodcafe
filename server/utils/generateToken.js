const jwt = require('jsonwebtoken');

// Guard: Fail fast if JWT secrets are not configured — never allow a known fallback in production
if (!process.env.JWT_ACCESS_SECRET) {
  throw new Error('FATAL: JWT_ACCESS_SECRET is not set in environment variables.');
}
if (!process.env.JWT_REFRESH_SECRET) {
  throw new Error('FATAL: JWT_REFRESH_SECRET is not set in environment variables.');
}

/**
 * Generate Access Token with short lifetime and token versioning payload
 */
const generateAccessToken = (user, tokenVersion = 0, role = 'customer') => {
  let payload;
  if (user && typeof user === 'object' && !Array.isArray(user)) {
    payload = {
      id: user.id,
      role: user.role || 'customer',
      tokenVersion: user.tokenVersion !== undefined ? user.tokenVersion : tokenVersion,
    };
  } else {
    payload = { id: user, role, tokenVersion };
  }

  return jwt.sign(
    payload,
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: process.env.JWT_ACCESS_EXPIRES || '15m' }
  );
};

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Generate Refresh Token with strict 7-day lifetime (or remaining lifetime from sessionExpiresAt)
 */
const generateRefreshToken = (user, tokenVersion = 0, role = 'customer', options = {}) => {
  const sessionExpiresAt = options.sessionExpiresAt || (Date.now() + SEVEN_DAYS_MS);
  let payload;
  if (user && typeof user === 'object' && !Array.isArray(user)) {
    payload = {
      id: user.id,
      role: user.role || 'customer',
      tokenVersion: user.tokenVersion !== undefined ? user.tokenVersion : tokenVersion,
      sessionExpiresAt,
    };
  } else {
    payload = { id: user, role, tokenVersion, sessionExpiresAt };
  }

  return jwt.sign(
    payload,
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: options.expiresIn || process.env.JWT_REFRESH_EXPIRES || '7d' }
  );
};

/**
 * Set Refresh Token in secure HttpOnly cookie (cross-site compatible on Render)
 */
const setRefreshCookie = (res, token, maxAge = SEVEN_DAYS_MS) => {
  const isProduction = process.env.NODE_ENV === 'production';
  const cookieDomain = process.env.COOKIE_DOMAIN ? process.env.COOKIE_DOMAIN.trim() : '';
  res.cookie('refreshToken', token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/',
    ...(cookieDomain ? { domain: cookieDomain } : {}),
    maxAge: Math.max(0, maxAge),
  });
};

/**
 * Clear Refresh Cookie on Logout
 */
const clearRefreshCookie = (res) => {
  const isProduction = process.env.NODE_ENV === 'production';
  const cookieDomain = process.env.COOKIE_DOMAIN ? process.env.COOKIE_DOMAIN.trim() : '';
  res.clearCookie('refreshToken', {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/',
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  });
};

module.exports = {
  SEVEN_DAYS_MS,
  generateAccessToken,
  generateRefreshToken,
  setRefreshCookie,
  clearRefreshCookie,
};
