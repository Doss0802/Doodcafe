import { useState, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { X, ArrowRight, Calendar, Gift } from 'lucide-react';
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

function SolidOfferCard({ offer, onOrderClick }) {
  const [imgFailed, setImgFailed] = useState(false);
  const isDineIn = offer.offerType !== 'delivery';
  const validTill = formatIST(offer.endAt);
  const hasValidImage = Boolean(offer.imageUrl && !imgFailed);
  const resolvedSrc = hasValidImage ? resolveImageUrl(offer.imageUrl) : null;

  return (
    <div className="offers-glass-card flex flex-col justify-between p-4 sm:p-5 gap-4">
      <div className="space-y-3">
        {/* Badge Row */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-extrabold bg-[#F5EFE8] text-[#2C1E16] border border-[#E8DDD0] uppercase tracking-wider">
            {isDineIn ? '🍽 Dine-in Offer' : '🛵 Live Delivery Offer'}
          </span>
          {offer.discountPercent != null && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-extrabold bg-[#F5EFE8] text-[#2C1E16] border border-[#E8DDD0]">
              {offer.discountPercent}% OFF
            </span>
          )}
        </div>

        {/* Banner Image or Clean Fallback */}
        {hasValidImage ? (
          <div className="w-full rounded-xl overflow-hidden bg-[#F5EFE8] border border-[#E8DDD0] flex items-center justify-center p-2">
            <img
              src={resolvedSrc}
              alt={offer.title}
              loading="lazy"
              decoding="async"
              onError={() => setImgFailed(true)}
              className="w-full h-auto max-h-[220px] object-contain rounded-lg"
            />
          </div>
        ) : (
          <div className="w-full min-h-[120px] rounded-xl bg-[#F5EFE8] border border-[#E8DDD0] flex flex-col items-center justify-center text-center p-4">
            <Gift size={28} className="text-[#2C1E16] mb-1.5" />
            <span className="text-[11px] uppercase tracking-wider text-[#6E5849] font-bold">
              {isDineIn ? 'Dine-in Special' : 'Live Delivery Special'}
            </span>
          </div>
        )}

        {/* Title & Min Order */}
        <div>
          <h2 className="offers-glass-title text-lg sm:text-xl font-black leading-snug m-0">
            {offer.title}
          </h2>
          {offer.minOrderAmount != null && Number(offer.minOrderAmount) > 0 && (
            <p className="text-xs font-semibold text-[#6E5849] mt-1 mb-0">
              Valid on orders above ₹{Number(offer.minOrderAmount)}
            </p>
          )}
        </div>

        {/* Valid Till */}
        {validTill && (
          <div className="flex items-center gap-2 text-xs text-[#6E5849] bg-[#F5EFE8] border border-[#E8DDD0] px-3 py-2 rounded-xl">
            <Calendar size={14} className="text-[#2C1E16] flex-shrink-0" />
            <span>
              Valid till: <strong className="text-[#2C1E16] font-bold">{validTill} IST</strong>
            </span>
          </div>
        )}
      </div>

      {/* Direct Action CTA */}
      <button
        type="button"
        onClick={() => onOrderClick(offer)}
        className="w-full min-h-[46px] py-2.5 px-5 font-extrabold text-sm sm:text-base flex items-center justify-center gap-2 rounded-xl bg-[#2C1E16] hover:bg-[#432E22] text-white transition-colors shadow-sm cursor-pointer"
      >
        <span>{isDineIn ? 'Offer Zone' : 'Order Delivery'}</span>
        <ArrowRight size={17} />
      </button>
    </div>
  );
}

/**
 * OffersOverlay — single solid dark modal showing all live offers with direct CTAs.
 */
export default function OffersOverlay({ isOpen, onClose, offers = [], triggerRef }) {
  const navigate = useNavigate();
  const closeBtnRef = useRef(null);
  const pushedHistoryRef = useRef(false);

  /* ── 1. Scroll Lock ────────────────────────────────────────── */
  useEffect(() => {
    if (!isOpen) return undefined;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  const handleCloseList = useCallback(() => {
    if (pushedHistoryRef.current) {
      pushedHistoryRef.current = false;
      if (window.history.state?.modal === 'doodcafe-offers-list') {
        window.history.back();
        return;
      }
    }
    onClose();
  }, [onClose]);

  /* ── 2. Focus Management & Keyboard Escape ─────────────────── */
  useEffect(() => {
    if (!isOpen) return undefined;
    const timer = setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 50);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleCloseList();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    const triggerEl = triggerRef?.current;

    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
      triggerEl?.focus();
    };
  }, [isOpen, handleCloseList, triggerRef]);

  /* ── 3. Mobile Back Button (History State Management) ─────── */
  useEffect(() => {
    if (!isOpen) {
      pushedHistoryRef.current = false;
      return undefined;
    }

    if (!pushedHistoryRef.current) {
      window.history.pushState({ modal: 'doodcafe-offers-list' }, '');
      pushedHistoryRef.current = true;
    }

    const handlePopState = () => {
      if (isOpen) {
        pushedHistoryRef.current = false;
        onClose();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isOpen, onClose]);

  const handleOrderClick = (offer) => {
    const isDelivery = offer.offerType === 'delivery';
    const resolvedType = isDelivery ? 'delivery' : 'dine-in';
    const targetRoute = isDelivery ? '/menu?type=delivery' : '/menu?type=dinein';

    try {
      sessionStorage.setItem('doodcafe_order_type', resolvedType);
    } catch (_) {}

    useCartStore.getState().setActiveOffer(offer);
    pushedHistoryRef.current = false;
    onClose();
    navigate(targetRoute);
  };

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="offers-glass-backdrop animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleCloseList();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Offers"
    >
      <div className="offers-glass-panel relative w-full max-h-[92vh] sm:max-h-[90vh] sm:max-w-4xl flex flex-col overflow-hidden text-[#2C1E16]">
        {/* ── Header ── */}
        <div className="flex items-center justify-between px-5 sm:px-7 py-4 border-b border-[#E8DDD0] flex-shrink-0">
          <h1 className="offers-glass-title text-2xl sm:text-3xl font-black m-0 leading-tight">
            Offers
          </h1>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleCloseList}
            aria-label="Close offers"
            className="offers-glass-close-btn flex-shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* ── Responsive Single/Two-Column Grid ── */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {offers.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-center text-[#6E5849]">
              <p className="text-base font-semibold text-[#2C1E16]">No offers currently active.</p>
              <p className="text-xs text-[#6E5849] mt-1">Check back soon for fresh deals!</p>
            </div>
          ) : offers.length === 1 ? (
            <div className="max-w-md mx-auto">
              <SolidOfferCard offer={offers[0]} onOrderClick={handleOrderClick} />
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
              {offers.map((offer) => (
                <SolidOfferCard
                  key={offer.id}
                  offer={offer}
                  onOrderClick={handleOrderClick}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
