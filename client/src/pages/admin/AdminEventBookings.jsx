import { useState, useEffect, useCallback } from 'react';
import { CalendarDays, Clock, User, Phone, Trash2, RefreshCw, Sparkles, MessageSquare, X } from 'lucide-react';
import axiosInstance from '../../api/axiosInstance';
import { connectAdminSocket } from './adminSocket';
import AdminNavTabs from '../../components/AdminNavTabs';
import useAdminBadgeStore from '../../store/adminBadgeStore';
import toast from 'react-hot-toast';

const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];

function fmt12(timeStr) {
  if (!timeStr) return '';
  const [h, m] = timeStr.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${m.toString().padStart(2, '0')} ${ampm}`;
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const dayName = DAYS[new Date(dateStr + 'T00:00:00').getDay()];
  return `${parseInt(d)} ${months[parseInt(m) - 1]} ${y} · ${dayName}`;
}

export default function AdminEventBookings() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [cancelling, setCancelling] = useState(null); // id being cancelled
  const [cancelTarget, setCancelTarget] = useState(null); // booking object in Cancel Modal
  const [cancelReason, setCancelReason] = useState('');
  const [filter, setFilter] = useState('all'); // 'all' | 'booked' | 'cancelled'

  const fetchBookings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axiosInstance.get('/event-bookings/admin');
      setBookings(res.data?.data || []);
    } catch (err) {
      toast.error('Failed to load event bookings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = 'Event Bookings — Admin · Dood Cafe';
    useAdminBadgeStore.getState().resetUnseenEventBookings();
    fetchBookings();
  }, [fetchBookings]);

  useEffect(() => {
    const cleanup = connectAdminSocket({
      onNewEventBooking: () => {
        useAdminBadgeStore.getState().resetUnseenEventBookings();
        fetchBookings();
      },
    });
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, [fetchBookings]);

  const openCancelModal = (booking) => {
    setCancelTarget(booking);
    setCancelReason('');
  };

  const closeCancelModal = () => {
    if (cancelling) return;
    setCancelTarget(null);
    setCancelReason('');
  };

  const handleConfirmCancel = async (e) => {
    e.preventDefault();
    if (!cancelTarget) return;
    const id = cancelTarget.id;
    const reason = cancelReason.trim();
    setCancelling(id);
    try {
      const res = await axiosInstance.patch(`/event-bookings/admin/${id}/cancel`, {
        cancellationReason: reason || undefined,
      });
      const updated = res.data?.data;
      toast.success('Booking cancelled — slot is now free');
      setBookings((prev) =>
        prev.map((b) =>
          b.id === id
            ? {
                ...b,
                status: 'cancelled',
                cancellationReason: updated?.cancellationReason ?? (reason || null),
              }
            : b
        )
      );
      setCancelTarget(null);
      setCancelReason('');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to cancel booking');
    } finally {
      setCancelling(null);
    }
  };

  const displayed = filter === 'all' ? bookings : bookings.filter((b) => b.status === filter);

  const countBooked = bookings.filter((b) => b.status === 'booked').length;
  const countCompleted = bookings.filter((b) => b.status === 'completed').length;
  const countCancelled = bookings.filter((b) => b.status === 'cancelled').length;

  return (
    <main className="adm-page">
      <div className="container">

        {/* ── Admin Nav Tabs (same as AdminDashboard) ── */}
        <AdminNavTabs active="events" />

        {/* ── Header ── */}
        <div className="adm-header">
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>Event Bookings</h1>
            <p className="adm-sub" style={{ marginTop: '0.25rem', color: '#888', fontSize: '0.875rem' }}>
              {countBooked} upcoming · {countCompleted} completed · {countCancelled} cancelled
            </p>
          </div>
          <button
            className="btn btn-outline"
            onClick={fetchBookings}
            disabled={loading}
            style={{ gap: '0.5rem', display: 'flex', alignItems: 'center' }}
          >
            <RefreshCw size={15} className={loading ? 'adm-spin' : ''} />
            Refresh
          </button>
        </div>

        {/* ── Filter Chips ── */}
        <div className="ev-admin-filter-row">
          {[
            { key: 'all', label: `All (${bookings.length})` },
            { key: 'booked', label: `Booked (${countBooked})` },
            { key: 'completed', label: `Completed (${countCompleted})` },
            { key: 'cancelled', label: `Cancelled (${countCancelled})` },
          ].map(({ key, label }) => (
            <button
              key={key}
              className={`ev-admin-chip ${filter === key ? 'ev-admin-chip--active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* ── Table / Cards ── */}
        {loading ? (
          <div className="adm-loading-state">Loading event bookings…</div>
        ) : displayed.length === 0 ? (
          <div className="adm-empty-state">
            <Sparkles size={32} />
            <p>{filter === 'all' ? 'No event bookings yet.' : `No ${filter} bookings.`}</p>
          </div>
        ) : (
          <div className="ev-admin-table-wrap">
            {/* Desktop table */}
            <table className="ev-admin-table">
              <thead>
                <tr>
                  <th>Date &amp; Day</th>
                  <th>Time Slot</th>
                  <th>Event</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {displayed.map((b) => (
                  <tr key={b.id} className={b.status === 'cancelled' ? 'ev-admin-row--cancelled' : ''}>
                    <td>
                      <div className="ev-admin-cell-date">
                        <CalendarDays size={13} />
                        {formatDate(b.eventDate)}
                      </div>
                    </td>
                    <td>
                      <div className="ev-admin-cell-time">
                        <Clock size={13} />
                        {fmt12(b.startTime)} – {fmt12(b.endTime)}
                      </div>
                    </td>
                    <td className="ev-admin-cell-event">
                      <div>{b.eventName}</div>
                      {b.notes && (
                        <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-1.5 max-w-xs">
                          <MessageSquare size={12} className="text-amber-600 shrink-0 mt-0.5" />
                          <span className="break-words">{b.notes}</span>
                        </div>
                      )}
                      {b.status === 'cancelled' && b.cancellationReason && (
                        <div className="mt-1.5 px-2.5 py-1 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 max-w-xs break-words">
                          <strong>Reason:</strong> {b.cancellationReason}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="ev-admin-cell-name">
                        <User size={13} />
                        {b.name}
                      </div>
                    </td>
                    <td>
                      <div className="ev-admin-cell-phone">
                        <Phone size={13} />
                        {b.phone}
                      </div>
                    </td>
                    <td>
                      <span
                        className={`ev-status-badge ev-status-badge--${b.status}`}
                        style={
                          b.status === 'completed'
                            ? { background: '#EFF6FF', color: '#1D4ED8', borderColor: '#BFDBFE' }
                            : undefined
                        }
                      >
                        {b.status === 'booked'
                          ? '✅ Booked'
                          : b.status === 'completed'
                            ? '🎉 Completed'
                            : '❌ Cancelled'}
                      </span>
                    </td>
                    <td>
                      {b.status === 'booked' ? (
                        <button
                          className="ev-cancel-btn"
                          onClick={() => openCancelModal(b)}
                          disabled={cancelling === b.id}
                          title="Cancel this booking"
                        >
                          {cancelling === b.id ? (
                            <span className="loading-spinner" style={{ width: 14, height: 14 }} />
                          ) : (
                            <><Trash2 size={13} /> Cancel</>
                          )}
                        </button>
                      ) : (
                        <span className="text-stone-400 text-xs">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Mobile cards (hidden on desktop via CSS) */}
            <div className="ev-admin-mobile-cards">
              {displayed.map((b) => (
                <div key={b.id} className={`ev-admin-mcard ${b.status === 'cancelled' ? 'ev-admin-mcard--cancelled' : ''}`}>
                  <div className="ev-admin-mcard-top">
                    <span className="ev-admin-mcard-event">{b.eventName}</span>
                    <span
                      className={`ev-status-badge ev-status-badge--${b.status}`}
                      style={
                        b.status === 'completed'
                          ? { background: '#EFF6FF', color: '#1D4ED8', borderColor: '#BFDBFE' }
                          : undefined
                      }
                    >
                      {b.status === 'booked'
                        ? '✅'
                        : b.status === 'completed'
                          ? '🎉 Completed'
                          : '❌'}
                    </span>
                  </div>
                  <div className="ev-admin-mcard-row"><CalendarDays size={12} /> {formatDate(b.eventDate)}</div>
                  <div className="ev-admin-mcard-row"><Clock size={12} /> {fmt12(b.startTime)} – {fmt12(b.endTime)}</div>
                  <div className="ev-admin-mcard-row"><User size={12} /> {b.name}</div>
                  <div className="ev-admin-mcard-row"><Phone size={12} /> {b.phone}</div>
                  {b.notes && (
                    <div className="mt-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-1.5">
                      <MessageSquare size={12} className="text-amber-600 shrink-0 mt-0.5" />
                      <span className="break-words">{b.notes}</span>
                    </div>
                  )}
                  {b.status === 'cancelled' && b.cancellationReason && (
                    <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 break-words">
                      <strong>Cancelled Reason:</strong> {b.cancellationReason}
                    </div>
                  )}
                  {b.status === 'booked' && (
                    <button
                      className="ev-cancel-btn"
                      onClick={() => openCancelModal(b)}
                      disabled={cancelling === b.id}
                      style={{ marginTop: '0.5rem', width: '100%', justifyContent: 'center' }}
                    >
                      {cancelling === b.id ? <span className="loading-spinner" style={{ width: 14, height: 14 }} /> : <><Trash2 size={13} /> Cancel Booking</>}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Cancel Event Modal ── */}
        {cancelTarget && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-event-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) closeCancelModal();
            }}
          >
            <form
              onSubmit={handleConfirmCancel}
              className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-md p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 id="cancel-event-modal-title" className="text-lg font-extrabold text-stone-900">
                    Cancel Event Booking
                  </h3>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {cancelTarget.eventName} · {formatDate(cancelTarget.eventDate)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeCancelModal}
                  disabled={Boolean(cancelling)}
                  className="p-1.5 rounded-full text-stone-400 hover:bg-stone-100 hover:text-stone-700"
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>

              <div>
                <label
                  htmlFor="event-cancel-reason"
                  className="block text-xs font-bold text-stone-700 mb-1.5"
                >
                  Cancellation Reason (sent to customer)
                </label>
                <textarea
                  id="event-cancel-reason"
                  rows={3}
                  maxLength={500}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Cafe reserved for private maintenance on this slot…"
                  className="w-full rounded-xl border border-stone-300 px-3 py-2 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-rose-500/30 focus:border-rose-500"
                />
                <p className="text-[11px] text-stone-400 text-right mt-1">
                  {cancelReason.length}/500
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={closeCancelModal}
                  disabled={Boolean(cancelling)}
                  className="clay-btn clay-light px-4 py-2 min-h-[42px] text-xs font-bold text-stone-700 border border-stone-200"
                >
                  Keep Booking
                </button>
                <button
                  type="submit"
                  disabled={Boolean(cancelling)}
                  className="px-4 py-2 min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
                >
                  <Trash2 size={14} />
                  <span>{cancelling ? 'Cancelling…' : 'Confirm Cancel'}</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </main>
  );
}

