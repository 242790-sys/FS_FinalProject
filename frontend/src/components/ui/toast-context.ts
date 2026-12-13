import { createContext, useContext } from 'react';

export interface ToastOptions {
  /** One in-app link shown after the message, e.g. "View article". */
  action?: { label: string; to: string };
}

export type ShowToast = (message: string, options?: ToastOptions) => void;

export const ToastContext = createContext<ShowToast | null>(null);

export function useToast(): ShowToast {
  const value = useContext(ToastContext);
  if (!value) throw new Error('useToast must be used inside <ToastProvider>');
  return value;
}
