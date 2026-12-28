import { useState, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import toast from 'react-hot-toast';
import SoundBanner from '../components/SoundBanner';
import axiosInstance from '../api/axiosInstance';
import useAuthStore from '../store/authStore';
import { getSocketServerUrl } from '../pages/admin/adminSocket';
import {
  isNotificationStatus,
  getOrderCompletedToastMessage,
} from '../config/notificationConfig';
import {
  playCustomerNotificationSound,
  unlockAudio,
  shouldNotifyEvent,
  isAudioUnlocked,
  isAudioBlocked,
  onAudioUnlock,
  onAudioStatusChange,
  debugBellLog,
} from '../utils/soundNotification';

// ── LocalStorage Idempotency Helpers ─────────────────────────────────────────
const STORAGE_KEY = 'doodcafe_notified_orders';

const getNotifiedOrderKeys = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch (_) {
    return new Set();
  }
};

const recordOrderNotified = (order) => {
  if (!order) return;
  try {
    const set = getNotifiedOrderKeys();
    const idKey = order.id ? String(order.id) : (order._id ? String(order._id) : null);
    const numKey = order.orderNumber ? `num_${order.orderNumber}` : null;
    if (idKey) set.add(idKey);
    if (numKey) set.add(numKey);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch (_) {}
};

const isOrderNotified = (order) => {
  if (!order) return true;
  const set = getNotifiedOrderKeys();
  const idKey = order.id ? String(order.id) : (order._id ? String(order._id) : null);
  const numKey = order.orderNumber ? `num_${order.orderNumber}` : null;
  if (idKey && set.has(idKey)) return true;
  if (numKey && set.has(numKey)) return true;
  return false;
};

const getOrderKey = (order) => {
  if (!order) return '';
  return String(order.id || order._id || order.orderNumber || '');
};

/**
 * Custom hook to manage customer order completion bell notifications.
 *
 * @param {Object|Array} ordersInput - Single order object or array of orders
 * @returns {{
 *   soundBlocked: boolean,
 *   enableSound: Function,
 *   SoundBanner: Function
 * }}
 */
export function useOrderBell(ordersInput, options = {}) {
  const { orderId = null, onOrderUpdate = null } = options;
  const [soundBlocked, setSoundBlocked] = useState(
    () => !isAudioUnlocked() || isAudioBlocked()
  );
  const currentUserId = useAuthStore((s) => s.user?.id || s.user?._id || null);
  const accessToken = useAuthStore((s) => s.accessToken || null);
  const initialCompletedIdsRef = useRef(new Set());
  const seenOrderKeysRef = useRef(new Set());
  const initialSeenRef = useRef(false);
  const pendingBellOrderRef = useRef(null);
  const inFlightBellKeysRef = useRef(new Set());
  const toastedOrderKeysRef = useRef(new Set());
  const lastStatusByKeyRef = useRef(new Map());
  const progressToastKeysRef = useRef(new Set());
  const lastAuthRefreshAttemptRef = useRef(0);
  const onOrderUpdateRef = useRef(onOrderUpdate);

  useEffect(() => {
    onOrderUpdateRef.current = onOrderUpdate;
  }, [onOrderUpdate]);

  const replayPendingBell = useCallback(async () => {
    const pending = pendingBellOrderRef.current;
    if (!pending) return;

    const pendingKey = getOrderKey(pending);
    if (!pendingKey || inFlightBellKeysRef.current.has(pendingKey)) return;

    pendingBellOrderRef.current = null;
    inFlightBellKeysRef.current.add(pendingKey);
    try {
      const played = await playCustomerNotificationSound(1);
      if (played) {
        recordOrderNotified(pending);
        shouldNotifyEvent(pendingKey, 'completed');
        setSoundBlocked(false);
        debugBellLog('replayed_pending_order_completed', {
          orderId: pendingKey,
          orderNumber: pending.orderNumber || pending.billNumber,
        });
      } else {
        pendingBellOrderRef.current = pending;
        setSoundBlocked(true);
      }
    } finally {
      inFlightBellKeysRef.current.delete(pendingKey);
    }
  }, []);

  // Unlock audio via user gesture
  const enableSound = useCallback(() => {
    unlockAudio().then((ok) => {
      if (ok) {
        setSoundBlocked(false);
        replayPendingBell();
      }
    });
  }, [replayPendingBell]);

  // Stay synced when audio is unlocked or blocked anywhere (page tap, SoundBanner, SW push)
  useEffect(() => {
    setSoundBlocked(!isAudioUnlocked() || isAudioBlocked());

    const unsubscribeStatus = onAudioStatusChange(({ unlocked, blocked }) => {
      setSoundBlocked(!unlocked || blocked);
    });

    const unsubscribeUnlock = onAudioUnlock(() => {
      setSoundBlocked(false);
      replayPendingBell();
    });

    const gestureEvents = ['pointerdown', 'click', 'touchend', 'keydown'];
    const handleFirstGesture = () => {
      if (!isAudioUnlocked() || isAudioBlocked() || pendingBellOrderRef.current) {
        enableSound();
      }
    };
    gestureEvents.forEach((ev) =>
      window.addEventListener(ev, handleFirstGesture, { passive: true })
    );

    return () => {
      unsubscribeStatus();
      unsubscribeUnlock();
      gestureEvents.forEach((ev) =>
        window.removeEventListener(ev, handleFirstGesture)
      );
    };
  }, [enableSound, replayPendingBell]);

  // Silent in-app toast for intermediate order progress ('preparing' / 'ready')
  const triggerProgressToast = useCallback((order) => {
    if (!order) return;
    const status = String(order.status || '').toLowerCase();
    if (status !== 'preparing' && status !== 'ready') return;

    const orderKey = getOrderKey(order);
    if (!orderKey) return;

    const dedupeKey = `${orderKey}_${status}`;
    if (progressToastKeysRef.current.has(dedupeKey)) return;
    progressToastKeysRef.current.add(dedupeKey);

    const orderLabel =
      order.orderNumber || order.billNumber || `#${String(orderKey).slice(0, 8)}`;
    const message =
      status === 'preparing'
        ? `Order #${orderLabel} is being prepared!`
        : `Order #${orderLabel} is ready for pickup!`;

    toast(message, {
      id: `order-progress-${dedupeKey}`,
      duration: 4500,
      icon: status === 'preparing' ? '👨‍🍳' : '🍽️',
    });
  }, []);

  // Dispatch full notification sequence: playBellSound BEFORE recording notified/dedupe
  const triggerOrderNotification = useCallback(async (order) => {
    if (!order) return;

    const targetOrderId = order.id || order._id || order.orderNumber;
    const orderKey = getOrderKey(order);
    if (!orderKey) return;

    if (isOrderNotified(order) || inFlightBellKeysRef.current.has(orderKey)) {
      return;
    }

    inFlightBellKeysRef.current.add(orderKey);
    try {
      const played = await playCustomerNotificationSound(1);

      if (played) {
        pendingBellOrderRef.current = null;
        setSoundBlocked(false);
        recordOrderNotified(order);
        shouldNotifyEvent(targetOrderId, 'completed');
        debugBellLog('played_order_completed', {
          orderId: targetOrderId,
          orderNumber: order.orderNumber || order.billNumber,
          status: order.status,
        });
      } else {
        // Autoplay blocked: keep pending for replay on first unlock/gesture; do NOT mark notified yet
        pendingBellOrderRef.current = order;
        setSoundBlocked(true);
        debugBellLog('skipped_audio_blocked', {
          orderId: targetOrderId,
          orderNumber: order.orderNumber || order.billNumber,
          status: order.status,
        });
      }

      // Vibrate & toast once per order even if autoplay was blocked
      if (!toastedOrderKeysRef.current.has(orderKey)) {
        toastedOrderKeysRef.current.add(orderKey);
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([200, 100, 200]);
          }
        } catch (_) {}

        const toastMsg = getOrderCompletedToastMessage(order);
        toast.success(toastMsg, {
          duration: 6000,
          icon: '🔔',
        });
      }
    } finally {
      inFlightBellKeysRef.current.delete(orderKey);
    }
  }, []);

  // Monitor order(s) for status transition to completed
  useEffect(() => {
    if (!ordersInput) return;

    const list = Array.isArray(ordersInput) ? ordersInput : [ordersInput];
    if (list.length === 0) return;

    // First time orders are loaded:
    // Mark any orders that were ALREADY complete on page load so they never play
    if (!initialSeenRef.current) {
      list.forEach((ord) => {
        if (!ord) return;
        const key = getOrderKey(ord);
        if (key) {
          seenOrderKeysRef.current.add(key);
          lastStatusByKeyRef.current.set(key, String(ord.status || '').toLowerCase());
        }
        if (isNotificationStatus(ord.status)) {
          if (key) initialCompletedIdsRef.current.add(key);
          recordOrderNotified(ord);
          debugBellLog('skipped_completed_on_load', { orderId: key, status: ord.status });
        }
      });
      initialSeenRef.current = true;
      return;
    }

    // Subsequent updates: check for own orders newly transitioned to preparing/ready (silent) or completed (sound)
    list.forEach((ord) => {
      if (!ord) return;
      const key = getOrderKey(ord);
      if (!key) return;

      // Own orders only guard
      if (currentUserId && ord.userId && String(ord.userId) !== String(currentUserId)) {
        debugBellLog('skipped_not_own_order', { orderId: key });
        return;
      }

      const currStatus = String(ord.status || '').toLowerCase();
      const prevStatus = lastStatusByKeyRef.current.get(key);
      lastStatusByKeyRef.current.set(key, currStatus);

      // First sight of an order (e.g. MyOrders pagination or tracking navigation) already completed
      if (!seenOrderKeysRef.current.has(key)) {
        seenOrderKeysRef.current.add(key);
        if (isNotificationStatus(ord.status)) {
          initialCompletedIdsRef.current.add(key);
          recordOrderNotified(ord);
          debugBellLog('skipped_completed_on_first_sight', { orderId: key, status: ord.status });
          return;
        }
      }

      if (prevStatus && prevStatus !== currStatus && (currStatus === 'preparing' || currStatus === 'ready')) {
        triggerProgressToast(ord);
      }

      if (!isNotificationStatus(ord.status)) return;

      if (initialCompletedIdsRef.current.has(key)) {
        debugBellLog('skipped_initial_completed', { orderId: key, status: ord.status });
        return;
      }

      if (isOrderNotified(ord)) {
        debugBellLog('skipped_already_notified', { orderId: key, status: ord.status });
        return;
      }

      triggerOrderNotification(ord);
    });
  }, [ordersInput, currentUserId, triggerOrderNotification, triggerProgressToast]);

  // Real-time customer Socket.io listener (/customer namespace) with dynamic JWT auth & refresh
  useEffect(() => {
    const initialToken =
      accessToken ||
      (typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null);
    if (!initialToken) return;

    const socket = io(`${getSocketServerUrl()}/customer`, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 15000,
      withCredentials: true,
      auth: (cb) => {
        const latestToken =
          typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null;
        cb({ token: latestToken });
      },
    });

    const handleConnect = () => {
      if (orderId) {
        socket.emit('join-order', orderId);
      }
    };

    const handleConnectError = async (err) => {
      const msg = String(err?.message || '').toLowerCase();
      if (msg.includes('expired') || msg.includes('invalid') || msg.includes('authentication')) {
        const now = Date.now();
        if (now - lastAuthRefreshAttemptRef.current < 10000) return;
        lastAuthRefreshAttemptRef.current = now;
        try {
          await axiosInstance.get('/auth/me');
          const refreshedToken =
            typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null;
          socket.auth = (cb) => cb({ token: refreshedToken });
          if (!socket.connected) {
            socket.connect();
          }
        } catch {
          // Handled by axiosInstance (dispatches doodcafe:auth-expired if session expired)
        }
      }
    };

    const handleTokenRefreshed = (e) => {
      const newToken =
        e?.detail ||
        (typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null);
      socket.auth = (cb) => cb({ token: newToken });
      if (!socket.connected) {
        socket.connect();
      }
    };

    const handleStatusUpdated = (payload) => {
      if (!payload) return;
      const payloadOrderId = String(payload.id || payload._id || payload.orderId || '');
      if (orderId && payloadOrderId && payloadOrderId !== String(orderId)) {
        return;
      }
      if (currentUserId && payload.userId && String(payload.userId) !== String(currentUserId)) {
        debugBellLog('socket_skipped_not_own_order', { orderId: payloadOrderId });
        return;
      }

      debugBellLog('socket_order_status_updated', {
        orderId: payloadOrderId,
        status: payload.status,
      });

      if (onOrderUpdateRef.current) {
        onOrderUpdateRef.current(payload);
      } else if (
        isNotificationStatus(payload.status) &&
        !initialCompletedIdsRef.current.has(payloadOrderId) &&
        !isOrderNotified(payload)
      ) {
        triggerOrderNotification(payload);
      } else {
        const nextStatus = String(payload.status || '').toLowerCase();
        if (nextStatus === 'preparing' || nextStatus === 'ready') {
          triggerProgressToast(payload);
        }
      }
    };

    socket.on('connect', handleConnect);
    socket.on('connect_error', handleConnectError);
    socket.on('order-status-updated', handleStatusUpdated);
    window.addEventListener('doodcafe:token-refreshed', handleTokenRefreshed);

    return () => {
      if (orderId) {
        socket.emit('leave-order', orderId);
      }
      socket.off('connect', handleConnect);
      socket.off('connect_error', handleConnectError);
      socket.off('order-status-updated', handleStatusUpdated);
      window.removeEventListener('doodcafe:token-refreshed', handleTokenRefreshed);
      socket.disconnect();
    };
  }, [orderId, currentUserId, accessToken, triggerOrderNotification, triggerProgressToast]);

  // Convenience component renderer for the sound banner
  const BannerComponent = useCallback(() => {
    if (!soundBlocked) return null;
    return <SoundBanner onEnable={enableSound} />;
  }, [soundBlocked, enableSound]);

  return {
    soundBlocked,
    enableSound,
    SoundBanner: BannerComponent,
  };
}

export default useOrderBell;
