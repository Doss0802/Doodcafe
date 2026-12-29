import { BrowserRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { useEffect, useState } from 'react';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import CartDrawer from './components/CartDrawer';
import ContactWidget from './components/ContactWidget';
import FloatingOrderTracker from './components/FloatingOrderTracker';
import NewOfferPopup from './components/NewOfferPopup';
import ServerWakeupLoader from './components/ServerWakeupLoader';
import { ProtectedRoute } from './components/ProtectedRoute';
import { PublicOnlyRoute } from './components/PublicOnlyRoute';
import useAuthStore from './store/authStore';
import useAdminBadgeStore from './store/adminBadgeStore';
import { useOffersStore } from './hooks/useOffers';
import axiosInstance from './api/axiosInstance';
import { connectAdminSocket } from './pages/admin/adminSocket';
import { notifyOrderEvent } from './utils/soundNotification';

import Home from './pages/Home';
import Menu from './pages/Menu';
import Login from './pages/Login';
import Register from './pages/Register';
import Checkout from './pages/Checkout';
import MyOrders from './pages/MyOrders';
import OrderTracking from './pages/OrderTracking';
import Profile from './pages/Profile';
import AdminDashboard from './pages/admin/AdminDashboard';
import MenuManagement from './pages/admin/MenuManagement';
import AdminEventBookings from './pages/admin/AdminEventBookings';
import AdminOffers from './pages/admin/AdminOffers';
import MyStaffs from './pages/admin/MyStaffs';
import PrinterSettings from './pages/admin/PrinterSettings';
import OffersPage from './pages/OffersPage';
import StaffOrders from './pages/staff/StaffOrders';
import BookEvents from './pages/BookEvents';
import Gallery from './pages/Gallery';

const MIN_INTRO_DURATION_MS = 3000;
const MAX_WAKEUP_WAIT_MS = 120000;
const PREVIEW_LOADER_DURATION_MS = 5000;

function clearPwaAppBadge() {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clearAppBadge === 'function') {
      Promise.resolve(navigator.clearAppBadge()).catch(() => {});
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.controller?.postMessage({ type: 'CLEAR_APP_BADGE' });
      navigator.serviceWorker.ready
        .then((reg) => {
          reg?.active?.postMessage({ type: 'CLEAR_APP_BADGE' });
        })
        .catch(() => {});
    }
  } catch (_) {}
}

function AuthRedirectListener({ enabled }) {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!enabled) return undefined;
    const handleAuthRedirect = (e) => {
      const target = e?.detail?.to || '/login';
      if (location.pathname === '/login') return;
      navigate(target, { replace: true });
    };
    window.addEventListener('doodcafe:auth-redirect', handleAuthRedirect);
    return () => window.removeEventListener('doodcafe:auth-redirect', handleAuthRedirect);
  }, [enabled, location.pathname, navigate]);

  return null;
}

function ConditionalFooter() {
  const location = useLocation();
  const path = location?.pathname || '';
  if (path.startsWith('/staff') || path.startsWith('/admin/printers')) return null;
  return <Footer />;
}

