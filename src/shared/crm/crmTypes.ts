import { z } from 'zod';
import { toLatinDigits } from '../localization/jalali.ts';
import type { LocaleMode } from '../localization/locale.ts';
import {
  iranianMobileSchema,
  isValidIranianNationalId,
  nonEmptyPersianTextSchema,
  safeEmailSchema,
} from '../validation/primitives.ts';

export const CLIENT_LIFECYCLE_STAGES = [
  'LEAD',
  'INQUIRY_RECEIVED',
  'INITIAL_REVIEW',
  'CONFLICT_CHECK',
  'CONSULTATION_PENDING',
  'CONSULTATION_COMPLETED',
  'ENGAGEMENT_PENDING',
  'ACTIVE_CLIENT',
  'INACTIVE_CLIENT',
  'DECLINED',
  'ARCHIVED',
] as const;

export type ClientLifecycleStage = (typeof CLIENT_LIFECYCLE_STAGES)[number];

export const CLIENT_LIFECYCLE_LABELS_FA: Record<ClientLifecycleStage, string> = {
  LEAD: 'سرنخ اولیه',
  INQUIRY_RECEIVED: 'تقاضای ثبت‌شده',
  INITIAL_REVIEW: 'بررسی اولیه',
  CONFLICT_CHECK: 'در انتظار بررسی تعارض',
  CONSULTATION_PENDING: 'در انتظار مشاوره',
  CONSULTATION_COMPLETED: 'مشاوره انجام‌شده',
  ENGAGEMENT_PENDING: 'در انتظار قرارداد وکالت',
  ACTIVE_CLIENT: 'موکل فعال',
  INACTIVE_CLIENT: 'موکل غیرفعال',
  DECLINED: 'رد شده',
  ARCHIVED: 'بایگانی شده',
};

export const CLIENT_LIFECYCLE_LABELS_EN: Record<ClientLifecycleStage, string> = {
  LEAD: 'Initial Lead',
  INQUIRY_RECEIVED: 'Inquiry Received',
  INITIAL_REVIEW: 'Initial Review',
  CONFLICT_CHECK: 'Conflict Screening',
  CONSULTATION_PENDING: 'Consultation Pending',
  CONSULTATION_COMPLETED: 'Consultation Completed',
  ENGAGEMENT_PENDING: 'Retainer Pending',
  ACTIVE_CLIENT: 'Active Client',
  INACTIVE_CLIENT: 'Inactive Client',
  DECLINED: 'Declined',
  ARCHIVED: 'Archived',
};

export function getClientLifecycleLabel(stage: ClientLifecycleStage, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? CLIENT_LIFECYCLE_LABELS_EN : CLIENT_LIFECYCLE_LABELS_FA)[stage] ?? stage;
}

export const WEEKDAY_CODES = ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI'] as const;
export type WeekdayCode = (typeof WEEKDAY_CODES)[number];

export const WEEKDAY_LABELS_FA: Record<WeekdayCode, string> = {
  SAT: 'شنبه',
  SUN: 'یکشنبه',
  MON: 'دوشنبه',
  TUE: 'سه‌شنبه',
  WED: 'چهارشنبه',
  THU: 'پنج‌شنبه',
  FRI: 'جمعه',
};

export const WEEKDAY_LABELS_EN: Record<WeekdayCode, string> = {
  SAT: 'Saturday',
  SUN: 'Sunday',
  MON: 'Monday',
  TUE: 'Tuesday',
  WED: 'Wednesday',
  THU: 'Thursday',
  FRI: 'Friday',
};

export function getWeekdayLabel(code: WeekdayCode, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? WEEKDAY_LABELS_EN : WEEKDAY_LABELS_FA)[code] ?? code;
}

export const INQUIRY_STATUSES = [
  'NEW',
  'CONFLICT_REVIEW',
  'CONSULTATION_SCHEDULED',
  'CONVERTED',
  'DECLINED',
] as const;
export type InquiryStatus = (typeof INQUIRY_STATUSES)[number];

