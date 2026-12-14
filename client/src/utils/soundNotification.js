import bellSoundUrl from '../notification/Bell.mp3';
import toast from 'react-hot-toast';

// ── Debug Logger (no secrets) ──────────────────────────────────────────────
export const debugBellLog = (reason, details = {}) => {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('debugBell') === '1') {
      console.log('[debugBell]', reason, details);
    }
  } catch (_) {}
};

// ── Audio Unlock & Playback State ──────────────────────────────────────────
let isUnlocked = false;
let unlockPromise = null;
let sharedAudio = null;
const unlockListeners = new Set();

const getSharedAudio = () => {
  if (typeof Audio === 'undefined') return null;
  if (!sharedAudio) {
    sharedAudio = new Audio(bellSoundUrl);
    sharedAudio.preload = 'auto';
  }
  return sharedAudio;
};

const notifyUnlockListeners = () => {
  unlockListeners.forEach((cb) => {
    try {
      cb(true);
    } catch (_) {}
  });
};

export const isAudioUnlocked = () => isUnlocked;

export const onAudioUnlock = (cb) => {
  if (typeof cb !== 'function') return () => {};
  unlockListeners.add(cb);
  return () => unlockListeners.delete(cb);
};

/**
 * Unlock HTML5 Audio playback via a user tap/gesture.
 */
export const unlockAudio = () => {
  if (isUnlocked) return Promise.resolve(true);
  if (unlockPromise) return unlockPromise;

  try {
    const audio = getSharedAudio();
    if (!audio) return Promise.resolve(false);
    audio.muted = true;
    audio.volume = 0;
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      unlockPromise = playPromise
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = false;
          audio.volume = 1.0;
          isUnlocked = true;
          notifyUnlockListeners();
          debugBellLog('audio_unlocked');
          return true;
        })
        .catch(() => {
          audio.muted = false;
          audio.volume = 1.0;
          return false;
        })
        .finally(() => {
          unlockPromise = null;
        });
      return unlockPromise;
    }
  } catch (_) {
    // Unsupported or blocked
  }
  return Promise.resolve(false);
};

// Global unlock listener on user gesture: stays attached until audio actually unlocks
if (typeof window !== 'undefined') {
  const gestureEvents = ['pointerdown', 'click', 'touchend', 'keydown'];
  const detachListeners = () => {
    gestureEvents.forEach((ev) => window.removeEventListener(ev, handleUserGesture));
  };
  const handleUserGesture = () => {
    unlockAudio().then((ok) => {
      if (ok) detachListeners();
    });
  };
  gestureEvents.forEach((ev) => {
    window.addEventListener(ev, handleUserGesture, { passive: true });
  });
}

/**
 * Play the cafe order bell sound.
 * @param {number} times - Number of times to ring (default: 1)
 */
export const playBellSound = async (times = 1) => {
  try {
    const audio = getSharedAudio();
    if (!audio) return false;
    audio.muted = false;
    audio.volume = 1.0;
    audio.currentTime = 0;
    await audio.play();
    isUnlocked = true;
    notifyUnlockListeners();
    debugBellLog('audio_played', { times });

    if (times > 1) {
      setTimeout(() => {
        try {
          const secondAudio = getSharedAudio();
          if (secondAudio) {
            secondAudio.muted = false;
            secondAudio.volume = 1.0;
            secondAudio.currentTime = 0;
            secondAudio.play().catch(() => {});
          }
        } catch (_) {}
      }, 900);
    }
    return true;
  } catch (_) {
    // Browser may have blocked autoplay without user gesture
    debugBellLog('audio_blocked');
    return false;
  }
};

// ── Deduplication Cache ────────────────────────────────────────────────────
// Prevents playing sound or showing duplicate toasts when WebSocket, polling,
// and Service Worker Web Push events fire for the exact same order event.
const recentEventKeys = new Map();
const DEDUPE_TTL_MS = 60000; // 60 seconds

export const normalizeOrderEventKind = (kind = 'alert') => {
  const k = String(kind || 'alert').trim().toLowerCase();
  if (k === 'completed' || k === 'order_completed' || k === 'ready') return 'completed';
  if (k === 'new' || k === 'new-order' || k === 'new_order') return 'new';
  return k || 'alert';
};

export const shouldNotifyEvent = (orderId, kind = 'alert') => {
  if (!orderId) return true;
  const normalizedKind = normalizeOrderEventKind(kind);
  const key = `${orderId}_${normalizedKind}`;
  const now = Date.now();

  if (recentEventKeys.has(key)) {
    const timestamp = recentEventKeys.get(key);
    if (now - timestamp < DEDUPE_TTL_MS) {
      debugBellLog('skipped_dedupe_cache', { orderId, kind: normalizedKind });
      return false; // Duplicate: skip notification
    }
  }

  recentEventKeys.set(key, now);

  // Periodic cleanup
  if (recentEventKeys.size > 200) {
    for (const [k, t] of recentEventKeys.entries()) {
      if (now - t > DEDUPE_TTL_MS) recentEventKeys.delete(k);
    }
  }

  return true;
};

/**
 * Trigger combined Bell Sound + Toast notification with strict deduplication.
 * Can be called from Socket.io events, Service Worker postMessages, or polling hooks.
 */
export const notifyOrderEvent = ({
  orderId,
  kind = 'alert',
  message,
  playTwice = false,
  showToast = true,
}) => {
  if (!shouldNotifyEvent(orderId, kind)) {
    return false;
  }

  // Play bell sound
  playBellSound(playTwice ? 2 : 1);

  // Vibrate if available on mobile
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([200, 100, 200]);
    }
  } catch (_) {}

  // Show in-page toast
  if (showToast && message) {
    toast.success(message, {
      duration: 5000,
      icon: '🔔',
    });
  }

  return true;
};

// ── Service Worker postMessage Listener ────────────────────────────────────
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'push') {
      const { orderId, kind, title, body } = event.data;
      const message = body || title || 'New order alert';

      const triggered = notifyOrderEvent({
        orderId,
        kind: kind || 'alert',
        message,
        playTwice: false,
        showToast: true,
      });

      debugBellLog(triggered ? 'sw_push_played' : 'sw_push_skipped', {
        orderId,
        kind: kind || 'alert',
      });

      // Dispatch window event so open pages (StaffOrders, OrderTracking) can update local state/badges
      if (triggered && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('doodcafe_push_event', {
            detail: event.data,
          })
        );
      }
    }
  });
}
