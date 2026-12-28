// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthModal } from '../src/client/components/AuthModal.tsx';
import { ToastProvider } from '../src/client/design-system/ToastProvider.tsx';
import { PublicEntryPage } from '../src/client/pages/PublicEntryPage.tsx';
import { ThemeProvider, useI18n } from '../src/client/theme/ThemeProvider.tsx';

vi.mock('../src/client/auth/AuthContext.tsx', () => ({
  useAuth: () => ({
    authReady: true,
    user: null,
    serverSession: null,
    profile: null,
    privateInfo: null,
    sessions: [],
    currentSessionId: null,
    userFirmLinks: [],
    activeFirm: null,
    activeMembership: null,
    firmMemberships: [],
    firmAuditLogs: [],
    userAuditLogs: [],
    selectFirm: vi.fn(),
    refreshServerSession: vi.fn(),
    signInWithGoogle: vi.fn(),
    signInWithEmail: vi.fn(),
    registerWithEmail: vi.fn(),
    sendPasswordReset: vi.fn(),
    resendVerificationEmail: vi.fn(),
    signOutUser: vi.fn(),
  }),
}));

const PERSIAN_WITHOUT_SWITCH_BTN = /[\u0600-\u06FF]/;

function assertNoUnintendedPersianInDom(container: HTMLElement): void {
  const fullText = (container.textContent ?? '').replace(/فارسی(\s*\(RTL\))?/g, '');
  expect(fullText).not.toMatch(PERSIAN_WITHOUT_SWITCH_BTN);
}

function ProbeBanner() {
  const { locale, dir, t, toggleLocale, formatMoney, formatDigits } = useI18n();
  return (
    <div>
      <span data-testid="probe-locale">{locale}</span>
      <span data-testid="probe-dir">{dir}</span>
      <span data-testid="probe-brand">{t('brand.name')}</span>
      <span data-testid="probe-money">{formatMoney(25_000_000, 'IRT')}</span>
      <span data-testid="probe-digits">{formatDigits('1405')}</span>
      <button type="button" data-testid="probe-toggle" onClick={toggleLocale}>
        {t('shell.switchLangLabel')}
      </button>
    </div>
  );
}

describe('Bilingual React Components & RTL/LTR DOM Synchronization', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = '';
    document.documentElement.dir = '';
    if (!window.matchMedia) {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        })),
      });
    }
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('syncs <html lang/dir> live, persists locale in localStorage across remounts, and formats money/digits dynamically', async () => {
    const first = render(
      <ThemeProvider>
        <ProbeBanner />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('probe-locale').textContent).toBe('fa');
    expect(screen.getByTestId('probe-dir').textContent).toBe('rtl');
    expect(document.documentElement.lang).toBe('fa');
    expect(document.documentElement.dir).toBe('rtl');
    expect(screen.getByTestId('probe-brand').textContent).toBe('اتوماسیون حقوقی سینا');
    expect(screen.getByTestId('probe-money').textContent).toBe('۲۵,۰۰۰,۰۰۰ تومان');

    fireEvent.click(screen.getByTestId('probe-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('probe-locale').textContent).toBe('en');
      expect(document.documentElement.lang).toBe('en');
      expect(document.documentElement.dir).toBe('ltr');
    });

    expect(screen.getByTestId('probe-brand').textContent).toBe('Sina Legal Chambers');
    expect(screen.getByTestId('probe-money').textContent).toBe('25,000,000 Toman');
    expect(screen.getByTestId('probe-digits').textContent).toBe('1405');
    expect(window.localStorage.getItem('sina_legal_locale')).toBe('en');

    first.unmount();

    // Verify localStorage persistence on clean remount
    render(
      <ThemeProvider>
        <ProbeBanner />
      </ThemeProvider>,
    );

    expect(screen.getByTestId('probe-locale').textContent).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(screen.getByTestId('probe-brand').textContent).toBe('Sina Legal Chambers');
  });

  it('renders PublicEntryPage in English LTR with zero stray Persian strings and supports instant FA<->EN toggle', async () => {
    window.localStorage.setItem('sina_legal_locale', 'en');
    const onNavigate = vi.fn();

    const { container } = render(
      <ThemeProvider>
        <ToastProvider>
          <PublicEntryPage onNavigate={onNavigate} />
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(screen.getAllByText(/Sina Legal Chambers/i).length).toBeGreaterThan(0);
    assertNoUnintendedPersianInDom(container);

    // Toggle back to Persian
    const switchBtns = screen.getAllByRole('button', { name: /Switch language to Persian/i });
    fireEvent.click(switchBtns[0]!);

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('fa');
      expect(document.documentElement.dir).toBe('rtl');
    });
    expect(screen.getAllByText(/اتوماسیون حقوقی سینا/).length).toBeGreaterThan(0);

    // Toggle back to English
    const switchEnBtns = screen.getAllByRole('button', { name: /تغییر زبان به انگلیسی/ });
    fireEvent.click(switchEnBtns[0]!);

    await waitFor(() => {
      expect(document.documentElement.lang).toBe('en');
      expect(document.documentElement.dir).toBe('ltr');
    });
    assertNoUnintendedPersianInDom(container);
  });

  it('renders AuthModal cleanly in English LTR with localized email/register/reset tabs and validation', async () => {
    window.localStorage.setItem('sina_legal_locale', 'en');

    const { baseElement } = render(
      <ThemeProvider>
        <ToastProvider>
          <AuthModal open={true} onClose={vi.fn()} roleHint="client" />
        </ToastProvider>
      </ThemeProvider>,
    );

    expect(screen.getByText(/Client Portal Sign In/i)).toBeInTheDocument();
    assertNoUnintendedPersianInDom(baseElement);

    fireEvent.click(screen.getByRole('tab', { name: /Email/i }));
    expect(screen.getByRole('button', { name: /Sign In with Email/i })).toBeInTheDocument();
    assertNoUnintendedPersianInDom(baseElement);

    fireEvent.click(screen.getByRole('tab', { name: /Register/i }));
    expect(
      screen.getByRole('button', { name: /Register & Verify Email/i }),
    ).toBeInTheDocument();
    assertNoUnintendedPersianInDom(baseElement);

    // Trigger invalid form validation in English mode
    const nameInput = screen.getByLabelText(/Full Name/i);
    const emailInput = screen.getByLabelText(/Email Address/i);
    const passwordInput = screen.getByLabelText(/Password/i);
    fireEvent.change(nameInput, { target: { value: 'a' } });
    fireEvent.change(emailInput, { target: { value: 'client@sina.test' } });
    fireEvent.change(passwordInput, { target: { value: 'secret123' } });
    fireEvent.submit(nameInput.closest('form')!);
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Enter at least 2 characters/i);
    });
    assertNoUnintendedPersianInDom(baseElement);
  });
});
