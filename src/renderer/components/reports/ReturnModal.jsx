import React, { useEffect, useMemo, useState } from 'react';
import { X, Search, Undo2, Printer, CheckCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatPKR, formatQty } from '../../utils/formatPKR';
import { formatDateTime } from '../../utils/dateHelpers';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default function ReturnModal({ saleId: initialSaleId = null, onClose, onDone }) {
  const { user, can } = useAuth();
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [qtys, setQtys] = useState({});
  const [refundMethod, setRefundMethod] = useState('cash');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [store, setStore] = useState(null);

  const load = async (payload) => {
    setError('');
    setBusy(true);
    try {
      const res = await window.api.returnsFindSale(payload);
      if (!res?.success) { setError(res?.error || 'Invoice not found.'); setData(null); return; }
      setData(res.data);
      setQtys({});
      setRefundMethod(res.data.sale.payment_method === 'card' ? 'card' : res.data.sale.payment_method === 'khata' ? 'credit' : 'cash');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (initialSaleId) load({ saleId: initialSaleId });
    window.api?.getStoreSettings?.().then(setStore).catch(() => {});
  }, [initialSaleId]);

  const lines = useMemo(() => (data?.items || []).map(i => ({ ...i, qty: Number(qtys[i.id]) || 0 })), [data, qtys]);
  const refundTotal = useMemo(() => {
    if (!data) return 0;
    const raw = lines.reduce((s, l) => s + Math.round(l.refund_per_unit * l.qty), 0);
    return Math.min(raw, data.sale.total - data.refunded);
  }, [lines, data]);

  const setQty = (item, value) => {
    let n = Number(value);
    if (!Number.isFinite(n) || n < 0) n = 0;
    n = Math.min(n, item.returnable_qty);
    setQtys(q => ({ ...q, [item.id]: value === '' ? '' : n }));
  };

  const returnAll = () => {
    const next = {};
    (data?.items || []).forEach(i => { if (i.returnable_qty > 0) next[i.id] = i.returnable_qty; });
    setQtys(next);
  };

  const printReturnReceipt = (result) => {
    if (!window.api?.printSilent || !data) return;
    const rows = lines.filter(l => l.qty > 0).map(l => `
      <div style="display:flex;justify-content:space-between;font-size:11px;margin-bottom:3px;">
        <span>${formatQty(l.qty)} x ${esc(l.product_name)}${l.variant_desc ? ` (${esc(l.variant_desc)})` : ''}</span>
        <span>${formatPKR(Math.round(l.refund_per_unit * l.qty))}</span>
      </div>`).join('');
    const html = `<!DOCTYPE html><html><head><style>@page{margin:0;size:80mm auto}body{font-family:Arial,sans-serif;width:80mm;padding:5mm 6mm;font-size:12px;color:#000}</style></head><body>
      <div style="text-align:center;font-weight:800;font-size:14px;text-transform:uppercase;">${esc(store?.name || 'BATSOS')}</div>
      <div style="text-align:center;font-size:10px;color:#555;">${esc(store?.address || '')}</div>
      <div style="border-top:1px solid #000;border-bottom:1px solid #000;margin:8px 0;padding:5px 0;font-size:11px;font-weight:700;display:flex;justify-content:space-between;">
        <span>RETURN RECEIPT</span><span>${esc(result.returnNumber)}</span>
      </div>
      <div style="font-size:10px;color:#555;margin-bottom:6px;">Original invoice: ${esc(data.sale.invoice_number)}<br/>Date: ${esc(new Date().toLocaleString())}</div>
      ${rows}
      <div style="border-top:2px solid #000;margin-top:6px;padding-top:5px;display:flex;justify-content:space-between;font-weight:800;">
        <span>REFUND (${esc(refundMethod.toUpperCase())})</span><span>${formatPKR(result.total)}</span>
      </div>
      ${reason ? `<div style="font-size:10px;color:#555;margin-top:6px;">Reason: ${esc(reason)}</div>` : ''}
      <div style="text-align:center;margin-top:14px;font-size:7px;color:#bbb;letter-spacing:0.1em;">POWERED BY BATSOS</div>
    </body></html>`;
    window.api.printSilent(html);
  };

  const submit = async () => {
    setError('');
    const items = lines.filter(l => l.qty > 0).map(l => ({ saleItemId: l.id, quantity: l.qty }));
    if (items.length === 0) { setError('Enter the quantity to return for at least one item.'); return; }
    setBusy(true);
    try {
      const res = await window.api.returnsCreate({ actorId: user.id, saleId: data.sale.id, items, refundMethod, reason });
      if (!res?.success) { setError(res?.error || 'Return failed.'); return; }
      setDone(res.data);
      onDone?.(res.data);
    } finally {
      setBusy(false);
    }
  };

  const allowed = can('refund');

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
          <h2 className="text-lg font-bold text-white flex items-center gap-2"><Undo2 className="w-5 h-5 text-amber-400" /> Return / Refund</h2>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {!allowed && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">You are not allowed to process returns. Ask an admin or manager.</div>
          )}

          {done ? (
            <div className="flex flex-col items-center text-center gap-3 py-8">
              <CheckCircle className="w-12 h-12 text-emerald-400" />
              <p className="text-white font-bold text-lg">Return {done.returnNumber} recorded</p>
              <p className="text-slate-400 text-sm">Refund of <b className="text-white">{formatPKR(done.total)}</b> via {refundMethod === 'credit' ? 'customer credit' : refundMethod}. Items were added back to stock.</p>
              <div className="flex gap-2 mt-2">
                <button onClick={() => printReturnReceipt(done)} className="px-4 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-sm font-bold flex items-center gap-2"><Printer className="w-4 h-4" /> Print receipt</button>
                <button onClick={onClose} className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold">Done</button>
              </div>
            </div>
          ) : (
            <>
              {!initialSaleId && (
                <form onSubmit={e => { e.preventDefault(); load({ query }); }} className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Invoice number (e.g. INV-000123 or just 123)"
                      className="w-full bg-slate-800 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
                  </div>
                  <button type="submit" disabled={busy || !query.trim()} className="px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-sm font-bold">Find</button>
                </form>
              )}

              {error && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-sm text-red-300">{error}</div>}

              {data && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="bg-slate-800/60 rounded-xl p-3"><p className="text-slate-500 uppercase font-bold">Invoice</p><p className="text-white font-bold mt-1">{data.sale.invoice_number}</p></div>
                    <div className="bg-slate-800/60 rounded-xl p-3"><p className="text-slate-500 uppercase font-bold">Date</p><p className="text-white font-bold mt-1">{formatDateTime(data.sale.created_at)}</p></div>
                    <div className="bg-slate-800/60 rounded-xl p-3"><p className="text-slate-500 uppercase font-bold">Paid</p><p className="text-white font-bold mt-1">{formatPKR(data.sale.total)} <span className="text-slate-500 uppercase">{data.sale.payment_method === 'khata' ? 'credit' : data.sale.payment_method}</span></p></div>
                    <div className="bg-slate-800/60 rounded-xl p-3"><p className="text-slate-500 uppercase font-bold">Already refunded</p><p className="text-amber-300 font-bold mt-1">{formatPKR(data.refunded)}</p></div>
                  </div>

                  <div className="border border-slate-800 rounded-xl overflow-hidden">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-800/60 text-[10px] uppercase text-slate-500">
                        <tr><th className="text-left px-3 py-2">Item</th><th className="text-right px-3 py-2">Sold</th><th className="text-right px-3 py-2">Returned</th><th className="text-right px-3 py-2">Refund / unit</th><th className="text-right px-3 py-2 w-28">Return qty</th></tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800">
                        {data.items.map(i => (
                          <tr key={i.id} className={i.returnable_qty <= 0 ? 'opacity-40' : ''}>
                            <td className="px-3 py-2"><p className="text-slate-200 font-medium">{i.product_name}</p>{i.variant_desc && <p className="text-[11px] text-slate-500">{i.variant_desc}</p>}</td>
                            <td className="px-3 py-2 text-right text-slate-300">{formatQty(i.quantity)}</td>
                            <td className="px-3 py-2 text-right text-slate-400">{formatQty(i.returned_qty)}</td>
                            <td className="px-3 py-2 text-right text-slate-300">{formatPKR(i.refund_per_unit)}</td>
                            <td className="px-3 py-2 text-right">
                              <input type="number" min="0" step="any" max={i.returnable_qty} disabled={i.returnable_qty <= 0 || !allowed}
                                value={qtys[i.id] ?? ''} onChange={e => setQty(i, e.target.value)} placeholder="0"
                                className="w-20 bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-right text-slate-100 focus:outline-none focus:border-indigo-500" />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button onClick={returnAll} disabled={!allowed} className="text-xs font-bold text-indigo-400 hover:text-indigo-300 disabled:opacity-40">Return everything remaining</button>

                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <p className="text-[10px] uppercase font-bold text-slate-500 mb-2">Refund method</p>
                      <div className="flex gap-2">
                        {[['cash', 'Cash'], ['card', 'Card'], ...(data.sale.customer_id ? [['credit', 'Customer credit']] : [])].map(([id, label]) => (
                          <button key={id} onClick={() => setRefundMethod(id)}
                            className={`flex-1 py-2 rounded-lg text-xs font-bold border ${refundMethod === id ? 'bg-amber-500/15 border-amber-500/50 text-amber-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>{label}</button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase font-bold text-slate-500 mb-2">Reason</p>
                      <input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Damaged, wrong item, changed mind"
                        className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-indigo-500" />
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        {data && !done && (
          <div className="px-6 py-4 border-t border-slate-800 flex items-center justify-between gap-4">
            <p className="text-sm text-slate-400">Refund total: <span className="text-xl font-bold text-white ml-1">{formatPKR(refundTotal)}</span></p>
            <button onClick={submit} disabled={busy || !allowed || refundTotal <= 0}
              className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-900 font-bold text-sm">
              {busy ? 'Processing...' : 'Confirm Return'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
