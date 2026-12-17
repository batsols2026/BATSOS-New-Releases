import React, { useEffect, useState } from 'react';
import { X, History } from 'lucide-react';
import { formatQty } from '../../utils/formatPKR';
import { formatDateTime } from '../../utils/dateHelpers';
import { variantLabel } from '../../utils/variantLabel';

const REASON_STYLE = {
  sale: 'text-red-300', void: 'text-emerald-300', return: 'text-emerald-300', purchase: 'text-emerald-300',
  opening: 'text-sky-300', import: 'text-sky-300', edit: 'text-amber-300', adjustment: 'text-amber-300',
};

export default function StockHistoryDrawer({ product, onClose }) {
  const [rows, setRows] = useState(null);

  useEffect(() => {
    window.api.posGetStockHistory({ productId: product.id }).then(res => setRows(res?.success ? res.data : []));
  }, [product.id]);

  return (
    <div className="fixed inset-0 z-[70] flex justify-end bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-xl h-full bg-slate-900 border-l border-slate-700 flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-white flex items-center gap-2"><History className="w-5 h-5 text-indigo-400" /> Stock History</h2>
            <p className="text-xs text-slate-500 truncate">{product.name}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {rows === null ? (
            <p className="p-6 text-sm text-slate-500">Loading...</p>
          ) : rows.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No stock movements recorded yet. Movements are tracked from version 3.0 onwards.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-900 text-[10px] uppercase text-slate-500">
                <tr><th className="text-left px-4 py-2">When</th><th className="text-left px-4 py-2">What</th><th className="text-right px-4 py-2">Change</th><th className="text-right px-4 py-2">Balance</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {rows.map(r => (
                  <tr key={r.id}>
                    <td className="px-4 py-2 text-xs text-slate-400 whitespace-nowrap">{formatDateTime(r.created_at)}</td>
                    <td className="px-4 py-2">
                      <p className={`text-xs font-bold uppercase ${REASON_STYLE[r.reason] || 'text-slate-300'}`}>{r.reason}</p>
                      <p className="text-[11px] text-slate-400">{[variantLabel(r), r.reference, r.notes, r.user_name].filter(Boolean).join(' - ')}</p>
                    </td>
                    <td className={`px-4 py-2 text-right font-bold ${r.change_qty >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{r.change_qty >= 0 ? '+' : ''}{formatQty(r.change_qty)}</td>
                    <td className="px-4 py-2 text-right text-slate-300">{formatQty(r.balance_after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
