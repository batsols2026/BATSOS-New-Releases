import React, { useState } from 'react';
import { X, Clock, Printer, Lock, Unlock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatPKR, getCurrencySymbol } from '../utils/formatPKR';
import { formatDateTime } from '../utils/dateHelpers';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toMinor = (v) => Math.round((Number(v) || 0) * 100);

function zRows(s) {
  return [
    ['Opening float', formatPKR(s.shift.opening_float)],
    ['Sales', `${s.sale_count} (${formatPKR(s.gross_total)})`],
    ['Cash sales', formatPKR(s.cash_sales)],
    ['Card sales', formatPKR(s.card_sales)],
    ['Credit sales', formatPKR(s.credit_sales)],
    ['Discounts given', formatPKR(s.discounts)],
    ['Tax collected', formatPKR(s.tax)],
    ['Voids', `${s.void_count} (${formatPKR(s.void_total)})`],
    ['Returns', `${s.return_count} (cash ${formatPKR(s.cash_refunds)}, card ${formatPKR(s.card_refunds)}, credit ${formatPKR(s.credit_refunds)})`],
  ];
}

export default function ShiftModal({ mode, summary, onClose, onChanged }) {
  const { user } = useAuth();
  const [floatAmt, setFloatAmt] = useState('');
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [closed, setClosed] = useState(null);
  const symbol = getCurrencySymbol();

  const openShift = async () => {
    setBusy(true); setError('');
    const res = await window.api.shiftOpen({ userId: user.id, openingFloat: toMinor(floatAmt) });
    setBusy(false);
    if (!res?.success) { setError(res?.error || 'Could not open shift.'); return; }
    onChanged?.(res.data);
    onClose();
  };

  const closeShift = async () => {
    if (counted === '') { setError('Count the cash in the drawer and enter the amount.'); return; }
    setBusy(true); setError('');
    const res = await window.api.shiftClose({ actorId: user.id, shiftId: summary.shift.id, countedCash: toMinor(counted), notes });
    setBusy(false);
    if (!res?.success) { setError(res?.error || 'Could not close shift.'); return; }
    setClosed(res.data);
    onChanged?.(null);
  };

  const printZ = (s) => {
    const html = `<!DOCTYPE html><html><head><style>@page{margin:0;size:80mm auto}body{font-family:Arial,sans-serif;width:80mm;padding:5mm 6mm;font-size:11px;color:#000}.r{display:flex;justify-content:space-between;margin:2px 0}</style></head><body>
      <div style="text-align:center;font-weight:800;font-size:14px;">SHIFT REPORT (Z)</div>
      <div style="text-align:center;font-size:10px;color:#555;margin-bottom:8px;">${esc(s.shift.user_name)} - #${s.shift.id}<br/>${esc(formatDateTime(s.shift.opened_at))} to ${esc(formatDateTime(s.shift.closed_at))}</div>
      ${zRows(s).map(([k, v]) => `<div class="r"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}
      <div style="border-top:1px solid #000;margin-top:6px;padding-top:4px;">
        <div class="r"><b>Expected cash</b><b>${esc(formatPKR(s.expected_cash))}</b></div>
        <div class="r"><b>Counted cash</b><b>${esc(formatPKR(s.shift.counted_cash))}</b></div>
        <div class="r"><b>Variance</b><b>${esc(formatPKR(s.shift.variance))}</b></div>
      </div>
      ${s.shift.notes ? `<div style="margin-top:6px;font-size:10px;">Notes: ${esc(s.shift.notes)}</div>` : ''}
      <div style="text-align:center;margin-top:14px;font-size:7px;color:#bbb;">POWERED BY BATSOS</div>
    </body></html>`;
    window.api?.printSilent?.(html);
  };

  const view = closed || summary;
  const variance = closed ? closed.shift.variance : (counted === '' ? null : toMinor(counted) - (summary?.expected_cash || 0));

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white flex items-center gap-2"><Clock className="w-5 h-5 text-indigo-400" /> {mode === 'open' ? 'Open Shift' : closed ? 'Shift Closed' : 'Close Shift'}</h2>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">{error}</div>}

          {mode === 'open' ? (
            <>
              <p className="text-sm text-slate-400">Count the cash in the drawer before you start selling. This is your opening float.</p>
              <label className="block">
                <span className="text-[10px] uppercase font-bold text-slate-500">Opening cash ({symbol})</span>
                <input autoFocus type="number" min="0" step="any" value={floatAmt} onChange={e => setFloatAmt(e.target.value)} placeholder="0"
                  className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-lg text-white focus:outline-none focus:border-indigo-500" />
              </label>
            </>
          ) : view && (
            <>
              <div className="text-xs text-slate-500">Opened {formatDateTime(view.shift.opened_at)} by {view.shift.user_name}</div>
              <div className="bg-slate-800/50 rounded-xl divide-y divide-slate-700/60">
                {zRows(view).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 px-4 py-2 text-sm"><span className="text-slate-400">{k}</span><span className="text-slate-100 font-medium text-right">{v}</span></div>
                ))}
              </div>
              <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-xl px-4 py-3 flex justify-between items-center">
                <span className="text-sm font-bold text-indigo-200">Expected cash in drawer</span>
                <span className="text-lg font-bold text-white">{formatPKR(view.expected_cash)}</span>
              </div>
              {(view.store_credit_collected > 0 || view.store_cash_out > 0) && (
                <p className="text-[11px] text-slate-500">
                  Store-wide during this shift (not included above): credit payments received {formatPKR(view.store_credit_collected)}, expenses / payouts {formatPKR(view.store_cash_out)}. Adjust your count if these went through this drawer.
                </p>
              )}

              {closed ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-800/60 rounded-xl p-3"><p className="text-[10px] uppercase font-bold text-slate-500">Counted</p><p className="text-white font-bold">{formatPKR(closed.shift.counted_cash)}</p></div>
                  <div className="bg-slate-800/60 rounded-xl p-3"><p className="text-[10px] uppercase font-bold text-slate-500">Variance</p><p className={`font-bold ${closed.shift.variance === 0 ? 'text-emerald-400' : closed.shift.variance > 0 ? 'text-amber-300' : 'text-red-400'}`}>{formatPKR(closed.shift.variance)}</p></div>
                </div>
              ) : (
                <>
                  <label className="block">
                    <span className="text-[10px] uppercase font-bold text-slate-500">Cash counted in drawer ({symbol})</span>
                    <input autoFocus type="number" min="0" step="any" value={counted} onChange={e => setCounted(e.target.value)}
                      className="mt-1 w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-lg text-white focus:outline-none focus:border-indigo-500" />
                  </label>
                  {variance !== null && (
                    <p className={`text-sm font-bold ${variance === 0 ? 'text-emerald-400' : variance > 0 ? 'text-amber-300' : 'text-red-400'}`}>
                      {variance === 0 ? 'Drawer balances exactly.' : variance > 0 ? `Over by ${formatPKR(variance)}` : `Short by ${formatPKR(-variance)}`}
                    </p>
                  )}
                  <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes (optional)"
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-4 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
                </>
              )}
            </>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-800 flex justify-end gap-2">
          {mode === 'open' ? (
            <button onClick={openShift} disabled={busy} className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-sm flex items-center gap-2"><Unlock className="w-4 h-4" /> Start Shift</button>
          ) : closed ? (
            <>
              <button onClick={() => printZ(closed)} className="px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 font-bold text-sm flex items-center gap-2"><Printer className="w-4 h-4" /> Print Z-report</button>
              <button onClick={onClose} className="px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm">Done</button>
            </>
          ) : (
            <button onClick={closeShift} disabled={busy} className="px-6 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-bold text-sm flex items-center gap-2"><Lock className="w-4 h-4" /> Close Shift</button>
          )}
        </div>
      </div>
    </div>
  );
}
