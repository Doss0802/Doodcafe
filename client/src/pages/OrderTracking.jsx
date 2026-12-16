import { useEffect, useState, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { CheckCircle, Clock, ChefHat, XCircle, ArrowLeft, Printer, Bell, BellRing } from 'lucide-react';
import axiosInstance from '../api/axiosInstance';
import Bill from '../components/Bill';
import { printBillOrder } from '../utils/printBill';
import useOrderBell from '../hooks/useOrderBell';
import { usePushSubscription, rebindPushSubscriptionSilently } from '../hooks/usePushSubscription';
import { CUSTOMER_ORDER_POLL_INTERVAL_MS } from '../config/notificationConfig';

const STATUS_STEPS = [
  { key: 'placed',    label: 'Placed',           icon: CheckCircle },
  { key: 'preparing', label: 'Preparing',        icon: ChefHat     },
  { key: 'ready',     label: 'Ready for Pickup', icon: Clock       },
];

const STATUS_META = {
  pending:     { label: 'Order Placed',      color: '#059669', stepIdx: 0 },
  confirmed:   { label: 'Order Placed',      color: '#059669', stepIdx: 0 },
  preparing:   { label: 'Preparing',         color: '#F59E0B', stepIdx: 1 },
  ready:       { label: 'Ready for Pickup',  color: '#10B981', stepIdx: 2 },
  delivered:   { label: 'Completed',         color: '#059669', stepIdx: 2 },
  handed_over: { label: 'Completed',         color: '#059669', stepIdx: 2 },
  cancelled:   { label: 'Cancelled',         color: '#EF4444', stepIdx: -1 },
};

export default function OrderTracking() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const isMountedRef = useRef(true);
  const orderStatusRef = useRef(null);
  const { SoundBanner } = useOrderBell(order, {
    orderId: id,
    onOrderUpdate: (updatedOrder) => {
      if (!isMountedRef.current || !updatedOrder) return;
      setOrder((prev) => (prev ? { ...prev, ...updatedOrder } : updatedOrder));
    },
  });
  const {
    isSupported,
    isIosNonStandalone,
    isPushAvailable,
    isSubscribed,
    status: pushStatus,
    loading: pushLoading,
    subscribe: subscribePush,
  } = usePushSubscription({ defaultRole: 'customer' });

  useEffect(() => {
    orderStatusRef.current = order?.status || null;
  }, [order?.status]);

  // Silently re-sync existing push subscription with active order.id + userId
  useEffect(() => {
    if (
      order?.id &&
      isSubscribed &&
      !['delivered', 'handed_over', 'cancelled'].includes(order.status)
    ) {
      rebindPushSubscriptionSilently('customer', order.id);
    }
  }, [order?.id, order?.status, isSubscribed]);

  useEffect(() => {
    isMountedRef.current = true;
    document.title = 'Order Tracking — Dood Cafe';

    const fetchOrder = async () => {
      try {
        const { data } = await axiosInstance.get(`/orders/${id}`);
        if (isMountedRef.current) {
          setOrder(data.data);
        }
      } catch (err) {
        if (isMountedRef.current) {
          console.error('Failed to fetch order status:', err);
        }
      } finally {
        if (isMountedRef.current) {
          setLoading(false);
        }
      }
    };

    const isTerminalStatus = () =>
      ['delivered', 'handed_over', 'cancelled'].includes(orderStatusRef.current);

    const checkNowIfVisible = () => {
      if (!document.hidden && !isTerminalStatus()) {
        fetchOrder();
      }
    };

    fetchOrder();

    // Poll every 10s while visible (pause when hidden)
    const interval = setInterval(checkNowIfVisible, CUSTOMER_ORDER_POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (!document.hidden) checkNowIfVisible();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', checkNowIfVisible);
    window.addEventListener('online', checkNowIfVisible);

    return () => {
      isMountedRef.current = false;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', checkNowIfVisible);
      window.removeEventListener('online', checkNowIfVisible);
    };
  }, [id]);

  if (loading) {
    return (
      <div className="page-loading">
        <div className="loading-spinner large" />
        <p>Loading your order...</p>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="container empty-state" style={{ paddingTop: '4rem' }}>
        <span className="empty-icon">😕</span>
        <h2>Order not found</h2>
        <Link to="/orders" className="btn btn-primary-sm">View My Orders</Link>
      </div>
    );
  }

  const currentMeta = STATUS_META[order.status] || STATUS_META.pending;
  const currentStepIndex = currentMeta.stepIdx;

  return (
    <main className="tracking-page">
      <div className="container tracking-container">
        <Link to="/orders" className="back-link">
          <ArrowLeft size={16} /> My Orders
        </Link>

        <div className="tracking-card">
          <SoundBanner />
          <div className="tracking-header">
            <div>
              <h1 className="tracking-order-id">Order #{order.orderNumber || 1}</h1>
              <p className="tracking-date">
                {new Date(order.createdAt).toLocaleDateString('en-IN', {
                  day: 'numeric', month: 'long', year: 'numeric',
                  hour: '2-digit', minute: '2-digit',
                })}
              </p>
            </div>
            <div
              className="status-badge"
              style={{ background: currentMeta.color + '20', color: currentMeta.color }}
            >
              {currentMeta.label}
            </div>
          </div>

          {/* Progress Tracker */}
          {order.status !== 'cancelled' ? (
            <div className="progress-tracker">
              {STATUS_STEPS.map((step, index) => {
                const Icon = step.icon;
                const isDone = index <= currentStepIndex;
                const isCurrent = index === currentStepIndex;
                return (
                  <div key={step.key} className={`progress-step ${isDone ? 'step-done' : ''} ${isCurrent ? 'step-current' : ''}`}>
                    <div className="step-circle">
                      <Icon size={16} />
                    </div>
                    <p className="step-label">{step.label}</p>
                    {index < STATUS_STEPS.length - 1 && (
                      <div className={`step-line ${index < currentStepIndex ? 'line-done' : ''}`} />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="cancelled-banner">
              <XCircle size={32} />
              <p>This order was cancelled.</p>
            </div>
          )}

          {/* Push Notification Alert Prompt */}
          {order.status !== 'delivered' && order.status !== 'handed_over' && order.status !== 'cancelled' && (
            <div className="my-4 p-4 rounded-2xl border border-amber-200 bg-amber-50/60 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0">
                  {pushStatus === 'on' ? <BellRing size={18} className="text-emerald-600" /> : <Bell size={18} />}
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-bold text-stone-900 m-0">
                    {pushStatus === 'on' ? 'Alerts on' : 'Order Ready Alerts'}
                  </h4>
                  <p className="text-[11px] sm:text-xs text-stone-600 m-0 mt-0.5">
                    Get an alert even when your phone is locked or the app is closed.
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                {isIosNonStandalone ? (
                  <p className="text-[11px] sm:text-xs text-amber-900 font-medium m-0 bg-amber-100/80 border border-amber-200 px-3 py-2 rounded-xl max-w-xs">
                    Tap Share, then Add to Home Screen, open the Dood Cafe icon, then tap Notify me.
                  </p>
                ) : !isSupported || !isPushAvailable ? (
                  <span className="inline-flex items-center text-xs font-semibold text-stone-500 bg-stone-100 border border-stone-200 px-3 py-1.5 rounded-xl">
                    Push alerts unavailable
                  </span>
                ) : pushStatus === 'blocked' ? (
                  <span className="inline-flex items-center text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 px-3 py-1.5 rounded-xl">
                    Allow notifications in browser settings
                  </span>
                ) : pushStatus === 'on' || isSubscribed ? (
                  <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-100/70 border border-emerald-300 text-emerald-800 text-xs font-bold">
                    <CheckCircle size={14} className="text-emerald-600" />
                    <span>Alerts on</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => subscribePush('customer', order.id)}
                    disabled={pushLoading}
                    className="clay-btn clay-gold px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    <Bell size={15} />
                    <span>{pushLoading ? 'Enabling…' : 'Notify me when my order is ready'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Order Details */}
          <div className="tracking-details">
            <div className="tracking-info-row">
              <span>Order Type</span>
              <span className="info-value">{order.orderType}</span>
            </div>
            <div className="tracking-info-row">
              <span>Payment</span>
              <span className="info-value">
                {order.paymentMode === 'upi' && order.paymentStatus === 'pending'
                  ? '⏳ Pending (UPI)'
                  : order.paymentMode === 'upi' && order.paymentStatus === 'failed'
                  ? '❌ Failed (UPI)'
                  : (order.paymentMode || 'cash').toUpperCase()}
              </span>
            </div>
          </div>

          {/* Standardized Invoice / Bill */}
          <div className="tracking-items">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h3 className="tracking-items-title" style={{ margin: 0 }}>Invoice</h3>
              <button
                type="button"
                onClick={() => printBillOrder(order)}
                className="clay-btn clay-dark px-3.5 py-2 min-h-[40px] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Printer size={14} />
                <span>Print Bill</span>
              </button>
            </div>
            <Bill order={order} />
          </div>
        </div>
      </div>
    </main>
  );
}
