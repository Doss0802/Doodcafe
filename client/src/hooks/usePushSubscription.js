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

function vapidKeysMatch(existingKeyBuffer, expectedBytes) {
  if (!existingKeyBuffer || !expectedBytes) return false;
  const existingBytes = new Uint8Array(existingKeyBuffer);
  if (existingBytes.length !== expectedBytes.length) return false;
  for (let i = 0; i < existingBytes.length; i += 1) {
    if (existingBytes[i] !== expectedBytes[i]) return false;
  }
  return true;
}

async function ensurePushSubscriptionForKey(reg, publicKey) {
  const convertedKey = urlBase64ToUint8Array(publicKey);
  let existingSub = await reg.pushManager.getSubscription();

  if (existingSub) {
    const existingAppServerKey = existingSub.options?.applicationServerKey;
    if (!existingAppServerKey || vapidKeysMatch(existingAppServerKey, convertedKey)) {
      return existingSub;
    }
    await existingSub.unsubscribe().catch(() => {});
    existingSub = null;
  }

  try {
    return await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: convertedKey,
    });
  } catch (err) {
    if (err?.name === 'InvalidStateError') {
      const staleSub = await reg.pushManager.getSubscription();
      if (staleSub) {
        await staleSub.unsubscribe().catch(() => {});
      }
      return await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedKey,
      });
    }
    throw err;
  }
}

const isIOS = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return (/iPad|iPhone|iPod/.test(ua) || isIPadOS) && !window.MSStream;
};

const isStandalone = () => {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
};

/**
 * Silently unsubscribe browser push subscription & delete server record before clearing auth token.
 * Never throws so logout always completes.
 */
export async function unsubscribePushSilently() {
  try {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window)
    ) {
      return;
    }

    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return;

    const sub = await reg.pushManager.getSubscription();
    if (!sub) return;

    const endpoint = sub.endpoint;
    if (endpoint) {
      await axiosInstance.post('/push/unsubscribe', { endpoint }).catch(() => { });
    }
    await sub.unsubscribe().catch(() => { });
  } catch (_) {
    // Ignore errors; logout must never fail
  }
}

/**
 * Silently rebind an existing push subscription to the current logged-in user/role.
 * Only runs when Notification.permission === 'granted' and a subscription already exists.
 * Never requests notification permission outside a user tap.
 */
export async function rebindPushSubscriptionSilently(role = 'customer', orderId = null) {
  try {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window) ||
      Notification.permission !== 'granted'
    ) {
      return;
    }

    let reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) {
      reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    }
    await navigator.serviceWorker.ready;

    const res = await axiosInstance.get('/push/public-key');
    const publicKey = res?.data?.data?.publicKey;
    if (!publicKey) return false;

    const sub = await ensurePushSubscriptionForKey(reg, publicKey);

    await axiosInstance.post('/push/subscribe', {
      subscription: sub.toJSON(),
      role: role || 'customer',
      orderId: orderId ? String(orderId) : null,
    });
    return true;
  } catch (_) {
    // Non-fatal silent rebind
    return false;
  }
}

/**
 * Custom hook to manage Web Push subscription state & permission flow.
 */
export function usePushSubscription(options = {}) {
  const defaultRole =
    typeof options === 'string' ? options : options?.defaultRole || 'customer';
  const [permission, setPermission] = useState(() => {
    return typeof Notification !== 'undefined' ? Notification.permission : 'default';
  });
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isPushAvailable, setIsPushAvailable] = useState(true);
  const [loading, setLoading] = useState(false);
  const [iosPrompt, setIosPrompt] = useState(false);

  const isSupported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const [checking, setChecking] = useState(isSupported);
  const isIosNonStandalone = isIOS() && !isStandalone();

  // Check current subscription status and server VAPID key availability on mount
  useEffect(() => {
    let mounted = true;

    axiosInstance
      .get('/push/public-key')
      .then((res) => {
        if (mounted) {
          setIsPushAvailable(Boolean(res?.data?.data?.publicKey));
        }
      })
      .catch(() => {
        // Keep current availability on transient network errors
      });

    if (!isSupported) {
      return () => {
        mounted = false;
      };
    }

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
      .catch(() => { })
      .finally(() => {
        if (mounted) setChecking(false);
      });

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
        toast('Tap Share, then Add to Home Screen, open the Dood Cafe icon, then tap Notify me.', {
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
        // Request browser permission first inside the user gesture before async SW setup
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

        // Register SW with root scope
        const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        await navigator.serviceWorker.ready;

        // Fetch public VAPID key from backend
        const res = await axiosInstance.get('/push/public-key');
        const publicKey = res.data?.data?.publicKey;

        if (!publicKey) {
          setIsPushAvailable(false);
          toast.error('Push notifications are not configured on the server right now.');
          setLoading(false);
          return false;
        }
        setIsPushAvailable(true);

        const sub = await ensurePushSubscriptionForKey(reg, publicKey);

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
    isPushAvailable,
    iosPrompt,
    permission,
    isSubscribed,
    status,
    loading,
    checking,
    subscribe,
    unsubscribe,
  };
}

export default usePushSubscription;
