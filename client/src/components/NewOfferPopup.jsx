import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { X, ArrowRight, Calendar, Sparkles, Gift } from 'lucide-react';
import useOffers from '../hooks/useOffers';
import { resolveImageUrl } from '../utils/resolveImageUrl';
import useCartStore from '../store/cartStore';

function formatIST(isoStr) {
  if (!isoStr) return null;
  try {
    return new Date(isoStr).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return null;
  }
}

/**
 * Global celebratory pop-up mounted in App.jsx.
 * Keeps the public /offers Socket.io listener active for all visitors (logged-in & guests)
 * and renders a dismissible pop-up once per newly broadcast live offer.
 */
export default function NewOfferPopup() {
  const { popupOffer, dismissOfferPopup } = useOffers();
  const location = useLocation();
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [popupOffer?.id]);

  useEffect(() => {
    if (!popupOffer) return;
    const handleKey = (e) => {
      if (e.key === 'Escape') dismissOfferPopup();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [popupOffer, dismissOfferPopup]);

  const pathname = location?.pathname || '';
  if (pathname.startsWith('/admin') || pathname.startsWith('/staff')) {
    return null;
  }

  if (!popupOffer || typeof document === 'undefined') return null;

  const isDineIn = popupOffer.offerType === 'dine-in';
  const menuLink = isDineIn ? '/menu?type=dinein' : '/menu?type=delivery';
  const offersLink = isDineIn ? '/offers/dinein' : '/offers/delivery';
  const validTill = formatIST(popupOffer.endAt);
  const hasValidImage = Boolean(popupOffer.imageUrl && !imgFailed);
  const resolvedSrc = hasValidImage ? resolveImageUrl(popupOffer.imageUrl) : null;

  return createPortal(
    <div
      className="offers-glass-backdrop animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) dismissOfferPopup();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-offer-popup-title"
    >
      <div className="offers-glass-panel relative w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden text-stone-100">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/20 flex-shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-extrabold bg-amber-400/25 text-amber-200 border border-amber-400/50 uppercase tracking-wider offers-glass-text-shadow">
            <Sparkles size={13} />
            <span>New Offer Just Dropped!</span>
          </span>
          <button
            type="button"
            onClick={dismissOfferPopup}
            aria-label="Close new offer alert"
            className="offers-glass-close-btn flex-shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-4 flex-1">
          {hasValidImage ? (
            <div className="w-full rounded-2xl overflow-hidden p-2 flex items-center justify-center border border-white/15 bg-[#12100E]">
              <img
                src={resolvedSrc}
                alt={popupOffer.title}
                onError={() => setImgFailed(true)}
                className="w-full h-auto max-h-[260px] object-contain rounded-xl"
              />
            </div>
          ) : (
            <div className="w-full min-h-[120px] flex flex-col items-center justify-center text-center p-5 border border-amber-400/25 rounded-2xl bg-[#12100E]">
              <Gift size={30} className="text-amber-300 mb-2 drop-shadow-md" />
              <span className="text-xs uppercase tracking-wider text-amber-200 font-extrabold offers-glass-text-shadow">
                {isDineIn ? 'Dine-in Special' : 'Live Delivery Special'}
              </span>
            </div>
          )}

          <h2 id="new-offer-popup-title" className="offers-glass-title text-xl sm:text-2xl font-black leading-tight m-0">
            {popupOffer.title}
          </h2>

          {popupOffer.discountPercent != null && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-500/25 text-emerald-200 border border-emerald-400/50">
                {popupOffer.discountPercent}% OFF
              </span>
              {popupOffer.minOrderAmount != null && Number(popupOffer.minOrderAmount) > 0 && (
                <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-amber-400/20 text-amber-200 border border-amber-400/40">
                  Min Order ₹{Number(popupOffer.minOrderAmount)}
                </span>
              )}
            </div>
          )}

          {validTill && (
            <div className="flex items-center gap-2 text-xs text-stone-100 bg-[#12100E] border border-amber-400/35 px-3.5 py-2.5 rounded-xl">
              <Calendar size={15} className="text-amber-300 flex-shrink-0" />
              <span>
                Valid till: <strong className="text-amber-300 font-bold">{validTill} IST</strong>
              </span>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-white/20 flex flex-col sm:flex-row gap-2.5 flex-shrink-0">
          <Link
            to={offersLink}
            onClick={dismissOfferPopup}
            className="clay-btn clay-light flex-1 min-h-[44px] py-2.5 px-4 font-bold text-sm flex items-center justify-center rounded-2xl text-stone-900"
          >
            View Offers
          </Link>
          <Link
            to={menuLink}
            onClick={() => {
              try {
                sessionStorage.setItem('doodcafe_order_type', isDineIn ? 'dine-in' : 'delivery');
              } catch (_) {}
              useCartStore.getState().setActiveOffer(popupOffer);
              dismissOfferPopup();
            }}
            className="clay-btn clay-gold flex-1 min-h-[44px] py-2.5 px-4 font-extrabold text-sm flex items-center justify-center gap-1.5 rounded-2xl text-stone-950 shadow-lg"
          >
            <span>Order Now</span>
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </div>,
    document.body
  );
}