export const INQUIRY_STATUS_LABELS_FA: Record<InquiryStatus, string> = {
  NEW: 'تقاضای جدید',
  CONFLICT_REVIEW: 'در حال بررسی تعارض',
  CONSULTATION_SCHEDULED: 'نوبت مشاوره تنظیم‌شده',
  CONVERTED: 'تبدیل‌شده به موکل/پرونده',
  DECLINED: 'رد شده',
};

export const INQUIRY_STATUS_LABELS_EN: Record<InquiryStatus, string> = {
  NEW: 'New Inquiry',
  CONFLICT_REVIEW: 'Conflict Review',
  CONSULTATION_SCHEDULED: 'Consultation Scheduled',
  CONVERTED: 'Converted to Client / Matter',
  DECLINED: 'Declined',
};

export function getInquiryStatusLabel(status: InquiryStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? INQUIRY_STATUS_LABELS_EN : INQUIRY_STATUS_LABELS_FA)[status] ?? status;
}

export const CONSULTATION_TYPES = ['IN_PERSON', 'TELEPHONE', 'ONLINE'] as const;
export type ConsultationType = (typeof CONSULTATION_TYPES)[number];

export const CONSULTATION_TYPE_LABELS_FA: Record<ConsultationType, string> = {
  IN_PERSON: 'حضوری',
  TELEPHONE: 'تلفنی',
  ONLINE: 'آنلاین',
};

export const CONSULTATION_TYPE_LABELS_EN: Record<ConsultationType, string> = {
  IN_PERSON: 'In-Person',
  TELEPHONE: 'Telephone',
  ONLINE: 'Online Video',
};

export function getConsultationTypeLabel(type: ConsultationType, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? CONSULTATION_TYPE_LABELS_EN : CONSULTATION_TYPE_LABELS_FA)[type] ?? type;
}

export const CONSULTATION_STAGES = ['INITIAL', 'FOLLOW_UP'] as const;
export type ConsultationStage = (typeof CONSULTATION_STAGES)[number];

export const CONSULTATION_STAGE_LABELS_FA: Record<ConsultationStage, string> = {
  INITIAL: 'مشاوره اولیه',
  FOLLOW_UP: 'مشاوره پیگیری',
};

export const CONSULTATION_STAGE_LABELS_EN: Record<ConsultationStage, string> = {
  INITIAL: 'Initial Consultation',
  FOLLOW_UP: 'Follow-Up Consultation',
};

export function getConsultationStageLabel(stage: ConsultationStage, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? CONSULTATION_STAGE_LABELS_EN : CONSULTATION_STAGE_LABELS_FA)[stage] ?? stage;
}

export const CONSULTATION_STATUSES = ['SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const;
export type ConsultationStatus = (typeof CONSULTATION_STATUSES)[number];

export const CONSULTATION_STATUS_LABELS_FA: Record<ConsultationStatus, string> = {
  SCHEDULED: 'زمان‌بندی‌شده',
  COMPLETED: 'انجام‌شده',
  CANCELLED: 'لغوشده',
  NO_SHOW: 'عدم حضور',
};

export const CONSULTATION_STATUS_LABELS_EN: Record<ConsultationStatus, string> = {
  SCHEDULED: 'Scheduled',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'No-Show',
};

export function getConsultationStatusLabel(status: ConsultationStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? CONSULTATION_STATUS_LABELS_EN : CONSULTATION_STATUS_LABELS_FA)[status] ?? status;
}

export const CONFLICT_REVIEW_STATUSES = [
  'PENDING_HUMAN_REVIEW',
  'CLEARED',
  'CONFIRMED_CONFLICT',
] as const;
export type ConflictReviewStatus = (typeof CONFLICT_REVIEW_STATUSES)[number];

export const CONFLICT_REVIEW_LABELS_FA: Record<ConflictReviewStatus, string> = {
  PENDING_HUMAN_REVIEW: 'نیازمند بررسی و تصمیم انسانی',
  CLEARED: 'تایید عدم تعارض (مجاز)',
  CONFIRMED_CONFLICT: 'تعارض قطعی تاییدشده (منع قبول)',
};

