const GST_RATE_PERCENT = 5;

const toRupees = (paise) => Number((paise / 100).toFixed(2));

/**
 * Computes optional Offer discount + 5% GST on taxable discounted subtotal using integer paise arithmetic.
 * @param {Array<{ price: number|string, quantity?: number }>} lines
 * @param {{ discountPercent?: number, minOrderAmount?: number|null } | null} offer
 * @returns {{ menuSubtotal: number, discountAmount: number, discountPercent: number, subtotal: number, taxAmount: number, taxRate: number, totalAmount: number, cgst: number, sgst: number, isOfferEligible: boolean, amountShortForOffer: number }}
 */
function computeTotals(lines = [], offer = null) {
  const safeLines = Array.isArray(lines) ? lines : [];
  let menuSubtotalP = 0;

  for (const line of safeLines) {
    const price = Number(line?.price) || 0;
    const qty = Math.max(0, parseInt(line?.quantity, 10) || 1);
    menuSubtotalP += Math.round(price * 100) * qty;
  }

  const rawDiscountPct = Number(offer?.discountPercent);
  const validDiscountPct = Number.isFinite(rawDiscountPct) && rawDiscountPct >= 10 && rawDiscountPct <= 100
    ? Math.round(rawDiscountPct)
    : 0;

  const rawMin = offer?.minOrderAmount !== null && offer?.minOrderAmount !== undefined && offer?.minOrderAmount !== ''
    ? Number(offer.minOrderAmount)
    : 0;
  const minOrderP = Number.isFinite(rawMin) && rawMin > 0 ? Math.round(rawMin * 100) : 0;

  const isOfferEligible = validDiscountPct > 0 && menuSubtotalP >= minOrderP;
  const amountShortP = validDiscountPct > 0 && !isOfferEligible ? Math.max(0, minOrderP - menuSubtotalP) : 0;
  const discountP = isOfferEligible ? Math.round((menuSubtotalP * validDiscountPct) / 100) : 0;
  const discountedSubtotalP = Math.max(0, menuSubtotalP - discountP);

  const taxP = Math.round((discountedSubtotalP * GST_RATE_PERCENT) / 100);
  const totalP = discountedSubtotalP + taxP;
  const cgstP = Math.floor(taxP / 2);
  const sgstP = taxP - cgstP;

  return {
    menuSubtotal: toRupees(menuSubtotalP),
    discountAmount: toRupees(discountP),
    discountPercent: isOfferEligible ? validDiscountPct : 0,
    subtotal: toRupees(discountedSubtotalP),
    taxAmount: toRupees(taxP),
    taxRate: GST_RATE_PERCENT,
    totalAmount: toRupees(totalP),
    cgst: toRupees(cgstP),
    sgst: toRupees(sgstP),
    isOfferEligible,
    amountShortForOffer: toRupees(amountShortP),
  };
}

module.exports = {
  GST_RATE_PERCENT,
  computeTotals,
};
