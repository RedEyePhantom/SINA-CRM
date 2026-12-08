import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#111827] text-white hover:bg-[#1F2937] dark:bg-[#F5F2EB] dark:text-[#0A0F18] dark:hover:bg-[#E7E2D6] border border-transparent',
  secondary:
    'bg-[#F4F3EE] text-[#111827] hover:bg-[#EAE7DF] dark:bg-[#172030] dark:text-[#F8FAFC] dark:hover:bg-[#1F2B40] border border-transparent',
  outline:
    'bg-white text-[#111827] border border-[#E2E0D8] hover:bg-[#FAF9F6] hover:border-[#CFCBC0] dark:bg-[#111827] dark:text-[#F8FAFC] dark:border-[#263248] dark:hover:bg-[#172030] dark:hover:border-[#364663]',
  ghost:
    'bg-transparent text-[#4B5563] hover:text-[#111827] hover:bg-[#F4F3EE] dark:text-[#CBD5E1] dark:hover:text-white dark:hover:bg-[#172030] border border-transparent',
  danger:
    'bg-[#B42318] text-white hover:bg-[#912018] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] border border-transparent',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3.5 py-1.5 text-xs gap-1.5',
  md: 'min-h-[42px] px-4.5 py-2 text-[13px] gap-2',
  lg: 'min-h-[46px] px-6 py-2.5 text-sm gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  icon,
  children,
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={`inline-flex items-center justify-center rounded-lg font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#A87B2D] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" /> : icon}
      <span>{children}</span>
    </button>
  );
}
