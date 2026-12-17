import React, { useState } from 'react';

const VOID_REASONS = [
  'Duplicate entry',
  'Customer return',
  'Error',
  'Other',
];

/**
 * VoidModal — confirms void with reason dropdown + admin PIN
 * Props:
 *   sale      — sale row object
 *   onClose   — fn
 *   onSuccess — fn (called after successful void)
 *   toast     — toast helper
 */
export default function VoidModal({ sale, onClose, onSuccess, toast }) {
  const [reason, setReason]   = useState('');
  const [pin, setPin]         = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');

  const canSubmit = reason && pin.length >= 4;

  const handleVoid = async () => {
    if (!canSubmit) return;
    setLoading(true);
    setError('');
    try {
      const res = await window.api.voidSale({
        sale_id:   sale.id,
        reason,
        admin_pin: pin,
      });
      if (res.success) {
        onSuccess?.();
      } else {
        setError(res.error || 'Void failed.');
      }
    } catch (e) {
      setError('Unexpected error: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-fade-in">
      <div className="bg-surface-800 border border-surface-600 rounded-card shadow-modal w-full max-w-md animate-slide-up">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-surface-700">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-danger/20 flex items-center justify-center text-danger text-lg">⚠</div>
            <div>
              <h3 className="text-sm font-semibold text-slate-100">Void Transaction</h3>
              <p className="text-xs text-surface-400">This action cannot be undone</p>
            </div>
          </div>
          <button onClick={onClose} className="text-surface-500 hover:text-slate-300 text-xl leading-none">×</button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          {/* Sale summary */}
          <div className="bg-surface-900 border border-surface-700 rounded-lg p-4 text-sm">
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-surface-400">Invoice</p>
                <p className="font-mono text-brand-400 font-medium">{sale.invoice_number}</p>
              </div>
              <div>
                <p className="text-surface-400">Cashier</p>
                <p className="text-slate-200">{sale.cashier_name}</p>
              </div>
              <div>
                <p className="text-surface-400">Total</p>
                <p className="text-slate-100 font-semibold">₨ {((sale.total || 0) / 100).toLocaleString('en-PK')}</p>
              </div>
              <div>
                <p className="text-surface-400">Date</p>
                <p className="text-slate-200">{sale.created_at?.slice(0, 10)}</p>
              </div>
            </div>
          </div>

          {/* Reason */}
          <div>
            <label className="block text-xs font-medium text-surface-300 mb-1.5">
              Void Reason <span className="text-danger">*</span>
            </label>
            <select
              value={reason}
              onChange={e => setReason(e.target.value)}
              className="w-full bg-surface-900 border border-surface-600 text-slate-200 text-sm rounded-btn px-3 py-2 focus:outline-none focus:border-brand-500"
            >
              <option value="">— Select reason —</option>
              {VOID_REASONS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>

          {/* Admin PIN */}
          <div>
            <label className="block text-xs font-medium text-surface-300 mb-1.5">
              Admin or Manager PIN <span className="text-danger">*</span>
            </label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Admin or authorised manager PIN"
              className="w-full bg-surface-900 border border-surface-600 text-slate-200 text-sm rounded-btn px-3 py-2 focus:outline-none focus:border-brand-500 placeholder-surface-500 font-mono tracking-widest"
            />
          </div>

          {/* Error */}
          {error && (
            <div className="flex items-center gap-2 px-3 py-2 bg-danger/10 border border-danger/30 rounded text-xs text-danger">
              <span>⚠</span> {error}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-surface-700 flex gap-3 justify-end">
          <button
            onClick={onClose}
            disabled={loading}
            className="px-4 py-2 text-sm text-surface-300 hover:text-slate-100 border border-surface-600 rounded-btn transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleVoid}
            disabled={!canSubmit || loading}
            className="px-5 py-2 text-sm font-medium bg-danger hover:bg-red-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-btn flex items-center gap-2 transition-colors"
          >
            {loading ? (
              <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Voiding…</>
            ) : (
              '⚠ Confirm Void'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
