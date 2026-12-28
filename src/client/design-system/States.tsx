import React from 'react';
import { AlertCircle, FolderOpen, Loader2, RefreshCw } from 'lucide-react';
import { useOptionalI18n } from '../theme/ThemeProvider.tsx';
import { Button } from './Button.tsx';

interface EmptyStateProps {
  title: string;
  description: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
}

export function EmptyState({ title, description, icon, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-9 px-4 max-w-md mx-auto">
      <div className="h-11 w-11 rounded-md border border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] flex items-center justify-center text-[#8C6623] dark:text-[#D1AA63] mb-4">
        {icon ?? <FolderOpen className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h3 className="text-base font-semibold text-[#0F172A] dark:text-[#F4EFE6]">{title}</h3>
      <p className="mt-2 text-sm text-[#414E61] dark:text-[#CBD5E1] leading-relaxed">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function LoadingState({ label }: { label?: string }) {
  const { t } = useOptionalI18n();
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center gap-3 py-14 px-4 text-sm text-[#526071] dark:text-[#CBD5E1]"
    >
      <Loader2 className="h-5 w-5 animate-spin text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
      <span>{label ?? t('common.loading')}</span>
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  description: string;
  onRetry?: () => void;
}

export function ErrorState({ title, description, onRetry }: ErrorStateProps) {
  const { t } = useOptionalI18n();
  return (
    <div
      role="alert"
      className="rounded-lg border border-[#EAC8C5] dark:border-[#592323] bg-[#FCF2F2] dark:bg-[#271111] p-6 sm:p-7 text-center max-w-lg mx-auto"
    >
      <div className="inline-flex h-10 w-10 items-center justify-center rounded-md border border-[#EAC8C5] dark:border-[#592323] bg-[#FDFCF9] dark:bg-[#351717] text-[#991B1B] dark:text-[#FCA5A5] mb-3">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
      </div>
      <h3 className="text-sm font-semibold text-[#7F1D1D] dark:text-[#FCA5A5]">
        {title ?? t('common.errorTitle')}
      </h3>
      <p className="mt-1.5 text-xs text-[#991B1B] dark:text-[#FECACA] leading-relaxed">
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
            {t('common.retry')}
          </Button>
        </div>
      )}
    </div>
  );
}

function BoundaryErrorView({ onRetry }: { onRetry: () => void }) {
  const { t } = useOptionalI18n();
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[#F7F4EC] dark:bg-[#090E17]">
      <ErrorState
        title={t('common.errorBoundaryTitle')}
        description={t('common.errorBoundaryDesc')}
        onRetry={onRetry}
      />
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
      return <BoundaryErrorView onRetry={() => this.setState({ hasError: false })} />;
    }
    return this.props.children;
  }
}
