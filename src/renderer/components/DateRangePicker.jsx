import React, { useState } from 'react';
import { getToday, getThisWeek, getThisMonth, getLast30Days, getAllTime } from '../utils/dateHelpers';
import { Calendar, ChevronDown } from 'lucide-react';

const PRESETS = [
  { label: 'Today',      fn: getToday },
  { label: 'This Week',  fn: getThisWeek },
  { label: 'This Month', fn: getThisMonth },
  { label: 'Last 30 Days', fn: getLast30Days },
  { label: 'All Time',   fn: getAllTime },
];

/**
 * DateRangePicker — Dropdown preset selector + custom date inputs
 */
export default function DateRangePicker({ value, onChange }) {
  const [showCustom, setShowCustom] = useState(false);
  const [custom, setCustom] = useState({ start: value?.start || '', end: value?.end || '' });

  const currentLabel = PRESETS.find(p => {
    const r = p.fn();
    return r.start === value?.start && r.end === value?.end;
  })?.label || 'Custom Range';

  const applyPreset = (e) => {
    const label = e.target.value;
    if (label === 'custom') {
      setShowCustom(true);
      return;
    }
    const preset = PRESETS.find(p => p.label === label);
    if (preset) {
      setShowCustom(false);
      onChange(preset.fn());
    }
  };

  const applyCustom = () => {
    if (custom.start && custom.end && custom.start <= custom.end) {
      onChange({ start: custom.start, end: custom.end });
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative group">
        <select
          value={showCustom ? 'custom' : currentLabel}
          onChange={applyPreset}
          className="appearance-none bg-surface-800 border border-surface-600 text-surface-200 text-xs font-bold py-2 pl-9 pr-10 rounded-xl focus:outline-none focus:border-indigo-500 cursor-pointer hover:bg-surface-700 transition-all uppercase tracking-widest"
        >
          {PRESETS.map(p => <option key={p.label} value={p.label}>{p.label}</option>)}
          <option value="custom">Custom Range...</option>
        </select>
        <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-indigo-400 pointer-events-none" />
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-surface-500 pointer-events-none group-hover:text-indigo-400 transition-colors" />
      </div>

      {showCustom && (
        <div className="flex items-center gap-2 bg-surface-800/50 border border-surface-700/50 p-1.5 rounded-xl animate-in slide-in-from-left-2 duration-200">
          <input
            type="date"
            value={custom.start}
            max={custom.end || undefined}
            onChange={e => setCustom(v => ({ ...v, start: e.target.value }))}
            className="bg-surface-900 border border-surface-700 text-slate-100 text-[11px] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-indigo-500"
          />
          <span className="text-surface-500 text-[10px] font-bold uppercase">to</span>
          <input
            type="date"
            value={custom.end}
            min={custom.start || undefined}
            onChange={e => setCustom(v => ({ ...v, end: e.target.value }))}
            className="bg-surface-900 border border-surface-700 text-slate-100 text-[11px] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-indigo-500"
          />
          <button
            onClick={applyCustom}
            className="px-4 py-1.5 text-[11px] bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-bold transition-colors"
          >
            APPLY
          </button>
        </div>
      )}
    </div>
  );
}
