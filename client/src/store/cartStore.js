import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

/**
 * Extracts a normalized, non-empty string ID from an item or ID parameter.
 * Returns null if the ID is missing, null, undefined, or empty.
 */
export const getItemId = (itemOrId) => {
  if (!itemOrId) return null;
  if (typeof itemOrId === 'string' || typeof itemOrId === 'number') {
    const s = String(itemOrId).trim();
    return s.length > 0 ? s : null;
  }
  const rawId = itemOrId._id ?? itemOrId.id ?? itemOrId.menuItemId;
  if (rawId === undefined || rawId === null) return null;
  const s = String(rawId).trim();
  return s.length > 0 ? s : null;
};

/**
 * Sanitizes an array of cart items, dropping any items without a valid ID
 * and ensuring consistent id, _id, and menuItemId properties.
 */
export const sanitizeCartItems = (rawItems) => {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .filter((item) => typeof item === 'object' && item !== null && getItemId(item) !== null)
    .map((item) => {
      const id = getItemId(item);
      return {
        ...item,
        _id: id,
        id: id,
        menuItemId: id,
        price: Number(item.price) || 0,
        quantity: Math.max(1, parseInt(item.quantity, 10) || 1),
      };
    });
};

const useCartStore = create(
  persist(
    (set, get) => ({
      items: [],
      orderType: 'takeaway',
      paymentMode: 'cash',
      specialInstructions: '',
      activeOffer: null,
      offerDismissed: false,
      isOpen: false,

      // Open/close cart drawer
      openCart: () => set({ isOpen: true }),
      closeCart: () => set({ isOpen: false }),
      toggleCart: () => set((s) => ({ isOpen: !s.isOpen })),

      addItem: (menuItem) => {
        const targetId = getItemId(menuItem);
        if (!targetId) return; // Guard: never add item without valid ID

        const items = get().items;
        const existingIndex = items.findIndex((i) => getItemId(i) === targetId);
        if (existingIndex > -1) {
          const updated = [...items];
          updated[existingIndex] = {
            ...updated[existingIndex],
            quantity: updated[existingIndex].quantity + 1,
          };
          set({ items: updated });
        } else {
          set({
            items: [
              ...items,
              {
                ...menuItem,
                _id: targetId,
                id: targetId,
                menuItemId: targetId,
                quantity: 1,
              },
            ],
          });
        }
      },

      removeItem: (idOrItem) => {
        const targetId = getItemId(idOrItem);
        if (!targetId) return; // Guard: undefined ID never matches anything
        set({ items: get().items.filter((i) => getItemId(i) !== targetId) });
      },

      updateQuantity: (idOrItem, quantity) => {
        const targetId = getItemId(idOrItem);
        if (!targetId) return; // Guard: undefined ID never matches anything

        if (quantity < 1) {
          set({ items: get().items.filter((i) => getItemId(i) !== targetId) });
        } else {
          set({
            items: get().items.map((i) =>
              getItemId(i) === targetId ? { ...i, quantity } : i
            ),
          });
        }
      },

      getItemQuantity: (idOrItem) => {
        const targetId = getItemId(idOrItem);
        if (!targetId) return 0;
        const found = get().items.find((i) => getItemId(i) === targetId);
        return found ? found.quantity : 0;
      },

      clearCart: () => set({ items: [], specialInstructions: '', activeOffer: null, offerDismissed: false }),

      setActiveOffer: (offer, { syncOrderType = true } = {}) => {
        if (!offer || !offer.id) {
          set({ activeOffer: null });
          return;
        }
        const pct = offer.discountPercent != null && Number.isFinite(Number(offer.discountPercent))
          ? Number(offer.discountPercent)
          : null;
        const minAmt = offer.minOrderAmount != null && Number.isFinite(Number(offer.minOrderAmount))
          ? Number(offer.minOrderAmount)
          : null;
        set({
          activeOffer: {
            id: offer.id,
            title: offer.title || '',
            offerType: offer.offerType || 'dine-in',
            discountPercent: pct,
            minOrderAmount: minAmt,
          },
          offerDismissed: false,
          orderType: syncOrderType ? (offer.offerType || get().orderType) : get().orderType,
        });
      },

      syncActiveOffer: (liveOffers = [], hasFetched = false) => {
        const curr = get().activeOffer;
        if (!curr || !Array.isArray(liveOffers)) return;
        const fresh = liveOffers.find((o) => o.id === curr.id);
        if (!fresh) {
          if (hasFetched) set({ activeOffer: null });
          return;
        }
        const nextPct = fresh.discountPercent != null && Number.isFinite(Number(fresh.discountPercent))
          ? Number(fresh.discountPercent)
          : null;
        const nextMin = fresh.minOrderAmount != null && Number.isFinite(Number(fresh.minOrderAmount))
          ? Number(fresh.minOrderAmount)
          : null;
        if (
          curr.title !== fresh.title ||
          curr.offerType !== fresh.offerType ||
          curr.discountPercent !== nextPct ||
          curr.minOrderAmount !== nextMin
        ) {
          set({
            activeOffer: {
              id: fresh.id,
              title: fresh.title || '',
              offerType: fresh.offerType || 'dine-in',
              discountPercent: nextPct,
              minOrderAmount: nextMin,
            },
          });
        }
      },

      clearActiveOffer: () => set({ activeOffer: null, offerDismissed: true }),

      setOrderType: (type) => {
        const curr = get().activeOffer;
        if (curr && curr.offerType !== type) {
          set({ orderType: type, activeOffer: null });
        } else {
          set({ orderType: type });
        }
      },
      setPaymentMode: (mode) => set({ paymentMode: mode }),
      setSpecialInstructions: (text) => set({ specialInstructions: text }),

      // Computed
      get totalItems() {
        return get().items.reduce((sum, i) => sum + i.quantity, 0);
      },

      get totalAmount() {
        return get().items.reduce((sum, i) => sum + i.price * i.quantity, 0);
      },
    }),
    {
      name: 'doodcafe-cart',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        items: state.items,
        orderType: state.orderType,
        paymentMode: state.paymentMode,
        specialInstructions: state.specialInstructions,
        activeOffer: state.activeOffer,
      }),
      merge: (persistedState, currentState) => ({
        ...currentState,
        ...persistedState,
        items: sanitizeCartItems(persistedState?.items),
        orderType: persistedState?.orderType || currentState.orderType,
        paymentMode: persistedState?.paymentMode || currentState.paymentMode,
        activeOffer: persistedState?.activeOffer || null,
        specialInstructions:
          typeof persistedState?.specialInstructions === 'string'
            ? persistedState.specialInstructions
            : currentState.specialInstructions,
      }),
    }
  )
);

export default useCartStore;
