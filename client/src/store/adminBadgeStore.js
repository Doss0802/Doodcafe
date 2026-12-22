import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

const useAdminBadgeStore = create(
  persist(
    (set) => ({
      unseenOrders: 0,
      unseenEventBookings: 0,

      incrementUnseenOrders: () =>
        set((state) => ({ unseenOrders: (state.unseenOrders || 0) + 1 })),

      resetUnseenOrders: () => set({ unseenOrders: 0 }),

      incrementUnseenEventBookings: () =>
        set((state) => ({ unseenEventBookings: (state.unseenEventBookings || 0) + 1 })),

      resetUnseenEventBookings: () => set({ unseenEventBookings: 0 }),
    }),
    {
      name: 'doodcafe-admin-unseen-badges',
      storage: createJSONStorage(() => sessionStorage),
    }
  )
);

export default useAdminBadgeStore;
