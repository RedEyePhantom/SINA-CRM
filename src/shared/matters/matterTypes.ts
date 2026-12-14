import { z } from 'zod';
import { toLatinDigits } from '../localization/jalali.ts';
import type { LocaleMode } from '../localization/locale.ts';
import {
  iranianNationalIdSchema,
  nonEmptyPersianTextSchema,
} from '../validation/primitives.ts';

export const MATTER_CATEGORIES = [
  'CIVIL',
  'CRIMINAL',
  'FAMILY',
  'COMMERCIAL',
  'ADMINISTRATIVE',
  'EMPLOYMENT',
  'PROPERTY',
  'ENFORCEMENT',
  'APPEAL',
  'OTHER',
] as const;

export type MatterCategory = (typeof MATTER_CATEGORIES)[number];

export const MATTER_CATEGORY_LABELS_FA: Record<MatterCategory, string> = {
  CIVIL: 'حقوقی و مدنی',
  CRIMINAL: 'کیفری',
  FAMILY: 'خانواده',
  COMMERCIAL: 'تجاری و شرکت‌ها',
  ADMINISTRATIVE: 'دیوان عدالت و اداری',
  EMPLOYMENT: 'کار و تامین اجتماعی',
  PROPERTY: 'ملکی، ثبتی و اراضی',
  ENFORCEMENT: 'اجرای احکام و اسناد',
  APPEAL: 'تجدیدنظر و فرجام‌خواهی',
  OTHER: 'سایر موضوعات حقوقی',
};

export const MATTER_CATEGORY_LABELS_EN: Record<MatterCategory, string> = {
  CIVIL: 'Civil & Contractual',
  CRIMINAL: 'Criminal Law',
  FAMILY: 'Family Law',
  COMMERCIAL: 'Commercial & Corporate',
  ADMINISTRATIVE: 'Administrative & Regulatory',
  EMPLOYMENT: 'Labor & Employment',
  PROPERTY: 'Real Estate & Registry',
  ENFORCEMENT: 'Judgment Enforcement',
  APPEAL: 'Appellate & Supreme Review',
  OTHER: 'Other Legal Matters',
};

export function getMatterCategoryLabel(category: MatterCategory, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? MATTER_CATEGORY_LABELS_EN : MATTER_CATEGORY_LABELS_FA)[category] ?? category;
}

export const MATTER_STATUSES = [
  'DRAFT',
  'INTAKE',
  'UNDER_REVIEW',
  'ACTIVE',
  'PENDING_CLIENT',
  'PENDING_COURT',
  'SUSPENDED',
  'APPEAL',
  'CLOSED',
  'ARCHIVED',
] as const;

export type MatterStatus = (typeof MATTER_STATUSES)[number];

export const MATTER_STATUS_LABELS_FA: Record<MatterStatus, string> = {
  DRAFT: 'پیش‌نویس',
  INTAKE: 'پذیرش اولیه',
  UNDER_REVIEW: 'در حال بررسی حقوقی',
  ACTIVE: 'جاری و فعال',
  PENDING_CLIENT: 'در انتظار اقدام موکل',
  PENDING_COURT: 'در انتظار مرجع قضایی',
  SUSPENDED: 'متوقف / معلق',
  APPEAL: 'مرحله تجدیدنظر / فرجام',
  CLOSED: 'مختومه',
  ARCHIVED: 'بایگانی‌شده',
};

export const MATTER_STATUS_LABELS_EN: Record<MatterStatus, string> = {
  DRAFT: 'Draft',
  INTAKE: 'Initial Intake',
  UNDER_REVIEW: 'Legal Review',
  ACTIVE: 'Active',
  PENDING_CLIENT: 'Awaiting Client',
  PENDING_COURT: 'Pending Court Action',
  SUSPENDED: 'Suspended / Stayed',
  APPEAL: 'Appeal / Cassation',
  CLOSED: 'Closed',
  ARCHIVED: 'Archived',
};

