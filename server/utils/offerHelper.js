const Offer = require('../models/Offer');

/**
 * Validates an incoming offerId against live DB Offer state and orderType.
 * Returns null if offerId is absent, not found, inactive, expired, or mismatched orderType.
 */
async function resolveValidOffer(offerId, resolvedOrderType) {
  if (!offerId || typeof offerId !== 'string' || !offerId.trim()) {
    return null;
  }

  try {
    const offer = await Offer.findByPk(offerId.trim());
    if (!offer || !offer.isActive) return null;

    const now = new Date();
    if (offer.startAt && new Date(offer.startAt) > now) return null;
    if (offer.endAt && new Date(offer.endAt) <= now) return null;

    if (offer.offerType !== resolvedOrderType) return null;

    return offer;
  } catch {
    return null;
  }
}

module.exports = {
  resolveValidOffer,
};
