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
    'bg-[#0F172A] text-[#FDFCF9] hover:bg-[#1E293B] border border-[#0F172A] dark:bg-[#EFEAE0] dark:text-[#090E17] dark:border-[#D1AA63]/60 dark:hover:bg-[#E2DACB]',
  secondary:
    'bg-[#EFEAE0] text-[#0F172A] hover:bg-[#E5DEC9] border border-[#DFD9CB] dark:bg-[#162032] dark:text-[#F4EFE6] dark:border-[#26354C] dark:hover:bg-[#1E2B42]',
  outline:
    'bg-[#FDFCF9] text-[#0F172A] border border-[#DFD9CB] hover:bg-[#F7F4EC] hover:border-[#C8BFA9] dark:bg-[#101723] dark:text-[#F4EFE6] dark:border-[#222E42] dark:hover:bg-[#162032] dark:hover:border-[#32415C]',
  ghost:
    'bg-transparent text-[#475569] hover:text-[#0F172A] hover:bg-[#EFEAE0]/70 dark:text-[#CBD5E1] dark:hover:text-[#F4EFE6] dark:hover:bg-[#162032] border border-transparent',
  danger:
    'bg-[#991B1B] text-[#FDFCF9] hover:bg-[#7F1D1D] border border-[#991B1B] dark:bg-[#B91C1C] dark:border-[#DC2626] dark:hover:bg-[#991B1B]',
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
      className={`inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap shrink-0 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8C6623] dark:focus-visible:outline-[#D1AA63] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" /> : icon}
      <span>{children}</span>
    </button>
  );
}
