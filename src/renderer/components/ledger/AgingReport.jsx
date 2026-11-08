import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, User, Truck } from 'lucide-react';
import { formatPKR } from '../../utils/formatPKR';

const BUCKETS = [
  { key: '0-30', label: '0–30 Days', color: 'emerald', desc: 'Recent' },
  { key: '31-60', label: '31–60 Days', color: 'amber', desc: 'Overdue' },
  { key: '61-90', label: '61–90 Days', color: 'orange', desc: 'At Risk' },
  { key: '90+', label: '90+ Days', color: 'rose', desc: 'Critical' },
];

const colorMap = {
  emerald: { bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', text: 'text-emerald-400', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' },
  amber: { bg: 'bg-amber-500/10', border: 'border-amber-500/20', text: 'text-amber-400', badge: 'bg-amber-500/20 text-amber-300 border-amber-500/30' },
  orange: { bg: 'bg-orange-500/10', border: 'border-orange-500/20', text: 'text-orange-400', badge: 'bg-orange-500/20 text-orange-300 border-orange-500/30' },
  rose: { bg: 'bg-rose-500/10', border: 'border-rose-500/20', text: 'text-rose-400', badge: 'bg-rose-500/20 text-rose-300 border-rose-500/30' },
};

function BucketGrid({ buckets }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {BUCKETS.map(b => {
        const c = colorMap[b.color];
        const items = buckets[b.key] || [];
        const total = items.reduce((a, i) => a + (i.balance || i.outstandingBalance || 0), 0);
        return (
          <div key={b.key} className={`${c.bg} border ${c.border} rounded-2xl p-4`}>
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${c.badge} whitespace-nowrap`}>{b.label}</span>
              <span className="text-[10px] text-slate-500 whitespace-nowrap">{items.length}</span>
            </div>
            <p className={`text-xl font-bold ${c.text} mb-0.5`}>{formatPKR(total)}</p>
            <p className="text-xs text-slate-500">{b.desc}</p>
          </div>
        );
      })}
    </div>
  );
}

export default function AgingReport() {
  const [tab, setTab] = useState('customers');
  const [custBuckets, setCustBuckets] = useState({ '0-30': [], '31-60': [], '61-90': [], '90+': [] });
  const [suppBuckets, setSuppBuckets] = useState({ '0-30': [], '31-60': [], '61-90': [], '90+': [] });

  useEffect(() => {
    if (window.api?.posGetAgingReport) {
      window.api.posGetAgingReport().then(res => {
        if (res?.success) setCustBuckets(res.data);
      });
    }
    if (window.api?.posGetSupplierAging) {
      window.api.posGetSupplierAging().then(res => {
        if (res?.success) setSuppBuckets(res.data);
      });
    }
  }, []);

  const activeBuckets = tab === 'customers' ? custBuckets : suppBuckets;
  const totalAmount = Object.values(activeBuckets).flat().reduce((a, c) => a + (c.balance || c.outstandingBalance || 0), 0);
  const totalCount = Object.values(activeBuckets).flat().length;
  const entityLabel = tab === 'customers' ? 'debtor' : 'supplier';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-400" /> AGING
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {tab === 'customers' ? 'Customer debts bucketed by days overdue.' : 'Supplier payables bucketed by days since last payment.'}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase font-bold tracking-widest text-slate-500">Total Outstanding</p>
          <p className="text-xl font-bold text-amber-400">{formatPKR(totalAmount)}</p>
          <p className="text-xs text-slate-500">{totalCount} {entityLabel}{totalCount !== 1 ? 's' : ''}</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-800/50 border border-slate-700/50 rounded-xl p-1 w-fit">
        <button
          onClick={() => setTab('customers')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${tab === 'customers' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
        >
          <User className="w-4 h-4" /> Customer Receivables
        </button>
        <button
          onClick={() => setTab('suppliers')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${tab === 'suppliers' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-200'}`}
        >
          <Truck className="w-4 h-4" /> Supplier Payables
        </button>
      </div>

      <BucketGrid buckets={activeBuckets} />

      {/* Detailed Lists */}
      {BUCKETS.map(b => {
        const c = colorMap[b.color];
        const items = activeBuckets[b.key] || [];
        if (items.length === 0) return null;
        return (
          <div key={b.key} className="bg-slate-800/30 border border-slate-700/50 rounded-2xl overflow-hidden">
            <div className={`px-5 py-3 border-b border-slate-700/50 flex items-center justify-between ${c.bg}`}>
              <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
                <Clock className="w-4 h-4" /> {b.label} — {b.desc}
              </h3>
              <span className={`text-xs font-bold ${c.text}`}>{items.length} {entityLabel}{items.length !== 1 ? 's' : ''}</span>
            </div>
            <div className="divide-y divide-slate-800">
              {items.map(item => {
                const isSupplier = tab === 'suppliers';
                const amount = isSupplier ? item.outstandingBalance : item.balance;
                const subtext = isSupplier
                  ? `${Math.floor(item.daysSincePayment || 0)} days since last payment`
                  : `${Math.floor(item.days_since_last_sale || 0)} days since last activity`;
                return (
                  <div key={item.id} className="px-5 py-3 flex items-center gap-4 hover:bg-slate-800/30 transition-colors">
                    <div className="w-9 h-9 rounded-full bg-slate-700/50 border border-slate-600 flex items-center justify-center shrink-0">
                      {isSupplier ? <Truck className="w-4 h-4 text-slate-400" /> : <User className="w-4 h-4 text-slate-400" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-slate-200">{item.name}</p>
                      <p className="text-xs text-slate-500">{subtext}</p>
                    </div>
                    <p className={`text-lg font-bold ${c.text}`}>{formatPKR(amount)}</p>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      {totalCount === 0 && (
        <div className="bg-slate-800/30 border border-slate-700/50 rounded-2xl px-5 py-12 text-center">
          <AlertTriangle className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
          <p className="text-slate-300 font-semibold">All clear — no outstanding balances</p>
          <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
            {tab === 'customers'
              ? 'Customers with unpaid credit will appear here once balances are recorded in Ledger.'
              : 'Suppliers with pending purchase payments will appear here once bulk purchases are recorded.'}
          </p>
        </div>
      )}
    </div>
  );
}
