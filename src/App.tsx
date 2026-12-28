import { lazy, Suspense, useState } from 'react';
import { AuthProvider } from './client/auth/AuthContext.tsx';
import { AppErrorBoundary, LoadingState } from './client/design-system/States.tsx';
import { ToastProvider } from './client/design-system/ToastProvider.tsx';
import type { AppView } from './client/layouts/PublicTopBar.tsx';
import { PublicEntryPage } from './client/pages/PublicEntryPage.tsx';
import { ThemeProvider, useOptionalI18n } from './client/theme/ThemeProvider.tsx';

const WorkspaceShellPage = lazy(() =>
  import('./client/pages/WorkspaceShellPage.tsx').then((m) => ({
    default: m.WorkspaceShellPage,
  })),
);

function WorkspaceFallback() {
  const { t } = useOptionalI18n();
  return (
    <div className="min-h-screen flex items-center justify-center bg-[#F7F4EC] dark:bg-[#090E17]">
      <LoadingState label={t('shell.loadingWorkspace')} />
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<AppView>('public');
  const [sectionId, setSectionId] = useState<string | undefined>(undefined);

  const handleNavigate = (nextView: AppView, nextSectionId?: string) => {
    setView(nextView);
    setSectionId(nextSectionId);
    window.scrollTo({ top: 0 });
  };

  return (
    <ThemeProvider>
      <ToastProvider>
        <AppErrorBoundary>
          <AuthProvider>
            {view === 'public' ? (
              <PublicEntryPage onNavigate={handleNavigate} />
            ) : (
              <Suspense fallback={<WorkspaceFallback />}>
                <WorkspaceShellPage
                  mode={view}
                  initialSectionId={sectionId}
                  onNavigate={handleNavigate}
                />
              </Suspense>
            )}
          </AuthProvider>
        </AppErrorBoundary>
      </ToastProvider>
    </ThemeProvider>
  );
}