export function getMatterStatusLabel(status: MatterStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? MATTER_STATUS_LABELS_EN : MATTER_STATUS_LABELS_FA)[status] ?? status;
}

export const MATTER_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type MatterPriority = (typeof MATTER_PRIORITIES)[number];

export const MATTER_PRIORITY_LABELS_FA: Record<MatterPriority, string> = {
  LOW: 'کم',
  NORMAL: 'عادی',
  HIGH: 'بالا',
  URGENT: 'فوری',
};

export const MATTER_PRIORITY_LABELS_EN: Record<MatterPriority, string> = {
  LOW: 'Low',
  NORMAL: 'Normal',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export function getMatterPriorityLabel(priority: MatterPriority, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? MATTER_PRIORITY_LABELS_EN : MATTER_PRIORITY_LABELS_FA)[priority] ?? priority;
}

export const PROCEEDING_STAGES = [
  'PRE_LITIGATION',
  'PROSECUTION',
  'FIRST_INSTANCE',
  'APPEAL_STAGE',
  'SUPREME_COURT',
  'ENFORCEMENT_STAGE',
  'ARBITRATION',
  'ADMINISTRATIVE_REVIEW',
] as const;

export type ProceedingStage = (typeof PROCEEDING_STAGES)[number];

export const PROCEEDING_STAGE_LABELS_FA: Record<ProceedingStage, string> = {
  PRE_LITIGATION: 'مذاکره و اظهارنامه پیش از طرح دعوا',
  PROSECUTION: 'دادسرا و تحقیقات مقدماتی',
  FIRST_INSTANCE: 'دادگاه بدوی',
  APPEAL_STAGE: 'دادگاه تجدیدنظر',
  SUPREME_COURT: 'دیوان عالی کشور / اعاده دادرسی',
  ENFORCEMENT_STAGE: 'اجرای احکام',
  ARBITRATION: 'داوری',
  ADMINISTRATIVE_REVIEW: 'کمیسیون‌ها و دیوان عدالت اداری',
};

export const PROCEEDING_STAGE_LABELS_EN: Record<ProceedingStage, string> = {
  PRE_LITIGATION: 'Pre-Litigation & Formal Notice',
  PROSECUTION: 'Prosecution & Investigation',
  FIRST_INSTANCE: 'Court of First Instance',
  APPEAL_STAGE: 'Appellate Court',
  SUPREME_COURT: 'Supreme Court / Retrial',
  ENFORCEMENT_STAGE: 'Enforcement Office',
  ARBITRATION: 'Arbitration',
  ADMINISTRATIVE_REVIEW: 'Administrative Tribunals',
};

export function getProceedingStageLabel(stage: ProceedingStage, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? PROCEEDING_STAGE_LABELS_EN : PROCEEDING_STAGE_LABELS_FA)[stage] ?? stage;
}

export const PROCEEDING_STATUSES = ['OPEN', 'STAYED', 'DECIDED', 'CLOSED'] as const;
export type ProceedingStatus = (typeof PROCEEDING_STATUSES)[number];

export const PROCEEDING_STATUS_LABELS_FA: Record<ProceedingStatus, string> = {
  OPEN: 'در جریان رسیدگی',
  STAYED: 'توقف رسیدگی',
  DECIDED: 'صدور رای / قرار',
  CLOSED: 'بسته‌شده',
};

export const PROCEEDING_STATUS_LABELS_EN: Record<ProceedingStatus, string> = {
  OPEN: 'Open',
  STAYED: 'Stayed',
  DECIDED: 'Ruling Issued',
  CLOSED: 'Closed',
};

export function getProceedingStatusLabel(status: ProceedingStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? PROCEEDING_STATUS_LABELS_EN : PROCEEDING_STATUS_LABELS_FA)[status] ?? status;
}

export const MATTER_PARTY_ROLES = [
  'CLIENT_PLAINTIFF',
  'CLIENT_DEFENDANT',
  'OPPOSING_PARTY',
  'THIRD_PARTY',
  'WITNESS',
  'RELATED_ORGANIZATION',
] as const;

