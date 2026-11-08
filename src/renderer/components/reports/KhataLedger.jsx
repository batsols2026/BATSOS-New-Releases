import React, { useState, useEffect, useMemo, useRef } from 'react';
import { BookOpen, Search, Download, Trash2, Filter, User, Plus, Banknote, X, Clock, ArrowUpRight, ArrowDownRight, History } from 'lucide-react';
import DataTable from '../DataTable';
import Toast from '../Toast';
import { formatPKR } from '../../utils/formatPKR';
import { parsePaymentAmount, validatePaymentAmount } from '../../utils/paisaUtils';
import { useAuth } from '../../context/AuthContext';
import DateRangePicker from '../DateRangePicker';
import { getLast30Days } from '../../utils/dateHelpers';

export default function KhataLedger() {
  const { user } = useAuth();
  const [dateRange, setDateRange] = useState(getLast30Days());
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState(null);
  const [showOnlyDebtors, setShowOnlyDebtors] = useState(false);
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [newCustomer, setNewCustomer] = useState({ name: '', phone: '', address: '' });
  const newCustPhoneRef = useRef(null);
  
  // Payment Modal State
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [paymentAmount, setPaymentAmount] = useState('');

  // History Modal State
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [customerHistory, setCustomerHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadKhata = async () => {
    setLoading(true);
    if (window.api?.posSearchCustomers) {
      const res = await window.api.posSearchCustomers('');
      if (res?.success) {
        setData(res.data);
      }
    }
    setLoading(false);
  };

  const handleCreateCustomer = async () => {
    const trimmedName = newCustomer.name.trim();
    if (!trimmedName) {
      return setToast({ type: 'error', message: 'Customer name is required.' });
    }
    if (!window.api?.posCreateCustomer) {
      return setToast({ type: 'error', message: 'Customer API unavailable.' });
    }

    const res = await window.api.posCreateCustomer({
      name: trimmedName,
      phone: newCustomer.phone.trim(),
      address: newCustomer.address.trim(),
    });

    if (res?.success) {
      setToast({ type: 'success', message: `Added ${trimmedName} to customer ledger.` });
      setShowNewCustomerModal(false);
      setNewCustomer({ name: '', phone: '', address: '' });
      loadKhata();
    } else {
      setToast({ type: 'error', message: res.error || 'Failed to create customer.' });
    }
  };

  const loadHistory = async (customer) => {
    setSelectedCustomer(customer);
    setShowHistoryModal(true);
    setHistoryLoading(true);
    if (window.api?.posGetCustomerHistory) {
      const res = await window.api.posGetCustomerHistory(customer.id);
      if (res?.success) {
        setCustomerHistory(res.data);
      }
    }
    setHistoryLoading(false);
  };

  useEffect(() => {
    loadKhata();
  }, []);

  const handleReceivePayment = async () => {
    try {
      const amountPaisa = parsePaymentAmount(paymentAmount);
      validatePaymentAmount(amountPaisa, selectedCustomer.balance);

      if (!window.api?.posReceiveKhataPayment) {
        return setToast({ type: 'error', message: 'API unavailable' });
      }

      const res = await window.api.posReceiveKhataPayment({
        customerId: selectedCustomer.id,
        amount: amountPaisa,
        cashierId: user?.id || 1,
        notes: 'Payment received'
      });

      if (res?.success) {
        setToast({ type: 'success', message: `Successfully received ${formatPKR(amountPaisa)} from ${selectedCustomer.name}` });
        setShowPaymentModal(false);
        setPaymentAmount('');
        loadKhata();
      } else {
        setToast({ type: 'error', message: res.error || 'Failed to receive payment' });
      }
    } catch (error) {
      setToast({ type: 'error', message: error.message });
    }
  };

  const filtered = data.filter(row => {
    const matchesSearch = row.name.toLowerCase().includes(search.toLowerCase()) ||
      (row.phone && row.phone.toLowerCase().includes(search.toLowerCase())) ||
      (row.address && row.address.toLowerCase().includes(search.toLowerCase()));
    const matchesStatus = !showOnlyDebtors || row.balance > 0;
    return matchesSearch && matchesStatus;
  });

  const totalOutstanding = data.reduce((acc, row) => acc + Math.max(0, row.balance), 0);

  const customerMoneyFlow = useMemo(() => {
    const totalCredit = customerHistory
      .filter(item => item.type === 'sale')
      .reduce((acc, item) => acc + Number(item.amount || 0), 0);
    const totalReceived = customerHistory
      .filter(item => item.type === 'payment')
      .reduce((acc, item) => acc + Number(item.amount || 0), 0);
    return {
      totalCredit,
      totalReceived,
      pending: selectedCustomer?.balance || 0,
    };
  }, [customerHistory, selectedCustomer]);

  const columns = [
    { key: 'name', label: 'Customer Name', render: (val, row) => (
      <div 
        onClick={() => loadHistory(row)}
        className="flex items-center gap-3 py-1.5 cursor-pointer hover:bg-slate-800/80 p-2 rounded-xl transition-colors -ml-2 group"
      >
        <div className="w-10 h-10 rounded-full bg-slate-700/50 border border-slate-600 flex items-center justify-center shrink-0 shadow-inner group-hover:border-amber-500/50 transition-colors">
          <User className="w-4 h-4 text-slate-400 group-hover:text-amber-400 transition-colors" />
        </div>
        <div>
          <p className="font-bold text-slate-200 group-hover:text-amber-400 transition-colors">{val}</p>
          <p className="text-[10px] text-slate-500 font-mono mt-0.5">{row.phone || 'No phone'}</p>
        </div>
      </div>
    )},
    { key: 'balance', label: 'Outstanding Balance', align: 'right', render: (val) => (
      <span className={`font-bold text-lg ${val > 0 ? 'text-amber-500' : 'text-slate-400'}`}>
        {formatPKR(val)}
      </span>
    )},
    { key: 'status', label: 'Status', align: 'right', render: (_, row) => (
      <span className={`text-xs uppercase font-bold px-3 py-1 rounded-full ${row.balance > 0 ? 'bg-amber-500/10 text-amber-300 border border-amber-500/20' : 'bg-slate-700/50 text-slate-400 border border-slate-700/60'}`}>
        {row.balance > 0 ? 'Debtor' : 'Clear'}
      </span>
    )},
    { key: 'actions', label: 'Manage', align: 'right', render: (_, row) => (
      <div className="flex flex-col items-end gap-2">
        <button 
          onClick={() => loadHistory(row)}
          className="text-xs font-bold px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-all"
        >
          View History
        </button>
        <button 
          onClick={() => {
            setSelectedCustomer(row);
            setShowPaymentModal(true);
          }}
          disabled={row.balance <= 0}
          className={`text-xs font-bold px-3 py-2 rounded-lg transition-all flex items-center gap-2 ${row.balance > 0 ? 'bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400' : 'bg-slate-800 border border-slate-700 text-slate-500 cursor-not-allowed opacity-50'}`}
        >
          <Banknote className="w-4 h-4" /> Receive
        </button>
      </div>
    )}
  ];

  return (
    <div className="flex flex-col gap-6 animate-fade-in relative h-full">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-amber-500" /> Ledger
          </h2>
          <p className="text-slate-400 text-sm">Track money going out, pending customer balances, and payments coming in from one customer ledger.</p>
        </div>
        <div className="flex flex-wrap gap-3 items-center">
          <DateRangePicker value={dateRange} onChange={setDateRange} />
          <button
            onClick={() => setShowNewCustomerModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold bg-indigo-500 hover:bg-indigo-400 text-white rounded-xl transition-all"
          >
            <Plus className="w-4 h-4" /> New Customer
          </button>
          <button
            onClick={() => setShowOnlyDebtors(v => !v)}
            className={`px-4 py-2 text-xs font-bold rounded-xl border transition-all ${showOnlyDebtors ? 'bg-amber-500/10 border-amber-500/20 text-amber-300' : 'bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700'}`}
          >
            {showOnlyDebtors ? 'Showing debtors only' : 'Showing all customers'}
          </button>
        </div>
      </div>

      <div className="flex gap-4 items-stretch">
        {/* Search bar */}
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
          <input
            type="text"
            placeholder="Search by name, phone, or address..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-full bg-slate-800 border border-slate-700 rounded-xl py-3 pl-10 pr-4 text-sm text-slate-200 focus:outline-none focus:border-amber-500 shadow-inner"
          />
        </div>
        {/* Total Outstanding Balance — same height as search bar */}
        <div className="bg-amber-500/10 border border-amber-500/20 px-5 rounded-xl flex items-center gap-5 shrink-0">
          <div>
            <p className="text-[10px] uppercase font-bold text-amber-500/70 tracking-widest">Total Outstanding Balance</p>
            <p className="text-2xl font-bold text-amber-500 leading-tight">{formatPKR(totalOutstanding)}</p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-400">{data.filter(row => row.balance > 0).length}</p>
            <p className="text-[10px] text-slate-500">debtors</p>
          </div>
        </div>
      </div>

      <div className="bg-slate-800/30 rounded-2xl border border-slate-800 overflow-hidden flex-1">
        <DataTable 
          columns={columns} 
          data={filtered} 
          loading={loading}
          emptyMsg={showOnlyDebtors ? 'No customers currently have a balance.' : 'No customers match this search.'}
        />
      </div>

      {/* Receive Payment Modal */}
      {showPaymentModal && selectedCustomer && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm overflow-hidden shadow-2xl scale-in">
            <div className="p-5 border-b border-slate-800 bg-slate-800/50 flex justify-between items-center">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <Banknote className="w-5 h-5 text-emerald-400" />
                Receive Payment
              </h3>
              <button onClick={() => { setShowPaymentModal(false); setPaymentAmount(''); }} className="text-slate-500 hover:text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              <div>
                <p className="text-xs text-slate-500 uppercase tracking-widest font-bold mb-1">Customer</p>
                <p className="text-lg text-slate-200 font-bold">{selectedCustomer.name}</p>
                {selectedCustomer.phone && <p className="text-xs text-slate-500 mt-1">{selectedCustomer.phone}</p>}
              </div>
              <div className="bg-amber-500/10 border border-amber-500/20 p-4 rounded-xl flex justify-between items-center">
                <div>
                  <p className="text-xs text-amber-500/80 uppercase tracking-widest font-bold">Outstanding</p>
                  <p className="text-xl font-bold text-amber-500">{formatPKR(selectedCustomer.balance)}</p>
                </div>
                <span className="text-xs text-slate-400">Current balance</span>
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-2 block">Amount Received (PKR)</label>
                <div className="relative">
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 font-bold">Rs</span>
                  <input
                    type="number"
                    min="1"
                    max={selectedCustomer.balance / 100}
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    autoFocus
                    placeholder={(selectedCustomer.balance / 100).toFixed(0)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 pl-11 pr-4 text-white text-xl font-mono focus:outline-none focus:border-emerald-500 shadow-inner"
                  />
                </div>
                {paymentAmount && Number(paymentAmount) * 100 > selectedCustomer.balance && (
                  <p className="text-xs text-red-400 mt-2">Cannot exceed outstanding balance!</p>
                )}
              </div>
            </div>
            <div className="p-4 border-t border-slate-800 flex gap-3 bg-slate-800/30">
              <button 
                onClick={() => { setShowPaymentModal(false); setPaymentAmount(''); }}
                className="flex-1 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button 
                onClick={handleReceivePayment}
                disabled={!paymentAmount || Number(paymentAmount) <= 0 || (Number(paymentAmount) * 100 > selectedCustomer.balance)}
                className="flex-[2] py-3 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-900 font-bold rounded-xl transition-colors shadow-lg shadow-emerald-500/20"
              >
                Confirm Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New Customer Modal */}
      {showNewCustomerModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl scale-in">
            <div className="p-5 border-b border-slate-800 bg-slate-800/50 flex justify-between items-center">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <User className="w-5 h-5 text-indigo-400" />
                Add New Customer
              </h3>
              <button onClick={() => { setShowNewCustomerModal(false); setNewCustomer({ name: '', phone: '', address: '' }); }} className="text-slate-500 hover:text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-1 block">Name</label>
                <input
                  type="text"
                  value={newCustomer.name}
                  onChange={(e) => setNewCustomer(n => ({ ...n, name: e.target.value }))}
                  onKeyDown={e => e.key === 'Enter' && newCustPhoneRef.current?.focus()}
                  autoFocus
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-1 block">Phone</label>
                <input
                  ref={newCustPhoneRef}
                  type="text"
                  value={newCustomer.phone}
                  onChange={(e) => setNewCustomer(n => ({ ...n, phone: e.target.value }))}
                  onKeyDown={e => e.key === 'Enter' && handleCreateCustomer()}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-1 block">Address</label>
                <textarea
                  value={newCustomer.address}
                  onChange={(e) => setNewCustomer(n => ({ ...n, address: e.target.value }))}
                  rows={3}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-3 px-4 text-slate-200 focus:outline-none focus:border-indigo-500 resize-none"
                />
              </div>
            </div>
            <div className="p-4 border-t border-slate-800 bg-slate-800/30 flex gap-3 justify-end">
              <button
                onClick={() => { setShowNewCustomerModal(false); setNewCustomer({ name: '', phone: '', address: '' }); }}
                className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateCustomer}
                className="px-6 py-3 bg-indigo-500 hover:bg-indigo-400 text-white font-bold rounded-xl transition-colors"
              >
                Save Customer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* History Modal */}
      {showHistoryModal && selectedCustomer && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh] scale-in">
            <div className="p-5 border-b border-slate-800 bg-slate-800/50 flex justify-between items-center shrink-0">
              <h3 className="text-lg font-bold text-white flex items-center gap-2">
                <History className="w-5 h-5 text-amber-500" />
                Transaction History
              </h3>
              <button onClick={() => setShowHistoryModal(false)} className="text-slate-500 hover:text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="px-5 pt-4">
              <div className="flex items-center justify-between gap-3 mb-4">
                <div>
                  <p className="text-xs text-slate-400 uppercase tracking-widest font-bold mb-1">Customer</p>
                  <p className="text-xl font-bold text-slate-200">{selectedCustomer.name}</p>
                </div>
                <button
                  onClick={() => {
                    setShowPaymentModal(true);
                    setShowHistoryModal(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-900 font-bold hover:bg-emerald-400 transition-all"
                >
                  Receive Payment
                </button>
              </div>
              <div className="grid gap-3 mb-4 sm:grid-cols-3">
                <div className="bg-slate-800/70 border border-slate-700 rounded-2xl p-4">
                  <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">Money Going</p>
                  <p className="text-2xl font-bold text-red-400">{formatPKR(customerMoneyFlow.totalCredit)}</p>
                  <p className="text-xs text-slate-500 mt-1">Total credit purchases</p>
                </div>
                <div className="bg-slate-800/70 border border-slate-700 rounded-2xl p-4">
                  <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">Pending</p>
                  <p className="text-2xl font-bold text-amber-500">{formatPKR(customerMoneyFlow.pending)}</p>
                  <p className="text-xs text-slate-500 mt-1">Current outstanding balance</p>
                </div>
                <div className="bg-slate-800/70 border border-slate-700 rounded-2xl p-4">
                  <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-2">Money Coming</p>
                  <p className="text-2xl font-bold text-emerald-400">{formatPKR(customerMoneyFlow.totalReceived)}</p>
                  <p className="text-xs text-slate-500 mt-1">Payments received</p>
                </div>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {historyLoading ? (
                <div className="text-center text-slate-500 py-10 font-medium">Loading history...</div>
              ) : customerHistory.length === 0 ? (
                <div className="text-center text-slate-500 py-10 font-medium bg-slate-800/30 rounded-xl border border-dashed border-slate-700">No transactions found for this customer.</div>
              ) : (
                customerHistory.map(item => (
                  <div key={item.type + item.id} className="bg-slate-800/50 border border-slate-700 rounded-xl p-4 flex gap-4 transition-colors hover:border-slate-600 hover:bg-slate-800">
                    <div className="mt-1">
                      {item.type === 'sale' ? (
                        <div className="w-10 h-10 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center text-red-500 shadow-inner">
                          <ArrowUpRight className="w-5 h-5" />
                        </div>
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-500 shadow-inner">
                          <ArrowDownRight className="w-5 h-5" />
                        </div>
                      )}
                    </div>
                    <div className="flex-1">
                      <div className="flex justify-between items-start mb-1.5">
                        <div>
                          <p className="text-base font-bold text-slate-200">
                            {item.type === 'sale' ? 'Purchase (Credit)' : 'Payment Received'}
                          </p>
                          <p className="text-xs font-mono text-slate-500 mt-0.5">
                            {new Date(item.created_at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
                            {item.reference && ` · ${item.reference}`}
                          </p>
                        </div>
                        <p className={`text-lg font-bold ${item.type === 'sale' ? 'text-red-400' : 'text-emerald-400'}`}>
                          {item.type === 'sale' ? '+' : '-'}{formatPKR(item.amount)}
                        </p>
                      </div>
                      {item.details && (
                        <p className="text-sm text-slate-300 mt-3 bg-slate-900/60 p-3 rounded-lg border border-slate-700/50 leading-relaxed shadow-inner">
                          {item.details}
                        </p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
            
            <div className="p-4 border-t border-slate-800 bg-slate-800/30 flex justify-end shrink-0">
              <button 
                onClick={() => setShowHistoryModal(false)}
                className="px-8 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl transition-colors shadow-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
