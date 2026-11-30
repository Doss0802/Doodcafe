import { useState, useEffect, useCallback } from 'react';
import axiosInstance from '../api/axiosInstance';
import { unlockAudio } from '../utils/soundNotification';
import toast from 'react-hot-toast';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

const isIOS = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
};

const isStandalone = () => {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
};

/**
 * Custom hook to manage Web Push subscription state & permission flow.
 */
export function usePushSubscription(options = {}) {
  const { defaultRole = 'customer' } = options;
  const [permission, setPermission] = useState(() => {
    return typeof Notification !== 'undefined' ? Notification.permission : 'default';
  });
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [iosPrompt, setIosPrompt] = useState(false);

  const isSupported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const isIosNonStandalone = isIOS() && !isStandalone();

  // Check current subscription status on mount
  useEffect(() => {
    if (!isSupported) return;

    let mounted = true;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (mounted) {
          setIsSubscribed(Boolean(sub));
          if (typeof Notification !== 'undefined') {
            setPermission(Notification.permission);
          }
        }
      })
      .catch(() => {});

    return () => {
      mounted = false;
    };
  }, [isSupported]);

  // Subscribe to push notifications (MUST be invoked from a user tap/gesture)
  const subscribe = useCallback(
    async (role = defaultRole, orderId = null) => {
      // First tap also unlocks audio playback on browsers requiring user gesture
      unlockAudio();

      if (isIosNonStandalone) {
        setIosPrompt(true);
        toast('Share > Add to Home Screen, then open the app icon and tap Enable', {
          icon: '📲',
          duration: 6000,
        });
        return false;
      }

      if (!isSupported) {
        toast.error('Web Push is not supported on this browser.');
        return false;
      }

      setLoading(true);
      try {
        // Register SW with root scope
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        await navigator.serviceWorker.ready;

        // Request browser permission
        const perm = await Notification.requestPermission();
        setPermission(perm);

        if (perm === 'denied') {
          toast.error('Notifications are blocked in browser settings.');
          setLoading(false);
          return false;
        }

        if (perm !== 'granted') {
          setLoading(false);
          return false;
        }

        // Fetch public VAPID key from backend
        const res = await axiosInstance.get('/push/public-key');
        const publicKey = res.data?.data?.publicKey;

        if (!publicKey) {
          toast.error('Push notification key not available on server.');
          setLoading(false);
          return false;
        }

        const convertedKey = urlBase64ToUint8Array(publicKey);
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: convertedKey,
        });

        // Register subscription with backend
        await axiosInstance.post('/push/subscribe', {
          subscription: sub.toJSON(),
          role,
          orderId,
        });

        setIsSubscribed(true);
        toast.success('🔔 Push notifications enabled!');
        setLoading(false);
        return true;
      } catch (err) {
        console.error('[PushSubscription] subscribe error:', err);
        toast.error('Failed to enable push notifications.');
        setLoading(false);
        return false;
      }
    },
    [defaultRole, isIosNonStandalone, isSupported]
  );

  // Unsubscribe from push notifications
  const unsubscribe = useCallback(async () => {
    if (!isSupported) return false;

    setLoading(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await axiosInstance.post('/push/unsubscribe', { endpoint });
      }
      setIsSubscribed(false);
      toast.success('Notifications turned off.');
      setLoading(false);
      return true;
    } catch (err) {
      console.error('[PushSubscription] unsubscribe error:', err);
      toast.error('Failed to unsubscribe.');
      setLoading(false);
      return false;
    }
  }, [isSupported]);

  // Overall status: 'blocked' | 'on' | 'off'
  const status = permission === 'denied' ? 'blocked' : isSubscribed ? 'on' : 'off';

  return {
    isSupported,
    isIosNonStandalone,
    iosPrompt,
    permission,
    isSubscribed,
    status,
    loading,
    subscribe,
    unsubscribe,
  };
}

export default usePushSubscription;
