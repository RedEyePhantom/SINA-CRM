import { z } from 'zod';
import {
  normalizeIdentifier,
  normalizePersianText,
  normalizePhoneNumber,
} from '../crm/conflictMatcher.ts';
import {
  CLIENT_LIFECYCLE_STAGES,
  CONFLICT_REVIEW_STATUSES,
  CONSULTATION_STAGES,
  CONSULTATION_STATUSES,
  CONSULTATION_TYPES,
  WEEKDAY_CODES,
  type ClientLifecycleStage,
  type ConflictReviewStatus,
  type WeekdayCode,
} from '../crm/crmTypes.ts';
import { toLatinDigits } from '../localization/jalali.ts';
import type { LocaleMode } from '../localization/locale.ts';
import { MATTER_CATEGORIES, MATTER_PRIORITIES, MATTER_STATUSES } from '../matters/matterTypes.ts';
import { NOTIFICATION_CATEGORIES } from '../messaging/messagingTypes.ts';
import {
  DEADLINE_SOURCE_TYPES,
  TASK_PRIORITIES,
  TASK_RECURRENCES,
} from '../schedule/scheduleTypes.ts';
import {
  getJalaliPartsFromGregorian,
  isNonWorkingOrHoliday,
  type HolidayRuleInput,
} from '../schedule/deadlineCalculator.ts';
import { nonEmptyPersianTextSchema } from '../validation/primitives.ts';

export const SLOT_BUCKET_MINUTES = 15;

export const SAFE_IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9._:-]{6,128}$/;

export const idempotencyKeySchema = z
  .string()
  .trim()
  .regex(SAFE_IDEMPOTENCY_KEY_RE, 'کلید یکتای جلوگیری از تکرار (idempotencyKey) معتبر نیست.')
  .optional();

export const CONFLICT_CLEARED_REQUIRED_STAGES: ReadonlySet<ClientLifecycleStage> = new Set([
  'ENGAGEMENT_PENDING',
  'ACTIVE_CLIENT',
]);

export const CLIENT_LIFECYCLE_ALLOWED_TRANSITIONS: Record<
  ClientLifecycleStage,
  readonly ClientLifecycleStage[]
> = {
  LEAD: ['INQUIRY_RECEIVED', 'INITIAL_REVIEW', 'CONFLICT_CHECK', 'DECLINED', 'ARCHIVED'],
  INQUIRY_RECEIVED: ['INITIAL_REVIEW', 'CONFLICT_CHECK', 'DECLINED', 'ARCHIVED'],
  INITIAL_REVIEW: ['CONFLICT_CHECK', 'CONSULTATION_PENDING', 'DECLINED', 'ARCHIVED'],
  CONFLICT_CHECK: ['CONSULTATION_PENDING', 'ENGAGEMENT_PENDING', 'DECLINED', 'ARCHIVED'],
  CONSULTATION_PENDING: ['CONSULTATION_COMPLETED', 'CONFLICT_CHECK', 'DECLINED', 'ARCHIVED'],
  CONSULTATION_COMPLETED: [
    'ENGAGEMENT_PENDING',
    'ACTIVE_CLIENT',
    'CONFLICT_CHECK',
    'DECLINED',
    'ARCHIVED',
  ],
  ENGAGEMENT_PENDING: ['ACTIVE_CLIENT', 'DECLINED', 'ARCHIVED'],
  ACTIVE_CLIENT: ['INACTIVE_CLIENT', 'ARCHIVED'],
  INACTIVE_CLIENT: ['ACTIVE_CLIENT', 'ARCHIVED'],
  DECLINED: ['ARCHIVED', 'INITIAL_REVIEW'],
  ARCHIVED: ['INITIAL_REVIEW'],
};

export interface LifecycleTransitionCheck {
  valid: boolean;
  code?: 'INVALID_LIFECYCLE_TRANSITION' | 'CONFLICT_CHECK_REQUIRED' | 'CONFLICT_CONFIRMED';
  error?: string;
}

