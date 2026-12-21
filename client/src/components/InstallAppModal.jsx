import { useEffect, useState } from 'react';
import { Download, Share, Sparkles, X, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import cafeLogo from '../images/cafe_logo.png';

/**
 * Compact branded modal encouraging browser users to install the Dood Cafe PWA
 * with uniform desktop/mobile proportions and an always-visible gold install CTA.
 */
export default function InstallAppModal({
  isOpen,
  actionLabel = '',
  isIOSDevice = false,
  canPromptInstall = false,
  onPromptInstall,
  onContinueWeb,
  onClose,
}) {
  const [installing, setInstalling] = useState(false);
  const [installOutcome, setInstallOutcome] = useState(null); // null | 'accepted' | 'dismissed'
  const [showManualHint, setShowManualHint] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setInstalling(false);
      setInstallOutcome(null);
      setShowManualHint(false);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    if (installing) return;

    if (canPromptInstall && onPromptInstall) {
      setInstalling(true);
      try {
        const outcome = await onPromptInstall();
        setInstallOutcome(outcome);
        if (outcome !== 'accepted') {
          setShowManualHint(true);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    setShowManualHint(true);
    toast(
      isIOSDevice
        ? 'Tap Share ⬆ → "Add to Home Screen"'
        : 'Tap your browser menu (⋮) → "Install app" or "Open in Dood Cafe App"',
      { icon: '📲', duration: 4500 }
    );
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="install-app-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="relative w-full max-w-[360px] rounded-3xl border border-[#D4A017]/35 bg-[#FDF8F2] text-[#1A1A1A] shadow-2xl p-5 sm:p-6"
        style={{ fontFamily: 'Outfit, sans-serif' }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close install app modal"
          className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-black/5 hover:bg-black/10 flex items-center justify-center text-stone-600 transition cursor-pointer"
        >
          <X size={16} />
        </button>

        {/* Brand emblem & title */}
        <div className="flex flex-col items-center text-center">
          <div className="w-15 h-15 rounded-2xl overflow-hidden border-2 border-[#D4A017]/60 shadow-md bg-[#1A1A1A] mb-3">
            <img
              src={cafeLogo}
              alt="Dood Cafe Logo"
              className="w-full h-full object-cover"
            />
          </div>

          {actionLabel && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#D4A017]/15 border border-[#D4A017]/40 text-[#8A6200] text-[11px] font-bold mb-2">
              <Sparkles size={12} />
              <span>For {actionLabel}</span>
            </span>
          )}

          <h2
            id="install-app-modal-title"
            className="text-xl font-extrabold text-[#1A1A1A] tracking-tight mb-1"
            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
          >
            Install Dood Cafe App
          </h2>
          <p className="text-xs sm:text-[13px] text-stone-600 leading-relaxed mb-4">
            Get instant order updates, live tracking, and faster one-tap ordering.
          </p>
        </div>

        {/* Always-present gold CTA (or accepted message) */}
        {installOutcome === 'accepted' ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-900 px-3.5 py-3 text-center text-xs font-semibold mb-3">
            Dood Cafe is being added to your Home Screen. Open it from your app icon!
          </div>
        ) : (
          <div className="space-y-2 mb-3">
            <button
              type="button"
              id="pwa-native-install-btn"
              onClick={handleInstallClick}
              disabled={installing}
              className="w-full py-3 px-4 min-h-[44px] rounded-2xl bg-[#D4A017] hover:bg-[#B8870D] text-[#1A1A1A] font-extrabold text-sm shadow-md flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
            >
              <Download size={17} />
              <span>{installing ? 'Opening Installer…' : 'Download / Install App'}</span>
            </button>

            {isIOSDevice ? (
              <p className="text-[11px] text-stone-600 text-center flex items-center justify-center gap-1 pt-0.5">
                <Share size={12} className="text-[#B8870D] shrink-0" />
                <span>Tap Share ⬆ → Add to Home Screen</span>
              </p>
            ) : (
              showManualHint && (
                <p className="text-[11px] text-stone-600 text-center leading-snug pt-0.5">
                  Tap your browser menu (⋮) → &apos;Install app&apos; or &apos;Open in Dood Cafe App&apos;
                </p>
              )
            )}
          </div>
        )}

        {/* Secondary fallback */}
        <div className="text-center">
          <button
            type="button"
            id="pwa-continue-browser-btn"
            onClick={onContinueWeb}
            className="inline-flex items-center justify-center gap-1 text-xs font-semibold text-stone-600 hover:text-[#1A1A1A] underline underline-offset-4 py-1 px-2.5 transition cursor-pointer"
          >
            <span>Continue on Browser</span>
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}