export type MatterPartyRole = (typeof MATTER_PARTY_ROLES)[number];

export const MATTER_PARTY_ROLE_LABELS_FA: Record<MatterPartyRole, string> = {
  CLIENT_PLAINTIFF: 'موکل (خواهان / شاکی)',
  CLIENT_DEFENDANT: 'موکل (خوانده / متهم)',
  OPPOSING_PARTY: 'طرف مقابل دعوا',
  THIRD_PARTY: 'شخص ثالث / وارد ثالث',
  WITNESS: 'گواه / مطلع',
  RELATED_ORGANIZATION: 'نهاد یا سازمان مرتبط',
};

export const MATTER_PARTY_ROLE_LABELS_EN: Record<MatterPartyRole, string> = {
  CLIENT_PLAINTIFF: 'Client (Plaintiff / Complainant)',
  CLIENT_DEFENDANT: 'Client (Defendant / Accused)',
  OPPOSING_PARTY: 'Opposing Party',
  THIRD_PARTY: 'Third Party / Intervenor',
  WITNESS: 'Witness',
  RELATED_ORGANIZATION: 'Related Organization / Authority',
};

export function getMatterPartyRoleLabel(role: MatterPartyRole, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? MATTER_PARTY_ROLE_LABELS_EN : MATTER_PARTY_ROLE_LABELS_FA)[role] ?? role;
}

export const MATTER_EVENT_TYPES = [
  'STATUS_CHANGE',
  'MATTER_CREATED',
  'MATTER_PROMOTED_FORMAL',
  'PROCEEDING_ADDED',
  'CASE_REFERENCE_ADDED',
  'FILING_SUBMITTED',
  'HEARING_RESULT',
  'LAWYER_ASSIGNED',
  'CLIENT_UPDATE',
] as const;

export type MatterEventType = (typeof MATTER_EVENT_TYPES)[number];

export const MATTER_EVENT_TYPE_LABELS_FA: Record<MatterEventType, string> = {
  STATUS_CHANGE: 'تغییر وضعیت پرونده',
  MATTER_CREATED: 'تشکیل پرونده',
  MATTER_PROMOTED_FORMAL: 'تبدیل به پرونده رسمی دادگاهی',
  PROCEEDING_ADDED: 'ثبت دادرسی جدید',
  CASE_REFERENCE_ADDED: 'ثبت شماره پرونده رسمی',
  FILING_SUBMITTED: 'ثبت لایحه / دادخواست',
  HEARING_RESULT: 'ثبت نتیجه جلسه رسیدگی',
  LAWYER_ASSIGNED: 'تغییر یا انتصاب وکیل',
  CLIENT_UPDATE: 'اعلام پیشرفت به موکل',
};

export const MATTER_EVENT_TYPE_LABELS_EN: Record<MatterEventType, string> = {
  STATUS_CHANGE: 'Status Transition',
  MATTER_CREATED: 'Matter Opened',
  MATTER_PROMOTED_FORMAL: 'Promoted to Formal Court Matter',
  PROCEEDING_ADDED: 'Proceeding Added',
  CASE_REFERENCE_ADDED: 'Official Case Reference Added',
  FILING_SUBMITTED: 'Brief / Filing Submitted',
  HEARING_RESULT: 'Hearing Outcome Recorded',
  LAWYER_ASSIGNED: 'Counsel Assigned',
  CLIENT_UPDATE: 'Client Progress Update',
};

export function getMatterEventTypeLabel(eventType: MatterEventType, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? MATTER_EVENT_TYPE_LABELS_EN : MATTER_EVENT_TYPE_LABELS_FA)[eventType] ?? eventType;
}

