import type { LocaleMode } from './locale.ts';
import { ADMIN_EN, ADMIN_FA } from './dictionaries/admin.ts';
import { AI_EN, AI_FA } from './dictionaries/ai.ts';
import { COMMON_EN, COMMON_FA, interpolateMessage } from './dictionaries/common.ts';
import { CRM_EN, CRM_FA } from './dictionaries/crm.ts';
import { DOCS_EN, DOCS_FA } from './dictionaries/documents.ts';
import { FINANCE_EN, FINANCE_FA } from './dictionaries/finance.ts';
import { IDENTITY_EN, IDENTITY_FA } from './dictionaries/identity.ts';
import { MATTERS_EN, MATTERS_FA } from './dictionaries/matters.ts';
import { MESSAGING_EN, MESSAGING_FA } from './dictionaries/messaging.ts';
import { REPORTS_EN, REPORTS_FA } from './dictionaries/reports.ts';
import { SCHEDULE_EN, SCHEDULE_FA } from './dictionaries/schedule.ts';
import { SHELL_EN, SHELL_FA } from './dictionaries/shell.ts';
import { localizeValidationMessage } from '../validation/zodLocale.ts';

function mergeDictionariesStrict<T extends Record<string, Record<string, string>>>(
  sections: T,
): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [sectionName, entries] of Object.entries(sections)) {
    for (const [key, value] of Object.entries(entries)) {
      if (Object.prototype.hasOwnProperty.call(merged, key)) {
        throw new Error(`Duplicate translation key "${key}" detected in section "${sectionName}".`);
      }
      if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error(`Empty translation value for key "${key}" in section "${sectionName}".`);
      }
      merged[key] = value;
    }
  }
  return merged;
}

export const DICTIONARY_FA = {
  ...COMMON_FA,
  ...SHELL_FA,
  ...IDENTITY_FA,
  ...ADMIN_FA,
  ...CRM_FA,
  ...MATTERS_FA,
  ...DOCS_FA,
  ...SCHEDULE_FA,
  ...FINANCE_FA,
  ...MESSAGING_FA,
  ...AI_FA,
  ...REPORTS_FA,
} as const;

export type TranslationKey = keyof typeof DICTIONARY_FA;

export const DICTIONARY_EN: Record<TranslationKey, string> = {
  ...COMMON_EN,
  ...SHELL_EN,
  ...IDENTITY_EN,
  ...ADMIN_EN,
  ...CRM_EN,
  ...MATTERS_EN,
  ...DOCS_EN,
  ...SCHEDULE_EN,
  ...FINANCE_EN,
  ...MESSAGING_EN,
  ...AI_EN,
  ...REPORTS_EN,
};

export function assertDictionaryIntegrity(): void {
  mergeDictionariesStrict({
    COMMON_FA,
    SHELL_FA,
    IDENTITY_FA,
    ADMIN_FA,
    CRM_FA,
    MATTERS_FA,
    DOCS_FA,
    SCHEDULE_FA,
    FINANCE_FA,
    MESSAGING_FA,
    AI_FA,
    REPORTS_FA,
  });
  mergeDictionariesStrict({
    COMMON_EN,
    SHELL_EN,
    IDENTITY_EN,
    ADMIN_EN,
    CRM_EN,
    MATTERS_EN,
    DOCS_EN,
    SCHEDULE_EN,
    FINANCE_EN,
    MESSAGING_EN,
    AI_EN,
    REPORTS_EN,
  });

  const faKeys = Object.keys(DICTIONARY_FA);
  const enKeys = Object.keys(DICTIONARY_EN);
  const faSet = new Set(faKeys);
  const enSet = new Set(enKeys);

  for (const key of faKeys) {
    if (!enSet.has(key)) {
      throw new Error(`Missing English translation key "${key}".`);
    }
    const val = DICTIONARY_EN[key as TranslationKey];
    if (typeof val !== 'string' || val.trim().length === 0) {
      throw new Error(`Empty English translation for key "${key}".`);
    }
  }
  for (const key of enKeys) {
    if (!faSet.has(key)) {
      throw new Error(`Missing Persian translation key "${key}".`);
    }
    const val = DICTIONARY_FA[key as TranslationKey];
    if (typeof val !== 'string' || val.trim().length === 0) {
      throw new Error(`Empty Persian translation for key "${key}".`);
    }
  }
}

export function translate(
  locale: LocaleMode,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const table: Record<string, string> = locale === 'en' ? DICTIONARY_EN : DICTIONARY_FA;
  if (!Object.prototype.hasOwnProperty.call(table, key)) {
    throw new Error(`Missing translation key "${String(key)}" for locale "${locale}".`);
  }
  const template = table[key];
  if (typeof template !== 'string' || template.length === 0) {
    throw new Error(`Empty translation value for key "${String(key)}" in locale "${locale}".`);
  }
  return interpolateMessage(template, params, locale);
}

export function localizeErrorMessage(
  error: unknown,
  locale: LocaleMode,
  fallbackKey: TranslationKey = 'common.actionFailed',
): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';

  if (!raw.trim()) {
    return translate(locale, fallbackKey);
  }
  if (locale === 'fa') {
    return raw;
  }

  return localizeValidationMessage(raw, 'en', translate('en', fallbackKey));
}
