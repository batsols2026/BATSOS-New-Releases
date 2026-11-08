import React, { useEffect, useState } from 'react';
import { DollarSign, ArrowUpRight, ArrowDownRight, TrendingUp, Activity, Clock, BarChart3 } from 'lucide-react';
import { formatPKR } from '../../utils/formatPKR';
import DateRangePicker from '../DateRangePicker';
import { getAllTime } from '../../utils/dateHelpers';

export default function LedgerDashboard() {
  const [overview, setOverview] = useState({
    totalReceivables: 0,
    totalPayables: 0,
    cashIn: 0,
    cashOut: 0,
    netReceivables: 0,
    netCashFlow: 0
  });
  const [activity, setActivity] = useState([]);
  const [dateRange, setDateRange] = useState(getAllTime());
  const [loading, setLoading] = useState(true);

  // Fetch ledger overview
  const fetchOverview = async () => {
    setLoading(true);
    try {
      const params = dateRange.start === '2000-01-01'
        ? { start: null, end: null }
        : { start: dateRange.start, end: dateRange.end };
      if (!window.api?.posGetLedgerOverviewFiltered) {
        console.error('[Dashboard] posGetLedgerOverviewFiltered not available');
        setLoading(false);
        return;
      }
      const res = await window.api.posGetLedgerOverviewFiltered(params || {});
      if (res && typeof res === 'object') {
        setOverview(res);
      } else {
        console.error('[Dashboard] Failed to fetch overview:', res);
      }
    } catch (err) {
      console.error('[Dashboard] Error fetching overview:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
    if (window.api?.posGetRecentLedgerActivity) {
      window.api.posGetRecentLedgerActivity().then(res => {
        if (res?.success) setActivity(res.data || []);
      }).catch(() => {});
    }
  }, [dateRange]);

  const cards = [
    { label: 'Total Receivables', value: overview?.totalReceivables, icon: ArrowDownRight, color: 'amber', desc: 'Owed by customers' },
    { label: 'Total Payables', value: overview?.totalPayables, icon: ArrowUpRight, color: 'rose', desc: 'Owed to suppliers' },
    { label: 'Cash In', value: overview?.cashIn, icon: TrendingUp, color: 'emerald', desc: 'Actual cash received' },
    { label: 'Cash Out', value: overview?.cashOut, icon: DollarSign, color: 'indigo', desc: 'Actual cash spent' },
    { label: 'Net Receivables', value: overview?.netReceivables, icon: BarChart3, color: 'cyan', desc: 'Receivables minus payables' },
    { label: 'Net Cashflow', value: overview?.netCashFlow, icon: TrendingUp, color: 'purple', desc: 'Cash in minus cash out' },
  ];

  const colorMap = {
    amber: { bg: 'bg-amber-500/10', border: 'border-amber-500/20', text: 'text-amber-400', icon: 'text-amber-500' },
    rose: { bg: 'bg-rose-500/10', border: 'border-rose-500/20', text: 'text-rose-400', icon: 'text-rose-500' },
    emerald: { bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', text: 'text-emerald-400', icon: 'text-emerald-500' },
    indigo: { bg: 'bg-indigo-500/10', border: 'border-indigo-500/20', text: 'text-indigo-400', icon: 'text-indigo-500' },
    cyan: { bg: 'bg-cyan-500/10', border: 'border-cyan-500/20', text: 'text-cyan-400', icon: 'text-cyan-500' },
    purple: { bg: 'bg-purple-500/10', border: 'border-purple-500/20', text: 'text-purple-400', icon: 'text-purple-500' },
  };

  const typeLabel = (type) => {
    const map = {
      cash_sale: 'Cash Sale', card_sale: 'Card Sale', credit_sale: 'Credit Sale',
      partial_payment: 'Partial Payment', full_payment: 'Khata Payment',
      supplier_purchase: 'Supplier Purchase', supplier_payment: 'Supplier Payment',
      advance_deposit: 'Advance Deposit', installment_payment: 'Installment',
      adjustment_increase: 'Adjustment +', adjustment_decrease: 'Adjustment -',
      expense: 'Expense',
    };
    return map[type] || type?.replace(/_/g, ' ') || 'Transaction';
  };

  const isIncoming = (type) =>
    ['cash_sale', 'card_sale', 'full_payment', 'partial_payment', 'advance_deposit', 'installment_payment'].includes(type);

  return (
    <div className="space-y-6">
      {/* Date Range Filter */}
      <DateRangePicker value={dateRange} onChange={setDateRange} />

      {/* KPI Cards - 6 columns */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map(card => {
          const c = colorMap[card.color];
          const Icon = card.icon;
          return (
            <div key={card.label} className={`${c.bg} border ${c.border} rounded-2xl p-5 transition-all hover:scale-[1.02]`}>
              <div className="flex items-center justify-between mb-3">
                <p className="text-[10px] uppercase font-bold tracking-widest text-slate-500">{card.label}</p>
                <div className={`w-8 h-8 rounded-xl ${c.bg} flex items-center justify-center`}>
                  <Icon className={`w-4 h-4 ${c.icon}`} />
                </div>
              </div>
              <p className={`text-2xl font-bold ${c.text}`}>{card.value != null ? formatPKR(card.value) : '—'}</p>
              <p className="text-xs text-slate-500 mt-1">{card.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Recent Activity */}
      <div className="bg-slate-800/30 border border-slate-700/50 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-700/50 flex items-center gap-2">
          <Activity className="w-4 h-4 text-indigo-400" />
          <h3 className="text-sm font-bold text-slate-200">Recent Transactions</h3>
        </div>
        <div className="divide-y divide-slate-800">
          {activity.length === 0 ? (
            <div className="px-5 py-10 text-center text-slate-500 text-sm">No transactions yet. Start by making a sale at the Register.</div>
          ) : (
            activity.slice(0, 10).map(item => (
              <div key={item.id} className="px-5 py-3 flex items-center gap-4 hover:bg-slate-800/30 transition-colors">
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isIncoming(item.type) ? 'bg-emerald-500/10 text-emerald-500' : 'bg-amber-500/10 text-amber-500'}`}>
                  {isIncoming(item.type) ? <ArrowDownRight className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-200 truncate">{typeLabel(item.type)}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {item.customer_name || item.supplier_name || 'System'}
                    {item.reference && ` · ${item.reference}`}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className={`text-sm font-bold ${isIncoming(item.type) ? 'text-emerald-400' : 'text-amber-400'}`}>{formatPKR(Math.abs(item.amount))}</p>
                  <p className="text-[10px] text-slate-600 flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" />
                    {new Date(item.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
