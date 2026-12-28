import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AI_CITATION_VERIFICATION_LABELS_FA,
  AI_REVIEW_STATUS_LABELS_FA,
  AI_SOURCE_CATEGORY_LABELS_FA,
  AI_TASK_MODE_LABELS_FA,
  getAiCitationVerificationLabel,
  getAiReviewStatusLabel,
  getAiSourceCategoryLabel,
  getAiSourceShortLabel,
  getAiTaskModeLabel,
} from '../src/shared/ai/aiTypes.ts';
import {
  AI_DRAFT_STATUS_LABELS_FA,
  AI_DRAFT_TYPE_LABELS_FA,
  getAiDraftShortStatusLabel,
  getAiDraftStatusLabel,
  getAiDraftTypeLabel,
  getClauseRiskLevelLabel,
  getVersionOriginLabel,
} from '../src/shared/ai/draftingTypes.ts';
import {
  SYSTEM_ROLES,
  getRoleLabel,
} from '../src/shared/auth/roles.ts';
import {
  CLIENT_LIFECYCLE_LABELS_FA,
  getClientLifecycleLabel,
  getInquiryStatusLabel,
} from '../src/shared/crm/crmTypes.ts';
import { getDocumentCategoryLabel } from '../src/shared/documents/documentTypes.ts';
import {
  getInvoiceStatusLabel,
  getLedgerEntryTypeLabel,
  getPaymentMethodLabel,
} from '../src/shared/finance/financeTypes.ts';
import { formatMoney, getCurrencyLabel } from '../src/shared/localization/currency.ts';
import {
  formatAuditSummaryForLocale,
  formatDeviceLabelForLocale,
} from '../src/shared/localization/formatPersistedText.ts';
import {
  DICTIONARY_EN,
  DICTIONARY_FA,
  assertDictionaryIntegrity,
  localizeErrorMessage,
  translate,
} from '../src/shared/localization/i18n.ts';
import {
  formatDigits,
  formatJalaliDate,
  formatJalaliDateTime,
  formatJalaliWeekday,
  formatNumberLocalized,
} from '../src/shared/localization/jalali.ts';
import {
  getMatterCategoryLabel,
  getMatterPriorityLabel,
  getMatterStatusLabel,
} from '../src/shared/matters/matterTypes.ts';
import {
  getMessageChannelLabel,
  getNotificationCategoryLabel,
  getThreadStatusLabel,
} from '../src/shared/messaging/messagingTypes.ts';
import {
  getKnowledgeSourceTypeLabel,
  getKnowledgeVerificationLabel,
} from '../src/shared/rag/ragTypes.ts';
import {
  getReportTabLabel,
  getReportTimeframeLabel,
} from '../src/shared/reports/reportTypes.ts';
import {
  getCalendarEventKindLabel,
  getTaskPriorityLabel,
  getTaskStatusLabel,
} from '../src/shared/schedule/scheduleTypes.ts';
import {
  getFirstZodErrorMessage,
  localizeValidationMessage,
} from '../src/shared/validation/zodLocale.ts';

const PERSIAN_RE = /[\u0600-\u06FF]/;

