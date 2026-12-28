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
        className="text-xs font-medium text-[#2A3648] dark:text-[#E2E8F0] tracking-[0.005em]"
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
        <p id={messageId} role="alert" className="text-xs leading-relaxed text-[#991B1B] dark:text-[#FCA5A5]">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-[11px] leading-relaxed text-[#526071] dark:text-[#9AA8BA]">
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
  'w-full min-w-0 min-h-[42px] rounded-md border bg-[#FDFCF9] dark:bg-[#0D1420] px-3.5 py-2 text-sm text-[#0F172A] dark:text-[#F4EFE6] placeholder:text-[#647080] dark:placeholder:text-[#7A889B] hover:border-[#C2B79E] dark:hover:border-[#364763] transition-[border-color,box-shadow,background-color] duration-150 focus:outline-none focus:ring-2 focus:ring-[#8C6623]/20 dark:focus:ring-[#D1AA63]/20 focus:border-[#8C6623] dark:focus:border-[#D1AA63] disabled:opacity-60 disabled:cursor-not-allowed';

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
            : 'border-[#DFD9CB] dark:border-[#243146]'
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
        className={`${CONTROL_BASE} min-h-[96px] leading-relaxed ${
          error
            ? 'border-[#991B1B] dark:border-[#F87171]'
            : 'border-[#DFD9CB] dark:border-[#243146]'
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
        className={`${CONTROL_BASE} sina-select-chevron ps-3.5 pe-9 ${
          error
            ? 'border-[#991B1B] dark:border-[#F87171]'
            : 'border-[#DFD9CB] dark:border-[#243146]'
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
