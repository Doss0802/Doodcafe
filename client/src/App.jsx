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
import axiosInstance from './api/axiosInstance';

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

const MIN_INTRO_DURATION_MS = 3000;
const MAX_WAKEUP_WAIT_MS = 120000;
const PREVIEW_LOADER_DURATION_MS = 5000;

function App() {
  const { isAuthenticated, fetchMe } = useAuthStore();
  const [showWakeupLoader, setShowWakeupLoader] = useState(true);
  const [wakeupFading, setWakeupFading] = useState(false);
  const [wakeupElapsedMs, setWakeupElapsedMs] = useState(0);
  const [healthReady, setHealthReady] = useState(false);
  const [isPreviewMode] = useState(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('previewLoader') === '1';
  });

  // On boot, refresh user profile from server so navbar always shows current data
  useEffect(() => {
    if (isAuthenticated) {
      fetchMe();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Immediate t=0 Coffee Loader: waits for BOTH 3s minimum intro AND backend health check (max 120s),
  // or runs for 5s when ?previewLoader=1 is passed.
  useEffect(() => {
    let active = true;
    let settled = false;
    let minTimerDone = isPreviewMode;
    let backendDone = false;
    const startedAt = Date.now();
    const effectiveMaxMs = isPreviewMode ? PREVIEW_LOADER_DURATION_MS : MAX_WAKEUP_WAIT_MS;

    const dismissLoader = () => {
      if (settled) return;
      settled = true;
      clearTimeout(minIntroTimer);
      clearTimeout(maxWaitTimer);
      clearInterval(elapsedTimer);
      if (retryTimer) clearTimeout(retryTimer);

      if (active) {
        setWakeupFading(true);
        setTimeout(() => {
          if (active) {
            setShowWakeupLoader(false);
            setWakeupFading(false);
          }
        }, 420);
        if (!isPreviewMode) {
          if (useAuthStore.getState().isAuthenticated) {
            useAuthStore.getState().fetchMe();
          }
          useOffersStore.getState().fetchOffers();
        }
      }
    };

    const tryComplete = () => {
      if (minTimerDone && backendDone) {
        dismissLoader();
      }
    };

    const minIntroTimer = !isPreviewMode
      ? setTimeout(() => {
          minTimerDone = true;
          tryComplete();
        }, MIN_INTRO_DURATION_MS)
      : null;

    const maxWaitTimer = setTimeout(() => {
      dismissLoader();
    }, effectiveMaxMs);

    const elapsedTimer = setInterval(() => {
      if (!settled && active) {
        setWakeupElapsedMs(Date.now() - startedAt);
      }
    }, 80);

    let retryTimer = null;
    const pingHealth = async () => {
      if (!active || settled || isPreviewMode) return;
      try {
        const res = await axiosInstance.get('/v1/health', { timeout: 15000 });
        const dbConnected = res?.data?.data?.database?.connected;
        if (res?.status >= 200 && res?.status < 300 && dbConnected !== false) {
          backendDone = true;
          if (active) setHealthReady(true);
          tryComplete();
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
      clearTimeout(maxWaitTimer);
      clearInterval(elapsedTimer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [isPreviewMode]);

  const activeMaxWaitMs = isPreviewMode
    ? PREVIEW_LOADER_DURATION_MS
    : healthReady
    ? MIN_INTRO_DURATION_MS
    : MAX_WAKEUP_WAIT_MS;

  return (
    <BrowserRouter>
      <ServerWakeupLoader
        visible={showWakeupLoader}
        fading={wakeupFading}
        elapsedMs={wakeupElapsedMs}
        maxWaitMs={activeMaxWaitMs}
        showColdStartNote={!isPreviewMode && !healthReady && wakeupElapsedMs > 3500}
      />
      <div className="app-shell">
        <Navbar />
        <CartDrawer />
        <div className="page-content">
          <Routes>
            {/* Public */}
            <Route path="/menu" element={<Menu />} />
            <Route path="/book-events" element={<BookEvents />} />
            <Route path="/gallery" element={<Gallery />} />
            <Route path="/offers/:type" element={<OffersPage />} />
            {/* Public — unauthenticated access only */}
            <Route path="/login" element={<PublicOnlyRoute><Login /></PublicOnlyRoute>} />
            <Route path="/register" element={<PublicOnlyRoute><Register /></PublicOnlyRoute>} />

            {/* Protected */}
            <Route path="/" element={<ProtectedRoute><Home /></ProtectedRoute>} />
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
