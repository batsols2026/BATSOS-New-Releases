import React, { useState } from 'react';

/**
 * DataTable — reusable paginated sortable table
 * Props:
 *   columns  [{key, label, render?, align?, nowrap?}]
 *   data     [{}]
 *   loading  boolean
 *   pageSize number (default 20)
 *   emptyMsg string
 *   externalPage  number  (controlled pagination, optional)
 *   totalCount    number  (for server-side pagination)
 *   onPageChange  fn      (for server-side pagination)
 */
export default function DataTable({
  columns,
  data = [],
  loading,
  pageSize = 20,
  emptyMsg = 'No records found for this period.',
  externalPage,
  totalCount,
  onPageChange,
}) {
  const [localPage, setLocalPage] = useState(1);

  const isServerSide = typeof onPageChange === 'function';
  const page         = isServerSide ? externalPage : localPage;
  const total        = isServerSide ? totalCount : data.length;
  const rows         = isServerSide ? data : data.slice((page - 1) * pageSize, page * pageSize);
  const totalPages   = Math.max(1, Math.ceil(total / pageSize));

  const setPage = (p) => {
    if (isServerSide) onPageChange(p);
    else setLocalPage(p);
  };

  if (loading) {
    return (
      <div className="animate-skeleton space-y-2">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-12 bg-surface-800 rounded" />
        ))}
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <div className="overflow-x-auto rounded-lg border border-surface-700">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-surface-800/80 border-b border-surface-700">
              {columns.map(col => (
                <th
                  key={col.key}
                  className={`px-4 py-3 text-xs font-semibold uppercase tracking-wider text-surface-400 ${
                    col.align === 'right' ? 'text-right' : 'text-left'
                  }`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-16 text-center text-surface-500">
                  <div className="flex flex-col items-center gap-3">
                    <span className="text-4xl">📭</span>
                    <p className="text-sm">{emptyMsg}</p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((row, i) => (
                <tr
                  key={row.id ?? i}
                  className={`border-b border-surface-800 hover:bg-surface-800/50 transition-colors ${
                    row.status === 'voided' ? 'opacity-60' : ''
                  }`}
                >
                  {columns.map(col => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 text-slate-300 ${
                        col.align === 'right' ? 'text-right font-mono' : ''
                      } ${col.nowrap ? 'whitespace-nowrap' : ''}`}
                    >
                      {col.render ? col.render(row[col.key], row, i) : (row[col.key] ?? '—')}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 text-sm">
          <p className="text-surface-400 text-xs">
            Page <span className="text-slate-200 font-medium">{page}</span> of{' '}
            <span className="text-slate-200 font-medium">{totalPages}</span>
            {' '}({total} records)
          </p>
          <div className="flex gap-1">
            <button
              onClick={() => setPage(1)}
              disabled={page === 1}
              className="px-2 py-1 text-xs bg-surface-800 border border-surface-700 rounded hover:border-surface-500 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              «
            </button>
            <button
              onClick={() => setPage(page - 1)}
              disabled={page === 1}
              className="px-3 py-1 text-xs bg-surface-800 border border-surface-700 rounded hover:border-surface-500 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              ‹ Prev
            </button>
            {/* Page number buttons (show up to 5) */}
            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
              const start = Math.max(1, Math.min(page - 2, totalPages - 4));
              const pn = start + i;
              return (
                <button
                  key={pn}
                  onClick={() => setPage(pn)}
                  className={`px-3 py-1 text-xs border rounded transition-colors ${
                    pn === page
                      ? 'bg-brand-600 border-brand-500 text-white'
                      : 'bg-surface-800 border-surface-700 hover:border-surface-500'
                  }`}
                >
                  {pn}
                </button>
              );
            })}
            <button
              onClick={() => setPage(page + 1)}
              disabled={page === totalPages}
              className="px-3 py-1 text-xs bg-surface-800 border border-surface-700 rounded hover:border-surface-500 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              Next ›
            </button>
            <button
              onClick={() => setPage(totalPages)}
              disabled={page === totalPages}
              className="px-2 py-1 text-xs bg-surface-800 border border-surface-700 rounded hover:border-surface-500 disabled:opacity-30 disabled:cursor-not-allowed"
            >
              »
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
