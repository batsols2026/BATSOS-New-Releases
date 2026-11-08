import React, { useEffect, useState, useRef } from 'react';
import { Truck, Plus, Search, Banknote, History, X, Phone, MapPin } from 'lucide-react';
import { formatPKR } from '../../utils/formatPKR';
import { useAuth } from '../../context/AuthContext';
import DateRangePicker from '../DateRangePicker';
import { getAllTime } from '../../utils/dateHelpers';

export default function SupplierLedger() {
  const { user } = useAuth();
  const [dateRange, setDateRange] = useState(getAllTime());
  const [suppliers, setSuppliers] = useState([]);
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newSupplier, setNewSupplier] = useState({ name: '', contact: '', address: '' });
  const supplierContactRef = useRef(null);
  const supplierAddressRef = useRef(null);
  const [showPayment, setShowPayment] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [selected, setSelected] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [history, setHistory] = useState([]);
  const [toast, setToast] = useState(null);

  const load = async () => {
    if (window.api?.posGetSuppliers) {
      const res = await window.api.posGetSuppliers();
      if (res?.success) setSuppliers(res.data);
    }
  };

  useEffect(() => { load(); }, []);

  const handleCreate = async () => {
    if (!newSupplier.name.trim()) return;
    const res = await window.api.posCreateSupplier(newSupplier);
    if (res?.success) {
      setShowAdd(false);
      setNewSupplier({ name: '', contact: '', address: '' });
      load();
      setToast({ type: 'success', message: 'Supplier added.' });
    } else {
      setToast({ type: 'error', message: res?.error || 'Failed to add supplier.' });
    }
    setTimeout(() => setToast(null), 3000);
  };

  const handlePay = async () => {
    const amt = Math.round(Number(payAmount) * 100);
    if (!amt || amt <= 0) return;
    const res = await window.api.posRecordSupplierPayment({
      supplierId: selected.id, amount: amt,
      details: `Payment to ${selected.name}`, cashierId: user?.id || 1,
    });
    if (res?.success) {
      setShowPayment(false);
      setPayAmount('');
      load();
      setToast({ type: 'success', message: `Payment of ${formatPKR(amt)} recorded.` });
    } else {
      setToast({ type: 'error', message: res?.error || 'Failed to record payment.' });
    }
    setTimeout(() => setToast(null), 3000);
  };

  const openHistory = async (supplier) => {
    setSelected(supplier);
    setShowHistory(true);
    setHistory([]);
    if (window.api?.posGetSupplierHistory) {
      const res = await window.api.posGetSupplierHistory(supplier.id);
      if (res?.success) setHistory(res.data);
      else setToast({ type: 'error', message: 'Failed to load supplier history.' });
    }
  };

  const filtered = suppliers.filter(s =>
    s.name.toLowerCase().includes(search.toLowerCase()) ||
    (s.contact && s.contact.toLowerCase().includes(search.toLowerCase()))
  );

  const totalPayable = suppliers.reduce((a, s) => a + Math.max(0, s.balance), 0);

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
            <Truck className="w-5 h-5 text-rose-400" /> Suppliers
          </h2>
          <p className="text-slate-500 text-xs mt-1">Manage suppliers, record payments, and track balances.</p>
        </div>
        <div className="flex items-center gap-3">
          <DateRangePicker value={dateRange} onChange={setDateRange} />
          <button onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-indigo-500 hover:bg-indigo-400 text-white rounded-xl transition-all">
            <Plus className="w-4 h-4" /> Add Supplier
          </button>
        </div>
      </div>

      {/* Summary + Search */}
      <div className="flex gap-4 items-stretch">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
          <input type="text" placeholder="Search suppliers..." value={search} onChange={e => setSearch(e.target.value)}
            className="w-full h-full bg-slate-800 border border-slate-700 rounded-xl py-3 pl-10 pr-4 text-sm text-slate-200 focus:outline-none focus:border-rose-500" />
        </div>
        <div className="bg-rose-500/10 border border-rose-500/20 px-5 rounded-xl flex items-center gap-5 shrink-0">
          <div>
            <p className="text-[10px] uppercase font-bold text-rose-500/70 tracking-widest">Total Payable</p>
            <p className="text-2xl font-bold text-rose-400 leading-tight">{formatPKR(totalPayable)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-400">{suppliers.filter(s => s.balance > 0).length}</p>
            <p className="text-[10px] text-slate-500">suppliers</p>
          </div>
        </div>
      </div>

      {/* Supplier List */}
      <div className="bg-slate-800/30 rounded-2xl border border-slate-700/50 divide-y divide-slate-800">
        {filtered.length === 0 ? (
          <div className="px-5 py-10 text-center text-slate-500 text-sm">No suppliers found. Add one to get started.</div>
        ) : filtered.map(s => (
          <div key={s.id} className="px-5 py-4 flex items-center gap-4 hover:bg-slate-800/40 transition-colors">
            <div className="w-10 h-10 rounded-full bg-rose-500/10 border border-rose-500/20 flex items-center justify-center shrink-0">
              <Truck className="w-4 h-4 text-rose-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-slate-200">{s.name}</p>
              <div className="flex items-center gap-3 text-xs text-slate-500 mt-0.5">
                {s.contact && <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{s.contact}</span>}
                {s.address && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{s.address}</span>}
              </div>
            </div>
            <div className="text-right mr-4">
              <p className={`text-lg font-bold ${s.balance > 0 ? 'text-rose-400' : 'text-slate-400'}`}>{formatPKR(s.balance)}</p>
              <p className="text-[10px] text-slate-500">{s.balance > 0 ? 'Outstanding' : 'Settled'}</p>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => openHistory(s)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-400 hover:text-white transition-all" title="History">
                <History className="w-4 h-4" />
              </button>
              <button onClick={() => { setSelected(s); setShowPayment(true); }} disabled={s.balance <= 0}
                className="p-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 transition-all disabled:opacity-30 disabled:cursor-not-allowed" title="Pay">
                <Banknote className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Add Supplier Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md shadow-2xl">
            <div className="p-5 border-b border-slate-800 flex justify-between items-center">
              <h3 className="text-lg font-bold text-white flex items-center gap-2"><Truck className="w-5 h-5 text-rose-400" /> Add Supplier</h3>
              <button onClick={() => setShowAdd(false)} className="text-slate-500 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-1 block">Name *</label>
                <input type="text" value={newSupplier.name} onChange={e => setNewSupplier(p => ({ ...p, name: e.target.value }))}
                  onKeyDown={e => e.key === 'Enter' && supplierContactRef.current?.focus()}
                  autoFocus
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 focus:outline-none focus:border-rose-500" />
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-1 block">Contact / Phone</label>
                <input ref={supplierContactRef} type="text" value={newSupplier.contact} onChange={e => setNewSupplier(p => ({ ...p, contact: e.target.value }))}
                  onKeyDown={e => e.key === 'Enter' && supplierAddressRef.current?.focus()}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 focus:outline-none focus:border-rose-500" />
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-1 block">Address</label>
                <input ref={supplierAddressRef} type="text" value={newSupplier.address} onChange={e => setNewSupplier(p => ({ ...p, address: e.target.value }))}
                  onKeyDown={e => e.key === 'Enter' && handleCreate()}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 focus:outline-none focus:border-rose-500" />
              </div>
            </div>
            <div className="p-4 border-t border-slate-800 flex gap-3 justify-end">
              <button onClick={() => setShowAdd(false)} className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl">Cancel</button>
              <button onClick={handleCreate} className="px-5 py-2.5 bg-rose-500 hover:bg-rose-400 text-white font-bold rounded-xl">Save Supplier</button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {showPayment && selected && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm shadow-2xl">
            <div className="p-5 border-b border-slate-800 flex justify-between items-center">
              <h3 className="text-lg font-bold text-white flex items-center gap-2"><Banknote className="w-5 h-5 text-emerald-400" /> Pay Supplier</h3>
              <button onClick={() => { setShowPayment(false); setPayAmount(''); }} className="text-slate-500 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-6 space-y-5">
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-widest font-bold mb-1">Supplier</p>
                <p className="text-lg text-slate-200 font-bold">{selected.name}</p>
              </div>
              <div className="bg-rose-500/10 border border-rose-500/20 p-4 rounded-xl">
                <p className="text-xs text-rose-500/80 uppercase tracking-widest font-bold">Outstanding</p>
                <p className="text-xl font-bold text-rose-400">{formatPKR(selected.balance)}</p>
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-2 block">Amount (PKR)</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-bold">Rs</span>
                  <input type="number" min="1" value={payAmount} onChange={e => setPayAmount(e.target.value)} autoFocus
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 pl-11 pr-4 text-white text-xl font-mono focus:outline-none focus:border-emerald-500" />
                </div>
              </div>
            </div>
            <div className="p-4 border-t border-slate-800 flex gap-3">
              <button onClick={() => { setShowPayment(false); setPayAmount(''); }} className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl">Cancel</button>
              <button onClick={handlePay} disabled={!payAmount || Number(payAmount) <= 0}
                className="flex-[2] py-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-900 font-bold rounded-xl">Confirm Payment</button>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistory && selected && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[85vh]">
            <div className="p-5 border-b border-slate-800 flex justify-between items-center shrink-0">
              <div>
                <h3 className="text-lg font-bold text-white">{selected.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5">Balance: <span className="text-rose-400 font-bold">{formatPKR(selected.balance)}</span></p>
              </div>
              <button onClick={() => setShowHistory(false)} className="text-slate-500 hover:text-white"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {history.length === 0 ? (
                <div className="text-center text-slate-500 py-10">No transactions yet.</div>
              ) : history.map(t => (
                <div key={t.id} className="bg-slate-800/50 border border-slate-700 rounded-xl p-4 flex items-center gap-4">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${t.type === 'purchase' ? 'bg-rose-500/10 text-rose-400' : 'bg-emerald-500/10 text-emerald-400'}`}>
                    {t.type === 'purchase' ? <Truck className="w-4 h-4" /> : <Banknote className="w-4 h-4" />}
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-slate-200 capitalize">{t.type}</p>
                    <p className="text-xs text-slate-500">{new Date(t.created_at).toLocaleDateString('en-US', { dateStyle: 'medium' })}</p>
                    {t.details && <p className="text-xs text-slate-400 mt-1">{t.details}</p>}
                  </div>
                  <p className={`text-lg font-bold ${t.type === 'purchase' ? 'text-rose-400' : 'text-emerald-400'}`}>
                    {t.type === 'purchase' ? '+' : '-'}{formatPKR(t.amount)}
                  </p>
                </div>
              ))}
            </div>
            <div className="p-4 border-t border-slate-800 flex justify-end shrink-0">
              <button onClick={() => setShowHistory(false)} className="px-6 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl">Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