export function validateClientLifecycleTransition(params: {
  currentStage: ClientLifecycleStage;
  nextStage: ClientLifecycleStage;
  conflictCheckStatus: 'NOT_RUN' | ConflictReviewStatus;
  locale?: LocaleMode;
}): LifecycleTransitionCheck {
  const { currentStage, nextStage, conflictCheckStatus, locale = 'fa' } = params;

  if (CONFLICT_CLEARED_REQUIRED_STAGES.has(nextStage)) {
    if (conflictCheckStatus === 'CONFIRMED_CONFLICT') {
      return {
        valid: false,
        code: 'CONFLICT_CONFIRMED',
        error:
          locale === 'en'
            ? 'Cannot advance client to engagement or active status because a confirmed conflict of interest exists.'
            : 'به دلیل تایید قطعی تعارض منافع، امکان انتقال موکل به مرحله قرارداد یا فعال وجود ندارد.',
      };
    }
    if (conflictCheckStatus !== 'CLEARED') {
      return {
        valid: false,
        code: 'CONFLICT_CHECK_REQUIRED',
        error:
          locale === 'en'
            ? 'An attorney-cleared conflict check is required before engagement or active client onboarding.'
            : 'پیش از تنظیم قرارداد وکالت یا فعال‌سازی موکل، تایید عدم تعارض منافع توسط وکیل مجاز الزامی است.',
      };
    }
  }

  if (currentStage === nextStage) {
    return { valid: true };
  }

  const allowed = CLIENT_LIFECYCLE_ALLOWED_TRANSITIONS[currentStage] ?? [];
  if (!allowed.includes(nextStage)) {
    return {
      valid: false,
      code: 'INVALID_LIFECYCLE_TRANSITION',
      error:
        locale === 'en'
          ? `Transition from ${currentStage} to ${nextStage} is not allowed.`
          : `انتقال مرحله موکل از «${currentStage}» به «${nextStage}» مجاز نیست.`,
    };
  }

  return { valid: true };
}

export function isConflictStatusCleared(status: unknown): boolean {
  return status === 'CLEARED';
}

export const PRE_ENGAGEMENT_CLIENT_STAGES: ReadonlySet<ClientLifecycleStage> = new Set([
  'LEAD',
  'INQUIRY_RECEIVED',
  'INITIAL_REVIEW',
  'CONFLICT_CHECK',
  'CONSULTATION_PENDING',
  'CONSULTATION_COMPLETED',
]);

export const EARLY_CONFLICT_ADVANCE_STAGES: ReadonlySet<ClientLifecycleStage> = new Set([
  'LEAD',
  'INQUIRY_RECEIVED',
  'INITIAL_REVIEW',
  'CONFLICT_CHECK',
]);

export interface ConflictTargetIdentity {
  fullName?: string;
  nationalId?: string;
  mobile?: string;
  email?: string;
}

export interface ConflictBindingExpectation {
  expectedClientId?: string;
  expectedInquiryId?: string;
  expectedConsultationId?: string;
  expectedIdentity: ConflictTargetIdentity;
}

export interface ConflictIdentityMatchResult {
  valid: boolean;
  code?: 'CONFLICT_CHECK_IDENTITY_MISMATCH' | 'CONFLICT_CHECK_ENTITY_MISMATCH' | 'CONFLICT_CHECK_UNBOUND';
  reason?: string;
}

/**
 * Enforces strict normalized identity agreement between a conflictChecks document
 * and the target entity being authorized (client, inquiry, consultation, or matter).
 */
