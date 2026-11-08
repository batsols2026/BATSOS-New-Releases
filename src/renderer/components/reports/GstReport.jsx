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
      if (res.success) toast?.success(`GST report saved to ${res.filePath}`);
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

  const columns = [
    { key: 'sale_date',    label: 'Date',       render: v => <span className="text-xs">{formatDisplayDate(v)}</span> },
    { key: 'gross_sales',  label: 'Gross Sales', align: 'right', render: v => formatPKR(v) },
    { key: 'gst_17',       label: 'GST @17%',    align: 'right', render: v => <span className="text-amber-400">{formatPKR(v)}</span> },
    { key: 'gst_8',        label: 'GST @8%',     align: 'right', render: v => <span className="text-amber-300">{formatPKR(v)}</span> },
    { key: 'total_gst',    label: 'Total GST',   align: 'right', render: v => <span className="font-semibold text-slate-100">{formatPKR(v)}</span> },
    { key: 'running_total',label: 'Running Total', align: 'right', render: v => <span className="text-pkr font-medium">{formatPKR(v)}</span> },
  ];

  const rangeLabel = range.start === range.end ? formatDisplayDate(range.start) : `${formatDisplayDate(range.start)} - ${formatDisplayDate(range.end)}`;

  return (
    <div className="space-y-6 animate-slide-up">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">GST Report</h2>
          <p className="text-xs text-surface-400 mt-0.5">FBR-compliant tax summary</p>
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
          <div><span className="text-surface-500 text-[10px] font-bold uppercase tracking-widest">NTN</span><p className="text-slate-200 font-mono font-bold mt-0.5">{store.ntn || '—'}</p></div>
          <div><span className="text-surface-500 text-[10px] font-bold uppercase tracking-widest">STRN</span><p className="text-slate-200 font-mono font-bold mt-0.5">{store.strn || '—'}</p></div>
          <div><span className="text-surface-500 text-[10px] font-bold uppercase tracking-widest">Period</span><p className="text-slate-200 font-bold mt-0.5">{rangeLabel}</p></div>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard icon="💰" label="Total Taxable Sales" value={formatPKR(s.total_sales || 0)} accent="bg-pkr/20"       loading={loading} />
        <MetricCard icon="🏛" label="GST @ 17%"           value={formatPKR(s.gst_17 || 0)}      accent="bg-amber-500/20"  loading={loading} />
        <MetricCard icon="🏛" label="GST @ 8%"            value={formatPKR(s.gst_8 || 0)}       accent="bg-amber-400/20"  loading={loading} />
        <MetricCard icon="📋" label="Total GST Liability"  value={formatPKR(s.total_gst || 0)}   accent="bg-danger/20"     loading={loading} />
      </div>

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
