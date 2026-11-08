import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Toast from '../Toast';
import { formatPKR } from '../../utils/formatPKR';

export default function CustomerProfile({ customerId }) {
  const [summary, setSummary] = useState(null);
  const [toast, setToast] = useState(null);

  const load = async (id) => {
    if (!window.api?.posGetCustomerSummary) return;
    const res = await window.api.posGetCustomerSummary(id);
    if (res?.success) setSummary(res.data);
    else setToast({ type: 'error', message: res?.error || 'Failed to load customer' });
  };

  useEffect(() => {
    if (customerId) load(customerId);
  }, [customerId]);

  if (!summary) return <div className="p-4 text-slate-400">Loading...</div>;

  return (
    <div className="bg-slate-800/30 rounded-2xl p-4">
      {toast && <Toast type={toast.type} message={toast.message} onClose={() => setToast(null)} />}
      <h3 className="text-lg font-bold text-white">{summary.customer.name}</h3>
      <p className="text-sm text-slate-400 mt-1">Outstanding: <span className="font-bold text-amber-400">{formatPKR(summary.customer.balance)}</span></p>
      <p className="text-sm text-slate-400 mt-2">Total Purchases: {formatPKR(summary.totalPurchases)}</p>
      <p className="text-sm text-slate-400">Total Payments: {formatPKR(summary.totalPayments)}</p>
    </div>
  );
}
