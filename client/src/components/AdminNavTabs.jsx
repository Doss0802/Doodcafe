import { Link } from 'react-router-dom';
import useAdminBadgeStore from '../store/adminBadgeStore';

/**
 * Shared 5-tab Admin navigation switcher with session-persisted unseen counter badges
 * for Staff Orders & Live Delivery and Event Bookings.
 */
export default function AdminNavTabs({ active = 'dashboard' }) {
  const unseenOrders = useAdminBadgeStore((s) => s.unseenOrders);
  const unseenEventBookings = useAdminBadgeStore((s) => s.unseenEventBookings);

  const tabClass = (key) =>
    `clay-btn min-h-[40px] py-1.5 px-3 font-bold text-xs sm:text-sm whitespace-nowrap flex items-center justify-center gap-1.5 ${
      active === key ? 'clay-gold clay-active text-stone-900' : 'clay-light text-stone-600'
    }`;

  return (
    <div className="w-full max-w-full bg-stone-200/70 rounded-2xl p-1.5 flex flex-wrap justify-center gap-1.5 mb-6">
      <Link to="/admin" className={tabClass('dashboard')}>
        <span>Admin Panel</span>
      </Link>

      <Link to="/staff/orders" className={tabClass('staff-orders')}>
        <span>Staff Orders &amp; Live Delivery</span>
        {unseenOrders > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none">
            {unseenOrders}
          </span>
        )}
      </Link>

      <Link to="/admin/menu-management" id="admin-nav-menu-management" className={tabClass('menu')}>
        <span>Menu Management</span>
      </Link>

      <Link to="/admin/event-bookings" className={tabClass('events')}>
        <span>Event Bookings</span>
        {unseenEventBookings > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black leading-none">
            {unseenEventBookings}
          </span>
        )}
      </Link>

      <Link to="/admin/offers" className={tabClass('offers')}>
        <span>Offers</span>
      </Link>

      <Link to="/admin/staffs" className={tabClass('staffs')}>
        <span>My Staffs</span>
      </Link>

      <Link to="/admin/printers" className={tabClass('printers')}>
        <span>Printers</span>
      </Link>
    </div>
  );
}