function collectSourceFiles(dir: string, predicate: (filePath: string) => boolean): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath, predicate));
    } else if (entry.isFile() && predicate(fullPath)) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Bilingual Localization Architecture (FA / EN)', () => {
  it('verifies complete FA/EN dictionary key parity, non-empty values, and zero duplicate namespaces', () => {
    expect(() => assertDictionaryIntegrity()).not.toThrow();

    const faKeys = Object.keys(DICTIONARY_FA).sort();
    const enKeys = Object.keys(DICTIONARY_EN).sort();
    expect(faKeys.length).toBeGreaterThan(1500);
    expect(enKeys).toEqual(faKeys);
  });

  it('contains zero Persian characters in DICTIONARY_EN (except intentional native language-switcher label)', () => {
    const allowedPersianKeysInEn = new Set([
      'shell.switchLangLabel',
      'shell.switchLangFullLabel',
    ]);
    const offenders: string[] = [];

    for (const [key, value] of Object.entries(DICTIONARY_EN)) {
      if (allowedPersianKeysInEn.has(key)) continue;
      if (PERSIAN_RE.test(value)) {
        offenders.push(`${key}: ${value}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('interpolates parameters cleanly per locale and throws on missing keys or missing params (never falls back to Persian in EN)', () => {
    expect(translate('en', 'shell.activeFirmLabel', { firm: 'Sina Chambers' })).toBe(
      'Active firm: Sina Chambers',
    );
    expect(translate('fa', 'shell.activeFirmLabel', { firm: 'سینا' })).toBe(
      'موسسه فعال: سینا',
    );

    // Numeric parameters adapt per locale
    expect(translate('en', 'designLab.healthHttpError', { status: 503 })).toBe(
      'Server error (503)',
    );
    expect(translate('fa', 'designLab.healthHttpError', { status: 503 })).toBe(
      'خطای سرور (۵۰۳)',
    );

    // Strict throws on missing key or missing param
    expect(() =>
      translate('en', 'nonexistent.missing.key' as keyof typeof DICTIONARY_EN),
    ).toThrow(/Missing translation key/);
    expect(() =>
      translate('en', 'shell.activeFirmLabel', {}),
    ).toThrow(/Missing interpolation parameter/);
  });

  it('formats money, numbers, digits, and dates cleanly in both fa and en locales', () => {
    expect(formatMoney(15_000_000, 'IRT', 'en')).toBe('15,000,000 Toman');
    expect(formatMoney(15_000_000, 'IRR', 'en')).toBe('15,000,000 IRR');
    expect(getCurrencyLabel('IRT', 'en')).toBe('Toman');
    expect(getCurrencyLabel('IRR', 'en')).toBe('IRR');

    expect(formatDigits('1405/01/01', 'en')).toBe('1405/01/01');
    expect(formatDigits('1405/01/01', 'fa')).toBe('۱۴۰۵/۰۱/۰۱');
    expect(formatNumberLocalized(12345, 'en')).toBe('12,345');
    expect(formatNumberLocalized(12345, 'fa')).toBe('۱۲,۳۴۵');

    const dt = new Date('2026-03-21T10:30:00Z');
    const enDate = formatJalaliDate(dt, 'en');
    const enDateTime = formatJalaliDateTime(dt, 'en');
    const enWeekday = formatJalaliWeekday(dt, 'en');
    expect(PERSIAN_RE.test(enDate)).toBe(false);
    expect(PERSIAN_RE.test(enDateTime)).toBe(false);
    expect(PERSIAN_RE.test(enWeekday)).toBe(false);
    expect(formatJalaliDate('not-a-date', 'en')).toBe('Invalid date');
  });

  it('localizes all shared domain enum getters into English with zero Persian leakage', () => {
    const enLabels: string[] = [
      ...SYSTEM_ROLES.map((r) => getRoleLabel(r, 'en')),
      ...(
        Object.keys(CLIENT_LIFECYCLE_LABELS_FA) as Array<keyof typeof CLIENT_LIFECYCLE_LABELS_FA>
      ).map((s) => getClientLifecycleLabel(s, 'en')),
      getClientLifecycleLabel('ACTIVE_CLIENT', 'en'),
      getInquiryStatusLabel('NEW', 'en'),
      getMatterStatusLabel('ACTIVE', 'en'),
      getMatterCategoryLabel('COMMERCIAL', 'en'),
      getMatterPriorityLabel('URGENT', 'en'),
      getDocumentCategoryLabel('CONTRACT', 'en'),
      getTaskStatusLabel('IN_PROGRESS', 'en'),
      getTaskPriorityLabel('HIGH', 'en'),
      getCalendarEventKindLabel('COURT_HEARING', 'en'),
      getInvoiceStatusLabel('ISSUED', 'en'),
      getPaymentMethodLabel('SANDBOX_GATEWAY', 'en'),
      getLedgerEntryTypeLabel('INVOICE_ISSUED', 'en'),
      getMessageChannelLabel('CLIENT_PORTAL', 'en'),
      getThreadStatusLabel('WAITING_CLIENT', 'en'),
      getNotificationCategoryLabel('DEADLINE_ALERT', 'en'),
      ...(Object.keys(AI_TASK_MODE_LABELS_FA) as Array<keyof typeof AI_TASK_MODE_LABELS_FA>).map(
        (m) => getAiTaskModeLabel(m, 'en'),
      ),
      ...(
        Object.keys(AI_SOURCE_CATEGORY_LABELS_FA) as Array<
          keyof typeof AI_SOURCE_CATEGORY_LABELS_FA
        >
      ).map((c) => `${getAiSourceCategoryLabel(c, 'en')} | ${getAiSourceShortLabel(c, 'en')}`),
      ...(
        Object.keys(AI_REVIEW_STATUS_LABELS_FA) as Array<
          keyof typeof AI_REVIEW_STATUS_LABELS_FA
        >
      ).map((r) => getAiReviewStatusLabel(r, 'en')),
      ...(
        Object.keys(AI_CITATION_VERIFICATION_LABELS_FA) as Array<
          keyof typeof AI_CITATION_VERIFICATION_LABELS_FA
        >
      ).map((v) => getAiCitationVerificationLabel(v, 'en')),
      ...(
        Object.keys(AI_DRAFT_TYPE_LABELS_FA) as Array<keyof typeof AI_DRAFT_TYPE_LABELS_FA>
      ).map((d) => getAiDraftTypeLabel(d, 'en')),
      ...(
        Object.keys(AI_DRAFT_STATUS_LABELS_FA) as Array<keyof typeof AI_DRAFT_STATUS_LABELS_FA>
      ).map((d) => `${getAiDraftStatusLabel(d, 'en')} | ${getAiDraftShortStatusLabel(d, 'en')}`),
      getClauseRiskLevelLabel('HIGH', 'en'),
      getVersionOriginLabel('AI_GENERATED', 'en'),
      getKnowledgeSourceTypeLabel('STATUTE', 'en'),
      getKnowledgeVerificationLabel('VERIFIED_OFFICIAL_STATUTE', 'en'),
      getReportTabLabel('executive', 'en'),
      getReportTimeframeLabel('30D', 'en'),
    ];

    for (const label of enLabels) {
      expect(label.trim().length).toBeGreaterThan(0);
      expect(PERSIAN_RE.test(label)).toBe(false);
    }
  });

  it('localizes Zod validation errors, dynamic error strings, device labels, and audit summaries into English', () => {
    const schema = z.string().min(5, 'حداقل ۵ کاراکتر وارد کنید.');
    const parsed = schema.safeParse('ab');
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(getFirstZodErrorMessage(parsed.error, 'en')).toBe('Enter at least 5 characters.');
    }

    expect(localizeValidationMessage('شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.', 'en')).toBe(
      'Mobile number must be 11 digits starting with 09.',
    );
    expect(
      localizeValidationMessage(
        'الزام تایید انسانی وکیل برای خروجی‌های هوش مصنوعی غیرقابل غیرفعال‌سازی است.',
        'en',
      ),
    ).toBe('Mandatory attorney review for AI outputs cannot be disabled.');
    expect(
      localizeErrorMessage(new Error('خطای سرویس استخراج متن (502)'), 'en', 'common.actionFailed'),
    ).toBe('OCR extraction service error (502)');
    expect(localizeErrorMessage(new Error('متن خطای ناشناخته'), 'en', 'common.actionFailed')).toBe(
      'Action failed.',
    );

    expect(formatDeviceLabelForLocale('مرورگر Chrome', 'en')).toBe('Google Chrome');
    expect(formatAuditSummaryForLocale(
      {
        action: 'USER_LOGIN',
        resourceType: 'USER_SESSION',
        resourceId: 'sess_1',
        summary: 'ورود موفق به حساب کاربری',
      },
      'en',
    )).toBe('Successful account sign-in.');
  });

  it('verifies zero unexpected hardcoded Persian strings remain in UI components (.tsx) and hooks (use*.ts)', () => {
    const rootDir = process.cwd();
    const uiFiles = [
      path.join(rootDir, 'src/App.tsx'),
      ...collectSourceFiles(path.join(rootDir, 'src/client'), (f) => {
        const base = path.basename(f);
        return f.endsWith('.tsx') || /^use[A-Z].*\.ts$/.test(base);
      }),
    ];

    // Allow only deliberate regex/locale-comparison matchers on persisted records
    const allowedLinePatterns: RegExp[] = [
      /const\s+faDefault\s*=\s*'موکل حقیقی'/,
      /locale\s*===\s*'en'\s*\?\s*'%'\s*:\s*'٪'/,
      /\.\s*exec\(trimmed\)/,
      /test\(inst\.title\.trim\(\)\)/,
    ];

    const violations: string[] = [];
    for (const filePath of uiFiles) {
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (!PERSIAN_RE.test(line)) return;
        const strippedComment = line.trim();
        if (strippedComment.startsWith('//') || strippedComment.startsWith('*')) return;
        if (allowedLinePatterns.some((rx) => rx.test(line))) return;
        violations.push(`${path.relative(rootDir, filePath)}:${idx + 1}: ${strippedComment}`);
      });
    }

    expect(violations).toEqual([]);
  });
});
