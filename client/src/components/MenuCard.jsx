import { Plus, Minus, Trash2, Leaf, Star, Clock } from 'lucide-react';
import useCartStore, { getItemId } from '../store/cartStore';
import { getItemImage } from '../utils/imageMapper';
import { resolveImageUrl } from '../utils/resolveImageUrl';
import { flyToCart } from '../utils/flyToCart';
import toast from 'react-hot-toast';

export default function MenuCard({ item, onItemClick, showPrice = true }) {
  const { items, addItem, updateQuantity, removeItem } = useCartStore();

  const itemId = getItemId(item);
  const isUnavailable = item?.available === false;
  const cartItem = itemId ? items.find((i) => getItemId(i) === itemId) : null;

  // ─── Dynamic Port 5174 -> Port 5000 Resolution Bridge ───────────────────────
  const rawSrc = item.image || item.imageUrl || getItemImage(item) || '';
  const imageSrc = resolveImageUrl(rawSrc);

  const handleAdd = (e) => {
    e.stopPropagation();
    if (isUnavailable || !itemId) return;
    addItem({ ...item, _id: itemId, id: itemId, menuItemId: itemId });

    // Trigger visual flying cart animation
    const cardEl = e.currentTarget.closest('.menu-card');
    const imgEl = cardEl ? cardEl.querySelector('.menu-card-img') : e.currentTarget;
    flyToCart(imgEl || e.currentTarget, imageSrc, item.category?.icon || '🍽️');
  };

  const handleIncrement = (e) => {
    e.stopPropagation();
    if (!itemId) return;
    updateQuantity(itemId, (cartItem?.quantity || 1) + 1);
  };

  const handleDecrement = (e) => {
    e.stopPropagation();
    if (!itemId) return;
    if (cartItem?.quantity > 1) {
      updateQuantity(itemId, cartItem.quantity - 1);
    } else {
      removeItem(itemId);
      toast.success(`${item.name} removed from cart`);
    }
  };

  const handleRemove = (e) => {
    e.stopPropagation();
    if (!itemId) return;
    removeItem(itemId);
    toast.success(`${item.name} removed from cart`);
  };

  return (
    <article
      className={`menu-card ${isUnavailable ? 'opacity-60 grayscale-[35%]' : ''}`}
      id={`menu-item-${itemId || 'unknown'}`}
      onClick={() => onItemClick && onItemClick(item)}
      style={{ cursor: onItemClick ? 'pointer' : 'default' }}
    >
      {/* Badges */}
      <div className="menu-card-badges">
        {isUnavailable && (
          <span className="badge bg-stone-800 text-white border border-stone-700">
            Unavailable
          </span>
        )}
        {item.isVeg ? (
          <span className="badge badge-veg" title="Vegetarian">
            <Leaf size={10} /> Veg
          </span>
        ) : (
          <span className="badge badge-nonveg" title="Non-Vegetarian">
            ● Non-Veg
          </span>
        )}
        {item.isBestseller && (
          <span className="badge badge-bestseller">
            <Star size={10} /> Bestseller
          </span>
        )}
      </div>

      {/* Image with fallback */}
      <div className="menu-card-img-wrapper">
        {imageSrc ? (
          <img
            src={imageSrc}
            alt={item.name}
            className="menu-card-img"
            loading="lazy"
            onError={(e) => {
              const fallback = getItemImage(item);
              if (fallback && e.currentTarget.src !== fallback) {
                e.currentTarget.src = fallback;
              } else {
                e.currentTarget.style.display = 'none';
                if (e.currentTarget.nextSibling) {
                  e.currentTarget.nextSibling.style.display = 'flex';
                }
              }
            }}
          />
        ) : (
          <div className="menu-card-img-placeholder">
            <span className="placeholder-icon">{item.category?.icon || '🍽️'}</span>
          </div>
        )}
      </div>

      {/* Content */}
      <div className="menu-card-body">
        <div className="menu-card-top">
          <h3 className="menu-card-name">{item.name}</h3>
          <span className="menu-card-category">{item.category?.name}</span>
        </div>

        <p className="menu-card-desc">{item.description}</p>

        <div className="menu-card-tags">
          {item.tags?.slice(0, 3).map((tag) => (
            <span key={tag} className="tag">#{tag}</span>
          ))}
        </div>

        <div className="menu-card-footer">
          <div className="menu-card-meta">
            {showPrice && item.show_prices_to_public !== false && (
              <span className="menu-price">₹{item.price}</span>
            )}
            <span className="menu-time">
              <Clock size={12} />
              {item.preparationTime || 10} min
            </span>
          </div>

          {/* Cart controls: Unavailable, Add button, or Quantity increase/decrease controls */}
          {isUnavailable ? (
            <button
              type="button"
              disabled
              onClick={(e) => e.stopPropagation()}
              className="btn-add-cart opacity-60 cursor-not-allowed"
              aria-label={`${item.name} is unavailable`}
            >
              Unavailable
            </button>
          ) : cartItem ? (
            <div className="menu-card-cart-controls" onClick={(e) => e.stopPropagation()}>
              <button
                className="card-qty-btn"
                onClick={handleDecrement}
                aria-label="Decrease quantity"
                title="Decrease"
              >
                <Minus size={14} />
              </button>
              <span className="card-qty-val">{cartItem.quantity}</span>
              <button
                className="card-qty-btn"
                onClick={handleIncrement}
                aria-label="Increase quantity"
                title="Increase"
              >
                <Plus size={14} />
              </button>
              <button
                className="card-remove-btn"
                onClick={handleRemove}
                aria-label="Remove item"
                title="Remove from cart"
              >
                <Trash2 size={13} />
              </button>
            </div>
          ) : (
            <button
              id={`add-to-cart-${itemId || 'unknown'}`}
              className="btn-add-cart"
              onClick={handleAdd}
              aria-label={`Add ${item.name} to cart`}
            >
              <Plus size={16} />
              Add
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
