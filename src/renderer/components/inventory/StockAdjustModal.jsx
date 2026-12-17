import React, { useState } from 'react';
import { X, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatQty } from '../../utils/formatPKR';
import { variantLabel } from '../../utils/variantLabel';

const REASONS = [
  { id: 'Stock received', dir: 1 },
  { id: 'Customer return (no sale)', dir: 1 },
  { id: 'Found in count', dir: 1 },
  { id: 'Damaged', dir: -1 },
  { id: 'Expired', dir: -1 },
  { id: 'Lost / stolen', dir: -1 },
  { id: 'Used in shop', dir: -1 },
  { id: 'Other', dir: 0 },
];

export default function StockAdjustModal({ product, onClose, onSaved }) {
  const { user } = useAuth();
  const [variantId, setVariantId] = useState(product.variants[0]?.id);
  const [mode, setMode] = useState('add'); // add | remove | set
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('Stock received');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const variant = product.variants.find(v => v.id === Number(variantId));
  const step = product.allow_decimal ? '0.001' : '1';
  const unit = product.unit && product.unit !== 'pcs' ? product.unit : '';

  const amount = Number(qty);
  const preview = !variant || qty === '' || !Number.isFinite(amount) ? null
    : mode === 'set' ? amount : mode === 'add' ? variant.stock + amount : variant.stock - amount;

  const save = async () => {
    setError('');
    if (!variant) return;
    if (qty === '' || !Number.isFinite(amount) || amount < 0) { setError('Enter a valid quantity.'); return; }
    if (!product.allow_decimal && !Number.isInteger(amount)) { setError('Whole numbers only for this product.'); return; }
    setBusy(true);
    const res = await window.api.posAdjustStock({
      userId: user.id,
      variantId: variant.id,
      mode: mode === 'set' ? 'set' : 'delta',
      quantity: amount,
      delta: mode === 'add' ? amount : -amount,
      reason: mode === 'set' ? `Stock count${reason !== 'Other' ? ` - ${reason}` : ''}` : reason,
      notes,
    });
    setBusy(false);
    if (!res?.success) { setError(res?.error || 'Adjustment failed.'); return; }
    onSaved();
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-md">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white flex items-center gap-2"><SlidersHorizontal className="w-5 h-5 text-indigo-400" /> Adjust Stock</h2>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-6 space-y-4">
          <p className="text-sm text-white font-bold truncate">{product.name}</p>
          {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">{error}</div>}

          {product.variants.length > 1 && (
            <select value={variantId} onChange={e => setVariantId(Number(e.target.value))}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500">
              {product.variants.map(v => <option key={v.id} value={v.id}>{variantLabel(v) || 'Item'} - in stock {formatQty(v.stock)}</option>)}
            </select>
          )}
          <p className="text-xs text-slate-400">Current stock: <b className="text-white">{formatQty(variant?.stock ?? 0)} {unit}</b></p>

          <div className="grid grid-cols-3 gap-2">
            {[['add', 'Add'], ['remove', 'Remove'], ['set', 'Set count']].map(([id, label]) => (
              <button key={id} onClick={() => setMode(id)}
                className={`py-2 rounded-lg text-xs font-bold border ${mode === id ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>{label}</button>
            ))}
          </div>

          <input autoFocus type="number" min="0" step={step} value={qty} onChange={e => setQty(e.target.value)}
            placeholder={mode === 'set' ? 'Counted quantity' : 'Quantity'}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-lg text-white focus:outline-none focus:border-indigo-500" />

          <select value={reason} onChange={e => setReason(e.target.value)}
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500">
            {REASONS.filter(r => mode === 'set' || r.dir === 0 || (mode === 'add' ? r.dir > 0 : r.dir < 0)).map(r => <option key={r.id}>{r.id}</option>)}
          </select>
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes (optional)"
            className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />

          {preview !== null && (
            <p className={`text-sm font-bold ${preview < 0 ? 'text-red-400' : 'text-emerald-400'}`}>
              New stock: {formatQty(Math.round(preview * 1000) / 1000)} {unit}{preview < 0 ? ' (cannot go below zero)' : ''}
            </p>
          )}
        </div>
        <div className="px-6 py-4 border-t border-slate-800 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2.5 rounded-xl text-slate-400 hover:bg-slate-800 font-bold text-sm">Cancel</button>
          <button onClick={save} disabled={busy || preview === null || preview < 0} className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-sm">
            {busy ? 'Saving...' : 'Save Adjustment'}
          </button>
        </div>
      </div>
    </div>
  );
}
