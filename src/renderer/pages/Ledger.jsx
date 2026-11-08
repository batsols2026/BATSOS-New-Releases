import React, { useState } from 'react';
import { LayoutDashboard, Users, Truck, ShoppingCart, TrendingUp, AlertTriangle } from 'lucide-react';
import LedgerDashboard from '../components/ledger/LedgerDashboard';
import KhataLedger from '../components/reports/KhataLedger';
import SupplierLedger from '../components/ledger/SupplierLedger';
import BulkBuy from '../components/ledger/BulkBuy';
import ExpensesTab from '../components/ledger/ExpensesTab';
import AgingReport from '../components/ledger/AgingReport';

const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'suppliers', label: 'Suppliers', icon: Truck },
  { id: 'bulkbuy', label: 'Bulk Buy', icon: ShoppingCart },
  { id: 'expenses', label: 'Expenses', icon: TrendingUp },
  { id: 'aging', label: 'Aging Report', icon: AlertTriangle },
];

export default function Ledger() {
  const [activeTab, setActiveTab] = useState('dashboard');

  const renderTab = () => {
    switch (activeTab) {
      case 'dashboard': return <LedgerDashboard />;
      case 'customers': return <KhataLedger />;
      case 'suppliers': return <SupplierLedger />;
      case 'bulkbuy': return <BulkBuy />;
      case 'expenses': return <ExpensesTab />;
      case 'aging': return <AgingReport />;
      default: return <LedgerDashboard />;
    }
  };

  return (
    <div className="flex-1 overflow-y-auto bg-surface-900">
      <div className="px-8 py-7 max-w-7xl mx-auto">
        {/* Page Header */}
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white mb-1">Ledger & Finance</h1>
          <p className="text-surface-400 text-sm">Complete financial management — customers, suppliers, purchases, cash flow, and debt recovery.</p>
        </div>

        {/* Tab Bar */}
        <div className="flex items-center gap-1 mb-6 bg-slate-800/30 p-1.5 rounded-2xl border border-slate-700/50 overflow-x-auto">
          {TABS.map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                  isActive
                    ? 'bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 shadow-lg shadow-indigo-500/10'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60 border border-transparent'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Content */}
        <div className="animate-fade-in">
          {renderTab()}
        </div>
      </div>
    </div>
  );
}
