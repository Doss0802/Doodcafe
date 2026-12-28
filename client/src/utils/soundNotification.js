import bellSoundUrl from '../notification/Bell.mp3';
import customerSoundUrl from '../notification/cous_notifi.mp3';
import toast from 'react-hot-toast';

// ── Debug Logger (no secrets) ──────────────────────────────────────────────
export const debugBellLog = (reason, details = {}) => {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('debugBell') === '1') {
      console.log('[debugBell]', reason, details);
    }
  } catch (_) {}
};

// ── Audio Unlock, Web Audio Buffer & Playback State ────────────────────────
const SOUND_SOURCES = {
  bell: bellSoundUrl,
  customer: customerSoundUrl,
};

let isUnlocked = false;
let isBlocked = false;
let unlockPromise = null;
let isPlayingBell = false;
let audioCtx = null;
let gestureListenersAttached = false;

const sharedAudioByKey = new Map();
const audioBufferByKey = new Map();
const bufferPromiseByKey = new Map();
const unlockListeners = new Set();
const statusListeners = new Set();

const resolveSoundKey = (soundKey) => (soundKey === 'customer' ? 'customer' : 'bell');

const getSharedAudio = (soundKey = 'bell') => {
  if (typeof Audio === 'undefined') return null;
  const key = resolveSoundKey(soundKey);
  if (!sharedAudioByKey.has(key)) {
    const audio = new Audio(SOUND_SOURCES[key]);
    audio.preload = 'auto';
    sharedAudioByKey.set(key, audio);
  }
  return sharedAudioByKey.get(key);
};

const getAudioContext = () => {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctx();
    } catch (_) {
      return null;
    }
  }
  return audioCtx;
};

const loadAudioBuffer = (soundKey = 'bell') => {
  const key = resolveSoundKey(soundKey);
  const ctx = getAudioContext();
  if (!ctx || typeof fetch === 'undefined') return Promise.resolve(null);
  if (audioBufferByKey.has(key)) return Promise.resolve(audioBufferByKey.get(key));
  if (bufferPromiseByKey.has(key)) return bufferPromiseByKey.get(key);

  const promise = fetch(SOUND_SOURCES[key])
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.arrayBuffer();
    })
    .then((arr) => ctx.decodeAudioData(arr))
    .then((decoded) => {
      audioBufferByKey.set(key, decoded);
      return decoded;
    })
    .catch((err) => {
      debugBellLog('webaudio_decode_failed', { soundKey: key, error: err?.message });
      bufferPromiseByKey.delete(key);
      return null;
    });

  bufferPromiseByKey.set(key, promise);
  return promise;
};

