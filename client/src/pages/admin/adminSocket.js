import { io } from 'socket.io-client';
import axiosInstance from '../../api/axiosInstance';

let socket = null;
let tokenListenerAttached = false;
let lastAuthRefreshAttemptAt = 0;

export const getSocketServerUrl = () => {
  if (import.meta.env.VITE_SOCKET_URL) return import.meta.env.VITE_SOCKET_URL;
  if (import.meta.env.VITE_API_URL) {
    try {
      const url = new URL(import.meta.env.VITE_API_URL);
      return url.origin;
    } catch {
      // fallback
    }
  }
  if (import.meta.env.DEV) return 'http://localhost:5000';
  return window.location.origin;
};

export const getAdminSocket = () => socket;

const ensureTokenRefreshBridge = () => {
  if (typeof window === 'undefined' || tokenListenerAttached) return;
  tokenListenerAttached = true;
  window.addEventListener('doodcafe:token-refreshed', () => {
    if (socket && !socket.connected) {
      socket.connect();
    }
  });
};

const tryRefreshExpiredSocketToken = async () => {
  const now = Date.now();
  if (now - lastAuthRefreshAttemptAt < 10000) return;
  if (typeof localStorage === 'undefined' || !localStorage.getItem('accessToken')) return;
  lastAuthRefreshAttemptAt = now;
  try {
    // Calling /auth/me lets axiosInstance refresh an expired 15m accessToken via /auth/refresh
    await axiosInstance.get('/auth/me');
    if (socket && !socket.connected) {
      socket.connect();
    }
  } catch {
    // Refresh failure is handled by axiosInstance (dispatches doodcafe:auth-expired)
  }
};

export const connectAdminSocket = ({
  onNewOrder,
  onStatusUpdate,
  onNewEventBooking,
  onConnectChange,
} = {}) => {
  const SERVER_URL = getSocketServerUrl();
  ensureTokenRefreshBridge();

  if (!socket) {
    socket = io(SERVER_URL, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 15000,
      withCredentials: true,
      // Read the latest JWT on every initial handshake and every reconnect attempt
      auth: (cb) => {
        const latestToken = typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null;
        cb({ token: latestToken });
      },
    });
  } else if (!socket.connected) {
    socket.connect();
  }

  const handleConnect = () => {
    socket.emit('join-admin');
    if (onConnectChange) onConnectChange(true);
  };

  const handleDisconnect = () => {
    if (onConnectChange) onConnectChange(false);
  };

  const handleConnectError = (err) => {
    if (onConnectChange) onConnectChange(false);
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('expired') || msg.includes('invalid') || msg.includes('authentication')) {
      tryRefreshExpiredSocketToken();
    }
  };

  const handleNewOrder = (order) => {
    if (onNewOrder) onNewOrder(order);
  };

  const handleStatusUpdate = (order) => {
    if (onStatusUpdate) onStatusUpdate(order);
  };

  const handleNewEventBooking = (booking) => {
    if (onNewEventBooking) onNewEventBooking(booking);
  };

  socket.on('connect', handleConnect);
  socket.on('disconnect', handleDisconnect);
  socket.on('connect_error', handleConnectError);

  if (onNewOrder) {
    socket.on('newOrderNotification', handleNewOrder);
    socket.on('new-order', handleNewOrder);
  }

  if (onStatusUpdate) {
    socket.on('order-status-updated', handleStatusUpdate);
  }

  if (onNewEventBooking) {
    socket.on('new-event-booking', handleNewEventBooking);
  }

  if (socket.connected) {
    socket.emit('join-admin');
    if (onConnectChange) onConnectChange(true);
  }

  return () => {
    if (!socket) return;
    socket.off('connect', handleConnect);
    socket.off('disconnect', handleDisconnect);
    socket.off('connect_error', handleConnectError);
    socket.off('newOrderNotification', handleNewOrder);
    socket.off('new-order', handleNewOrder);
    socket.off('order-status-updated', handleStatusUpdate);
    socket.off('new-event-booking', handleNewEventBooking);
  };
};

export const disconnectAdminSocket = () => {
  if (socket) {
    socket.emit('leave-admin');
    socket.disconnect();
    socket = null;
  }
};