export const CONFLICT_REVIEW_LABELS_EN: Record<ConflictReviewStatus, string> = {
  PENDING_HUMAN_REVIEW: 'Pending Attorney Review',
  CLEARED: 'Conflict Cleared (Eligible)',
  CONFIRMED_CONFLICT: 'Conflict Confirmed (Decline Representation)',
};

export function getConflictReviewLabel(status: ConflictReviewStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? CONFLICT_REVIEW_LABELS_EN : CONFLICT_REVIEW_LABELS_FA)[status] ?? status;
}

export const DEFAULT_FIRM_SPECIALTIES = [
  'دعاوی حقوقی و قراردادها',
  'امور کیفری',
  'دعاوی خانواده',
  'امور تجاری و شرکت‌ها',
  'امور ملکی و ثبتی',
  'دیوان عدالت اداری و مالیاتی',
] as const;

export const DEFAULT_FIRM_SPECIALTIES_EN = [
  'Civil Litigation & Contracts',
  'Criminal Defense & Prosecution',
  'Family Law',
  'Corporate & Commercial Law',
  'Real Estate & Registry Disputes',
  'Administrative Court & Tax Appeals',
] as const;

export function getDefaultFirmSpecialties(locale: LocaleMode = 'fa'): readonly string[] {
  return locale === 'en' ? DEFAULT_FIRM_SPECIALTIES_EN : DEFAULT_FIRM_SPECIALTIES;
}

export const practiceConfigSchema = z.object({
  specialties: z
    .array(nonEmptyPersianTextSchema(2, 80))
    .min(1, 'حداقل یک تخصص حقوقی باید ثبت شود.')
    .max(25, 'حداکثر ۲۵ تخصص مجاز است.'),
  startHour: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'ساعت شروع نامعتبر است.'),
  endHour: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'ساعت پایان نامعتبر است.'),
  workingDays: z.array(z.enum(WEEKDAY_CODES)).min(1, 'حداقل یک روز کاری انتخاب کنید.').max(7),
  defaultConsultationFee: z.number().int('مبلغ حق‌المشاوره باید عدد صحیح باشد.').min(0).max(1_000_000_000_000),
  conflictMatchThreshold: z.number().int().min(50).max(95),
});

export const departmentSchema = z.object({
  name: nonEmptyPersianTextSchema(2, 100),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, 'کد دپارتمان باید حداقل ۲ کاراکتر باشد.')
    .max(24, 'کد دپارتمان حداکثر ۲۴ کاراکتر است.')
    .regex(/^[A-Z0-9_-]+$/, 'کد دپارتمان فقط شامل حروف بزرگ انگلیسی، عدد و خط تیره باشد.'),
});

export const holidaySchema = z.object({
  title: nonEmptyPersianTextSchema(2, 120),
  jalaliDate: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => /^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(v), {
      message: 'تاریخ جلالی را به شکل ۱۴۰۵/۰۱/۰۱ وارد کنید.',
    }),
  gregorianDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'تاریخ میلادی استاندارد نامعتبر است.'),
  isRecurringAnnual: z.boolean(),
});

function isValidPersonalOrCorporateId(raw: string): boolean {
  const digits = toLatinDigits(raw.trim());
  if (/^\d{10}$/.test(digits)) {
    return isValidIranianNationalId(digits);
  }
  if (/^\d{11}$/.test(digits)) {
    return !/^(\d)\1{10}$/.test(digits);
  }
  return false;
}

export const optionalIdentifierSchema = z
  .string()
  .trim()
  .transform((v) => toLatinDigits(v))
  .refine((v) => v === '' || isValidPersonalOrCorporateId(v), {
    message: 'شناسه ملی (۱۰ رقم) یا شناسه ملی اشخاص حقوقی (۱۱ رقم) معتبر نیست.',
  });

export const optionalMobileSchema = z
  .string()
  .trim()
  .transform((v) => toLatinDigits(v))
  .refine((v) => v === '' || iranianMobileSchema.safeParse(v).success, {
    message: 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.',
  });