const playSilentWebAudioPulse = (ctx) => {
  try {
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch (_) {}
};

const notifyStatusListeners = () => {
  const status = { unlocked: isUnlocked, blocked: isBlocked };
  if (isUnlocked) {
    unlockListeners.forEach((cb) => {
      try {
        cb(true);
      } catch (_) {}
    });
  }
  statusListeners.forEach((cb) => {
    try {
      cb(status);
    } catch (_) {}
  });
};

export const isAudioUnlocked = () => isUnlocked;
export const isAudioBlocked = () => isBlocked;

export const onAudioUnlock = (cb) => {
  if (typeof cb !== 'function') return () => {};
  unlockListeners.add(cb);
  return () => unlockListeners.delete(cb);
};

export const onAudioStatusChange = (cb) => {
  if (typeof cb !== 'function') return () => {};
  statusListeners.add(cb);
  return () => statusListeners.delete(cb);
};

const gestureEvents = ['pointerdown', 'touchstart', 'click', 'touchend', 'keydown'];

const handleUserGesture = () => {
  unlockAudio().then((ok) => {
    if (ok) detachGestureListeners();
  });
};

function attachGestureListeners() {
  if (typeof window === 'undefined' || gestureListenersAttached) return;
  gestureListenersAttached = true;
  gestureEvents.forEach((ev) => {
    window.addEventListener(ev, handleUserGesture, { passive: true });
  });
}

function detachGestureListeners() {
  if (typeof window === 'undefined' || !gestureListenersAttached) return;
  gestureListenersAttached = false;
  gestureEvents.forEach((ev) => {
    window.removeEventListener(ev, handleUserGesture);
  });
}

if (typeof window !== 'undefined') {
  attachGestureListeners();
}

/**
 * Unlock HTML5 Audio + Web Audio API playback via a user tap/gesture.
 * @param {{ playTest?: boolean }} [options]
 */
export const unlockAudio = ({ playTest = false } = {}) => {
  if (isUnlocked && !playTest) return Promise.resolve(true);
  if (unlockPromise && !playTest) return unlockPromise;

  const runUnlock = async () => {
    let webAudioOk = false;
    let htmlAudioOk = false;

    // 1. Unlock Web Audio API inside the user gesture and pre-decode both audio buffers
    const ctx = getAudioContext();
    if (ctx) {
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        playSilentWebAudioPulse(ctx);
        webAudioOk = ctx.state === 'running';
        loadAudioBuffer('bell');
        loadAudioBuffer('customer');
      } catch (_) {}
    }

    // 2. Unlock HTML5 Audio elements without clobbering an active bell ring
    try {
      if (playTest) {
        const audio = getSharedAudio('bell');
        if (audio) {
          audio.muted = false;
          audio.volume = 1.0;
          audio.currentTime = 0;
          isPlayingBell = true;
          try {
            await audio.play();
            htmlAudioOk = true;
          } finally {
            setTimeout(() => {
              isPlayingBell = false;
            }, 400);
          }
        }
      } else if (!isPlayingBell) {
        const results = await Promise.all(
          ['bell', 'customer'].map(async (key) => {
            const audio = getSharedAudio(key);
            if (!audio) return false;
            try {
              audio.muted = true;
              audio.volume = 0;
              await audio.play();
              if (!isPlayingBell) {
                audio.pause();
                audio.currentTime = 0;
                audio.muted = false;
                audio.volume = 1.0;
              }
              return true;
            } catch (_) {
              if (!isPlayingBell) {
                audio.muted = false;
                audio.volume = 1.0;
              }
              return false;
            }
          })
        );
        htmlAudioOk = results.some(Boolean);
      }
    } catch (_) {
      htmlAudioOk = false;
    }

    const ok = webAudioOk || htmlAudioOk;
    if (ok) {
      isUnlocked = true;
      isBlocked = false;
      detachGestureListeners();
      notifyStatusListeners();
      debugBellLog('audio_unlocked', { webAudioOk, htmlAudioOk, playTest });
      if (playTest && !htmlAudioOk && webAudioOk) {
        await playBellSound(1);
      }
    } else {
      attachGestureListeners();
    }
    return ok;
  };

  unlockPromise = runUnlock().finally(() => {
    unlockPromise = null;
  });

  return unlockPromise;
};

/**
 * Explicit user action to unlock sound alerts and immediately play a confirmation chime.
 */
export const enableAndTestBellSound = () => unlockAudio({ playTest: true });

const playViaWebAudio = async (times = 1, soundKey = 'bell') => {
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return false;

  const buffer = await loadAudioBuffer(soundKey);
  if (!buffer) return false;

  try {
    const playOnce = (delaySec = 0) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.start(ctx.currentTime + delaySec);
    };

    playOnce(0);
    if (times > 1) {
      playOnce(1.1);
    }
    return true;
  } catch (err) {
    debugBellLog('webaudio_play_failed', { soundKey, error: err?.message });
    return false;
  }
};

const playSoundByKey = async (soundKey = 'bell', times = 1) => {
  const key = resolveSoundKey(soundKey);

  // Prefer decoded Web Audio buffer when AudioContext is unlocked & running
  const playedWebAudio = await playViaWebAudio(times, key);
  if (playedWebAudio) {
    isUnlocked = true;
    isBlocked = false;
    notifyStatusListeners();
    debugBellLog('audio_played_webaudio', { soundKey: key, times });
    return true;
  }

  try {
    const audio = getSharedAudio(key);
    if (!audio) return false;
    audio.muted = false;
    audio.volume = 1.0;
    audio.currentTime = 0;
    isPlayingBell = true;
    await audio.play();
    setTimeout(() => {
      isPlayingBell = false;
    }, 1500);
    isUnlocked = true;
    isBlocked = false;
    notifyStatusListeners();
    debugBellLog('audio_played', { soundKey: key, times });

    if (times > 1) {
      setTimeout(() => {
        try {
          const secondAudio = new Audio(SOUND_SOURCES[key]);
          secondAudio.muted = false;
          secondAudio.volume = 1.0;
          secondAudio.play().catch(() => {});
        } catch (_) {}
      }, 1100);
    }
    return true;
  } catch (err) {
    isPlayingBell = false;
    // Browser blocked autoplay without user gesture (NotAllowedError) or playback failed
    isUnlocked = false;
    isBlocked = true;
    attachGestureListeners();
    notifyStatusListeners();
    debugBellLog('audio_blocked', { soundKey: key, name: err?.name, message: err?.message });
    return false;
  }
};

/**
 * Play the cafe staff/admin order bell sound (Bell.mp3).
 * @param {number} times - Number of times to ring (default: 1)
 */
