import React, { useEffect, useState, useCallback } from 'react';
import DataTable from '../DataTable';
import DateRangePicker from '../DateRangePicker';
import { formatPKR } from '../../utils/formatPKR';
import { getAllTime } from '../../utils/dateHelpers';

export default function CashierPerformance() {
  const [range, setRange] = useState(getAllTime());
  const [data, setData]   = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!window.api?.getCashierPerformance) return;
    setLoading(true);
    try {
      const res = await window.api.getCashierPerformance({ start: range.start, end: range.end });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { load(); }, [load]);

  // Totals row
  const totals = data.reduce(
    (acc, r) => ({
      transaction_count: acc.transaction_count + (r.transaction_count || 0),
      total_revenue:     acc.total_revenue     + (r.total_revenue || 0),
      void_count:        acc.void_count        + (r.void_count || 0),
    }),
    { transaction_count: 0, total_revenue: 0, void_count: 0 }
  );

  const columns = [
    {
      key: 'cashier_name', label: 'Staff',
      render: v => (
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-brand-600/30 border border-brand-500/30 flex items-center justify-center text-xs font-bold text-brand-300">
            {v?.[0]?.toUpperCase()}
          </div>
          <span>{v}</span>
        </div>
      ),
    },
    { key: 'transaction_count', label: 'Transactions', align: 'right' },
    {
      key: 'total_revenue', label: 'Revenue', align: 'right',
      render: v => <span className="text-pkr font-semibold">{formatPKR(v)}</span>,
    },
    {
      key: 'avg_transaction', label: 'Avg. Transaction', align: 'right',
      render: v => formatPKR(v || 0),
    },
    {
      key: 'void_count', label: 'Voids', align: 'right',
      render: v => (
        <span className={v > 0 ? 'text-danger font-medium' : 'text-surface-500'}>
          {v}
        </span>
      ),
    },
  ];

  const indexedData = data.map((r, i) => ({ ...r, id: i }));

  return (
    <div className="space-y-5 animate-slide-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Staff Sales Performance</h2>
          <p className="text-xs text-surface-400 mt-0.5">{data.length} cashiers in selected period</p>
        </div>
        <DateRangePicker value={range} onChange={setRange} />
      </div>

      {/* Summary strip */}
      {!loading && data.length > 0 && (
        <div className="grid grid-cols-3 gap-4 animate-fade-in">
          {[
            { label: 'Total Transactions', value: totals.transaction_count.toLocaleString() },
            { label: 'Total Revenue',      value: formatPKR(totals.total_revenue) },
            { label: 'Total Voids',        value: totals.void_count.toLocaleString() },
          ].map(item => (
            <div key={item.label} className="bg-surface-800 border border-surface-700 rounded-card px-5 py-3 text-center">
              <p className="text-xs text-surface-400 uppercase tracking-wider mb-1">{item.label}</p>
              <p className="text-xl font-semibold text-slate-100 font-mono">{item.value}</p>
            </div>
          ))}
        </div>
      )}

      <DataTable
        columns={columns}
        data={indexedData}
        loading={loading}
        pageSize={20}
        emptyMsg="No cashier activity in this period."
      />
    </div>
  );
}
