import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import toast from 'react-hot-toast';
import { BILL_CONFIG, getPrinterSettings } from './billConfig';
import { resolvePaperWidth, waitForBillImages } from '../utils/billUtils';
import {
  printEscPosReceipt,
  printEscPosKot,
  reconnectBlePrinter,
} from './bluetoothPrinter';
import Bill from './Bill';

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

/**
 * Customer browser print helper (used only by OrderPlacedConfirmation).
 */
export async function printCustomerBrowserBill(order, config = {}) {
  if (!order) return;
  cleanupPrintHost();

  const mergedConfig = { ...BILL_CONFIG, ...config };
  const resolvedWidth = resolvePaperWidth(mergedConfig.paperWidth);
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
  root.render(createElement(Bill, { order, config: mergedConfig }));

  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve))
  );
  await waitForBillImages(host);

  document.body.classList.add('bill-printing-active');
  window.addEventListener('afterprint', cleanupPrintHost, { once: true });
  window.print();
}

/**
 * Print Customer Bill strictly via paired Bluetooth (BLE) thermal printer.
 */
export async function printBillOrder(order, config = {}) {
  if (!order) return;
  const settings = getPrinterSettings();
  const mergedSettings = {
    ...settings,
    paperWidth: config.paperWidth || settings.paperWidth,
    showHeader: config.showHeader !== undefined ? config.showHeader : settings.showHeader,
    showFooter: config.showFooter !== undefined ? config.showFooter : settings.showFooter,
  };

  try {
    const connected = await reconnectBlePrinter('invoice');
    if (!connected) {
      throw new Error('Bluetooth printer not connected — connect it in Printers Settings');
    }
    await printEscPosReceipt('invoice', order, mergedSettings);
    return true;
  } catch (err) {
    const msg =
      err?.message || 'Bluetooth printer not connected — connect it in Printers Settings';
    toast.error(msg);
    return false;
  }
}

/**
 * Print Kitchen Order Ticket (KOT) strictly via paired Bluetooth (BLE) thermal printer.
 */
export async function printKotOrder(
  order,
  { staffName = 'Staff', paperWidth, showHeader, showFooter } = {}
) {
  if (!order) return;
  const settings = getPrinterSettings();
  const mergedSettings = {
    ...settings,
    paperWidth: paperWidth || settings.paperWidth,
    showHeader: showHeader !== undefined ? showHeader : settings.showHeader,
    showFooter: showFooter !== undefined ? showFooter : settings.showFooter,
  };

  try {
    const connected = await reconnectBlePrinter('kot');
    if (!connected) {
      throw new Error('Bluetooth printer not connected — connect it in Printers Settings');
    }
    await printEscPosKot('kot', order, { staffName }, mergedSettings);
    return true;
  } catch (err) {
    const msg =
      err?.message || 'Bluetooth printer not connected — connect it in Printers Settings';
    toast.error(msg);
    return false;
  }
}

export default printBillOrder;
