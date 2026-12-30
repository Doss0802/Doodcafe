import axios from 'axios';

// In development: falls back to local server. In production: uses VITE_API_URL or same-origin '/api'
const rawApiUrl = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '' : 'http://localhost:5000');
const cleanBase = rawApiUrl.replace(/\/+$/, '').replace(/\/api(\/v1)?\/?$/, '');
const API_URL = cleanBase ? `${cleanBase}/api` : '/api';

const axiosInstance = axios.create({
  baseURL: API_URL,
  withCredentials: true, // send httpOnly refresh cookie
  timeout: 15000,
});

// Attach access token to every request
axiosInstance.interceptors.request.use(
  (config) => {
    // Strip duplicate /api or /api/v1 prefix if caller passes it while baseURL already includes /api
    if (config.url) {
      if (config.url.startsWith('/api/v1/')) {
        config.url = config.url.replace(/^\/api\/v1/, '/v1');
      } else if (config.url.startsWith('/api/')) {
        config.url = config.url.replace(/^\/api/, '');
      }
    }
    const token = localStorage.getItem('accessToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Auto-refresh logic on 401
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

axiosInstance.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    // Do not attempt token refresh for public authentication endpoints
    if (
      originalRequest.url?.includes('/auth/login') ||
      originalRequest.url?.includes('/auth/register') ||
      originalRequest.url?.includes('/auth/refresh')
    ) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return axiosInstance(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const storedRefresh =
          typeof localStorage !== 'undefined' ? localStorage.getItem('refreshToken') : null;
        const { data } = await axios.post(
          `${API_URL}/auth/refresh`,
          storedRefresh ? { refreshToken: storedRefresh } : {},
          { withCredentials: true }
        );
        const newToken = data.accessToken || data.data?.accessToken;
        const newRefresh = data.refreshToken || data.data?.refreshToken;
        localStorage.setItem('accessToken', newToken);
        if (newRefresh) {
          localStorage.setItem('refreshToken', newRefresh);
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('doodcafe:token-refreshed', { detail: newToken }));
        }
        processQueue(null, newToken);
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return axiosInstance(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        const refreshStatus = refreshError?.response?.status;
        // Only force-logout on explicit 401/403 from /auth/refresh — never on transient 502/503/504 or network timeouts
        if (refreshStatus === 401 || refreshStatus === 403) {
          try {
            if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window) {
              const reg = await navigator.serviceWorker.getRegistration('/');
              const sub = reg ? await reg.pushManager.getSubscription() : null;
              if (sub?.endpoint) {
                await axios.post(`${API_URL}/push/unsubscribe`, { endpoint: sub.endpoint }).catch(() => {});
                await sub.unsubscribe().catch(() => {});
              }
            }
          } catch (_) {}
          localStorage.removeItem('accessToken');
          localStorage.removeItem('refreshToken');
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('doodcafe:auth-expired'));
          }
          // Trigger clean SPA navigation (no full-page reload) when user was on a protected operation,
          // and never redirect if already on /login so ServerWakeupLoader is not re-triggered.
          if (
            typeof window !== 'undefined' &&
            window.location.pathname !== '/login' &&
            (originalRequest.url?.includes('/orders') ||
              originalRequest.url?.includes('/admin') ||
              originalRequest.url?.includes('/auth/me'))
          ) {
            window.dispatchEvent(
              new CustomEvent('doodcafe:auth-redirect', { detail: { to: '/login' } })
            );
          }
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default axiosInstance;
