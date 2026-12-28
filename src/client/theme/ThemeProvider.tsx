import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { formatMoney, getCurrencyLabel, type CurrencyUnit } from '../../shared/localization/currency.ts';
import {
  formatDigits,
  formatJalaliDate,
  formatJalaliDateTime,
  formatJalaliWeekday,
  formatNumberLocalized,
} from '../../shared/localization/jalali.ts';
import { localizeErrorMessage, translate, type TranslationKey } from '../../shared/localization/i18n.ts';
import type { LocaleMode } from '../../shared/localization/locale.ts';

export type ThemeMode = 'light' | 'dark';
export type { LocaleMode };

interface ThemeContextValue {
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  locale: LocaleMode;
  setLocale: (mode: LocaleMode) => void;
  toggleLocale: () => void;
  dir: 'rtl' | 'ltr';
}

const ThemeContext = createContext<ThemeContextValue | null>(null);
const STORAGE_KEY = 'sina_legal_theme';
const LOCALE_STORAGE_KEY = 'sina_legal_locale';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'light';
  }
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      return saved;
    }
  } catch {
    // Ignore storage access errors inside sandboxed iframes
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readInitialLocale(): LocaleMode {
  if (typeof window === 'undefined') {
    return 'fa';
  }
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'en' || saved === 'fa') {
      return saved;
    }
  } catch {
    // Ignore storage access errors inside sandboxed iframes
  }
  return 'fa';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);
  const [locale, setLocaleState] = useState<LocaleMode>(readInitialLocale);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors
    }
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale === 'fa' ? 'fa' : 'en';
    root.dir = locale === 'fa' ? 'rtl' : 'ltr';
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage write errors
    }
  }, [locale]);

  const setTheme = useCallback((mode: ThemeMode) => setThemeState(mode), []);
  const toggleTheme = useCallback(
    () => setThemeState((prev) => (prev === 'light' ? 'dark' : 'light')),
    [],
  );
  const setLocale = useCallback((mode: LocaleMode) => setLocaleState(mode), []);
  const toggleLocale = useCallback(
    () => setLocaleState((prev) => (prev === 'fa' ? 'en' : 'fa')),
    [],
  );
  const dir: 'rtl' | 'ltr' = locale === 'fa' ? 'rtl' : 'ltr';

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, toggleTheme, locale, setLocale, toggleLocale, dir }),
    [theme, setTheme, toggleTheme, locale, setLocale, toggleLocale, dir],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return ctx;
}

const DEFAULT_THEME_FALLBACK: ThemeContextValue = {
  theme: 'light',
  setTheme: () => undefined,
  toggleTheme: () => undefined,
  locale: 'fa',
  setLocale: () => undefined,
  toggleLocale: () => undefined,
  dir: 'rtl',
};

export function useOptionalTheme(): ThemeContextValue {
  return useContext(ThemeContext) ?? DEFAULT_THEME_FALLBACK;
}

export interface I18nContextValue {
  locale: LocaleMode;
  dir: 'rtl' | 'ltr';
  isEn: boolean;
  setLocale: (mode: LocaleMode) => void;
  toggleLocale: () => void;
  t: (key: TranslationKey, params?: Record<string, string | number>) => string;
  localizeError: (error: unknown, fallbackKey?: TranslationKey) => string;
  formatMoney: (minorAmount: number, unit: CurrencyUnit) => string;
  getCurrencyLabel: (unit: CurrencyUnit) => string;
  formatDate: (input: string | Date) => string;
  formatDateTime: (input: string | Date) => string;
  formatWeekday: (input: Date) => string;
  formatDigits: (value: string | number) => string;
  formatNumber: (value: number) => string;
}

function buildI18nApi(ctx: ThemeContextValue): I18nContextValue {
  const locale = ctx.locale;
  return {
    locale,
    dir: ctx.dir,
    isEn: locale === 'en',
    setLocale: ctx.setLocale,
    toggleLocale: ctx.toggleLocale,
    t: (key, params) => translate(locale, key, params),
    localizeError: (error, fallbackKey = 'common.actionFailed') =>
      localizeErrorMessage(error, locale, fallbackKey),
    formatMoney: (minorAmount, unit) => formatMoney(minorAmount, unit, locale),
    getCurrencyLabel: (unit) => getCurrencyLabel(unit, locale),
    formatDate: (input) => formatJalaliDate(input, locale),
    formatDateTime: (input) => formatJalaliDateTime(input, locale),
    formatWeekday: (input) => formatJalaliWeekday(input, locale),
    formatDigits: (value) => formatDigits(value, locale),
    formatNumber: (value) => formatNumberLocalized(value, locale),
  };
}

export function useI18n(): I18nContextValue {
  const ctx = useTheme();
  return useMemo(() => buildI18nApi(ctx), [ctx]);
}

export function useOptionalI18n(): I18nContextValue {
  const ctx = useOptionalTheme();
  return useMemo(() => buildI18nApi(ctx), [ctx]);
}
