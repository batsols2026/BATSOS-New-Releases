import React from 'react';

/**
 * MetricCard — reusable KPI summary card
 * Props:
 *   label    {string}   — card title
 *   value    {string}   — formatted value to display
 *   icon     {string}   — emoji or SVG string
 *   delta    {string}   — optional % change text
 *   deltaPos {boolean}  — true = green, false = red
 *   loading  {boolean}  — show skeleton pulse
 *   accent   {string}   — tailwind color class for the icon bg
 */
export default function MetricCard({ label, value, icon, delta, deltaPos, loading, accent = 'bg-brand-600/20' }) {
  if (loading) {
    return (
      <div className="bg-surface-800 border border-surface-700 rounded-card p-5 animate-skeleton">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-10 h-10 rounded-lg bg-surface-700" />
          <div className="h-3 w-24 rounded bg-surface-700" />
        </div>
        <div className="h-7 w-32 rounded bg-surface-700 mb-2" />
        <div className="h-3 w-16 rounded bg-surface-700" />
      </div>
    );
  }

  return (
    <div className="bg-surface-800 border border-surface-700 rounded-card p-5 hover:border-surface-500 transition-colors animate-fade-in">
      <div className="flex items-center justify-between mb-3">
        <div className={`w-10 h-10 rounded-lg ${accent} flex items-center justify-center text-xl`}>
          {icon}
        </div>
        {delta && (
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
            deltaPos
              ? 'bg-success-light/20 text-success'
              : 'bg-danger-light/20 text-danger'
          }`}>
            {deltaPos ? '▲' : '▼'} {delta}
          </span>
        )}
      </div>
      <p className="text-surface-400 text-xs font-medium uppercase tracking-wide mb-1">{label}</p>
      <p className="text-2xl font-semibold text-slate-100 font-mono">{value}</p>
    </div>
  );
}
