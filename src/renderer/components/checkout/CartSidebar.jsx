import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  ShoppingCart, Trash2, Plus, Minus, CreditCard,
  Banknote, BookOpen, X, Tag, ChevronDown, ChevronUp, User, Search, ShieldCheck
} from 'lucide-react';
import Toast from '../Toast';
import { formatPKR, formatQty, getCurrencySymbol } from '../../utils/formatPKR';
import { useAuth } from '../../context/AuthContext';

export default function CartSidebar({
  cart, updateQuantity, removeFromCart, clearCart,
  cashierId, onHoldOrder, heldCount, onSaleComplete
}) {
  const { can } = useAuth();
  const canDiscount = can('discount');
  const canCredit = can('credit_sale');
  const currencySymbol = getCurrencySymbol();
  const [taxLabel, setTaxLabel] = useState('Tax');
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [processing, setProcessing]       = useState(false);
  const [toast, setToast]                 = useState(null);

  // Discount state
  const [discountType,  setDiscountType]  = useState('percent'); // 'percent' | 'fixed'
  const [discountValue, setDiscountValue] = useState('');
  const [showDiscount,  setShowDiscount]  = useState(false);

  // Cash-received state
  const [cashReceived,    setCashReceived]    = useState('');
  const [showCashPanel,   setShowCashPanel]   = useState(false);

  // Partial payment state
  const [partialCashAmount, setPartialCashAmount] = useState('');
  const [partialCardAmount, setPartialCardAmount] = useState('');

  // Tax state (stored as percentage, e.g. 17)
  const [taxRate, setTaxRate] = useState(0);
  const [storeTaxRates, setStoreTaxRates] = useState({ cash: 0, card: 17 });
  const [allowCredit, setAllowCredit] = useState(true);
  const [allowPartialPayments, setAllowPartialPayments] = useState(true);

  // Khata Customer state
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [showNewCustomer, setShowNewCustomer] = useState(false);
  const [newCustForm, setNewCustForm] = useState({ name: '', phone: '' });

  // ── Calculations (memoized for performance) ──
  const { rawSubtotal, totalQty } = useMemo(() => ({
    rawSubtotal: cart.reduce((s, i) => s + Math.round(i.price * i.quantity), 0),
    totalQty:    cart.length
  }), [cart]);

  const discountPaisa = useMemo(() => {
    if (!canDiscount) return 0;
    if (!discountValue || isNaN(Number(discountValue)) || Number(discountValue) <= 0) return 0;
    if (discountType === 'percent') {
      return Math.round(rawSubtotal * Math.min(Number(discountValue), 100) / 100);
    }
    return Math.min(Math.round(Number(discountValue) * 100), rawSubtotal);
  }, [discountValue, discountType, rawSubtotal, canDiscount]);

  const { actualSubtotal, taxAmount, total } = useMemo(() => {
    const sub = rawSubtotal - discountPaisa;
    const tax = Math.round(sub * (Number(taxRate) || 0) / 100);
    return {
      actualSubtotal: sub,
      taxAmount:      tax,
      total:          sub + tax
    };
  }, [rawSubtotal, discountPaisa, taxRate]);

  const { cashReceivedPaisa, changePaisa, shortfall } = useMemo(() => {
    const cp = cashReceived ? Math.round(Number(cashReceived) * 100) : 0;
    return {
      cashReceivedPaisa: cp,
      changePaisa:       Math.max(0, cp - total),
      shortfall:         cashReceived && cp < total ? total - cp : 0
    };
  }, [cashReceived, total]);

  const { partialCashPaisa, partialCardPaisa, partialPaidTotal } = useMemo(() => {
    const cash = partialCashAmount ? Math.round(Number(partialCashAmount) * 100) : 0;
    const card = partialCardAmount ? Math.round(Number(partialCardAmount) * 100) : 0;
    return { partialCashPaisa: cash, partialCardPaisa: card, partialPaidTotal: cash + card };
  }, [partialCashAmount, partialCardAmount]);

  // Load store tax rates and credit setting on mount
  useEffect(() => {
    window.api?.getStoreSettings?.().then(s => {
      if (s) {
        const rates = { cash: s.cash_tax_rate ?? 0, card: s.card_tax_rate ?? 0 };
        setStoreTaxRates(rates);
        setTaxRate(rates.cash);
        setAllowCredit(s.allow_credit !== 0);
        setAllowPartialPayments(s.allow_partial_payments !== 0);
        setTaxLabel(s.tax_label || 'Tax');
      }
    });
  }, []);

  // Auto-update tax rate when payment method changes
  useEffect(() => {
    if (paymentMethod === 'card') setTaxRate(storeTaxRates.card);
    else setTaxRate(storeTaxRates.cash);
  }, [paymentMethod, storeTaxRates]);

  const resetAfterSale = useCallback(() => {
    setDiscountValue(''); setShowDiscount(false);
    setCashReceived('');  setShowCashPanel(false);
  }, []);

  // ── Process Sale ──
  const handleProcessSale = useCallback(async () => {
    if (cart.length === 0 || processing) return;

    // Validate number inputs
    if (isNaN(total) || total < 0) {
      setToast({ type: 'error', message: 'Invalid total calculation.' });
      return;
    }

    if (paymentMethod === 'cash' && cashReceived && isNaN(Number(cashReceived))) {
      setToast({ type: 'error', message: 'Invalid cash received amount.' });
      return;
    }

    if (paymentMethod === 'cash' && cashReceived && cashReceivedPaisa < total) {
      setToast({ type: 'error', message: `Customer is short by ${formatPKR(shortfall)}` });
      return;
    }

    if (paymentMethod === 'khata' && !selectedCustomer) {
      setToast({ type: 'error', message: 'You must select a customer for Khata payments.' });
      return;
    }

    if (paymentMethod === 'partial') {
      if (partialPaidTotal === 0) {
        setToast({ type: 'error', message: 'Please enter an amount to pay.' });
        return;
      }
      if (partialPaidTotal > total) {
        setToast({ type: 'error', message: `Cannot pay more than total (${formatPKR(total)})` });
        return;
      }
      if (!selectedCustomer) {
        setToast({ type: 'error', message: 'You must select a customer for partial payments.' });
        return;
      }
    }

    if (!window.api?.posSubmitSale) {
      setToast({ type: 'error', message: 'Backend unreachable. Is Electron running?' });
      return;
    }

    setProcessing(true);

    try {
      let res;

      if (paymentMethod === 'partial') {
        // Handle partial payment
        const cashAmt = partialCashPaisa;
        const cardAmt = partialCardPaisa;
        const creditAmt = Math.max(0, total - partialPaidTotal);

        const payload = {
          cart,
          cashAmount: cashAmt,
          cardAmount: cardAmt,
          creditAmount: creditAmt,
          customerId: selectedCustomer.id,
          taxRate: Number(taxRate),
          discount: discountPaisa,
          subtotal: rawSubtotal,
          totalAmount: total,
          cashierId: cashierId ?? 1,
        };

        res = await window.api.posRecordPartialSale(payload);

        if (res.success) {
          const breakdown = `Cash: ${formatPKR(cashAmt)} | Card: ${formatPKR(cardAmt)} | Credit: ${formatPKR(creditAmt)}`;
          setToast({ type: 'success', message: `✅ Sale recorded! ${breakdown}` });
        }
      } else {
        // Handle full payment (cash/card/credit)
        const payload = {
          cart,
          subtotal:       rawSubtotal,
          taxAmount,
          taxRate:        Number(taxRate),
          discount:       discountPaisa,
          total,
          paymentMethod,
          amountTendered: paymentMethod === 'cash' && cashReceivedPaisa ? cashReceivedPaisa : total,
          changeGiven:    paymentMethod === 'cash' ? changePaisa : 0,
          cashierId:      cashierId ?? 1,
          customerId:     selectedCustomer?.id || null,
        };

        res = await window.api.posSubmitSale(payload);

        if (res.success) {
          const changeMsg = paymentMethod === 'cash' && changePaisa > 0
            ? ` | Change: ${formatPKR(changePaisa)}`
            : '';
          setToast({ type: 'success', message: `✅ Sale done! ${res.data.invoiceNumber}${changeMsg}` });
        }
      }

      if (res?.success) {
        clearCart();
        resetAfterSale();
        setPartialCashAmount('');
        setPartialCardAmount('');
        onSaleComplete?.(res.data?.saleId);
      } else {
        setToast({ type: 'error', message: `Sale failed: ${res?.error}` });
      }
    } catch (err) {
      setToast({ type: 'error', message: `Unexpected error: ${err.message}` });
    } finally {
      setProcessing(false);
    }
  }, [cart, processing, total, paymentMethod, cashReceived, cashReceivedPaisa, shortfall, selectedCustomer, cashierId, rawSubtotal, taxAmount, taxRate, discountPaisa, changePaisa, partialCashPaisa, partialCardPaisa, partialPaidTotal, clearCart, resetAfterSale, onSaleComplete]);

  // Customer Search
  useEffect(() => {
    if (paymentMethod !== 'khata' && paymentMethod !== 'partial') return;
    const search = async () => {
      if (window.api?.posSearchCustomers) {
        const res = await window.api.posSearchCustomers(customerSearch);
        if (res?.success) setCustomerResults(res.data);
      }
    };
    const timeoutId = setTimeout(search, 300);
    return () => clearTimeout(timeoutId);
  }, [customerSearch, paymentMethod]);

  const handleCreateCustomer = async () => {
    if (!newCustForm.name) return setToast({ type: 'error', message: 'Customer name is required' });
    const res = await window.api.posCreateCustomer(newCustForm);
    if (res.success) {
      setSelectedCustomer(res.data);
      setShowNewCustomer(false);
      setToast({ type: 'success', message: 'Customer created!' });
    } else {
      setToast({ type: 'error', message: res.error });
    }
  };

  // Use a ref for handleProcessSale to avoid re-adding event listener on every state change
  const processSaleRef = useRef(handleProcessSale);
  useEffect(() => {
    processSaleRef.current = handleProcessSale;
  }, [handleProcessSale]);

  // F10 shortcut - Only add/remove listener once or when cart length changes from 0
  useEffect(() => {
    const handler = (e) => {
      if (e.key === 'F10') {
        e.preventDefault();
        processSaleRef.current();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  const payButtons = [
    { id: 'cash',  label: 'Cash',   Icon: Banknote,   active: 'bg-emerald-500/10 border-emerald-500/50 text-emerald-400' },
    { id: 'card',  label: 'Card',   Icon: CreditCard, active: 'bg-blue-500/10 border-blue-500/50 text-blue-400' },
    ...(allowPartialPayments && canCredit ? [{ id: 'partial', label: 'Split', Icon: Tag, active: 'bg-purple-500/10 border-purple-500/50 text-purple-400' }] : []),
    ...(allowCredit && canCredit ? [{ id: 'khata', label: 'Credit', Icon: BookOpen, active: 'bg-amber-500/10 border-amber-500/50 text-amber-400' }] : []),
  ];

  return (
    <div className="flex flex-col h-full min-h-0 bg-slate-900 w-72 xl:w-80 2xl:w-96 shrink-0 relative shadow-2xl z-10 border-l border-slate-700/50">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}

      {/* ── Header ── */}
      <div className="p-4 border-b border-slate-800 flex flex-col gap-3 bg-slate-800/80 backdrop-blur-md sticky top-0 shrink-0">
        <div className="flex justify-between items-center">
          <div className="flex items-center text-slate-100">
            <ShoppingCart className="w-5 h-5 mr-2 text-indigo-400" />
            <h2 className="text-lg font-bold">Current Order</h2>
          </div>
          <button
            onClick={clearCart}
            disabled={cart.length === 0}
            className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-400/10 rounded-md transition-all disabled:opacity-0"
            title="Clear Cart"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
        
        <div className="flex items-center justify-between">
          {onHoldOrder && (
            <button
              onClick={onHoldOrder}
              disabled={cart.length === 0}
              className="text-[10px] px-3 py-1.5 bg-amber-500/10 border border-amber-500/30 text-amber-400 rounded-md font-bold hover:bg-amber-500/20 disabled:opacity-30 transition-all flex items-center gap-2"
            >
              HOLD {heldCount > 0 ? `(${heldCount})` : ''}
            </button>
          )}
          <div className="text-[10px] uppercase tracking-widest border border-slate-700 bg-slate-900/50 text-slate-400 px-3 py-1.5 rounded-md font-bold">
            {totalQty} {totalQty === 1 ? 'item' : 'items'}
          </div>
        </div>
      </div>

      {/* ── Cart Items ── */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {cart.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-500 space-y-4 pt-10">
            <div className="w-16 h-16 rounded-full border-2 border-dashed border-slate-700 bg-slate-800/50 flex items-center justify-center">
              <ShoppingCart className="w-6 h-6 text-slate-600" />
            </div>
            <p className="text-sm font-medium">Cart is empty</p>
            <p className="text-xs text-slate-600">Scan a barcode or select a product</p>
          </div>
        ) : (
          cart.map(item => (
            <div key={item.variant_id} className="bg-slate-800 rounded-lg p-3 flex flex-col shadow-md border border-slate-700">
              <div className="flex justify-between items-start mb-2">
                <div className="flex-1 pr-2">
                  <h4 className="text-sm font-medium text-slate-200 line-clamp-1">{item.product_name}</h4>
                  <p className="text-xs text-slate-400 mt-0.5 font-medium">{item.variant_desc}</p>
                </div>
                <button
                  onClick={() => removeFromCart(item.variant_id)}
                  className="text-slate-500 hover:text-red-400 p-1.5 bg-slate-900 rounded-md border border-slate-700 hover:border-red-500/30 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex justify-between items-center mt-2 pt-3 border-t border-slate-700/50">
                <div className="flex items-center space-x-1 bg-slate-900 rounded-md p-0.5 border border-slate-700">
                  <button onClick={() => updateQuantity(item.variant_id, item.quantity - 1)} className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors">
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="number"
                    min="0"
                    step={item.allow_decimal ? '0.001' : '1'}
                    value={item.quantity}
                    onChange={e => {
                      const raw = e.target.value;
                      if (raw === '') return;
                      const n = item.allow_decimal ? Math.round(Number(raw) * 1000) / 1000 : Math.floor(Number(raw));
                      if (Number.isFinite(n)) updateQuantity(item.variant_id, n);
                    }}
                    className="w-12 bg-transparent text-sm font-medium text-slate-100 text-center focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <button onClick={() => updateQuantity(item.variant_id, item.quantity + 1)} className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition-colors">
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
                <div className="text-right">
                  <div className="text-sm font-bold text-indigo-300">{formatPKR(Math.round(item.price * item.quantity))}</div>
                  <div className="text-[10px] text-slate-500 font-medium">{formatQty(item.quantity)}{item.unit && item.unit !== 'pcs' ? ` ${item.unit}` : ''} x {formatPKR(item.price)}</div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* ── Payment Panel ── */}
      <div className="bg-slate-800/80 border-t border-slate-700 p-4 shrink-0 backdrop-blur-md space-y-4 overflow-y-auto max-h-[58vh]">

        {/* Step 1 — How is the customer paying? */}
        <div>
          <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold mb-2">Step 1 · Payment Method</p>
          <div className="flex space-x-2">
            {payButtons.map(({ id, label, Icon, active }) => (
              <button
                key={id}
                onClick={() => {
                  setPaymentMethod(id);
                  if (id !== 'cash') { setShowCashPanel(false); setCashReceived(''); }
                }}
                className={`flex-1 flex items-center justify-center py-2 rounded-lg text-xs font-bold border transition-all ${paymentMethod === id ? active : 'bg-slate-900/80 border-slate-700 text-slate-400 hover:bg-slate-800'}`}
              >
                <Icon className="w-3.5 h-3.5 mr-1.5" /> {label}
              </button>
            ))}
          </div>
        </div>

        {/* Partial Payment Input */}
        {paymentMethod === 'partial' && (
          <div className="border border-dashed border-purple-700 rounded-xl p-3 bg-purple-500/5">
            <p className="text-[10px] text-purple-400 uppercase tracking-widest font-bold mb-3">Partial Payment Breakdown</p>
            <div className="space-y-2">
              <div className="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2">
                <Banknote className="w-4 h-4 text-emerald-500" />
                <input
                  type="number"
                  min="0"
                  value={partialCashAmount}
                  onChange={e => setPartialCashAmount(e.target.value)}
                  placeholder="Cash amount"
                  className="flex-1 bg-transparent text-sm text-slate-200 focus:outline-none placeholder:text-slate-600"
                />
              </div>
              <div className="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2">
                <CreditCard className="w-4 h-4 text-blue-500" />
                <input
                  type="number"
                  min="0"
                  value={partialCardAmount}
                  onChange={e => setPartialCardAmount(e.target.value)}
                  placeholder="Card amount"
                  className="flex-1 bg-transparent text-sm text-slate-200 focus:outline-none placeholder:text-slate-600"
                />
              </div>
              <div className="bg-slate-900/50 border border-slate-700/50 rounded-lg px-3 py-2 text-xs text-slate-400">
                <div className="flex justify-between mb-1">
                  <span>Total Bill:</span>
                  <span className="text-slate-200 font-bold">{formatPKR(total)}</span>
                </div>
                <div className="flex justify-between mb-1">
                  <span>To Pay Now:</span>
                  <span className="text-slate-200 font-bold">{formatPKR(Math.max(0, partialPaidTotal))}</span>
                </div>
                <div className="flex justify-between pt-1 border-t border-slate-700">
                  <span className="text-amber-400">Remaining (Credit):</span>
                  <span className={`font-bold ${Math.max(0, total - partialPaidTotal) > 0 ? 'text-amber-400' : 'text-emerald-400'}`}>
                    {formatPKR(Math.max(0, total - partialPaidTotal))}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Step 2 — Discount (optional) */}
        {canDiscount && <div className="border border-dashed border-slate-700 rounded-xl p-3">
          <div className="flex items-center justify-between text-xs font-bold text-slate-400 mb-3">
            <span className="flex items-center gap-2">
              <Tag className="w-3.5 h-3.5 text-indigo-400" />
              <span>Step 2 · Discount</span>
            </span>
          </div>

          <div className="space-y-3">
            {/* Type selector */}
            <div className="flex gap-2">
              <button
                onClick={() => setDiscountType('percent')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-all ${discountType === 'percent' ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300' : 'bg-slate-900 border-slate-700 text-slate-400 hover:bg-slate-800'}`}
              >
                % Percentage
              </button>
              <button
                onClick={() => setDiscountType('fixed')}
                className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition-all ${discountType === 'fixed' ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300' : 'bg-slate-900 border-slate-700 text-slate-400 hover:bg-slate-800'}`}
              >
                {currencySymbol} Fixed
              </button>
            </div>

            <div className="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2">
              <input
                type="number"
                min="0"
                max={discountType === 'percent' ? 100 : undefined}
                value={discountValue}
                onChange={e => setDiscountValue(e.target.value)}
                placeholder={discountType === 'percent' ? 'e.g. 10 (10% off)' : 'Amount off'}
                className="flex-1 bg-transparent text-sm text-slate-200 focus:outline-none placeholder:text-slate-600"
              />
              <span className="text-slate-500 text-xs font-bold shrink-0">
                {discountType === 'percent' ? '%' : currencySymbol}
              </span>
            </div>
          </div>
        </div>}

        {/* Step 3 — Cash received (only for cash payments) */}
        {paymentMethod === 'cash' && cart.length > 0 && (
          <div className="border border-dashed border-slate-700 rounded-xl p-3">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-400 mb-3">
              <Banknote className="w-3.5 h-3.5" />
              <span>Step 3 · Cash Received from Customer</span>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2 bg-slate-900 border border-slate-700 rounded-lg px-3 py-2">
                <span className="text-slate-500 text-xs font-bold shrink-0">{currencySymbol}</span>
                <input
                  type="number"
                  min="0"
                  value={cashReceived}
                  onChange={e => setCashReceived(e.target.value)}
                  placeholder={(total / 100).toFixed(0)}
                  className="flex-1 bg-transparent text-sm text-slate-200 focus:outline-none font-mono placeholder:text-slate-600 placeholder:font-sans"
                />
                {cashReceived && (
                  <button onClick={() => setCashReceived('')} className="text-slate-600 hover:text-red-400 transition-colors">
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Quick amount buttons */}
              <div className="grid grid-cols-4 gap-1.5">
                {[500, 1000, 2000, 5000].map(amt => (
                  <button
                    key={amt}
                    onClick={() => setCashReceived(String(amt))}
                    className="py-1.5 text-[11px] font-bold bg-slate-900 border border-slate-700 rounded-lg text-slate-300 hover:bg-emerald-500/20 hover:border-emerald-500/30 hover:text-emerald-400 transition-all"
                  >
                    {amt >= 1000 ? `${amt / 1000}K` : amt}
                  </button>
                ))}
              </div>

              {/* Result */}
              {cashReceived && cashReceivedPaisa >= total && (
                <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2 flex justify-between items-center">
                  <span className="text-xs font-bold text-emerald-400">💰 Return Change:</span>
                  <span className="text-base font-bold text-emerald-300">{formatPKR(changePaisa)}</span>
                </div>
              )}
              {cashReceived && shortfall > 0 && (
                <div className="bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 flex justify-between items-center">
                  <span className="text-xs font-bold text-red-400">⚠ Still needs:</span>
                  <span className="text-base font-bold text-red-300">{formatPKR(shortfall)}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 3 — Khata / Partial Customer */}
        {(paymentMethod === 'khata' || paymentMethod === 'partial') && cart.length > 0 && (
          <div className="border border-dashed border-amber-500/40 rounded-xl p-3 bg-amber-500/5 transition-all">
            <p className="flex items-center gap-2 text-xs font-bold text-amber-400 mb-3">
              <User className="w-3.5 h-3.5" /> Step 3 · {paymentMethod === 'partial' ? 'Select Customer (for remaining credit)' : 'Select Credit Customer'}
            </p>
            
            {selectedCustomer ? (
              <div className="bg-slate-900 border border-amber-500/30 rounded-lg p-2.5 flex justify-between items-center">
                <div>
                  <p className="text-sm font-bold text-slate-200">{selectedCustomer.name}</p>
                  <p className="text-[10px] text-slate-500">{selectedCustomer.phone || 'No phone'}</p>
                </div>
                <button onClick={() => setSelectedCustomer(null)} className="p-1.5 hover:bg-slate-800 rounded-md text-slate-400 hover:text-red-400 transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : showNewCustomer ? (
              <div className="space-y-2">
                <input
                  type="text"
                  placeholder="Customer Name"
                  value={newCustForm.name}
                  onChange={e => setNewCustForm(f => ({ ...f, name: e.target.value }))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 focus:border-amber-500 outline-none"
                />
                <input
                  type="text"
                  placeholder="Phone Number"
                  value={newCustForm.phone}
                  onChange={e => setNewCustForm(f => ({ ...f, phone: e.target.value }))}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 focus:border-amber-500 outline-none"
                />
                <div className="flex gap-2 mt-2">
                  <button onClick={handleCreateCustomer} className="flex-1 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-900 font-bold rounded-lg text-xs transition-colors">Save</button>
                  <button onClick={() => setShowNewCustomer(false)} className="flex-1 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-lg text-xs transition-colors">Cancel</button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    placeholder="Search name or phone..."
                    value={customerSearch}
                    onChange={e => setCustomerSearch(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-200 focus:border-amber-500 outline-none"
                  />
                </div>
                {customerResults.length > 0 && (
                  <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
                    {customerResults.map(c => (
                      <div key={c.id} onClick={() => setSelectedCustomer(c)} className="flex justify-between items-center p-2 rounded-md hover:bg-slate-800 cursor-pointer border border-transparent hover:border-slate-700 transition-colors">
                        <span className="text-sm font-medium text-slate-200">{c.name}</span>
                        <span className="text-[10px] text-slate-500">{c.phone}</span>
                      </div>
                    ))}
                  </div>
                )}
                <button
                  onClick={() => setShowNewCustomer(true)}
                  className="w-full py-2 border border-dashed border-slate-600 rounded-lg text-xs font-bold text-slate-400 hover:text-amber-400 hover:border-amber-500/50 transition-colors"
                >
                  + Add New Customer
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── Bill Summary ── */}
        <div className="bg-slate-900/60 rounded-xl px-4 py-3 space-y-2 text-sm">
          <div className="flex justify-between text-slate-400">
            <span>Subtotal</span>
            <span className="text-slate-200">{formatPKR(rawSubtotal)}</span>
          </div>
          
          <div className="flex justify-between text-emerald-400 font-medium">
            <span>Discount</span>
            <span>-{formatPKR(discountPaisa)}</span>
          </div>

          <div className="flex justify-between items-center border-t border-slate-700/50 pt-2 mt-1">
            <span className="text-slate-400">Actual Subtotal</span>
            <span className="text-slate-200 font-bold">{formatPKR(actualSubtotal)}</span>
          </div>

          <div className="flex justify-between items-center text-slate-400">
            <div className="flex items-center gap-2">
              <span>{taxLabel}</span>
              <div className="flex items-center gap-1 bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5">
                <input
                  type="number"
                  value={taxRate}
                  onChange={e => setTaxRate(e.target.value)}
                  readOnly={!can('settings')}
                  title={can('settings') ? undefined : 'Set in Settings'}
                  className="w-8 bg-transparent text-[11px] text-indigo-400 font-bold focus:outline-none text-center"
                />
                <span className="text-[10px] font-bold">%</span>
              </div>
            </div>
            <span className="text-slate-200">{formatPKR(taxAmount)}</span>
          </div>

          <div className="flex justify-between text-base font-bold border-t-2 border-slate-700/50 pt-2 mt-2">
            <span className="text-slate-100 uppercase tracking-tighter">Total to Pay</span>
            <span className="text-white text-lg">{formatPKR(total)}</span>
          </div>
        </div>

        {/* Process Sale Button */}
        <button
          onClick={handleProcessSale}
          disabled={cart.length === 0 || processing}
          className={`w-full py-4 rounded-xl text-base font-bold text-white shadow-lg transition-all active:scale-[0.98] ${
            cart.length === 0
              ? 'bg-slate-700/50 text-slate-500 cursor-not-allowed border border-slate-600/50'
              : processing
                ? 'bg-indigo-700 border border-indigo-500/30 opacity-70 cursor-wait'
                : 'bg-gradient-to-br from-indigo-500 to-purple-600 hover:from-indigo-400 hover:to-purple-500 hover:shadow-indigo-500/25 border border-indigo-400/30'
          }`}
        >
          {processing ? (
            <span className="flex items-center justify-center gap-2">
              <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              Processing...
            </span>
          ) : (
            <span className="flex items-center justify-center gap-2">
              <ShieldCheck className="w-5 h-5" />
              CONFIRM PAYMENT (F10)
            </span>
          )}
        </button>

      </div>
    </div>
  );
}
