import React, { useEffect, useState } from 'react';
import { AlertTriangle, ShieldAlert, Trash2 } from 'lucide-react';
import { useOptionalI18n } from '../theme/ThemeProvider.tsx';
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
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  loading = false,
  blockingReasons = [],
  warningNotes = [],
  confirmKeyword,
  confirmKeywordLabel,
  secondaryAction,
}: ConfirmDialogProps) {
  const { t } = useOptionalI18n();
  const [typedKeyword, setTypedKeyword] = useState('');

  useEffect(() => {
    if (!open) {
      setTypedKeyword('');
    }
  }, [open]);

  const resolvedConfirmLabel = confirmLabel ?? t('common.confirmDeleteLabel');
  const resolvedCancelLabel = cancelLabel ?? t('common.cancel');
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
      description={tone === 'danger' ? t('common.securityConfirmDesc') : t('common.actionConfirmDesc')}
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
            {resolvedCancelLabel}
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
              {resolvedConfirmLabel}
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div
          className={`flex items-start gap-3 rounded-[5px] border p-4 ${
            hasBlockers || tone === 'danger'
              ? 'border-[#ECC5C2] dark:border-[#592323] bg-[#FCF2F2] dark:bg-[#271111]'
              : 'border-[#DFD0AF] dark:border-[#493A1D] bg-[#FAF4E6] dark:bg-[#1E180D]'
          }`}
        >
          {hasBlockers ? (
            <ShieldAlert
              className="h-5 w-5 text-[#991B1B] dark:text-[#F87171] shrink-0 mt-0.5"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className={`h-5 w-5 shrink-0 mt-0.5 ${
                tone === 'danger'
                  ? 'text-[#991B1B] dark:text-[#F87171]'
                  : 'text-[#8C6623] dark:text-[#D1AA63]'
              }`}
              aria-hidden="true"
            />
          )}
          <div className="flex flex-col gap-1.5 text-xs leading-6 text-[#414E61] dark:text-[#CBD5E1]">
            <p className="font-medium text-sm text-[#0F172A] dark:text-[#F4EFE6]">
              {hasBlockers ? t('common.blockedByDeps') : description}
            </p>
            {hasBlockers && (
              <ul className="list-disc ps-5 space-y-1 text-[#991B1B] dark:text-[#FCA5A5]">
                {blockingReasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {!hasBlockers && warningNotes.length > 0 && (
          <div className="rounded-[5px] border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] p-3.5 text-xs text-[#414E61] dark:text-[#CBD5E1] space-y-1.5">
            {warningNotes.map((note) => (
              <p key={note}>• {note}</p>
            ))}
          </div>
        )}

        {!hasBlockers && confirmKeyword && (
          <Input
            label={confirmKeywordLabel ?? t('common.confirmKeywordPrompt', { keyword: confirmKeyword })}
            placeholder={confirmKeyword}
            dir="ltr"
            value={typedKeyword}
            onChange={(e) => setTypedKeyword(e.target.value)}
            hint={t('common.confirmKeywordHint', { keyword: confirmKeyword })}
          />
        )}
      </div>
    </Dialog>
  );
}
