import React from 'react';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

interface StatusBadgeProps {
  tone?: StatusTone;
  label: string;
  showIcon?: boolean;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral:
    'bg-[#F4F3EE] text-[#4B5563] dark:bg-[#1A2333] dark:text-[#CBD5E1]',
  info:
    'bg-[#EFF4FF] text-[#1D4ED8] dark:bg-[#172542] dark:text-[#93C5FD]',
  success:
    'bg-[#ECFDF5] text-[#047857] dark:bg-[#0D2B24] dark:text-[#6EE7B7]',
  warning:
    'bg-[#FEF7E6] text-[#9A6F28] dark:bg-[#2B200D] dark:text-[#FCD34D]',
  danger:
    'bg-[#FEF2F2] text-[#B91C1C] dark:bg-[#311414] dark:text-[#FCA5A5]',
};

const DOT_CLASSES: Record<StatusTone, string> = {
  neutral: 'bg-[#6B7280] dark:bg-[#94A3B8]',
  info: 'bg-[#2563EB] dark:bg-[#60A5FA]',
  success: 'bg-[#059669] dark:bg-[#34D399]',
  warning: 'bg-[#B45309] dark:bg-[#FBBF24]',
  danger: 'bg-[#DC2626] dark:bg-[#F87171]',
};

export function StatusBadge({
  tone = 'neutral',
  label,
  showIcon = false,
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium whitespace-nowrap shrink-0 ${TONE_CLASSES[tone]}`}
    >
      {showIcon ? (
        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${DOT_CLASSES[tone]}`} aria-hidden="true" />
      ) : (
        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${DOT_CLASSES[tone]}`} aria-hidden="true" />
      )}
      <span>{label}</span>
    </span>
  );
}
