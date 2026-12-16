import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { useEffect, useState } from 'react';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import CartDrawer from './components/CartDrawer';
import ContactWidget from './components/ContactWidget';
import NewOfferPopup from './components/NewOfferPopup';
import ServerWakeupLoader from './components/ServerWakeupLoader';
import { ProtectedRoute } from './components/ProtectedRoute';
import { PublicOnlyRoute } from './components/PublicOnlyRoute';
import useAuthStore from './store/authStore';
import { useOffersStore } from './hooks/useOffers';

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
import OffersPage from './pages/OffersPage';
import StaffOrders from './pages/staff/StaffOrders';
import BookEvents from './pages/BookEvents';
import Gallery from './pages/Gallery';

const COLD_START_THRESHOLD_MS = 1200;
const MAX_WAKEUP_WAIT_MS = 120000;

function App() {
  const { isAuthenticated, fetchMe } = useAuthStore();
  const [showWakeupLoader, setShowWakeupLoader] = useState(false);
  const [wakeupFading, setWakeupFading] = useState(false);
  const [wakeupElapsedMs, setWakeupElapsedMs] = useState(0);

  // On boot, refresh user profile from server so navbar always shows current data
  useEffect(() => {
    if (isAuthenticated) {
      fetchMe();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Smart 2-minute backend wake-up monitor (shows Coffee Loader only if >1.2s cold start)
  useEffect(() => {
    let active = true;
    let loaderShown = false;
    let settled = false;
    const startedAt = Date.now();
    const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:5000';
    const cleanBase = rawApiUrl.replace(/\/+$/, '').replace(/\/api(\/v1)?\/?$/, '');
    const healthUrl = `${cleanBase}/api/v1/health`;

    const dismissLoader = () => {
      if (settled) return;
      settled = true;
      clearTimeout(coldStartTimer);
      clearTimeout(maxWaitTimer);
      clearInterval(elapsedTimer);
      if (retryTimer) clearTimeout(retryTimer);

      if (loaderShown && active) {
        setWakeupFading(true);
        setTimeout(() => {
          if (active) {
            setShowWakeupLoader(false);
            setWakeupFading(false);
          }
        }, 420);
        // Re-sync auth & offers once server finished cold start
        if (useAuthStore.getState().isAuthenticated) {
          useAuthStore.getState().fetchMe();
        }
        useOffersStore.getState().fetchOffers();
      } else if (active) {
        setShowWakeupLoader(false);
      }
    };

    const coldStartTimer = setTimeout(() => {
      if (!settled && active) {
        loaderShown = true;
        setShowWakeupLoader(true);
      }
    }, COLD_START_THRESHOLD_MS);

    const maxWaitTimer = setTimeout(() => {
      dismissLoader();
    }, MAX_WAKEUP_WAIT_MS);

    const elapsedTimer = setInterval(() => {
      if (!settled && active) {
        setWakeupElapsedMs(Date.now() - startedAt);
      }
    }, 250);

    let retryTimer = null;
    const pingHealth = async () => {
      if (!active || settled) return;
      const controller = new AbortController();
      const attemptTimeout = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(healthUrl, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });
        clearTimeout(attemptTimeout);
        if (res.ok) {
          dismissLoader();
          return;
        }
      } catch (_) {
        clearTimeout(attemptTimeout);
      }

      if (active && !settled && Date.now() - startedAt < MAX_WAKEUP_WAIT_MS) {
        retryTimer = setTimeout(pingHealth, 2500);
      } else {
        dismissLoader();
      }
    };

    pingHealth();

    return () => {
      active = false;
      settled = true;
      clearTimeout(coldStartTimer);
      clearTimeout(maxWaitTimer);
      clearInterval(elapsedTimer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  return (
    <BrowserRouter>
      <ServerWakeupLoader
        visible={showWakeupLoader}
        fading={wakeupFading}
        elapsedMs={wakeupElapsedMs}
        maxWaitMs={MAX_WAKEUP_WAIT_MS}
      />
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
            <Route path="/staff/orders" element={<ProtectedRoute staffOnly><StaffOrders /></ProtectedRoute>} />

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
        <NewOfferPopup />
        <Footer />
      </div>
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
