import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCircle2, Receipt, Share2 } from 'lucide-react';
import { usePushSubscription, rebindPushSubscriptionSilently } from '../hooks/usePushSubscription';
import './OrderPlacedConfirmation.css';

/**
 * Post-order celebration screen featuring the Uiverse.io heart loader (fast-frog-87),
 * order confirmation details, and smart Web Push permission opt-in before revealing the Bill.
 */
export default function OrderPlacedConfirmation({
  isOpen,
  orderData,
  onContinueToBill,
}) {
  const {
    isSupported,
    isIosNonStandalone,
    permission,
    loading: pushLoading,
    subscribe,
  } = usePushSubscription('customer');

  const [showReminderDialog, setShowReminderDialog] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const isHandlingActionRef = useRef(false);

  const orderId = orderData?.id || orderData?._id || null;
  const displayOrderId =
    orderData?.billNumber ||
    (orderData?.orderNumber
      ? `ORD-${orderData.orderNumber}`
      : orderId
        ? String(orderId).slice(-6).toUpperCase()
        : 'NEW');

  const isPermissionGrantedOrUnsupported = !isSupported || permission === 'granted';

  // Reset local state whenever modal opens/closes and silently rebind if already granted
  useEffect(() => {
    if (!isOpen) {
      setShowReminderDialog(false);
      setSubscribing(false);
      isHandlingActionRef.current = false;
      return;
    }

    if (permission === 'granted' && orderId) {
      rebindPushSubscriptionSilently('customer', orderId);
    }
  }, [isOpen, permission, orderId]);

  // Case A: Permission already granted or push unsupported -> auto-reveal Bill after 1.8s
  useEffect(() => {
    if (!isOpen || !isPermissionGrantedOrUnsupported || isHandlingActionRef.current) {
      return;
    }

    const timer = setTimeout(() => {
      onContinueToBill?.();
    }, 1800);

    return () => clearTimeout(timer);
  }, [isOpen, isPermissionGrantedOrUnsupported, onContinueToBill]);

  if (!isOpen || !orderData) return null;

  const handleEnableAndContinue = async () => {
    if (isHandlingActionRef.current) return;
    isHandlingActionRef.current = true;
    setSubscribing(true);
    try {
      await subscribe('customer', orderId);
    } catch (_) {
      // Never block customer from viewing their bill if push subscription fails
    } finally {
      setSubscribing(false);
      setShowReminderDialog(false);
      onContinueToBill?.();
    }
  };

  const handleContinueAnyway = () => {
    isHandlingActionRef.current = true;
    setShowReminderDialog(false);
    onContinueToBill?.();
  };

  const busy = subscribing || pushLoading;

  return (
    <div
      className="dood-confirm-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-placed-title"
    >
      <div className="dood-confirm-card">
        {/* Scoped Uiverse.io Heart Loader Animation (fast-frog-87, MIT) */}
        <div className="dood-heart-stage" aria-hidden="true">
          <div className="dood-heart-container">
            <div className="dood-heart-preloader">
              <span></span>
              <span></span>
              <span></span>
            </div>
            <div className="dood-heart-shadow"></div>
          </div>
        </div>

        {/* Order Confirmation Heading & ID */}
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-extrabold mb-3">
          <CheckCircle2 size={14} />
          <span>Order ID: {displayOrderId}</span>
        </div>

        <h2
          id="order-placed-title"
          className="text-2xl font-extrabold text-stone-900 tracking-tight mb-1.5"
        >
          Order Placed!
        </h2>
        <p className="text-sm text-stone-600 font-medium mb-5">
          Your order has been sent to the Dood Cafe kitchen!
        </p>

        {/* Case A vs Case B */}
        {isPermissionGrantedOrUnsupported ? (
          <div className="space-y-3">
            <div className="flex items-center justify-center gap-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl py-2.5 px-3">
              <span className="w-3.5 h-3.5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
              <span>Preparing your bill &amp; live tracking…</span>
            </div>
            <button
              type="button"
              onClick={handleContinueAnyway}
              className="clay-btn clay-gold w-full py-3 min-h-[46px] text-sm font-extrabold text-stone-900"
            >
              <Receipt size={16} />
              <span>View Bill Now</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {isIosNonStandalone && (
              <div className="text-left text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 flex items-start gap-2">
                <Share2 size={15} className="text-amber-700 shrink-0 mt-0.5" />
                <span>
                  On iPhone/iPad: tap <strong>Share</strong> → <strong>Add to Home Screen</strong> for lock-screen alerts.
                </span>
              </div>
            )}

            <button
              type="button"
              id="enable-notification-view-bill-btn"
              onClick={handleEnableAndContinue}
              disabled={busy}
              className="clay-btn clay-gold w-full py-3.5 min-h-[50px] text-sm font-extrabold text-stone-900 flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {busy ? (
                <>
                  <span className="w-4 h-4 border-2 border-stone-900 border-t-transparent rounded-full animate-spin" />
                  <span>Enabling Notifications…</span>
                </>
              ) : (
                <>
                  <Bell size={17} />
                  <span>Enable Notification &amp; View Bill</span>
                </>
              )}
            </button>

            <button
              type="button"
              id="order-placed-no-thanks-btn"
              onClick={() => setShowReminderDialog(true)}
              disabled={busy}
              className="w-full py-2 text-xs font-bold text-stone-500 hover:text-stone-800 underline underline-offset-2 transition cursor-pointer disabled:opacity-50"
            >
              No Thanks
            </button>
          </div>
        )}
      </div>

      {/* Friendly Reminder Alert Dialog when user clicks "No Thanks" */}
      {showReminderDialog && (
        <div
          className="dood-reminder-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dood-reminder-title"
          aria-describedby="dood-reminder-desc"
        >
          <div className="dood-reminder-dialog">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-3">
              <Bell size={24} />
            </div>

            <h3
              id="dood-reminder-title"
              className="text-lg font-extrabold text-stone-900 mb-2"
            >
              Don&apos;t Miss Your Order Ready Alert! 🔔
            </h3>
            <p
              id="dood-reminder-desc"
              className="text-xs sm:text-sm text-stone-600 leading-relaxed mb-5"
            >
              If notifications are turned off, you won&apos;t get an alert on your phone when your food is ready. Enable notifications so you don&apos;t have to wait at the counter.
            </p>

            <div className="space-y-2.5">
              <button
                type="button"
                id="reminder-enable-notifications-btn"
                onClick={handleEnableAndContinue}
                disabled={busy}
                className="clay-btn clay-gold w-full py-3 min-h-[48px] text-sm font-extrabold text-stone-900 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Bell size={16} />
                <span>{busy ? 'Enabling…' : 'Enable Notifications'}</span>
              </button>

              <button
                type="button"
                id="reminder-continue-anyway-btn"
                onClick={handleContinueAnyway}
                disabled={busy}
                className="clay-btn clay-light w-full py-2.5 min-h-[44px] text-xs font-bold text-stone-700 border border-stone-200"
              >
                Continue to Bill Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
