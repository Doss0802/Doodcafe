export const PAPER_WIDTH_STORAGE_KEY = 'doodcafe_paper_width';

export function getReceiptPaperWidth() {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(PAPER_WIDTH_STORAGE_KEY) : null;
    if (saved === '58mm' || saved === '80mm') return saved;
  } catch {
    // Ignore storage access errors
  }
  return '80mm';
}

export function setReceiptPaperWidth(width) {
  const normalized = width === '58mm' ? '58mm' : '80mm';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PAPER_WIDTH_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage access errors
  }
  return normalized;
}

export const BILL_CONFIG = {
  businessName: 'DOOD CAFE',
  address: 'THOMAS PARK RACE COURSE COIMBATORE',
  email: 'doodcafecbe@gmail.com',
  phone: '7010034800',
  gstin: '33ANKPY0576G3ZM',
  footerNote: 'Thank you, visit again!',
  paperWidth: '80mm', // Options: '58mm' | '80mm' | 'A4'
  taxRatePercent: 5,
  taxInclusive: true,
  showHsn: false,
  showTaxLines: false,
  showPaidStamp: true,
};

export default BILL_CONFIG;