export function matchesConflictSubjectIdentity(
  checkDoc: {
    subjectName?: unknown;
    subjectNationalId?: unknown;
    subjectMobile?: unknown;
    subjectEmail?: unknown;
  },
  target: ConflictTargetIdentity,
): ConflictIdentityMatchResult {
  const checkNameRaw = typeof checkDoc.subjectName === 'string' ? checkDoc.subjectName : '';
  const targetNameRaw = typeof target.fullName === 'string' ? target.fullName : '';
  const normCheckName = normalizePersianText(checkNameRaw);
  const normTargetName = normalizePersianText(targetNameRaw);

  if (!normCheckName || !normTargetName || normCheckName !== normTargetName) {
    return {
      valid: false,
      code: 'CONFLICT_CHECK_IDENTITY_MISMATCH',
      reason: 'نام موضوع ثبت‌شده در گزارش تعارض منافع با هویت طرف مقابل/موکل هدف مطابقت ندارد.',
    };
  }

  const normCheckNid = normalizeIdentifier(
    typeof checkDoc.subjectNationalId === 'string' ? checkDoc.subjectNationalId : undefined,
  );
  const normTargetNid = normalizeIdentifier(target.nationalId);
  if (normCheckNid && normTargetNid && normCheckNid !== normTargetNid) {
    return {
      valid: false,
      code: 'CONFLICT_CHECK_IDENTITY_MISMATCH',
      reason: 'شناسه ملی ثبت‌شده در گزارش تعارض منافع با شناسه ملی موکل/متقاضی هدف مطابقت ندارد.',
    };
  }

  const normCheckMob = normalizePhoneNumber(
    typeof checkDoc.subjectMobile === 'string' ? checkDoc.subjectMobile : undefined,
  );
  const normTargetMob = normalizePhoneNumber(target.mobile);
  if (normCheckMob && normTargetMob && normCheckMob !== normTargetMob) {
    return {
      valid: false,
      code: 'CONFLICT_CHECK_IDENTITY_MISMATCH',
      reason: 'شماره تماس ثبت‌شده در گزارش تعارض منافع با شماره تماس موکل/متقاضی هدف مطابقت ندارد.',
    };
  }

  const normCheckEmail =
    typeof checkDoc.subjectEmail === 'string' ? checkDoc.subjectEmail.trim().toLowerCase() : '';
  const normTargetEmail =
    typeof target.email === 'string' ? target.email.trim().toLowerCase() : '';
  if (normCheckEmail && normTargetEmail && normCheckEmail !== normTargetEmail) {
    return {
      valid: false,
      code: 'CONFLICT_CHECK_IDENTITY_MISMATCH',
      reason: 'نشانی ایمیل ثبت‌شده در گزارش تعارض منافع با ایمیل موکل/متقاضی هدف مطابقت ندارد.',
    };
  }

  return { valid: true };
}

/**
 * Verifies that a conflictChecks document is explicitly bound to the exact target entity
 * and is never reused across unrelated clients, inquiries, or consultations.
 */
export function verifyConflictEntityBinding(
  checkDoc: {
    linkedClientId?: unknown;
    linkedInquiryId?: unknown;
    linkedConsultationId?: unknown;
  },
  binding: ConflictBindingExpectation,
): ConflictIdentityMatchResult {
  const linkedClientId =
    typeof checkDoc.linkedClientId === 'string' && checkDoc.linkedClientId.trim().length > 0
      ? checkDoc.linkedClientId.trim()
      : undefined;
  const linkedInquiryId =
    typeof checkDoc.linkedInquiryId === 'string' && checkDoc.linkedInquiryId.trim().length > 0
      ? checkDoc.linkedInquiryId.trim()
      : undefined;
  const linkedConsultationId =
    typeof checkDoc.linkedConsultationId === 'string' &&
    checkDoc.linkedConsultationId.trim().length > 0
      ? checkDoc.linkedConsultationId.trim()
      : undefined;

  if (!linkedClientId && !linkedInquiryId && !linkedConsultationId) {
    return {
      valid: false,
      code: 'CONFLICT_CHECK_UNBOUND',
      reason: 'گزارش تعارض منافع به هیچ موکل، تقاضا یا مشاوره مشخصی متصل نشده است.',
    };
  }

  let matchedAtLeastOne = false;

  if (linkedClientId) {
    if (!binding.expectedClientId || linkedClientId !== binding.expectedClientId) {
      return {
        valid: false,
        code: 'CONFLICT_CHECK_ENTITY_MISMATCH',
        reason: 'گزارش تعارض منافع متعلق به موکل دیگری است و برای این رکورد قابل استفاده نیست.',
      };
    }
    matchedAtLeastOne = true;
  }

  if (linkedInquiryId) {
    if (!binding.expectedInquiryId || linkedInquiryId !== binding.expectedInquiryId) {
      return {
        valid: false,
        code: 'CONFLICT_CHECK_ENTITY_MISMATCH',
        reason: 'گزارش تعارض منافع متعلق به تقاضای دیگری است و برای این رکورد قابل استفاده نیست.',
      };
    }
    matchedAtLeastOne = true;
  }

  if (linkedConsultationId) {
    if (
      !binding.expectedConsultationId ||
      linkedConsultationId !== binding.expectedConsultationId
    ) {
      return {
        valid: false,
        code: 'CONFLICT_CHECK_ENTITY_MISMATCH',
        reason: 'گزارش تعارض منافع متعلق به جلسه مشاوره دیگری است و برای این رکورد قابل استفاده نیست.',
      };
    }
    matchedAtLeastOne = true;
  }

  if (!matchedAtLeastOne) {
    return {
      valid: false,
      code: 'CONFLICT_CHECK_ENTITY_MISMATCH',
      reason: 'ارتباط گزارش تعارض منافع با موجودیت هدف احراز نشد.',
    };
  }

  return { valid: true };
}

