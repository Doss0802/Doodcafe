/**
 * ProtectedRoute — Strict client-side authentication & role guard.
 *
 * Guards:
 *   1. Hydration gap  — shows a spinner until Zustand persist has rehydrated
 *                       from localStorage (avoids flash-redirect on hard reload).
 *   2. Token validity — checks that a structurally valid JWT string exists in
 *                       localStorage; purges all auth state and redirects to
 *                       /login if the token is absent or malformed.
 *   3. Auth state     — redirects unauthenticated users to /login, preserving
 *                       the intended destination in ?redirect= for post-login nav.
 *   4. Role guard     — for adminOnly routes, blocks access if the user role is
 *                       not 'admin' or 'manager', rendering a Forbidden view.
 *
 * Usage:
 *   <ProtectedRoute>          — any authenticated user
 *   <ProtectedRoute adminOnly> — admin / manager only
 */

import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ShieldOff, Home } from 'lucide-react';
import useAuthStore from '../store/authStore';

/* ── Helpers ─────────────────────────────────────────────────── */

/**
 * Returns true only if `token` looks like a structurally valid JWT
 * (three base64url segments separated by dots). Does NOT verify the
 * signature — that is the server's responsibility.
 */
function isStructurallyValidJwt(token) {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    // Attempt to parse the payload to catch obvious garbage strings;
    // do not reject short-lived accessToken expiration here so axiosInstance can silently refresh via 7-day cookie.
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!payload || (!payload.id && !payload.sub)) return false;
    return true;
  } catch {
    return false;
  }
}

/* ── Forbidden page ──────────────────────────────────────────── */
function ForbiddenPage() {
  const role = useAuthStore((s) => s.user?.role);
  const isStaff = role === 'staff';
  return (
    <main
      id="forbidden-page"
      style={{
        minHeight: '60vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '1rem',
        textAlign: 'center',
        padding: '2rem',
        fontFamily: 'Outfit, sans-serif',
      }}
    >
      <ShieldOff
        size={52}
        strokeWidth={1.4}
        style={{ color: 'var(--accent, #D4A017)', opacity: 0.85 }}
        aria-hidden="true"
      />
      <h1 style={{ fontSize: '1.6rem', fontWeight: 700, margin: 0 }}>
        Access Denied
      </h1>
      <p style={{ color: 'var(--text-muted, #888)', maxWidth: 360, margin: 0 }}>
        You don't have permission to view this page.
        This area is restricted to administrators only.
      </p>
      <a
        href={isStaff ? '/menu' : '/'}
        id="forbidden-go-home-btn"
        className="btn btn-primary-sm"
        style={{ marginTop: '0.5rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
      >
        <Home size={14} /> {isStaff ? 'Back to Cafe Menu' : 'Back to Home'}
      </a>
    </main>
  );
}

/* ── Auth loading splash ─────────────────────────────────────── */
function AuthLoadingSpinner() {
  return (
    <div
      id="auth-guard-spinner"
      role="status"
      aria-label="Verifying session…"
      style={{
        minHeight: '60vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <span className="loading-spinner" style={{ width: 32, height: 32 }} />
    </div>
  );
}

/* ── ProtectedRoute ──────────────────────────────────────────── */
export function ProtectedRoute({ children, adminOnly = false, staffOnly = false, allowedRoles = null }) {
  const { isAuthenticated, user, clearAuth } = useAuthStore();
  const location = useLocation();

  /**
   * Hydration guard — initialize synchronously from Zustand persist's hasHydrated()
   * so already-hydrated stores never flash an empty 60vh splash gap on route switches.
   */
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

  const storedToken =
    typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null;
  const hasInvalidToken = isAuthenticated && !isStructurallyValidJwt(storedToken);

  // Move clearAuth() out of synchronous render into useEffect so Zustand state
  // never mutates during React's render phase.
  useEffect(() => {
    if (hydrated && hasInvalidToken) {
      clearAuth();
    }
  }, [hydrated, hasInvalidToken, clearAuth]);

  // ── Guard 1: Wait for hydration ──────────────────────────────
  if (!hydrated) {
    return <AuthLoadingSpinner />;
  }

  // ── Guard 2 & 3: Token structural validity + Authentication check ──
  // Even if isAuthenticated is true in the store, check that a
  // structurally valid token actually exists in localStorage.
  // An absent / tampered token redirects immediately while useEffect purges state.
  if (hasInvalidToken || !isAuthenticated) {
    return (
      <Navigate
        to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`}
        replace
      />
    );
  }

  // ── Guard 4: Role-based access control ───────────────────────
  if (allowedRoles && Array.isArray(allowedRoles) && !allowedRoles.includes(user?.role)) {
    return <ForbiddenPage />;
  }
  if (adminOnly && !['admin', 'manager'].includes(user?.role)) {
    return <ForbiddenPage />;
  }
  if (staffOnly && !['admin', 'manager', 'staff'].includes(user?.role)) {
    return <ForbiddenPage />;
  }

  return children;
}
