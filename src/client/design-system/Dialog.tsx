import React, { useEffect, useId } from 'react';
import { X } from 'lucide-react';

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_TO_MAX_WIDTH: Record<DialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-3xl',
};

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: DialogSize;
  maxWidthClass?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  maxWidthClass,
}: DialogProps) {
  const titleId = useId();
  const descId = useId();
  const resolvedWidth = maxWidthClass ?? SIZE_TO_MAX_WIDTH[size];

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#0A0F18]/55 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`w-full ${resolvedWidth} max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col rounded-xl border border-[#E6E4DD] dark:border-[#263248] bg-white dark:bg-[#111827] text-[#111827] dark:text-[#F8FAFC] shadow-xl overflow-hidden`}
      >
        <div className="shrink-0 flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#E6E4DD] dark:border-[#1F293D]">
          <div className="flex flex-col gap-1 min-w-0">
            <h2 id={titleId} className="text-base font-semibold leading-snug">
              {title}
            </h2>
            {description && (
              <p id={descId} className="text-xs text-[#6B7280] dark:text-[#94A3B8] leading-relaxed">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره"
            className="shrink-0 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#F4F3EE] dark:text-[#94A3B8] dark:hover:text-white dark:hover:bg-[#172030] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-5">
          {children}
        </div>
        {footer && (
          <div className="shrink-0 flex flex-wrap items-center justify-end gap-2.5 px-5 sm:px-6 py-3.5 border-t border-[#E6E4DD] dark:border-[#1F293D] bg-[#FAF9F6] dark:bg-[#0D1420]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
