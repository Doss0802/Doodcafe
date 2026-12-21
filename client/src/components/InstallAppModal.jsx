import { useEffect, useState } from 'react';
import { Download, Share, MoreVertical, Smartphone, Sparkles, X, ArrowRight } from 'lucide-react';
import cafeLogo from '../images/cafe_logo.png';

/**
 * Branded modal encouraging browser users to install the Dood Cafe PWA
 * for instant order alerts, live tracking, and faster ordering.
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

  useEffect(() => {
    if (!isOpen) {
      setInstalling(false);
      setInstallOutcome(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleInstallClick = async () => {
    if (installing || !onPromptInstall) return;
    setInstalling(true);
    try {
      const outcome = await onPromptInstall();
      setInstallOutcome(outcome);
    } finally {
      setInstalling(false);
    }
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
        className="relative w-full max-w-[430px] rounded-3xl border border-[#D4A017]/35 bg-[#FDF8F2] text-[#1A1A1A] shadow-2xl p-6 sm:p-7"
        style={{ fontFamily: 'Outfit, sans-serif' }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close install app modal"
          className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/5 hover:bg-black/10 flex items-center justify-center text-stone-600 transition cursor-pointer"
        >
          <X size={18} />
        </button>

        {/* Brand emblem & badge */}
        <div className="flex flex-col items-center text-center">
          <div className="w-18 h-18 rounded-2xl overflow-hidden border-2 border-[#D4A017]/60 shadow-md bg-[#1A1A1A] mb-3.5">
            <img
              src={cafeLogo}
              alt="Dood Cafe Logo"
              className="w-full h-full object-cover"
            />
          </div>

          {actionLabel && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#D4A017]/15 border border-[#D4A017]/40 text-[#8A6200] text-xs font-bold mb-2.5">
              <Sparkles size={13} />
              <span>For {actionLabel}</span>
            </span>
          )}

          <h2
            id="install-app-modal-title"
            className="text-2xl font-extrabold text-[#1A1A1A] tracking-tight mb-1.5"
            style={{ fontFamily: "'Playfair Display', Georgia, serif" }}
          >
            Install Dood Cafe App
          </h2>
          <p className="text-sm text-stone-600 leading-relaxed mb-5">
            Install the Dood Cafe App for instant order-ready updates, live order tracking, and faster one-tap ordering.
          </p>
        </div>

        {/* Platform-specific install guidance */}
        {installOutcome === 'accepted' ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-900 p-4 text-center text-sm font-semibold mb-4">
            Awesome! Dood Cafe is being added to your Home Screen. Open it from your app icon for live alerts!
          </div>
        ) : canPromptInstall ? (
          <div className="space-y-3 mb-4">
            <button
              type="button"
              id="pwa-native-install-btn"
              onClick={handleInstallClick}
              disabled={installing}
              className="w-full py-3.5 px-5 min-h-[48px] rounded-2xl bg-[#D4A017] hover:bg-[#B8870D] text-[#1A1A1A] font-extrabold text-sm shadow-md flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
            >
              <Download size={18} />
              <span>{installing ? 'Opening Installer…' : 'Download / Install App'}</span>
            </button>
          </div>
        ) : isIOSDevice ? (
          <div className="rounded-2xl border border-[#D4A017]/30 bg-amber-50/70 p-4 space-y-2.5 text-left text-xs sm:text-sm text-stone-800 mb-4">
            <p className="font-bold text-[#1A1A1A] flex items-center gap-1.5">
              <Smartphone size={16} className="text-[#B8870D]" />
              <span>Install on iPhone / iPad (Safari):</span>
            </p>
            <ol className="space-y-1.5 pl-4 list-decimal text-stone-700">
              <li>
                Tap the <strong className="inline-flex items-center gap-1 text-[#1A1A1A]"><Share size={13} /> Share</strong> icon at the bottom of Safari.
              </li>
              <li>
                Select <strong>&quot;Add to Home Screen&quot;</strong>.
              </li>
              <li>
                Open <strong>Dood Cafe App</strong> from your Home Screen.
              </li>
            </ol>
          </div>
        ) : (
          <div className="rounded-2xl border border-[#D4A017]/30 bg-amber-50/70 p-4 space-y-2 text-left text-xs sm:text-sm text-stone-800 mb-4">
            <p className="font-bold text-[#1A1A1A] flex items-center gap-1.5">
              <MoreVertical size={16} className="text-[#B8870D]" />
              <span>Quick Install from Browser:</span>
            </p>
            <p className="text-stone-700 leading-relaxed">
              Open your <strong>Browser Menu (⋮)</strong> or address bar install icon and tap <strong>Install App</strong> / <strong>Add to Home Screen</strong>.
            </p>
          </div>
        )}

        {/* Secondary non-blocking fallback */}
        <div className="text-center pt-1">
          <button
            type="button"
            id="pwa-continue-browser-btn"
            onClick={onContinueWeb}
            className="inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-semibold text-stone-600 hover:text-[#1A1A1A] underline underline-offset-4 py-1.5 px-3 transition cursor-pointer"
          >
            <span>Continue on Browser</span>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
