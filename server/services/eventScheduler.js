const EventBooking = require('../models/EventBooking');
const logger = require('../utils/logger');
const { emitEventBookingUpdated } = require('../admin/admin.socket');
const {
  notifyCustomerEventReminder,
  notifyCustomerEventCompleted,
} = require('./push');

const CHECK_INTERVAL_MS = 60 * 1000;
const TEN_MINUTES_MS = 10 * 60 * 1000;

let schedulerTimer = null;
let isRunning = false;

/**
 * Parse an event's IST date (YYYY-MM-DD) and time (HH:MM) into epoch milliseconds.
 */
const parseIstSlotTimestamp = (eventDate, timeStr) => {
  if (!eventDate || !timeStr) return NaN;
  const cleanDate = String(eventDate).trim();
  const cleanTime = String(timeStr).trim().slice(0, 5);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) || !/^\d{2}:\d{2}$/.test(cleanTime)) {
    return NaN;
  }
  return Date.parse(`${cleanDate}T${cleanTime}:00+05:30`);
};

/**
 * Check active 'booked' events and send 10-minute reminders or mark completed in IST.
 */
const processEventBookingsTick = async (nowMs = Date.now()) => {
  if (isRunning) return;
  isRunning = true;

  try {
    const activeBookings = await EventBooking.findAll({
      where: { status: 'booked' },
    });

    for (const booking of activeBookings) {
      const endMs = parseIstSlotTimestamp(booking.eventDate, booking.endTime);
      if (!Number.isFinite(endMs)) continue;

      const remainingMs = endMs - nowMs;

      // 1. At or past endTime -> mark completed & notify once
      if (remainingMs <= 0) {
        const alreadyNotified = Boolean(booking.completedNotified);
        await booking.update({
          status: 'completed',
          completedNotified: true,
        });

        if (!alreadyNotified) {
          const plain = booking.toJSON();
          if (plain.userId) {
            try {
              emitEventBookingUpdated({
                ...plain,
                alertType: 'completed',
                alertMessage:
                  'Thank you for hosting your event at Dood Cafe! We hope you had a wonderful time.',
              });
              notifyCustomerEventCompleted(plain);
            } catch (_) {}
          }
        }
        continue;
      }

      // 2. Within 10 minutes before endTime -> send 10-min reminder once
      if (remainingMs <= TEN_MINUTES_MS && !booking.reminder10mSent) {
        await booking.update({ reminder10mSent: true });
        const plain = booking.toJSON();
        if (plain.userId) {
          try {
            emitEventBookingUpdated({
              ...plain,
              alertType: 'reminder_10m',
              alertMessage: 'Your event slot ends in 10 minutes',
            });
            notifyCustomerEventReminder(plain);
          } catch (_) {}
        }
      }
    }
  } catch (err) {
    logger.warn(`[EventScheduler] Tick failed: ${err.message}`);
  } finally {
    isRunning = false;
  }
};

const startEventScheduler = () => {
  if (schedulerTimer) return schedulerTimer;
  // Run once shortly after boot, then every 60s
  processEventBookingsTick();
  schedulerTimer = setInterval(() => {
    processEventBookingsTick();
  }, CHECK_INTERVAL_MS);
  if (typeof schedulerTimer.unref === 'function') {
    schedulerTimer.unref();
  }
  logger.info('✅ Event booking IST scheduler started (60s interval)');
  return schedulerTimer;
};

const stopEventScheduler = () => {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
};

module.exports = {
  parseIstSlotTimestamp,
  processEventBookingsTick,
  startEventScheduler,
  stopEventScheduler,
};
