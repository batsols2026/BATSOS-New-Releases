import React, { useEffect, useState, useCallback } from 'react';
import MetricCard from '../MetricCard';
import DataTable from '../DataTable';
import DateRangePicker from '../DateRangePicker';
import { formatPKR } from '../../utils/formatPKR';
import { getAllTime, formatDisplayDate } from '../../utils/dateHelpers';

export default function GstReport({ toast }) {
  const [range, setRange]         = useState(getAllTime());
  const [data, setData]           = useState(null);
  const [loading, setLoading]     = useState(true);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    if (!window.api?.getGstSummary) return;
    setLoading(true);
    try {
      const res = await window.api.getGstSummary({ start: range.start, end: range.end });
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { load(); }, [load]);

  const handleExportPdf = async () => {
    if (!window.api?.exportPdf) return;
    setExporting(true);
    try {
      const res = await window.api.exportPdf({ type: 'gst', start: range.start, end: range.end });
      if (res.success) toast?.success(`Report saved to ${res.filePath}`);
      else toast?.error(res.error || 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  // Calculate running totals for display
  let running = 0;
  const dailyWithRunning = (data?.daily_rows || []).map(r => {
    running += r.total_gst;
    return { ...r, id: r.sale_date, running_total: running };
  });

  const s = data?.summary || {};
  const store = data?.store || {};

  const taxLabel = store.tax_label || 'Tax';
  const columns = [
    { key: 'sale_date',    label: 'Date',       render: v => <span className="text-xs">{formatDisplayDate(v)}</span> },
    { key: 'gross_sales',  label: 'Gross Sales', align: 'right', render: v => formatPKR(v) },
    { key: 'total_gst',    label: `${taxLabel} Collected`, align: 'right', render: v => <span className="font-semibold text-slate-100">{formatPKR(v)}</span> },
    { key: 'running_total',label: 'Running Total', align: 'right', render: v => <span className="text-pkr font-medium">{formatPKR(v)}</span> },
  ];
  const byRate = data?.by_rate || [];

  const rangeLabel = range.start === range.end ? formatDisplayDate(range.start) : `${formatDisplayDate(range.start)} - ${formatDisplayDate(range.end)}`;

  return (
    <div className="space-y-6 animate-slide-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">{taxLabel} Report</h2>
          <p className="text-xs text-surface-400 mt-0.5">Tax collected on sales, by rate and by day</p>
        </div>
        <div className="flex items-center gap-3">
          <DateRangePicker value={range} onChange={setRange} />
          <button
            onClick={handleExportPdf}
            disabled={exporting}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl flex items-center gap-2 transition-all shadow-lg shadow-indigo-500/20 uppercase tracking-widest"
          >
            {exporting ? (
              <><span className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />Exporting…</>
            ) : (
              <>📄 Export PDF</>
            )}
          </button>
        </div>
      </div>

      {/* Store Info */}
      <div className="bg-indigo-600/10 border border-indigo-500/30 rounded-2xl px-5 py-4">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-sm">
          <div><span className="text-surface-500 text-[10px] font-bold uppercase tracking-widest">Store</span><p className="text-slate-200 font-bold mt-0.5">{store.name || '—'}</p></div>
          <div><span className="text-surface-500 text-[10px] font-bold uppercase tracking-widest">{store.tax_id_label || 'Tax ID'}</span><p className="text-slate-200 font-mono font-bold mt-0.5">{store.ntn || '-'}</p></div>
          <div><span className="text-surface-500 text-[10px] font-bold uppercase tracking-widest">{store.tax_id2_label || 'Reg. No.'}</span><p className="text-slate-200 font-mono font-bold mt-0.5">{store.strn || '-'}</p></div>
          <div><span className="text-surface-500 text-[10px] font-bold uppercase tracking-widest">Period</span><p className="text-slate-200 font-bold mt-0.5">{rangeLabel}</p></div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard icon="💰" label="Total Sales" value={formatPKR(s.total_sales || 0)} accent="bg-pkr/20" loading={loading} />
        <MetricCard icon="📋" label={`Total ${taxLabel}`} value={formatPKR(s.total_gst || 0)} accent="bg-danger/20" loading={loading} />
        {byRate.slice(0, 2).map(r => (
          <MetricCard key={r.tax_rate} icon="🏛" label={`${taxLabel} @ ${r.tax_rate}%`} value={formatPKR(r.tax)} accent="bg-amber-500/20" loading={loading} />
        ))}
      </div>

      {byRate.length > 0 && (
        <div className="bg-surface-800 border border-surface-700 rounded-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="text-[10px] uppercase text-surface-500 bg-surface-900/60">
              <tr><th className="text-left px-4 py-2">Rate</th><th className="text-right px-4 py-2">Sales</th><th className="text-right px-4 py-2">Taxable amount</th><th className="text-right px-4 py-2">{taxLabel}</th></tr>
            </thead>
            <tbody>
              {byRate.map(r => (
                <tr key={r.tax_rate} className="border-t border-surface-700">
                  <td className="px-4 py-2 text-slate-200">{r.tax_rate}%</td>
                  <td className="px-4 py-2 text-right text-slate-300">{r.sale_count}</td>
                  <td className="px-4 py-2 text-right text-slate-300">{formatPKR(r.taxable)}</td>
                  <td className="px-4 py-2 text-right text-slate-100 font-semibold">{formatPKR(r.tax)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Day-by-day table */}
      <DataTable
        columns={columns}
        data={dailyWithRunning}
        loading={loading}
        pageSize={31}
        emptyMsg="No sales recorded for this month."
      />
    </div>
  );
}