export const playBellSound = (times = 1) => playSoundByKey('bell', times);

/**
 * Play the customer order-completion notification sound (cous_notifi.mp3).
 * @param {number} times - Number of times to play (default: 1)
 */
export const playCustomerNotificationSound = (times = 1) => playSoundByKey('customer', times);

// ── Deduplication Cache ────────────────────────────────────────────────────
// Prevents playing sound or showing duplicate toasts when WebSocket, polling,
// and Service Worker Web Push events fire for the exact same order event.
const recentEventKeys = new Map();
const recentToastKeys = new Map();
const inFlightEventKeys = new Set();
const DEDUPE_TTL_MS = 60000; // 60 seconds

export const normalizeOrderEventKind = (kind = 'alert') => {
  const k = String(kind || 'alert').trim().toLowerCase();
  if (k === 'completed' || k === 'order_completed' || k === 'ready') return 'completed';
  if (k === 'new' || k === 'new-order' || k === 'new_order') return 'new';
  return k || 'alert';
};

const isKeyActiveInCache = (cache, key, now = Date.now()) => {
  if (!cache.has(key)) return false;
  if (now - cache.get(key) < DEDUPE_TTL_MS) return true;
  cache.delete(key);
  return false;
};

const recordKeyInCache = (cache, key, now = Date.now()) => {
  cache.set(key, now);
  if (cache.size > 200) {
    for (const [k, t] of cache.entries()) {
      if (now - t > DEDUPE_TTL_MS) cache.delete(k);
    }
  }
};

export const shouldNotifyEvent = (orderId, kind = 'alert') => {
  if (!orderId) return true;
  const normalizedKind = normalizeOrderEventKind(kind);
  const key = `${orderId}_${normalizedKind}`;
  const now = Date.now();

  if (isKeyActiveInCache(recentEventKeys, key, now)) {
    debugBellLog('skipped_dedupe_cache', { orderId, kind: normalizedKind });
    return false; // Duplicate: skip notification
  }

  recordKeyInCache(recentEventKeys, key, now);
  return true;
};

/**
 * Trigger combined Bell Sound + Toast notification with strict deduplication.
 * Records order ID in the 60s dedupe cache ONLY after playBellSound() resolves true,
 * allowing retry if browser autoplay policy blocked playback.
 */
export const notifyOrderEvent = ({
  orderId,
  kind = 'alert',
  message,
  playTwice = false,
  showToast = true,
  onPlaybackResult,
}) => {
  const normalizedKind = normalizeOrderEventKind(kind);
  const key = orderId ? `${orderId}_${normalizedKind}` : null;
  const now = Date.now();

  if (key && (inFlightEventKeys.has(key) || isKeyActiveInCache(recentEventKeys, key, now))) {
    debugBellLog('skipped_dedupe_cache', { orderId, kind: normalizedKind });
    return false;
  }

  if (key) {
    inFlightEventKeys.add(key);
  }

  // Play customer completion chime vs. staff bell sound and record 60s dedupe entry ONLY when playback succeeds
  const playTargetSound =
    normalizedKind === 'completed' ? playCustomerNotificationSound : playBellSound;

  playTargetSound(playTwice ? 2 : 1)
    .then((played) => {
      if (key) {
        inFlightEventKeys.delete(key);
        if (played) {
          recordKeyInCache(recentEventKeys, key);
        }
      }
      if (typeof onPlaybackResult === 'function') {
        onPlaybackResult(played);
      }
    })
    .catch(() => {
      if (key) {
        inFlightEventKeys.delete(key);
      }
      if (typeof onPlaybackResult === 'function') {
        onPlaybackResult(false);
      }
    });

  // Vibrate if available on mobile
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([200, 100, 200]);
    }
  } catch (_) {}

  // Show in-page toast (deduped separately so autoplay retries don't spam toasts)
  if (showToast && message) {
    const shouldToast = !key || !isKeyActiveInCache(recentToastKeys, key, now);
    if (shouldToast) {
      if (key) recordKeyInCache(recentToastKeys, key, now);
      toast.success(message, {
        duration: 5000,
        icon: '🔔',
      });
    }
  }

  return true;
};

// ── Service Worker postMessage Listener ────────────────────────────────────
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'push') {
      const { orderId, kind, title, body, silent } = event.data;
      const message = body || title || 'New order alert';

      if (silent || kind === 'status_progress') {
        debugBellLog('sw_push_silent_skipped', {
          orderId,
          kind: kind || 'status_progress',
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('doodcafe_push_event', {
              detail: event.data,
            })
          );
        }
        return;
      }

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
