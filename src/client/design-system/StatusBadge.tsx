import React from 'react';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

interface StatusBadgeProps {
  tone?: StatusTone;
  label: string;
  showIcon?: boolean;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral:
    'border-[#DFD9CB] bg-[#F5F1E8] text-[#414E61] dark:border-[#253247] dark:bg-[#141D2C] dark:text-[#CBD5E1]',
  info:
    'border-[#CBD9ED] bg-[#F2F6FC] text-[#1E3A8A] dark:border-[#243B61] dark:bg-[#121F36] dark:text-[#93C5FD]',
  success:
    'border-[#C2DFCE] bg-[#EFF8F3] text-[#14533C] dark:border-[#1E4B3B] dark:bg-[#0D231C] dark:text-[#6EE7B7]',
  warning:
    'border-[#E2D4B6] bg-[#FAF4E6] text-[#735118] dark:border-[#493A1D] dark:bg-[#1E180D] dark:text-[#E5C17B]',
  danger:
    'border-[#EAC8C5] bg-[#FCF2F2] text-[#991B1B] dark:border-[#592323] dark:bg-[#271111] dark:text-[#FCA5A5]',
};

const MARK_CLASSES: Record<StatusTone, string> = {
  neutral: 'bg-[#526071] dark:bg-[#9AA8BA]',
  info: 'bg-[#1D4ED8] dark:bg-[#60A5FA]',
  success: 'bg-[#14533C] dark:bg-[#34D399]',
  warning: 'bg-[#8C6623] dark:bg-[#D1AA63]',
  danger: 'bg-[#991B1B] dark:bg-[#F87171]',
};

export function StatusBadge({
  tone = 'neutral',
  label,
  showIcon = false,
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 text-[11px] font-medium leading-tight whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]}`}
    >
      {showIcon && (
        <span
          className={`h-1.5 w-1.5 rounded-[1px] shrink-0 ${MARK_CLASSES[tone]}`}
          aria-hidden="true"
        />
      )}
      <span>{label}</span>
    </span>
  );
}
