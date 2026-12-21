import { Bell, BellOff } from 'lucide-react';

/**
 * Customer Web Push opt-in banner rendered ONLY when Web Push is supported
 * and Notification.permission !== 'granted'.
 */
export default function CustomerPushBanner({
  isSupported,
  isIosNonStandalone = false,
  permission = 'default',
  loading = false,
  onSubscribe,
}) {
  if (!isSupported || permission === 'granted') return null;

  const isDenied = permission === 'denied';

  return (
    <div className="my-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs">
      <div className="flex items-start sm:items-center gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-700 flex items-center justify-center shrink-0">
          {isDenied ? <BellOff size={16} /> : <Bell size={16} />}
        </div>
        <div>
          <p className="text-xs sm:text-sm font-bold text-stone-900">
            {isIosNonStandalone
              ? 'Get Lock-Screen Order Completion Alerts'
              : isDenied
                ? 'Mobile Notifications Blocked'
                : 'Get Notified When Your Order Is Completed'}
          </p>
          <p className="text-[11px] text-stone-600">
            {isIosNonStandalone
              ? 'Tap Share -> Add to Home Screen for lock-screen alerts.'
              : isDenied
                ? 'Notifications are blocked in your browser settings. Enable site notifications to receive mobile alerts.'
                : 'Enable mobile alerts so we can ping you the moment your order is ready/completed.'}
          </p>
        </div>
      </div>

      {!isDenied && (
        <button
          type="button"
          onClick={onSubscribe}
          disabled={loading}
          className="clay-btn clay-gold px-3.5 py-2 min-h-[40px] text-xs font-extrabold text-stone-900 shrink-0 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Bell size={14} />
          <span>{loading ? 'Enabling…' : 'Notify Me on Mobile'}</span>
        </button>
      )}
    </div>
  );
}
