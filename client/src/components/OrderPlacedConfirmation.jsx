import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Download,
  Printer,
  Receipt,
  Share2,
} from 'lucide-react';
import { toPng, toBlob } from 'html-to-image';
import toast from 'react-hot-toast';
import Bill from '../printer/Bill';
import { buildWhatsAppBillText } from '../utils/billUtils';
import { printCustomerBrowserBill } from '../printer/printBill';
import { usePushSubscription, rebindPushSubscriptionSilently } from '../hooks/usePushSubscription';
import './OrderPlacedConfirmation.css';

const hasGrantedNotificationPermission = () =>
  typeof Notification !== 'undefined' && Notification.permission === 'granted';

/**
 * Unified scrollable post-order confirmation card:
 * - Always keeps the Uiverse.io heart animation (fast-frog-87), Order ID, and "Order Placed!" at the top.
 * - Immediately reveals the thermal Bill + action buttons below when Notification.permission === 'granted'.
 * - Otherwise locks the Bill behind an "Enable Notification" gate and strict "View Bill" guard.
 */
export default function OrderPlacedConfirmation({
  isOpen,
  orderData,
  onBeforeNavigateToTracking,
}) {
  const navigate = useNavigate();
  const invoiceRef = useRef(null);

  const {
    isSupported,
    isIosNonStandalone,
    loading: pushLoading,
    subscribe,
  } = usePushSubscription('customer');

  const [isUnlocked, setIsUnlocked] = useState(() => hasGrantedNotificationPermission());
  const [showNotificationAlert, setShowNotificationAlert] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [permissionStatusNote, setPermissionStatusNote] = useState(''); // '' | 'denied' | 'dismissed' | 'ios_unsupported' | 'subscribe_failed'
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [printing, setPrinting] = useState(false);

  const targetOrderId = orderData?.id || orderData?._id || null;
  const displayOrderId =
    orderData?.billNumber ||
    (orderData?.orderNumber
      ? `ORD-${orderData.orderNumber}`
      : targetOrderId
        ? String(targetOrderId).slice(-6).toUpperCase()
        : 'NEW');

  const formattedOrderId = orderData?.billNumber
    || (orderData?.orderNumber
      ? `#ORD-${String(orderData.orderNumber).padStart(4, '0')}`
      : `#${String(targetOrderId || '').slice(-6).toUpperCase() || 'DOOD-001'}`);

  // Initialize unlocked/locked state directly from Notification.permission when modal opens
  useEffect(() => {
    if (!isOpen) {
      setShowNotificationAlert(false);
      setSubscribing(false);
      setPermissionStatusNote('');
      setIsUnlocked(hasGrantedNotificationPermission());
      return;
    }

    const granted = hasGrantedNotificationPermission();
    setIsUnlocked(granted);
    setShowNotificationAlert(false);
    setPermissionStatusNote('');

    if (granted) {
      rebindPushSubscriptionSilently('customer', targetOrderId);
    }
  }, [isOpen, targetOrderId]);

  if (!isOpen || !orderData) return null;

  const busy = subscribing || pushLoading;

  const handleViewBillClick = () => {
    if (!isUnlocked) {
      setShowNotificationAlert(true);
    }
  };

  const handleBackFromAlert = () => {
    setShowNotificationAlert(false);
  };

  const handleEnableNotification = async () => {
    if (busy) return;

    // Unsupported browser or iOS non-standalone: show hint and unlock after acknowledgement
    if (!isSupported || isIosNonStandalone) {
      setShowNotificationAlert(false);
      if (isIosNonStandalone) {
        await subscribe('customer', targetOrderId).catch(() => false);
      }
      setPermissionStatusNote('ios_unsupported');
      return;
    }

    setSubscribing(true);
    let ok = false;
    try {
      ok = await subscribe('customer', targetOrderId);
    } catch (_) {
      ok = false;
    } finally {
      setSubscribing(false);
    }

    const updatedPermission =
      typeof Notification !== 'undefined' ? Notification.permission : 'default';

    if (ok && updatedPermission === 'granted') {
      setShowNotificationAlert(false);
      setPermissionStatusNote('');
      setIsUnlocked(true);
    } else if (updatedPermission === 'denied') {
      setShowNotificationAlert(false);
      setPermissionStatusNote('denied');
    } else if (updatedPermission === 'granted') {
      setShowNotificationAlert(false);
      setPermissionStatusNote('subscribe_failed');
      toast.error('Could not register push notifications (server VAPID key missing or network error). Please try again.');
    } else {
      setShowNotificationAlert(false);
      setPermissionStatusNote('dismissed');
    }
  };

  const handleAcknowledgeUnsupported = () => {
    setShowNotificationAlert(false);
    setPermissionStatusNote('');
    setIsUnlocked(true);
  };

  // Invoice Actions
  const handlePrint = async () => {
    setPrinting(true);
    try {
      await printCustomerBrowserBill(orderData);
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadImage = async () => {
    if (!invoiceRef.current) return;

    setDownloading(true);
    const toastId = toast.loading('🖼️ Capturing crisp bill receipt image...');

    try {
      const dataUrl = await toPng(invoiceRef.current, {
        quality: 0.98,
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        cacheBust: true,
      });

      const link = document.createElement('a');
      link.download = 'DoodCafe_Bill_Receipt.png';
      link.href = dataUrl;
      link.click();

      toast.success('📥 DoodCafe_Bill_Receipt.png downloaded successfully!', { id: toastId });
    } catch (err) {
      console.error('[Invoice Image Export Error]:', err);
      toast.error('Failed to export receipt image. Please try again.', { id: toastId });
    } finally {
      setDownloading(false);
    }
  };

  const handleShareWhatsApp = async () => {
    setSharing(true);
    const toastId = toast.loading('💬 Preparing receipt for WhatsApp...');

    try {
      const whatsappText = buildWhatsAppBillText(orderData);

      if (invoiceRef.current && navigator.canShare) {
        try {
          const blob = await toBlob(invoiceRef.current, {
            quality: 0.95,
            pixelRatio: 2,
            backgroundColor: '#ffffff',
            cacheBust: true,
          });

          if (blob) {
            const file = new File([blob], 'DoodCafe_Bill_Receipt.png', { type: 'image/png' });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({
                files: [file],
                title: `Dood Cafe Receipt ${formattedOrderId}`,
                text:
                  whatsappText ||
                  `Dood Cafe Receipt ${formattedOrderId} | Total: INR ${Number(orderData?.totalAmount || 0).toFixed(2)}`,
              });
              toast.success('🎉 Bill shared successfully!', { id: toastId });
              setSharing(false);
              return;
            }
          }
        } catch {
          // Fall through silently to WhatsApp URL share
        }
      }

      const encodedMessage = encodeURIComponent(whatsappText);
      const whatsappUrl = `https://api.whatsapp.com/send?text=${encodedMessage}`;
      window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
      toast.success('💬 WhatsApp sharing opened!', { id: toastId });
    } catch (err) {
      console.error('[WhatsApp Share Error]:', err);
      toast.error('Could not open WhatsApp sharing.', { id: toastId });
    } finally {
      setSharing(false);
    }
  };

  const handleTrackLiveOrder = () => {
    onBeforeNavigateToTracking?.();
    navigate(targetOrderId ? `/orders/${targetOrderId}` : '/orders', { replace: true });
  };

  return (
    <div
      className="dood-confirm-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-placed-title"
    >
      <div className={`dood-confirm-card ${isUnlocked ? 'dood-confirm-card--unlocked' : ''}`}>
        {/* ── Pinned Top Celebration Header (Always Visible) ── */}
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
        <p className="text-sm text-stone-600 font-medium mb-4">
          Thank you for ordering! ❤️Our chef is preparing your order with care and love
        </p>

        {/* ── Below Header: Locked Gate vs. Unlocked Invoice + Actions ── */}
        {!isUnlocked ? (
          <div className="space-y-3">
            {permissionStatusNote === 'denied' && (
              <div className="text-left text-xs bg-rose-50 border border-rose-200 text-rose-900 rounded-xl p-3 flex items-start gap-2">
                <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <span>
                  Notifications are blocked in your browser. Please allow notifications in your browser&apos;s site settings, then tap <strong>Enable Notification</strong> again to unlock your bill.
                </span>
              </div>
            )}

            {permissionStatusNote === 'dismissed' && (
              <div className="text-left text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3">
                Please click <strong>Allow</strong> on the notification prompt so we can alert you when your order is ready and unlock your bill.
              </div>
            )}

            {permissionStatusNote === 'subscribe_failed' && (
              <div className="text-left text-xs bg-rose-50 border border-rose-200 text-rose-900 rounded-xl p-3 flex items-start gap-2">
                <AlertTriangle size={16} className="text-rose-600 shrink-0 mt-0.5" />
                <span>
                  Push notification registration failed due to a network error or missing server VAPID configuration. Tap <strong>Enable Notification</strong> to retry.
                </span>
              </div>
            )}

            {permissionStatusNote === 'ios_unsupported' ? (
              <div className="space-y-2.5">
                <div className="text-left text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 flex items-start gap-2">
                  <Share2 size={15} className="text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    {isIosNonStandalone
                      ? <>On iPhone/iPad: tap <strong>Share</strong> → <strong>Add to Home Screen</strong> for lock-screen alerts.</>
                      : <>Your browser does not support Web Push notifications. You can still track your order live on the next screen.</>}
                  </span>
                </div>
                <button
                  type="button"
                  id="acknowledge-unsupported-bill-btn"
                  onClick={handleAcknowledgeUnsupported}
                  className="clay-btn clay-gold w-full py-3.5 min-h-[48px] text-sm font-extrabold text-stone-900 flex items-center justify-center gap-2"
                >
                  <CheckCircle2 size={17} />
                  <span>Got It — Unlock Bill</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                id="enable-notification-gate-btn"
                onClick={handleEnableNotification}
                disabled={busy}
                className="clay-btn clay-gold w-full py-3.5 min-h-[48px] text-sm font-extrabold text-stone-900 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {busy ? (
                  <>
                    <span className="w-4 h-4 border-2 border-stone-900 border-t-transparent rounded-full animate-spin" />
                    <span>Enabling Notification…</span>
                  </>
                ) : (
                  <>
                    <Bell size={17} />
                    <span>Enable Notification</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              id="view-bill-guarded-btn"
              onClick={handleViewBillClick}
              disabled={busy}
              className="clay-btn clay-light w-full py-3 min-h-[46px] text-sm font-bold text-stone-800 border border-stone-200 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Receipt size={16} />
              <span>View Bill</span>
            </button>
          </div>
        ) : (
          <div className="dood-invoice-section">
            <div className="dood-invoice-preview-wrap">
              <div
                className="invoice-paper invoice-paper-thermal"
                id="doodcafe-invoice-content"
                ref={invoiceRef}
              >
                <Bill order={orderData} />
              </div>
            </div>

            <div className="invoice-modal-footer">
              <div className="invoice-actions-group">
                <button
                  type="button"
                  id="download-invoice-btn"
                  className="btn-invoice-download"
                  onClick={handleDownloadImage}
                  disabled={downloading}
                >
                  <Download size={16} />
                  <span>{downloading ? 'Exporting PNG...' : 'Download Bill (PNG)'}</span>
                </button>

                <button
                  type="button"
                  id="print-invoice-btn"
                  className="btn-invoice-print"
                  onClick={handlePrint}
                  disabled={printing}
                >
                  <Printer size={16} />
                  <span>{printing ? 'Preparing...' : 'Print Bill'}</span>
                </button>

                <button
                  type="button"
                  id="share-whatsapp-btn"
                  className="btn-invoice-whatsapp"
                  onClick={handleShareWhatsApp}
                  disabled={sharing}
                >
                  <Share2 size={16} />
                  <span>{sharing ? 'Opening WhatsApp...' : 'Share Bill via WhatsApp'}</span>
                </button>
              </div>

              <button
                type="button"
                id="invoice-tracking-btn"
                className="btn-invoice-track"
                onClick={handleTrackLiveOrder}
              >
                <span>Track Live Order</span>
                <ArrowRight size={17} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Strict Notification Required Alert Dialog */}
      {showNotificationAlert && (
        <div
          className="dood-reminder-backdrop"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dood-notif-required-title"
          aria-describedby="dood-notif-required-desc"
        >
          <div className="dood-reminder-dialog">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-3">
              <Bell size={24} />
            </div>

            <h3
              id="dood-notif-required-title"
              className="text-lg font-extrabold text-stone-900 mb-2"
            >
              Notification Required
            </h3>
            <p
              id="dood-notif-required-desc"
              className="text-xs sm:text-sm text-stone-600 leading-relaxed mb-5"
            >
              Enable notifications to access your bill. Thank you ❤️
            </p>

            <div className="space-y-2.5">
              <button
                type="button"
                id="alert-enable-notification-btn"
                onClick={handleEnableNotification}
                disabled={busy}
                className="clay-btn clay-gold w-full py-3 min-h-[48px] text-sm font-extrabold text-stone-900 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <Bell size={16} />
                <span>{busy ? 'Enabling…' : 'Enable Notification'}</span>
              </button>

              <button
                type="button"
                id="alert-back-btn"
                onClick={handleBackFromAlert}
                disabled={busy}
                className="clay-btn clay-light w-full py-2.5 min-h-[44px] text-xs font-bold text-stone-700 border border-stone-200"
              >
                Back
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
