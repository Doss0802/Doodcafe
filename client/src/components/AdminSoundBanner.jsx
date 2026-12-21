import { Volume2, VolumeX, BellRing } from 'lucide-react';

/**
 * Prominent unlock banner displayed on Admin & Staff Orders panels whenever
 * audio autoplay is blocked/unactivated or Web Push permission is not granted.
 */
export function AdminSoundBanner({
  needsUnlock,
  soundBlocked,
  isPushDenied = false,
  isIosNonStandalone = false,
  testingSound = false,
  onEnable,
}) {
  if (!needsUnlock) return null;

  const headline = isIosNonStandalone
    ? 'Add to Home Screen for Mobile Alerts'
    : soundBlocked
      ? 'Notification Sound Blocked by Browser Autoplay Policy'
      : isPushDenied
        ? 'Mobile Push Notifications Blocked in Browser Settings'
        : 'Enable Sound & Mobile Alerts for New Orders';

  const description = isIosNonStandalone
    ? 'Tap Share -> Add to Home Screen for lock-screen alerts. You can still enable in-app bell sound here.'
    : isPushDenied
      ? 'Allow notifications in your browser site settings to receive mobile shade alerts. Click the button to test/keep in-app bell sound active.'
      : soundBlocked
        ? 'Autoplay blocked the bell chime. Click "Enable Sound & Mobile Alerts" to unlock sound and mobile notifications.'
        : 'Click once to activate the in-app order bell and mobile push notifications for incoming orders.';

  return (
    <div
      role="alert"
      id="admin-sound-unlock-banner"
      className={`mb-5 rounded-2xl border p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm ${
        soundBlocked || isPushDenied
          ? 'bg-rose-50 border-rose-300 text-rose-900'
          : 'bg-amber-50 border-amber-300 text-amber-950'
      }`}
    >
      <div className="flex items-start sm:items-center gap-3">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            soundBlocked || isPushDenied ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-700'
          }`}
        >
          {soundBlocked || isPushDenied ? <VolumeX size={20} /> : <BellRing size={20} />}
        </div>
        <div>
          <p className="font-extrabold text-sm leading-snug">{headline}</p>
          <p className="text-xs opacity-85 mt-0.5">{description}</p>
        </div>
      </div>

      <button
        type="button"
        id="enable-sound-alerts-btn"
        onClick={onEnable}
        disabled={testingSound}
        className="clay-btn clay-gold px-4 py-2.5 min-h-[44px] text-xs sm:text-sm font-extrabold text-stone-900 shrink-0 flex items-center justify-center gap-2 cursor-pointer"
      >
        <Volume2 size={16} />
        <span>{testingSound ? 'Enabling…' : 'Enable Sound & Mobile Alerts'}</span>
      </button>
    </div>
  );
}

/**
 * Compact header pill showing current sound + push status and allowing instant test/enable.
 */
export function AdminSoundStatusPill({
  bothActive,
  needsUnlock,
  testingSound = false,
  onEnable,
}) {
  const isActive = typeof bothActive === 'boolean' ? bothActive : !needsUnlock;

  return (
    <button
      type="button"
      onClick={onEnable}
      disabled={testingSound}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition cursor-pointer min-h-[36px] ${
        isActive
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
          : 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200 animate-pulse'
      }`}
      title={
        isActive
          ? 'Sound & mobile alerts active — click to test bell'
          : 'Click to enable sound & mobile alerts'
      }
    >
      {isActive ? <Volume2 size={13} /> : <VolumeX size={13} />}
      <span className="hidden sm:inline">
        {isActive ? 'Alerts Active (Test)' : 'Enable Alerts'}
      </span>
      <span className="sm:hidden">{isActive ? 'Alerts On' : 'Enable'}</span>
    </button>
  );
}

export default AdminSoundBanner;
