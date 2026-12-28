import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { useOptionalI18n } from '../theme/ThemeProvider.tsx';

export type DialogSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_TO_MAX_WIDTH: Record<DialogSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-3xl',
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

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
  const { t } = useOptionalI18n();
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const resolvedWidth = maxWidthClass ?? SIZE_TO_MAX_WIDTH[size];

  useEffect(() => {
    if (!open) {
      return;
    }
    const previousFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === 'Tab' && panelRef.current) {
        const focusable = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusable.length === 0) {
          event.preventDefault();
          panelRef.current.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || active === panelRef.current) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocused?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-[#090E17]/55 backdrop-blur-[2px]"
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
        ref={panelRef}
        tabIndex={-1}
        className={`sina-dialog-panel w-full ${resolvedWidth} max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col rounded-lg border border-[#DFD9CB] dark:border-[#283750] bg-[#FDFCF9] dark:bg-[#101723] text-[#0F172A] dark:text-[#F4EFE6] overflow-hidden focus:outline-none`}
      >
        <div className="shrink-0 flex items-start justify-between gap-4 px-5 sm:px-6 py-4 border-b border-[#DFD9CB] dark:border-[#222E42]">
          <div className="flex flex-col gap-1 min-w-0">
            <h2 id={titleId} className="text-base font-semibold leading-snug tracking-tight">
              {title}
            </h2>
            {description && (
              <p id={descId} className="text-xs text-[#526071] dark:text-[#9AA8BA] leading-relaxed">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.closeDialogAria')}
            className="shrink-0 min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-md text-[#526071] hover:text-[#0F172A] hover:bg-[#EFEAE0] dark:text-[#9AA8BA] dark:hover:text-[#F4EFE6] dark:hover:bg-[#162032] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#8C6623] dark:focus-visible:outline-[#D1AA63]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-5">
          {children}
        </div>
        {footer && (
          <div className="shrink-0 flex flex-wrap items-center justify-end gap-2.5 px-5 sm:px-6 py-3.5 border-t border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