export function isConflictReviewRecordComplete(checkDoc: {
  reviewStatus?: unknown;
  reviewedByUid?: unknown;
  reviewedAt?: unknown;
  reviewNotes?: unknown;
}): boolean {
  const status = typeof checkDoc.reviewStatus === 'string' ? checkDoc.reviewStatus : '';
  const reviewerUid =
    typeof checkDoc.reviewedByUid === 'string' ? checkDoc.reviewedByUid.trim() : '';
  const reviewedAt = checkDoc.reviewedAt;
  const hasReviewedAt =
    (typeof reviewedAt === 'string' && reviewedAt.trim().length >= 8) ||
    (typeof reviewedAt === 'object' && reviewedAt !== null);
  const notes = typeof checkDoc.reviewNotes === 'string' ? checkDoc.reviewNotes.trim() : '';
  return status === 'CLEARED' && reviewerUid.length > 0 && hasReviewedAt && notes.length >= 3;
}

export interface TehranDateTimeParts {
  dateGregorian: string;
  dateCompact: string;
  jalaliYmd: string;
  weekdayCode: WeekdayCode;
  startTime: string;
  startMinutes: number;
}

export function parseIsoToTehranDateTime(scheduledAtIso: string): TehranDateTimeParts | null {
  const parsed = new Date(scheduledAtIso);
  if (Number.isNaN(parsed.getTime())) return null;

  const dateParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(parsed);

  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(parsed);

  const year = dateParts.find((p) => p.type === 'year')?.value ?? '';
  const month = dateParts.find((p) => p.type === 'month')?.value ?? '';
  const day = dateParts.find((p) => p.type === 'day')?.value ?? '';
  const hourRaw = timeParts.find((p) => p.type === 'hour')?.value ?? '00';
  const hour = hourRaw === '24' ? '00' : hourRaw;
  const minute = timeParts.find((p) => p.type === 'minute')?.value ?? '00';

  if (!/^\d{4}$/.test(year) || !/^\d{2}$/.test(month) || !/^\d{2}$/.test(day)) {
    return null;
  }

  const dateGregorian = `${year}-${month}-${day}`;
  const jalali = getJalaliPartsFromGregorian(dateGregorian);
  const startMinutes = Number(hour) * 60 + Number(minute);

  return {
    dateGregorian,
    dateCompact: `${year}${month}${day}`,
    jalaliYmd: jalali.jalaliYmd,
    weekdayCode: jalali.weekdayCode,
    startTime: `${hour}:${minute}`,
    startMinutes,
  };
}

export function parseTimeToMinutes(hhmm: string): number {
  const clean = toLatinDigits(hhmm.trim());
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(clean);
  if (!match) return -1;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function sanitizeIdSegment(raw: string, maxLen = 40): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_');
  return cleaned.slice(0, maxLen) || 'item';
}

/**
 * Computes deterministic 15-minute atomic slot lock document IDs covering [start, start + duration).
 * Used inside Firestore read/write transactions so concurrent booking requests physically collide.
 */
