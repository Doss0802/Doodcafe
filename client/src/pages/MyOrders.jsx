import { useEffect, useState, useCallback } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import {
  ChevronDown, ChevronUp, ExternalLink,
  ShoppingBag, ArrowRight, UserCircle2
} from 'lucide-react';
import axiosInstance from '../api/axiosInstance';
import useOrderBell from '../hooks/useOrderBell';
import { usePushSubscription, rebindPushSubscriptionSilently } from '../hooks/usePushSubscription';
import CustomerPushBanner from '../components/CustomerPushBanner';
import { CUSTOMER_ORDER_POLL_INTERVAL_MS } from '../config/notificationConfig';

/* ── Status config ─────────────────────────────────────────── */
const STATUS_META = {
  pending:     { color: '#059669', bg: '#ECFDF5', label: 'Order Placed' },
  confirmed:   { color: '#059669', bg: '#ECFDF5', label: 'Order Placed' },
  preparing:   { color: '#F59E0B', bg: '#FFFBEB', label: 'Preparing' },
  ready:       { color: '#10B981', bg: '#ECFDF5', label: 'Ready for Pickup' },
  delivered:   { color: '#059669', bg: '#ECFDF5', label: 'Completed' },
  handed_over: { color: '#059669', bg: '#ECFDF5', label: 'Completed' },
  cancelled:   { color: '#EF4444', bg: '#FEF2F2', label: 'Cancelled' },
};

const ORDER_TYPE_ICON = { takeaway: '🛍️', delivery: '🛵' };