export const optionalEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .refine((v) => v === '' || (v.length <= 254 && safeEmailSchema.safeParse(v).success), {
    message: 'نشانی ایمیل معتبر نیست.',
  });

export const clientRecordSchema = z.object({
  fullName: nonEmptyPersianTextSchema(2, 140),
  clientType: z.enum(['NATURAL_PERSON', 'LEGAL_ENTITY']),
  nationalId: optionalIdentifierSchema,
  mobile: optionalMobileSchema,
  email: optionalEmailSchema,
  organizationName: z.string().trim().max(140, 'نام سازمان بیش از حد طولانی است.'),
  address: z.string().trim().max(300, 'نشانی بیش از حد طولانی است.'),
  category: nonEmptyPersianTextSchema(2, 60),
  lifecycleStage: z.enum(CLIENT_LIFECYCLE_STAGES),
  internalNotes: z.string().trim().max(1500, 'یادداشت داخلی نباید بیش از ۱۵۰۰ کاراکتر باشد.'),
  followUpDateJalali: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || /^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(v), {
      message: 'تاریخ پیگیری باید در قالب ۱۴۰۵/۰۲/۱۵ باشد.',
    }),
});

export const clientInquirySchema = z.object({
  applicantName: nonEmptyPersianTextSchema(2, 140),
  applicantMobile: iranianMobileSchema,
  applicantEmail: optionalEmailSchema,
  applicantNationalId: optionalIdentifierSchema,
  subject: nonEmptyPersianTextSchema(3, 180),
  opposingPartyName: z.string().trim().max(140, 'نام طرف مقابل بیش از حد طولانی است.'),
  relatedOrgName: z.string().trim().max(140, 'نام سازمان مرتبط بیش از حد طولانی است.'),
  summary: nonEmptyPersianTextSchema(5, 1500),
});

export const opposingPartySchema = z.object({
  fullName: nonEmptyPersianTextSchema(2, 140),
  partyRole: z.enum(['OPPOSING_PARTY', 'RELATED_PERSON', 'RELATED_ORGANIZATION']),
  nationalId: optionalIdentifierSchema,
  mobile: optionalMobileSchema,
  relatedCaseTitle: z.string().trim().max(180),
  notes: z.string().trim().max(600),
});

export const consultationSchema = z.object({
  clientName: nonEmptyPersianTextSchema(2, 140),
  consultationType: z.enum(CONSULTATION_TYPES),
  consultationStage: z.enum(CONSULTATION_STAGES),
  scheduledAtIso: z.string().min(10, 'زمان مشاوره را مشخص کنید.'),
  durationMinutes: z.number().int().min(15).max(240),
  feeAmount: z.number().int().min(0).max(1_000_000_000_000),
  paymentStatus: z.enum(['UNPAID', 'PAID', 'WAIVED']),
  notes: z.string().trim().max(1500),
});

export interface ClientDuplicateCandidate {
  clientId: string;
  fullName: string;
  nationalId?: string;
  mobile?: string;
}

export interface ClientDuplicateMatch {
  client: ClientDuplicateCandidate;
  field: 'nationalId' | 'mobile';
  matchedValue: string;
}

export function findDuplicateClientMatch<T extends ClientDuplicateCandidate>(
  existingClients: readonly T[],
  input: { nationalId?: string; mobile?: string; excludeClientId?: string },
): ClientDuplicateMatch | null {
  const normNid = toLatinDigits((input.nationalId ?? '').trim());
  const normMob = toLatinDigits((input.mobile ?? '').trim());

  for (const client of existingClients) {
    if (input.excludeClientId && client.clientId === input.excludeClientId) {
      continue;
    }
    const existingNid = toLatinDigits((client.nationalId ?? '').trim());
    if (normNid && existingNid && normNid === existingNid) {
      return { client, field: 'nationalId', matchedValue: normNid };
    }
    const existingMob = toLatinDigits((client.mobile ?? '').trim());
    if (normMob && existingMob && normMob === existingMob) {
      return { client, field: 'mobile', matchedValue: normMob };
    }
  }
  return null;
}
