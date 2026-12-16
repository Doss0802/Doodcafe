import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import {
  ChevronDown, ChevronUp, ExternalLink,
  ShoppingBag, ArrowRight, UserCircle2, Download, Printer, Bell, CheckCircle
} from 'lucide-react';
import { toPng } from 'html-to-image';
import toast from 'react-hot-toast';
import axiosInstance from '../api/axiosInstance';
import Bill from '../components/Bill';
import { printBillOrder } from '../utils/printBill';
import useOrderBell from '../hooks/useOrderBell';
import { usePushSubscription, rebindPushSubscriptionSilently } from '../hooks/usePushSubscription';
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

/* ── Bill summary component ─────────────────────────────────── */
function BillSummary({ order, orderNumber }) {
  const billRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);

  const billOrder = order.orderNumber ? order : { ...order, orderNumber };
  const orderTicketId =
    billOrder.orderNumber ||
    orderNumber ||
    (billOrder._id ? String(billOrder._id).slice(-6).toUpperCase() : 'REC');

  const handlePrintBill = async (e) => {
    e.stopPropagation();
    setPrinting(true);
    try {
      await printBillOrder(billOrder);
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadBill = async (e) => {
    e.stopPropagation();
    if (!billRef.current) return;

    setDownloading(true);
    const toastId = toast.loading(`🖼️ Generating bill receipt image...`);

    try {
      const dataUrl = await toPng(billRef.current, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        cacheBust: true,
        filter: (node) => !node.classList?.contains('mo-bill-btn-wrap'),
      });

      const dynamicFileName = `DoodCafe_Bill_${orderTicketId}.png`;
      const link = document.createElement('a');
      link.download = dynamicFileName;
      link.href = dataUrl;
      link.click();

      toast.success(`📥 ${dynamicFileName} downloaded successfully!`, { id: toastId });
    } catch (err) {
      console.error('[Download Bill Image Error]:', err);
      toast.error('Failed to export bill image. Please try again.', { id: toastId });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="mo-bill" ref={billRef}>
      <Bill order={billOrder} />

      {/* Action Trigger Buttons */}
      <div className="mo-bill-btn-wrap">
        <button
          type="button"
          className="btn mo-bill-print-btn"
          onClick={handlePrintBill}
          disabled={printing}
          title="Print Bill"
        >
          <Printer size={14} />
          <span>{printing ? 'Preparing...' : 'Print Bill'}</span>
        </button>

        <button
          type="button"
          className="btn mo-bill-download-btn"
          onClick={handleDownloadBill}
          disabled={downloading}
          title="Download Bill as PNG Image"
        >
          <Download size={14} />
          <span>{downloading ? 'Exporting PNG...' : 'Download Bill'}</span>
        </button>
      </div>
    </div>
  );
}

/* ── Single order card ──────────────────────────────────────── */
function OrderCard({ order, orderNumber }) {
  const [expanded, setExpanded] = useState(false);
  const meta = STATUS_META[order.status] || STATUS_META.pending;
  const num = order.orderNumber || orderNumber || 1;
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

          {/* Bill Summary Block with Image Download Button */}
          <BillSummary order={order} orderNumber={num} />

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
    (o) => o && !['delivered', 'handed_over', 'cancelled'].includes(o.status)
  );
  const hasActiveOrders = Boolean(activeOrder);
  const activeOrderId = activeOrder ? activeOrder.id || activeOrder._id || null : null;

  const {
    isSupported: isPushSupported,
    isIosNonStandalone,
    isPushAvailable,
    isSubscribed: isPushSubscribed,
    status: pushStatus,
    loading: pushLoading,
    subscribe: subscribePush,
  } = usePushSubscription({ defaultRole: 'customer' });

  useEffect(() => {
    if (activeOrderId && isPushSubscribed) {
      rebindPushSubscriptionSilently('customer', activeOrderId);
    }
  }, [activeOrderId, isPushSubscribed]);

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

        {hasActiveOrders && (
          <div className="my-3 p-3 rounded-2xl border border-amber-200 bg-amber-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-xs text-stone-700 m-0">
              Get an alert even when your phone is locked or the app is closed.
            </p>
            <div className="shrink-0">
              {isIosNonStandalone ? (
                <span className="text-[11px] text-amber-900 font-medium">
                  Tap Share, then Add to Home Screen, open the Dood Cafe icon, then tap Notify me.
                </span>
              ) : !isPushSupported || !isPushAvailable ? (
                <span className="text-xs font-semibold text-stone-500">Push alerts unavailable</span>
              ) : pushStatus === 'blocked' ? (
                <span className="text-xs font-semibold text-rose-700">Allow notifications in browser settings</span>
              ) : pushStatus === 'on' || isPushSubscribed ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-100/80 border border-emerald-300 text-emerald-800 text-xs font-bold">
                  <CheckCircle size={13} className="text-emerald-600" />
                  <span>Alerts on</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => subscribePush('customer', activeOrderId)}
                  disabled={pushLoading}
                  className="clay-btn clay-gold px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Bell size={14} />
                  <span>{pushLoading ? 'Enabling…' : 'Notify me when my order is ready'}</span>
                </button>
              )}
            </div>
          </div>
        )}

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
