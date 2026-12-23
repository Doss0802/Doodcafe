import { X, Plus, Minus, Trash2, ShoppingBag } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import useCartStore from '../store/cartStore';
import useAuthStore from '../store/authStore';
import { computeTotals, GST_RATE_PERCENT } from '../utils/gst';

export default function CartDrawer() {
  const { items, isOpen, closeCart, updateQuantity, removeItem, orderType, activeOffer } = useCartStore();
  const { isAuthenticated } = useAuthStore();
  const navigate = useNavigate();

  const currentType = typeof sessionStorage !== 'undefined'
    ? sessionStorage.getItem('doodcafe_order_type') || orderType
    : orderType;
  const matchingOffer = activeOffer && (!currentType || activeOffer.offerType === currentType)
    ? activeOffer
    : null;

  const totalItems = items.reduce((s, i) => s + i.quantity, 0);
  const {
    menuSubtotal,
    discountAmount,
    discountPercent,
    subtotal,
    taxAmount,
    totalAmount,
    isOfferEligible,
    amountShortForOffer,
  } = computeTotals(items, matchingOffer);

  const handleCheckout = () => {
    closeCart();
    let target = '/checkout';
    try {
      const storedType = sessionStorage.getItem('doodcafe_order_type');
      const storedTable = sessionStorage.getItem('doodcafe_table');
      const params = new URLSearchParams();
      if (storedType) params.set('type', (storedType === 'dine-in' || storedType === 'dinein') ? 'dinein' : storedType);
      if (storedTable) params.set('table', storedTable);
      const q = params.toString();
      if (q) target = `/checkout?${q}`;
    } catch (_) {}

    if (!isAuthenticated) {
      navigate(`/login?redirect=${encodeURIComponent(target)}`);
    } else {
      navigate(target);
    }
  };

  return (
    <>
      {/* Overlay */}
      {isOpen && (
        <div
          className="cart-overlay"
          onClick={closeCart}
          aria-hidden="true"
        />
      )}

      {/* Drawer */}
      <aside
        className={`cart-drawer ${isOpen ? 'cart-drawer-open' : ''}`}
        aria-label="Shopping cart"
      >
        {/* Header */}
        <div className="cart-header">
          <div className="cart-header-title">
            <ShoppingBag size={20} />
            <h2>Your Order</h2>
            {totalItems > 0 && <span className="cart-count-pill">{totalItems}</span>}
          </div>
          <button className="cart-close-btn" onClick={closeCart} aria-label="Close cart">
            <X size={20} />
          </button>
        </div>

        {/* Order Type Badge */}
        <div className="cart-order-type">
          <button
            type="button"
            id="order-type-badge"
            className="order-type-btn order-type-active"
            style={{ width: '100%', cursor: 'default' }}
            disabled
          >
            {(() => {
              const currentType = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('doodcafe_order_type') || orderType : orderType;
              if (currentType === 'dine-in' || currentType === 'dinein') return '🍽️ Dine-in Order';
              if (currentType === 'delivery') return '🛵 Live Delivery Order';
              return '📦 Takeaway Order';
            })()}
          </button>
        </div>

        {/* Cart Items */}
        <div className="cart-items">
          {items.length === 0 ? (
            <div className="cart-empty">
              <span className="cart-empty-icon">🛒</span>
              <p>Your cart is empty</p>
              <button className="btn btn-primary-sm" onClick={closeCart}>Browse Menu</button>
            </div>
          ) : (
            items.map((item) => (
              <div key={item._id} className="cart-item">
                <div className="cart-item-icon">{item.category?.icon || '🍽️'}</div>
                <div className="cart-item-info">
                  <p className="cart-item-name">{item.name}</p>
                  <p className="cart-item-price">₹{item.price} each</p>
                </div>
                <div className="cart-item-controls">
                  <button
                    className="qty-btn"
                    onClick={() => updateQuantity(item._id, item.quantity - 1)}
                    aria-label="Decrease quantity"
                  >
                    <Minus size={14} />
                  </button>
                  <span className="qty-value">{item.quantity}</span>
                  <button
                    className="qty-btn"
                    onClick={() => updateQuantity(item._id, item.quantity + 1)}
                    aria-label="Increase quantity"
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <div className="cart-item-right">
                  <span className="cart-item-total">₹{item.price * item.quantity}</span>
                  <button
                    className="remove-btn"
                    onClick={() => removeItem(item._id)}
                    aria-label="Remove item"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="cart-footer">
            <div className="space-y-1 mb-2.5 text-xs text-stone-600">
              {matchingOffer && discountAmount > 0 && (
                <>
                  <div className="flex items-center justify-between">
                    <span>Menu Bill</span>
                    <span className="line-through text-stone-400 font-medium">₹{menuSubtotal.toFixed(2)}</span>
                  </div>
                  <div className="flex items-center justify-between text-emerald-700 font-semibold gap-2">
                    <span className="min-w-0 truncate">{matchingOffer.title} (-{discountPercent}%)</span>
                    <span className="shrink-0">-₹{discountAmount.toFixed(2)}</span>
                  </div>
                </>
              )}
              {matchingOffer && Number(matchingOffer.discountPercent) > 0 && !isOfferEligible && Number(matchingOffer.minOrderAmount) > 0 && amountShortForOffer > 0 && (
                <p className="text-[11px] text-amber-800 font-medium">
                  Eligible on menu orders above ₹{Number(matchingOffer.minOrderAmount)} (add ₹{amountShortForOffer.toFixed(2)} more)
                </p>
              )}
              <div className="flex items-center justify-between">
                <span>Sub Total</span>
                <span className="font-semibold text-stone-800">₹{subtotal.toFixed(2)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span>GST ({GST_RATE_PERCENT}%)</span>
                <span className="font-semibold text-stone-800">₹{taxAmount.toFixed(2)}</span>
              </div>
            </div>
            <div className="cart-footer-row">
              <div className="cart-subtotal">
                <span>Total:</span>
                <span className="subtotal-amount"> ₹{totalAmount.toFixed(2)}</span>
              </div>
              <button
                id="checkout-btn"
                className="btn btn-checkout"
                onClick={handleCheckout}
              >
                Proceed to Checkout
              </button>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
