import React, { useId } from 'react';

interface FormFieldProps {
  label: string;
  htmlFor?: string;
  messageId?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
}

export function FormField({
  label,
  htmlFor,
  messageId,
  error,
  hint,
  required = false,
  children,
}: FormFieldProps) {
  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <label
        htmlFor={htmlFor}
        className="text-xs font-medium text-[#334155] dark:text-[#E2E8F0]"
      >
        {label}
        {required && (
          <span className="ms-1 text-[#991B1B] dark:text-[#F87171]" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {error ? (
        <p id={messageId} role="alert" className="text-xs text-[#991B1B] dark:text-[#FCA5A5]">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-[11px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  hint?: string;
}

const CONTROL_BASE =
  'w-full min-w-0 min-h-[42px] rounded-md border bg-[#FDFCF9] dark:bg-[#0D1420] px-3.5 py-2 text-sm text-[#0F172A] dark:text-[#F4EFE6] placeholder:text-[#94A3B8] dark:placeholder:text-[#64748B] hover:border-[#C8BFA9] dark:hover:border-[#32415C] transition-colors focus:outline-none focus:ring-2 focus:ring-[#8C6623]/25 dark:focus:ring-[#D1AA63]/25 focus:border-[#8C6623] dark:focus:border-[#D1AA63] disabled:opacity-60';

export function Input({
  label,
  error,
  hint,
  required,
  id,
  className = '',
  ...props
}: InputProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const messageId = `${fieldId}-message`;

  return (
    <FormField
      label={label}
      htmlFor={fieldId}
      messageId={messageId}
      error={error}
      hint={hint}
      required={required}
    >
      <input
        id={fieldId}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? messageId : undefined}
        className={`${CONTROL_BASE} ${
          error
            ? 'border-[#991B1B] dark:border-[#F87171]'
            : 'border-[#DFD9CB] dark:border-[#222E42]'
        } ${className}`}
        {...props}
      />
    </FormField>
  );
}

interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  error?: string;
  hint?: string;
}

export function Textarea({
  label,
  error,
  hint,
  required,
  id,
  className = '',
  rows = 3,
  ...props
}: TextareaProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const messageId = `${fieldId}-message`;

  return (
    <FormField
      label={label}
      htmlFor={fieldId}
      messageId={messageId}
      error={error}
      hint={hint}
      required={required}
    >
      <textarea
        id={fieldId}
        rows={rows}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? messageId : undefined}
        className={`${CONTROL_BASE} min-h-[96px] ${
          error
            ? 'border-[#991B1B] dark:border-[#F87171]'
            : 'border-[#DFD9CB] dark:border-[#222E42]'
        } ${className}`}
        {...props}
      />
    </FormField>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  options: SelectOption[];
  error?: string;
  hint?: string;
}

export function Select({
  label,
  options,
  error,
  hint,
  required,
  id,
  className = '',
  ...props
}: SelectProps) {
  const generatedId = useId();
  const fieldId = id ?? generatedId;
  const messageId = `${fieldId}-message`;

  return (
    <FormField
      label={label}
      htmlFor={fieldId}
      messageId={messageId}
      error={error}
      hint={hint}
      required={required}
    >
      <select
        id={fieldId}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={error || hint ? messageId : undefined}
        className={`${CONTROL_BASE} ${
          error
            ? 'border-[#991B1B] dark:border-[#F87171]'
            : 'border-[#DFD9CB] dark:border-[#222E42]'
        } ${className}`}
        {...props}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </FormField>
  );
}
