import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChefHat, ShoppingBag, X } from 'lucide-react';
import axiosInstance from '../api/axiosInstance';
import useAuthStore from '../store/authStore';
import useOrderBell from '../hooks/useOrderBell';
import { isNotificationStatus } from '../config/notificationConfig';

const STAFF_ROLES = new Set(['admin', 'manager', 'staff']);
const COMPLETED_AUTO_HIDE_MS = 15000;

function getOrderId(order) {
  return String(order?.id || order?._id || order?.orderId || '');
}

function getOrderNumber(order) {
  if (!order) return '';
  return order.orderNumber || order.billNumber || String(getOrderId(order)).slice(0, 8);
}

/**
 * Global floating live order tracker pill for authenticated customers.
 * Shows silent updates for 'preparing' and 'ready', and celebratory
 * completion pill on 'delivered' / 'handed_over' / 'completed' (with
 * cous_notifi.mp3 played once via useOrderBell).
 */
export default function FloatingOrderTracker() {
  const location = useLocation();
  const navigate = useNavigate();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const userRole = useAuthStore((s) => s.user?.role);

  const isHiddenRoute =
    location.pathname.startsWith('/admin') || location.pathname.startsWith('/staff');
  const isEligible = Boolean(
    isAuthenticated && !STAFF_ROLES.has(String(userRole || '').toLowerCase()) && !isHiddenRoute
  );

  const [orders, setOrders] = useState([]);
  const [dismissedKey, setDismissedKey] = useState(null);
  const [recentCompletedId, setRecentCompletedId] = useState(null);
  const completedTimerRef = useRef(null);

  const clearCompletedTimer = useCallback(() => {
    if (completedTimerRef.current) {
      clearTimeout(completedTimerRef.current);
      completedTimerRef.current = null;
    }
  }, []);

  const markCompletedBanner = useCallback(
    (orderId) => {
      if (!orderId) return;
      clearCompletedTimer();
      setRecentCompletedId(String(orderId));
      completedTimerRef.current = setTimeout(() => {
        setRecentCompletedId((curr) => (curr === String(orderId) ? null : curr));
      }, COMPLETED_AUTO_HIDE_MS);
    },
    [clearCompletedTimer]
  );

  const fetchRecentOrders = useCallback(async () => {
    if (!isEligible) return;
    try {
      const res = await axiosInstance.get('/orders/my-orders?limit=5');
      const list = Array.isArray(res?.data?.data) ? res.data.data : [];
      setOrders(list);
    } catch {
      // Non-fatal: real-time socket updates still apply
    }
  }, [isEligible]);

  useEffect(() => {
    if (!isEligible) {
      setOrders([]);
      setRecentCompletedId(null);
      clearCompletedTimer();
      return;
    }
    fetchRecentOrders();
  }, [isEligible, fetchRecentOrders, clearCompletedTimer]);

  useEffect(() => () => clearCompletedTimer(), [clearCompletedTimer]);

  const handleOrderUpdate = useCallback(
    (updatedOrder) => {
      if (!updatedOrder) return;
      const targetId = getOrderId(updatedOrder);
      if (!targetId) return;

      const nextStatus = String(updatedOrder.status || '').toLowerCase();
      if (isNotificationStatus(nextStatus)) {
        markCompletedBanner(targetId);
      }

      setOrders((prev) => {
        const exists = prev.some((o) => getOrderId(o) === targetId);
        if (exists) {
          return prev.map((o) => (getOrderId(o) === targetId ? { ...o, ...updatedOrder } : o));
        }
        return [updatedOrder, ...prev].slice(0, 5);
      });
    },
    [markCompletedBanner]
  );

  useOrderBell(isEligible ? orders : null, {
    onOrderUpdate: handleOrderUpdate,
  });

  useEffect(() => {
    if (!isEligible) return;
    const handlePushEvent = (e) => {
      const detail = e?.detail;
      if (!detail) return;
      if (detail.orderId && (detail.kind === 'order_completed' || detail.kind === 'completed')) {
        markCompletedBanner(detail.orderId);
      }
      fetchRecentOrders();
    };
    window.addEventListener('doodcafe_push_event', handlePushEvent);
    return () => window.removeEventListener('doodcafe_push_event', handlePushEvent);
  }, [isEligible, fetchRecentOrders, markCompletedBanner]);

  const activeOrder = useMemo(() => {
    if (!isEligible || orders.length === 0) return null;

    const inProgress = orders.find((o) => {
      const s = String(o?.status || '').toLowerCase();
      return s === 'preparing' || s === 'ready';
    });
    if (inProgress) return inProgress;

    if (recentCompletedId) {
      const completed = orders.find(
        (o) => getOrderId(o) === recentCompletedId && isNotificationStatus(o?.status)
      );
      if (completed) return completed;
    }

    return null;
  }, [isEligible, orders, recentCompletedId]);

  if (!activeOrder) return null;

  const orderId = getOrderId(activeOrder);
  const status = String(activeOrder.status || '').toLowerCase();
  const stageKey = `${orderId}_${status}`;
  if (dismissedKey === stageKey) return null;

  const orderNumber = getOrderNumber(activeOrder);
  const isCompleted = isNotificationStatus(status);
  const isReady = status === 'ready';

  const label = isCompleted
    ? `Order #${orderNumber} Completed!`
    : isReady
      ? `Order #${orderNumber} Ready for Pickup`
      : `Preparing Order #${orderNumber}`;

  const Icon = isCompleted ? Bell : isReady ? ShoppingBag : ChefHat;

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={() => navigate('/orders')}
      className={`fixed bottom-24 right-4 z-40 flex items-center gap-2.5 max-w-[calc(100vw-2rem)] pl-3.5 pr-2 py-2.5 rounded-full cursor-pointer select-none shadow-xl transition-all duration-300 hover:scale-[1.02] active:scale-[0.98] border ${
        isCompleted
          ? 'bg-gradient-to-r from-[#2C1E16] to-[#1B3B2B] text-[#FAF6F0] border-[#10B981]/60'
          : 'bg-[#2C1E16] text-[#FAF6F0] border-[#D4A017]/60'
      }`}
    >
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span
          className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
            isCompleted ? 'bg-[#10B981]' : 'bg-[#D4A017]'
          }`}
        />
        <span
          className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
            isCompleted ? 'bg-[#10B981]' : 'bg-[#D4A017]'
          }`}
        />
      </span>

      <Icon
        size={16}
        className={`shrink-0 ${isCompleted ? 'text-[#34D399]' : 'text-[#D4A017]'}`}
      />

      <span className="text-xs sm:text-sm font-semibold tracking-wide truncate">
        {label}
      </span>

      <button
        type="button"
        aria-label="Dismiss live order tracker"
        onClick={(e) => {
          e.stopPropagation();
          setDismissedKey(stageKey);
          if (isCompleted) {
            setRecentCompletedId(null);
            clearCompletedTimer();
          }
        }}
        className="ml-0.5 p-1 rounded-full text-[#E8DDD0]/80 hover:text-white hover:bg-white/10 transition-colors shrink-0"
      >
        <X size={14} />
      </button>
    </div>
  );
}
