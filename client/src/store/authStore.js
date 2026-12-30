import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import axiosInstance from '../api/axiosInstance';
import useCartStore from './cartStore';
import {
  unsubscribePushSilently,
  rebindPushSubscriptionSilently,
} from '../hooks/usePushSubscription';

const useAuthStore = create(
  persist(
    (set, get) => ({
      user: null,
      accessToken: null,
      isAuthenticated: false,
      isLoading: false,

      login: async (email, password) => {
        set({ isLoading: true });
        try {
          const { data } = await axiosInstance.post('/auth/login', { email, password });
          // ApiResponse wraps payload under data.data
          const payload = data.data ?? data;
          const token = payload.accessToken;
          const refresh = payload.refreshToken;
          const user = payload.user;
          localStorage.setItem('accessToken', token);
          if (refresh) localStorage.setItem('refreshToken', refresh);
          set({ user, accessToken: token, isAuthenticated: true, isLoading: false });
          rebindPushSubscriptionSilently(user?.role);
          return data;
        } finally {
          set((s) => s.isLoading ? { isLoading: false } : {});
        }
      },

      register: async (nameOrPayload, email, password, phone) => {
        set({ isLoading: true });
        try {
          const reqPayload =
            nameOrPayload && typeof nameOrPayload === 'object'
              ? {
                  name: nameOrPayload.name,
                  username: nameOrPayload.username,
                  email: nameOrPayload.email || undefined,
                  password: nameOrPayload.password,
                  phone: nameOrPayload.phone,
                }
              : { name: nameOrPayload, email: email || undefined, password, phone };
          const { data } = await axiosInstance.post('/auth/register', reqPayload);
          // ApiResponse wraps payload under data.data
          const payload = data.data ?? data;
          const token = payload.accessToken;
          const refresh = payload.refreshToken;
          const user = payload.user;
          localStorage.setItem('accessToken', token);
          if (refresh) localStorage.setItem('refreshToken', refresh);
          set({ user, accessToken: token, isAuthenticated: true, isLoading: false });
          rebindPushSubscriptionSilently(user?.role);
          return data;
        } finally {
          set((s) => s.isLoading ? { isLoading: false } : {});
        }
      },

      logout: async () => {
        const token =
          (typeof localStorage !== 'undefined' ? localStorage.getItem('accessToken') : null) ||
          get().accessToken;

        // Clear client auth immediately so UI and route guards never freeze waiting on network calls
        if (typeof localStorage !== 'undefined') {
          localStorage.removeItem('accessToken');
          localStorage.removeItem('refreshToken');
        }
        useCartStore.getState().clearActiveOffer();
        set({ user: null, accessToken: null, isAuthenticated: false });

        // Non-blocking background server & push cleanup with a short timeout
        Promise.allSettled([
          unsubscribePushSilently(),
          axiosInstance.post(
            '/auth/logout',
            {},
            {
              timeout: 4000,
              _retry: true,
              headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            }
          ),
        ]).catch(() => {});
      },

      // Fetch fresh user data from server (called on app boot for logged-in users)
      fetchMe: async () => {
        try {
          const { data } = await axiosInstance.get('/auth/me');
          const u = data.data?.user ?? data.user;
          const slidingRefresh = data.data?.refreshToken;
          if (slidingRefresh && typeof localStorage !== 'undefined') {
            localStorage.setItem('refreshToken', slidingRefresh);
          }
          if (u) {
            const resolvedRole = u.role ?? get().user?.role ?? 'customer';
            set((state) => ({
              user: {
                id: u._id ?? u.id,
                name: u.name,
                email: u.email,
                phone: u.phone ?? null,
                role: u.role ?? state.user?.role ?? 'customer',
              },
              isAuthenticated: true,
            }));
            rebindPushSubscriptionSilently(resolvedRole);
          }
        } catch (err) {
          // Invalidate session on explicit 401 or 403 (e.g., 7-day refresh token expired) — ignore transient network errors
          const status = err?.response?.status;
          if (status === 401 || status === 403) {
            await unsubscribePushSilently();
            localStorage.removeItem('accessToken');
            localStorage.removeItem('refreshToken');
            set({ user: null, accessToken: null, isAuthenticated: false });
          }
        }
      },

      /**
       * clearAuth — Synchronous, atomic session purge.
       * Called by ProtectedRoute when a structurally invalid or expired
       * token is detected in localStorage, ensuring no stale auth state
       * remains before the redirect to /login is issued.
       */
      clearAuth: () => {
        unsubscribePushSilently();
        localStorage.removeItem('accessToken');
        localStorage.removeItem('refreshToken');
        useCartStore.getState().clearActiveOffer();
        set({ user: null, accessToken: null, isAuthenticated: false });
      },

      setLoading: (val) => set({ isLoading: val }),
    }),
    {
      name: 'doodcafe-auth',
      partialize: (state) => ({
        user: state.user,
        accessToken: state.accessToken,
        isAuthenticated: state.isAuthenticated,
      }),
    }
  )
);

export default useAuthStore;

if (typeof window !== 'undefined') {
  window.addEventListener('doodcafe:token-refreshed', (e) => {
    const newToken = e?.detail;
    if (newToken) {
      useAuthStore.setState({ accessToken: newToken });
    }
  });

  window.addEventListener('doodcafe:auth-expired', () => {
    useAuthStore.setState({ user: null, accessToken: null, isAuthenticated: false });
  });
}

