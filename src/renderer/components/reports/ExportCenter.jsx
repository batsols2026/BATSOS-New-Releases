import React, { useState } from 'react';
import { getToday, getAllTime } from '../../utils/dateHelpers';
import DateRangePicker from '../DateRangePicker';

const EXPORTS = [
  {
    id: 'daily-pdf',
    icon: '📅',
    title: 'Summary',
    desc: 'Metric cards + hourly chart for selected date range',
    format: 'PDF',
    color: 'brand',
  },
  {
    id: 'transactions-pdf',
    icon: '🧾',
    title: 'Transaction History',
    desc: 'Complete transaction log in tabular format',
    format: 'PDF',
    color: 'success',
  },
  {
    id: 'gst-pdf',
    icon: '🏛',
    title: 'Tax Report',
    desc: 'Tax collected by rate and day, with your tax IDs',
    format: 'PDF',
    color: 'amber',
  },
  {
    id: 'products-pdf',
    icon: '📦',
    title: 'Top Products',
    desc: 'Product performance analysis table',
    format: 'PDF',
    color: 'purple',
  },
  {
    id: 'cashier-pdf',
    icon: '👤',
    title: 'Staff Sales Report',
    desc: 'Sales, averages and voids per staff member',
    format: 'PDF',
    color: 'teal',
  },
];

const FORMAT_BADGE = {
  PDF: 'bg-danger/20 text-danger border border-danger/30',
  CSV: 'bg-success/20 text-success border border-success/30',
};

const COLOR_ACCENT = {
  brand:   'bg-brand-600/20 border-brand-500/40 hover:border-brand-400',
  success: 'bg-success/10 border-success/30 hover:border-success/60',
  amber:   'bg-amber-500/10 border-amber-500/30 hover:border-amber-400',
  purple:  'bg-purple-500/10 border-purple-500/30 hover:border-purple-400',
  teal:    'bg-teal-500/10 border-teal-500/30 hover:border-teal-400',
};

export default function ExportCenter({ toast }) {
  const [loading, setLoading] = useState({});
  const [dateRange, setDateRange] = useState(getAllTime());

  const setL = (id, val) => setLoading(l => ({ ...l, [id]: val }));

  const handleExport = async (exp) => {
    if (!window.api) return;
    setL(exp.id, true);
    try {
      let res;
      if (exp.id === 'daily-pdf') {
        res = await window.api.exportPdf({ type: 'daily', start: dateRange.start, end: dateRange.end });
      } else if (exp.id === 'transactions-pdf') {
        res = await window.api.exportPdf({ type: 'transactions', start: dateRange.start, end: dateRange.end });
      } else if (exp.id === 'gst-pdf') {
        res = await window.api.exportPdf({ type: 'gst', start: dateRange.start, end: dateRange.end });
      } else if (exp.id === 'products-pdf') {
        res = await window.api.exportPdf({ type: 'products', start: dateRange.start, end: dateRange.end });
      } else if (exp.id === 'cashier-pdf') {
        res = await window.api.exportPdf({ type: 'cashier', start: dateRange.start, end: dateRange.end });
      }

      if (res?.success) {
        toast?.success(`Exported successfully → ${res.filePath}`);
      } else if (res?.error && res.error !== 'Cancelled.') {
        toast?.error(res.error);
      }
    } catch (e) {
      toast?.error('Export failed: ' + e.message);
    } finally {
      setL(exp.id, false);
    }
  };

  return (
    <div className="space-y-6 animate-slide-up">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">Export Center</h2>
        <p className="text-xs text-surface-400 mt-0.5">Select date range and download reports as PDF</p>
      </div>

      <div className="border border-slate-700 rounded-xl bg-slate-800/30 p-4">
        <label className="text-xs font-semibold text-slate-300 mb-3 block">SELECT DATE RANGE</label>
        <DateRangePicker value={dateRange} onChange={setDateRange} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {EXPORTS.map(exp => (
          <div
            key={exp.id}
            className={`rounded-card border p-5 transition-all ${COLOR_ACCENT[exp.color] || COLOR_ACCENT.brand}`}
          >
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{exp.icon}</span>
                <div>
                  <p className="text-sm font-semibold text-slate-100">{exp.title}</p>
                  <p className="text-xs text-surface-400 mt-0.5 max-w-xs">{exp.desc}</p>
                </div>
              </div>
              <span className={`text-xs px-2 py-0.5 rounded font-bold uppercase ${FORMAT_BADGE[exp.format]}`}>
                {exp.format}
              </span>
            </div>
            <button
              onClick={() => handleExport(exp)}
              disabled={loading[exp.id]}
              className={`w-full mt-2 py-2 text-sm font-medium rounded-btn transition-all flex items-center justify-center gap-2 ${
                loading[exp.id]
                  ? 'bg-surface-700 text-surface-400 cursor-not-allowed'
                  : 'bg-surface-700 hover:bg-surface-600 border border-surface-600 hover:border-surface-500 text-slate-200'
              }`}
            >
              {loading[exp.id] ? (
                <>
                  <span className="w-4 h-4 border-2 border-surface-400/30 border-t-surface-300 rounded-full animate-spin" />
                  Generating…
                </>
              ) : (
                <>⬇ Download {exp.format}</>
              )}
            </button>
          </div>
        ))}
      </div>

      {/* Info box */}
      <div className="bg-surface-800/50 border border-surface-700 rounded-card p-4 text-xs text-surface-400 leading-relaxed">
        <p className="font-semibold text-surface-300 mb-1">ℹ Export Notes</p>
        <ul className="space-y-1 list-disc list-inside">
          <li>CSV files include a UTF-8 BOM for correct display in Excel and LibreOffice.</li>
          <li>PDF reports include Store Name, NTN, and STRN in the header for FBR compliance.</li>
          <li>All exports use the current system date/month as the default range. Use the individual report panels to filter first, then export from there for custom ranges.</li>
          <li>FBR invoice numbers are never omitted, even from voided transactions.</li>
        </ul>
      </div>
    </div>
  );
}
