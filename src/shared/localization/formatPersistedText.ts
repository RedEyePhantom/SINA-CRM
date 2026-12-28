import type { LocaleMode } from './locale.ts';

const PERSIAN_CHAR_RE = /[\u0600-\u06FF]/;

const EXACT_DEVICE_LABELS_EN: Record<string, string> = {
  'مرورگر وب': 'Web Browser',
  'مرورگر وب استاندارد': 'Standard Web Browser',
  'مرورگر Edge': 'Microsoft Edge',
  'مرورگر Chrome': 'Google Chrome',
  'مرورگر Firefox': 'Mozilla Firefox',
  'مرورگر Safari': 'Apple Safari',
};

const EXACT_AUDIT_SUMMARIES_EN: Record<string, string> = {
  'ورود موفق به حساب کاربری': 'Successful account sign-in.',
  'ثبت اولیه حساب کاربری و آغاز نشست': 'Initial account registration and session created.',
  'لغو نشست کاربر از پروفایل امنیتی': 'User session revoked from profile security panel.',
  'لغو تمامی نشست‌های فعال کاربر از سرور': 'All active user sessions revoked on server.',
};

export function formatDeviceLabelForLocale(label: string, locale: LocaleMode): string {
  if (locale === 'fa') return label;
  const trimmed = label.trim();
  if (!trimmed) return 'Web Browser';
  const exact = EXACT_DEVICE_LABELS_EN[trimmed];
  if (exact) return exact;
  if (PERSIAN_CHAR_RE.test(trimmed)) {
    if (trimmed.includes('Edge')) return 'Microsoft Edge';
    if (trimmed.includes('Chrome')) return 'Google Chrome';
    if (trimmed.includes('Firefox')) return 'Mozilla Firefox';
    if (trimmed.includes('Safari')) return 'Apple Safari';
    return 'Web Browser';
  }
  return trimmed;
}

export function formatAuditSummaryForLocale(
  log: {
    action: string;
    resourceType: string;
    resourceId: string;
    summary: string;
  },
  locale: LocaleMode,
): string {
  if (locale === 'fa') return log.summary;
  const raw = log.summary.trim();
  if (!raw) {
    return `${log.action} · ${log.resourceType}${log.resourceId ? ` (${log.resourceId})` : ''}`;
  }
  const exact = EXACT_AUDIT_SUMMARIES_EN[raw];
  if (exact) return exact;

  const csvMatch = /^خروجی CSV گزارش «(.+?)» \((\d+) ردیف\)/.exec(raw);
  if (csvMatch) {
    return `CSV export for "${csvMatch[1]}" (${csvMatch[2]} rows) downloaded.`;
  }
  const aiPolicyMatch = /^به‌روزرسانی سیاست دستیار هوش مصنوعی \((فعال|غیرفعال)\)$/.exec(raw);
  if (aiPolicyMatch) {
    return `AI Governance Policy updated (${aiPolicyMatch[1] === 'فعال' ? 'Enabled' : 'Disabled'}).`;
  }
  const kbIngestMatch = /^ثبت منبع حقوقی «(.+?)» \((\d+) قطعه · ([A-Z_]+)\)$/.exec(raw);
  if (kbIngestMatch) {
    return `Indexed legal knowledge source "${kbIngestMatch[1]}" (${kbIngestMatch[2]} chunks · ${kbIngestMatch[3]}).`;
  }
  const sessionRevokeMatch = /^لغو نشست\s+([a-zA-Z0-9_-]+)/.exec(raw);
  if (sessionRevokeMatch) {
    return `Revoked session ${sessionRevokeMatch[1]}.`;
  }

  if (PERSIAN_CHAR_RE.test(raw)) {
    return `${log.action} · ${log.resourceType}${log.resourceId ? ` (${log.resourceId})` : ''}`;
  }
  return raw;
}
