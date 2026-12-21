import { useState, useEffect, useCallback } from 'react';

let deferredPromptEvent = null;
let installedInSession = false;
let captureInitialized = false;
const listeners = new Set();

const notifySubscribers = () => {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch (_) {}
  });
};

export const checkIsIOSDevice = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return (/iPad|iPhone|iPod/.test(ua) || isIPadOS) && !window.MSStream;
};

export const checkIsStandalonePwa = () => {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
};

/**
 * Initialize global beforeinstallprompt & appinstalled listeners once at app boot
 * so the browser install prompt event is never missed before Home mounts.
 */
export function initPwaInstallCapture() {
  if (typeof window === 'undefined' || captureInitialized) return;
  captureInitialized = true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPromptEvent = e;
    notifySubscribers();
  });

  window.addEventListener('appinstalled', () => {
    deferredPromptEvent = null;
    installedInSession = true;
    notifySubscribers();
  });

  try {
    const mq = window.matchMedia('(display-mode: standalone)');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', notifySubscribers);
    }
  } catch (_) {}
}

/**
 * React hook exposing global PWA install state and native prompt trigger.
 */
export function usePwaInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    initPwaInstallCapture();
    const onChange = () => setTick((n) => n + 1);
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const isStandalone = checkIsStandalonePwa();
  const isIOSDevice = checkIsIOSDevice();
  const canPromptInstall = Boolean(deferredPromptEvent) && !isStandalone;

  const promptInstall = useCallback(async () => {
    if (!deferredPromptEvent) return 'unavailable';
    try {
      await deferredPromptEvent.prompt();
      const choice = await deferredPromptEvent.userChoice;
      deferredPromptEvent = null;
      if (choice?.outcome === 'accepted') {
        installedInSession = true;
      }
      notifySubscribers();
      return choice?.outcome || 'dismissed';
    } catch (_) {
      deferredPromptEvent = null;
      notifySubscribers();
      return 'error';
    }
  }, []);

  return {
    isStandalone,
    isIOSDevice,
    canPromptInstall,
    isInstalled: isStandalone || installedInSession,
    promptInstall,
  };
}

export default usePwaInstall;
