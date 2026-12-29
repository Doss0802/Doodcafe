import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { BILL_CONFIG, getReceiptPaperWidth } from '../config/billConfig';
import { resolvePaperWidth, waitForBillImages } from './billUtils';
import Bill from '../components/Bill';
import KotTicket from '../components/KotTicket';

let activePrintRoot = null;
let activePrintHost = null;

function cleanupPrintHost() {
  document.body.classList.remove('bill-printing-active');
  if (activePrintRoot) {
    try {
      activePrintRoot.unmount();
    } catch {
      // Ignore already unmounted root
    }
    activePrintRoot = null;
  }
  if (activePrintHost && activePrintHost.parentNode) {
    activePrintHost.parentNode.removeChild(activePrintHost);
    activePrintHost = null;
  }
}

async function mountAndPrintElement(element, paperWidth = '80mm') {
  cleanupPrintHost();

  const resolvedWidth = resolvePaperWidth(paperWidth);
  const pageSizeRule =
    resolvedWidth === '58mm'
      ? '58mm auto'
      : resolvedWidth === '80mm'
      ? '80mm auto'
      : 'A4';

  let pageStyle = document.getElementById('bill-print-page-style');
  if (!pageStyle) {
    pageStyle = document.createElement('style');
    pageStyle.id = 'bill-print-page-style';
    document.head.appendChild(pageStyle);
  }
  pageStyle.textContent = `@media print { @page { size: ${pageSizeRule}; margin: 0; } }`;

  const host = document.createElement('div');
  host.id = 'bill-print-root';
  host.className = 'bill-print-only';
  document.body.appendChild(host);
  activePrintHost = host;

  const root = createRoot(host);
  activePrintRoot = root;
  root.render(element);

  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );
  await waitForBillImages(host);

  document.body.classList.add('bill-printing-active');
  window.addEventListener('afterprint', cleanupPrintHost, { once: true });
  window.print();
}

/**
 * Mount the bill inside a dedicated print-only container, ensure @page size matches
 * billConfig.paperWidth (A4 fallback), wait until the logo image finishes loading/decoding,
 * then invoke window.print().
 */
export async function printBillOrder(order, config = {}) {
  if (!order) return;
  const activePaperWidth = config.paperWidth || getReceiptPaperWidth();
  const mergedConfig = { ...BILL_CONFIG, ...config, paperWidth: activePaperWidth };
  await mountAndPrintElement(
    createElement(Bill, { order, config: mergedConfig }),
    mergedConfig.paperWidth
  );
}

/**
 * Mount a Thermal Kitchen Order Ticket (KOT) slip and open the OS print dialog
 * so staff can send it to the dedicated Kitchen Bluetooth printer.
 */
export async function printKotOrder(
  order,
  { staffName = 'Staff', isReprint = false, paperWidth } = {}
) {
  if (!order) return;
  const activePaperWidth = paperWidth || getReceiptPaperWidth();
  await mountAndPrintElement(
    createElement(KotTicket, { order, staffName, isReprint, paperWidth: activePaperWidth }),
    activePaperWidth
  );
}

export default printBillOrder;
