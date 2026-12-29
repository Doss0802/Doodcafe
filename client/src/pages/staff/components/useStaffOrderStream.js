import { useState, useEffect, useCallback, useRef } from 'react';
import axiosInstance from '../../../api/axiosInstance';
import { connectAdminSocket } from '../../admin/adminSocket';
import { STATUS_CONFIG, isVisibleStaffOrder } from './staffOrderStatus';
import toast from 'react-hot-toast';

/**
 * Custom hook to manage real-time Order Stream and Kitchen updates for Staff / Admin.
 *
 * @param {Object} options
 * @param {string} [options.role='staff'] - User role (staff, admin, manager)
 * @param {string} [options.orderFilter='all'] - Order filter (all, pending, preparing, ready)
 * @param {Function} [options.onNewOrder] - Callback when fresh order arrives
 * @param {Function} [options.onStatusUpdate] - Callback when order status changes
 */
export function useStaffOrderStream({
  _role = 'staff',
  orderFilter = 'all',
  onNewOrder,
  onStatusUpdate,
} = {}) {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [isSocketConnected, setIsSocketConnected] = useState(false);

  const onNewOrderRef = useRef(onNewOrder);
  const onStatusUpdateRef = useRef(onStatusUpdate);
  const seenOrderIdsRef = useRef(new Set());
  const initialFetchDoneRef = useRef(false);

  useEffect(() => {
    onNewOrderRef.current = onNewOrder;
  }, [onNewOrder]);

  useEffect(() => {
    onStatusUpdateRef.current = onStatusUpdate;
  }, [onStatusUpdate]);

  const applyFetchedOrders = useCallback((data) => {
    if (!Array.isArray(data)) return;

    if (!initialFetchDoneRef.current) {
      data.forEach((ord) => {
        const id = ord?.id || ord?._id;
        if (id && isVisibleStaffOrder(ord)) {
          seenOrderIdsRef.current.add(String(id));
        }
      });
      initialFetchDoneRef.current = true;
      setOrders(data);
      return;
    }

    // Detect newly arrived visible orders discovered via polling fallback
    // relying strictly on seenOrderIdsRef post-mount
    const newlyDiscovered = [];
    for (const ord of data) {
      const id = ord?.id || ord?._id;
      if (!id || !isVisibleStaffOrder(ord)) continue;
      const key = String(id);
      if (!seenOrderIdsRef.current.has(key)) {
        seenOrderIdsRef.current.add(key);
        newlyDiscovered.push(ord);
      }
    }

    setOrders(data);

    if (newlyDiscovered.length > 0 && onNewOrderRef.current) {
      newlyDiscovered.forEach((ord) => {
        onNewOrderRef.current(ord);
      });
    }
  }, []);

  // Fetch live orders from backend
  const fetchOrders = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    try {
      // First attempt: /admin/live-orders (permitted to admin, manager, staff)
      const res = await axiosInstance.get('/admin/live-orders', {
        params: { status: orderFilter !== 'all' ? orderFilter : undefined },
      });
      const data = res?.data?.data?.orders || res?.data?.data;
      applyFetchedOrders(data);
    } catch (err) {
      // Fallback: fetch takeaway, dine-in, and delivery staff orders in parallel and merge
      try {
        const results = await Promise.allSettled([
          axiosInstance.get('/staff/orders?type=takeaway&status=all'),
          axiosInstance.get('/staff/orders?type=dine-in&status=all'),
          axiosInstance.get('/staff/orders?type=delivery&status=all'),
        ]);
        const mergedMap = new Map();
        for (const r of results) {
          if (r.status === 'fulfilled') {
            const list = r.value?.data?.data;
            if (Array.isArray(list)) {
              for (const ord of list) {
                const key = String(ord?.id || ord?._id || '');
                if (key && !mergedMap.has(key)) {
                  mergedMap.set(key, ord);
                }
              }
            }
          }
        }
        const merged = Array.from(mergedMap.values()).sort(
          (a, b) => new Date(b?.createdAt || 0) - new Date(a?.createdAt || 0)
        );
        applyFetchedOrders(merged);
      } catch (_fallbackErr) {
        if (!isSilent) {
          console.error('[useStaffOrderStream] Error loading orders:', err);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [orderFilter, applyFetchedOrders]);

  // Update order status action
  const updateOrderStatus = useCallback(async (orderId, newStatus) => {
    try {
      await axiosInstance.patch(`/admin/orders/${orderId}/status`, { status: newStatus });
      const statusLabel = STATUS_CONFIG[newStatus]?.label || newStatus;
      toast.success(`Order status updated to: ${statusLabel}`);

      // Optimistically update local list
      setOrders((prev) =>
        prev.map((ord) => ((ord.id || ord._id) === orderId ? { ...ord, status: newStatus } : ord))
      );

      if (onStatusUpdateRef.current) {
        onStatusUpdateRef.current({ id: orderId, orderId, status: newStatus });
      }
    } catch (err) {
      console.error('[useStaffOrderStream] Status update failed:', err);
      const msg = err.response?.data?.message || 'Failed to update order status';
      toast.error(msg);
      throw err;
    }
  }, []);

  // Socket Connection, Event Subscription, and 10s Fallback Polling
  useEffect(() => {
    fetchOrders(false);

    const cleanupSocket = connectAdminSocket({
      onConnectChange: (connected) => {
        setIsSocketConnected(connected);
      },
      onNewOrder: (freshOrder) => {
        if (!freshOrder) return;
        const freshId = freshOrder.id || freshOrder._id;
        if (freshId && isVisibleStaffOrder(freshOrder)) {
          seenOrderIdsRef.current.add(String(freshId));
        }
        setOrders((prev) => {
          const exists = freshId && prev.some((o) => (o.id || o._id) === freshId);
          if (exists) {
            return prev.map((o) => ((o.id || o._id) === freshId ? { ...o, ...freshOrder } : o));
          }
          return [freshOrder, ...prev];
        });
        if (onNewOrderRef.current) {
          onNewOrderRef.current(freshOrder);
        }
        fetchOrders(true);
      },
      onStatusUpdate: (updatedPayload) => {
        if (!updatedPayload) return;
        const updatedId = updatedPayload.orderId || updatedPayload.id || updatedPayload._id;
        const updatedStatus = updatedPayload.status;

        setOrders((prev) =>
          prev.map((ord) =>
            (ord.id || ord._id) === updatedId
              ? { ...ord, status: updatedStatus, ...updatedPayload }
              : ord
          )
        );
        if (onStatusUpdateRef.current) {
          onStatusUpdateRef.current(updatedPayload);
        }
      },
    });

    // 10s fallback poll while visible + immediate refresh on visibility/focus/online
    const pollIfVisible = () => {
      if (!document.hidden) fetchOrders(true);
    };
    const interval = setInterval(pollIfVisible, 10000);
    const handleVisibilityChange = () => {
      if (!document.hidden) fetchOrders(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', pollIfVisible);
    window.addEventListener('online', pollIfVisible);

    return () => {
      if (typeof cleanupSocket === 'function') cleanupSocket();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', pollIfVisible);
      window.removeEventListener('online', pollIfVisible);
    };
  }, [fetchOrders]);

  return {
    orders,
    loading,
    updateOrderStatus,
    isSocketConnected,
    refetch: fetchOrders,
  };
}

// Named alias for interoperability
export const useOrderStream = useStaffOrderStream;
export default useStaffOrderStream;
