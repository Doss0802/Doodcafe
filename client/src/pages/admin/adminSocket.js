import { io } from 'socket.io-client';

let socket = null;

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

export const connectAdminSocket = ({ onNewOrder, onStatusUpdate, onConnectChange } = {}) => {
  const SERVER_URL = getSocketServerUrl();
  const token = localStorage.getItem('accessToken');

  if (!socket) {
    socket = io(SERVER_URL, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
      withCredentials: true,
      auth: { token },
    });
  } else if (token && socket.auth) {
    socket.auth.token = token;
    if (!socket.connected) {
      socket.connect();
    }
  }

  const handleConnect = () => {
    socket.emit('join-admin');
    if (onConnectChange) onConnectChange(true);
  };

  const handleDisconnect = () => {
    if (onConnectChange) onConnectChange(false);
  };

  const handleConnectError = () => {
    if (onConnectChange) onConnectChange(false);
  };

  const handleNewOrder = (order) => {
    if (onNewOrder) onNewOrder(order);
  };

  const handleStatusUpdate = (order) => {
    if (onStatusUpdate) onStatusUpdate(order);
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
  };
};

export const disconnectAdminSocket = () => {
  if (socket) {
    socket.emit('leave-admin');
    socket.disconnect();
    socket = null;
  }
};