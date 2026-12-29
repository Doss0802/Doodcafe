import { Plus, Minus, Trash2, Leaf, Star, Clock } from 'lucide-react';
import useCartStore, { getItemId } from '../store/cartStore';
import { getItemImage } from '../utils/imageMapper';
import { resolveImageUrl } from '../utils/resolveImageUrl';
import { flyToCart } from '../utils/flyToCart';
import toast from 'react-hot-toast';

export default function MenuCard({
  item,
  onItemClick,
  showPrice = true,
  posCompact = false,
  posLayout = 'horizontal',
}) {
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

  if (posCompact) {
    const isVerticalRow = posLayout === 'vertical';
    return (
      <article
        id={`menu-item-${itemId || 'unknown'}`}
        onClick={() => onItemClick && onItemClick(item)}
        className={`bg-white border border-stone-200 rounded-2xl shadow-xs transition hover:border-amber-400 cursor-pointer ${
          isUnavailable ? 'opacity-55 grayscale-[35%]' : ''
        } ${
          isVerticalRow
            ? 'flex items-center justify-between gap-3 p-2.5 sm:p-3'
            : 'flex flex-col justify-between gap-2.5 p-3'
        }`}
      >
        <div className={`flex items-center gap-2.5 min-w-0 ${isVerticalRow ? 'flex-1' : ''}`}>
          <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-stone-100 overflow-hidden shrink-0 flex items-center justify-center border border-stone-200">
            {imageSrc ? (
              <img
                src={imageSrc}
                alt={item.name}
                className="menu-card-img w-full h-full object-cover"
                loading="lazy"
              />
            ) : (
              <span className="text-xl">{item.category?.icon || '🍽️'}</span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 ${
                  item.isVeg ? 'bg-emerald-600' : 'bg-rose-600'
                }`}
                title={item.isVeg ? 'Veg' : 'Non-Veg'}
              />
              <h3 className="text-sm sm:text-base font-extrabold text-stone-950 leading-snug line-clamp-2 m-0">
                {item.name}
              </h3>
            </div>
            <div className="flex items-center gap-2 mt-0.5">
              {showPrice && item.show_prices_to_public !== false && (
                <span className="text-sm font-black text-stone-900">₹{item.price}</span>
              )}
              {isUnavailable && (
                <span className="px-1.5 py-0.5 rounded bg-stone-800 text-white text-[10px] font-bold">
                  Unavailable
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="shrink-0 flex justify-end" onClick={(e) => e.stopPropagation()}>
          {isUnavailable ? (
            <button
              type="button"
              disabled
              className="px-3 py-2 rounded-xl bg-stone-200 text-stone-500 text-xs font-bold cursor-not-allowed"
            >
              Unavailable
            </button>
          ) : cartItem ? (
            <div className="inline-flex items-center gap-1.5 bg-amber-50 border border-amber-300 rounded-xl p-1">
              <button
                type="button"
                onClick={handleDecrement}
                aria-label="Decrease quantity"
                className="w-8 h-8 rounded-lg bg-white border border-stone-200 flex items-center justify-center text-stone-900 font-bold cursor-pointer"
              >
                <Minus size={14} />
              </button>
              <span className="min-w-[20px] text-center text-sm font-black text-stone-950">
                {cartItem.quantity}
              </span>
              <button
                type="button"
                onClick={handleIncrement}
                aria-label="Increase quantity"
                className="w-8 h-8 rounded-lg bg-[#2C1E16] text-white flex items-center justify-center font-bold cursor-pointer"
              >
                <Plus size={14} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              id={`add-to-cart-${itemId || 'unknown'}`}
              onClick={handleAdd}
              className="px-4 py-2 min-h-[38px] rounded-xl bg-[#2C1E16] hover:bg-[#432E22] text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus size={15} />
              <span>Add</span>
            </button>
          )}
        </div>
      </article>
    );
  }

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
