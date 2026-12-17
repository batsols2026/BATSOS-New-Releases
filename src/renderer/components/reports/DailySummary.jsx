import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Chart, registerables } from 'chart.js';
import MetricCard from '../MetricCard';
import DateRangePicker from '../DateRangePicker';
import { formatPKR, formatPKRShort, formatQty, getCurrencySymbol } from '../../utils/formatPKR';
import { getAllTime } from '../../utils/dateHelpers';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useStoreSettings } from '../../hooks/useStoreSettings';
import { variantLabel } from '../../utils/variantLabel';

Chart.register(...registerables);

export default function DailySummary() {
  const { can } = useAuth();
  const canSeeProfit = can('view_cost_profit');
  const settings = useStoreSettings();
  const taxLabel = settings?.tax_label || 'Tax';
  const [range, setRange]     = useState(getAllTime());
  const [data, setData]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const chartRef  = useRef(null);
  const chartInst = useRef(null);

  const load = useCallback(async () => {
    if (!window.api?.getDailySummary) return;
    setLoading(true);
    setError(null);
    try {
      const res = await window.api.getDailySummary({ start: range.start, end: range.end });
      setData(res);
    } catch (e) {
      console.error('[DailySummary] load error:', e);
      setError(e.message || 'Failed to load summary data.');
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { load(); }, [load]);

  // Auto-refresh every 30 s so new sales appear without manual navigation
  useEffect(() => {
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [load]);


  // Build / update Chart.js bar chart
  useEffect(() => {
    if (!data || !chartRef.current) return;

    const hourly = data.hourly_breakdown || [];
    // Fill all hours 9-20 with 0 if no data
    const hours = Array.from({ length: 12 }, (_, i) => i + 9);
    const revenues = hours.map(h => {
      const entry = hourly.find(r => r.hour === h);
      return entry ? entry.revenue / 100 : 0;
    });

    const labels = hours.map(h => {
      const ampm = h >= 12 ? 'PM' : 'AM';
      const h12  = h > 12 ? h - 12 : h;
      return `${h12}${ampm}`;
    });

    if (chartInst.current) chartInst.current.destroy();

    const peaked = Math.max(...revenues);

    chartInst.current = new Chart(chartRef.current, {
      type: 'bar',
      data: {
        labels,
        datasets: [{
          label: 'Revenue',
          data: revenues,
          backgroundColor: revenues.map(v =>
            v === peaked && peaked > 0 ? 'rgba(16, 185, 129, 0.85)' : 'rgba(26, 86, 219, 0.7)'
          ),
          borderColor: revenues.map(v =>
            v === peaked && peaked > 0 ? '#10b981' : '#1a56db'
          ),
          borderWidth: 1,
          borderRadius: 4,
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => ` ${formatPKR(Math.round(ctx.parsed.y * 100))}`,
            },
          },
        },
        scales: {
          x: {
            grid: { color: 'rgba(255,255,255,0.05)' },
            ticks: { color: '#94a3b8', font: { size: 11 } },
          },
          y: {
            grid: { color: 'rgba(255,255,255,0.05)' },
            ticks: {
              color: '#94a3b8',
              font: { size: 11 },
              callback: v => `${getCurrencySymbol()} ${formatPKRShort(v * 100)}`,
            },
            beginAtZero: true,
          },
        },
      },
    });
  }, [data]);

  const d = data || {};

  return (
    <div className="space-y-6 animate-slide-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Summary</h2>
          <p className="text-xs text-surface-400 mt-0.5">
            {range.start === range.end ? range.start : `${range.start} → ${range.end}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <DateRangePicker value={range} onChange={setRange} />
          <button
            onClick={load}
            disabled={loading}
            title="Refresh now"
            className="p-2 rounded-lg border border-slate-700 bg-slate-800 text-slate-400 hover:text-white hover:bg-slate-700 transition-all disabled:opacity-40"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl px-4 py-3 text-sm">
          ⚠ {error}
        </div>
      )}

      {/* Metric Cards — 3×3 grid */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <MetricCard icon="💰" label="Net Revenue (after returns)" value={formatPKR(d.net_revenue ?? d.total_revenue)} accent="bg-pkr/20" loading={loading} />
        {canSeeProfit && <MetricCard icon="📈" label="Gross Profit"         value={formatPKR(d.gross_profit)}  accent="bg-emerald-500/20" loading={loading} />}
        {canSeeProfit && <MetricCard icon="📦" label="Cost of Goods (COGS)" value={formatPKR(d.total_cost)}    accent="bg-slate-700/20"  loading={loading} />}
        <MetricCard icon="🧾" label="Transactions"      value={String(d.transaction_count ?? 0)} accent="bg-brand-600/20" loading={loading} />
        <MetricCard icon="🛒" label="Units Sold (net)"  value={formatQty(d.items_sold ?? 0)}     accent="bg-purple-500/20" loading={loading} />
        <MetricCard icon="💸" label="Total Discounts"   value={formatPKR(d.total_discount)}    accent="bg-rose-500/20"   loading={loading} />
        <MetricCard icon="🏦" label={`${taxLabel} Collected`} value={formatPKR(d.total_gst)}   accent="bg-amber-500/20"  loading={loading} />
        <MetricCard icon="📊" label="Avg. Transaction"  value={formatPKR(d.avg_transaction)}    accent="bg-info/20"    loading={loading} />
        <MetricCard
          icon="↩"
          label="Returns"
          value={`${d.return_count || 0} (${formatPKR(d.returns_total || 0)})`}
          accent="bg-amber-500/20"
          loading={loading}
        />
        <MetricCard
          icon="🚫"
          label="Voids"
          value={`${d.void_count || 0} (${formatPKR(d.void_total || 0)})`}
          accent="bg-danger/20"
          loading={loading}
        />
      </div>

      {/* Hourly Revenue Chart & Low Stock alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-surface-800 border border-surface-700 rounded-card p-5">
          <h3 className="text-sm font-semibold text-slate-200 mb-4">
            Hourly Revenue Trend
            <span className="ml-2 text-xs text-success font-normal">● Peak hour highlighted</span>
          </h3>
          <div className="relative h-56">
            {loading ? (
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="w-full h-full bg-surface-900 rounded animate-skeleton" />
              </div>
            ) : (
              <canvas ref={chartRef} />
            )}
          </div>
        </div>

        <div className="bg-surface-800 border border-surface-700 rounded-card p-5 flex flex-col">
          <h3 className="text-sm font-semibold text-slate-200 mb-4 flex items-center gap-2">
            <span className="text-amber-500 text-lg">⚠</span> Low Stock Alerts
          </h3>
          <div className="flex-1 overflow-y-auto space-y-2 max-h-56 custom-scrollbar pr-1">
            {loading ? (
              [...Array(4)].map((_, i) => <div key={i} className="h-10 bg-surface-900 rounded animate-skeleton" />)
            ) : data?.low_stock?.length > 0 ? (
              data.low_stock.map((item, i) => (
                <div key={i} className="flex items-center justify-between p-2.5 bg-surface-900/50 rounded-lg border border-surface-700">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-200 truncate">{item.name}</p>
                    {variantLabel(item) && <p className="text-[10px] text-slate-500 uppercase">{variantLabel(item)}</p>}
                  </div>
                  <div className={`text-xs font-bold px-2 py-0.5 rounded shrink-0 ${item.stock <= 0 ? 'bg-red-500/20 text-red-400' : 'bg-amber-500/20 text-amber-400'}`}>
                    {formatQty(item.stock)}{item.unit && item.unit !== 'pcs' ? ` ${item.unit}` : ''} left
                  </div>
                </div>
              ))
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-surface-500 py-4">
                <span className="text-2xl mb-1">✅</span>
                <p className="text-xs">All items in stock</p>
              </div>
            )}
          </div>
          {!loading && data?.low_stock?.length > 5 && (
            <p className="text-[10px] text-surface-500 text-center mt-3 italic">+{data.low_stock.length - 5} more items low on stock</p>
          )}
        </div>
      </div>
    </div>
  );
}
