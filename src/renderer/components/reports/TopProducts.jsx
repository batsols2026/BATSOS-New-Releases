import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Chart, registerables } from 'chart.js';
import DataTable from '../DataTable';
import DateRangePicker from '../DateRangePicker';
import { formatPKR, formatQty } from '../../utils/formatPKR';
import { getAllTime } from '../../utils/dateHelpers';

Chart.register(...registerables);

export default function TopProducts() {
  const [range, setRange]   = useState(getAllTime());
  const [sortBy, setSortBy] = useState('revenue');
  const [data, setData]     = useState([]);
  const [loading, setLoading] = useState(true);
  const chartRef  = useRef(null);
  const chartInst = useRef(null);

  const load = useCallback(async () => {
    if (!window.api?.getTopProducts) return;
    setLoading(true);
    try {
      const res = await window.api.getTopProducts({
        start:   range.start,
        end:     range.end,
        sort_by: sortBy,
        limit:   10,
      });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [range, sortBy]);

  useEffect(() => { load(); }, [load]);

  // Chart.js horizontal bar
  useEffect(() => {
    if (!data.length || !chartRef.current) return;
    if (chartInst.current) chartInst.current.destroy();

    const top10    = data.slice(0, 10);
    const labels   = top10.map(r => r.name.length > 20 ? r.name.slice(0, 20) + '…' : r.name);
    const values   = top10.map(r => sortBy === 'units' ? r.units_sold : r.revenue / 100);

    chartInst.current = new Chart(chartRef.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: sortBy === 'units' ? 'Units Sold' : 'Revenue',
          data:   values,
          backgroundColor: 'rgba(26, 86, 219, 0.75)',
          borderColor:     '#1a56db',
          borderWidth: 1,
          borderRadius: 3,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => sortBy === 'units'
                ? ` ${ctx.parsed.x} units`
                : ` ${formatPKR(Math.round(ctx.parsed.x * 100))}`,
            },
          },
        },
        scales: {
          x: {
            grid:  { color: 'rgba(255,255,255,0.05)' },
            ticks: { color: '#94a3b8', font: { size: 11 } },
          },
          y: {
            grid:  { display: false },
            ticks: { color: '#94a3b8', font: { size: 11 } },
          },
        },
      },
    });
  }, [data, sortBy]);

  const columns = [
    { key: '_rank',       label: '#',       render: (_, __, i) => i + 1 },
    { key: 'name',        label: 'Product'  },
    { key: 'sku',         label: 'SKU',     render: v => <span className="font-mono text-xs text-surface-400">{v}</span> },
    { key: 'variants_sold', label: 'Versions', render: v => <span className="text-xs text-surface-400 truncate max-w-[120px] block">{v || '—'}</span> },
    { key: 'units_sold',  label: 'Units (net)', align: 'right', render: v => formatQty(v ?? 0) },
    { key: 'revenue',     label: 'Revenue', align: 'right', render: v => <span className="text-pkr font-medium">{formatPKR(v)}</span> },
    { key: 'avg_price',   label: 'Avg. Price', align: 'right', render: v => formatPKR(v || 0) },
  ];

  // Add index to rows
  const indexedData = data.map((r, i) => ({ ...r, _rank: i + 1, id: i }));

  return (
    <div className="space-y-5 animate-slide-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Top Products</h2>
          <p className="text-xs text-surface-400 mt-0.5">Best performing items by {sortBy}</p>
        </div>
        <div className="flex items-center gap-3 flex-wrap">
          {/* Sort toggle */}
          <div className="flex rounded-btn overflow-hidden border border-surface-600">
            {['revenue', 'units'].map(opt => (
              <button
                key={opt}
                onClick={() => setSortBy(opt)}
                className={`px-4 py-1.5 text-xs font-medium capitalize transition-colors ${
                  sortBy === opt
                    ? 'bg-brand-600 text-white'
                    : 'bg-surface-800 text-surface-300 hover:text-slate-100'
                }`}
              >
                By {opt}
              </button>
            ))}
          </div>
          <DateRangePicker value={range} onChange={setRange} />
        </div>
      </div>

      {/* Chart */}
      <div className="bg-surface-800 border border-surface-700 rounded-card p-5">
        <h3 className="text-sm font-semibold text-slate-200 mb-4">Top 10 — {sortBy === 'units' ? 'Units Sold' : 'Revenue'}</h3>
        <div className="relative h-64">
          {loading ? (
            <div className="absolute inset-0 bg-surface-900 rounded animate-skeleton" />
          ) : (
            <canvas ref={chartRef} />
          )}
        </div>
      </div>

      {/* Table */}
      <DataTable
        columns={columns}
        data={indexedData}
        loading={loading}
        pageSize={10}
        emptyMsg="No product data for this period."
      />
    </div>
  );
}