export function computeConsultationSlotIds(params: {
  assignedLawyerUid: string;
  scheduledAtIso: string;
  durationMinutes: number;
}): string[] {
  const startMs = Date.parse(params.scheduledAtIso);
  if (!Number.isFinite(startMs)) return [];
  const duration = Math.max(15, Math.min(240, Math.trunc(params.durationMinutes)));
  const endMs = startMs + duration * 60_000;
  const bucketMs = SLOT_BUCKET_MINUTES * 60_000;

  const firstBucketStart = Math.floor(startMs / bucketMs) * bucketMs;
  const safeLawyer = sanitizeIdSegment(params.assignedLawyerUid, 48);
  const slotIds: string[] = [];

  for (let t = firstBucketStart; t < endMs; t += bucketMs) {
    const dt = new Date(t);
    const stamp = dt.toISOString().replace(/[-:]/g, '').slice(0, 13); // YYYYMMDDTHHMM
    slotIds.push(`slt_${safeLawyer}_${stamp}`);
  }
  return slotIds;
}

export interface ConsultationAvailabilityInput {
  assignedLawyerUid: string;
  scheduledAtIso: string;
  durationMinutes: number;
  workingDays?: readonly WeekdayCode[];
  startHour?: string;
  endHour?: string;
  holidays?: readonly HolidayRuleInput[];
  existingConsultations?: ReadonlyArray<{
    consultationId: string;
    assignedLawyerUid: string;
    scheduledAtIso: string;
    durationMinutes: number;
    status: string;
  }>;
  excludeConsultationId?: string;
  locale?: LocaleMode;
}

export interface ConsultationAvailabilityResult {
  available: boolean;
  code?:
    | 'INVALID_DATETIME'
    | 'NON_WORKING_DAY'
    | 'HOLIDAY_CONFLICT'
    | 'OUTSIDE_WORKING_HOURS'
    | 'SLOT_ALREADY_BOOKED';
  message?: string;
  conflictingConsultationId?: string;
}

export function validateConsultationAvailability(
  input: ConsultationAvailabilityInput,
): ConsultationAvailabilityResult {
  const locale = input.locale ?? 'fa';
  const startMs = Date.parse(input.scheduledAtIso);
  if (!Number.isFinite(startMs)) {
    return {
      available: false,
      code: 'INVALID_DATETIME',
      message:
        locale === 'en' ? 'Invalid consultation date or time.' : 'تاریخ یا ساعت مشاوره معتبر نیست.',
    };
  }

  const tehran = parseIsoToTehranDateTime(input.scheduledAtIso);
  if (!tehran) {
    return {
      available: false,
      code: 'INVALID_DATETIME',
      message:
        locale === 'en' ? 'Invalid consultation date or time.' : 'تاریخ یا ساعت مشاوره معتبر نیست.',
    };
  }

  const workingDays = input.workingDays ?? ['SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU'];
  const holidays = input.holidays ?? [];

  const holidayCheck = isNonWorkingOrHoliday(tehran.dateGregorian, holidays, workingDays, locale);
  if (holidayCheck.isHoliday) {
    const isWeekdayOff = !workingDays.includes(tehran.weekdayCode) || tehran.weekdayCode === 'FRI';
    return {
      available: false,
      code: isWeekdayOff ? 'NON_WORKING_DAY' : 'HOLIDAY_CONFLICT',
      message:
        locale === 'en'
          ? `Selected date is unavailable: ${holidayCheck.reasons.join(', ')}.`
          : `تاریخ انتخاب‌شده در دسترس نیست: ${holidayCheck.reasons.join('، ')}.`,
    };
  }

  const startMinutes = tehran.startMinutes;
  const endMinutes = startMinutes + Math.trunc(input.durationMinutes);
  const workStart = input.startHour ? parseTimeToMinutes(input.startHour) : parseTimeToMinutes('08:00');
  const workEnd = input.endHour ? parseTimeToMinutes(input.endHour) : parseTimeToMinutes('19:00');

  if (workStart >= 0 && workEnd > workStart && (startMinutes < workStart || endMinutes > workEnd)) {
    return {
      available: false,
      code: 'OUTSIDE_WORKING_HOURS',
      message:
        locale === 'en'
          ? `Selected time must fall within firm working hours (${input.startHour ?? '08:00'}–${input.endHour ?? '19:00'}).`
          : `زمان مشاوره باید داخل ساعات کاری موسسه (${input.startHour ?? '08:00'} تا ${input.endHour ?? '19:00'}) باشد.`,
    };
  }

  const endMs = startMs + Math.trunc(input.durationMinutes) * 60_000;
  for (const existing of input.existingConsultations ?? []) {
    if (input.excludeConsultationId && existing.consultationId === input.excludeConsultationId) {
      continue;
    }
    if (existing.status !== 'SCHEDULED') continue;
    if (existing.assignedLawyerUid !== input.assignedLawyerUid) continue;
    const exStart = Date.parse(existing.scheduledAtIso);
    if (!Number.isFinite(exStart)) continue;
    const exEnd = exStart + Math.trunc(existing.durationMinutes) * 60_000;
    if (exStart < endMs && startMs < exEnd) {
      return {
        available: false,
        code: 'SLOT_ALREADY_BOOKED',
        conflictingConsultationId: existing.consultationId,
        message:
          locale === 'en'
            ? 'The selected lawyer already has a consultation scheduled during this time slot.'
            : 'برای وکیل انتخاب‌شده در این بازه زمانی مشاوره دیگری ثبت شده است.',
      };
    }
  }

  return { available: true };
}

