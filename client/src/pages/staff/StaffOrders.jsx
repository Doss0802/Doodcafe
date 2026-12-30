import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Package,
  UtensilsCrossed,
  Search,
  CheckCircle2,
  AlertCircle,
  Phone,
  RefreshCw,
  X,
  Clock,
  Radio,
  ShoppingBag,
  ShieldCheck,
  AlertTriangle,
  ChefHat,
  Printer,
  Receipt,
  ArrowRight,
} from 'lucide-react';
import axiosInstance from '../../api/axiosInstance';
import { useOrderStream } from './components/useStaffOrderStream';
import {
  STATUS_CONFIG,
  getStatusMeta,
  resolveOrderType,
  isVisibleStaffOrder,
  isOrderVisibleNow,
  isActiveOrderStatus,
} from './components/staffOrderStatus';
import LiveKitchen from './components/StaffLiveKitchen';
import OrderMonitor from './components/OrderMonitor';
import OrderHistory from './components/OrderHistory';
import OrderInstructionsBox from './components/OrderInstructionsBox';
import StaffCustomerModal from './components/StaffCustomerModal';
import { printBillOrder, printKotOrder } from '../../printer/printBill';
import { usePushSubscription, rebindPushSubscriptionSilently } from '../../hooks/usePushSubscription';
import { useAdminSoundAlerts } from '../../hooks/useAdminSoundAlerts';
import { playBellSound } from '../../utils/soundNotification';
import useAdminBadgeStore from '../../store/adminBadgeStore';
import useAuthStore from '../../store/authStore';
import { AdminSoundBanner, AdminSoundStatusPill } from '../../components/AdminSoundBanner';
import toast from 'react-hot-toast';

/* ─── Static Tailwind Badge Lookup Maps (Strict Tailwind v4 Compliant) ─── */
const PAYMENT_BADGE_CLASSES = {
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  cod: 'bg-blue-50 text-blue-700 border-blue-200',
  failed: 'bg-rose-50 text-rose-700 border-rose-200',
};

const STATUS_BADGE_CLASSES = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  confirmed: 'bg-amber-50 text-amber-700 border-amber-200',
  preparing: 'bg-blue-50 text-blue-700 border-blue-200',
  ready: 'bg-purple-50 text-purple-700 border-purple-200',
  delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  handed_over: 'bg-emerald-100 text-emerald-800 border-emerald-300 font-bold',
  cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

const getStaffPaymentBadgeLabel = (order) => {
  if (!order) return 'Payment Pending';
  const status = order.paymentStatus;
  const mode = order.paymentMode;
  if (status === 'paid') {
    return mode === 'upi' ? 'Paid (Online / UPI)' : 'Paid (Cash / Counter)';
  }
  if (status === 'failed') return 'Payment Failed';
  if (status === 'cod') return 'Cash on Delivery (COD)';
  return 'Payment Pending';
};

/* ─── Reusable Card Component ─── */
const Card = ({ children, className = '' }) => (
  <div className={`bg-white border border-stone-200 shadow-sm rounded-2xl ${className}`}>
    {children}
  </div>
);

