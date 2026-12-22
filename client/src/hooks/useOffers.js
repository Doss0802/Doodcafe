import { useEffect } from 'react';
import { create } from 'zustand';
import { io } from 'socket.io-client';
import axiosInstance from '../api/axiosInstance';
import { getSocketServerUrl } from '../pages/admin/adminSocket';
import { playBellSound, onAudioUnlock } from '../utils/soundNotification';

const SEEN_OFFERS_KEY = 'doodcafe_seen_offer_popups';

function hasSeenOfferPopup(offerId) {
  if (!offerId || typeof window === 'undefined') return true;
  const key = String(offerId);
  try {
    const sessRaw = sessionStorage.getItem(SEEN_OFFERS_KEY);
    if (sessRaw && JSON.parse(sessRaw).includes(key)) return true;
  } catch (_) {}
  try {
    const localRaw = localStorage.getItem(SEEN_OFFERS_KEY);
    if (localRaw && JSON.parse(localRaw).includes(key)) return true;
  } catch (_) {}
  return false;
}

function markOfferPopupSeen(offerId) {
  if (!offerId || typeof window === 'undefined') return;
  const key = String(offerId);
  [sessionStorage, localStorage].forEach((store) => {
    try {
      const raw = store.getItem(SEEN_OFFERS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      const arr = Array.isArray(list) ? list : [];
      if (!arr.includes(key)) {
        const next = [key, ...arr].slice(0, 50);
        store.setItem(SEEN_OFFERS_KEY, JSON.stringify(next));
      }
    } catch (_) {}
  });
}

function sortOffersNewest(raw) {
  return [...raw].sort((a, b) => {
    const timeA = new Date(a.createdAt || a.startAt || 0).getTime();
    const timeB = new Date(b.createdAt || b.startAt || 0).getTime();
    return timeB - timeA;
  });
}

/**
 * Shared Zustand store for live cafe offers.
 * Stores all live offers (both dine-in and delivery) fetched from GET /api/offers.
 */
export const useOffersStore = create((set, get) => ({
  offers: [],
  loading: false,
  error: null,
  lastFetched: null,
  popupOffer: null,

  dismissOfferPopup: () => set({ popupOffer: null }),

  receiveLiveOffer: (offer) => {
    if (!offer || !offer.id) return;
    set((state) => {
      const filtered = state.offers.filter((o) => o.id !== offer.id);
      return { offers: sortOffersNewest([offer, ...filtered]) };
    });

    if (!hasSeenOfferPopup(offer.id)) {
      markOfferPopupSeen(offer.id);
      set({ popupOffer: offer });
      playBellSound(1)
        .then((played) => {
          if (!played) {
            const unsub = onAudioUnlock(() => {
              unsub();
              playBellSound(1).catch(() => {});
            });
          }
        })
        .catch(() => {});
    }
  },

  fetchOffers: async () => {
    // Prevent duplicate in-flight requests
    if (get().loading) return;

    set({ loading: true, error: null });
    try {
      const res = await axiosInstance.get('/offers');
      const raw = res.data?.data || [];

      set({
        offers: sortOffersNewest(raw),
        loading: false,
        lastFetched: Date.now(),
      });
    } catch (err) {
      set({ error: err, loading: false });
    }
  },
}));

// Global subscriber tracker, poll interval, and public /offers socket singleton
let activeSubscribers = 0;
let pollTimer = null;
let focusHandler = null;
let visibilityHandler = null;
let offersSocket = null;

function ensureOffersSocket() {
  if (typeof window === 'undefined' || offersSocket) return;
  offersSocket = io(`${getSocketServerUrl()}/offers`, {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 10,
    reconnectionDelay: 2000,
    withCredentials: true,
  });

  offersSocket.on('new-offer', (offer) => {
    useOffersStore.getState().receiveLiveOffer(offer);
  });

  offersSocket.on('offers-updated', () => {
    useOffersStore.getState().fetchOffers();
  });
}

function teardownOffersSocket() {
  if (offersSocket) {
    offersSocket.off('new-offer');
    offersSocket.off('offers-updated');
    offersSocket.disconnect();
    offersSocket = null;
  }
}

/**
 * Custom hook to consume offers.
 * Loads on mount, connects to public /offers Socket.io for instant updates,
 * refetches on focus/visibility, and polls every 30s as fallback.
 */
export function useOffers() {
  const { offers, loading, error, fetchOffers, popupOffer, dismissOfferPopup } = useOffersStore();

  useEffect(() => {
    activeSubscribers += 1;
    ensureOffersSocket();

    // Start background listeners on first active subscriber
    if (activeSubscribers === 1) {
      fetchOffers();

      focusHandler = () => {
        useOffersStore.getState().fetchOffers();
      };

      visibilityHandler = () => {
        if (document.visibilityState === 'visible') {
          useOffersStore.getState().fetchOffers();
        }
      };

      window.addEventListener('focus', focusHandler);
      document.addEventListener('visibilitychange', visibilityHandler);

      pollTimer = setInterval(() => {
        useOffersStore.getState().fetchOffers();
      }, 30000);
    }

    return () => {
      activeSubscribers -= 1;
      if (activeSubscribers <= 0) {
        activeSubscribers = 0;
        teardownOffersSocket();
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (focusHandler) {
          window.removeEventListener('focus', focusHandler);
          focusHandler = null;
        }
        if (visibilityHandler) {
          document.removeEventListener('visibilitychange', visibilityHandler);
          visibilityHandler = null;
        }
      }
    };
  }, [fetchOffers]);

  return {
    offers,
    loading,
    error,
    refetch: fetchOffers,
    popupOffer,
    dismissOfferPopup,
  };
}

export default useOffers;
