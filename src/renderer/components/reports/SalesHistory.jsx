import React, { useEffect, useState, useCallback } from 'react';
import DataTable from '../DataTable';
import DateRangePicker from '../DateRangePicker';
import { formatPKR } from '../../utils/formatPKR';
import { formatDateTime, getAllTime } from '../../utils/dateHelpers';
import VoidModal from './VoidModal';
import ReceiptModal from './ReceiptModal';
import ReturnModal from './ReturnModal';
import { useAuth } from '../../context/AuthContext';
import { useStoreSettings } from '../../hooks/useStoreSettings';

const STATUS_BADGE = {
  completed: 'bg-success/20 text-success border border-success/30',
  voided:    'bg-danger/20 text-danger border border-danger/30',
  refunded:  'bg-warning/20 text-warning border border-warning/30',
};

const PAYMENT_BADGE = {
  cash:   'bg-surface-700 text-slate-300',
  card:   'bg-brand-600/20 text-brand-300',
  khata:  'bg-amber-500/20 text-amber-300',
};

export default function SalesHistory({ toast }) {
  const { can } = useAuth();
  const settings = useStoreSettings();
  const [returnSale, setReturnSale] = useState(null);
  const [range, setRange]       = useState(getAllTime());
  const [cashiers, setCashiers] = useState([]);
  const [filter, setFilter]     = useState({ cashier_id: '', payment_method: '' });
  const [page, setPage]         = useState(1);
  const [rows, setRows]         = useState([]);
  const [total, setTotal]       = useState(0);
  const [loading, setLoading]   = useState(true);
  const [voidModal, setVoidModal] = useState(null);
  const [receiptModal, setReceiptModal] = useState(null);

  const PAGE_SIZE = 20;

  const load = useCallback(async () => {
    if (!window.api?.getSalesHistory) return;
    setLoading(true);
    try {
      const res = await window.api.getSalesHistory({
        start: range.start,
        end:   range.end,
        cashier_id:     filter.cashier_id     || undefined,
        payment_method: filter.payment_method || undefined,
        page,
        limit: PAGE_SIZE,
      });
      setRows(res.rows);
      setTotal(res.total_count);
    } finally {
      setLoading(false);
    }
  }, [range, filter, page]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [range, filter]);

  useEffect(() => {
    if (window.api?.getCashiers) {
      window.api.getCashiers().then(setCashiers);
    }
  }, []);

  const columns = [
    {
      key: 'invoice_number', label: 'Invoice #', nowrap: true,
      render: v => <span className="font-mono text-xs text-brand-400">{v}</span>,
    },
    {
      key: 'created_at', label: 'Date & Time', nowrap: true,
      render: v => <span className="text-xs">{formatDateTime(v)}</span>,
    },
    { key: 'cashier_name', label: 'Served by' },
    { key: 'item_count',   label: 'Items', align: 'right' },
    {
      key: 'subtotal', label: 'Subtotal', align: 'right',
      render: v => formatPKR(v),
    },
    {
      key: 'tax_amount', label: settings?.tax_label || 'Tax', align: 'right',
      render: v => <span className="text-amber-400">{formatPKR(v)}</span>,
    },
    {
      key: 'total', label: 'Total', align: 'right',
      render: (v, row) => (
        <div className="text-right">
          <span className="font-semibold text-slate-100">{formatPKR(v)}</span>
          {row.returned_total > 0 && <p className="text-[10px] text-amber-400">-{formatPKR(row.returned_total)} returned</p>}
        </div>
      ),
    },
    {
      key: 'payment_method', label: 'Payment',
      render: v => (
        <span className={`text-xs px-2 py-0.5 rounded uppercase font-medium ${PAYMENT_BADGE[v] || 'bg-surface-700 text-slate-300'}`}>
          {v === 'khata' ? 'credit' : v}
        </span>
      ),
    },
    {
      key: 'status', label: 'Status',
      render: v => (
        <span className={`text-xs px-2 py-0.5 rounded uppercase font-bold ${STATUS_BADGE[v] || ''}`}>
          {v}
        </span>
      ),
    },
    {
      key: 'id', label: 'Actions',
      render: (id, row) => (
        <div className="flex gap-1.5">
          <button
            onClick={() => setReceiptModal(row)}
            className="px-2 py-1 text-xs bg-surface-700 hover:bg-surface-600 border border-surface-600 rounded font-medium transition-colors text-slate-200"
          >
            View
          </button>
          {row.status !== 'voided' && can('refund') && row.returned_total < row.total && (
            <button
              onClick={() => setReturnSale(row)}
              className="px-2 py-1 text-xs bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 rounded font-medium transition-colors"
            >
              Return
            </button>
          )}
          {row.status !== 'voided' && can('void_sale') && !(row.returned_total > 0) && (
            <button
              onClick={() => setVoidModal(row)}
              className="px-2 py-1 text-xs bg-danger/20 hover:bg-danger/30 border border-danger/30 text-danger rounded font-medium transition-colors"
            >
              Void
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5 animate-slide-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">Sales History</h2>
          <p className="text-xs text-surface-400 mt-0.5">{total.toLocaleString()} records found</p>
        </div>
        <DateRangePicker value={range} onChange={setRange} />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 p-4 bg-surface-800/60 border border-surface-700 rounded-card">
        <select
          value={filter.cashier_id}
          onChange={e => setFilter(f => ({ ...f, cashier_id: e.target.value }))}
          className="bg-surface-800 border border-surface-600 text-sm text-slate-700 rounded px-3 py-1.5 pr-10 focus:outline-none focus:border-brand-500"
        >
          <option value="">All Staff</option>
          {cashiers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>

        <select
          value={filter.payment_method}
          onChange={e => setFilter(f => ({ ...f, payment_method: e.target.value }))}
          className="bg-surface-800 border border-surface-600 text-sm text-slate-700 rounded px-3 py-1.5 pr-10 focus:outline-none focus:border-brand-500"
        >
          <option value="">All Methods</option>
          <option value="cash">Cash</option>
          <option value="card">Card</option>
          <option value="khata">Credit</option>
        </select>

        <button
          onClick={() => { setFilter({ cashier_id: '', payment_method: '' }); setRange(getAllTime()); }}
          className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 border border-surface-600 rounded transition-colors"
        >
          Reset Filters
        </button>
      </div>

      <DataTable
        columns={columns}
        data={rows}
        loading={loading}
        pageSize={PAGE_SIZE}
        externalPage={page}
        totalCount={total}
        onPageChange={setPage}
        emptyMsg="No sales recorded for this period."
      />

      {/* Modals */}
      {voidModal && (
        <VoidModal
          sale={voidModal}
          onClose={() => setVoidModal(null)}
          onSuccess={() => { setVoidModal(null); load(); toast?.success('Sale voided successfully.'); }}
          toast={toast}
        />
      )}
      {returnSale && (
        <ReturnModal
          saleId={returnSale.id}
          onClose={() => setReturnSale(null)}
          onDone={() => { load(); toast?.success('Return recorded.'); }}
        />
      )}
      {receiptModal && (
        <ReceiptModal
          saleId={receiptModal.id}
          onClose={() => setReceiptModal(null)}
          toast={toast}
        />
      )}
    </div>
  );
}
