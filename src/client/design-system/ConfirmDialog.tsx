import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, Trash2 } from 'lucide-react';
import { Button } from './Button.tsx';
import { Dialog } from './Dialog.tsx';
import { Input } from './Input.tsx';

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'warning';
  loading?: boolean;
  blockingReasons?: string[];
  warningNotes?: string[];
  confirmKeyword?: string;
  confirmKeywordLabel?: string;
  secondaryAction?: {
    label: string;
    loading?: boolean;
    onClick: () => void | Promise<void>;
  };
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'تأیید و حذف',
  cancelLabel = 'انصراف',
  tone = 'danger',
  loading = false,
  blockingReasons = [],
  warningNotes = [],
  confirmKeyword,
  confirmKeywordLabel,
  secondaryAction,
}: ConfirmDialogProps) {
  const [typedKeyword, setTypedKeyword] = useState('');

  useEffect(() => {
    if (!open) {
      setTypedKeyword('');
    }
  }, [open]);

  const hasBlockers = blockingReasons.length > 0;
  const keywordOk = !confirmKeyword || typedKeyword.trim() === confirmKeyword;
  const canConfirm = !hasBlockers && keywordOk && !loading;

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!loading) {
          onClose();
        }
      }}
      title={title}
      description={tone === 'danger' ? 'عملیات نیازمند تأیید امنیتی' : 'تأیید پیش از انجام عملیات'}
      maxWidthClass="max-w-lg"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2.5 w-full">
          {secondaryAction && (
            <Button
              size="sm"
              variant="outline"
              loading={secondaryAction.loading}
              disabled={loading}
              onClick={() => void secondaryAction.onClick()}
            >
              {secondaryAction.label}
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={onClose}
          >
            {cancelLabel}
          </Button>
          {!hasBlockers && (
            <Button
              size="sm"
              variant={tone === 'danger' ? 'danger' : 'primary'}
              loading={loading}
              disabled={!canConfirm}
              icon={tone === 'danger' ? <Trash2 className="h-4 w-4" aria-hidden="true" /> : undefined}
              onClick={() => void onConfirm()}
            >
              {confirmLabel}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          className={`flex items-start gap-3 rounded-xl border p-4 ${
            hasBlockers || tone === 'danger'
              ? 'border-[#E8C5C1] dark:border-[#4D2220] bg-[#FDF5F4] dark:bg-[#241313]'
              : 'border-[#DFD2B8] dark:border-[#3D311B] bg-[#FAF7F0] dark:bg-[#17150F]'
          }`}
        >
          {hasBlockers ? (
            <ShieldAlert
              className="h-5 w-5 text-[#9B2219] dark:text-[#F87171] shrink-0 mt-0.5"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className={`h-5 w-5 shrink-0 mt-0.5 ${
                tone === 'danger'
                  ? 'text-[#9B2219] dark:text-[#F87171]'
                  : 'text-[#A87B2D] dark:text-[#CFA55B]'
              }`}
              aria-hidden="true"
            />
          )}
          <div className="flex flex-col gap-1.5 text-xs leading-6 text-[#374151] dark:text-[#CBD5E1]">
            <p className="font-medium text-sm text-[#111827] dark:text-[#F5F2EB]">
              {hasBlockers ? 'حذف به دلیل وابستگی اطلاعات متوقف شد' : description}
            </p>
            {hasBlockers && (
              <ul className="list-disc ps-5 space-y-1 text-[#9B2219] dark:text-[#F87171]">
                {blockingReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {!hasBlockers && warningNotes.length > 0 && (
          <div className="rounded-lg border border-[#E6E4DD] dark:border-[#1F293D] bg-[#FAF9F6] dark:bg-[#0D131F] p-3 text-xs text-[#4B5563] dark:text-[#CBD5E1] space-y-1">
            {warningNotes.map((note) => (
              <p key={note}>• {note}</p>
            ))}
          </div>
        )}

        {!hasBlockers && confirmKeyword && (
          <Input
            label={confirmKeywordLabel ?? `برای تأیید نهایی، عبارت ${confirmKeyword} را دقیقاً تایپ کنید`}
            placeholder={confirmKeyword}
            dir="ltr"
            value={typedKeyword}
            onChange={(e) => setTypedKeyword(e.target.value)}
            hint={`عبارت مورد نیاز: ${confirmKeyword}`}
          />
        )}
      </div>
    </Dialog>
  );
}
