export const PRINTER_SETTINGS_KEY = 'doodcafe_printer_settings';

export const DEFAULT_PRINTER_SETTINGS = {
  paperWidth: '80mm',
  showHeader: true,
  showFooter: true,
  invoicePrinter: {
    mode: 'ble',
    name: '',
    deviceId: '',
  },
  kotPrinter: {
    mode: 'ble',
    name: '',
    deviceId: '',
  },
};

export function getPrinterSettings() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PRINTER_SETTINGS };
    const raw = localStorage.getItem(PRINTER_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_PRINTER_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PRINTER_SETTINGS,
      ...(parsed && typeof parsed === 'object' ? parsed : {}),
      paperWidth: parsed?.paperWidth === '58mm' ? '58mm' : '80mm',
      showHeader: parsed?.showHeader !== false,
      showFooter: parsed?.showFooter !== false,
      invoicePrinter: {
        ...DEFAULT_PRINTER_SETTINGS.invoicePrinter,
        ...(parsed?.invoicePrinter || {}),
        mode: 'ble',
      },
      kotPrinter: {
        ...DEFAULT_PRINTER_SETTINGS.kotPrinter,
        ...(parsed?.kotPrinter || {}),
        mode: 'ble',
      },
    };
  } catch {
    return { ...DEFAULT_PRINTER_SETTINGS };
  }
}

export function savePrinterSettings(partial = {}) {
  const current = getPrinterSettings();
  const next = {
    ...current,
    ...partial,
    paperWidth:
      (partial.paperWidth ?? current.paperWidth) === '58mm' ? '58mm' : '80mm',
    showHeader:
      partial.showHeader !== undefined ? Boolean(partial.showHeader) : current.showHeader,
    showFooter:
      partial.showFooter !== undefined ? Boolean(partial.showFooter) : current.showFooter,
    invoicePrinter: {
      ...current.invoicePrinter,
      ...(partial.invoicePrinter || {}),
      mode: 'ble',
    },
    kotPrinter: {
      ...current.kotPrinter,
      ...(partial.kotPrinter || {}),
      mode: 'ble',
    },
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PRINTER_SETTINGS_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage errors
  }
  return next;
}

export const BILL_CONFIG = {
  businessName: 'DOOD CAFE',
  address: 'THOMAS PARK RACE COURSE COIMBATORE',
  email: 'doodcafecbe@gmail.com',
  phone: '7010034800',
  gstin: '33ANKPY0576G3ZM',
  footerNote: 'Thank you, visit again!',
  paperWidth: '80mm', // Options: '58mm' | '80mm' | 'A4'
  showHeader: true,
  showFooter: true,
  taxRatePercent: 5,
  taxInclusive: true,
  showHsn: false,
  showTaxLines: false,
  showPaidStamp: true,
};

export default BILL_CONFIG;
