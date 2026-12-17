import React, { useEffect, useState } from 'react';
import { TrendingUp, TrendingDown, Plus, X, ArrowUpRight } from 'lucide-react';
import { formatPKR } from '../../utils/formatPKR';
import { useAuth } from '../../context/AuthContext';
import DateRangePicker from '../DateRangePicker';
import { getAllTime } from '../../utils/dateHelpers';

const CATEGORIES = ['Rent', 'Utilities', 'Salary', 'Transport', 'Supplies', 'Maintenance', 'Marketing', 'Other'];

export default function ExpensesTab() {
  const { user } = useAuth();
  const [entries, setEntries] = useState([]);
  const [summary, setSummary] = useState({ incoming: 0, outgoing: 0 });
  const [showExpense, setShowExpense] = useState(false);
  const [expenseForm, setExpenseForm] = useState({ amount: '', source: CATEGORIES[0], notes: '' });
  const [dateRange, setDateRange] = useState(getAllTime());
  const [toast, setToast] = useState(null);

  const load = async () => {
    const isAllTime = dateRange.start === '2000-01-01';
    const params = isAllTime ? {} : { start: dateRange.start, end: dateRange.end };

    if (window.api?.posGetCashFlowEntries) {
      const res = await window.api.posGetCashFlowEntries(params);
      if (res?.success) setEntries(res.data);
    }
    if (window.api?.posGetCashFlowSummary) {
      const res = await window.api.posGetCashFlowSummary(params);
      if (res?.success) setSummary(res.data);
    }
  };

  useEffect(() => { load(); }, [dateRange]);

  const handleRecordExpense = async () => {
    const amt = Math.round(Number(expenseForm.amount) * 100);
    if (!amt || amt <= 0) {
      setToast({ type: 'error', message:'Enter a valid amount greater than zero.' });
      setTimeout(() => setToast(null), 3000);
      return;
    }
    try {
      if (!window.api?.posRecordExpense) {
        throw new Error('posRecordExpense API not available');
      }
      const res = await window.api.posRecordExpense({
        amount: amt, source: expenseForm.source, notes: expenseForm.notes, cashierId: user?.id || 1,
      });
      if (res?.success) {
        setShowExpense(false);
        setExpenseForm({ amount: '', source: CATEGORIES[0], notes: '' });
        setToast({ type: 'success', message:'Expense recorded successfully!' });
        await load();
        setTimeout(() => setToast(null), 3000);
      } else {
        setToast({ type: 'error', message: res?.error || 'Failed to record expense. Please try again.' });
        setTimeout(() => setToast(null), 4000);
      }
    } catch (err) {
      console.error('[ExpensesTab] Error recording expense:', err);
      setToast({ type: 'error', message: err.message || 'Error recording expense. Check console.' });
      setTimeout(() => setToast(null), 4000);
    }
  };

  const net = summary.incoming - summary.outgoing;

  return (
    <div className="space-y-5">
      {toast && (
        <div className={`px-4 py-3 rounded-xl text-sm font-bold border ${toast.type === 'success' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-rose-500/10 border-rose-500/20 text-rose-400'}`}>
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-rose-400" /> Expenses
          </h2>
          <p className="text-xs text-slate-500 mt-1">Recorded expenses paid out. All cash flow appears on the Dashboard.</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          <DateRangePicker value={dateRange} onChange={setDateRange} />
          <button onClick={() => setShowExpense(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-rose-500 hover:bg-rose-400 text-white rounded-xl transition-all">
            <Plus className="w-4 h-4" /> Record Expense
          </button>
        </div>
      </div>

      {/* Total Expenses Card */}
      <div className="bg-rose-500/10 border border-rose-500/20 px-5 py-4 rounded-xl flex items-center justify-between">
        <div>
          <p className="text-[10px] uppercase font-bold text-rose-500/70 tracking-widest">Total Expenses</p>
          <p className="text-2xl font-bold text-rose-400 leading-tight">{formatPKR(summary.outgoing)}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-400">{entries.length} transaction{entries.length !== 1 ? 's' : ''}</p>
          <p className="text-[10px] text-slate-500">in selected period</p>
        </div>
      </div>

      {/* Transaction List */}
      <div className="bg-slate-800/30 border border-slate-700/50 rounded-2xl overflow-hidden">
        <div className="px-5 py-3 border-b border-slate-700/50">
          <h3 className="text-sm font-bold text-slate-300">{entries.length} Transaction{entries.length !== 1 ? 's' : ''}</h3>
        </div>
        <div className="divide-y divide-slate-800">
          {entries.length === 0 ? (
            <div className="px-5 py-10 text-center text-slate-500 text-sm">No cash flow entries for this period.</div>
          ) : entries.map((e, idx) => (
            <div key={`${e.type}-${e.id}-${idx}`} className="px-5 py-3 flex items-center gap-4 hover:bg-slate-800/30 transition-colors">
              <div className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-rose-500/10 text-rose-500">
                <ArrowUpRight className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-slate-200 truncate">{e.source || 'Unknown'}</p>
                <p className="text-xs text-slate-500 truncate">{e.notes || (e.type === 'incoming' ? 'Payment received' : 'Expense')}</p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-bold text-rose-400">
                  -{formatPKR(e.amount)}
                </p>
                <p className="text-[10px] text-slate-600">
                  {new Date(e.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Record Expense Modal */}
      {showExpense && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm shadow-2xl">
            <div className="p-5 border-b border-slate-800 flex justify-between items-center">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <TrendingDown className="w-5 h-5 text-rose-400" /> Record Expense
              </h3>
              <button onClick={() => setShowExpense(false)} className="text-slate-500 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-2 block">Amount (PKR) *</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-bold">Rs</span>
                  <input type="number" min="1" value={expenseForm.amount} onChange={e => setExpenseForm(p => ({ ...p, amount: e.target.value }))} autoFocus
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 pl-11 pr-4 text-white text-xl font-mono focus:outline-none focus:border-rose-500" />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-2 block">Category</label>
                <select value={expenseForm.source} onChange={e => setExpenseForm(p => ({ ...p, source: e.target.value }))}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 text-sm focus:outline-none focus:border-rose-500">
                  {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-2 block">Notes</label>
                <input type="text" value={expenseForm.notes} onChange={e => setExpenseForm(p => ({ ...p, notes: e.target.value }))} placeholder="What was this expense for?"
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 text-sm focus:outline-none focus:border-rose-500" />
              </div>
            </div>
            <div className="p-4 border-t border-slate-800 flex gap-3">
              <button onClick={() => setShowExpense(false)} className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl">Cancel</button>
              <button onClick={handleRecordExpense} disabled={!expenseForm.amount || Number(expenseForm.amount) <= 0}
                className="flex-[2] py-3 bg-rose-500 hover:bg-rose-400 disabled:opacity-50 text-white font-bold rounded-xl">Record Expense</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
