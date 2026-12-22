const { Op } = require('sequelize');
const EventBooking = require('../models/EventBooking');
const ApiResponse = require('../utils/ApiResponse');
const { notifyCustomerEventCancelled, notifyAdminNewEventBooking } = require('../services/push');
const { emitEventBookingUpdated, emitNewEventBooking } = require('../admin/admin.socket');

/**
 * PUBLIC: GET /api/event-bookings/booked
 * Returns active booked slots with NO personal data
 */
const getBookedSlots = async (req, res, next) => {
  try {
    const slots = await EventBooking.findAll({
      where: {
        status: 'booked',
      },
      attributes: ['id', 'eventDate', 'startTime', 'endTime', 'eventName', 'status'],
      order: [
        ['eventDate', 'ASC'],
        ['startTime', 'ASC'],
      ],
    });

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Booked slots fetched successfully',
      data: slots,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUBLIC: POST /api/event-bookings
 * Create a new event booking with overlap conflict detection
 */
const createEventBooking = async (req, res, next) => {
  try {
    const { name, phone, eventDate, startTime, endTime, eventName, notes } = req.body;

    if (startTime >= endTime) {
      return ApiResponse.error(res, {
        statusCode: 400,
        message: 'Start time must be before end time',
      });
    }

    // Check for overlapping bookings on the same date with status 'booked'
    const existingBookings = await EventBooking.findAll({
      where: {
        eventDate,
        status: 'booked',
      },
    });

    const toMinutes = (timeStr) => {
      const [h, m] = timeStr.split(':').map(Number);
      return h * 60 + m;
    };

    const newStart = toMinutes(startTime);
    const newEnd = toMinutes(endTime);

    const hasConflict = existingBookings.some((b) => {
      const bStart = toMinutes(b.startTime);
      const bEnd = toMinutes(b.endTime);
      return newStart < bEnd && newEnd > bStart;
    });

    if (hasConflict) {
      return ApiResponse.error(res, {
        statusCode: 409,
        message: 'This time slot overlaps with an existing booking on this date. Please choose another time.',
      });
    }

    const booking = await EventBooking.create({
      userId: req.user?.id || null,
      name: name.trim(),
      phone: phone.trim(),
      eventDate,
      startTime,
      endTime,
      eventName: eventName.trim(),
      notes: notes ? notes.trim() : null,
      status: 'booked',
    });

    const plain = booking.toJSON();
    try {
      emitNewEventBooking(plain);
      notifyAdminNewEventBooking(plain);
    } catch (_) {}

    return ApiResponse.success(res, {
      statusCode: 201,
      message: 'Event booked successfully',
      data: plain,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PRIVATE: GET /api/event-bookings/my
 * Returns logged-in customer's event bookings (newest first)
 */
const getMyEventBookings = async (req, res, next) => {
  try {
    const bookings = await EventBooking.findAll({
      where: { userId: req.user.id },
      order: [['createdAt', 'DESC']],
    });

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Your event bookings fetched successfully',
      data: bookings,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ADMIN: GET /api/event-bookings/admin
 * Returns all bookings with customer details (admin only)
 */
const getAdminEventBookings = async (req, res, next) => {
  try {
    const bookings = await EventBooking.findAll({
      order: [
        ['eventDate', 'DESC'],
        ['startTime', 'ASC'],
      ],
    });

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'All event bookings fetched successfully',
      data: bookings,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * ADMIN: PATCH /api/event-bookings/admin/:id/cancel
 * Cancel an event booking
 */
const cancelEventBooking = async (req, res, next) => {
  try {
    const { id } = req.params;
    const rawReason = req.body?.cancellationReason;
    const cancellationReason =
      typeof rawReason === 'string' && rawReason.trim() ? rawReason.trim().slice(0, 500) : null;

    const booking = await EventBooking.findByPk(id);
    if (!booking) {
      return ApiResponse.error(res, {
        statusCode: 404,
        message: 'Event booking not found',
      });
    }

    await booking.update({
      status: 'cancelled',
      cancellationReason,
    });

    const plain = booking.toJSON();
    if (plain.userId) {
      try {
        emitEventBookingUpdated(plain);
        notifyCustomerEventCancelled(plain);
      } catch (_) {}
    }

    return ApiResponse.success(res, {
      statusCode: 200,
      message: 'Event booking cancelled successfully',
      data: plain,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getBookedSlots,
  createEventBooking,
  getMyEventBookings,
  getAdminEventBookings,
  cancelEventBooking,
};
