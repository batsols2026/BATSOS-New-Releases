import { variantLabel } from '../../utils/variantLabel';
import React, { useEffect, useRef, useState } from 'react';
import { Package, Plus, Trash2, X, ShoppingCart, PackagePlus, History } from 'lucide-react';
import { formatPKR } from '../../utils/formatPKR';
import { useAuth } from '../../context/AuthContext';

export default function BulkBuy() {
  const { user } = useAuth();
  const [suppliers, setSuppliers] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [items, setItems] = useState([]);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState(null);
  const [searchProduct, setSearchProduct] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchWrapperRef = useRef(null);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickAddForm, setQuickAddForm] = useState({ name: '', salePrice: '', costPrice: '' });
  const [quickAdding, setQuickAdding] = useState(false);

  // Payment type: 'full' (all credit), 'spot' (pay now full amount), 'partial' (some now, rest credit)
  const [paymentType, setPaymentType] = useState('full');
  const [partialPaymentAmount, setPartialPaymentAmount] = useState('');
  const [history, setHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);

  const loadHistory = () => {
    if (window.api?.posGetBulkPurchaseHistory) {
      window.api.posGetBulkPurchaseHistory({ limit: 30 }).then(r => r?.success && setHistory(r.data));
    }
  };

  useEffect(() => {
    if (window.api?.posGetSuppliers) window.api.posGetSuppliers().then(r => r?.success && setSuppliers(r.data));
    if (window.api?.posGetCatalog) window.api.posGetCatalog().then(r => r?.success && setCatalog(r.data));
    loadHistory();
  }, []);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (ev) => {
      if (searchWrapperRef.current && !searchWrapperRef.current.contains(ev.target)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Flatten catalog to variant-level for selection
  const allVariants = catalog.flatMap(p =>
    p.variants.map(v => ({ ...v, productName: p.name, productSku: p.sku, productId: p.id }))
  );

  const filteredVariants = allVariants.filter(v => {
    if (!searchProduct.trim()) return false;
    const q = searchProduct.toLowerCase();
    return (
      v.productName.toLowerCase().includes(q) ||
      (v.productSku ?? '').toLowerCase().includes(q) ||
      (v.barcode ?? '').toLowerCase().includes(q)
    );
  });

  const addItem = (variant) => {
    const exists = items.find(i => i.variantId === variant.id);
    if (exists) {
      setItems(items.map(i => i.variantId === variant.id ? { ...i, quantity: i.quantity + 1 } : i));
    } else {
      setItems([...items, {
        variantId: variant.id,
        productName: variant.productName,
        variantDesc: variantLabel(variant),
        quantity: 1,
        costPrice: (variant.cost_price || 0) / 100,  // DB is paisa → show as PKR
        currentStock: variant.stock,
      }]);
    }
    setSearchProduct('');
  };

  const updateItem = (variantId, field, value) => {
    setItems(items.map(i => i.variantId === variantId ? { ...i, [field]: value } : i));
  };

  const removeItem = (variantId) => {
    setItems(items.filter(i => i.variantId !== variantId));
  };

  const openQuickAdd = () => {
    setQuickAddForm({ name: searchProduct.trim(), salePrice: '', costPrice: '' });
    setShowQuickAdd(true);
    setSearchProduct('');
  };

  const handleQuickAdd = async () => {
    if (!quickAddForm.name || !quickAddForm.salePrice) {
      setToast({ type: 'error', message:'Product name and sale price are required.' });
      setTimeout(() => setToast(null), 3000);
      return;
    }
    setQuickAdding(true);
    const salePricePaisa  = Math.round(Number(quickAddForm.salePrice)  * 100);
    const costPricePaisa  = Math.round(Number(quickAddForm.costPrice || 0) * 100);
    const res = await window.api.posSaveProduct({
      userId: user?.id,
      product:  { name: quickAddForm.name, name_urdu: '', sku: null, category: '', tax_rate: 0 },
      variants: [{ size: 'Default', color: 'Default', barcode: '', cost_price: costPricePaisa, sale_price: salePricePaisa, stock_qty: 0 }],
    });
    if (res?.success) {
      // Refresh catalog and auto-add the new product to the items list
      const catalogRes = await window.api.posGetCatalog();
      if (catalogRes?.success) {
        setCatalog(catalogRes.data);
        const newProduct = catalogRes.data.find(p => p.id === res.data.productId);
        if (newProduct?.variants?.length) {
          const v = newProduct.variants[0];
          addItem({ ...v, productName: newProduct.name, productSku: newProduct.sku, productId: newProduct.id });
        }
      }
      setToast({ type: 'success', message:`"${quickAddForm.name}" created and added to purchase.` });
      setShowQuickAdd(false);
      setQuickAddForm({ name: '', salePrice: '', costPrice: '' });
    } else {
      setToast({ type: 'error', message:res?.error || 'Failed to create product.' });
    }
    setQuickAdding(false);
    setTimeout(() => setToast(null), 3000);
  };

  // costPrice is in PKR; multiply by 100 only at the DB boundary
  const totalAmountPKR = items.reduce((a, i) => a + (i.costPrice * i.quantity), 0);

  const handleSubmit = async () => {
    if (!supplierId || items.length === 0) return;

    // Validate payment amounts (spot payment auto-uses full amount, no validation needed)
    if (paymentType === 'partial') {
      const amount = Number(partialPaymentAmount || 0);
      if (!Number.isFinite(amount) || amount <= 0 || amount >= totalAmountPKR) {
        setToast({ type: 'error', message: 'Partial payment must be more than 0 and less than total' });
        setTimeout(() => setToast(null), 3000);
        return;
      }
    }

    setSubmitting(true);

    const paidAmount = paymentType === 'spot'
      ? Math.round(totalAmountPKR * 100)
      : (paymentType === 'partial' ? Math.round(Number(partialPaymentAmount || 0) * 100) : 0);

    let res;
    try {
      res = await window.api.posRecordBulkPurchase({
        supplierId: Number(supplierId),
        items: items.map(i => ({ variantId: i.variantId, quantity: i.quantity, costPrice: Math.round(i.costPrice * 100) })),
        totalAmount: Math.round(totalAmountPKR * 100),
        notes: notes || null,
        cashierId: user?.id || 1,
        paymentType,
        paidAmount,
        paymentMethod: 'cash',
      });
    } catch (err) {
      res = { success: false, error: err.message };
    } finally {
      setSubmitting(false);
    }

    if (res?.success) {
      setToast({ type: 'success', message: 'Purchase recorded! Stock updated.' });
      setItems([]);
      setNotes('');
      setSupplierId('');
      setPaymentType('full');
      setPartialPaymentAmount('');

      if (window.api?.posGetCatalog) window.api.posGetCatalog().then(r => r?.success && setCatalog(r.data));
      if (window.api?.posGetSuppliers) window.api.posGetSuppliers().then(r => r?.success && setSuppliers(r.data));
      loadHistory();
      setTimeout(() => setToast(null), 3000);
    } else {
      setToast({ type: 'error', message: res?.error || 'Failed to record purchase.' });
      setTimeout(() => setToast(null), 3000);
    }
  };

  return (
    <div className="space-y-5">
      {toast && (
        <div className={`px-4 py-3 rounded-xl text-sm font-bold border ${toast.type === 'success' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-rose-500/10 border-rose-500/20 text-rose-400'}`}>
          {toast.message}
        </div>
      )}

      <div className="flex items-center gap-2 mb-2">
        <ShoppingCart className="w-5 h-5 text-indigo-400" />
        <h2 className="text-lg font-bold text-white">Bulk Stock Purchase</h2>
      </div>
      <p className="text-xs text-slate-500 -mt-3">Purchase stock from a supplier. Inventory updates automatically.</p>

      {/* Supplier Selection */}
      <div className="bg-slate-800/30 border border-slate-700/50 rounded-2xl p-5 space-y-4">
        <div>
          <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-2 block">Select Supplier *</label>
          <select value={supplierId} onChange={e => setSupplierId(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 focus:outline-none focus:border-indigo-500 text-sm">
            <option value="">— Choose a supplier —</option>
            {suppliers.map(s => (
              <option key={s.id} value={s.id}>{s.name} {s.balance > 0 ? `(Owes: ${formatPKR(s.balance)})` : ''}</option>
            ))}
          </select>
        </div>

        {/* Product Search & Add */}
        <div className="relative" ref={searchWrapperRef}>
          <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-2 block">Add Products</label>
          <input
            type="text"
            placeholder="Click to browse or type to search..."
            value={searchProduct}
            onChange={e => setSearchProduct(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-sm text-slate-200 focus:outline-none focus:border-indigo-500"
          />
          {searchFocused && (
            <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl max-h-64 overflow-y-auto">
              {/* Header row */}
              {!searchProduct.trim() && (
                <div className="px-4 py-2 text-[10px] text-slate-500 uppercase tracking-widest font-bold border-b border-slate-800">
                  All inventory products — {allVariants.length} variants
                </div>
              )}

              {/* Variant rows — all when no query, filtered when typing */}
              {(searchProduct.trim() ? filteredVariants : allVariants).length > 0 ? (
                (searchProduct.trim() ? filteredVariants : allVariants).slice(0, 15).map(v => (
                  <button key={v.id} onClick={() => { addItem(v); setSearchFocused(false); }}
                    className="w-full text-left px-4 py-3 hover:bg-slate-800 border-b border-slate-800 last:border-none flex justify-between items-center">
                    <div>
                      <p className="text-sm font-bold text-slate-200">{v.productName}</p>
                      <p className="text-xs text-slate-500">{[variantLabel(v), v.productSku ? `SKU: ${v.productSku}` : '', `Stock: ${v.stock ?? 0}`].filter(Boolean).join(' - ')}</p>
                    </div>
                    <Plus className="w-4 h-4 text-indigo-400 shrink-0" />
                  </button>
                ))
              ) : (
                <div className="px-4 py-2 text-xs text-slate-500 italic border-b border-slate-800">No products found for "{searchProduct}"</div>
              )}

              {/* Quick-add option */}
              <button onClick={openQuickAdd}
                className="w-full text-left px-4 py-3 hover:bg-indigo-500/10 flex items-center gap-2 text-indigo-400 text-sm font-semibold sticky bottom-0 bg-slate-900 border-t border-slate-800">
                <PackagePlus className="w-4 h-4 shrink-0" />
                {searchProduct.trim() ? `Add "${searchProduct}" as a new product` : 'Create a new product'}
              </button>
            </div>
          )}
        </div>

        {/* Quick Add New Product inline form */}
        {showQuickAdd && (
          <div className="bg-indigo-500/5 border border-indigo-500/30 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between mb-1">
              <p className="text-xs font-bold text-indigo-400 uppercase tracking-widest flex items-center gap-1.5">
                <PackagePlus className="w-3.5 h-3.5" /> New Product
              </p>
              <button onClick={() => setShowQuickAdd(false)} className="text-slate-500 hover:text-white"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-1 block">Product Name *</label>
                <input type="text" value={quickAddForm.name} onChange={e => setQuickAddForm({ ...quickAddForm, name: e.target.value })}
                  placeholder="e.g. Shalwar Kameez"
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg py-2 px-3 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-1 block">Sale Price (PKR) *</label>
                  <input type="number" min="0" value={quickAddForm.salePrice} onChange={e => setQuickAddForm({ ...quickAddForm, salePrice: e.target.value })}
                    placeholder="e.g. 1500"
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg py-2 px-3 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-1 block">Cost Price (PKR)</label>
                  <input type="number" min="0" value={quickAddForm.costPrice} onChange={e => setQuickAddForm({ ...quickAddForm, costPrice: e.target.value })}
                    placeholder="e.g. 1000"
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg py-2 px-3 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
                </div>
              </div>
            </div>
            <p className="text-[10px] text-slate-500">Product will be saved to inventory as a single item. You can add options (sizes, packs, etc.) later in Inventory.</p>
            <div className="flex gap-2 pt-1">
              <button onClick={() => setShowQuickAdd(false)} className="flex-1 py-2 bg-slate-800 hover:bg-slate-700 text-slate-400 rounded-lg text-xs font-bold uppercase tracking-widest transition-all">Cancel</button>
              <button onClick={handleQuickAdd} disabled={quickAdding}
                className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg text-xs font-bold uppercase tracking-widest transition-all">
                {quickAdding ? 'Creating...' : 'Create & Add to Purchase'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Items Table */}
      {items.length > 0 && (
        <div className="bg-slate-800/30 border border-slate-700/50 rounded-2xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-700/50 flex items-center gap-2">
            <Package className="w-4 h-4 text-indigo-400" />
            <span className="text-sm font-bold text-slate-200">{items.length} item{items.length > 1 ? 's' : ''} in purchase</span>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500 uppercase tracking-widest border-b border-slate-800">
                <th className="px-5 py-3 text-left">Product</th>
                <th className="px-3 py-3 text-center w-24">Qty</th>
                <th className="px-3 py-3 text-center w-32">Cost/unit (PKR)</th>
                <th className="px-3 py-3 text-right w-28">Line Total</th>
                <th className="px-3 py-3 w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {items.map(item => (
                <tr key={item.variantId} className="hover:bg-slate-800/30">
                  <td className="px-5 py-3">
                    <p className="font-bold text-slate-200">{item.productName}</p>
                    <p className="text-xs text-slate-500">{item.variantDesc} · Current stock: {item.currentStock}</p>
                  </td>
                  <td className="px-3 py-3 text-center">
                    <input type="number" min="1" value={item.quantity} onChange={e => updateItem(item.variantId, 'quantity', Math.max(1, Number(e.target.value)))}
                      className="w-16 bg-slate-800 border border-slate-700 rounded-lg py-1.5 text-center text-white text-sm focus:outline-none focus:border-indigo-500" />
                  </td>
                  <td className="px-3 py-3 text-center">
                    <input type="number" min="0" value={item.costPrice} onChange={e => updateItem(item.variantId, 'costPrice', Number(e.target.value))}
                      className="w-24 bg-slate-800 border border-slate-700 rounded-lg py-1.5 text-center text-white text-sm focus:outline-none focus:border-indigo-500" />
                  </td>
                  <td className="px-3 py-3 text-right font-bold text-slate-200">{formatPKR(item.costPrice * item.quantity * 100)}</td>
                  <td className="px-3 py-3 text-center">
                    <button onClick={() => removeItem(item.variantId)} className="text-slate-600 hover:text-rose-400"><Trash2 className="w-4 h-4" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-5 py-4 border-t border-slate-700/50 space-y-4 bg-slate-800/30">
            <div className="flex gap-4">
              <div className="flex-1">
                <label className="text-xs text-slate-500 block mb-1">Notes (optional)</label>
                <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Invoice #, delivery date, etc."
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg py-2 px-3 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500 mb-1">Grand Total</p>
                <p className="text-2xl font-bold text-indigo-400">{formatPKR(totalAmountPKR * 100)}</p>
              </div>
            </div>

            {/* Payment Type Selector */}
            <div className="bg-slate-900/50 border border-slate-700 rounded-lg p-3">
              <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-2 block">Payment Terms *</label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'full', label: 'Full Credit (Open)', desc: 'Added to supplier balance, no expiry' },
                  { id: 'spot', label: 'Paying on Spot', desc: 'Pay full amount now' },
                  { id: 'partial', label: 'Partial', desc: 'Some now, rest credit' },
                ].map(opt => (
                  <button
                    key={opt.id}
                    onClick={() => setPaymentType(opt.id)}
                    className={`p-2 rounded-lg border text-xs font-bold text-center transition-all ${
                      paymentType === opt.id
                        ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700'
                    }`}
                  >
                    <div>{opt.label}</div>
                    <div className="text-[10px] mt-1 opacity-70">{opt.desc}</div>
                  </button>
                ))}
              </div>

              {/* Paying on Spot confirmation */}
              {paymentType === 'spot' && (
                <div className="mt-3 p-2 bg-emerald-500/5 border border-emerald-500/20 rounded-lg">
                  <div className="text-xs text-emerald-300 p-2 bg-slate-800/50 rounded">
                    ✓ Full amount {formatPKR(Math.round(totalAmountPKR * 100))} will be paid now.
                  </div>
                </div>
              )}

              {/* Partial Payment Input */}
              {paymentType === 'partial' && (
                <div className="mt-3 p-2 bg-purple-500/5 border border-purple-500/20 rounded-lg space-y-2">
                  <label className="text-xs text-purple-400 font-bold mb-1 block">Amount to Pay Now (PKR)</label>
                  <input
                    type="number"
                    min="0"
                    max={totalAmountPKR - 1}
                    value={partialPaymentAmount}
                    onChange={e => setPartialPaymentAmount(e.target.value)}
                    placeholder={`Between 1 and ${formatPKR((totalAmountPKR - 1) * 100)}`}
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg py-2 px-3 text-sm text-slate-200 focus:outline-none focus:border-purple-500"
                  />
                  {partialPaymentAmount && (
                    <div className="text-xs text-slate-400 mt-2 p-2 bg-slate-800/50 rounded">
                      <div className="flex justify-between">
                        <span>Paying Now:</span>
                        <span className="text-emerald-400 font-bold">{formatPKR(Math.round(parseInt(partialPaymentAmount) * 100))}</span>
                      </div>
                      <div className="flex justify-between text-amber-400">
                        <span>Remaining (Credit):</span>
                        <span className="font-bold">{formatPKR(Math.round((totalAmountPKR - parseInt(partialPaymentAmount || 0)) * 100))}</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="px-5 py-4 border-t border-slate-700/50 flex items-center justify-between gap-4">
            <div className="text-xs font-semibold">
              {!supplierId && (
                <span className="text-amber-500 flex items-center gap-1">
                  ⚠ Select a supplier above to record this purchase
                </span>
              )}
            </div>
            <button onClick={handleSubmit} disabled={!supplierId || items.length === 0 || submitting}
              className="px-8 py-3 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-600 disabled:text-slate-400 disabled:cursor-not-allowed text-white font-bold rounded-xl transition-all shadow-lg shadow-indigo-500/20">
              {submitting ? '⏳ Recording...' : '✓ Record Purchase & Update Stock'}
            </button>
          </div>
        </div>
      )}

      {/* Purchase History */}
      <div className="bg-slate-800/30 border border-slate-700/50 rounded-2xl overflow-hidden">
        <button
          onClick={() => setShowHistory(v => !v)}
          className="w-full px-5 py-4 flex items-center gap-2 text-left hover:bg-slate-800/30 transition-colors"
        >
          <History className="w-4 h-4 text-indigo-400" />
          <span className="text-sm font-bold text-slate-200">Purchase History</span>
          <span className="ml-auto text-xs text-slate-500">{showHistory ? 'Hide' : 'Show'}</span>
        </button>
        {showHistory && (
          history.length === 0 ? (
            <div className="px-5 py-8 text-center text-slate-500 text-sm border-t border-slate-700/50">No purchases recorded yet.</div>
          ) : (
            <div className="border-t border-slate-700/50 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-slate-500 uppercase tracking-widest border-b border-slate-800">
                    <th className="px-5 py-3 text-left">Date</th>
                    <th className="px-5 py-3 text-left">Supplier</th>
                    <th className="px-5 py-3 text-right">Total</th>
                    <th className="px-5 py-3 text-right">Paid</th>
                    <th className="px-5 py-3 text-center">Status</th>
                    <th className="px-5 py-3 text-left">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {history.map(row => {
                    const statusColor = row.payment_status === 'paid'
                      ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
                      : row.payment_status === 'partial'
                      ? 'text-amber-400 bg-amber-500/10 border-amber-500/20'
                      : 'text-rose-400 bg-rose-500/10 border-rose-500/20';
                    const statusLabel = row.payment_status === 'paid' ? 'Paid' :
                                        row.payment_status === 'partial' ? 'Partial' : 'Credit';
                    return (
                      <tr key={row.id} className="hover:bg-slate-800/20">
                        <td className="px-5 py-3 text-slate-400 text-xs whitespace-nowrap">
                          {new Date(row.created_at).toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </td>
                        <td className="px-5 py-3 font-medium text-slate-200">{row.supplier_name || '—'}</td>
                        <td className="px-5 py-3 text-right font-bold text-slate-200">{formatPKR(row.total_amount)}</td>
                        <td className="px-5 py-3 text-right text-slate-400">{row.paid_amount > 0 ? formatPKR(row.paid_amount) : '—'}</td>
                        <td className="px-5 py-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${statusColor}`}>
                            {statusLabel}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-500 max-w-[200px] truncate">{row.notes || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </div>
    </div>
  );
}
