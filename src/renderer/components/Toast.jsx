import React, { useEffect, useState } from 'react';

/**
 * Single Toast notification
 */
export default function Toast({ id, type, message, onDismiss, onClose }) {
  const dismiss = onDismiss || onClose || (() => {});

  useEffect(() => {
    const t = setTimeout(() => dismiss(id), 4000);
    return () => clearTimeout(t);
  }, [id, dismiss]);

  const styles = {
    success: { bg: 'bg-surface-800 border-success/40', icon: '✓', iconBg: 'bg-success/20 text-success' },
    error:   { bg: 'bg-surface-800 border-danger/40',  icon: '✕', iconBg: 'bg-danger/20 text-danger' },
    info:    { bg: 'bg-surface-800 border-brand-500/40', icon: 'ℹ', iconBg: 'bg-brand-600/20 text-brand-400' },
  };
  const s = styles[type] || styles.info;

  return (
    <div className={`flex items-start gap-3 px-4 py-3 rounded-card border shadow-modal animate-toast-in max-w-sm w-full ${s.bg}`}>
      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${s.iconBg}`}>
        {s.icon}
      </div>
      <p className="text-sm text-slate-200 flex-1 leading-relaxed">{message}</p>
      <button onClick={() => dismiss(id)} className="text-surface-500 hover:text-slate-300 flex-shrink-0 text-lg leading-none">
        ×
      </button>
    </div>
  );
}

/**
 * ToastContainer — renders all active toasts
 */
export function ToastContainer({ toasts, onDismiss }) {
  return (
    <div className="fixed bottom-6 right-6 z-50 flex flex-col gap-2 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id} className="pointer-events-auto">
          <Toast {...t} onDismiss={onDismiss} />
        </div>
      ))}
    </div>
  );
}
