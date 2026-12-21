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
  X,
} from 'lucide-react';
import { toPng, toBlob } from 'html-to-image';
import toast from 'react-hot-toast';
import Bill from './Bill';
import { buildWhatsAppBillText } from '../utils/billUtils';
import { printBillOrder } from '../utils/printBill';
import { usePushSubscription, rebindPushSubscriptionSilently } from '../hooks/usePushSubscription';
import './OrderPlacedConfirmation.css';

/**
 * Unified post-order confirmation, notification opt-in gate, and thermal invoice modal.
 * State machine: 'preparing' -> 'notification_gate' -> 'invoice_view'.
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

  const [step, setStep] = useState('preparing'); // 'preparing' | 'notification_gate' | 'invoice_view'
  const [showNotificationAlert, setShowNotificationAlert] = useState(false);
  const [subscribing, setSubscribing] = useState(false);
  const [unsupportedUnlocked, setUnsupportedUnlocked] = useState(false);
  const [permissionStatusNote, setPermissionStatusNote] = useState(''); // '' | 'denied' | 'dismissed' | 'ios_unsupported'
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

  // Reset state machine when modal closes or opens for a new order
  useEffect(() => {
    if (!isOpen) {
      setStep('preparing');
      setShowNotificationAlert(false);
      setSubscribing(false);
      setUnsupportedUnlocked(false);
      setPermissionStatusNote('');
      return;
    }
    setStep('preparing');
    setShowNotificationAlert(false);
    setUnsupportedUnlocked(false);
    setPermissionStatusNote('');
  }, [isOpen, targetOrderId]);

  // Step 1 ('preparing'): 1.5s delay -> ONLY 'invoice_view' if Notification.permission === 'granted', else 'notification_gate'
  useEffect(() => {
    if (!isOpen || step !== 'preparing') return;

    const timer = setTimeout(() => {
      const currentPermission =
        typeof Notification !== 'undefined' ? Notification.permission : 'default';

      if (currentPermission === 'granted') {
        if (targetOrderId) {
          rebindPushSubscriptionSilently('customer', targetOrderId);
        }
        setShowNotificationAlert(false);
        setStep('invoice_view');
      } else {
        setStep('notification_gate');
      }
    }, 1500);

    return () => clearTimeout(timer);
  }, [isOpen, step, targetOrderId]);

  // Ensure push subscription stays bound to this order when entering invoice view
  useEffect(() => {
    if (isOpen && step === 'invoice_view' && targetOrderId) {
      rebindPushSubscriptionSilently('customer', targetOrderId);
    }
  }, [isOpen, step, targetOrderId]);

  if (!isOpen || !orderData) return null;

  const busy = subscribing || pushLoading;
  const livePermission =
    typeof Notification !== 'undefined' ? Notification.permission : 'default';
  const canRenderInvoice =
    step === 'invoice_view' && (livePermission === 'granted' || unsupportedUnlocked);

  // Strict Guard: View Bill is locked during 'preparing' and 'notification_gate'
  const handleViewBillClick = () => {
    if (step === 'preparing' || step === 'notification_gate') {
      setShowNotificationAlert(true);
    }
  };

  const handleBackFromAlert = () => {
    setShowNotificationAlert(false);
    if (step === 'preparing') {
      setStep('notification_gate');
    }
  };

  const handleEnableNotification = async () => {
    if (busy) return;

    // Unsupported browser or iOS non-standalone: show Add-to-Home-Screen / unsupported hint and unlock after acknowledgement
    if (!isSupported || isIosNonStandalone) {
      setShowNotificationAlert(false);
      setStep('notification_gate');
      if (isIosNonStandalone) {
        await subscribe('customer', targetOrderId).catch(() => false);
      }
      setPermissionStatusNote('ios_unsupported');
      return;
    }

    setSubscribing(true);
    try {
      await subscribe('customer', targetOrderId);
    } catch (_) {
      // Check live browser permission state below
    } finally {
      setSubscribing(false);
    }

    const updatedPermission =
      typeof Notification !== 'undefined' ? Notification.permission : 'default';

    if (updatedPermission === 'granted') {
      setShowNotificationAlert(false);
      setPermissionStatusNote('');
      setStep('invoice_view');
    } else if (updatedPermission === 'denied') {
      setShowNotificationAlert(false);
      setStep('notification_gate');
      setPermissionStatusNote('denied');
    } else {
      setShowNotificationAlert(false);
      setStep('notification_gate');
      setPermissionStatusNote('dismissed');
    }
  };

  const handleAcknowledgeUnsupported = () => {
    setShowNotificationAlert(false);
    setPermissionStatusNote('');
    setUnsupportedUnlocked(true);
    setStep('invoice_view');
  };

  // Step 3 Actions
  const handlePrint = async () => {
    setPrinting(true);
    try {
      await printBillOrder(orderData);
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

  const handleProceedToTracking = () => {
    onBeforeNavigateToTracking?.();
    navigate(targetOrderId ? `/orders/${targetOrderId}` : '/orders', { replace: true });
  };

  return (
    <div
      className="dood-confirm-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby={canRenderInvoice ? 'invoice-modal-title' : 'order-placed-title'}
    >
      {canRenderInvoice ? (
        /* ── Step 3: Thermal Receipt & Action Buttons ── */
        <div className="dood-invoice-container">
          <div className="invoice-modal-header">
            <div className="invoice-modal-header-badge">
              <Receipt size={20} className="text-amber-600" />
              <span id="invoice-modal-title">Order Invoice</span>
            </div>
            <button
              type="button"
              className="invoice-close-btn"
              onClick={handleProceedToTracking}
              title="Proceed to Live Order Tracking"
              aria-label="Proceed to Live Order Tracking"
            >
              <X size={18} />
            </button>
          </div>

          <div className="invoice-modal-body">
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
                id="print-invoice-btn"
                className="btn-invoice-print"
                onClick={handlePrint}
                disabled={printing}
              >
                <Printer size={17} />
                <span>{printing ? 'Preparing...' : 'Print Bill'}</span>
              </button>

              <button
                type="button"
                id="download-invoice-btn"
                className="btn-invoice-download"
                onClick={handleDownloadImage}
                disabled={downloading}
              >
                <Download size={17} />
                <span>{downloading ? 'Exporting PNG...' : 'Download Bill (PNG)'}</span>
              </button>

              <button
                type="button"
                id="share-whatsapp-btn"
                className="btn-invoice-whatsapp"
                onClick={handleShareWhatsApp}
                disabled={sharing}
              >
                <Share2 size={17} />
                <span>{sharing ? 'Opening WhatsApp...' : 'Share Bill via WhatsApp'}</span>
              </button>
            </div>

            <button
              type="button"
              id="invoice-tracking-btn"
              className="btn-invoice-track"
              onClick={handleProceedToTracking}
            >
              <span>Proceed to Live Order Tracking</span>
              <ArrowRight size={17} />
            </button>
          </div>
        </div>
      ) : (
        /* ── Step 1 ('preparing') & Step 2 ('notification_gate') ── */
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

          <div className="space-y-3">
            {/* Same-spot slot: Preparing Pill (Step 1) -> Enable Notification Button (Step 2) */}
            {step === 'preparing' ? (
              <div className="flex items-center justify-center gap-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl py-3 px-3 min-h-[48px]">
                <span className="w-3.5 h-3.5 border-2 border-amber-600 border-t-transparent rounded-full animate-spin" />
                <span>Preparing your bill &amp; live tracking...</span>
              </div>
            ) : (
              <div className="space-y-2.5">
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
              </div>
            )}

            {/* View Bill Button (strictly guarded until notifications are unlocked) */}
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
        </div>
      )}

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
              Neenga notification enable pannaama bill-ah paakka mudiyathu. Please enable notifications to view your bill and live order status.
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
