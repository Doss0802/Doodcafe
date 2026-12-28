/**
 * PublicOnlyRoute — Redirects already-authenticated users away from
 * purely public pages (e.g. /login, /register) so they never land on
 * them after a successful session is already active.
 *
 * Behaviour:
 *   • Authenticated + admin/manager  → /admin
 *   • Authenticated + customer       → /
 *   • Unauthenticated                → renders children normally
 *
 * Uses the same hydration guard as ProtectedRoute so a hard reload
 * on /login doesn't flash the form before the store rehydrates.
 */

import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import useAuthStore from '../store/authStore';

/* ── Tiny loading state ──────────────────────────────────────── */
function HydrationSplash() {
  return (
    <div
      id="public-route-hydration-spinner"
      role="status"
      aria-label="Loading…"
      style={{
        minHeight: '60vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <span className="loading-spinner" style={{ width: 28, height: 28 }} />
    </div>
  );
}

export function PublicOnlyRoute({ children }) {
  const { isAuthenticated, user } = useAuthStore();

  // Initialize synchronously from Zustand persist's hasHydrated() to avoid 60vh splash gaps
  const [hydrated, setHydrated] = useState(
    () => useAuthStore.persist?.hasHydrated?.() ?? true
  );

  useEffect(() => {
    if (hydrated) return undefined;
    const unsub = useAuthStore.persist?.onFinishHydration?.(() => setHydrated(true));
    if (useAuthStore.persist?.hasHydrated?.()) {
      setHydrated(true);
    }
    return unsub;
  }, [hydrated]);

  if (!hydrated) return <HydrationSplash />;

  if (isAuthenticated && user) {
    const isAdmin = ['admin', 'manager'].includes(user.role);
    const target = isAdmin ? '/admin' : user.role === 'staff' ? '/staff/orders' : '/';
    return <Navigate to={target} replace />;
  }

  return children;
}