function AdminGlobalAlertListener({ enabled }) {
  const { isAuthenticated, user } = useAuthStore();
  const location = useLocation();
  const isAdminOrManager = isAuthenticated && ['admin', 'manager'].includes(user?.role);

  useEffect(() => {
    if (!isAdminOrManager) return;
    const path = location?.pathname || '';
    if (path === '/staff/orders') {
      useAdminBadgeStore.getState().resetUnseenOrders();
    } else if (path === '/admin/event-bookings') {
      useAdminBadgeStore.getState().resetUnseenEventBookings();
    }
  }, [isAdminOrManager, location?.pathname]);

  useEffect(() => {
    if (!enabled || !isAdminOrManager) return undefined;

    const cleanup = connectAdminSocket({
      onNewOrder: (freshOrder) => {
        if (!freshOrder) return;
        if (freshOrder.paymentMode === 'upi' && freshOrder.paymentStatus !== 'paid') return;
        if (window.location.pathname !== '/staff/orders') {
          useAdminBadgeStore.getState().incrementUnseenOrders();
        }
      },
      onNewEventBooking: (booking) => {
        if (!booking) return;
        if (window.location.pathname !== '/admin/event-bookings') {
          useAdminBadgeStore.getState().incrementUnseenEventBookings();
        }
        const label = booking.eventName || 'New Event';
        const by = booking.name ? ` · ${booking.name}` : '';
        notifyOrderEvent({
          orderId: booking.id || `${booking.eventDate}_${booking.startTime}`,
          kind: 'new_event_booking',
          message: `🎉 New Event Booking: ${label}${by}`,
          playTwice: false,
          showToast: true,
        });
      },
    });

    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, [enabled, isAdminOrManager]);

  return null;
}

function App() {
  const [showWakeupLoader, setShowWakeupLoader] = useState(true);
  const [wakeupFading, setWakeupFading] = useState(false);
  const [wakeupElapsedMs, setWakeupElapsedMs] = useState(0);
  const [healthReady, setHealthReady] = useState(false);
  const [bootReady, setBootReady] = useState(false);
  const [isPreviewMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('previewLoader') === '1';
  });

  // Clear PWA app icon badge & reset SW unread counter on app open, focus, or tab resume
  useEffect(() => {
    clearPwaAppBadge();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        clearPwaAppBadge();
      }
    };

    window.addEventListener('focus', clearPwaAppBadge);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('focus', clearPwaAppBadge);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Ordered Boot Sequence:
  // 1. Wait for backend health check (GET /v1/health with database.connected !== false).
  // 2. If authStore has isAuthenticated === true, run await fetchMe() once BEFORE fading out
  //    so expired sessions clear auth while the opaque loader covers the screen.
  // 3. Wait for MIN_INTRO_DURATION_MS (3000ms), then mount routes & fade out cleanly.
  useEffect(() => {
    let active = true;
    let settled = false;
    let minTimerDone = isPreviewMode;
    let backendAndSessionDone = false;
    const startedAt = Date.now();
    const effectiveMaxMs = isPreviewMode ? PREVIEW_LOADER_DURATION_MS : MAX_WAKEUP_WAIT_MS;

    let minIntroTimer = null;
    let maxWaitTimer = null;
    let elapsedTimer = null;
    let retryTimer = null;
    let fadeTimer = null;

    const dismissLoader = () => {
      if (settled) return;
      settled = true;
      if (minIntroTimer) clearTimeout(minIntroTimer);
      if (maxWaitTimer) clearTimeout(maxWaitTimer);
      if (elapsedTimer) clearInterval(elapsedTimer);
      if (retryTimer) clearTimeout(retryTimer);

      if (active) {
        setBootReady(true);
        setWakeupFading(true);
        fadeTimer = setTimeout(() => {
          if (active) {
            setShowWakeupLoader(false);
            setWakeupFading(false);
          }
        }, 420);
        if (!isPreviewMode) {
          useOffersStore.getState().fetchOffers();
        }
      }
    };

    const tryComplete = () => {
      if (minTimerDone && backendAndSessionDone) {
        dismissLoader();
      }
    };

    minIntroTimer = !isPreviewMode
      ? setTimeout(() => {
          minTimerDone = true;
          tryComplete();
        }, MIN_INTRO_DURATION_MS)
      : null;

    maxWaitTimer = setTimeout(() => {
      dismissLoader();
    }, effectiveMaxMs);

    elapsedTimer = setInterval(() => {
      if (!settled && active) {
        setWakeupElapsedMs(Date.now() - startedAt);
      }
    }, 80);

    const verifySessionAfterHealth = async () => {
      if (!isPreviewMode && useAuthStore.getState().isAuthenticated) {
        try {
          await useAuthStore.getState().fetchMe();
        } catch (_) {
          // Non-fatal: fetchMe handles 401/403 state clearing internally
        }
      }
      if (!active || settled) return;
      backendAndSessionDone = true;
      tryComplete();
    };

    const pingHealth = async () => {
      if (!active || settled || isPreviewMode) return;
      try {
        const res = await axiosInstance.get('/v1/health', { timeout: 15000 });
        const dbConnected = res?.data?.data?.database?.connected;
        if (res?.status >= 200 && res?.status < 300 && dbConnected !== false) {
          if (active) setHealthReady(true);
          await verifySessionAfterHealth();
          return;
        }
      } catch (_) {
        // Backend cold-starting (502/503/network timeout) — keep retrying until awake
      }

      if (active && !settled && Date.now() - startedAt < effectiveMaxMs) {
        retryTimer = setTimeout(pingHealth, 2500);
      } else {
        dismissLoader();
      }
    };

    if (!isPreviewMode) {
      pingHealth();
    }

    return () => {
      active = false;
      settled = true;
      if (minIntroTimer) clearTimeout(minIntroTimer);
      if (maxWaitTimer) clearTimeout(maxWaitTimer);
      if (elapsedTimer) clearInterval(elapsedTimer);
      if (retryTimer) clearTimeout(retryTimer);
      if (fadeTimer) clearTimeout(fadeTimer);
    };
  }, [isPreviewMode]);

  const activeMaxWaitMs = isPreviewMode
    ? PREVIEW_LOADER_DURATION_MS
    : healthReady
    ? MIN_INTRO_DURATION_MS
    : MAX_WAKEUP_WAIT_MS;

  return (
    <BrowserRouter>
      <AuthRedirectListener enabled={bootReady} />
      <AdminGlobalAlertListener enabled={bootReady} />
      <ServerWakeupLoader
        visible={showWakeupLoader}
        fading={wakeupFading}
        elapsedMs={wakeupElapsedMs}
        maxWaitMs={activeMaxWaitMs}
        showColdStartNote={!isPreviewMode && !healthReady && wakeupElapsedMs > 3500}
      />
      {bootReady && (
        <div className="app-shell">
          <Navbar />
          <CartDrawer />
          <div className="page-content">
            <Routes>
              {/* Public */}
              <Route path="/" element={<Home />} />
              <Route path="/menu" element={<Menu />} />
              <Route path="/book-events" element={<BookEvents />} />
              <Route path="/gallery" element={<Gallery />} />
              <Route path="/offers/:type" element={<OffersPage />} />
              {/* Public — unauthenticated access only */}
              <Route path="/login" element={<PublicOnlyRoute><Login /></PublicOnlyRoute>} />
              <Route path="/register" element={<PublicOnlyRoute><Register /></PublicOnlyRoute>} />

              {/* Protected */}
              <Route path="/checkout" element={<ProtectedRoute><Checkout /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
              <Route path="/orders" element={<ProtectedRoute><MyOrders /></ProtectedRoute>} />
              <Route path="/orders/:id" element={<ProtectedRoute><OrderTracking /></ProtectedRoute>} />
              <Route path="/admin" element={<ProtectedRoute adminOnly><AdminDashboard /></ProtectedRoute>} />
              <Route path="/admin/dashboard" element={<ProtectedRoute adminOnly><AdminDashboard /></ProtectedRoute>} />
              <Route path="/admin/menu-management" element={<ProtectedRoute adminOnly><MenuManagement /></ProtectedRoute>} />
              <Route path="/admin/event-bookings" element={<ProtectedRoute adminOnly><AdminEventBookings /></ProtectedRoute>} />
              <Route path="/admin/offers" element={<ProtectedRoute adminOnly><AdminOffers /></ProtectedRoute>} />
              <Route path="/admin/staffs" element={<ProtectedRoute adminOnly><MyStaffs /></ProtectedRoute>} />
              <Route path="/admin/printers" element={<ProtectedRoute adminOnly><PrinterSettings /></ProtectedRoute>} />
              <Route path="/staff/orders" element={<ProtectedRoute staffOnly><StaffOrders /></ProtectedRoute>} />
              <Route path="/staff/printers" element={<ProtectedRoute staffOnly><PrinterSettings /></ProtectedRoute>} />

              {/* 404 */}
              <Route path="*" element={
                <div className="not-found">
                  <h1>404</h1>
                  <p>Page not found</p>
                  <a href="/" className="btn btn-primary-sm">Go Home</a>
                </div>
              } />
            </Routes>
          </div>
          <ContactWidget />
          <FloatingOrderTracker />
          <NewOfferPopup />
          <ConditionalFooter />
        </div>
      )}
      <Toaster
        position="top-right"
        toastOptions={{
          style: { fontFamily: 'Outfit, sans-serif', fontSize: '14px' },
          success: { iconTheme: { primary: '#D4A017', secondary: '#fff' } },
        }}
      />
    </BrowserRouter>
  );
}

export default App;
