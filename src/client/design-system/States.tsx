import React from 'react';
import { AlertCircle, FolderOpen, Loader2, RefreshCw } from 'lucide-react';
import { Button } from './Button.tsx';

interface EmptyStateProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-8 px-4 max-w-md mx-auto">
      <div className="h-11 w-11 rounded-xl border border-[#E6E4DD] dark:border-[#1F293D] bg-[#FAF9F6] dark:bg-[#0D1420] flex items-center justify-center text-[#6B7280] dark:text-[#94A3B8] mb-4">
        {icon ?? <FolderOpen className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h3 className="text-base font-semibold text-[#111827] dark:text-[#F8FAFC]">{title}</h3>
      <p className="mt-2 text-sm text-[#4B5563] dark:text-[#CBD5E1] leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function LoadingState({ label = 'در حال بارگذاری اطلاعات...' }: { label?: string }) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center gap-3 py-12 px-4 text-sm text-[#4B5563] dark:text-[#CBD5E1]"
    >
      <Loader2 className="h-6 w-6 animate-spin text-[#111827] dark:text-[#CFA55B]" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  description: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = 'امکان دریافت اطلاعات وجود ندارد',
  description,
  onRetry,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-[#FECACA] dark:border-[#632623] bg-[#FEF2F2] dark:bg-[#2B1212] p-6 text-center max-w-lg mx-auto"
    >
      <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-white/80 dark:bg-[#3A1919] text-[#B91C1C] dark:text-[#FCA5A5] mb-3">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-[#991B1B] dark:text-[#FCA5A5]">{title}</h3>
      <p className="mt-1.5 text-xs text-[#B91C1C] dark:text-[#FECACA] leading-relaxed">
        {description}
      </p>
      {onRetry && (
        <div className="mt-4">
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            تلاش مجدد
          </Button>
        </div>
      )}
    </div>
  );
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#FAF9F6] dark:bg-[#0A0F18]">
          <ErrorState
            title="خطای غیرمنتظره در رابط کاربری"
            description="بخشی از صفحه با خطا مواجه شد. می‌توانید صفحه را بازنشانی کنید."
            onRetry={() => this.setState({ hasError: false })}
          />
        </div>
      );
    }
    return this.props.children;
  }
}
