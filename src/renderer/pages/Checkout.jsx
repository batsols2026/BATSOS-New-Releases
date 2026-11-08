import React, { useState, useEffect, useCallback } from 'react';
import ProductGrid from '../components/checkout/ProductGrid';
import CartSidebar from '../components/checkout/CartSidebar';
import { useAuth } from '../context/AuthContext';
import Toast from '../components/Toast';
import { formatPKR } from '../utils/formatPKR';
import { X, Clock, ChevronDown, ChevronUp } from 'lucide-react';
import ReceiptModal from '../components/reports/ReceiptModal';

export default function Checkout() {
  const { user } = useAuth();
  const [cart, setCart] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [heldOrders, setHeldOrders] = useState([]);
  const [showHeld, setShowHeld] = useState(false);
  const [toast, setToast] = useState(null);
  const [completedSaleId, setCompletedSaleId] = useState(null);
  const [pendingRetrieve, setPendingRetrieve] = useState(null);

  // Load catalog on mount
  useEffect(() => {
    async function load() {
      if (window.api?.posGetCatalog) {
        const res = await window.api.posGetCatalog();
        if (res.success) setCatalog(res.data);
      }
      setLoading(false);
    }
    load();
  }, []);

  const refreshCatalog = useCallback(async () => {
    if (window.api?.posGetCatalog) {
      const res = await window.api.posGetCatalog();
      if (res.success) setCatalog(res.data);
    }
  }, []);

  const handleAddToCart = (product, variant) => {
    setCart(prev => {
      const existing = prev.find(item => item.variant_id === variant.id);
      const currentQty = existing ? existing.quantity : 0;
      if (currentQty >= variant.stock) {
        setToast({ type: 'error', message: `Only ${variant.stock} units available for ${variant.size}/${variant.color}` });
        return prev;
      }
      if (existing) {
        return prev.map(item =>
          item.variant_id === variant.id ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      // Suppress "Default / Default" label for no-variant products
      const isDefault = variant.size === 'Default' && variant.color === 'Default';
      return [...prev, {
        product_id: product.id,
        variant_id: variant.id,
        product_name: product.name,
        variant_desc: isDefault ? '' : `${variant.size} / ${variant.color}`,
        price: variant.price,
        cost_price: variant.cost_price,
        tax_rate: product.tax_rate,
        quantity: 1,
        max_stock: variant.stock,
      }];
    });
  };

  const handleUpdateQuantity = (variantId, newQty) => {
    if (newQty < 1) { handleRemoveFromCart(variantId); return; }
    const item = cart.find(i => i.variant_id === variantId);
    if (item && newQty > item.max_stock) {
      setToast({ type: 'error', message: `Only ${item.max_stock} units in stock` });
      return;
    }
    setCart(prev => prev.map(i => i.variant_id === variantId ? { ...i, quantity: newQty } : i));
  };

  const handleRemoveFromCart = (variantId) => {
    setCart(prev => prev.filter(item => item.variant_id !== variantId));
  };

  const handleClearCart = () => {
    setCart([]);
    refreshCatalog();
  };

  // ── Hold / Park current order ──
  const handleHoldOrder = () => {
    if (cart.length === 0) return;
    const newHeld = {
      id: Date.now(),
      items: [...cart],
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      total: cart.reduce((acc, item) => acc + item.price * item.quantity, 0),
    };
    setHeldOrders(prev => [...prev, newHeld]);
    setCart([]);
    setToast({ type: 'info', message: `Order #${heldOrders.length + 1} held — tap 📋 to retrieve` });
  };

  const handleRetrieveOrder = (order) => {
    if (cart.length > 0 && pendingRetrieve?.id !== order.id) {
      setPendingRetrieve(order);
      setToast({ type: 'info', message: 'Cart has items — tap again to replace with held order.' });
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
    if (saleId) {
      setCompletedSaleId(saleId);
    }
  };

  return (
    <div className="flex h-full w-full bg-slate-900 overflow-hidden font-sans relative">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      {/* Product Grid */}
      <div className="flex-1 overflow-hidden relative">
        <ProductGrid onAddToCart={handleAddToCart} catalog={catalog} loading={loading} />
      </div>

      {/* Cart Sidebar */}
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

      {/* ── Held Orders Compact Dropdown ── */}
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

      <style>{`
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>

      {/* Receipt Modal for newly completed sale */}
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
    </div>
  );
}
