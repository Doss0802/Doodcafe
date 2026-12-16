/**
 * From Uiverse.io by esraaabdel-kareem - https://uiverse.io/esraaabdel-kareem/bad-dragonfly-54
 * MIT License, Copyright (c) esraaabdel-kareem (Esraaelsayed)
 */
import { useEffect, useState } from 'react';
import './ServerWakeupLoader.css';

const CAFE_MESSAGES = [
  'Brewing your Dood Cafe experience...',
  'Warming up the espresso machine...',
  "Preparing today's fresh menu...",
];

export default function ServerWakeupLoader({
  visible = false,
  fading = false,
  elapsedMs = 0,
  maxWaitMs = 120000,
  showColdStartNote = false,
}) {
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    if (!visible) return;
    setMsgIndex(0);
    const timer = setInterval(() => {
      setMsgIndex((prev) => (prev + 1) % CAFE_MESSAGES.length);
    }, 3500);
    return () => clearInterval(timer);
  }, [visible]);

  if (!visible) return null;

  // Smoothly advance up to 95% across the active window; snap to 100% when fading out
  const rawPercent = fading
    ? 100
    : Math.min(95, Math.max(8, Math.round((elapsedMs / Math.max(1, maxWaitMs)) * 95)));

  return (
    <div
      className={`dood-wakeup-overlay ${fading ? 'dood-wakeup-overlay--fading' : ''}`}
      role="status"
      aria-live="polite"
      aria-label="Waking up Dood Cafe server"
    >
      <div className="dood-wakeup-stage">
        <div className="dood-wakeup-coffee-loader" aria-hidden="true">
          <div className="dood-wakeup-smoke">
            <span className="dood-wakeup-smoke-wisp" />
            <span className="dood-wakeup-smoke-wisp" />
            <span className="dood-wakeup-smoke-wisp" />
          </div>
          <div className="dood-wakeup-cup-wrap">
            <div className="dood-wakeup-cup">
              <div className="dood-wakeup-coffee-fill" />
            </div>
            <div className="dood-wakeup-handle" />
          </div>
          <div className="dood-wakeup-saucer" />
        </div>
      </div>

      <h2 className="dood-wakeup-brand">Dood Cafe</h2>
      <p className="dood-wakeup-message">{CAFE_MESSAGES[msgIndex]}</p>

      <div className="dood-wakeup-progress-track" aria-hidden="true">
        <div
          className="dood-wakeup-progress-fill"
          style={{ width: `${rawPercent}%` }}
        />
      </div>

      {showColdStartNote && (
        <p className="dood-wakeup-subnote">
          Waking up our kitchen server ({Math.min(Math.round(maxWaitMs / 1000), Math.floor(elapsedMs / 1000))}s / {Math.round(maxWaitMs / 1000)}s max)
        </p>
      )}
    </div>
  );
}
