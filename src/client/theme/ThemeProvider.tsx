import React, { createContext, useContext, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';
export type LocaleMode = 'fa' | 'en';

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

  const setTheme = (mode: ThemeMode) => setThemeState(mode);
  const toggleTheme = () => setThemeState((prev) => (prev === 'light' ? 'dark' : 'light'));
  const setLocale = (mode: LocaleMode) => setLocaleState(mode);
  const toggleLocale = () => setLocaleState((prev) => (prev === 'fa' ? 'en' : 'fa'));
  const dir: 'rtl' | 'ltr' = locale === 'fa' ? 'rtl' : 'ltr';

  return (
    <ThemeContext.Provider
      value={{ theme, setTheme, toggleTheme, locale, setLocale, toggleLocale, dir }}
    >
      {children}
    </ThemeContext.Provider>
  );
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
