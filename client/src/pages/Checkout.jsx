import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CreditCard, MessageSquare, CheckCircle, Package, MapPin, Navigation, ExternalLink, User, Utensils } from 'lucide-react';
import useCartStore from '../store/cartStore';
import useAuthStore from '../store/authStore';
import { useOffersStore } from '../hooks/useOffers';
import axiosInstance from '../api/axiosInstance';
import OrderPlacedConfirmation from '../components/OrderPlacedConfirmation';
import toast from 'react-hot-toast';
import { computeTotals, GST_RATE_PERCENT } from '../utils/gst';

const ENABLE_ONLINE_PAYMENT = import.meta.env.VITE_ENABLE_ONLINE_PAYMENT === 'true';

const loadPaytmScript = (mid, isStaging) => {
  return new Promise((resolve, reject) => {
    if (window.Paytm && window.Paytm.CheckoutJS) {
      return resolve();
    }
    const scriptId = 'paytm-checkoutjs';
    const existing = document.getElementById(scriptId);
    if (existing) existing.remove();

    const host = isStaging ? 'https://securegw-stage.paytm.in' : 'https://securegw.paytm.in';
    const script = document.createElement('script');
    script.id = scriptId;
    script.type = 'text/javascript';
    script.crossOrigin = 'anonymous';
    script.src = `${host}/merchantpgpui/checkoutjs/merchants/${mid}.js`;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Paytm Checkout script. Please check your network connection.'));
    document.body.appendChild(script);
  });
};

