import React, { createContext, useCallback, useContext, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';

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
        aria-live="polite"
        className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:end-4 z-50 flex flex-col gap-2.5 sm:max-w-sm sm:w-full pointer-events-none"
      >
        {items.map((item) => (
          <div
            key={item.id}
            role="status"
            className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[#E6E4DD] dark:border-[#263248] bg-white dark:bg-[#111827] p-4 shadow-md"
          >
            {item.tone === 'success' && (
              <CheckCircle2 className="h-5 w-5 text-[#155E4B] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
            )}
            {item.tone === 'warning' && (
              <AlertTriangle className="h-5 w-5 text-[#A87B2D] dark:text-[#CFA55B] shrink-0 mt-0.5" />
            )}
            {item.tone === 'error' && (
              <XCircle className="h-5 w-5 text-[#9B2219] dark:text-[#F87171] shrink-0 mt-0.5" />
            )}
            {item.tone === 'info' && (
              <Info className="h-5 w-5 text-[#A87B2D] dark:text-[#CFA55B] shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-[#111827] dark:text-[#F5F2EB]">
                {item.title}
              </p>
              {item.description && (
                <p className="mt-1 text-xs text-[#4B5563] dark:text-[#CBD5E1]">
                  {item.description}
                </p>
              )}
              {item.action && (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => {
                      const act = item.action;
                      dismiss(item.id);
                      if (act) {
                        void act.onClick();
                      }
                    }}
                    className="inline-flex items-center rounded-md border border-[#DFD2B8] dark:border-[#3D311B] bg-[#FAF7F0] dark:bg-[#17150F] px-2.5 py-1 text-xs font-semibold text-[#8A611C] dark:text-[#CFA55B] hover:bg-[#F3ECE0] dark:hover:bg-[#241E14] transition-colors cursor-pointer"
                  >
                    {item.action.label}
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(item.id)}
              aria-label="بستن اعلان"
              className="text-[#6B7280] hover:text-[#111827] dark:text-[#94A3B8] dark:hover:text-[#F5F2EB] cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ))}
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
