import { getPrinterSettings } from '../config/billConfig';
import { buildBillData } from '../utils/billUtils';
import './Bill.css';

/**
 * 58mm / 80mm Thermal Kitchen Order Ticket (KOT) Slip.
 * Strict B&W high-contrast monospace layout — no prices, no GST, no logo.
 */
export default function KotTicket({
  order,
  staffName = 'Staff',
  isReprint = false,
  paperWidth,
  showHeader,
  showFooter,
}) {
  if (!order) return null;

  const settings = getPrinterSettings();
  const resolvedPaper = (paperWidth || settings.paperWidth) === '58mm' ? '58mm' : '80mm';
  const isHeaderVisible = showHeader !== undefined ? showHeader : settings.showHeader;
  const isFooterVisible = showFooter !== undefined ? showFooter : settings.showFooter;

  const bill = buildBillData(order);
  const tokenNumber = order.orderNumber || String(order.id || order._id || '').slice(-4) || '—';
  const creator = String(staffName || 'Staff').trim() || 'Staff';
  const isShowReprint = Boolean(isReprint || Number(order.kotCount) > 1);

  return (
    <div className="bill-receipt kot-ticket" data-paper={resolvedPaper}>
      {isShowReprint && (
        <div className="kot-reprint-banner">*** REPRINT ***</div>
      )}

      {isHeaderVisible && (
        <>
          <div className="kot-header">
            <div className="kot-token">Token: KOT-{tokenNumber}</div>
            <div className="kot-kitchen-line">
              Main Kitchen - {bill.orderTypeLabel}
            </div>
            <div className="kot-meta-line">Date: {bill.dateStr}</div>
            <div className="kot-meta-line">Created By: {creator}</div>
          </div>

          <div className="bill-sep bill-sep-eq" aria-hidden="true" />
        </>
      )}

      <div className="kot-items-list">
        {bill.items.map((item, idx) => (
          <div key={idx} className="kot-item-row">
            <span className="kot-item-qty">{item.quantity} X</span>
            <span className="kot-item-name">{item.name}</span>
          </div>
        ))}
      </div>

      {bill.specialInstructions && (
        <div className="kot-note-box">
          <strong>Note:</strong> {bill.specialInstructions}
        </div>
      )}

      {isFooterVisible && (
        <>
          <div className="bill-sep bill-sep-dash" aria-hidden="true" />

          <div className="kot-footer">
            <div className="kot-footer-row">
              <span>Invoice Number:</span>
              <strong>{bill.billNo}</strong>
            </div>
            <div className="kot-footer-row">
              <span>Total Items: {bill.items.length}</span>
              <span>Total Qty: {bill.itemCount}</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