export function formatMatterInternalRef(
  jalaliYear: string | number,
  sequence: number,
  isTemporary = false,
): string {
  const cleanYear = toLatinDigits(String(jalaliYear)).replace(/\D/g, '').slice(0, 4) || '1405';
  const cleanSeq = Math.max(1, Math.trunc(sequence));
  const padded = String(cleanSeq).padStart(4, '0');
  return `${isTemporary ? 'TMP' : 'MAT'}-${cleanYear}-${padded}`;
}

export const DEADLINE_VERIFICATION_STATUSES = [
  'CALCULATED_UNVERIFIED',
  'MANUAL_UNVERIFIED',
  'HUMAN_VERIFIED',
] as const;
export type DeadlineVerificationStatus = (typeof DEADLINE_VERIFICATION_STATUSES)[number];

export function resolveDeadlineVerificationStatus(params: {
  sourceType: string;
  isVerified: boolean;
}): DeadlineVerificationStatus {
  if (params.isVerified) return 'HUMAN_VERIFIED';
  if (params.sourceType === 'CALCULATED') return 'CALCULATED_UNVERIFIED';
  return 'MANUAL_UNVERIFIED';
}

/**
 * Deterministic short hash (FNV-1a 64-bit split to two 32-bit hex strings)
 * safe for both browser and Node.js runtimes.
 */
