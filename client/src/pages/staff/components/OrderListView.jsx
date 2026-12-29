import { Clock, MapPin, Phone, Printer, Receipt, ChefHat } from 'lucide-react';
import {
  getStatusMeta,
  getPaymentBadgeClass,
  getPaymentLabel,
} from './staffOrderStatus';
import OrderInstructionsBox from './OrderInstructionsBox';

export function parseOrderItems(rawItems) {
  if (Array.isArray(rawItems)) return rawItems;
  if (typeof rawItems === 'string') {
    try {
      const parsed = JSON.parse(rawItems);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function extractTableNum(ord) {
  return (
    ord?.tableNumber ||
    ord?.tableNo ||
    ord?.deliveryAddress?.match(/Table\s+(\w+)/i)?.[1] ||
    ord?.customer_location?.match(/Table\s+(\w+)/i)?.[1] ||
    ''
  );
}

export function extractDeliveryAddress(ord) {
  const raw = ord?.deliveryAddress || ord?.customer_location || '';
  if (!raw) return '';
  return raw.split('| Maps:')[0].trim();
}

export function formatTimeIST(dateInput, showDate = false) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  if (showDate) {
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Kolkata',
    });
  }
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

/**
 * Shared responsive Mobile Cards + Desktop Table order list reused by OrderMonitor and OrderHistory.
 */
export default function OrderListView({
  orders = [],
  orderType = 'takeaway',
  showDate = false,
  onViewBill,
  onPrintBill,
  onPrintKot,
}) {
  return (
    <>
      {/* Mobile Cards (below md) */}
      <div className="md:hidden space-y-3">
        {orders.map((ord) => {
          const orderId = ord.id || ord._id;
          const orderNo =
            ord.billNumber ||
            `#ORD-${ord.orderNumber || (orderId ? String(orderId).slice(-5) : '1')}`;
          const statusMeta = getStatusMeta(ord.status);
          const paymentClass = getPaymentBadgeClass(ord.paymentStatus);
          const paymentLabel = getPaymentLabel(ord);
          const customerName = ord.customerName || ord.user?.name || 'Customer';
          const customerPhone = ord.customerPhone || ord.user?.phone || '';
          const items = parseOrderItems(ord.items);
          const tableNum = orderType === 'dine-in' ? extractTableNum(ord) : '';
          const address = orderType === 'delivery' ? extractDeliveryAddress(ord) : '';

          return (
            <div
              key={orderId}
              className="border border-stone-200 rounded-2xl p-4 bg-white space-y-3 shadow-xs min-w-0"
            >
              {/* Card Header: Order No, Table/Time, Status */}
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-stone-100">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-black text-stone-950 font-mono text-base sm:text-lg">
                      {orderNo}
                    </span>
                    {orderType === 'dine-in' && (
                      <span className="px-2.5 py-0.5 rounded-md text-sm font-black bg-blue-600 text-white">
                        {tableNum ? `Table ${tableNum}` : 'Table not set'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 text-xs sm:text-sm text-stone-700 mt-0.5 font-bold">
                    <Clock size={12} />
                    <span>{formatTimeIST(ord.createdAt, showDate)}</span>
                  </div>
                </div>

                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span
                    className="px-2.5 py-0.5 rounded-full text-xs font-bold border"
                    style={{
                      color: statusMeta.color,
                      backgroundColor: statusMeta.bg,
                    }}
                  >
                    {statusMeta.label}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${paymentClass}`}>
                    {paymentLabel}
                  </span>
                </div>
              </div>

              {/* Customer & Delivery Address */}
              <div className="flex items-center justify-between gap-2 text-sm sm:text-base flex-wrap">
                <span className="font-bold text-stone-900">{customerName}</span>
                {customerPhone ? (
                  <a
                    href={`tel:${customerPhone}`}
                    className="font-bold text-amber-800 hover:text-amber-900 inline-flex items-center gap-1 bg-amber-50 px-2.5 py-1 rounded-md min-h-[32px] text-sm sm:text-base"
                  >
                    <Phone size={13} />
                    <span>{customerPhone}</span>
                  </a>
                ) : (
                  <span className="text-stone-600 font-semibold text-xs sm:text-sm">No phone</span>
                )}
              </div>

              {orderType === 'delivery' && address && (
                <div className="flex items-start gap-1.5 text-xs sm:text-sm font-semibold text-stone-800 bg-stone-50 px-2.5 py-1.5 rounded-xl break-words">
                  <MapPin size={14} className="text-stone-600 mt-0.5 shrink-0" />
                  <span className="min-w-0">{address}</span>
                </div>
              )}

              {/* Items (name x qty) */}
              <div className="flex flex-wrap gap-1.5">
                {items.map((it, idx) => (
                  <span
                    key={idx}
                    className="inline-block py-1 px-2.5 bg-stone-100 rounded-lg text-sm sm:text-base font-extrabold text-stone-950"
                  >
                    {it.name} <strong className="text-amber-900">×{it.quantity}</strong>
                  </span>
                ))}
              </div>

              <OrderInstructionsBox instructions={ord.specialInstructions} />

              {/* Total & Bill Actions */}
              <div className="pt-2.5 border-t border-stone-100 flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <span className="text-xs sm:text-sm text-stone-700 uppercase tracking-widest font-bold block">
                    Total
                  </span>
                  <span className="text-base sm:text-lg font-black text-stone-950 font-mono">
                    ₹{Number(ord.totalAmount || 0).toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {onViewBill && (
                    <button
                      type="button"
                      onClick={() => onViewBill(ord)}
                      className="clay-btn clay-light min-h-[44px] px-3.5 py-2 text-xs font-bold flex items-center justify-center gap-1.5 text-stone-700 cursor-pointer"
                    >
                      <Receipt size={14} />
                      <span>View Bill</span>
                    </button>
                  )}
                  {onPrintBill && (
                    <button
                      type="button"
                      onClick={() => onPrintBill(ord)}
                      className="clay-btn clay-light min-h-[44px] px-3.5 py-2 text-xs font-bold flex items-center justify-center gap-1.5 text-stone-900 border border-stone-300 cursor-pointer"
                    >
                      <Printer size={14} />
                      <span>Print Bill</span>
                    </button>
                  )}
                  {onPrintKot && (
                    <button
                      type="button"
                      onClick={() => onPrintKot(ord)}
                      className="clay-btn clay-light min-h-[44px] px-3.5 py-2 text-xs font-bold flex items-center justify-center gap-1.5 text-amber-900 bg-amber-50 border border-amber-300 cursor-pointer"
                    >
                      <ChefHat size={14} />
                      <span>{Number(ord.kotCount) > 0 ? 'Reprint KOT' : 'Print KOT'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Desktop Table (md and above) */}
      <div className="hidden md:block overflow-x-auto rounded-2xl border border-stone-200/80">
        <table className="w-full text-left text-xs text-stone-700">
          <thead className="bg-stone-50 text-[11px] uppercase tracking-wider font-extrabold text-stone-400 border-b border-stone-200">
            <tr>
              <th className="py-3 px-3">Order No</th>
              <th className="py-3 px-3">Customer</th>
              <th className="py-3 px-3">Items</th>
              <th className="py-3 px-3">Total</th>
              <th className="py-3 px-3">Payment</th>
              <th className="py-3 px-3">Status</th>
              <th className="py-3 px-3 text-right">Bill</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {orders.map((ord) => {
              const orderId = ord.id || ord._id;
              const orderNo =
                ord.billNumber ||
                `#ORD-${ord.orderNumber || (orderId ? String(orderId).slice(-5) : '1')}`;
              const statusMeta = getStatusMeta(ord.status);
              const paymentClass = getPaymentBadgeClass(ord.paymentStatus);
              const paymentLabel = getPaymentLabel(ord);
              const customerName = ord.customerName || ord.user?.name || 'Customer';
              const customerPhone = ord.customerPhone || ord.user?.phone || '';
              const items = parseOrderItems(ord.items);
              const tableNum = orderType === 'dine-in' ? extractTableNum(ord) : '';
              const address = orderType === 'delivery' ? extractDeliveryAddress(ord) : '';

              return (
                <tr key={orderId} className="hover:bg-stone-50/70 transition-colors align-top">
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-extrabold text-stone-900 font-mono text-sm">
                      {orderNo}
                    </div>
                    {orderType === 'dine-in' && (
                      <span className="inline-block mt-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-blue-600 text-white">
                        {tableNum ? `Table ${tableNum}` : 'Table not set'}
                      </span>
                    )}
                    <div className="flex items-center gap-1 text-[11px] text-stone-400 mt-0.5 font-medium">
                      <Clock size={11} />
                      <span>{formatTimeIST(ord.createdAt, showDate)}</span>
                    </div>
                  </td>

                  <td className="py-3 px-3">
                    <div className="font-bold text-stone-900">{customerName}</div>
                    <div className="text-[11px] text-stone-500 font-medium">
                      {customerPhone ? (
                        <a href={`tel:${customerPhone}`} className="text-amber-700 hover:underline">
                          {customerPhone}
                        </a>
                      ) : (
                        'No phone'
                      )}
                    </div>
                    {orderType === 'delivery' && address && (
                      <div className="text-[11px] text-stone-500 mt-1 max-w-[200px] leading-snug break-words">
                        {address}
                      </div>
                    )}
                  </td>

                  <td className="py-3 px-3">
                    <div className="flex flex-wrap gap-1 max-w-xs">
                      {items.map((it, idx) => (
                        <span
                          key={idx}
                          className="inline-block py-0.5 px-2 bg-stone-100 rounded-md text-[11px] font-medium text-stone-800"
                        >
                          {it.name} <strong className="text-amber-700 font-bold">×{it.quantity}</strong>
                        </span>
                      ))}
                    </div>
                    <OrderInstructionsBox instructions={ord.specialInstructions} className="mt-1.5 max-w-xs" />
                  </td>

                  <td className="py-3 px-3 font-mono font-bold text-stone-900 text-sm whitespace-nowrap">
                    ₹{Number(ord.totalAmount || 0).toLocaleString('en-IN')}
                  </td>

                  <td className="py-3 px-3 whitespace-nowrap">
                    <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${paymentClass}`}>
                      {paymentLabel}
                    </span>
                  </td>

                  <td className="py-3 px-3 whitespace-nowrap">
                    <span
                      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border"
                      style={{
                        color: statusMeta.color,
                        backgroundColor: statusMeta.bg,
                      }}
                    >
                      {statusMeta.label}
                    </span>
                  </td>

                  <td className="py-3 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {onViewBill && (
                        <button
                          type="button"
                          onClick={() => onViewBill(ord)}
                          className="clay-btn clay-light min-h-[38px] px-2.5 py-1.5 text-xs font-bold inline-flex items-center gap-1 text-stone-700 cursor-pointer"
                        >
                          <Receipt size={13} />
                          <span>View</span>
                        </button>
                      )}
                      {onPrintBill && (
                        <button
                          type="button"
                          onClick={() => onPrintBill(ord)}
                          className="clay-btn clay-light min-h-[38px] px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 text-stone-900 border border-stone-300 cursor-pointer"
                        >
                          <Printer size={13} />
                          <span>Print Bill</span>
                        </button>
                      )}
                      {onPrintKot && (
                        <button
                          type="button"
                          onClick={() => onPrintKot(ord)}
                          className="clay-btn clay-light min-h-[38px] px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1.5 text-amber-900 bg-amber-50 border border-amber-300 cursor-pointer"
                        >
                          <ChefHat size={13} />
                          <span>{Number(ord.kotCount) > 0 ? 'Reprint KOT' : 'Print KOT'}</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
