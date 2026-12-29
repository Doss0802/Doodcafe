import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { BILL_CONFIG, getPrinterSettings } from '../config/billConfig';
import { resolvePaperWidth, waitForBillImages } from './billUtils';
import { printEscPosReceipt, printEscPosKot } from './bluetoothPrinter';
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
 * Print Customer Bill via connected BLE thermal printer (if mode === 'ble'),
 * automatically falling back to OS Print Dialog (@page 58mm/80mm) when needed.
 */
export async function printBillOrder(order, config = {}) {
  if (!order) return;
  const settings = getPrinterSettings();
  const mergedConfig = {
    ...BILL_CONFIG,
    paperWidth: settings.paperWidth,
    showHeader: settings.showHeader,
    showFooter: settings.showFooter,
    ...config,
  };

  if (settings.invoicePrinter?.mode === 'ble') {
    try {
      await printEscPosReceipt('invoice', order, {
        ...settings,
        paperWidth: mergedConfig.paperWidth,
        showHeader: mergedConfig.showHeader,
        showFooter: mergedConfig.showFooter,
      });
      return;
    } catch {
      // Fallback cleanly to OS print dialog
    }
  }

  await mountAndPrintElement(
    createElement(Bill, { order, config: mergedConfig }),
    mergedConfig.paperWidth
  );
}

/**
 * Print Thermal Kitchen Order Ticket (KOT) via connected BLE printer (if mode === 'ble'),
 * automatically falling back to OS Print Dialog (@page 58mm/80mm) for Classic BT / iOS / Desktop.
 */
export async function printKotOrder(
  order,
  { staffName = 'Staff', isReprint = false, paperWidth, showHeader, showFooter } = {}
) {
  if (!order) return;
  const settings = getPrinterSettings();
  const resolvedPaper = paperWidth || settings.paperWidth;
  const resolvedHeader = showHeader !== undefined ? showHeader : settings.showHeader;
  const resolvedFooter = showFooter !== undefined ? showFooter : settings.showFooter;

  if (settings.kotPrinter?.mode === 'ble') {
    try {
      await printEscPosKot(
        'kot',
        order,
        { staffName, isReprint },
        {
          ...settings,
          paperWidth: resolvedPaper,
          showHeader: resolvedHeader,
          showFooter: resolvedFooter,
        }
      );
      return;
    } catch {
      // Fallback cleanly to OS print dialog
    }
  }

  await mountAndPrintElement(
    createElement(KotTicket, {
      order,
      staffName,
      isReprint,
      paperWidth: resolvedPaper,
      showHeader: resolvedHeader,
      showFooter: resolvedFooter,
    }),
    resolvedPaper
  );
}

export default printBillOrder;
