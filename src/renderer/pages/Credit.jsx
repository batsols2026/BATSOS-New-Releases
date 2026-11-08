import React from 'react';
import KhataLedger from '../components/reports/KhataLedger';
import { useToast } from '../hooks/useToast';
import { ToastContainer } from '../components/Toast';

export default function Credit() {
  const { toasts, toast, dismiss } = useToast();

  return (
    <div className="flex-1 overflow-y-auto bg-surface-900">
      <div className="px-8 py-7 max-w-7xl mx-auto">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-white mb-1">Ledger</h1>
          <p className="text-surface-400 text-sm">Manage customer money flows, including credits going out, pending balances, and payments coming in.</p>
        </div>
        
        <KhataLedger toast={toast} />
      </div>
      <ToastContainer toasts={toasts} onDismiss={dismiss} />
    </div>
  );
}
