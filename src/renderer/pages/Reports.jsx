import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../hooks/useToast';
import { ToastContainer } from '../components/Toast';
import DailySummary      from '../components/reports/DailySummary';
import SalesHistory      from '../components/reports/SalesHistory';
import TopProducts       from '../components/reports/TopProducts';
import CashierPerformance from '../components/reports/CashierPerformance';
import GstReport         from '../components/reports/GstReport';
import ExportCenter      from '../components/reports/ExportCenter';
import { useStoreSettings } from '../hooks/useStoreSettings';

export default function Reports() {
  const { can } = useAuth();
  const [activeTab, setActiveTab] = useState('daily');
  const { toasts, toast, dismiss } = useToast();
  const settings = useStoreSettings();
  const taxLabel = settings?.tax_label || 'Tax';

  if (!can('reports')) {
    return <Navigate to="/" replace />;
  }

  const TABS = [
    { id: 'daily',    label: 'Analytics',         icon: '📊' },
    { id: 'history',  label: 'Sales History',     icon: '🧾' },
    { id: 'products', label: 'Top Products',      icon: '📦' },
    { id: 'cashiers', label: 'Staff Sales',       icon: '👤' },
    { id: 'gst',      label: `${taxLabel} Report`, icon: '🏛' },
    { id: 'export',   label: 'Export Center',     icon: '⬇' },
  ];

  return (
    <div className="flex h-full bg-surface-900 overflow-hidden">
      <aside className="w-48 xl:w-56 flex-shrink-0 bg-surface-950 border-r border-surface-800 flex flex-col">
        <div className="px-5 py-5 border-b border-surface-800">
          <div className="flex items-center gap-2.5">
            <div><p className="text-sm font-semibold text-slate-100 leading-none tracking-widest uppercase">Reports</p></div>
          </div>
        </div>
        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {TABS.map(tab => (
            <button key={tab.id} onClick={() => setActiveTab(tab.id)}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all text-left ${activeTab === tab.id ? 'bg-brand-600/20 text-brand-600 border border-brand-500/30' : 'text-surface-400 hover:text-slate-900 hover:bg-surface-800'}`}>
              <span className="text-base">{tab.icon}</span><span className="leading-none">{tab.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <main className="flex-1 overflow-y-auto">
        <div className="px-4 xl:px-8 py-7 max-w-7xl">
          {activeTab === 'daily'    && <DailySummary toast={toast} />}
          {activeTab === 'history'  && <SalesHistory toast={toast} />}
          {activeTab === 'products' && <TopProducts  toast={toast} />}
          {activeTab === 'cashiers' && <CashierPerformance toast={toast} />}
          {activeTab === 'gst'      && <GstReport    toast={toast} />}
          {activeTab === 'export'   && <ExportCenter toast={toast} />}
        </div>
      </main>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
