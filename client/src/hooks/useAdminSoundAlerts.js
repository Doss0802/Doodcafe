import { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  isAudioUnlocked,
  isAudioBlocked,
  onAudioStatusChange,
  enableAndTestBellSound,
  notifyOrderEvent,
} from '../utils/soundNotification';
import { resolveOrderType, isVisibleStaffOrder } from '../pages/staff/components/staffOrderStatus';
import { usePushSubscription } from './usePushSubscription';

/**
 * Shared hook for Admin & Staff panels to manage single-gesture audio unlock,
 * Web Push subscription, alert testing, and new-order bell + toast alerts.
 */
export function useAdminSoundAlerts(role = 'staff', externalPush = null) {
  const internalPush = usePushSubscription(role);
  const push = externalPush || internalPush;

  const [soundUnlocked, setSoundUnlocked] = useState(() => isAudioUnlocked());
  const [soundBlocked, setSoundBlocked] = useState(() => isAudioBlocked());
  const [testingSound, setTestingSound] = useState(false);

  useEffect(() => {
    setSoundUnlocked(isAudioUnlocked());
    setSoundBlocked(isAudioBlocked());

    const unsubscribe = onAudioStatusChange(({ unlocked, blocked }) => {
      setSoundUnlocked(unlocked);
      setSoundBlocked(blocked);
    });

    return unsubscribe;
  }, []);

  const isPushSupported = push.isSupported;
  const isIosNonStandalone = push.isIosNonStandalone;
  const isPushAvailable = push.isPushAvailable;
  const pushPermission = push.permission;
  const isPushSubscribed = push.isSubscribed;
  const isPushDenied = isPushSupported && pushPermission === 'denied';
  const pushNotGranted = isPushSupported && pushPermission !== 'granted';
  const pushNeedsSubscribe =
    isPushSupported &&
    isPushAvailable &&
    !isIosNonStandalone &&
    (!isPushSubscribed || pushPermission !== 'granted');

  const audioNeedsUnlock = !soundUnlocked || soundBlocked;
  const bothActive =
    !audioNeedsUnlock &&
    !isIosNonStandalone &&
    (!isPushSupported || (pushPermission === 'granted' && (isPushSubscribed || !isPushAvailable)));
  const needsBanner =
    audioNeedsUnlock || pushNotGranted || pushNeedsSubscribe || isIosNonStandalone;

  const enableSoundAndPushAlerts = useCallback(async () => {
    setTestingSound(true);
    try {
      // Trigger both audio unlock/test chime AND push permission/subscribe synchronously
      // within the same click gesture so browser transient activation is preserved,
      // while isolating push errors so push failure never marks audio as blocked.
      const soundPromise = enableAndTestBellSound().catch(() => false);

      let pushPromise = Promise.resolve(false);
      if (isPushSupported && !isIosNonStandalone) {
        if (pushPermission === 'denied') {
          toast.error(
            'Mobile push notifications are blocked in browser settings. Enable them in site permissions; in-app bell sound stays active.'
          );
        } else if (pushPermission !== 'granted' || !isPushSubscribed) {
          pushPromise = Promise.resolve()
            .then(() => push.subscribe(role))
            .catch(() => false);
        }
      }

      const [soundOk] = await Promise.all([soundPromise, pushPromise]);

      if (soundOk) {
        setSoundUnlocked(true);
        setSoundBlocked(false);
        if (bothActive) {
          toast.success('Bell sound tested!', { icon: '🔔' });
        }
      } else {
        setSoundBlocked(true);
        toast.error('Browser blocked audio. Please allow sound for this site.');
      }

      return soundOk;
    } finally {
      setTestingSound(false);
    }
  }, [
    bothActive,
    isIosNonStandalone,
    isPushSubscribed,
    isPushSupported,
    push,
    pushPermission,
    role,
  ]);

  const triggerNewOrderAlert = useCallback((freshOrder) => {
    if (!freshOrder || !isVisibleStaffOrder(freshOrder)) return false;

    const orderType = resolveOrderType(freshOrder);
    const orderNum =
      freshOrder?.billNumber ||
      freshOrder?.orderNumber ||
      (freshOrder?.id || freshOrder?._id ? String(freshOrder.id || freshOrder._id).slice(-5) : '');
    const typeLabel =
      orderType === 'takeaway' ? 'Takeaway' : orderType === 'dine-in' ? 'Dine-in' : 'Delivery';

    return notifyOrderEvent({
      orderId: freshOrder?.id || freshOrder?._id,
      kind: 'new',
      message: `🔔 New order #${orderNum} (${typeLabel}) arrived!`,
      onPlaybackResult: (played) => {
        if (!played) {
          setSoundBlocked(true);
        } else {
          setSoundUnlocked(true);
          setSoundBlocked(false);
        }
      },
    });
  }, []);

  return {
    soundUnlocked,
    soundBlocked,
    audioNeedsUnlock,
    isPushSupported,
    isIosNonStandalone,
    isPushAvailable,
    pushPermission,
    isPushSubscribed,
    isPushDenied,
    pushLoading: push.loading,
    bothActive,
    needsUnlock: needsBanner,
    testingSound: testingSound || push.loading,
    enableSoundAlerts: enableSoundAndPushAlerts,
    triggerNewOrderAlert,
  };
}

export default useAdminSoundAlerts;