export default function StaffOrders() {
  const staffUser = useAuthStore((s) => s.user);
  const staffPush = usePushSubscription('staff');
  const {
    soundBlocked,
    isPushDenied,
    isIosNonStandalone,
    bothActive,
    needsUnlock,
    testingSound,
    enableSoundAlerts,
    triggerNewOrderAlert,
  } = useAdminSoundAlerts('staff', staffPush);
  const [activeTab, setActiveTab] = useState('takeaway'); // 'takeaway' | 'dine-in' | 'kitchen'
  const [tabViewMode, setTabViewMode] = useState({
    takeaway: 'live',
    'dine-in': 'live',
    kitchen: 'live',
  });
  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Unseen new order count badges per tab
  const [unseenCounts, setUnseenCounts] = useState({
    takeaway: 0,
    'dine-in': 0,
    kitchen: 0,
  });

  // Silently ensure existing push subscription stays bound to staff role and clear admin unseen orders badge
  useEffect(() => {
    rebindPushSubscriptionSilently('staff');
    useAdminBadgeStore.getState().resetUnseenOrders();
  }, []);

  const handleTabChange = (newTab) => {
    setActiveTab(newTab);
    setUnseenCounts((prev) => ({
      ...prev,
      [newTab]: 0,
    }));
  };

  const totalUnseen = unseenCounts.takeaway + unseenCounts['dine-in'] + unseenCounts.kitchen;

  // Sync PWA App Badge & dispatch event for Navbar badge
  useEffect(() => {
    if (typeof navigator !== 'undefined') {
      if ('setAppBadge' in navigator && totalUnseen > 0) {
        navigator.setAppBadge(totalUnseen).catch(() => { });
      } else if ('clearAppBadge' in navigator && totalUnseen === 0) {
        navigator.clearAppBadge().catch(() => { });
      }
    }

    window.dispatchEvent(
      new CustomEvent('doodcafe_staff_unseen', {
        detail: { count: totalUnseen },
      })
    );
  }, [totalUnseen]);

  // Clear badge on unmount
  useEffect(() => {
    return () => {
      window.dispatchEvent(
        new CustomEvent('doodcafe_staff_unseen', {
          detail: { count: 0 },
        })
      );
      if (typeof navigator !== 'undefined' && 'clearAppBadge' in navigator) {
        navigator.clearAppBadge().catch(() => { });
      }
    };
  }, []);

  const [takeawayOrders, setTakeawayOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);

  // Takeaway Search & Lookup State
  const [searchBillQuery, setSearchBillQuery] = useState('');
  const [searchedOrder, setSearchedOrder] = useState(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [confirmingHandoverOrder, setConfirmingHandoverOrder] = useState(null);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [takeawayStatusLoadingId, setTakeawayStatusLoadingId] = useState(null);

  // Filters
  const [takeawayFilter, setTakeawayFilter] = useState('pending'); // 'pending' | 'handed_over' | 'all'
  const [dineInFilter, setDineInFilter] = useState('all'); // 'all' | 'paid' | 'pending' | 'cod'
  const [dineInSearch, setDineInSearch] = useState('');
  const [dineInActionLoadingId, setDineInActionLoadingId] = useState(null);
  const [billModalOrder, setBillModalOrder] = useState(null);

  const searchInputRef = useRef(null);
  const refetchLiveOrdersRef = useRef(null);
  const cancelledAlertedRef = useRef(new Set());

  // ─── Fetch Takeaway Orders ───
  const fetchOrders = useCallback(async (isSilent = false) => {
    if (!isSilent) setRefreshing(true);
    try {
      const takeawayRes = await axiosInstance.get('/staff/orders?type=takeaway&status=all');
      if (takeawayRes?.data?.data) {
        setTakeawayOrders(takeawayRes.data.data);
      }
      setLastUpdated(new Date());
    } catch (err) {
      console.error('[StaffOrders] Fetch error:', err);
      if (!isSilent) toast.error('Failed to update orders. Will auto-retry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  // --- Live Socket Sync + 10s Polling ---
  useEffect(() => {
    fetchOrders(false);

    // 10s Background Polling (paused when tab is hidden)
    const interval = setInterval(() => {
      if (!document.hidden) fetchOrders(true);
    }, 10000);

    const handleVisibilityChange = () => {
      if (!document.hidden) fetchOrders(true);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [fetchOrders]);

  // --- Listen for Service Worker Web Push events via window ---
  useEffect(() => {
    const handlePushEvent = (e) => {
      const data = e.detail;
      if (!data) return;
      const rawType = data.orderType || (data.order && resolveOrderType(data.order)) || '';
      const targetTab = rawType === 'delivery' ? 'kitchen' : rawType === 'dine-in' ? 'dine-in' : 'takeaway';
      setUnseenCounts((prev) => {
        if (activeTabRef.current === targetTab) return prev;
        return {
          ...prev,
          [targetTab]: (prev[targetTab] || 0) + 1,
        };
      });
      fetchOrders(true);
      if (refetchLiveOrdersRef.current) {
        refetchLiveOrdersRef.current(true);
      }
    };

    window.addEventListener('doodcafe_push_event', handlePushEvent);
    return () => window.removeEventListener('doodcafe_push_event', handlePushEvent);
  }, [fetchOrders]);

  // --- useOrderStream for Live Kitchen Display (owns socket singleton) ---
  const {
    orders: liveOrders,
    loading: liveLoading,
    updateOrderStatus: handleKitchenStatusChange,
    isSocketConnected: isSocketLive,
    refetch: refetchLiveOrders,
  } = useOrderStream({
    role: 'staff',
    orderFilter: 'all',
    onNewOrder: (freshOrder) => {
      if (!isVisibleStaffOrder(freshOrder)) return;
      const orderType = resolveOrderType(freshOrder);
      const targetTab = orderType === 'delivery' ? 'kitchen' : orderType; // 'takeaway' | 'dine-in' | 'kitchen'

      if (orderType === 'takeaway' && freshOrder) {
        const freshId = freshOrder.id || freshOrder._id;
        setTakeawayOrders((prev) => {
          const exists = freshId && prev.some((o) => (o.id || o._id) === freshId);
          if (exists) {
            return prev.map((o) => ((o.id || o._id) === freshId ? { ...o, ...freshOrder } : o));
          }
          return [freshOrder, ...prev];
        });
      }

      const triggered = triggerNewOrderAlert(freshOrder);

      if (triggered) {
        setUnseenCounts((prev) => {
          if (activeTabRef.current === targetTab) return prev;
          return {
            ...prev,
            [targetTab]: (prev[targetTab] || 0) + 1,
          };
        });
      }

      fetchOrders(true);
      if (refetchLiveOrdersRef.current) {
        refetchLiveOrdersRef.current(true);
      }
    },
    onStatusUpdate: (updatedPayload) => {
      if (updatedPayload && typeof updatedPayload === 'object') {
        const updatedId = updatedPayload.orderId || updatedPayload.id || updatedPayload._id;
        if (updatedId) {
          setTakeawayOrders((prev) =>
            prev.map((o) => ((o.id || o._id) === updatedId ? { ...o, ...updatedPayload } : o))
          );

          if (
            updatedPayload.status === 'cancelled' &&
            !cancelledAlertedRef.current.has(String(updatedId))
          ) {
            cancelledAlertedRef.current.add(String(updatedId));
            const orderNum =
              updatedPayload.billNumber ||
              (updatedPayload.orderNumber ? `ORD-${updatedPayload.orderNumber}` : String(updatedId).slice(-5));
            playBellSound(1).catch(() => { });
            toast.error(`Order #${orderNum} was cancelled by customer`, {
              icon: '⚠️',
              duration: 6000,
            });
          }
        }
      }
      fetchOrders(true);
      if (refetchLiveOrdersRef.current) {
        refetchLiveOrdersRef.current(true);
      }
    },
  });

  useEffect(() => {
    refetchLiveOrdersRef.current = refetchLiveOrders;
  }, [refetchLiveOrders]);

  // ─── Search / Verify Bill Number ───
  const handleSearchBill = async (e) => {
    if (e) e.preventDefault();
    const query = searchBillQuery.trim();
    if (!query) {
      setSearchedOrder(null);
      setSearchError(null);
      return;
    }

    setSearchLoading(true);
    setSearchError(null);
    setSearchedOrder(null);

    try {
      const res = await axiosInstance.get(`/staff/orders/lookup/${encodeURIComponent(query)}`);
      if (res?.data?.data && resolveOrderType(res.data.data) === 'takeaway' && isVisibleStaffOrder(res.data.data)) {
        setSearchedOrder(res.data.data);
      } else {
        setSearchError('No takeaway order found for this bill number');
      }
    } catch (err) {
      const msg = err.response?.data?.message || 'No order found for this bill number';
      setSearchError(msg);
    } finally {
      setSearchLoading(false);
    }
  };

  const handleClearSearch = () => {
    setSearchBillQuery('');
    setSearchedOrder(null);
    setSearchError(null);
    if (searchInputRef.current) searchInputRef.current.focus();
  };

  // ─── Mark as Handed Over Handler ───
  const handleHandover = async (orderId) => {
    setActionLoadingId(orderId);
    try {
      await axiosInstance.patch(`/staff/orders/${orderId}/handover`);
      toast.success('✅ Parcel marked as Handed Over!');
      setConfirmingHandoverOrder(null);

      // Refresh orders and update searched card if applicable
      fetchOrders(true);
      if (searchedOrder && searchedOrder.id === orderId) {
        setSearchedOrder({
          ...searchedOrder,
          status: 'handed_over',
          handedOverAt: new Date().toISOString(),
        });
      }
    } catch (err) {
      const status = err.response?.status;
      const msg = err.response?.data?.message || 'Failed to complete handover';
      if (status === 409) {
        toast.error(`⚠️ ${msg}`);
        if (searchedOrder && searchedOrder.id === orderId) {
          setSearchedOrder({
            ...searchedOrder,
            status: 'handed_over',
            handedOverAt: err.response?.data?.data?.handedOverAt || new Date().toISOString(),
          });
        }
      } else {
        toast.error(msg);
      }
    } finally {
      setActionLoadingId(null);
    }
  };

  // ─── Mark as Paid / Settle Payment Modal ───
  const [actionLoadingPaidId, setActionLoadingPaidId] = useState(null);
  const [settleOrder, setSettleOrder] = useState(null);
  const [settleMode, setSettleMode] = useState('cash');
  const [settleSplitPreset, setSettleSplitPreset] = useState('cash_upi');
  const [settleSplit, setSettleSplit] = useState({ cash: '', upi: '', card: '' });

  const openSettleModal = (orderOrId) => {
    const targetId = typeof orderOrId === 'object' ? (orderOrId?.id || orderOrId?._id) : orderOrId;
    const found =
      typeof orderOrId === 'object'
        ? orderOrId
        : [...takeawayOrders, ...liveOrders, searchedOrder, confirmingHandoverOrder]
            .filter(Boolean)
            .find((o) => (o.id || o._id) === targetId);
    if (!found) return;
    setSettleOrder(found);
    setSettleMode('cash');
    setSettleSplitPreset('cash_upi');
    setSettleSplit({ cash: '', upi: '', card: '' });
  };

  const handleMarkPaid = (orderOrId) => {
    openSettleModal(orderOrId);
  };

  const handleSplitFieldChange = (field, rawVal) => {
    const total = Number(Number(settleOrder?.totalAmount || 0).toFixed(2));
    const pairMap = {
      cash_upi: ['cash', 'upi'],
      cash_card: ['cash', 'card'],
      upi_card: ['upi', 'card'],
    };
    const activePair = pairMap[settleSplitPreset] || ['cash', 'upi'];
    const num = rawVal === '' ? 0 : Math.max(0, Math.min(total, Number(rawVal) || 0));
    const remaining = rawVal === '' ? '' : Math.max(0, Number((total - num).toFixed(2))).toString();
    const otherField = activePair[0] === field ? activePair[1] : activePair[0];

    setSettleSplit((prev) => ({
      ...prev,
      [field]: rawVal,
      ...(activePair.includes(field) ? { [otherField]: remaining } : {}),
    }));
  };

  const handleConfirmSettlePayment = async () => {
    if (!settleOrder) return;
    const orderId = settleOrder.id || settleOrder._id;
    const total = Number(Number(settleOrder.totalAmount || 0).toFixed(2));

    let payload = { paymentMode: settleMode };
    if (settleMode === 'split') {
      const cashAmt = Number(Number(settleSplit.cash || 0).toFixed(2));
      const upiAmt = Number(Number(settleSplit.upi || 0).toFixed(2));
      const cardAmt = Number(Number(settleSplit.card || 0).toFixed(2));
      const nonZero = [cashAmt, upiAmt, cardAmt].filter((v) => v > 0).length;
      const sum = Number((cashAmt + upiAmt + cardAmt).toFixed(2));
      if (nonZero < 2) {
        toast.error('Please enter amounts for at least 2 payment methods.');
        return;
      }
      if (sum !== total) {
        toast.error(`Split total (₹${sum.toFixed(2)}) must equal ₹${total.toFixed(2)}.`);
        return;
      }
      payload = {
        paymentMode: 'split',
        paymentSplit: {
          ...(cashAmt > 0 ? { cash: cashAmt } : {}),
          ...(upiAmt > 0 ? { upi: upiAmt } : {}),
          ...(cardAmt > 0 ? { card: cardAmt } : {}),
        },
      };
    }

    setActionLoadingPaidId(orderId);
    try {
      const res = await axiosInstance.patch(`/staff/orders/${orderId}/pay`, payload);
      const updated = res?.data?.data || {};
      toast.success('✅ Order marked as Paid!');
      setSettleOrder(null);
      fetchOrders(true);
      refetchLiveOrders(true);
      if (searchedOrder && (searchedOrder.id === orderId || searchedOrder._id === orderId)) {
        setSearchedOrder({
          ...searchedOrder,
          paymentStatus: 'paid',
          paymentMode: updated.paymentMode || payload.paymentMode,
          paymentSplit: updated.paymentSplit ?? payload.paymentSplit ?? null,
        });
      }
      if (confirmingHandoverOrder && (confirmingHandoverOrder.id === orderId || confirmingHandoverOrder._id === orderId)) {
        setConfirmingHandoverOrder({
          ...confirmingHandoverOrder,
          paymentStatus: 'paid',
          paymentMode: updated.paymentMode || payload.paymentMode,
          paymentSplit: updated.paymentSplit ?? payload.paymentSplit ?? null,
        });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update payment status');
    } finally {
      setActionLoadingPaidId(null);
    }
  };

  // ─── Takeaway Status Progression Handler (reuses kitchen status handler/endpoint) ───
  const handleTakeawayStatusChange = async (orderId, newStatus) => {
    setTakeawayStatusLoadingId(orderId);
    try {
      await handleKitchenStatusChange(orderId, newStatus);
      setTakeawayOrders((prev) =>
        prev.map((o) => ((o.id || o._id) === orderId ? { ...o, status: newStatus } : o))
      );
      if (searchedOrder && (searchedOrder.id || searchedOrder._id) === orderId) {
        setSearchedOrder((prev) => (prev ? { ...prev, status: newStatus } : prev));
      }
    } catch {
      // Error toast already handled by useStaffOrderStream
    } finally {
      setTakeawayStatusLoadingId(null);
    }
  };

  // ─── Print 80mm KOT Ticket ───
  const handlePrintKot = useCallback(
    async (ord) => {
      if (!ord) return;
      const targetId = ord.id || ord._id;
      const staffName = staffUser?.name || 'Staff';
      let nextCount = (Number(ord.kotCount) || 0) + 1;

      if (targetId) {
        try {
          const res = await axiosInstance.patch(`/staff/orders/${targetId}/kot`);
          const data = res?.data?.data;
          if (data) {
            nextCount = Number(data.kotCount) || nextCount;
            setTakeawayOrders((prev) =>
              prev.map((o) =>
                (o.id || o._id) === targetId
                  ? { ...o, kotCount: nextCount, kotPrintedAt: data.kotPrintedAt }
                  : o
              )
            );
            setSearchedOrder((prev) =>
              prev && (prev.id || prev._id) === targetId
                ? { ...prev, kotCount: nextCount, kotPrintedAt: data.kotPrintedAt }
                : prev
            );
            refetchLiveOrdersRef.current?.(true);
          }
        } catch {
          toast.error('Could not record KOT print count');
        }
      }

      await printKotOrder(
        { ...ord, kotCount: nextCount },
        { staffName }
      );
    },
    [staffUser?.name]
  );

  // ─── Filtered Lists (strictly takeaway, today IST, excluding unpaid UPI) ───
  const strictTakeawayOrders = takeawayOrders
    .filter(
      (ord) =>
        resolveOrderType(ord) === 'takeaway' &&
        isVisibleStaffOrder(ord) &&
        isOrderVisibleNow(ord)
    )
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  const displayedTakeawayOrders = strictTakeawayOrders.filter((ord) => {
    if (takeawayFilter === 'pending') return ord.status !== 'handed_over';
    if (takeawayFilter === 'handed_over') return ord.status === 'handed_over';
    return true;
  });

  // ─── Derive Dine-in Orders from liveOrders (strictly dine-in, today IST or active <24h, excluding unpaid UPI) ───
  const rawDineInOrders = liveOrders
    .filter(
      (ord) =>
        resolveOrderType(ord) === 'dine-in' &&
        isVisibleStaffOrder(ord) &&
        isOrderVisibleNow(ord)
    )
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  const displayedDineInOrders = rawDineInOrders.filter((ord) => {
    if (dineInFilter !== 'all' && ord.paymentStatus !== dineInFilter) return false;
    if (!dineInSearch.trim()) return true;
    const q = dineInSearch.trim().toLowerCase();
    const billNum = (ord.billNumber || `ORD-${ord.orderNumber}` || '').toLowerCase();
    const name = (ord.customerName || ord.user?.name || '').toLowerCase();
    const phone = (ord.customerPhone || ord.user?.phone || '').toLowerCase();
    const tableNum = String(ord.tableNumber || ord.tableNo || '').toLowerCase();
    return (
      billNum.includes(q) ||
      name.includes(q) ||
      phone.includes(q) ||
      tableNum.includes(q)
    );
  });

  // Handle Dine-in Order status transitions
  const handleDineInStatusChange = async (orderId, newStatus) => {
    setDineInActionLoadingId(orderId);
    try {
      await handleKitchenStatusChange(orderId, newStatus);
    } catch {
      // Error toast already handled by useOrderStream
    } finally {
      setDineInActionLoadingId(null);
    }
  };

  // Strict delivery feed (only delivery, today IST or active <24h, excluding unpaid UPI, newest first)
  const deliveryOrders = liveOrders
    .filter(
      (ord) =>
        resolveOrderType(ord) === 'delivery' &&
        isVisibleStaffOrder(ord) &&
        isOrderVisibleNow(ord)
    )
    .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

  // Count Badges for Tabs (active orders today IST per type)
  const pendingTakeawayCount = strictTakeawayOrders.filter((o) => isActiveOrderStatus(o.status)).length;
  const pendingDineInCount = rawDineInOrders.filter((o) => isActiveOrderStatus(o.status)).length;
  const pendingDeliveryCount = deliveryOrders.filter((o) => isActiveOrderStatus(o.status)).length;

  return (
    <main className="min-h-screen bg-stone-50 text-stone-900 pb-24 xl:pb-0 pt-4 sm:pt-6 font-sans">
      <div className="container max-w-7xl mx-auto px-4">
        {/* ── Page Header & Controls: Compact row on mobile ── */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-stone-900 tracking-tight">
              Staff Counter Orders
            </h1>
            {/* WebSocket Live Indicator */}
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${isSocketLive
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-700 border-amber-200'
                }`}
            >
              <Radio size={12} className={isSocketLive ? 'animate-pulse text-emerald-600' : 'text-amber-600'} />
              <span className="hidden sm:inline">{isSocketLive ? 'Live Sync' : 'Polling (10s)'}</span>
              <span className="sm:hidden">{isSocketLive ? 'Live' : 'Poll'}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <AdminSoundStatusPill
              bothActive={bothActive}
              needsUnlock={needsUnlock}
              testingSound={testingSound}
              onEnable={enableSoundAlerts}
            />
            <button
              onClick={() => {
                fetchOrders(false);
                refetchLiveOrders(false);
              }}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-stone-200 rounded-xl text-stone-700 font-semibold text-xs sm:text-sm shadow-sm hover:bg-stone-50 transition active:scale-95 disabled:opacity-50 min-h-[40px]"
              title="Manual Refresh"
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin text-amber-600' : 'text-stone-500'} />
              <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
            </button>
            {lastUpdated && (
              <span className="text-xs text-stone-400 font-medium hidden md:inline">
                {lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            )}
          </div>
        </div>

        <AdminSoundBanner
          needsUnlock={needsUnlock}
          soundBlocked={soundBlocked}
          isPushDenied={isPushDenied}
          isIosNonStandalone={isIosNonStandalone}
          testingSound={testingSound}
          onEnable={enableSoundAlerts}
        />

        {/* ── Desktop Tab Switcher (xl screens only) ── */}
        <div className="hidden xl:flex bg-stone-200/70 p-1.5 rounded-2xl gap-2 mb-6 max-w-2xl">
          <button
            type="button"
            onClick={() => handleTabChange('takeaway')}
            className={`flex-1 py-2.5 px-3 min-h-[44px] rounded-xl font-bold text-sm flex items-center justify-center gap-2 clay-btn ${activeTab === 'takeaway'
              ? 'clay-gold clay-active text-stone-900'
              : 'clay-light text-stone-600'
              }`}
          >
            <Package size={17} />
            <span>Takeaway</span>
            <span
              className={`text-xs px-2 py-0.5 rounded-full font-extrabold ${activeTab === 'takeaway' ? 'bg-amber-600 text-amber-100' : 'bg-stone-300 text-stone-700'
                }`}
            >
              {pendingTakeawayCount}
            </span>
            {unseenCounts.takeaway > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full font-black bg-rose-500 text-white animate-pulse">
                +{unseenCounts.takeaway} New
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('dine-in')}
            className={`flex-1 py-2.5 px-3 min-h-[44px] rounded-xl font-bold text-sm flex items-center justify-center gap-2 clay-btn ${activeTab === 'dine-in'
              ? 'clay-gold clay-active text-stone-900'
              : 'clay-light text-stone-600'
              }`}
          >
            <UtensilsCrossed size={17} />
            <span>Dine-in</span>
            <span
              className={`text-xs px-2 py-0.5 rounded-full font-extrabold ${activeTab === 'dine-in' ? 'bg-amber-600 text-amber-100' : 'bg-stone-300 text-stone-700'
                }`}
            >
              {pendingDineInCount}
            </span>
            {unseenCounts['dine-in'] > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full font-black bg-rose-500 text-white animate-pulse">
                +{unseenCounts['dine-in']} New
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => handleTabChange('kitchen')}
            className={`flex-1 py-2.5 px-3 min-h-[44px] rounded-xl font-bold text-sm flex items-center justify-center gap-2 clay-btn ${activeTab === 'kitchen'
              ? 'clay-gold clay-active text-stone-900'
              : 'clay-light text-stone-600'
              }`}
          >
            <ChefHat size={17} />
            <span>Online Order</span>
            <span
              className={`text-xs px-2 py-0.5 rounded-full font-extrabold ${activeTab === 'kitchen' ? 'bg-amber-600 text-amber-100' : 'bg-stone-300 text-stone-700'
                }`}
            >
              {pendingDeliveryCount}
            </span>
            {unseenCounts.kitchen > 0 && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full font-black bg-rose-500 text-white animate-pulse">
                +{unseenCounts.kitchen} New
              </span>
            )}
          </button>
        </div>

        {/* ── Single-Column Tabs (Takeaway / Dine-in) & 2-Column Online Order Tab ── */}
        <div>
          {/* ═══════════════════════════════════════════════════════════════
              TAB 1: TAKEAWAY (Bill Lookup & Handover Flow — single column)
          ═══════════════════════════════════════════════════════════════ */}
          {activeTab === 'takeaway' && (
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 border border-stone-200">
                {['live', 'history'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTabViewMode((prev) => ({ ...prev, takeaway: mode }))}
                    className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-extrabold capitalize transition cursor-pointer ${tabViewMode.takeaway === mode
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                      }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              {tabViewMode.takeaway === 'history' ? (
                <OrderHistory orderType="takeaway" title="Takeaway Order History" />
              ) : (
                <div className="space-y-6">
                  {/* 1. Sticky Bill Number Lookup Card */}
                  <div className="sticky top-0 z-10 bg-stone-50 pt-2 pb-3 -mx-4 px-4">
                    <Card className="p-4 sm:p-6 border-amber-200 bg-gradient-to-b from-amber-50/40 via-white to-white shadow-sm">
                      <div className="max-w-3xl">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-7 h-7 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center font-bold">
                            <Search size={16} />
                          </div>
                          <h2 className="text-base sm:text-lg md:text-xl font-bold text-stone-900">
                            Verify Customer Bill Number
                          </h2>
                        </div>
                        <p className="text-stone-600 text-xs sm:text-sm mb-3">
                          Enter bill or order number to pull the verified ticket and hand over the parcel.
                        </p>

                        <form onSubmit={handleSearchBill} className="flex flex-col sm:flex-row gap-2.5">
                          <div className="relative flex-1">
                            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" size={18} />
                            <input
                              ref={searchInputRef}
                              type="text"
                              id="staff-bill-search-input"
                              value={searchBillQuery}
                              onChange={(e) => setSearchBillQuery(e.target.value)}
                              placeholder="e.g. ORD-1001 or 1001"
                              className="w-full pl-10 pr-9 py-3 rounded-xl border-2 border-stone-300 bg-white text-stone-900 text-base font-bold tracking-wide placeholder-stone-400 shadow-sm focus:outline-none focus:ring-4 focus:ring-amber-500/20 focus:border-amber-500 transition"
                            />
                            {searchBillQuery && (
                              <button
                                type="button"
                                onClick={handleClearSearch}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 transition"
                                title="Clear search"
                              >
                                <X size={16} />
                              </button>
                            )}
                          </div>
                          <button
                            type="submit"
                            disabled={searchLoading || !searchBillQuery.trim()}
                            className="clay-btn clay-gold px-5 py-3 min-h-[48px] font-bold text-sm sm:text-base disabled:opacity-50 flex items-center justify-center gap-2 sm:min-w-[140px]"
                          >
                            {searchLoading ? (
                              <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                            ) : (
                              <>
                                <ShieldCheck size={18} />
                                <span>Verify Bill</span>
                              </>
                            )}
                          </button>
                        </form>

                        {/* Not Found Alert */}
                        {searchError && (
                          <div className="mt-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-start gap-2.5 animate-fadeIn">
                            <AlertCircle className="text-rose-500 mt-0.5 flex-shrink-0" size={16} />
                            <div>
                              <h4 className="font-bold text-xs sm:text-sm">Order Verification Failed</h4>
                              <p className="text-xs text-rose-700 mt-0.5">{searchError}</p>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Search Result Detail Card */}
                      {searchedOrder && (
                        <div className="mt-4 pt-4 border-t border-stone-200 animate-fadeIn">
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-bold text-stone-400 uppercase tracking-wider">
                              Verified Result Ticket
                            </span>
                            <button
                              onClick={handleClearSearch}
                              className="text-xs font-semibold text-stone-500 hover:text-stone-900"
                            >
                              Close Card
                            </button>
                          </div>
                          <TakeawayOrderCard
                            order={searchedOrder}
                            isHighlighted={true}
                            onStartHandover={setConfirmingHandoverOrder}
                            onMarkPaid={handleMarkPaid}
                            actionLoadingPaidId={actionLoadingPaidId}
                            onStatusChange={handleTakeawayStatusChange}
                            statusLoadingId={takeawayStatusLoadingId}
                            onViewBill={(ord) => setBillModalOrder({ ...ord, orderType: ord.orderType || 'takeaway' })}
                            onPrintKot={handlePrintKot}
                          />
                        </div>
                      )}
                    </Card>
                  </div>

                  {/* 2. Today's Takeaway Orders List */}
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <h3 className="text-lg sm:text-xl font-bold text-stone-900">Today's Takeaway Orders</h3>
                        <p className="text-stone-500 text-xs mt-0.5">
                          Orders placed today for counter pickup (newest first)
                        </p>
                      </div>

                      {/* Filter Chips: horizontal scrollable with snap */}
                      <div className="flex overflow-x-auto gap-2 pb-1 snap-x no-scrollbar">
                        {[
                          { key: 'pending', label: 'Pending Handover' },
                          { key: 'handed_over', label: 'Handed Over' },
                          { key: 'all', label: 'All Today' },
                        ].map((f) => (
                          <button
                            key={f.key}
                            onClick={() => setTakeawayFilter(f.key)}
                            className={`snap-start flex-shrink-0 min-h-[44px] flex items-center px-4 py-2 rounded-full text-sm font-semibold transition clay-btn ${takeawayFilter === f.key
                              ? 'clay-dark clay-active'
                              : 'clay-light'
                              }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {loading ? (
                      <div className="py-20 text-center">
                        <span className="w-8 h-8 border-3 border-amber-500 border-t-transparent rounded-full animate-spin inline-block mb-3" />
                        <p className="text-stone-500 text-sm font-medium">Loading takeaway orders…</p>
                      </div>
                    ) : displayedTakeawayOrders.length === 0 ? (
                      <Card className="p-10 text-center text-stone-500">
                        <ShoppingBag size={36} className="mx-auto mb-3 text-stone-400 stroke-1" />
                        <h4 className="font-bold text-base text-stone-700">No Takeaway Orders</h4>
                        <p className="text-xs text-stone-400 mt-1 max-w-sm mx-auto">
                          No takeaway orders matching this filter were placed today.
                        </p>
                      </Card>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                        {displayedTakeawayOrders.map((ord) => (
                          <TakeawayOrderCard
                            key={ord.id || ord._id}
                            order={ord}
                            onStartHandover={setConfirmingHandoverOrder}
                            onMarkPaid={handleMarkPaid}
                            actionLoadingPaidId={actionLoadingPaidId}
                            onStatusChange={handleTakeawayStatusChange}
                            statusLoadingId={takeawayStatusLoadingId}
                            onViewBill={(o) => setBillModalOrder({ ...o, orderType: o.orderType || 'takeaway' })}
                            onPrintKot={handlePrintKot}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════
                TAB 2: DINE-IN (Live Customer Orders & Payment Status)
            ═══════════════════════════════════════════════════════════════ */}
          {activeTab === 'dine-in' && (
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 border border-stone-200">
                {['live', 'history'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTabViewMode((prev) => ({ ...prev, 'dine-in': mode }))}
                    className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-extrabold capitalize transition cursor-pointer ${tabViewMode['dine-in'] === mode
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                      }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              {tabViewMode['dine-in'] === 'history' ? (
                <OrderHistory orderType="dine-in" title="Dine-in Order History" />
              ) : (
                <div className="space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg sm:text-xl md:text-2xl font-bold text-stone-900">
                        Today's Dine-in Food Orders
                      </h2>
                      <p className="text-stone-500 text-xs mt-0.5">
                        Manage live dine-in orders, payment status, and bill printing.
                      </p>
                    </div>

                    {/* Payment Filter Chips: horizontal scrollable with snap */}
                    <div className="flex overflow-x-auto gap-2 pb-1 snap-x no-scrollbar">
                      {[
                        { key: 'all', label: 'All Orders' },
                        { key: 'paid', label: 'Paid' },
                        { key: 'pending', label: 'Pending' },
                        { key: 'cod', label: 'COD / Counter' },
                      ].map((f) => (
                        <button
                          key={f.key}
                          onClick={() => setDineInFilter(f.key)}
                          className={`snap-start flex-shrink-0 min-h-[44px] flex items-center px-4 py-2 rounded-full text-sm font-semibold transition clay-btn ${dineInFilter === f.key
                            ? 'clay-dark clay-active'
                            : 'clay-light'
                            }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* ── Dine-in Search Box ── */}
                  <div className="relative">
                    <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400" size={17} />
                    <input
                      type="text"
                      value={dineInSearch}
                      onChange={(e) => setDineInSearch(e.target.value)}
                      placeholder="Search by bill no, name, phone, or table…"
                      className="w-full pl-10 pr-9 py-3 rounded-xl border-2 border-stone-200 bg-white text-stone-900 text-sm font-medium placeholder-stone-400 focus:outline-none focus:ring-3 focus:ring-amber-500/20 focus:border-amber-500 transition"
                    />
                    {dineInSearch && (
                      <button
                        type="button"
                        onClick={() => setDineInSearch('')}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 transition"
                      >
                        <X size={16} />
                      </button>
                    )}
                  </div>

                  {liveLoading ? (
                    <div className="py-20 text-center">
                      <span className="w-8 h-8 border-3 border-amber-500 border-t-transparent rounded-full animate-spin inline-block mb-3" />
                      <p className="text-stone-500 text-sm font-medium">Loading dine-in orders…</p>
                    </div>
                  ) : displayedDineInOrders.length === 0 ? (
                    <Card className="p-10 text-center text-stone-500">
                      <UtensilsCrossed size={36} className="mx-auto mb-3 text-stone-400 stroke-1" />
                      <h4 className="font-bold text-base text-stone-700">
                        {dineInSearch ? 'No orders match your search' : 'No Dine-in Orders Today'}
                      </h4>
                      <p className="text-xs text-stone-400 mt-1 max-w-sm mx-auto">
                        {dineInSearch
                          ? `No dine-in orders found for "${dineInSearch}".`
                          : 'No dine-in orders have been placed for this filter today.'}
                      </p>
                    </Card>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                      {displayedDineInOrders.map((ord) => (
                        <DineInOrderCard
                          key={ord.id || ord._id}
                          order={ord}
                          onStatusChange={handleDineInStatusChange}
                          actionLoadingId={dineInActionLoadingId}
                          onMarkPaid={handleMarkPaid}
                          actionLoadingPaidId={actionLoadingPaidId}
                          onViewBill={(o) => setBillModalOrder({ ...o, orderType: 'dine-in' })}
                          onPrintKot={handlePrintKot}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ═══════════════════════════════════════════════════════════════
              TAB 3: ONLINE ORDER (Delivery Monitor + Kitchen Display)
          ═══════════════════════════════════════════════════════════════ */}
          {activeTab === 'kitchen' && (
            <div className="space-y-4">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-200/70 border border-stone-200">
                {['live', 'history'].map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setTabViewMode((prev) => ({ ...prev, kitchen: mode }))}
                    className={`min-h-[36px] px-4 py-1.5 rounded-lg text-xs font-extrabold capitalize transition cursor-pointer ${tabViewMode.kitchen === mode
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                      }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              {tabViewMode.kitchen === 'history' ? (
                <OrderHistory orderType="delivery" title="Online Order History" />
              ) : (
                <div className="grid grid-cols-1 xl:grid-cols-[1.2fr_1fr] gap-6 items-start">
                  <OrderMonitor
                    orderType="delivery"
                    title="Online Order Monitoring"
                    orders={deliveryOrders}
                    loading={liveLoading}
                    onPrintKot={handlePrintKot}
                  />
                  <LiveKitchen
                    orders={deliveryOrders}
                    loading={liveLoading}
                    onStatusChange={handleKitchenStatusChange}
                    onPrintKot={handlePrintKot}
                    role="staff"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Fixed Bottom Tab Bar for below-xl screens ── */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 xl:hidden bg-white/95 backdrop-blur-md border-t border-stone-200 flex p-1 pb-[calc(4px+env(safe-area-inset-bottom))] shadow-lg gap-1">
        <button
          type="button"
          onClick={() => handleTabChange('takeaway')}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 min-h-[52px] rounded-xl text-[11px] font-bold transition-all ${activeTab === 'takeaway' ? 'clay-btn clay-gold clay-active text-stone-900' : 'text-stone-500 hover:text-stone-800'
            }`}
        >
          <div className="relative">
            <Package size={20} />
            {pendingTakeawayCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full leading-tight">
                {pendingTakeawayCount}
              </span>
            )}
            {unseenCounts.takeaway > 0 && (
              <span className="absolute -top-2.5 -left-2 bg-rose-500 text-white text-[9px] font-black px-1.5 py-0.2 rounded-full leading-tight animate-bounce">
                +{unseenCounts.takeaway}
              </span>
            )}
          </div>
          <span>Takeaway</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('dine-in')}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 min-h-[52px] rounded-xl text-[11px] font-bold transition-all ${activeTab === 'dine-in' ? 'clay-btn clay-gold clay-active text-stone-900' : 'text-stone-500 hover:text-stone-800'
            }`}
        >
          <div className="relative">
            <UtensilsCrossed size={20} />
            {pendingDineInCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full leading-tight">
                {pendingDineInCount}
              </span>
            )}
            {unseenCounts['dine-in'] > 0 && (
              <span className="absolute -top-2.5 -left-2 bg-rose-500 text-white text-[9px] font-black px-1.5 py-0.2 rounded-full leading-tight animate-bounce">
                +{unseenCounts['dine-in']}
              </span>
            )}
          </div>
          <span>Dine-in</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('kitchen')}
          className={`flex-1 flex flex-col items-center justify-center gap-0.5 py-2 min-h-[52px] rounded-xl text-[11px] font-bold transition-all ${activeTab === 'kitchen' ? 'clay-btn clay-gold clay-active text-stone-900' : 'text-stone-500 hover:text-stone-800'
            }`}
        >
          <div className="relative">
            <ChefHat size={20} />
            {pendingDeliveryCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-amber-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full leading-tight">
                {pendingDeliveryCount}
              </span>
            )}
            {unseenCounts.kitchen > 0 && (
              <span className="absolute -top-2.5 -left-2 bg-rose-500 text-white text-[9px] font-black px-1.5 py-0.2 rounded-full leading-tight animate-bounce">
                +{unseenCounts.kitchen}
              </span>
            )}
          </div>
          <span>Online Order</span>
        </button>
      </nav>

      {/* ── Bottom-Sheet Handover Confirmation Modal ── */}
      {confirmingHandoverOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs animate-fadeIn"
          onClick={(e) => {
            if (e.target === e.currentTarget && !actionLoadingId) {
              setConfirmingHandoverOrder(null);
            }
          }}
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white fixed sm:relative inset-x-0 bottom-0 sm:inset-auto rounded-t-3xl sm:rounded-3xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl border border-stone-200 overflow-hidden animate-slideUp sm:animate-scaleUp p-5 sm:p-6 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center font-bold">
                  <CheckCircle2 size={22} />
                </div>
                <div>
                  <h3 className="font-extrabold text-stone-900 text-lg">Confirm Handover</h3>
                  <p className="text-xs text-stone-500">Handing parcel over to customer</p>
                </div>
              </div>
              <button
                onClick={() => setConfirmingHandoverOrder(null)}
                disabled={!!actionLoadingId}
                className="p-2 rounded-full hover:bg-stone-100 text-stone-400 hover:text-stone-700 transition"
                aria-label="Close confirmation"
              >
                <X size={20} />
              </button>
            </div>

            <div className="bg-stone-50 rounded-2xl p-4 border border-stone-100 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-stone-500 text-xs">Bill / Order:</span>
                <span className="font-mono font-extrabold text-stone-900 text-base">
                  {confirmingHandoverOrder.billNumber || `#ORD-${confirmingHandoverOrder.orderNumber}`}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 text-xs">Customer:</span>
                <span className="font-bold text-stone-900">
                  {confirmingHandoverOrder.customerName || 'Customer'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-stone-500 text-xs">Total Amount:</span>
                <span className="font-extrabold text-stone-900">
                  ₹{Number(confirmingHandoverOrder.totalAmount || 0).toLocaleString('en-IN')}
                </span>
              </div>
            </div>

            {['pending', 'cod'].includes(confirmingHandoverOrder.paymentStatus) && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-semibold">
                <div className="flex items-center gap-2">
                  <AlertTriangle size={16} className="text-amber-600 flex-shrink-0" />
                  <span>Payment is {confirmingHandoverOrder.paymentStatus === 'cod' ? 'COD' : 'PENDING'}! Collect ₹{confirmingHandoverOrder.totalAmount} before parcel handover.</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleMarkPaid(confirmingHandoverOrder.id)}
                  disabled={actionLoadingPaidId === confirmingHandoverOrder.id}
                  className="clay-btn clay-gold text-xs font-bold px-3 py-1.5 rounded-lg flex items-center justify-center gap-1 shrink-0 self-end sm:self-auto shadow-xs disabled:opacity-50"
                >
                  <CheckCircle2 size={13} />
                  <span>Mark as Paid</span>
                </button>
              </div>
            )}

            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={() => handleHandover(confirmingHandoverOrder.id)}
                disabled={actionLoadingId === confirmingHandoverOrder.id}
                className="clay-btn clay-success w-full py-3 min-h-[52px] text-base font-bold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {actionLoadingId === confirmingHandoverOrder.id ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <CheckCircle2 size={18} />
                    <span>Confirm & Mark Handed Over</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingHandoverOrder(null)}
                disabled={actionLoadingId === confirmingHandoverOrder.id}
                className="clay-btn clay-light w-full py-3 min-h-[52px] text-base font-semibold flex items-center justify-center"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {settleOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => !actionLoadingPaidId && setSettleOrder(null)}
        >
          <div
            className="clay-card max-w-md w-full p-6 space-y-4 shadow-2xl border border-[#e6d5b8] bg-[#fffdf9]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-extrabold text-[#2a1a10]">
                  Settle Payment — #{settleOrder.orderNumber || String(settleOrder.id || settleOrder._id).slice(-5)}
                </h3>
                <p className="text-sm font-bold text-[#9c6f2e] mt-0.5">
                  Total Amount: ₹{Number(settleOrder.totalAmount || 0).toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettleOrder(null)}
                disabled={Boolean(actionLoadingPaidId)}
                className="p-1.5 rounded-lg text-[#5c3d28] hover:bg-[#f3e5cc]"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { key: 'cash', label: 'Cash' },
                { key: 'upi', label: 'UPI' },
                { key: 'card', label: 'Card' },
                { key: 'split', label: 'Split' },
              ].map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setSettleMode(m.key)}
                  className={`py-2.5 px-3 rounded-xl text-sm font-bold border transition-all ${
                    settleMode === m.key
                      ? 'bg-[#2a1a10] text-[#f5d08a] border-[#2a1a10] shadow-sm'
                      : 'bg-white text-[#2a1a10] border-[#e6d5b8] hover:bg-[#faf3e6]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {settleMode === 'split' && (
              <div className="space-y-3 p-3.5 rounded-xl bg-[#faf3e6] border border-[#e6d5b8]">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: 'cash_upi', label: 'Cash + UPI' },
                    { key: 'cash_card', label: 'Cash + Card' },
                    { key: 'upi_card', label: 'UPI + Card' },
                  ].map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => {
                        setSettleSplitPreset(p.key);
                        setSettleSplit({ cash: '', upi: '', card: '' });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                        settleSplitPreset === p.key
                          ? 'bg-[#9c6f2e] text-white border-[#9c6f2e]'
                          : 'bg-white text-[#5c3d28] border-[#e6d5b8]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(['cash', 'upi', 'card']).map((field) => {
                    const pairFields =
                      settleSplitPreset === 'cash_upi'
                        ? ['cash', 'upi']
                        : settleSplitPreset === 'cash_card'
                        ? ['cash', 'card']
                        : ['upi', 'card'];
                    const isHighlighted = pairFields.includes(field);
                    return (
                      <label key={field} className="block">
                        <span className="text-xs font-bold uppercase tracking-wide text-[#5c3d28]">
                          {field === 'upi' ? 'UPI' : field.charAt(0).toUpperCase() + field.slice(1)} (₹)
                        </span>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          value={settleSplit[field]}
                          onChange={(e) => handleSplitFieldChange(field, e.target.value)}
                          className={`mt-1 w-full px-2.5 py-2 rounded-lg border text-sm font-bold text-[#2a1a10] bg-white focus:outline-none focus:ring-2 focus:ring-[#c9963a] ${
                            isHighlighted ? 'border-[#c9963a]' : 'border-[#e6d5b8] opacity-80'
                          }`}
                        />
                      </label>
                    );
                  })}
                </div>

                {(() => {
                  const total = Number(Number(settleOrder.totalAmount || 0).toFixed(2));
                  const sum = Number(
                    (
                      (Number(settleSplit.cash) || 0) +
                      (Number(settleSplit.upi) || 0) +
                      (Number(settleSplit.card) || 0)
                    ).toFixed(2)
                  );
                  const diff = Number((total - sum).toFixed(2));
                  return (
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-[#5c3d28]">Entered: ₹{sum.toFixed(2)}</span>
                      <span className={diff === 0 ? 'text-emerald-700' : 'text-amber-700'}>
                        {diff === 0 ? 'Balanced ✓' : diff > 0 ? `Remaining: ₹${diff.toFixed(2)}` : `Over by: ₹${Math.abs(diff).toFixed(2)}`}
                      </span>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setSettleOrder(null)}
                disabled={Boolean(actionLoadingPaidId)}
                className="clay-btn clay-light flex-1 py-2.5 text-sm font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmSettlePayment}
                disabled={Boolean(actionLoadingPaidId)}
                className="clay-btn clay-gold flex-1 py-2.5 text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {actionLoadingPaidId ? (
                  <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <CheckCircle2 size={16} />
                    <span>Confirm Paid</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {billModalOrder && (
        <StaffCustomerModal
          order={billModalOrder}
          onClose={() => setBillModalOrder(null)}
        />
      )}
    </main>
  );
}

/* ─── Takeaway Order Card Component ─── */
function TakeawayOrderCard({
  order,
  isHighlighted = false,
  onStartHandover,
  onMarkPaid,
  actionLoadingPaidId,
  onStatusChange,
  statusLoadingId,
  onViewBill,
  onPrintKot,
}) {
  const orderId = order.id || order._id;
  const printableOrder = { ...order, orderType: order.orderType || 'takeaway' };
  const isHandedOver = order.status === 'handed_over';
  const isPaymentPending = order.paymentStatus === 'pending';
  const canMarkPaid = ['pending', 'cod'].includes(order.paymentStatus);
  const isMarkingPaid = actionLoadingPaidId === orderId;
  const isStatusLoading = statusLoadingId === orderId;
  const statusMeta = getStatusMeta(order.status);
  const isPendingStatus = ['pending', 'confirmed'].includes(order.status);
  const isCookingStatus = order.status === 'preparing';

  const paymentClass = PAYMENT_BADGE_CLASSES[order.paymentStatus] || PAYMENT_BADGE_CLASSES.pending;
  const statusClass = STATUS_BADGE_CLASSES[order.status] || STATUS_BADGE_CLASSES.pending;

  return (
    <Card
      className={`p-4 sm:p-5 transition-all flex flex-col justify-between ${isHighlighted
        ? 'ring-2 ring-amber-500 shadow-md bg-white'
        : isHandedOver
          ? 'bg-stone-50/70 opacity-90'
          : 'hover:border-amber-300'
        }`}
    >
      <div>
        {/* Header: Bill / Order No & Status */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-stone-100">
          <div>
            <span className="text-xs sm:text-sm font-bold text-stone-700 uppercase tracking-widest block">
              Bill / Order No
            </span>
            <div className="text-base sm:text-lg font-black text-stone-950 tracking-tight flex items-center gap-2 font-mono">
              <span>{order.billNumber || `#ORD-${order.orderNumber}`}</span>
            </div>
            <span className="text-xs sm:text-sm font-bold text-stone-700 flex items-center gap-1 mt-0.5">
              <Clock size={13} />
              {new Date(order.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${paymentClass}`}>
              {getStaffPaymentBadgeLabel(order)}
            </span>
            {canMarkPaid && onMarkPaid && (
              <button
                type="button"
                onClick={() => onMarkPaid(order.id || order._id)}
                disabled={isMarkingPaid}
                className="clay-btn clay-gold text-[11px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 shadow-xs disabled:opacity-50"
                title="Mark order as paid"
              >
                {isMarkingPaid ? (
                  <span className="w-3 h-3 border-2 border-stone-900 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <CheckCircle2 size={11} />
                )}
                <span>Mark as Paid</span>
              </button>
            )}
            <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${statusClass}`}>
              {order.status === 'handed_over' ? '✓ Handed Over' : statusMeta.label}
            </span>
          </div>
        </div>

        {/* Customer Details: Name, Phone, Location */}
        <div className="py-3.5 space-y-2 border-b border-stone-100 text-sm sm:text-base">
          <div className="flex items-center justify-between">
            <span className="text-stone-700 font-bold text-xs sm:text-sm">Customer Name:</span>
            <span className="font-bold text-stone-900">{order.customerName || 'Customer'}</span>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-stone-700 font-bold text-xs sm:text-sm">Phone Number:</span>
            {order.customerPhone ? (
              <a
                href={`tel:${order.customerPhone}`}
                className="font-bold text-amber-800 hover:text-amber-900 flex items-center gap-1 bg-amber-50 px-2.5 py-1 rounded-md min-h-[32px] text-sm sm:text-base"
                title="Tap to call customer"
              >
                <Phone size={14} />
                <span>{order.customerPhone}</span>
              </a>
            ) : (
              <span className="text-stone-600 font-semibold text-xs sm:text-sm">Not Provided</span>
            )}
          </div>
        </div>

        {/* Food Items Ordered (name x qty) */}
        <div className="py-3">
          <span className="text-xs sm:text-sm font-bold text-stone-700 uppercase tracking-wider block mb-2">
            Ordered Items
          </span>
          <div className="space-y-1.5 max-h-40 overflow-y-auto">
            {order.items?.map((it, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-stone-50 text-sm sm:text-base font-extrabold"
              >
                <span className="text-stone-950 font-extrabold">{it.name}</span>
                <span className="font-black text-amber-900 bg-amber-100 px-2.5 py-0.5 rounded-md text-sm sm:text-base">
                  × {it.quantity}
                </span>
              </div>
            ))}
          </div>
          <OrderInstructionsBox instructions={order.specialInstructions} className="mt-2.5" />
        </div>
      </div>

      {/* Footer: Bill Actions + Handover Action / Status Alert */}
      <div className="pt-3 border-t border-stone-100 mt-2 space-y-2">
        <div className="flex items-center gap-2">
          {onViewBill && (
            <button
              type="button"
              onClick={() => onViewBill(printableOrder)}
              className="clay-btn clay-light flex-1 py-2 min-h-[44px] text-xs font-bold flex items-center justify-center gap-1.5 text-stone-700"
            >
              <Receipt size={14} />
              <span>View Bill</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => printBillOrder(printableOrder)}
            className="clay-btn clay-light flex-1 py-2 min-h-[44px] text-xs font-bold flex items-center justify-center gap-1.5 text-stone-900 border border-stone-300"
          >
            <Printer size={14} />
            <span>Print Bill</span>
          </button>
          {onPrintKot && (
            <button
              type="button"
              onClick={() => onPrintKot(printableOrder)}
              className="clay-btn clay-light flex-1 py-2 min-h-[44px] text-xs font-bold flex items-center justify-center gap-1.5 text-amber-900 bg-amber-50 border border-amber-300"
            >
              <ChefHat size={14} />
              <span>Print KOT</span>
            </button>
          )}
        </div>

        {isHandedOver ? (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-2 min-h-[52px]">
            <CheckCircle2 size={18} className="text-emerald-600 flex-shrink-0" />
            <div className="text-xs">
              <span className="font-bold">Parcel Handed Over</span>
              {order.handedOverAt && (
                <span className="block text-[11px] text-emerald-700 opacity-90">
                  Time: {new Date(order.handedOverAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {isPaymentPending && (
              <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-[11px] flex items-center gap-1.5 font-medium">
                <AlertTriangle size={13} className="text-amber-600 flex-shrink-0" />
                <span>Collect payment of ₹{order.totalAmount} if not already received!</span>
              </div>
            )}

            {!isHandedOver && statusMeta.next && onStatusChange && (
              <button
                type="button"
                disabled={isStatusLoading}
                onClick={() => onStatusChange(orderId, statusMeta.next)}
                className={`clay-btn w-full py-2.5 min-h-[44px] text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 ${isPendingStatus
                  ? 'clay-gold'
                  : isCookingStatus
                    ? 'clay-gold'
                    : 'clay-success'
                  }`}
              >
                {isStatusLoading ? (
                  <span className="w-4 h-4 border-2 border-stone-900 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <>
                    <span>{statusMeta.nextLabel || `Mark ${STATUS_CONFIG[statusMeta.next]?.label}`}</span>
                    <ArrowRight size={14} />
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => onStartHandover(order)}
              className="clay-btn clay-dark w-full py-3 min-h-[52px] text-sm font-bold flex items-center justify-center gap-2"
            >
              <CheckCircle2 size={16} />
              <span>Mark as Handed Over</span>
            </button>
          </div>
        )}
      </div>
    </Card>
  );
}

/* ─── Dine-In Order Card Component (with Status Management) ─── */
function DineInOrderCard({ order, onStatusChange, actionLoadingId, onMarkPaid, actionLoadingPaidId, onViewBill, onPrintKot }) {
  const printableOrder = { ...order, orderType: 'dine-in' };
  const paymentClass = PAYMENT_BADGE_CLASSES[order.paymentStatus] || PAYMENT_BADGE_CLASSES.pending;
  const statusMeta = getStatusMeta(order.status);
  const orderId = order.id || order._id;
  const isActionLoading = actionLoadingId === orderId;
  const canMarkPaid = ['pending', 'cod'].includes(order.paymentStatus);
  const isMarkingPaid = actionLoadingPaidId === orderId;

  const tableNum =
    order.tableNumber ||
    order.tableNo ||
    order.deliveryAddress?.match(/Table\s+(\w+)/i)?.[1] ||
    order.customer_location?.match(/Table\s+(\w+)/i)?.[1];

  const items = Array.isArray(order.items)
    ? order.items
    : typeof order.items === 'string'
      ? JSON.parse(order.items || '[]')
      : [];

  const customerName = order.customerName || order.user?.name || 'Customer';
  const customerPhone = order.customerPhone || order.user?.phone;

  return (
    <Card className="p-4 sm:p-5 flex flex-col justify-between">
      <div>
        {/* Header: Table Badge, Order Type, Bill No, Time, Status & Payment Badges */}
        <div className="flex items-start justify-between gap-2 pb-3 border-b border-stone-100">
          <div>
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="px-2.5 py-0.5 rounded-md text-sm font-black bg-blue-600 text-white shadow-xs">
                {tableNum ? `Table ${tableNum}` : 'Table not set'}
              </span>
              <span className="text-xs sm:text-sm font-bold text-stone-700 uppercase tracking-widest">
                Dine-in
              </span>
            </div>
            <div className="text-base sm:text-lg font-black text-stone-950 tracking-tight font-mono">
              {order.billNumber || (order.orderNumber ? `#ORD-${order.orderNumber}` : `#${String(orderId).slice(-5)}`)}
            </div>
            <span className="text-xs sm:text-sm font-bold text-stone-700 flex items-center gap-1 mt-0.5">
              <Clock size={12} />
              {order.createdAt ? new Date(order.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : 'Just now'}
            </span>
          </div>

          <div className="flex flex-col items-end gap-1.5 shrink-0">
            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${paymentClass}`}>
              {getStaffPaymentBadgeLabel(order)}
            </span>
            {canMarkPaid && onMarkPaid && (
              <button
                type="button"
                onClick={() => onMarkPaid(orderId)}
                disabled={isMarkingPaid}
                className="clay-btn clay-gold text-[11px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 shadow-xs disabled:opacity-50"
                title="Mark order as paid"
              >
                {isMarkingPaid ? (
                  <span className="w-3 h-3 border-2 border-stone-900 border-t-transparent rounded-full animate-spin" />
                ) : (
                  <CheckCircle2 size={11} />
                )}
                <span>Mark as Paid</span>
              </button>
            )}
            <span
              className="px-2.5 py-0.5 rounded-full text-xs font-bold border inline-flex items-center gap-1"
              style={{ color: statusMeta.color, background: statusMeta.bg, borderColor: statusMeta.color + '40' }}
            >
              {statusMeta.label}
            </span>
          </div>
        </div>

        {/* Customer Details: Name & Phone */}
        <div className="py-2.5 border-b border-stone-100 flex items-center justify-between text-sm sm:text-base text-stone-900">
          <div className="min-w-0 flex-1">
            <span className="text-xs sm:text-sm text-stone-700 uppercase tracking-widest font-bold block">
              Customer
            </span>
            <span className="font-bold text-stone-900 truncate block">
              {customerName}
            </span>
          </div>
          <div className="text-right shrink-0 ml-3">
            <span className="text-xs sm:text-sm text-stone-700 uppercase tracking-widest font-bold block">
              Phone
            </span>
            {customerPhone ? (
              <a
                href={`tel:${customerPhone}`}
                className="font-bold text-amber-800 hover:text-amber-900 inline-flex items-center gap-1 bg-amber-50 px-2.5 py-0.5 rounded-md text-sm sm:text-base"
                title="Tap to call customer"
              >
                <Phone size={13} />
                <span>{customerPhone}</span>
              </a>
            ) : (
              <span className="text-stone-600 font-semibold italic text-xs sm:text-sm">No phone</span>
            )}
          </div>
        </div>

        {/* Food Items Ordered (name x qty) */}
        <div className="py-3">
          <span className="text-xs sm:text-sm font-bold text-stone-700 uppercase tracking-wider block mb-2">
            Dishes Ordered
          </span>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {items.map((it, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between py-1.5 px-3 rounded-lg bg-stone-50 text-sm sm:text-base font-extrabold"
              >
                <span className="text-stone-950 font-extrabold">{it.name}</span>
                <span className="font-black text-amber-900 bg-amber-100 px-2.5 py-0.5 rounded-md text-sm sm:text-base">
                  × {it.quantity}
                </span>
              </div>
            ))}
          </div>
          <OrderInstructionsBox instructions={order.specialInstructions} className="mt-2.5" />
        </div>
      </div>

      {/* Footer: Total + Bill & Status Buttons */}
      <div className="pt-3 border-t border-stone-100 mt-2 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs sm:text-sm font-bold text-stone-700">Total:</span>
          <span className="text-base sm:text-lg font-black text-stone-950">
            ₹{Number(order.totalAmount || 0).toLocaleString('en-IN')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {onViewBill && (
            <button
              type="button"
              onClick={() => onViewBill(printableOrder)}
              className="clay-btn clay-light flex-1 py-2 min-h-[44px] text-xs font-bold flex items-center justify-center gap-1.5 text-stone-700"
            >
              <Receipt size={14} />
              <span>View Bill</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => printBillOrder(printableOrder)}
            className="clay-btn clay-light flex-1 py-2 min-h-[44px] text-xs font-bold flex items-center justify-center gap-1.5 text-stone-900 border border-stone-300"
          >
            <Printer size={14} />
            <span>Print Bill</span>
          </button>
          {onPrintKot && (
            <button
              type="button"
              onClick={() => onPrintKot(printableOrder)}
              className="clay-btn clay-light flex-1 py-2 min-h-[44px] text-xs font-bold flex items-center justify-center gap-1.5 text-amber-900 bg-amber-50 border border-amber-300"
            >
              <ChefHat size={14} />
              <span>Print KOT</span>
            </button>
          )}
        </div>

        {statusMeta.next ? (
          <button
            type="button"
            disabled={isActionLoading}
            onClick={() => onStatusChange?.(orderId, statusMeta.next)}
            className="clay-btn clay-dark w-full py-3 min-h-[52px] text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {isActionLoading ? (
              <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <>
                <CheckCircle2 size={16} />
                <span>{statusMeta.nextLabel}</span>
              </>
            )}
          </button>
        ) : (
          <div className={`w-full py-3 min-h-[52px] rounded-xl border text-sm font-bold flex items-center justify-center gap-2 ${statusMeta.badge}`}>
            <CheckCircle2 size={16} />
            <span>{statusMeta.label}</span>
          </div>
        )}
      </div>
    </Card>
  );
}
