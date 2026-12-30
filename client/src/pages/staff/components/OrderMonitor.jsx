import { useState, useMemo } from 'react';
import {
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import {
  resolveOrderType,
  isVisibleStaffOrder,
  isOrderVisibleNow,
} from './staffOrderStatus';
import OrderListView, {
  parseOrderItems,
  extractTableNum,
} from './OrderListView';
import { printBillOrder } from '../../../printer/printBill';

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'placed', label: 'Placed' },
  { id: 'preparing', label: 'Preparing' },
  { id: 'ready', label: 'Ready' },
  { id: 'completed', label: 'Completed' },
];

function matchesStatusTab(status, tabId) {
  if (tabId === 'all') return true;
  if (tabId === 'placed') return ['pending', 'confirmed'].includes(status);
  if (tabId === 'preparing') return status === 'preparing';
  if (tabId === 'ready') return status === 'ready';
  if (tabId === 'completed') return ['delivered', 'handed_over'].includes(status);
  return true;
}

/**
 * View-only reusable Order Monitoring panel filtered strictly by orderType and today/active (IST).
 */
export default function OrderMonitor({
  orderType = 'takeaway',
  title = 'Order Monitoring',
  orders = [],
  loading = false,
  onPrintKot,
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Strictly filter by orderType, online (UPI) payment visibility rule, and today/active (IST), newest first
  const baseOrders = useMemo(() => {
    return (Array.isArray(orders) ? orders : [])
      .filter(
        (ord) =>
          resolveOrderType(ord) === orderType &&
          isVisibleStaffOrder(ord) &&
          isOrderVisibleNow(ord)
      )
      .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  }, [orders, orderType]);

  // Status filter pill counts
  const counts = useMemo(() => {
    const res = { all: baseOrders.length, placed: 0, preparing: 0, ready: 0, completed: 0 };
    for (const ord of baseOrders) {
      const s = ord.status;
      if (['pending', 'confirmed'].includes(s)) res.placed += 1;
      else if (s === 'preparing') res.preparing += 1;
      else if (s === 'ready') res.ready += 1;
      else if (['delivered', 'handed_over'].includes(s)) res.completed += 1;
    }
    return res;
  }, [baseOrders]);

  // Apply selected status pill and search query (bill number, name, phone, or table)
  const displayedOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return baseOrders.filter((ord) => {
      if (!matchesStatusTab(ord.status, statusFilter)) return false;
      if (paymentFilter !== 'all' && ord.paymentStatus !== paymentFilter) return false;
      if (!q) return true;

      const billNum = String(ord.billNumber || `ORD-${ord.orderNumber || ''}`).toLowerCase();
      const name = String(ord.customerName || ord.user?.name || '').toLowerCase();
      const phone = String(ord.customerPhone || ord.user?.phone || '').toLowerCase();
      const table = String(extractTableNum(ord)).toLowerCase();
      const itemsText = parseOrderItems(ord.items)
        .map((it) => String(it?.name || '').toLowerCase())
        .join(' ');

      return (
        billNum.includes(q) ||
        name.includes(q) ||
        phone.includes(q) ||
        table.includes(q) ||
        itemsText.includes(q)
      );
    });
  }, [baseOrders, statusFilter, paymentFilter, searchQuery]);

  const handlePrint = (ord) => {
    printBillOrder({ ...ord, orderType });
  };

  return (
    <div className="bg-white border border-stone-200 shadow-sm rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg sm:text-xl font-bold text-stone-900">{title}</h3>
          <p className="text-xs text-stone-500 mt-0.5">
            Live {orderType} feed for today (newest first) · {baseOrders.length} total
          </p>
        </div>

        {/* Status Filter Pills */}
        <div className="flex overflow-x-auto gap-1.5 pb-1 no-scrollbar">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`flex-shrink-0 min-h-[38px] px-3 py-1.5 rounded-full text-xs font-bold transition flex items-center gap-1.5 clay-btn cursor-pointer ${
                  active ? 'clay-dark clay-active' : 'clay-light text-stone-700'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-extrabold ${
                    active ? 'bg-white/20 text-white' : 'bg-stone-200 text-stone-700'
                  }`}
                >
                  {counts[tab.id] || 0}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Payment Status Filter Pills */}
      <div className="flex overflow-x-auto gap-1.5 pb-1 no-scrollbar">
        {[
          { id: 'all', label: 'All Payments' },
          { id: 'paid', label: 'Paid' },
          { id: 'pending', label: 'Pending' },
          { id: 'cod', label: 'COD' },
        ].map((pf) => (
          <button
            key={pf.id}
            type="button"
            onClick={() => setPaymentFilter(pf.id)}
            className={`flex-shrink-0 min-h-[34px] px-3 py-1 rounded-full text-xs font-bold transition clay-btn cursor-pointer ${
              paymentFilter === pf.id ? 'clay-gold clay-active text-stone-900' : 'clay-light text-stone-600'
            }`}
          >
            {pf.label}
          </button>
        ))}
      </div>

      {/* Search Box */}
      <div className="relative">
        <Search
          size={16}
          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400"
        />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search bill no, customer, phone, or item…"
          className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-stone-200 bg-stone-50/50 text-stone-900 text-sm font-medium placeholder-stone-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => setSearchQuery('')}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-stone-700 transition"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {/* Content: Loading / Empty / Shared OrderListView */}
      {loading ? (
        <div className="py-12 flex flex-col items-center justify-center text-stone-400 gap-2">
          <div className="w-8 h-8 border-3 border-amber-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium">Loading today&apos;s orders…</span>
        </div>
      ) : displayedOrders.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center text-stone-400 gap-2 text-center">
          <ShoppingBag size={36} className="text-stone-300 stroke-[1.5]" />
          <p className="text-sm font-semibold text-stone-600">
            {searchQuery.trim() ? 'No matching orders found' : 'No orders found'}
          </p>
          <span className="text-xs text-stone-400 max-w-sm">
            {searchQuery.trim()
              ? `No ${orderType} orders matched "${searchQuery.trim()}".`
              : `No ${orderType} orders for this status filter today.`}
          </span>
        </div>
      ) : (
        <OrderListView
          orders={displayedOrders}
          orderType={orderType}
          showDate={false}
          onPrintBill={handlePrint}
          onPrintKot={onPrintKot ? (ord) => onPrintKot({ ...ord, orderType }) : undefined}
        />
      )}
    </div>
  );
}
