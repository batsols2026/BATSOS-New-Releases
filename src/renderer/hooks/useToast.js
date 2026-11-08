import { useState, useCallback } from 'react';

let _id = 0;

/**
 * useToast — hook for managing toast notifications
 * Returns: { toasts, toast }
 * Usage: toast.success('Done!') / toast.error('Fail') / toast.info('...')
 */
export function useToast() {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts(ts => ts.filter(t => t.id !== id));
  }, []);

  const add = useCallback((type, message) => {
    const id = ++_id;
    setToasts(ts => [...ts, { id, type, message }]);
  }, []);

  const toast = {
    success: (msg) => add('success', msg),
    error:   (msg) => add('error', msg),
    info:    (msg) => add('info', msg),
  };

  return { toasts, toast, dismiss };
}
