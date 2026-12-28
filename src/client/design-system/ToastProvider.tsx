import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useOptionalI18n } from '../theme/ThemeProvider.tsx';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

interface ToastItem {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
  action?: ToastAction;
}

interface ToastContextValue {
  notify: (toast: Omit<ToastItem, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const { t } = useOptionalI18n();
  const [items, setItems] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notify = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      setItems((prev) => [...prev.slice(-3), { ...toast, id }]);
      window.setTimeout(() => {
        dismiss(id);
      }, toast.action ? 7000 : 4500);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:end-4 z-50 flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none"
      >
        {items.map((item) => {
          const isError = item.tone === 'error';
          return (
            <div
              key={item.id}
              role={isError ? 'alert' : 'status'}
              aria-live={isError ? 'assertive' : 'polite'}
              className="sina-toast-card pointer-events-auto flex items-start gap-3 rounded-lg border border-[#DFD9CB] dark:border-[#283750] bg-[#FDFCF9] dark:bg-[#101723] p-4"
            >
              {item.tone === 'success' && (
                <CheckCircle2 className="h-4.5 w-4.5 text-[#14533C] dark:text-[#6EE7B7] shrink-0 mt-0.5" aria-hidden="true" />
              )}
              {item.tone === 'warning' && (
                <AlertTriangle className="h-4.5 w-4.5 text-[#8C6623] dark:text-[#D1AA63] shrink-0 mt-0.5" aria-hidden="true" />
              )}
              {item.tone === 'error' && (
                <XCircle className="h-4.5 w-4.5 text-[#991B1B] dark:text-[#FCA5A5] shrink-0 mt-0.5" aria-hidden="true" />
              )}
              {item.tone === 'info' && (
                <Info className="h-4.5 w-4.5 text-[#8C6623] dark:text-[#D1AA63] shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-[#0F172A] dark:text-[#F4EFE6] leading-snug">
                  {item.title}
                </p>
                {item.description && (
                  <p className="mt-1 text-xs text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
                    {item.description}
                  </p>
                )}
                {item.action && (
                  <div className="mt-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        const act = item.action;
                        dismiss(item.id);
                        if (act) {
                          void act.onClick();
                        }
                      }}
                      className="inline-flex items-center rounded-sm border border-[#DFD0AF] dark:border-[#493A1D] bg-[#FAF4E6] dark:bg-[#1E180D] px-2.5 py-1 text-xs font-semibold text-[#735118] dark:text-[#D1AA63] hover:bg-[#F3E9D2] dark:hover:bg-[#2B2212] transition-colors cursor-pointer"
                    >
                      {item.action.label}
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(item.id)}
                aria-label={t('common.dismissToastAria')}
                className="min-h-[36px] min-w-[36px] -m-1.5 inline-flex items-center justify-center rounded-md text-[#526071] hover:text-[#0F172A] hover:bg-[#EFEAE0] dark:text-[#9AA8BA] dark:hover:text-[#F4EFE6] dark:hover:bg-[#162032] cursor-pointer transition-colors shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return ctx;
}