/* ── Single order card ──────────────────────────────────────── */
function OrderCard({ order, orderNumber }) {
  const [expanded, setExpanded] = useState(false);
  const isFailedUpi = order.paymentMode === 'upi' && order.paymentStatus === 'failed';
  const isPendingUpi = order.paymentMode === 'upi' && order.paymentStatus === 'pending';
  const meta = isFailedUpi
    ? { color: '#EF4444', bg: '#FEF2F2', label: 'Payment Failed' }
    : isPendingUpi
      ? { color: '#D97706', bg: '#FFFBEB', label: 'Payment Pending' }
      : (STATUS_META[order.status] || STATUS_META.pending);
  const num = order.orderNumber || orderNumber || 1;
  const items = Array.isArray(order.items)
    ? order.items
    : typeof order.items === 'string'
      ? (() => { try { return JSON.parse(order.items || '[]'); } catch { return []; } })()
      : [];
  const date = new Date(order.createdAt).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
  const time = new Date(order.createdAt).toLocaleTimeString('en-IN', {
    hour: '2-digit', minute: '2-digit',
  });

  return (
    <article className="mo-card" id={`order-${order._id}`}>
      {/* ── Card header ── */}
      <div
        className="mo-card-header"
        onClick={() => setExpanded((x) => !x)}
        role="button"
        aria-expanded={expanded}
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && setExpanded((x) => !x)}
      >
        <div className="mo-card-meta">
          <span className="mo-order-type-icon" title={order.orderType}>
            {ORDER_TYPE_ICON[order.orderType] || '🍽️'}
          </span>
          <div>
            <p className="mo-order-id">Order #{num}</p>
            <p className="mo-order-date">{date} · {time}</p>
          </div>
        </div>

        <div className="mo-card-right">
          <span
            className="mo-status-chip"
            style={{ color: meta.color, background: meta.bg }}
          >
            {meta.label}
          </span>
          <span className="mo-card-total">₹{order.totalAmount}</span>
          <button
            className="mo-expand-btn"
            aria-label={expanded ? 'Collapse order' : 'Expand order'}
            onClick={(e) => { e.stopPropagation(); setExpanded((x) => !x); }}
          >
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>

      {/* ── Expandable detail panel ── */}
      {expanded && (
        <div className="mo-card-detail">
          {/* Order info row */}
          <div className="mo-info-row">
            <div className="mo-info-pill">
              <span className="mo-info-label">Type</span>
              <span className="mo-info-val">{order.orderType}</span>
            </div>
            {order.estimatedTime && (
              <div className="mo-info-pill">
                <span className="mo-info-label">Est. Time</span>
                <span className="mo-info-val">{order.estimatedTime} min</span>
              </div>
            )}
          </div>

          {order.specialInstructions && (
            <p className="mo-special-note">
              💬 {order.specialInstructions}
            </p>
          )}

          {/* Compact Order Items Summary */}
          {items.length > 0 && (
            <div className="space-y-1.5 bg-stone-50 border border-stone-200/70 rounded-xl p-3 text-xs">
              {items.map((it, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 text-stone-700 font-medium">
                  <span>{it.name} × {it.quantity}</span>
                  <span className="font-semibold text-stone-900">
                    ₹{((Number(it.price) || 0) * (Number(it.quantity) || 1)).toFixed(2)}
                  </span>
                </div>
              ))}
              {Number(order.discountAmount || 0) > 0 && (
                <>
                  <div className="flex items-center justify-between gap-2 text-stone-500 font-medium pt-1 border-t border-stone-200/70">
                    <span>Menu Bill</span>
                    <span className="line-through text-stone-400">
                      ₹{(Number(order.subtotal ?? 0) + Number(order.discountAmount)).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-emerald-700 font-bold">
                    <span>Offer Discount (-{Number(order.discountPercent ?? 0)}%)</span>
                    <span>-₹{Number(order.discountAmount).toFixed(2)}</span>
                  </div>
                </>
              )}
              {order.taxAmount != null && (
                <>
                  <div className="flex items-center justify-between gap-2 text-stone-600 font-medium pt-1 border-t border-stone-200/70">
                    <span>Subtotal</span>
                    <span>₹{Number(order.subtotal ?? 0).toFixed(2)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-stone-600 font-medium">
                    <span>GST ({Number(order.taxRate ?? 5)}%)</span>
                    <span>₹{Number(order.taxAmount).toFixed(2)}</span>
                  </div>
                </>
              )}
              <div className="pt-1.5 mt-1.5 border-t border-stone-200 flex items-center justify-between font-bold text-stone-900">
                <span>Total ({(order.paymentMode || 'cash').toUpperCase()})</span>
                <span>₹{Number(order.totalAmount || 0).toFixed(2)}</span>
              </div>
            </div>
          )}

          {/* Track CTA */}
          <div className="mo-card-actions">
            <Link
              to={`/orders/${order._id}`}
              className="mo-track-btn"
              id={`track-order-${order._id}`}
            >
              <ExternalLink size={14} /> Live Track
            </Link>
          </div>
        </div>
      )}
    </article>
  );
}

/* ── Page ────────────────────────────────────────────────────── */
export default function MyOrders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [pagination, setPagination] = useState({});
  const [userInfo, setUserInfo] = useState(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const page = parseInt(searchParams.get('page') || '1');

  // Customer order completion bell notifications (Socket.io instant + 10s polling fallback)
  const { SoundBanner } = useOrderBell(orders, {
    onOrderUpdate: (updatedOrder) => {
      if (!updatedOrder) return;
      const targetId = String(updatedOrder.id || updatedOrder._id || updatedOrder.orderId || '');
      if (!targetId) return;
      setOrders((prev) =>
        prev.map((o) =>
          String(o.id || o._id) === targetId ? { ...o, ...updatedOrder } : o
        )
      );
    },
  });
  const {
    isSupported: isPushSupported,
    isIosNonStandalone,
    permission: pushPermission,
    loading: pushLoading,
    subscribe: subscribeCustomerPush,
  } = usePushSubscription('customer');

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let res;
      try {
        res = await axiosInstance.get(`/orders/my-orders?page=${page}&limit=8`);
      } catch (e) {
        res = await axiosInstance.get(`/orders/my?page=${page}&limit=8`);
      }
      const data = res.data;
      setOrders(data.data || []);
      setPagination(data.meta?.pagination || data.pagination || {});
    } catch (err) {
      if (err.response?.status === 401) {
        navigate('/login?redirect=/orders');
      } else {
        setError('Could not load your orders. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, [page, navigate]);

  useEffect(() => {
    document.title = 'My Orders — Dood Cafe';
    fetchOrders();
    // Fetch user info for the greeting header
    axiosInstance.get('/v1/users/profile')
      .then(({ data }) => setUserInfo(data.data))
      .catch(() =>
        axiosInstance.get('/auth/me')
          .then(({ data }) => {
            const u = data.data?.user || data.user;
            setUserInfo({ name: u.name, email: u.email, phone: u.phone });
          })
          .catch(() => { })
      );
  }, [fetchOrders]);

  const activeOrder = orders.find(
    (o) =>
      o &&
      !(o.paymentMode === 'upi' && o.paymentStatus !== 'paid') &&
      !['delivered', 'handed_over', 'completed', 'cancelled'].includes(o.status)
  );
  const hasActiveOrders = Boolean(activeOrder);
  const activeOrderId = activeOrder ? activeOrder.id || activeOrder._id || null : null;

  useEffect(() => {
    if (activeOrderId) {
      rebindPushSubscriptionSilently('customer', activeOrderId);
    }
  }, [activeOrderId]);

  // Poll every 10s while visible (pause when hidden) + immediate check on visibilitychange/focus/online
  useEffect(() => {
    if (!hasActiveOrders) return;

    const pollOrders = async () => {
      if (document.hidden) return;
      try {
        let res;
        try {
          res = await axiosInstance.get(`/orders/my-orders?page=${page}&limit=8`);
        } catch (_) {
          res = await axiosInstance.get(`/orders/my?page=${page}&limit=8`);
        }
        const data = res?.data;
        if (data?.data && Array.isArray(data.data)) {
          setOrders(data.data);
        }
      } catch (_) {}
    };

    const interval = setInterval(pollOrders, CUSTOMER_ORDER_POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (!document.hidden) pollOrders();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', pollOrders);
    window.addEventListener('online', pollOrders);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', pollOrders);
      window.removeEventListener('online', pollOrders);
    };
  }, [hasActiveOrders, page]);

  return (
    <main className="mo-page">
      <div className="container">
        {/* User greeting header */}
        {userInfo && (
          <div className="mo-user-greeting">
            <div className="mo-user-greeting-avatar">
              <UserCircle2 size={36} strokeWidth={1.4} />
            </div>
            <div className="mo-user-greeting-info">
              <p className="mo-user-greeting-name">Hello, {userInfo.name}!</p>
              <p className="mo-user-greeting-email">{userInfo.email}{userInfo.phone ? ` · ${userInfo.phone}` : ''}</p>
            </div>
          </div>
        )}

        {/* Header */}
        <div className="mo-page-header">
          <div className="mo-page-title-row">
            <ShoppingBag size={22} className="mo-header-icon" />
            <h1 className="page-title" style={{ margin: 0 }}>My Orders</h1>
          </div>
          <p className="mo-page-sub">Track your orders and view past receipts</p>
        </div>

        <SoundBanner />
        <CustomerPushBanner
          isSupported={isPushSupported}
          isIosNonStandalone={isIosNonStandalone}
          permission={pushPermission}
          loading={pushLoading}
          onSubscribe={() => subscribeCustomerPush('customer', activeOrderId)}
        />

        {/* Body */}
        {loading ? (
          <div className="mo-skeleton-list">
            {[1, 2, 3].map((n) => (
              <div key={n} className="mo-skeleton-card">
                <div className="mo-skel-row mo-skel-wide" />
                <div className="mo-skel-row mo-skel-med" />
                <div className="mo-skel-row mo-skel-full" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="empty-state">
            <span className="empty-icon">⚠️</span>
            <h3>Something went wrong</h3>
            <p>{error}</p>
            <button className="btn btn-primary-sm" onClick={fetchOrders}>Retry</button>
          </div>
        ) : orders.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">🛍️</span>
            <h3>No orders yet</h3>
            <p>Your order history will appear here once you place an order.</p>
            <Link to="/menu" className="btn btn-primary-sm">
              Browse Menu <ArrowRight size={14} />
            </Link>
          </div>
        ) : (
          <div className="mo-orders-list">
            {orders.map((order, idx) => {
              const totalCount = pagination.total || orders.length;
              const computedOrderNumber = order.orderNumber || (totalCount - ((page - 1) * (pagination.limit || 8) + idx));
              return (
                <OrderCard key={order._id} order={order} orderNumber={computedOrderNumber} />
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {!loading && pagination.pages > 1 && (
          <div className="pagination">
            {Array.from({ length: pagination.pages }, (_, i) => i + 1).map((p) => (
              <button
                key={p}
                className={`page-btn ${page === p ? 'page-btn-active' : ''}`}
                onClick={() => setSearchParams({ page: p })}
              >
                {p}
              </button>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