export function stableDeterministicHash(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}`;
}

export function buildWorkflowIdempotencyDocId(action: string, idempotencyKey: string): string {
  return `idm_${sanitizeIdSegment(action, 24)}_${stableDeterministicHash(`${action}:${idempotencyKey}`)}`;
}

export function buildDeterministicNotificationId(eventKey: string, recipientUid: string): string {
  return `ntf_${stableDeterministicHash(`${eventKey}|${recipientUid}`)}`;
}

export function buildRecurringTaskDocId(sourceTaskId: string, nextDueGregorian: string): string {
  return `tsk_rec_${stableDeterministicHash(`${sourceTaskId}|${nextDueGregorian}`)}`;
}

export interface WorkflowQueueSummary {
  newInquiriesCount: number;
  pendingConflictsCount: number;
  upcomingConsultationsCount: number;
  activeMattersCount: number;
  unassignedMattersCount: number;
  unassignedTasksCount: number;
  upcomingDeadlinesCount: number;
  overdueTasksCount: number;
  pendingApprovalsCount: number;
  onboardingInProgressCount: number;
}

const safeResourceId = z.string().trim().regex(/^[a-zA-Z0-9_-]{1,128}$/, 'شناسه منبع معتبر نیست.');
const gregorianYmd = z
  .string()
  .trim()
  .transform((v) => toLatinDigits(v))
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), 'تاریخ میلادی معتبر نیست (YYYY-MM-DD).');

export const workflowInquiryCreateSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  applicantName: nonEmptyPersianTextSchema(2, 140),
  applicantMobile: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => /^09\d{9}$/.test(v), 'شماره موبایل باید ۱۱ رقم و با ۰۹ شروع شود.'),
  applicantEmail: z.string().trim().toLowerCase().max(254).optional(),
  applicantNationalId: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || /^\d{10,11}$/.test(v), 'شناسه ملی یا حقوقی معتبر نیست.')
    .optional(),
  subject: nonEmptyPersianTextSchema(3, 180),
  opposingPartyName: z.string().trim().max(140).optional(),
  relatedOrgName: z.string().trim().max(140).optional(),
  summary: nonEmptyPersianTextSchema(5, 1500),
  autoQueueConflictCheck: z.boolean().optional(),
});

export const workflowClientTransitionSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  nextStage: z.enum(CLIENT_LIFECYCLE_STAGES),
  notes: z.string().trim().max(1000).optional(),
  followUpDateJalali: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || /^1[34]\d{2}\/(0[1-9]|1[0-2])\/(0[1-9]|[12]\d|3[01])$/.test(v))
    .optional(),
  conflictCheckId: safeResourceId.optional(),
});

export const workflowConflictRunSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  subjectName: nonEmptyPersianTextSchema(2, 140),
  subjectNationalId: z.string().trim().max(20).optional(),
  subjectMobile: z.string().trim().max(20).optional(),
  subjectEmail: z.string().trim().toLowerCase().max(254).optional(),
  opposingPartyName: z.string().trim().max(140).optional(),
  relatedOrgName: z.string().trim().max(140).optional(),
  linkedInquiryId: safeResourceId.optional(),
  linkedClientId: safeResourceId.optional(),
  linkedConsultationId: safeResourceId.optional(),
  thresholdPercent: z.number().int().min(50).max(95).optional(),
});

export const workflowConflictReviewSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  decision: z.enum(CONFLICT_REVIEW_STATUSES).refine((v) => v !== 'PENDING_HUMAN_REVIEW', {
    message: 'تصمیم نهایی باید تایید عدم تعارض یا تایید تعارض قطعی باشد.',
  }),
  reviewNotes: nonEmptyPersianTextSchema(3, 1000),
  overrideExisting: z.boolean().optional(),
});

export const workflowConsultationCreateSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  inquiryId: safeResourceId.optional(),
  clientId: safeResourceId.optional(),
  clientName: nonEmptyPersianTextSchema(2, 140),
  consultationType: z.enum(CONSULTATION_TYPES),
  consultationStage: z.enum(CONSULTATION_STAGES),
  scheduledAtIso: z.string().trim().min(10).max(40),
  durationMinutes: z.number().int().min(15).max(240),
  assignedLawyerUid: safeResourceId,
  assignedLawyerName: nonEmptyPersianTextSchema(2, 120),
  feeAmount: z.number().int().min(0).max(1_000_000_000_000),
  paymentStatus: z.enum(['UNPAID', 'PAID', 'WAIVED']).optional(),
  linkedInvoiceId: safeResourceId.optional(),
  notes: z.string().trim().max(1500).optional(),
});

export const workflowConsultationRescheduleSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  scheduledAtIso: z.string().trim().min(10).max(40),
  durationMinutes: z.number().int().min(15).max(240),
  assignedLawyerUid: safeResourceId.optional(),
  assignedLawyerName: z.string().trim().min(2).max(120).optional(),
  reason: z.string().trim().max(500).optional(),
});

export const workflowConsultationStatusSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  status: z.enum(CONSULTATION_STATUSES),
  paymentStatus: z.enum(['UNPAID', 'PAID', 'WAIVED']).optional(),
  notes: z.string().trim().max(1500).optional(),
});

export const workflowConsultationConvertSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  action: z.enum(['CONVERTED_TO_CLIENT', 'MATTER_PREP_READY']),
  conflictCheckId: safeResourceId.optional(),
});

export const workflowMatterCreateSchema = z
  .object({
    firmId: safeResourceId,
    idempotencyKey: idempotencyKeySchema,
    title: nonEmptyPersianTextSchema(3, 180),
    category: z.enum(MATTER_CATEGORIES),
    isTemporary: z.boolean().default(false),
    internalMatterReason: z.string().trim().max(500).optional(),
    initialStatus: z.enum(['DRAFT', 'INTAKE', 'UNDER_REVIEW', 'ACTIVE']).default('DRAFT'),
    priority: z.enum(MATTER_PRIORITIES).default('NORMAL'),
    jurisdiction: z.string().trim().max(140).optional(),
    departmentName: z.string().trim().max(100).optional(),
    description: z.string().trim().max(1500).optional(),
    primaryClientId: safeResourceId.optional(),
    primaryClientName: nonEmptyPersianTextSchema(2, 140),
    conflictCheckId: safeResourceId.optional(),
    leadLawyerUid: safeResourceId,
    leadLawyerName: nonEmptyPersianTextSchema(2, 120),
    assignedLawyerUids: z.array(safeResourceId).max(25).optional(),
    assignedLawyerNames: z.array(z.string().trim().min(2).max(120)).max(25).optional(),
    opposingPartyName: z.string().trim().max(140).optional(),
    clientPortalVisible: z.boolean().default(false),
    linkedClientPortalUid: safeResourceId.optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.isTemporary && !data.primaryClientId) {
      ctx.addIssue({
        code: 'custom',
        path: ['primaryClientId'],
        message: 'برای ایجاد پرونده اصلی موکل، مشخص کردن شناسه موکل (primaryClientId) و بررسی تعارض تاییدشده الزامی است.',
      });
    }
    if (
      data.isTemporary &&
      !data.primaryClientId &&
      (!data.internalMatterReason || data.internalMatterReason.trim().length < 5)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['internalMatterReason'],
        message: 'برای ثبت پرونده موقت/داخلی بدون موکل، ذکر دلیل صریح داخلی (حداقل ۵ کاراکتر) الزامی است.',
      });
    }
    if (data.isTemporary && !data.primaryClientId && data.clientPortalVisible) {
      ctx.addIssue({
        code: 'custom',
        path: ['clientPortalVisible'],
        message: 'پرونده موقت داخلی بدون موکل نمی‌تواند در پورتال موکل قابل مشاهده باشد.',
      });
    }
  });

export const workflowMatterTransitionSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  nextStatus: z.enum(MATTER_STATUSES),
  reason: z.string().trim().max(800).default(''),
  clientVisible: z.boolean().default(false),
});

export const workflowDeadlineCreateSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  matterId: safeResourceId,
  sourceType: z.enum(DEADLINE_SOURCE_TYPES),
  title: nonEmptyPersianTextSchema(3, 180),
  notes: z.string().trim().max(1200).optional(),
  baseDateGregorian: gregorianYmd,
  statutoryDays: z.number().int().min(0).max(3650),
  ruleDescription: nonEmptyPersianTextSchema(3, 240),
  reminderDaysBefore: z.number().int().min(0).max(90).optional(),
  clientVisible: z.boolean().default(false),
});

export const workflowDeadlineVerifySchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  verificationNote: z.string().trim().max(500).optional(),
});

export const workflowTaskCreateSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  matterId: safeResourceId.optional(),
  title: nonEmptyPersianTextSchema(3, 180),
  description: z.string().trim().max(1200).optional(),
  priority: z.enum(TASK_PRIORITIES).default('NORMAL'),
  recurrence: z.enum(TASK_RECURRENCES).default('NONE'),
  dueDateGregorian: gregorianYmd,
  dueTime: z.string().trim().max(5).optional(),
  assigneeUid: safeResourceId,
  assigneeName: nonEmptyPersianTextSchema(2, 120),
});

export const workflowTaskActionSchema = z.object({
  firmId: safeResourceId,
  idempotencyKey: idempotencyKeySchema,
  note: z.string().trim().max(500).optional(),
});

export const workflowNotificationEmitSchema = z.object({
  firmId: safeResourceId,
  eventKey: z.string().trim().regex(SAFE_IDEMPOTENCY_KEY_RE),
  recipientUid: safeResourceId,
  category: z.enum(NOTIFICATION_CATEGORIES),
  title: nonEmptyPersianTextSchema(2, 180),
  body: nonEmptyPersianTextSchema(2, 600),
  targetSection: z.string().trim().min(2).max(60),
  matterId: safeResourceId.optional(),
  threadId: safeResourceId.optional(),
});

export const WORKDAY_SET_SCHEMA = z.array(z.enum(WEEKDAY_CODES)).min(1).max(7);
