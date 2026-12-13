import { Check, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { ToastContext, type ToastOptions } from './toast-context';
import './Toast.css';

interface ToastItem {
  id: number;
  message: string;
  action?: ToastOptions['action'];
}

const DURATION_MS = 4000;
/** Toasts with a link stay longer so there is time to reach it. */
const ACTION_DURATION_MS = 10_000;

/** Short confirmations only ("Changes saved"). Errors stay inline next to what failed. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const show = useCallback(
    (message: string, options?: ToastOptions) => {
      const id = nextId.current++;
      setItems((list) => [...list.slice(-2), { id, message, action: options?.action }]);
      timers.current.set(
        id,
        window.setTimeout(() => dismiss(id), options?.action ? ACTION_DURATION_MS : DURATION_MS),
      );
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => window.clearTimeout(t));
  }, []);

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {items.map((item) => (
          <div key={item.id} className="toast">
            <Check size={18} aria-hidden="true" />
            <span>{item.message}</span>
            {item.action && (
              <Link className="toast-action" to={item.action.to} onClick={() => dismiss(item.id)}>
                {item.action.label}
              </Link>
            )}
            <button
              type="button"
              className="toast-close"
              aria-label="Dismiss"
              onClick={() => dismiss(item.id)}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
