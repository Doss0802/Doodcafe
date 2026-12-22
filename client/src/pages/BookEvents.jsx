import { useState, useEffect, useCallback } from 'react';
import { io } from 'socket.io-client';
import axiosInstance from '../api/axiosInstance';
import useAuthStore from '../store/authStore';
import { getSocketServerUrl } from './admin/adminSocket';
import { usePushSubscription, rebindPushSubscriptionSilently } from '../hooks/usePushSubscription';
import CustomerPushBanner from '../components/CustomerPushBanner';
import toast from 'react-hot-toast';
import { CalendarDays, Clock, User, Phone, Sparkles, CheckCircle, MessageSquare, AlertCircle } from 'lucide-react';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function formatDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return `${parseInt(d)} ${months[parseInt(m) - 1]}`;
}

function fmt12(timeStr) {
  if (!timeStr) return '';
  const [h, m] = timeStr.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${m.toString().padStart(2, '0')} ${ampm}`;
}

export default function BookEvents() {
  const { isAuthenticated, user } = useAuthStore();
  const {
    isSupported: isPushSupported,
    isIosNonStandalone,
    permission: pushPermission,
    loading: pushLoading,
    subscribe: subscribeCustomerPush,
  } = usePushSubscription('customer');
  const today = new Date().toISOString().slice(0, 10);

  // Form state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [eventName, setEventName] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  // Booked slots & logged-in customer's own bookings
  const [bookedSlots, setBookedSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [myBookings, setMyBookings] = useState([]);
  const [loadingMyBookings, setLoadingMyBookings] = useState(false);

  // Auto-compute day of week
  const dayOfWeek = eventDate ? DAYS[new Date(eventDate + 'T00:00:00').getDay()] : '';

  const fetchMyBookings = useCallback(async () => {
    if (!isAuthenticated) {
      setMyBookings([]);
      return;
    }
    setLoadingMyBookings(true);
    try {
      const res = await axiosInstance.get('/event-bookings/my');
      setMyBookings(res.data?.data || []);
    } catch {
      // Non-fatal
    } finally {
      setLoadingMyBookings(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    document.title = 'Book an Event — Dood Cafe';
    fetchBookedSlots();
    if (isAuthenticated) {
      fetchMyBookings();
      rebindPushSubscriptionSilently('customer');
    }
  }, [isAuthenticated, fetchMyBookings]);

  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const token = typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null;
    if (!token) return undefined;

    const socket = io(`${getSocketServerUrl()}/customer`, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      withCredentials: true,
      auth: (cb) => {
        const latest = typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null;
        cb({ token: latest });
      },
    });

    const handleBookingUpdated = (updated) => {
      if (!updated?.id) return;
      setMyBookings((prev) => {
        const exists = prev.some((b) => b.id === updated.id);
        return exists ? prev.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)) : [updated, ...prev];
      });
      fetchBookedSlots();
      if (updated.alertType === 'reminder_10m') {
        toast(updated.alertMessage || 'Your event slot ends in 10 minutes', {
          icon: '⏰',
          duration: 6000,
        });
      } else if (updated.alertType === 'completed' || updated.status === 'completed') {
        toast.success(
          updated.alertMessage ||
            'Thank you for hosting your event at Dood Cafe! We hope you had a wonderful time.',
          { duration: 6000 }
        );
      } else if (updated.status === 'cancelled') {
        const reasonSuffix = updated.cancellationReason ? `: ${updated.cancellationReason}` : '';
        toast.error(`Event "${updated.eventName}" cancelled${reasonSuffix}`, { duration: 6000 });
      }
    };

    socket.on('event-booking-updated', handleBookingUpdated);
    return () => {
      socket.off('event-booking-updated', handleBookingUpdated);
      socket.disconnect();
    };
  }, [isAuthenticated, user?.id]);

  const fetchBookedSlots = async () => {
    setLoadingSlots(true);
    try {
      const res = await axiosInstance.get('/event-bookings/booked');
      setBookedSlots(res.data?.data || []);
    } catch {
      setBookedSlots([]);
    } finally {
      setLoadingSlots(false);
    }
  };

  // Slots for the currently selected date
  const slotsForDate = bookedSlots.filter((s) => s.eventDate === eventDate);

  // Check if user's chosen time overlaps any booked slot
  const hasConflict = () => {
    if (!startTime || !endTime || !eventDate) return false;
    const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    return slotsForDate.some((s) => toMin(startTime) < toMin(s.endTime) && toMin(endTime) > toMin(s.startTime));
  };

  const conflict = hasConflict();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    if (!name.trim()) { toast.error('Customer name is required'); return; }
    if (!/^[6-9]\d{9}$/.test(phone)) { toast.error('Enter a valid 10-digit Indian mobile number'); return; }
    if (!eventDate) { toast.error('Please select an event date'); return; }
    if (!startTime) { toast.error('Please enter a start time'); return; }
    if (!endTime) { toast.error('Please enter an end time'); return; }
    if (startTime >= endTime) { toast.error('Start time must be before end time'); return; }
    if (!eventName.trim()) { toast.error('Event name/type is required'); return; }
    if (conflict) { toast.error('This time slot overlaps a booked slot. Please choose a different time.'); return; }

    setSubmitting(true);
    try {
      await axiosInstance.post('/event-bookings', {
        name: name.trim(),
        phone,
        eventDate,
        startTime,
        endTime,
        eventName: eventName.trim(),
        notes: notes.trim() || undefined,
      });
      setSubmitted(true);
      await fetchBookedSlots(); // refresh booked list
      if (isAuthenticated) {
        rebindPushSubscriptionSilently('customer');
        fetchMyBookings();
      }
      toast.success('🎉 Event booked successfully!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Booking failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <main className="ev-page">
        <div className="container ev-container">
          <div className="ev-success-card">
            <CheckCircle size={56} className="ev-success-icon" />
            <h2 className="ev-success-title">Booking Confirmed!</h2>
            <p className="ev-success-sub">
              Your event <strong>{eventName}</strong> on <strong>{formatDate(eventDate)}</strong> ({dayOfWeek}) from{' '}
              <strong>{fmt12(startTime)}</strong> to <strong>{fmt12(endTime)}</strong> has been booked.
            </p>
            <p className="ev-success-note">We'll reach you at <strong>{phone}</strong> for confirmation.</p>
            <div className="ev-success-actions">
              <button className="btn btn-primary" onClick={() => { setSubmitted(false); setName(''); setPhone(''); setEventDate(''); setStartTime(''); setEndTime(''); setEventName(''); setNotes(''); }}>
                Book Another Event
              </button>
              <a href="/" className="btn btn-outline">Back to Home</a>
            </div>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="ev-page">
      <div className="container ev-container">

        {/* Page Header */}
        <div className="ev-header">
          <span className="ev-header-emoji">🎉</span>
          <h1 className="ev-title">Book an Event</h1>
          <p className="ev-subtitle">
            Reserve the cafe for your special occasion — birthday parties, celebrations, corporate gatherings and more.
          </p>
        </div>

        {isAuthenticated && (
          <CustomerPushBanner
            isSupported={isPushSupported}
            isIosNonStandalone={isIosNonStandalone}
            permission={pushPermission}
            loading={pushLoading}
            onSubscribe={() => subscribeCustomerPush('customer')}
          />
        )}

        <div className="ev-grid">
          {/* ── Form ── */}
          <section className="ev-form-section">
            <form onSubmit={handleSubmit} noValidate>

              {/* Customer Info */}
              <div className="ev-card">
                <h3 className="ev-card-title"><User size={16} /> Contact Details</h3>
                <div className="ev-fields-row">
                  <div className="form-field">
                    <label className="input-label">
                      Your Name <span className="ev-req">*</span>
                    </label>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="e.g. Priya Sharma"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={100}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label className="input-label">
                      Mobile Number <span className="ev-req">*</span>
                    </label>
                    <input
                      type="tel"
                      className="form-input"
                      placeholder="e.g. 9876543210"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      maxLength={10}
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Event Details */}
              <div className="ev-card">
                <h3 className="ev-card-title"><CalendarDays size={16} /> Event Details</h3>

                <div className="ev-fields-row">
                  <div className="form-field">
                    <label className="input-label">
                      Event Date <span className="ev-req">*</span>
                    </label>
                    <input
                      type="date"
                      className="form-input"
                      value={eventDate}
                      min={today}
                      onChange={(e) => setEventDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label className="input-label">Day (auto-filled)</label>
                    <input
                      type="text"
                      className="form-input ev-readonly"
                      value={dayOfWeek}
                      readOnly
                      placeholder="Select a date"
                    />
                  </div>
                </div>

                <div className="form-field" style={{ marginTop: '0.75rem' }}>
                  <label className="input-label">
                    Event Name / Type <span className="ev-req">*</span>
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="e.g. Birthday party, Corporate meet, Anniversary"
                    value={eventName}
                    onChange={(e) => setEventName(e.target.value)}
                    maxLength={150}
                    required
                  />
                </div>
              </div>

              {/* Time Selection */}
              <div className="ev-card">
                <h3 className="ev-card-title"><Clock size={16} /> Time Slot</h3>

                {/* Show booked slots for selected date */}
                {eventDate && slotsForDate.length > 0 && (
                  <div className="ev-slots-warn">
                    <span className="ev-slots-warn-icon">⚠️</span>
                    <span>These slots are already booked for {formatDate(eventDate)}:</span>
                    <div className="ev-slots-mini-list">
                      {slotsForDate.map((s) => (
                        <span key={s.id} className="ev-slot-pill">
                          {fmt12(s.startTime)}–{fmt12(s.endTime)} · {s.eventName}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="ev-fields-row">
                  <div className="form-field">
                    <label className="input-label">
                      Start Time <span className="ev-req">*</span>
                    </label>
                    <input
                      type="time"
                      className="form-input"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-field">
                    <label className="input-label">
                      End Time <span className="ev-req">*</span>
                    </label>
                    <input
                      type="time"
                      className="form-input"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {conflict && (
                  <div className="ev-conflict-alert">
                    ⚠️ Your chosen time overlaps with an existing booking. Please adjust start or end time.
                  </div>
                )}
              </div>

              {/* Notes */}
              <div className="ev-card">
                <h3 className="ev-card-title"><Sparkles size={16} /> Additional Notes (Optional)</h3>
                <textarea
                  className="form-textarea"
                  placeholder="e.g. We'll need a projector, decorations setup, 20 guests..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  maxLength={500}
                />
                <p className="ev-char-hint">{notes.length}/500</p>
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-full ev-submit-btn"
                disabled={submitting || conflict}
              >
                {submitting ? <span className="loading-spinner" /> : <><CalendarDays size={17} /> Confirm Event Booking</>}
              </button>
            </form>
          </section>

          {/* ── Booked Slots Panel ── */}
          <aside className="ev-slots-panel">
            <h3 className="ev-slots-panel-title">📅 Upcoming Bookings</h3>
            <p className="ev-slots-panel-sub">These dates are already reserved.</p>

            {loadingSlots ? (
              <div className="ev-slots-loading">Loading…</div>
            ) : bookedSlots.length === 0 ? (
              <div className="ev-slots-empty">No upcoming bookings yet. Be the first!</div>
            ) : (
              <div className="ev-slots-list">
                {bookedSlots.map((slot) => (
                  <div key={slot.id} className="ev-slot-card">
                    <div className="ev-slot-date">
                      <CalendarDays size={13} />
                      {formatDate(slot.eventDate)}&nbsp;·&nbsp;{DAYS[new Date(slot.eventDate + 'T00:00:00').getDay()]}
                    </div>
                    <div className="ev-slot-time">
                      <Clock size={13} />
                      {fmt12(slot.startTime)} – {fmt12(slot.endTime)}
                    </div>
                    <div className="ev-slot-name">{slot.eventName}</div>
                    <span className="ev-slot-badge">Booked</span>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>

        {/* ── Logged-in Customer's Own Event Bookings ── */}
        {isAuthenticated && (
          <section className="mt-8 bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-lg font-extrabold text-stone-900">My Event Bookings</h2>
                <p className="text-xs text-stone-500">Live status, notes, and cafe updates for your bookings</p>
              </div>
              <button
                type="button"
                onClick={fetchMyBookings}
                disabled={loadingMyBookings}
                className="clay-btn clay-light px-3 py-1.5 text-xs font-bold border border-stone-200"
              >
                {loadingMyBookings ? 'Refreshing…' : 'Refresh'}
              </button>
            </div>

            {loadingMyBookings && myBookings.length === 0 ? (
              <p className="text-xs text-stone-500">Loading your event bookings…</p>
            ) : myBookings.length === 0 ? (
              <p className="text-xs text-stone-500">You have not placed any event bookings while signed in yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {myBookings.map((b) => (
                  <div
                    key={b.id}
                    className={`rounded-xl border p-4 space-y-2 ${
                      b.status === 'cancelled'
                        ? 'bg-rose-50/40 border-rose-200'
                        : 'bg-stone-50/60 border-stone-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-extrabold text-sm text-stone-900">{b.eventName}</span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${
                          b.status === 'cancelled'
                            ? 'bg-rose-100 text-rose-800 border-rose-300'
                            : b.status === 'completed'
                              ? 'bg-blue-100 text-blue-800 border-blue-300'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        }`}
                      >
                        {b.status === 'cancelled'
                          ? 'Cancelled'
                          : b.status === 'completed'
                            ? 'Completed'
                            : 'Booked'}
                      </span>
                    </div>

                    <div className="text-xs text-stone-600 flex flex-wrap gap-x-4 gap-y-1">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays size={12} /> {formatDate(b.eventDate)}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} /> {fmt12(b.startTime)} – {fmt12(b.endTime)}
                      </span>
                    </div>

                    {b.notes && (
                      <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                        <MessageSquare size={12} className="text-amber-600 shrink-0 mt-0.5" />
                        <span className="break-words">{b.notes}</span>
                      </div>
                    )}

                    {b.status === 'cancelled' && b.cancellationReason && (
                      <div className="text-xs bg-rose-100/80 border border-rose-200 text-rose-900 rounded-lg px-2.5 py-1.5 flex items-start gap-1.5">
                        <AlertCircle size={12} className="text-rose-600 shrink-0 mt-0.5" />
                        <span className="break-words">
                          <strong>Reason:</strong> {b.cancellationReason}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