export default function Checkout() {
  const {
    items, setPaymentMode,
    specialInstructions, setSpecialInstructions,
    setOrderType,
    activeOffer,
    setActiveOffer,
    syncActiveOffer,
    clearActiveOffer,
    clearCart,
  } = useCartStore();
  const liveOffers = useOffersStore((s) => s.offers);
  const offersLoading = useOffersStore((s) => s.loading);
  const lastFetched = useOffersStore((s) => s.lastFetched);
  const fetchOffers = useOffersStore((s) => s.fetchOffers);
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const urlTable = searchParams.get('table');
  const urlType = searchParams.get('type');
  let storedTable = '';
  try {
    storedTable = sessionStorage.getItem('doodcafe_table') || '';
  } catch (_) {}
  const resolvedQrTable = urlTable || storedTable;
  // Lock only if the QR table param is a valid cafe table (1-50)
  const urlTableNum = parseInt(resolvedQrTable, 10);
  const isTableLocked = Boolean(resolvedQrTable && urlTableNum >= 1 && urlTableNum <= 50);

  useEffect(() => {
    if (urlTable) {
      const parsed = parseInt(urlTable, 10);
      if (parsed >= 1 && parsed <= 50) {
        try {
          sessionStorage.setItem('doodcafe_table', String(parsed));
        } catch (_) {}
      }
    }
  }, [urlTable]);

  const [placing, setPlacing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  // Address Form States (Restricted to Coimbatore City Limits)
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('Coimbatore');
  const [stateName, setStateName] = useState('Tamil Nadu');
  const [zipCode, setZipCode] = useState('641001');
  const [coordinates, setCoordinates] = useState({ lat: 11.0168, lng: 76.9558 }); // Default: Coimbatore central coordinates
  const [hasLiveCoords, setHasLiveCoords] = useState(false);

  const isStaffPOS = user?.role === 'staff';
  const canUseAllOrderTypes = ['staff', 'admin', 'manager'].includes(user?.role);

  // ── SessionStorage persistence for chosen order type ──
  const SESSION_KEY = 'doodcafe_order_type';
  const getInitialType = () => {
    if (!canUseAllOrderTypes) return 'dine-in';
    if (isTableLocked || urlType === 'dinein' || urlType === 'dine-in') return 'dine-in';
    if (urlType === 'takeaway') return 'takeaway';
    if (urlType === 'delivery') return 'delivery';
    try { const s = sessionStorage.getItem(SESSION_KEY); if (s) return s; } catch (_) {}
    return null;
  };
  const [selectedOrderType, setSelectedOrderType] = useState(getInitialType);
  const [typeLocked, setTypeLocked] = useState(
    () => isTableLocked || (canUseAllOrderTypes && getInitialType() !== null)
  );

  // Persist to sessionStorage on first render (URL-sourced type)
  useEffect(() => {
    const t = getInitialType();
    if (t) { try { sessionStorage.setItem(SESSION_KEY, t); } catch (_) {} }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Regenerate idempotency key whenever the cart contents change
  useEffect(() => {
    setIdempotencyKey(crypto.randomUUID());
  }, [items]);
  const [tableNumber, setTableNumber] = useState(() => (isTableLocked ? String(urlTableNum) : ''));
  const [isOutOfDeliveryBoundary, setIsOutOfDeliveryBoundary] = useState(false);

  // Customer Contact Fields (Required for customers, optional for Staff POS walk-ins)
  const [customerName, setCustomerName] = useState(() => (isStaffPOS ? '' : user?.name || ''));
  const [customerPhone, setCustomerPhone] = useState(() => (isStaffPOS ? '' : user?.phone || ''));
  const [paymentOption, setPaymentOption] = useState('cod'); // 'cod' | 'paid' | 'card' | 'split'
  const [splitPreset, setSplitPreset] = useState('cash_upi');
  const [splitAmounts, setSplitAmounts] = useState({ cash: '', upi: '', card: '' });

  useEffect(() => {
    if (isStaffPOS) return;
    if (user?.name && !customerName) setCustomerName(user.name);
    if (user?.phone && !customerPhone) setCustomerPhone(user.phone);
  }, [user, isStaffPOS]);

  // Post-order Confirmation & Unified Invoice Modal State
  const [showConfirmationModal, setShowConfirmationModal] = useState(false);
  const [invoiceData, setInvoiceData] = useState(null);
  const isNavigatingToTrackingRef = useRef(false);

  const handleBeforeNavigateToTracking = useCallback(() => {
    isNavigatingToTrackingRef.current = true;
  }, []);

  useEffect(() => {
    document.title = 'Checkout & Live Location — Dood Cafe';
  }, []);

  const finalizePaidOrder = async (statusData, dbOrderId, resolvedTable, textAddress) => {
    // statusData only contains { orderId, paymentStatus, paymentMode, totalAmount }
    // Fetch order details through the authenticated GET /api/orders/:id (owner only)
    try {
      let fullOrder = null;
      const targetId = dbOrderId;
      if (targetId) {
        try {
          const orderRes = await axiosInstance.get(`/orders/${targetId}`);
          fullOrder = orderRes?.data?.data || orderRes?.data;
        } catch (_) {}
      }

      if (!fullOrder && statusData.orderId) {
        try {
          const myOrdersRes = await axiosInstance.get('/orders/my?page=1&limit=5');
          const myOrders = myOrdersRes?.data?.data || [];
          fullOrder = myOrders.find(
            (o) => String(o.orderNumber) === String(statusData.orderId) || o.orderNumber === statusData.orderId
          ) || myOrders[0];
        } catch (_) {}
      }

      const resolvedOrderUuid = fullOrder?.id || fullOrder?._id || dbOrderId || null;

      const invoicePayload = {
        id: resolvedOrderUuid,
        _id: resolvedOrderUuid,
        orderNumber: fullOrder?.orderNumber || statusData.orderId,
        billNumber: fullOrder?.billNumber,
        tableNumber: resolvedTable || fullOrder?.tableNumber,
        customerName: fullOrder?.customerName || (customerName ? customerName.trim() : ''),
        customerPhone: fullOrder?.customerPhone || (customerPhone ? customerPhone.replace(/\D/g, '') : ''),
        customerEmail: user?.email || '',
        customerLocation: selectedOrderType === 'dine-in'
          ? `Dood Cafe — Dine-in (Table ${resolvedTable || fullOrder?.tableNumber})`
          : (textAddress || fullOrder?.customer_location || fullOrder?.deliveryAddress || ''),
        orderTimestamp: fullOrder?.createdAt ? new Date(fullOrder.createdAt) : new Date(),
        formattedDate: new Date().toLocaleString('en-IN', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
        items: (fullOrder?.items && fullOrder.items.length > 0 ? fullOrder.items : items),
        offerId: fullOrder?.offerId ?? null,
        offerTitle: fullOrder?.offerTitle ?? null,
        discountPercent: fullOrder?.discountPercent ?? null,
        discountAmount: fullOrder?.discountAmount ?? null,
        subtotal: fullOrder?.subtotal ?? statusData?.subtotal ?? subtotal,
        taxAmount: fullOrder?.taxAmount ?? statusData?.taxAmount ?? taxAmount,
        taxRate: fullOrder?.taxRate ?? statusData?.taxRate ?? GST_RATE_PERCENT,
        totalAmount: fullOrder?.totalAmount ?? statusData?.totalAmount ?? totalAmount,
        paymentMode: 'upi',
        paymentStatus: 'paid',
        orderType: fullOrder?.orderType || selectedOrderType,
        specialInstructions: fullOrder?.specialInstructions || specialInstructions,
      };

      setInvoiceData(invoicePayload);
      isNavigatingToTrackingRef.current = false;
      setShowConfirmationModal(true);
      clearCart();
      setIdempotencyKey(crypto.randomUUID());
      setPlacing(false);
      toast.success('🎉 Online payment verified! Order placed successfully.');
    } catch (_) {
      // Even if fetch fails, clear cart and show success — payment was verified
      clearCart();
      setIdempotencyKey(crypto.randomUUID());
      setPlacing(false);
      toast.success('🎉 Online payment verified! Check My Orders for details.');
    }
  };

  const pollPaymentStatus = (paytmOrderId, dbOrderId, resolvedTable, textAddress) => {
    const maxAttempts = 20;
    let attempts = 0;
    const toastId = toast.loading('Verifying online payment with bank...');

    const interval = setInterval(async () => {
      attempts += 1;
      try {
        const res = await axiosInstance.get(`/payment/status/${paytmOrderId}`);
        const data = res?.data?.data || {};

        if (data.paymentStatus === 'paid') {
          clearInterval(interval);
          toast.dismiss(toastId);
          finalizePaidOrder(data, dbOrderId, resolvedTable, textAddress);
          return;
        }

        if (data.paymentStatus === 'failed') {
          clearInterval(interval);
          toast.dismiss(toastId);
          toast.error('❌ Online payment was not completed or failed. Cart preserved — retry or choose Cash on Delivery / Counter.');
          setPlacing(false);
          return;
        }

        if (attempts >= maxAttempts) {
          clearInterval(interval);
          toast.dismiss(toastId);
          toast.error('Payment verification timed out. If money was debited, check your order history in My Orders.');
          setPlacing(false);
        }
      } catch (_) {
        if (attempts >= maxAttempts) {
          clearInterval(interval);
          toast.dismiss(toastId);
          toast.error('Unable to verify payment status. Please check My Orders.');
          setPlacing(false);
        }
      }
    }, 2000);
  };

  // ── Handle payment callback redirect hint from query parameters ──
  // Treat payment_status & orderId strictly as a hint. Always verify against backend status API.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    const orderIdHint = urlParams.get('orderId');
    const statusHint = urlParams.get('payment_status');

    if (orderIdHint || statusHint) {
      // Strip params from the URL immediately so reload does not re-trigger
      urlParams.delete('orderId');
      urlParams.delete('payment_status');
      const newQuery = urlParams.toString();
      const newUrl = `${window.location.pathname}${newQuery ? `?${newQuery}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', newUrl);

      const cleanOrderId = orderIdHint ? orderIdHint.trim() : '';
      if (cleanOrderId) {
        // Query param is only a hint: verify strictly via backend status endpoint
        pollPaymentStatus(cleanOrderId, null, null, null);
      } else if (statusHint === 'failed') {
        toast.error('❌ Online payment was not completed or failed.');
      }
      // Never show success on ?payment_status=success without valid backend orderId verification
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Redirect to /menu if cart is empty, keeping all query params ──
  useEffect(() => {
    if (isNavigatingToTrackingRef.current) return;
    const currentParams = new URLSearchParams(window.location.search);
    const hasIncomingPayment = Boolean(searchParams.get('orderId') || currentParams.get('orderId'));
    if (items.length === 0 && !showConfirmationModal && !hasIncomingPayment) {
      const q = searchParams.toString();
      navigate(q ? `/menu?${q}` : '/menu', { replace: true });
    }
  }, [items.length, searchParams, navigate, showConfirmationModal]);

  useEffect(() => {
    if ((liveOffers || []).length === 0 && !offersLoading && !lastFetched) {
      fetchOffers();
    }
  }, [liveOffers, offersLoading, lastFetched, fetchOffers]);

  useEffect(() => {
    syncActiveOffer(liveOffers, Boolean(lastFetched));
  }, [liveOffers, lastFetched, syncActiveOffer]);

  const displayItems = items;
  const matchingLiveOffers = (liveOffers || []).filter((o) => o.offerType === selectedOrderType);
  const matchingOffer = activeOffer && activeOffer.offerType === selectedOrderType ? activeOffer : null;
  const {
    menuSubtotal,
    discountAmount,
    discountPercent,
    subtotal,
    taxAmount,
    totalAmount,
    isOfferEligible,
    amountShortForOffer,
  } = computeTotals(displayItems, matchingOffer);

  const preserveScrollOnOfferChange = (action) => {
    const y = typeof window !== 'undefined' ? window.scrollY : 0;
    action();
    if (typeof window !== 'undefined' && typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' }));
    }
  };

  // ── Geolocation & Reverse Geocoding Auto-Fill ──────────────────────────────
  const handleFetchLiveLocation = () => {
    if (selectedOrderType !== 'delivery') return;
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported by your browser.');
      return;
    }

    setLocating(true);
    const toastId = toast.loading('🛰️ Detecting your live GPS location...');

    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const { latitude, longitude } = position.coords;
        setCoordinates({ lat: latitude, lng: longitude });
        setHasLiveCoords(true);

        try {
          // Reverse geocoding via OpenStreetMap Nominatim API
          const response = await fetch(
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${latitude}&lon=${longitude}`
          );
          const data = await response.json();

          if (data && data.address) {
            const addr = data.address;
            const extractedStreet = [
              addr.road || addr.street || addr.neighbourhood || addr.suburb || addr.residential || '',
              addr.building || addr.house_number || '',
            ].filter(Boolean).join(' ') || data.display_name.split(',')[0] || '';

            const extractedCity = addr.city || addr.town || addr.village || addr.city_district || addr.county || '';
            const extractedState = addr.state || addr.state_district || 'Tamil Nadu';
            const extractedZip = addr.postcode || '641001';

            // Geofence verification: Check if geocoded location is within Coimbatore city boundary
            const fullAddressText = `${data.display_name || ''} ${extractedCity} ${addr.county || ''} ${addr.state_district || ''}`.toLowerCase();
            const isInCoimbatore = fullAddressText.includes('coimbatore');

            setStreet(extractedStreet);
            setStateName(extractedState);
            setZipCode(extractedZip);

            if (!isInCoimbatore) {
              setCity(extractedCity || 'Outside Coimbatore');
              setIsOutOfDeliveryBoundary(true);
              toast.error('Delivery currently available in Coimbatore city limits only', { id: toastId });
            } else {
              setCity(extractedCity ? (extractedCity.toLowerCase().includes('coimbatore') ? extractedCity : `${extractedCity}, Coimbatore`) : 'Coimbatore');
              setIsOutOfDeliveryBoundary(false);
              toast.success('📍 Live address verified within Coimbatore!', { id: toastId });
            }
          } else {
            setStreet(`Live Location: ${latitude.toFixed(4)}, ${longitude.toFixed(4)}`);
            // Check approximate coordinate boundary for Coimbatore
            const isCoordInCbe = latitude >= 10.85 && latitude <= 11.20 && longitude >= 76.80 && longitude <= 77.15;
            if (!isCoordInCbe) {
              setIsOutOfDeliveryBoundary(true);
              toast.error('Delivery currently available in Coimbatore city limits only', { id: toastId });
            } else {
              setIsOutOfDeliveryBoundary(false);
              toast.success('📍 GPS location locked in Coimbatore!', { id: toastId });
            }
          }
        } catch (apiErr) {
          console.warn('[Geolocation] Reverse geocoding failed:', apiErr);
          setStreet(`Live Location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`);
          toast.success('📍 GPS Coordinates captured!', { id: toastId });
        } finally {
          setLocating(false);
        }
      },
      (geoErr) => {
        setLocating(false);
        let msg = 'Unable to retrieve location. Please check browser permissions.';
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          msg = 'Location permission was denied. Please allow location access in your browser.';
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          msg = 'Location information is currently unavailable.';
        } else if (geoErr.code === geoErr.TIMEOUT) {
          msg = 'Location request timed out. Please try again.';
        }
        toast.error(msg, { id: toastId });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handlePlaceOrder = async (e) => {
    e.preventDefault();
    if (placing) return; // Prevent double-submit

    // 0. Order type must be selected
    if (!selectedOrderType) {
      toast.error('Please select an order type first');
      return;
    }

    // 1. Customer Name Validation
    if (!isStaffPOS && (!customerName || !customerName.trim())) {
      toast.error('Please enter customer full name');
      return;
    }

    // 2. 10-Digit Indian Mobile Number Validation
    const cleanPhone = (customerPhone || '').replace(/\D/g, '');
    if ((!isStaffPOS || cleanPhone.length > 0) && !/^[6-9]\d{9}$/.test(cleanPhone)) {
      toast.error('Please enter a valid 10-digit Indian mobile number (e.g. 9876543210)');
      return;
    }

    // 3. Dine-in Table Validation (Required for Dine-in orders)
    if (selectedOrderType === 'dine-in') {
      if (!tableNumber || !String(tableNumber).trim()) {
        toast.error('Please enter or select your Table Number for Dine-in');
        return;
      }
    }

    // 4. Geofence Check: Only enforced for delivery orders
    if (selectedOrderType === 'delivery') {
      if (isOutOfDeliveryBoundary || !city || !city.toLowerCase().includes('coimbatore')) {
        toast.error('Delivery currently available in Coimbatore city limits only');
        return;
      }
    }

    setPlacing(true);
    try {
      const orderItems = items.map((i) => ({
        menuItemId: i.id || i._id,
        quantity: i.quantity,
      }));

      const resolvedMode =
        paymentOption === 'paid'
          ? 'upi'
          : paymentOption === 'card'
          ? 'card'
          : paymentOption === 'split'
          ? 'split'
          : 'cash';
      const resolvedTable = selectedOrderType === 'dine-in' ? String(tableNumber).trim() : null;

      let resolvedSplitPayload = null;
      if (resolvedMode === 'split') {
        const cashAmt = Number(Number(splitAmounts.cash || 0).toFixed(2));
        const upiAmt = Number(Number(splitAmounts.upi || 0).toFixed(2));
        const cardAmt = Number(Number(splitAmounts.card || 0).toFixed(2));
        const nonZero = [cashAmt, upiAmt, cardAmt].filter((v) => v > 0).length;
        const splitSum = Number((cashAmt + upiAmt + cardAmt).toFixed(2));
        const expectedTotal = Number(Number(totalAmount || 0).toFixed(2));

        if (nonZero < 2) {
          toast.error('Please enter amounts for at least 2 payment methods in Split Payment.');
          setPlacing(false);
          return;
        }
        if (splitSum !== expectedTotal) {
          toast.error(`Split total (₹${splitSum.toFixed(2)}) must equal ₹${expectedTotal.toFixed(2)}.`);
          setPlacing(false);
          return;
        }
        resolvedSplitPayload = {
          ...(cashAmt > 0 ? { cash: cashAmt } : {}),
          ...(upiAmt > 0 ? { upi: upiAmt } : {}),
          ...(cardAmt > 0 ? { card: cardAmt } : {}),
        };
      }

      const resolvedCustomerName = customerName.trim() || (isStaffPOS ? 'Walk-in Customer' : '');

      let textAddress = '';
      const payload = {
        items: orderItems,
        orderType: selectedOrderType,
        tableNumber: resolvedTable,
        customerName: resolvedCustomerName,
        customerPhone: cleanPhone,
        paymentMode: resolvedMode,
        ...(resolvedSplitPayload ? { paymentSplit: resolvedSplitPayload } : {}),
        specialInstructions,
        idempotencyKey,
        offerId: matchingOffer?.id || null,
      };

      if (selectedOrderType === 'dine-in') {
        const dineInLocationText = `Dood Cafe Counter — Dine-in (Table ${resolvedTable})`;
        textAddress = `Dood Cafe — Dine-in (Table ${resolvedTable})`;
        payload.customer_location = dineInLocationText;
        payload.deliveryAddress = textAddress;
        payload.coordinates = { lat: coordinates.lat, lng: coordinates.lng };
      } else if (selectedOrderType === 'delivery') {
        const addressParts = [street, city, stateName, zipCode].filter(Boolean);
        textAddress = addressParts.length > 0 ? addressParts.join(', ') : 'Dood Cafe Counter — Coimbatore, Tamil Nadu';
        const mapsUrl = `https://www.google.com/maps?q=${coordinates.lat},${coordinates.lng}`;
        payload.customer_location = `${textAddress} | Maps: ${mapsUrl}`;
        payload.deliveryAddress = textAddress;
        payload.coordinates = { lat: coordinates.lat, lng: coordinates.lng };
      }

      // If Online Payment (Paytm) is selected, initiate online transaction and invoke JS Checkout
      if (paymentOption === 'paid') {
        if (!ENABLE_ONLINE_PAYMENT) {
          toast.error('Online payment is currently disabled. Please choose Cash on Delivery / Counter (COD).');
          setPlacing(false);
          return;
        }
        const response = await axiosInstance.post('/payment/initiate', payload);
        const initData = response?.data?.data;
        if (!initData || !initData.txnToken) {
          throw new Error(response?.data?.message || 'Failed to initialize online payment');
        }

        await loadPaytmScript(initData.mid, initData.isStaging);

        const config = {
          root: '',
          flow: 'DEFAULT',
          data: {
            orderId: initData.paytmOrderId,
            token: initData.txnToken,
            tokenType: 'TXN_TOKEN',
            amount: String(initData.amount || totalAmount),
          },
          handler: {
            notifyMerchant: function(eventName) {
              if (eventName === 'APP_CLOSED' || eventName === 'POPUP_CLOSED') {
                pollPaymentStatus(initData.paytmOrderId, initData.orderId, resolvedTable, textAddress);
              }
            },
            transactionStatus: function() {
              try {
                if (window.Paytm && window.Paytm.CheckoutJS && typeof window.Paytm.CheckoutJS.close === 'function') {
                  window.Paytm.CheckoutJS.close();
                }
              } catch (_) {}
              pollPaymentStatus(initData.paytmOrderId, initData.orderId, resolvedTable, textAddress);
            },
          },
          merchant: {
            mid: initData.mid,
            name: 'Dood Cafe',
          },
        };

        if (window.Paytm && window.Paytm.CheckoutJS) {
          await window.Paytm.CheckoutJS.init(config);
          window.Paytm.CheckoutJS.invoke();
        } else {
          throw new Error('Paytm CheckoutJS failed to load. Please verify your connection.');
        }
        return;
      }

      const response = await axiosInstance.post('/orders', payload);
      const createdOrder = response?.data?.data || response?.data || {};

      // Prepare complete Invoice Payload for the confirmation & popup modal
      const invoicePayload = {
        id: createdOrder.id || createdOrder._id,
        _id: createdOrder._id || createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        billNumber: createdOrder.billNumber,
        tableNumber: resolvedTable,
        customerName: createdOrder.customerName || customerName.trim(),
        customerPhone: createdOrder.customerPhone || cleanPhone,
        customerEmail: user?.email || '',
        customerLocation: selectedOrderType === 'dine-in'
          ? `Dood Cafe — Dine-in (Table ${resolvedTable})`
          : selectedOrderType === 'delivery'
          ? textAddress
          : '',
        orderTimestamp: createdOrder.createdAt ? new Date(createdOrder.createdAt) : new Date(),
        formattedDate: new Date().toLocaleString('en-IN', {
          dateStyle: 'medium',
          timeStyle: 'short',
        }),
        items: (createdOrder.items && createdOrder.items.length > 0 ? createdOrder.items : items),
        offerId: createdOrder.offerId ?? null,
        offerTitle: createdOrder.offerTitle ?? null,
        discountPercent: createdOrder.discountPercent ?? null,
        discountAmount: createdOrder.discountAmount ?? null,
        subtotal: createdOrder.subtotal ?? subtotal,
        taxAmount: createdOrder.taxAmount ?? taxAmount,
        taxRate: createdOrder.taxRate ?? GST_RATE_PERCENT,
        totalAmount: createdOrder.totalAmount ?? totalAmount,
        paymentMode: createdOrder.paymentMode || payload.paymentMode,
        paymentSplit: createdOrder.paymentSplit ?? payload.paymentSplit ?? null,
        paymentStatus: createdOrder.paymentStatus || (resolvedMode === 'cash' ? 'cod' : 'pending'),
        orderType: payload.orderType,
        specialInstructions,
      };

      setInvoiceData(invoicePayload);
      isNavigatingToTrackingRef.current = false;
      setShowConfirmationModal(true);
      clearCart();
      setIdempotencyKey(crypto.randomUUID());
      setPlacing(false);
      toast.success('🎉 Order placed and saved to database!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to place order');
      setPlacing(false);
    }
  };

  // Google Maps embed URL tightly configured for Coimbatore city limits (zoom: 13)
  const mapEmbedUrl = `https://maps.google.com/maps?q=${coordinates.lat},${coordinates.lng}&hl=en&z=13&output=embed`;
  const externalMapsLink = `https://www.google.com/maps?q=${coordinates.lat},${coordinates.lng}`;

  if (items.length === 0 && !showConfirmationModal && !isNavigatingToTrackingRef.current) {
    return null;
  }

  return (
    <main className="checkout-page">
      <div className="container checkout-grid">
        {/* Form Section */}
        <section className="checkout-form-section">
          <h1 className="page-title">Checkout & Order Placement</h1>

          <form onSubmit={handlePlaceOrder} id="checkout-form">
            {/* ── Customer Contact Information (Required for counter staff) ── */}
            <div className="checkout-address-card" style={{ marginBottom: '1.25rem' }}>
              <div className="checkout-address-header" style={{ marginBottom: '0.75rem' }}>
                <div>
                  <h3 className="checkout-section-title">
                    <User size={17} className="checkout-pin-icon" />
                    Customer Contact Details
                  </h3>
                  <p className="checkout-section-sub">
                    Provide customer name & mobile number for order verification and parcel handover.
                  </p>
                </div>
              </div>
              <div className="address-inputs-grid">
                <div className="form-field">
                  <label htmlFor="customer-name" className="input-label">
                    Customer Name {isStaffPOS ? <span className="text-xs font-normal text-stone-400">(Optional)</span> : <span style={{ color: '#EF4444' }}>*</span>}
                  </label>
                  <input
                    type="text"
                    id="customer-name"
                    className="form-input"
                    placeholder={isStaffPOS ? 'Walk-in Customer' : 'e.g. John Doe'}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    required={!isStaffPOS}
                    maxLength={100}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="customer-phone" className="input-label">
                    10-Digit Mobile Number {isStaffPOS ? <span className="text-xs font-normal text-stone-400">(Optional)</span> : <span style={{ color: '#EF4444' }}>*</span>}
                  </label>
                  <input
                    type="tel"
                    id="customer-phone"
                    className="form-input"
                    placeholder="e.g. 9876543210"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    required={!isStaffPOS}
                    maxLength={10}
                  />
                </div>
              </div>
            </div>

            {/* ── Order Type Selection ── */}
            <div className="form-group">
              <div className="flex items-center justify-between mb-1.5">
                <label className="form-label" style={{ marginBottom: 0 }}><Package size={15} /> Order Type</label>
              </div>

              {/* Locked: show label only */}
              {typeLocked || isTableLocked ? (
                <div className="flex items-center gap-2 px-3 py-2.5 bg-amber-50 border-2 border-amber-200 rounded-xl text-sm font-bold text-stone-800">
                  <Package size={15} className="text-amber-600" />
                  Order Type:&nbsp;
                  {selectedOrderType === 'dine-in' ? '🍽️ Dine-in'
                    : selectedOrderType === 'delivery' ? '🛵 Live Delivery'
                    : '📦 Takeaway'}
                </div>
              ) : (
                /* Picker: shown only when no URL/stored type */
                <div className="order-type-group">
                  {[
                    { value: 'takeaway', label: '📦 Takeaway' },
                    { value: 'dine-in', label: '🍽️ Dine-in' },
                    { value: 'delivery', label: '🛵 Live Delivery' },
                  ].map(({ value, label }) => {
                    const isDisabledForCustomer = !canUseAllOrderTypes && value !== 'dine-in';
                    return (
                      <button
                        key={value}
                        type="button"
                        disabled={isDisabledForCustomer}
                        className={`order-type-btn ${selectedOrderType === value ? 'order-type-active' : ''} ${
                          isDisabledForCustomer ? 'opacity-50 cursor-not-allowed' : ''
                        }`}
                        onClick={() => {
                          if (isDisabledForCustomer) return;
                          setSelectedOrderType(value);
                          if (canUseAllOrderTypes) {
                            setTypeLocked(true);
                          }
                          try { sessionStorage.setItem(SESSION_KEY, value); } catch (_) {}
                          setOrderType(value);
                          if (activeOffer && activeOffer.offerType !== value) {
                            clearActiveOffer();
                          }
                        }}
                      >
                        <span className="inline-flex items-center justify-center gap-1.5 flex-wrap">
                          <span>{label}</span>
                          {isDisabledForCustomer && (
                            <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300 text-[10px] font-extrabold leading-none">
                              Coming Soon
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* ── Dine-in Table Selection or Read-Only Scanned Card ── */}
            {selectedOrderType === 'dine-in' && (
              isTableLocked ? (
                <div className="bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300 rounded-2xl p-4 sm:p-5 flex items-center shadow-xs mb-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-xl bg-amber-500 text-white flex items-center justify-center font-extrabold text-2xl shadow-xs">
                      🍽️
                    </div>
                    <div>
                      <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-800 block">
                        Dine-in Order Mode
                      </span>
                      <div className="text-lg sm:text-xl font-black text-stone-900 font-mono">
                        Table No: {tableNumber}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bg-amber-50/60 border-2 border-amber-200 rounded-2xl p-4 sm:p-5 shadow-xs mb-4">
                  <div className="flex items-center gap-2 mb-1.5">
                    <Utensils size={18} className="text-amber-600" />
                    <label className="font-extrabold text-stone-900 text-sm sm:text-base">
                      Table Number <span className="text-rose-500">*</span>
                    </label>
                  </div>
                  <p className="text-xs text-stone-500 mb-3">
                    Tap your table number so counter staff can serve your dishes.
                  </p>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {Array.from(
                      {
                        length: Math.max(
                          10,
                          Math.min(
                            50,
                            Number(
                              typeof localStorage !== 'undefined'
                                ? localStorage.getItem('doodcafe_total_tables')
                                : 10
                            ) || 10
                          )
                        ),
                      },
                      (_, i) => i + 1
                    ).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setTableNumber(String(n))}
                        className={`clay-btn min-h-[44px] py-2.5 font-extrabold text-sm ${
                          tableNumber === String(n)
                            ? 'clay-gold clay-active text-stone-900'
                            : 'clay-light text-stone-700'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  {tableNumber && (
                    <p className="text-xs font-bold text-amber-700 mt-3">
                      Selected: Table {tableNumber}
                    </p>
                  )}
                </div>
              )
            )}

            {/* ── Address Entry Form Component with Live GPS Auto-Fill (Delivery only) ── */}
            {selectedOrderType === 'delivery' && (
              <div className="checkout-address-card">
                <div className="checkout-address-header">
                  <div>
                    <h3 className="checkout-section-title">
                      <MapPin size={17} className="checkout-pin-icon" />
                      Customer Order Location & Delivery Address
                    </h3>
                    <p className="checkout-section-sub">
                      Fill in your physical address or click the button below to auto-fetch your exact live GPS coordinates.
                    </p>
                  </div>
                </div>

                {/* Service Boundary User-Alert Banner */}
                {(isOutOfDeliveryBoundary || !city || !city.toLowerCase().includes('coimbatore')) && (
                  <div className="coimbatore-alert-banner" role="alert" id="coimbatore-boundary-alert">
                    <div className="coimbatore-alert-icon">⚠️</div>
                    <div className="coimbatore-alert-body">
                      <span className="coimbatore-alert-title">Service Boundary Alert</span>
                      <span className="coimbatore-alert-msg">Delivery currently available in Coimbatore city limits only</span>
                    </div>
                  </div>
                )}

                {/* Prominent Live GPS Location Button */}
                <div className="checkout-gps-action-wrap">
                  <button
                    type="button"
                    id="live-location-gps-btn"
                    className="btn btn-gps-live"
                    onClick={handleFetchLiveLocation}
                    disabled={locating}
                  >
                    <Navigation size={17} className={locating ? 'adm-spin' : 'gps-pulse-icon'} />
                    <span>
                      {locating ? 'Detecting GPS Coordinates...' : 'Order to Live Location'}
                    </span>
                  </button>
                </div>

                {/* Address Form Inputs */}
                <div className="address-inputs-grid">
                  <div className="form-field full-width">
                    <label htmlFor="address-street" className="input-label">Street / House / Area (max 120)</label>
                    <input
                      type="text"
                      id="address-street"
                      className="form-input"
                      placeholder="e.g. 42 Avinashi Road, Peelamedu"
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      maxLength={120}
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="address-city" className="input-label">City / Delivery Zone (Coimbatore Only)</label>
                    <select
                      id="address-city"
                      className="form-input"
                      value={city}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCity(val);
                        if (val && !val.toLowerCase().includes('coimbatore')) {
                          setIsOutOfDeliveryBoundary(true);
                        } else {
                          setIsOutOfDeliveryBoundary(false);
                        }
                      }}
                    >
                      <option value="Coimbatore">Coimbatore (Central / City Limits)</option>
                      <option value="RS Puram, Coimbatore">RS Puram, Coimbatore</option>
                      <option value="Gandhipuram, Coimbatore">Gandhipuram, Coimbatore</option>
                      <option value="Peelamedu, Coimbatore">Peelamedu, Coimbatore</option>
                      <option value="Saibaba Colony, Coimbatore">Saibaba Colony, Coimbatore</option>
                      <option value="Saravanampatti, Coimbatore">Saravanampatti, Coimbatore</option>
                      <option value="Ramanathapuram, Coimbatore">Ramanathapuram, Coimbatore</option>
                      <option value="Singanallur, Coimbatore">Singanallur, Coimbatore</option>
                      <option value="Race Course, Coimbatore">Race Course, Coimbatore</option>
                      <option value="Town Hall, Coimbatore">Town Hall, Coimbatore</option>
                      <option value="Outside Coimbatore (Unsupported)">Outside Coimbatore (Unsupported)</option>
                      {city && ![
                        'Coimbatore', 'RS Puram, Coimbatore', 'Gandhipuram, Coimbatore',
                        'Peelamedu, Coimbatore', 'Saibaba Colony, Coimbatore', 'Saravanampatti, Coimbatore',
                        'Ramanathapuram, Coimbatore', 'Singanallur, Coimbatore', 'Race Course, Coimbatore',
                        'Town Hall, Coimbatore', 'Outside Coimbatore (Unsupported)'
                      ].includes(city) && (
                          <option value={city}>{city}</option>
                        )}
                    </select>
                  </div>

                  <div className="form-field">
                    <label htmlFor="address-state" className="input-label">State (max 50)</label>
                    <input
                      type="text"
                      id="address-state"
                      className="form-input"
                      placeholder="e.g. Tamil Nadu"
                      value={stateName}
                      onChange={(e) => setStateName(e.target.value)}
                      maxLength={50}
                    />
                  </div>

                  <div className="form-field">
                    <label htmlFor="address-zip" className="input-label">Pincode / Zip Code (5-6 digits)</label>
                    <input
                      type="text"
                      id="address-zip"
                      className="form-input"
                      placeholder="e.g. 641001"
                      value={zipCode}
                      onChange={(e) => setZipCode(e.target.value.replace(/[^0-9]/g, ''))}
                      maxLength={10}
                      pattern="[0-9]{5,6}"
                      title="Please enter a valid 5 or 6 digit pincode"
                    />
                  </div>
                </div>

                {/* ── Embedded Google Map Visual Module Container ── */}
                <div className="checkout-map-container">
                  <div className="checkout-map-topbar">
                    <span className="checkout-map-lbl">
                      <MapPin size={14} /> Embedded Location Map Preview
                    </span>
                    <a
                      href={externalMapsLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="checkout-map-ext-link"
                      title="Open in Google Maps"
                    >
                      <span>View in Google Maps</span>
                      <ExternalLink size={12} />
                    </a>
                  </div>
                  <div className="checkout-map-iframe-wrap">
                    <iframe
                      title="Live Location Map Preview"
                      src={mapEmbedUrl}
                      className="checkout-map-iframe"
                      loading="lazy"
                      allowFullScreen
                    />
                  </div>
                </div>
              </div>
            )}

            {/* ── Payment Mode & Status Selection ── */}
            <div className="form-group" style={{ marginTop: '1.5rem' }}>
              <label className="form-label"><CreditCard size={15} /> Payment Mode & Option</label>
              <div className="payment-group">
                {[
                  { value: 'cod', label: '💵 Cash on Delivery / Counter (COD)' },
                  ...(ENABLE_ONLINE_PAYMENT ? [{ value: 'paid', label: '📱 UPI / Online (Paid)' }] : []),
                  ...(canUseAllOrderTypes
                    ? [
                        { value: 'card', label: '💳 Card' },
                        { value: 'split', label: '✂️ Split Payment' },
                      ]
                    : []),
                ].map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    id={`payment-${value}`}
                    className={`payment-btn ${paymentOption === value ? 'payment-btn-active' : ''}`}
                    onClick={() => {
                      setPaymentOption(value);
                      if (value === 'paid') setPaymentMode('upi');
                      else if (value === 'card') setPaymentMode('card');
                      else if (value === 'split') setPaymentMode('split');
                      else setPaymentMode('cash');
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {canUseAllOrderTypes && paymentOption === 'split' && (
                <div className="mt-3 p-3.5 rounded-xl bg-[#faf3e6] border border-[#e6d5b8] space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: 'cash_upi', label: 'Cash + UPI' },
                      { key: 'cash_card', label: 'Cash + Card' },
                      { key: 'upi_card', label: 'UPI + Card' },
                    ].map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => {
                          setSplitPreset(preset.key);
                          setSplitAmounts({ cash: '', upi: '', card: '' });
                        }}
                        className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                          splitPreset === preset.key
                            ? 'bg-[#9c6f2e] text-white border-[#9c6f2e]'
                            : 'bg-white text-[#5c3d28] border-[#e6d5b8]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {(['cash', 'upi', 'card']).map((field) => {
                      const pairFields =
                        splitPreset === 'cash_upi'
                          ? ['cash', 'upi']
                          : splitPreset === 'cash_card'
                          ? ['cash', 'card']
                          : ['upi', 'card'];
                      const isHighlighted = pairFields.includes(field);
                      return (
                        <label key={field} className="block">
                          <span className="text-xs font-bold uppercase tracking-wide text-[#5c3d28]">
                            {field === 'upi' ? 'UPI' : field.charAt(0).toUpperCase() + field.slice(1)} (₹)
                          </span>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            value={splitAmounts[field]}
                            onChange={(e) => {
                              const rawVal = e.target.value;
                              const total = Number(Number(totalAmount || 0).toFixed(2));
                              const num = rawVal === '' ? 0 : Math.max(0, Math.min(total, Number(rawVal) || 0));
                              const remaining = rawVal === '' ? '' : Math.max(0, Number((total - num).toFixed(2))).toString();
                              const otherField = pairFields[0] === field ? pairFields[1] : pairFields[0];
                              setSplitAmounts((prev) => ({
                                ...prev,
                                [field]: rawVal,
                                ...(pairFields.includes(field) ? { [otherField]: remaining } : {}),
                              }));
                            }}
                            className={`mt-1 w-full px-2.5 py-2 rounded-lg border text-sm font-bold text-[#2a1a10] bg-white focus:outline-none focus:ring-2 focus:ring-[#c9963a] ${
                              isHighlighted ? 'border-[#c9963a]' : 'border-[#e6d5b8] opacity-80'
                            }`}
                          />
                        </label>
                      );
                    })}
                  </div>

                  {(() => {
                    const total = Number(Number(totalAmount || 0).toFixed(2));
                    const sum = Number(
                      (
                        (Number(splitAmounts.cash) || 0) +
                        (Number(splitAmounts.upi) || 0) +
                        (Number(splitAmounts.card) || 0)
                      ).toFixed(2)
                    );
                    const diff = Number((total - sum).toFixed(2));
                    return (
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-[#5c3d28]">Entered: ₹{sum.toFixed(2)}</span>
                        <span className={diff === 0 ? 'text-emerald-700' : 'text-amber-700'}>
                          {diff === 0 ? 'Balanced ✓' : diff > 0 ? `Remaining: ₹${diff.toFixed(2)}` : `Over by: ₹${Math.abs(diff).toFixed(2)}`}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          </form>
        </section>

        {/* Right Column: Order Summary & Special Instructions (Sticky on Desktop) */}
        <aside className="checkout-sidebar">
          <div className="order-summary">
            <h2 className="summary-title">Order Summary</h2>

            {/* ── Compact order details block (preview only, server is source of truth) ── */}
            {(() => {
              const now = new Date();
              const dateStr = now.toLocaleDateString('en-IN', {
                day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata',
              }).split('/').join('-') + ' ' + now.toLocaleTimeString('en-IN', {
                hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
              });
              const orderTypeMap = {
                'dine-in': selectedOrderType === 'dine-in' && tableNumber ? `Dine-in · Table ${tableNumber}` : 'Dine-in',
                'takeaway': 'Takeaway',
                'delivery': 'Online Order',
              };
              const orderTypeLabel = orderTypeMap[selectedOrderType] || (selectedOrderType || '—');
              const paymentLabelMap = {
                'cod': 'Cash on Delivery / Counter (COD)',
                'paid': 'UPI / Online',
                'card': 'Card',
                'split': 'Split Payment',
              };
              const paymentLabel = paymentLabelMap[paymentOption] || paymentOption || '—';
              const customerDisplay = [customerName && customerName.trim(), customerPhone && customerPhone.trim()].filter(Boolean).join(' · ') || '—';
              return (
                <dl className="summary-details">
                  <div className="summary-detail-row"><dt>Date</dt><dd>{dateStr}</dd></div>
                  <div className="summary-detail-row"><dt>Order No</dt><dd className="summary-detail-muted">Generated after placing</dd></div>
                  <div className="summary-detail-row"><dt>Type</dt><dd>{orderTypeLabel}</dd></div>
                  <div className="summary-detail-row"><dt>Customer</dt><dd>{customerDisplay}</dd></div>
                  <div className="summary-detail-row"><dt>Payment</dt><dd>{paymentLabel}</dd></div>
                </dl>
              );
            })()}

            <div className="summary-items">
              {displayItems.map((item) => (
                <div key={item._id} className="summary-item">
                  <div className="summary-item-info">
                    <span className="summary-item-name">{item.name}</span>
                    <span className="summary-item-qty">× {item.quantity}</span>
                  </div>
                  <span className="summary-item-price">₹{item.price * item.quantity}</span>
                </div>
              ))}
            </div>
            <div className="summary-divider" />
            {matchingLiveOffers.length > 0 && (
              <div className="mb-3 space-y-1.5 min-w-0">
                <label htmlFor="checkout-offer-select" className="block text-[11px] font-extrabold uppercase tracking-wider text-stone-500">
                  Apply Offer
                </label>
                <div className="flex items-center gap-2 min-w-0">
                  <div className="min-w-0 flex-1">
                    <select
                      id="checkout-offer-select"
                      value={matchingOffer ? matchingOffer.id : ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        preserveScrollOnOfferChange(() => {
                          if (!val) {
                            clearActiveOffer();
                          } else {
                            const chosen = matchingLiveOffers.find((o) => o.id === val);
                            if (chosen) setActiveOffer(chosen);
                          }
                        });
                      }}
                      className="w-full max-w-full min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold bg-stone-50 border border-stone-300 text-stone-900 truncate text-ellipsis overflow-hidden focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      <option value="">No Offer (Regular Menu Price)</option>
                      {matchingLiveOffers.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  {matchingOffer && (
                    <button
                      type="button"
                      onClick={() => preserveScrollOnOfferChange(clearActiveOffer)}
                      className="px-2.5 py-1.5 min-h-[38px] rounded-xl text-xs font-bold text-stone-700 bg-stone-100 hover:bg-stone-200 border border-stone-300 transition shrink-0 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="summary-subtotals">
              <div className="summary-subtotal-row">
                <span>Items</span>
                <span>{displayItems.reduce((s, i) => s + i.quantity, 0)}</span>
              </div>
              {matchingOffer && discountAmount > 0 && (
                <>
                  <div className="summary-subtotal-row">
                    <span>Menu Bill</span>
                    <span className="line-through text-stone-400">₹{menuSubtotal.toFixed(2)}</span>
                  </div>
                  <div className="summary-subtotal-row text-emerald-700 font-semibold">
                    <span className="min-w-0 truncate pr-2">{matchingOffer.title} (-{discountPercent}%)</span>
                    <span className="shrink-0">-₹{discountAmount.toFixed(2)}</span>
                  </div>
                </>
              )}
              {matchingOffer && Number(matchingOffer.discountPercent) > 0 && !isOfferEligible && Number(matchingOffer.minOrderAmount) > 0 && amountShortForOffer > 0 && (
                <p className="text-[11px] text-amber-800 font-medium my-1">
                  Eligible on menu orders above ₹{Number(matchingOffer.minOrderAmount)} (add ₹{amountShortForOffer.toFixed(2)} more)
                </p>
              )}
              <div className="summary-subtotal-row">
                <span>Sub Total</span>
                <span>₹{subtotal.toFixed(2)}</span>
              </div>
              <div className="summary-subtotal-row">
                <span>GST ({GST_RATE_PERCENT}%)</span>
                <span>₹{taxAmount.toFixed(2)}</span>
              </div>
            </div>
            <div className="summary-total">
              <span>Total</span>
              <span className="total-amount">₹{totalAmount.toFixed(2)}</span>
            </div>
            <p className="summary-note">5% GST is added on menu prices</p>

            {/* Desktop Place Order Button inside Order Summary card */}
            <button
              type="submit"
              form="checkout-form"
              id="place-order-btn"
              className="btn btn-primary btn-full checkout-summary-btn"
              disabled={placing || (selectedOrderType === 'delivery' && (isOutOfDeliveryBoundary || !city || !city.toLowerCase().includes('coimbatore')))}
              title={selectedOrderType === 'delivery' && (isOutOfDeliveryBoundary || !city || !city.toLowerCase().includes('coimbatore')) ? 'Delivery currently available in Coimbatore city limits only' : ''}
            >
              {placing ? (
                <span className="loading-spinner" />
              ) : (
                <><CheckCircle size={18} /> Place Order · ₹{totalAmount.toFixed(2)}</>
              )}
            </button>
          </div>

          {/* Special Instructions (Directly under Order Summary) */}
          <div className="special-instructions-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
              <label htmlFor="special-instructions" className="form-label" style={{ margin: 0 }}>
                <MessageSquare size={15} /> Special Instructions
              </label>
              <span style={{ fontSize: '0.75rem', color: specialInstructions.length >= 190 ? '#ef4444' : '#888' }}>
                {specialInstructions.length}/200
              </span>
            </div>
            <textarea
              id="special-instructions"
              form="checkout-form"
              className="form-textarea"
              placeholder="e.g. Extra spicy, no onions..."
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
              rows={2}
              maxLength={200}
            />
          </div>
        </aside>
      </div>

      {/* Fixed Sticky Bottom Action Bar for Mobile */}
      <div className="checkout-mobile-bar">
        <div className="checkout-mobile-bar-inner">
          <div className="checkout-mobile-total">
            <span className="checkout-mobile-total-label">Total</span>
            <span className="checkout-mobile-total-val">₹{totalAmount.toFixed(2)}</span>
          </div>
          <button
            type="submit"
            form="checkout-form"
            id="place-order-mobile-btn"
            className="btn btn-primary checkout-mobile-btn"
            disabled={placing || (selectedOrderType === 'delivery' && (isOutOfDeliveryBoundary || !city || !city.toLowerCase().includes('coimbatore')))}
            title={selectedOrderType === 'delivery' && (isOutOfDeliveryBoundary || !city || !city.toLowerCase().includes('coimbatore')) ? 'Delivery currently available in Coimbatore city limits only' : ''}
          >
            {placing ? (
              <span className="loading-spinner" />
            ) : (
              <><CheckCircle size={17} /> Place Order</>
            )}
          </button>
        </div>
      </div>

      {/* Unified Post-Order Confirmation, Notification Gate & Invoice Modal */}
      <OrderPlacedConfirmation
        isOpen={showConfirmationModal}
        orderData={invoiceData}
        onBeforeNavigateToTracking={handleBeforeNavigateToTracking}
      />
    </main>
  );
}