export const createMatterSchema = z.object({
  title: nonEmptyPersianTextSchema(3, 180),
  category: z.enum(MATTER_CATEGORIES),
  isTemporary: z.boolean(),
  internalRef: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v).toUpperCase())
    .refine((v) => /^[A-Z0-9_-]{3,40}$/.test(v), {
      message: 'کد ارجاع داخلی باید ۳ تا ۴۰ کاراکتر انگلیسی، عدد یا خط تیره باشد.',
    }),
  initialStatus: z.enum(['DRAFT', 'INTAKE', 'UNDER_REVIEW', 'ACTIVE']),
  priority: z.enum(MATTER_PRIORITIES),
  jurisdiction: z.string().trim().max(120, 'حوزه قضایی بیش از حد طولانی است.').optional(),
  departmentName: z.string().trim().max(100, 'نام دپارتمان بیش از حد طولانی است.').optional(),
  description: z.string().trim().max(1500, 'شرح پرونده نباید بیش از ۱۵۰۰ کاراکتر باشد.').optional(),
  primaryClientId: z.string().trim().max(128).optional(),
  primaryClientName: nonEmptyPersianTextSchema(2, 140),
  leadLawyerUid: z.string().trim().min(1, 'انتخاب وکیل مسئول الزامی است.').max(128),
  leadLawyerName: nonEmptyPersianTextSchema(2, 120),
  clientPortalVisible: z.boolean(),
  linkedClientPortalUid: z.string().trim().max(128).optional(),
});

export const proceedingSchema = z.object({
  stage: z.enum(PROCEEDING_STAGES),
  title: nonEmptyPersianTextSchema(3, 160),
  courtName: nonEmptyPersianTextSchema(2, 140),
  branchName: z.string().trim().max(100, 'نام شعبه طولانی است.').optional(),
  city: z.string().trim().max(80, 'نام شهر طولانی است.').optional(),
  status: z.enum(PROCEEDING_STATUSES),
  clientVisible: z.boolean(),
});

export const caseReferenceSchema = z.object({
  proceedingId: z.string().trim().min(1, 'انتخاب مرحله دادرسی مرتبط الزامی است.').max(128),
  officialCaseNumber: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v.length >= 4 && v.length <= 60, {
      message: 'شماره پرونده رسمی دادگستری باید بین ۴ تا ۶۰ کاراکتر باشد.',
    }),
  courtArchiveNumber: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || v.length <= 40, {
      message: 'شماره بایگانی نباید بیش از ۴۰ کاراکتر باشد.',
    })
    .optional(),
  cmsTrackingCode: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || v.length <= 40, {
      message: 'کد رهگیری ثنا/دادگستری نباید بیش از ۴۰ کاراکتر باشد.',
    })
    .optional(),
  courtName: nonEmptyPersianTextSchema(2, 140),
  branchName: z.string().trim().max(100).optional(),
  isPrimary: z.boolean(),
  clientVisible: z.boolean(),
});

export const matterPartySchema = z.object({
  fullName: nonEmptyPersianTextSchema(2, 140),
  partyRole: z.enum(MATTER_PARTY_ROLES),
  nationalId: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || iranianNationalIdSchema.safeParse(v).success, {
      message: 'شناسه ملی واردشده معتبر نیست.',
    })
    .optional(),
  clientId: z.string().trim().max(128).optional(),
  notes: z.string().trim().max(500, 'یادداشت اصحاب دعوا نباید بیش از ۵۰۰ کاراکتر باشد.').optional(),
});

export const matterEventSchema = z.object({
  eventType: z.enum(MATTER_EVENT_TYPES),
  title: nonEmptyPersianTextSchema(3, 180),
  description: nonEmptyPersianTextSchema(3, 1200),
  occurredDateJalali: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine(
      (v) => /^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(v),
      'تاریخ شمسی باید به قالب YYYY/MM/DD باشد.',
    ),
  clientVisible: z.boolean(),
});

export const matterNoteSchema = z.object({
  title: nonEmptyPersianTextSchema(2, 140),
  content: nonEmptyPersianTextSchema(3, 3000),
  isPinned: z.boolean(),
});
