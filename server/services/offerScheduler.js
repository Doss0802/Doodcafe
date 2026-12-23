const Offer = require('../models/Offer');
const logger = require('../utils/logger');
const { emitNewOffer, emitOffersUpdated } = require('../admin/admin.socket');
const { sendToRoles } = require('./push');

const CHECK_INTERVAL_MS = 30 * 1000;

let schedulerTimer = null;
let isRunning = false;

/**
 * Checks active offers every 30s to broadcast newly live scheduled offers
 * and notify open clients when an offer expires.
 */
const processOffersTick = async () => {
  if (isRunning) return;
  isRunning = true;

  try {
    const now = new Date();
    const activeOffers = await Offer.findAll({
      where: { isActive: true },
    });

    for (const offer of activeOffers) {
      const start = offer.startAt ? new Date(offer.startAt) : null;
      const end = offer.endAt ? new Date(offer.endAt) : null;
      const hasStarted = !start || start <= now;
      const hasExpired = Boolean(end && end <= now);

      // 1. Newly Live: started and not yet expired, not yet notified
      if (!offer.liveNotified && hasStarted && !hasExpired) {
        await offer.update({ liveNotified: true });
        const payload = {
          ...offer.toJSON(),
          status: 'live',
        };
        try {
          emitNewOffer(payload);
          const targetRoute = payload.offerType === 'dine-in' ? '/offers/dinein' : '/offers/delivery';
          const discountPart = payload.discountPercent != null ? ` · ${payload.discountPercent}% OFF` : '';
          sendToRoles(['customer'], {
            title: 'Dood Cafe — New Offer!',
            body: `${payload.title}${discountPart}`,
            icon: '/cafe_logo.png',
            badge: '/cafe_logo.png',
            tag: `offer-${payload.id}`,
            data: { url: targetRoute },
            orderId: payload.id,
            kind: 'new_offer',
          }).catch(() => {});
        } catch (err) {
          logger.warn(`[OfferScheduler] Failed to broadcast live offer ${offer.id}: ${err.message}`);
        }
        continue;
      }

      // 2. Newly Expired: endAt passed and not yet notified
      if (!offer.expiredNotified && hasExpired) {
        await offer.update({ expiredNotified: true });
        try {
          emitOffersUpdated({ action: 'expired', id: offer.id });
        } catch (err) {
          logger.warn(`[OfferScheduler] Failed to emit offer expiry ${offer.id}: ${err.message}`);
        }
      }
    }
  } catch (error) {
    logger.warn(`[OfferScheduler] Tick failed: ${error.message}`);
  } finally {
    isRunning = false;
  }
};

const startOfferScheduler = () => {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(processOffersTick, CHECK_INTERVAL_MS);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
  processOffersTick();
  logger.info('✅ Offer Scheduler started (30s interval)');
};

const stopOfferScheduler = () => {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
};

module.exports = {
  startOfferScheduler,
  stopOfferScheduler,
  processOffersTick,
};
