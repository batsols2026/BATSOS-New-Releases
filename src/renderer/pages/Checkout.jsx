import React, { useState, useEffect, useCallback } from 'react';
import ProductGrid from '../components/checkout/ProductGrid';
import CartSidebar from '../components/checkout/CartSidebar';
import { useAuth } from '../context/AuthContext';
import Toast from '../components/Toast';
import { formatPKR, formatQty } from '../utils/formatPKR';
import { variantLabel } from '../utils/variantLabel';
import { X, Clock, ChevronDown, ChevronUp, Undo2, Lock, Unlock } from 'lucide-react';
import ReceiptModal from '../components/reports/ReceiptModal';
import ReturnModal from '../components/reports/ReturnModal';
import ShiftModal from '../components/ShiftModal';

const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export default function Checkout() {
  const { user, can } = useAuth();
  const [cart, setCart] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [heldOrders, setHeldOrders] = useState([]);
  const [showHeld, setShowHeld] = useState(false);
  const [toast, setToast] = useState(null);
  const [completedSaleId, setCompletedSaleId] = useState(null);
  const [pendingRetrieve, setPendingRetrieve] = useState(null);
  const [showReturn, setShowReturn] = useState(false);
  const [shiftInfo, setShiftInfo] = useState({ requireShift: false, current: null });
  const [shiftModal, setShiftModal] = useState(null); // 'open' | 'close' | null

  const refreshCatalog = useCallback(async () => {
    if (window.api?.posGetCatalog) {
      const res = await window.api.posGetCatalog();
      if (res.success) setCatalog(res.data);
    }
  }, []);

  const refreshShift = useCallback(async () => {
    if (!user || !window.api?.shiftGetCurrent) return;
    const res = await window.api.shiftGetCurrent({ userId: user.id });
    if (res?.success) setShiftInfo(res.data);
  }, [user]);

  useEffect(() => {
    (async () => {
      await refreshCatalog();
      setLoading(false);
    })();
    refreshShift();
  }, [refreshCatalog, refreshShift]);

  const handleAddToCart = (product, variant) => {
    setCart(prev => {
      const existing = prev.find(item => item.variant_id === variant.id);
      const currentQty = existing ? existing.quantity : 0;
      const step = 1;
      if (round3(currentQty + step) > variant.stock) {
        setToast({ type: 'error', message: `Only ${formatQty(variant.stock)} available for ${product.name}${variantLabel(variant) ? ` (${variantLabel(variant)})` : ''}` });
        return prev;
      }
      if (existing) {
        return prev.map(item =>
          item.variant_id === variant.id ? { ...item, quantity: round3(item.quantity + step) } : item
        );
      }
      return [...prev, {
        product_id: product.id,
        variant_id: variant.id,
        product_name: product.name,
        variant_desc: variantLabel(variant),
        price: variant.price,
        cost_price: variant.cost_price,
        unit: product.unit || 'pcs',
        allow_decimal: !!product.allow_decimal,
        quantity: 1,
        max_stock: variant.stock,
      }];
    });
  };

  const handleUpdateQuantity = (variantId, newQty) => {
    const qty = round3(newQty);
    if (qty <= 0) { handleRemoveFromCart(variantId); return; }
    const item = cart.find(i => i.variant_id === variantId);
    if (item && qty > item.max_stock) {
      setToast({ type: 'error', message: `Only ${formatQty(item.max_stock)} in stock` });
      return;
    }
    setCart(prev => prev.map(i => i.variant_id === variantId ? { ...i, quantity: qty } : i));
  };

  const handleRemoveFromCart = (variantId) => {
    setCart(prev => prev.filter(item => item.variant_id !== variantId));
  };

  const handleClearCart = () => {
    setCart([]);
    refreshCatalog();
  };

  const handleHoldOrder = () => {
    if (cart.length === 0) return;
    const newHeld = {
      id: Date.now(),
      items: [...cart],
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      total: cart.reduce((acc, item) => acc + Math.round(item.price * item.quantity), 0),
    };
    setHeldOrders(prev => [...prev, newHeld]);
    setCart([]);
    setToast({ type: 'info', message: `Order #${heldOrders.length + 1} held - open "held orders" to retrieve it` });
  };

  const handleRetrieveOrder = (order) => {
    if (cart.length > 0 && pendingRetrieve?.id !== order.id) {
      setPendingRetrieve(order);
      setToast({ type: 'info', message: 'Cart has items - tap again to replace with held order.' });
      setTimeout(() => setPendingRetrieve(null), 4000);
      return;
    }
    setPendingRetrieve(null);
    setCart(order.items);
    setHeldOrders(prev => prev.filter(o => o.id !== order.id));
    setShowHeld(false);
    setToast({ type: 'success', message: 'Held order restored to cart.' });
  };

  const handleDeleteHeldOrder = (orderId) => {
    setHeldOrders(prev => prev.filter(o => o.id !== orderId));
  };

  const handleSaleComplete = (saleId) => {
    refreshCatalog();
    refreshShift();
    if (saleId) setCompletedSaleId(saleId);
  };

  const shiftOpen = !!shiftInfo.current;
  const blockedByShift = shiftInfo.requireShift && !shiftOpen;

  const toolbar = (
    <>
      {can('refund') && (
        <button onClick={() => setShowReturn(true)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border bg-slate-800 border-slate-700 text-amber-300 hover:text-amber-200">
          <Undo2 className="w-3.5 h-3.5" /> Return
        </button>
      )}
      <button onClick={() => setShiftModal(shiftOpen ? 'close' : 'open')}
        title={shiftOpen ? 'Close your shift and count the drawer' : 'Open a shift with a starting cash float'}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border ${shiftOpen ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300' : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'}`}>
        {shiftOpen ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
        {shiftOpen ? 'Close Shift' : 'Open Shift'}
      </button>
    </>
  );

  return (
    <div className="flex h-full w-full bg-slate-900 overflow-hidden font-sans relative">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      <div className="flex-1 min-w-0 overflow-hidden relative">
        <ProductGrid onAddToCart={handleAddToCart} catalog={catalog} loading={loading} toolbar={toolbar} />
        {blockedByShift && (
          <div className="absolute inset-0 z-20 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-6">
            <div className="bg-slate-800 border border-slate-700 rounded-2xl p-6 max-w-sm text-center space-y-4">
              <Clock className="w-10 h-10 text-indigo-400 mx-auto" />
              <p className="text-white font-bold text-lg">Open a shift to start selling</p>
              <p className="text-slate-400 text-sm">Your store requires each user to open a shift with a starting cash float.</p>
              <button onClick={() => setShiftModal('open')} className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold">Open Shift</button>
            </div>
          </div>
        )}
      </div>

      <CartSidebar
        cart={cart}
        updateQuantity={handleUpdateQuantity}
        removeFromCart={handleRemoveFromCart}
        clearCart={handleClearCart}
        cashierId={user?.id}
        onHoldOrder={handleHoldOrder}
        heldCount={heldOrders.length}
        onSaleComplete={handleSaleComplete}
      />

      {heldOrders.length > 0 && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[100]">
          <div className="relative">
            <button
              onClick={() => setShowHeld(v => !v)}
              className="flex items-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-900 pl-3 pr-4 py-1.5 rounded-full text-xs font-bold shadow-lg transition-all border border-amber-400/50"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{heldOrders.length} held order{heldOrders.length > 1 ? 's' : ''}</span>
              {showHeld ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>

            {showHeld && (
              <div className="absolute top-full left-1/2 -translate-x-1/2 mt-2 w-72 bg-slate-800 border border-amber-500/30 rounded-2xl shadow-2xl overflow-hidden animate-in slide-in-from-top-2 duration-150">
                <div className="px-4 py-2.5 border-b border-slate-700 flex items-center justify-between">
                  <p className="text-[10px] font-bold text-amber-500 uppercase tracking-widest">Held Orders</p>
                  <button onClick={() => setShowHeld(false)} className="text-slate-500 hover:text-white"><X className="w-3.5 h-3.5" /></button>
                </div>
                <div className="divide-y divide-slate-700/50 max-h-72 overflow-y-auto">
                  {heldOrders.map((order, idx) => (
                    <div key={order.id} className="flex items-center gap-3 px-4 py-3 hover:bg-slate-700/50 transition-colors group">
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-white">Order #{idx + 1}
                          <span className="ml-2 text-[10px] font-normal text-slate-500">{order.time}</span>
                        </p>
                        <p className="text-[10px] text-slate-500 truncate">{order.items.map(i => i.product_name).join(', ')}</p>
                      </div>
                      <span className="text-xs font-bold text-amber-400 shrink-0">{formatPKR(order.total)}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button onClick={() => handleRetrieveOrder(order)}
                          className="text-[10px] font-bold bg-amber-500 hover:bg-amber-400 text-slate-900 px-2.5 py-1 rounded-lg transition-all">
                          Get
                        </button>
                        <button onClick={() => handleDeleteHeldOrder(order.id)}
                          className="text-slate-600 hover:text-red-400 p-1 opacity-0 group-hover:opacity-100 transition-all">
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {completedSaleId && (
        <ReceiptModal
          saleId={completedSaleId}
          autoPrint={true}
          onClose={() => setCompletedSaleId(null)}
          toast={{
            success: (msg) => setToast({ type: 'success', message: msg }),
            error: (msg) => setToast({ type: 'error', message: msg })
          }}
        />
      )}

      {showReturn && (
        <ReturnModal
          onClose={() => setShowReturn(false)}
          onDone={() => { refreshCatalog(); refreshShift(); }}
        />
      )}

      {shiftModal && (
        <ShiftModal
          mode={shiftModal}
          summary={shiftInfo.current}
          onClose={() => { setShiftModal(null); refreshShift(); }}
          onChanged={() => refreshShift()}
        />
      )}
    </div>
  );
}
