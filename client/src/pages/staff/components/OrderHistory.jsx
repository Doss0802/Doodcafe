import { useState, useEffect, useCallback, useRef } from 'react';
import { Calendar, History, RefreshCw, Search, X } from 'lucide-react';
import toast from 'react-hot-toast';
import axiosInstance from '../../../api/axiosInstance';
import { printBillOrder } from '../../../printer/printBill';
import OrderListView from './OrderListView';
import StaffCustomerModal from './StaffCustomerModal';

const istFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function getIstDateStr(offsetDays = 0) {
  const now = new Date();
  const todayStr = istFormatter.format(now);
  if (offsetDays === 0) return todayStr;
  const baseMs = Date.parse(`${todayStr}T00:00:00+05:30`);
  return istFormatter.format(new Date(baseMs + offsetDays * 86400000));
}

function getDaySpan(fromStr, toStr) {
  if (!fromStr || !toStr) return 0;
  const fromMs = Date.parse(`${fromStr}T00:00:00+05:30`);
  const toMs = Date.parse(`${toStr}T00:00:00+05:30`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  return Math.round((toMs - fromMs) / 86400000) + 1;
}

const DATE_PRESETS = [
  { id: 'today', label: 'Today', getRange: () => ({ from: getIstDateStr(0), to: getIstDateStr(0) }) },
  { id: 'yesterday', label: 'Yesterday', getRange: () => ({ from: getIstDateStr(-1), to: getIstDateStr(-1) }) },
  { id: '7days', label: '7 Days', getRange: () => ({ from: getIstDateStr(-6), to: getIstDateStr(0) }) },
  { id: '30days', label: '30 Days', getRange: () => ({ from: getIstDateStr(-29), to: getIstDateStr(0) }) },
  { id: 'custom', label: 'Custom', getRange: null },
];

const STATUS_PILLS = [
  { id: 'all', label: 'All' },
  { id: 'open', label: 'Open' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

export default function OrderHistory({
  orderType = 'takeaway',
  title = 'Order History',
}) {
  const todayIST = getIstDateStr(0);

  const [datePreset, setDatePreset] = useState('today');
  const [fromDate, setFromDate] = useState(todayIST);
  const [toDate, setToDate] = useState(todayIST);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, hasMore: false });
  const [summary, setSummary] = useState({ totalOrders: 0, completed: 0, cancelled: 0, open: 0 });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [billModalOrder, setBillModalOrder] = useState(null);

  const abortRef = useRef(null);

  // 400ms debounce on search input, resetting page to 1
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery((prev) => {
        if (prev !== searchInput.trim()) {
          setPage(1);
        }
        return searchInput.trim();
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Reset page when orderType changes
  useEffect(() => {
    setPage(1);
  }, [orderType]);

  const rangeValidationError = (() => {
    if (!fromDate || !toDate) return 'Select both From and To dates.';
    const span = getDaySpan(fromDate, toDate);
    if (span < 1) return '"From" date cannot be after "To" date.';
    if (span > 92) return 'Date range cannot exceed 92 days.';
    return '';
  })();

  const fetchHistory = useCallback(
    async (targetPage = page, append = targetPage > 1) => {
      if (rangeValidationError) {
        setOrders([]);
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setErrorMsg('');

      try {
        const res = await axiosInstance.get('/staff/orders/history', {
          params: {
            type: orderType,
            from: fromDate,
            to: toDate,
            status: statusFilter,
            q: debouncedQuery || undefined,
            page: targetPage,
            limit: 25,
          },
          signal: controller.signal,
        });

        const payload = res.data?.data || {};
        const nextOrders = Array.isArray(payload.orders) ? payload.orders : [];
        setOrders((prev) => (append ? [...prev, ...nextOrders] : nextOrders));
        setPagination(
          payload.pagination || { page: targetPage, limit: 25, total: nextOrders.length, hasMore: false }
        );
        if (payload.summary) {
          setSummary(payload.summary);
        }
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
          return;
        }
        const msg = err?.response?.data?.message || 'Failed to load order history';
        setErrorMsg(msg);
        toast.error(msg);
      } finally {
        if (abortRef.current === controller) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [orderType, fromDate, toDate, statusFilter, debouncedQuery, page, rangeValidationError]
  );

  useEffect(() => {
    fetchHistory(page, page > 1);
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, [fetchHistory, page]);

  const handlePresetClick = (preset) => {
    setDatePreset(preset.id);
    if (preset.getRange) {
      const { from, to } = preset.getRange();
      setFromDate(from);
      setToDate(to);
      setPage(1);
    }
  };

  const handleStatusChange = (id) => {
    setStatusFilter(id);
    setPage(1);
  };

  const handleRefresh = () => {
    if (page !== 1) {
      setPage(1);
    } else {
      fetchHistory(1, false);
    }
  };

  const handlePrint = (ord) => {
    printBillOrder({ ...ord, orderType });
  };

  const handleViewBill = (ord) => {
    setBillModalOrder({ ...ord, orderType });
  };

  const hasSales = Object.prototype.hasOwnProperty.call(summary, 'sales') && summary.sales !== undefined;

  return (
    <div className="bg-white border border-stone-200 shadow-sm rounded-2xl p-4 sm:p-5 space-y-4 min-w-0">
      {/* Header & Refresh */}
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <History size={18} className="text-amber-600 shrink-0" />
            <h3 className="text-lg sm:text-xl font-bold text-stone-900 truncate">{title}</h3>
          </div>
          <p className="text-xs text-stone-500 mt-0.5">
            {fromDate} to {toDate} (IST) · {pagination.total || 0} matching
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={loading || loadingMore}
          className="clay-btn clay-light min-h-[40px] px-3.5 py-2 text-xs font-bold flex items-center gap-1.5 text-stone-800 border border-stone-300 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Date Preset Chips */}
      <div className="flex overflow-x-auto gap-1.5 pb-1 no-scrollbar">
        {DATE_PRESETS.map((preset) => {
          const active = datePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetClick(preset)}
              className={`flex-shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-full text-xs font-bold transition clay-btn cursor-pointer ${
                active ? 'clay-dark clay-active' : 'clay-light text-stone-700'
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Custom Date Inputs (16px+ font size for mobile) */}
      {datePreset === 'custom' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-stone-50 border border-stone-200">
          <label className="block text-xs font-bold text-stone-600 space-y-1">
            <span className="flex items-center gap-1">
              <Calendar size={12} /> From (IST)
            </span>
            <input
              type="date"
              value={fromDate}
              max={todayIST}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-stone-900 text-base font-semibold min-h-[44px]"
            />
          </label>
          <label className="block text-xs font-bold text-stone-600 space-y-1">
            <span className="flex items-center gap-1">
              <Calendar size={12} /> To (IST)
            </span>
            <input
              type="date"
              value={toDate}
              max={todayIST}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white text-stone-900 text-base font-semibold min-h-[44px]"
            />
          </label>
        </div>
      )}

      {rangeValidationError && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold">
          {rangeValidationError}
        </div>
      )}

      {/* Summary Cards (Sales shown only for admin/manager when present in API response) */}
      <div className={`grid gap-2.5 ${hasSales ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'}`}>
        <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-stone-400 block">
            Total Orders
          </span>
          <span className="text-lg font-extrabold text-stone-900 font-mono">
            {summary.totalOrders ?? 0}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 block">
            Completed
          </span>
          <span className="text-lg font-extrabold text-emerald-800 font-mono">
            {summary.completed ?? 0}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700 block">
            Open
          </span>
          <span className="text-lg font-extrabold text-amber-800 font-mono">
            {summary.open ?? 0}
          </span>
        </div>
        <div className="p-3 rounded-xl bg-rose-50/70 border border-rose-200">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-700 block">
            Cancelled
          </span>
          <span className="text-lg font-extrabold text-rose-800 font-mono">
            {summary.cancelled ?? 0}
          </span>
        </div>
        {hasSales && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 col-span-2 sm:col-span-1">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-800 block">
              Sales (incl. GST)
            </span>
            <span className="text-lg font-extrabold text-stone-900 font-mono">
              ₹{Number(summary.sales || 0).toLocaleString('en-IN')}
            </span>
          </div>
        )}
      </div>

      {/* Status Pills + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex overflow-x-auto gap-1.5 pb-1 no-scrollbar">
          {STATUS_PILLS.map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => handleStatusChange(pill.id)}
                className={`flex-shrink-0 min-h-[36px] px-3 py-1 rounded-full text-xs font-bold transition clay-btn cursor-pointer ${
                  active ? 'clay-gold clay-active text-stone-900' : 'clay-light text-stone-600'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        <div className="relative flex-1 sm:max-w-xs">
          <Search
            size={16}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400"
          />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search bill no, name, phone, table…"
            className="w-full pl-10 pr-9 py-2 rounded-xl border border-stone-200 bg-stone-50/50 text-stone-900 text-base sm:text-sm font-medium placeholder-stone-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label="Clear history search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 transition"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="py-12 flex flex-col items-center justify-center text-stone-400 gap-2">
          <div className="w-8 h-8 border-3 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium">Loading {orderType} history…</span>
        </div>
      ) : errorMsg ? (
        <div className="py-10 text-center space-y-2">
          <p className="text-sm font-semibold text-rose-700">{errorMsg}</p>
          <button
            type="button"
            onClick={handleRefresh}
            className="clay-btn clay-light px-4 py-2 text-xs font-bold border border-stone-300"
          >
            Try Again
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center text-stone-400 gap-2 text-center">
          <History size={34} className="text-stone-300 stroke-[1.5]" />
          <p className="text-sm font-semibold text-stone-600">No history orders found</p>
          <span className="text-xs text-stone-400 max-w-sm">
            No {orderType} orders matched your selected date range or filters.
          </span>
        </div>
      ) : (
        <div className="space-y-4">
          <OrderListView
            orders={orders}
            orderType={orderType}
            showDate={true}
            onViewBill={handleViewBill}
            onPrintBill={handlePrint}
          />

          {pagination.hasMore && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => setPage((p) => p + 1)}
                className="clay-btn clay-gold px-6 py-2.5 min-h-[44px] text-xs sm:text-sm font-extrabold text-stone-900 cursor-pointer disabled:opacity-50"
              >
                {loadingMore ? 'Loading more…' : 'Load More Orders'}
              </button>
            </div>
          )}
        </div>
      )}

      {billModalOrder && (
        <StaffCustomerModal
          order={billModalOrder}
          onClose={() => setBillModalOrder(null)}
        />
      )}
    </div>
  );
}
