import { ShoppingCart, Menu, X, LogOut, User, ClipboardList, Coffee, UserCircle2 } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import useAuthStore from '../store/authStore';
import useCartStore from '../store/cartStore';
import toast from 'react-hot-toast';
import cafeLogo from '../images/cafe_logo.png';

export default function Navbar() {
  const { isAuthenticated, user, logout } = useAuthStore();
  const { items, toggleCart } = useCartStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [staffUnseenCount, setStaffUnseenCount] = useState(0);
  const profileRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  // Listen for unseen order count updates from StaffOrders
  useEffect(() => {
    const handleStaffUnseen = (e) => {
      setStaffUnseenCount(e.detail?.count || 0);
    };
    window.addEventListener('doodcafe_staff_unseen', handleStaffUnseen);
    return () => window.removeEventListener('doodcafe_staff_unseen', handleStaffUnseen);
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handler = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Close dropdown on route change
  useEffect(() => {
    setProfileOpen(false);
    setMobileOpen(false);
  }, [location.pathname]);

  const totalItems = items.reduce((s, i) => s + i.quantity, 0);

  const handleLogout = () => {
    setProfileOpen(false);
    setMobileOpen(false);
    logout();
    toast.success('Logged out successfully');
    navigate('/login', { replace: true });
  };

  const isStaffUser = isAuthenticated && user?.role === 'staff';
  const navLinks = isStaffUser
    ? [{ label: 'Cafe Menu', path: '/menu' }]
    : [
        { label: 'Home', path: '/' },
        { label: 'Cafe Menu', path: '/menu' },
      ];

  const handleCafeMenuClick = () => {
    try { sessionStorage.removeItem('doodcafe_order_type'); } catch (_) {}
  };

  const isActive = (path) => location.pathname === path;

  return (
    <header className="navbar">
      <div className="navbar-inner container">
        {/* Logo */}
        <Link to={isStaffUser ? '/menu' : '/'} className="navbar-logo" onClick={() => setMobileOpen(false)}>
          {/* Desktop: yellow cup icon */}
          <div className="logo-icon logo-icon-desktop">
            <Coffee size={20} />
          </div>
          {/* Mobile: cafe logo image */}
          <div className="logo-icon-mobile">
            <img src={cafeLogo} alt="Dood Cafe" className="navbar-mobile-logo-img" />
          </div>
          <div className="logo-text">
            <span className="logo-main">Dood</span>
            <span className="logo-sub">Cafe</span>
          </div>
        </Link>

        {/* Desktop Nav */}
        <nav className="navbar-links gap-1.5 lg:gap-3">
          {navLinks.map((link) => (
            <Link
              key={link.path}
              to={link.path}
              className={`nav-link whitespace-nowrap text-xs lg:text-sm px-2.5 py-1.5 ${isActive(link.path) ? 'nav-link-active' : ''}`}
              onClick={link.path === '/menu' ? handleCafeMenuClick : undefined}
            >
              <span className="cursive-nav-text">{link.label}</span>
            </Link>
          ))}
          {isAuthenticated && ['admin', 'manager', 'staff'].includes(user?.role) && (
            <Link
              to="/staff/orders"
              className={`nav-link whitespace-nowrap text-xs lg:text-sm px-2.5 py-1.5 ${isActive('/staff/orders') ? 'nav-link-active' : ''} inline-flex items-center gap-1.5`}
              id="nav-link-staff-orders"
            >
              <span className="cursive-nav-text text-amber-500 font-bold">
                Staff Orders & Live Delivery
              </span>
              {staffUnseenCount > 0 && (
                <span className="px-1.5 py-0.5 bg-rose-500 text-white text-[10px] font-black rounded-full leading-none animate-pulse">
                  +{staffUnseenCount}
                </span>
              )}
            </Link>
          )}
          {isAuthenticated && user?.role === 'admin' && (
            <Link
              to="/admin/menu-management"
              className={`nav-link whitespace-nowrap text-xs lg:text-sm px-2.5 py-1.5 ${isActive('/admin/menu-management') ? 'nav-link-active' : ''}`}
              id="nav-link-menu-management"
            >
              <span className="cursive-nav-text text-amber-500 font-bold">
                Menu Management
              </span>
            </Link>
          )}
          {isAuthenticated && ['admin', 'manager', 'staff'].includes(user?.role) && (
            <Link
              to={user?.role === 'admin' ? '/admin/printers' : '/staff/printers'}
              className={`nav-link whitespace-nowrap text-xs lg:text-sm px-2.5 py-1.5 ${isActive('/admin/printers') || isActive('/staff/printers') ? 'nav-link-active' : ''}`}
              id="nav-link-printers"
            >
              <span className="cursive-nav-text text-amber-500 font-bold">
                Printers
              </span>
            </Link>
          )}
        </nav>

        {/* Right side actions */}
        <div className="navbar-actions">
          {/* Cart — always visible on all screen sizes */}
          <button
            id="cart-toggle-btn"
            className="cart-btn"
            onClick={toggleCart}
            aria-label="Open cart"
          >
            <ShoppingCart size={20} />
            {totalItems > 0 && (
              <span className="cart-badge">{totalItems}</span>
            )}
          </button>

          {/* Desktop auth section (hidden on mobile via CSS) */}
          {isAuthenticated ? (
            <div
              className={`user-menu auth-btns${profileOpen ? ' dropdown-open' : ''}`}
              ref={profileRef}
            >
              <button
                id="profile-avatar-btn"
                className="user-avatar"
                onClick={() => setProfileOpen((o) => !o)}
                aria-haspopup="true"
                aria-expanded={profileOpen}
                aria-label="Profile menu"
              >
                <User size={16} />
              </button>
              <div className="user-dropdown" role="menu">
                {/* ── Mini profile card ── */}
                <div className="user-dropdown-profile">
                  <div className="udp-avatar">
                    <User size={18} />
                  </div>
                  <div className="udp-info">
                    <span className="udp-name">{user?.name}</span>
                    <span className="udp-email">{user?.email}</span>
                    {user?.phone && (
                      <span className="udp-phone">{user.phone}</span>
                    )}
                  </div>
                </div>
                <div className="udp-divider" />
                <Link
                  to="/profile"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => setProfileOpen(false)}
                >
                  <UserCircle2 size={14} />
                  <span className="cursive-nav-text">Profile</span>
                </Link>
                <Link
                  to="/orders"
                  className="dropdown-item"
                  role="menuitem"
                  onClick={() => setProfileOpen(false)}
                >
                  <ClipboardList size={14} />
                  <span className="cursive-nav-text">My Orders</span>
                </Link>
                {isAuthenticated && ['admin', 'manager', 'staff'].includes(user?.role) && (
                  <Link
                    to="/staff/orders"
                    className="dropdown-item dropdown-item-admin font-bold text-amber-600 flex items-center justify-between"
                    role="menuitem"
                    onClick={() => setProfileOpen(false)}
                    id="dropdown-staff-orders"
                  >
                    <span className="cursive-nav-text">Staff Orders & Live Delivery</span>
                    {staffUnseenCount > 0 && (
                      <span className="px-1.5 py-0.5 bg-rose-500 text-white text-[10px] font-black rounded-full leading-none">
                        +{staffUnseenCount}
                      </span>
                    )}
                  </Link>
                )}
                {isAuthenticated && user?.role === 'admin' && (
                  <>
                    <Link
                      to="/admin"
                      className="dropdown-item dropdown-item-admin"
                      role="menuitem"
                      onClick={() => setProfileOpen(false)}
                    >
                      <span className="cursive-nav-text">Admin Panel</span>
                    </Link>
                    <Link
                      to="/admin/menu-management"
                      className="dropdown-item dropdown-item-admin font-bold text-amber-600"
                      role="menuitem"
                      onClick={() => setProfileOpen(false)}
                    >
                      <span className="cursive-nav-text">Menu Management</span>
                    </Link>
                  </>
                )}
                <button
                  onClick={handleLogout}
                  className="dropdown-item dropdown-logout"
                  role="menuitem"
                >
                  <LogOut size={14} />
                  Logout
                </button>
              </div>
            </div>
          ) : (
            <div className="auth-btns">
              <Link to="/login" className="btn btn-ghost-sm">Login</Link>
              <Link to="/register" className="btn btn-primary-sm">Sign Up</Link>
            </div>
          )}

          {/* Mobile hamburger button */}
          <button
            className="mobile-menu-btn"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle menu"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>

      {/* Mobile Navigation Menu */}
      {mobileOpen && (
        <div className="mobile-menu">
          {navLinks.map((link) => (
            <Link
              key={link.path}
              to={link.path}
              className={`mobile-nav-link ${isActive(link.path) ? 'nav-link-active' : ''}`}
              onClick={() => {
                setMobileOpen(false);
                if (link.path === '/menu') handleCafeMenuClick();
              }}
            >
              <span className="cursive-nav-text">{link.label}</span>
            </Link>
          ))}
          {isAuthenticated ? (
            <>
              <Link to="/profile" className="mobile-nav-link" onClick={() => setMobileOpen(false)}>
                <span className="cursive-nav-text">Profile</span>
              </Link>
              <Link to="/orders" className="mobile-nav-link" onClick={() => setMobileOpen(false)}>
                <span className="cursive-nav-text">My Orders</span>
              </Link>
              {isAuthenticated && ['admin', 'manager', 'staff'].includes(user?.role) && (
                <>
                  <Link to="/staff/orders" className="mobile-nav-link mobile-nav-admin font-bold text-amber-500 flex items-center justify-between" onClick={() => setMobileOpen(false)}>
                    <span className="cursive-nav-text">Staff Orders & Live Delivery</span>
                    {staffUnseenCount > 0 && (
                      <span className="px-2 py-0.5 bg-rose-500 text-white text-[10px] font-black rounded-full leading-none">
                        +{staffUnseenCount} new
                      </span>
                    )}
                  </Link>
                  <Link
                    to={user?.role === 'admin' ? '/admin/printers' : '/staff/printers'}
                    className="mobile-nav-link mobile-nav-admin font-bold text-amber-500"
                    onClick={() => setMobileOpen(false)}
                  >
                    <span className="cursive-nav-text">Printers</span>
                  </Link>
                </>
              )}
              {isAuthenticated && user?.role === 'admin' && (
                <>
                  <Link to="/admin" className="mobile-nav-link mobile-nav-admin" onClick={() => setMobileOpen(false)}>
                    <span className="cursive-nav-text">Admin Panel</span>
                  </Link>
                  <Link to="/admin/menu-management" className="mobile-nav-link mobile-nav-admin font-bold text-amber-500" onClick={() => setMobileOpen(false)}>
                    <span className="cursive-nav-text">Menu Management</span>
                  </Link>
                </>
              )}
              <button className="mobile-nav-link mobile-logout" onClick={handleLogout}>
                Logout
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="mobile-nav-link" onClick={() => setMobileOpen(false)}>Login</Link>
              <Link to="/register" className="mobile-nav-link" onClick={() => setMobileOpen(false)}>Sign Up</Link>
            </>
          )}
        </div>
      )}
    </header>
  );
}
