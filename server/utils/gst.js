const GST_RATE_PERCENT = 5;

const toRupees = (paise) => Number((paise / 100).toFixed(2));

/**
 * Computes 5% GST on top of item prices using integer paise arithmetic.
 * @param {Array<{ price: number|string, quantity?: number }>} lines
 * @returns {{ subtotal: number, taxAmount: number, taxRate: number, totalAmount: number, cgst: number, sgst: number }}
 */
function computeTotals(lines = []) {
  const safeLines = Array.isArray(lines) ? lines : [];
  let subtotalP = 0;

  for (const line of safeLines) {
    const price = Number(line?.price) || 0;
    const qty = Math.max(0, parseInt(line?.quantity, 10) || 1);
    subtotalP += Math.round(price * 100) * qty;
  }

  const taxP = Math.round((subtotalP * GST_RATE_PERCENT) / 100);
  const totalP = subtotalP + taxP;
  const cgstP = Math.floor(taxP / 2);
  const sgstP = taxP - cgstP;

  return {
    subtotal: toRupees(subtotalP),
    taxAmount: toRupees(taxP),
    taxRate: GST_RATE_PERCENT,
    totalAmount: toRupees(totalP),
    cgst: toRupees(cgstP),
    sgst: toRupees(sgstP),
  };
}

module.exports = {
  GST_RATE_PERCENT,
  computeTotals,
};
