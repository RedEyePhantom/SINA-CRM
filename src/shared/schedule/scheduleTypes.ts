import { z } from 'zod';
import { toLatinDigits } from '../localization/jalali.ts';
import type { LocaleMode } from '../localization/locale.ts';
import { nonEmptyPersianTextSchema } from '../validation/primitives.ts';

export const TASK_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_PRIORITY_LABELS_FA: Record<TaskPriority, string> = {
  LOW: 'کم',
  NORMAL: 'عادی',
  HIGH: 'بالا',
  URGENT: 'فوری',
};

export const TASK_PRIORITY_LABELS_EN: Record<TaskPriority, string> = {
  LOW: 'Low',
  NORMAL: 'Normal',
  HIGH: 'High',
  URGENT: 'Urgent',
};

export function getTaskPriorityLabel(priority: TaskPriority, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? TASK_PRIORITY_LABELS_EN : TASK_PRIORITY_LABELS_FA)[priority] ?? priority;
}

export const TASK_STATUSES = ['TODO', 'IN_PROGRESS', 'WAITING', 'DONE', 'CANCELLED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABELS_FA: Record<TaskStatus, string> = {
  TODO: 'در صف انجام',
  IN_PROGRESS: 'در حال انجام',
  WAITING: 'در انتظار تایید/پاسخ',
  DONE: 'انجام‌شده',
  CANCELLED: 'لغوشده',
};

export const TASK_STATUS_LABELS_EN: Record<TaskStatus, string> = {
  TODO: 'To Do',
  IN_PROGRESS: 'In Progress',
  WAITING: 'Awaiting Approval / Reply',
  DONE: 'Completed',
  CANCELLED: 'Cancelled',
};

export function getTaskStatusLabel(status: TaskStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? TASK_STATUS_LABELS_EN : TASK_STATUS_LABELS_FA)[status] ?? status;
}

export const TASK_RECURRENCES = ['NONE', 'WEEKLY', 'BIWEEKLY', 'MONTHLY'] as const;
export type TaskRecurrence = (typeof TASK_RECURRENCES)[number];

export const TASK_RECURRENCE_LABELS_FA: Record<TaskRecurrence, string> = {
  NONE: 'بدون تکرار',
  WEEKLY: 'هفتگی',
  BIWEEKLY: 'هر دو هفته',
  MONTHLY: 'ماهانه',
};

export const TASK_RECURRENCE_LABELS_EN: Record<TaskRecurrence, string> = {
  NONE: 'One-Time',
  WEEKLY: 'Weekly',
  BIWEEKLY: 'Biweekly',
  MONTHLY: 'Monthly',
};

export function getTaskRecurrenceLabel(recurrence: TaskRecurrence, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? TASK_RECURRENCE_LABELS_EN : TASK_RECURRENCE_LABELS_FA)[recurrence] ?? recurrence;
}

export const DEADLINE_SOURCE_TYPES = [
  'MANUAL',
  'CALCULATED',
  'COURT_SPECIFIED',
  'INTERNAL_REMINDER',
] as const;
export type DeadlineSourceType = (typeof DEADLINE_SOURCE_TYPES)[number];

export const DEADLINE_SOURCE_LABELS_FA: Record<DeadlineSourceType, string> = {
  MANUAL: 'ثبت دستی توسط تیم',
  CALCULATED: 'محاسبه‌شده با قاعده (نیازمند تایید وکیل)',
  COURT_SPECIFIED: 'مقرر در ابلاغ یا دستور دادگاه',
  INTERNAL_REMINDER: 'یادآور داخلی پیش از سررسید',
};

export const DEADLINE_SOURCE_LABELS_EN: Record<DeadlineSourceType, string> = {
  MANUAL: 'Manual Entry',
  CALCULATED: 'Rule-Calculated (Requires Counsel Verification)',
  COURT_SPECIFIED: 'Court-Ordered / Notice Deadline',
  INTERNAL_REMINDER: 'Internal Advance Reminder',
};

export function getDeadlineSourceLabel(sourceType: DeadlineSourceType, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? DEADLINE_SOURCE_LABELS_EN : DEADLINE_SOURCE_LABELS_FA)[sourceType] ?? sourceType;
}

export const DEADLINE_STATUSES = ['OPEN', 'MET', 'MISSED', 'CANCELLED'] as const;
export type DeadlineStatus = (typeof DEADLINE_STATUSES)[number];

export const DEADLINE_STATUS_LABELS_FA: Record<DeadlineStatus, string> = {
  OPEN: 'باز و در جریان',
  MET: 'اقدام و انجام‌شده',
  MISSED: 'منقضی‌شده (تجاوز از مهلت)',
  CANCELLED: 'لغو / منتفی‌شده',
};

export const DEADLINE_STATUS_LABELS_EN: Record<DeadlineStatus, string> = {
  OPEN: 'Open',
  MET: 'Met / Filed',
  MISSED: 'Missed / Expired',
  CANCELLED: 'Cancelled',
};

export function getDeadlineStatusLabel(status: DeadlineStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? DEADLINE_STATUS_LABELS_EN : DEADLINE_STATUS_LABELS_FA)[status] ?? status;
}

export const CALENDAR_EVENT_KINDS = [
  'COURT_HEARING',
  'CLIENT_MEETING',
  'INTERNAL_SESSION',
  'FILING_APPOINTMENT',
  'LAWYER_BLOCK',
] as const;
export type CalendarEventKind = (typeof CALENDAR_EVENT_KINDS)[number];

export const CALENDAR_EVENT_KIND_LABELS_FA: Record<CalendarEventKind, string> = {
  COURT_HEARING: 'جلسه رسیدگی دادگاه',
  CLIENT_MEETING: 'جلسه حضوری با موکل',
  INTERNAL_SESSION: 'جلسه داخلی تیم حقوقی',
  FILING_APPOINTMENT: 'نوبت تقدیم لایحه / کارشناسی',
  LAWYER_BLOCK: 'بازه مسدودی زمان وکیل',
};

export const CALENDAR_EVENT_KIND_LABELS_EN: Record<CalendarEventKind, string> = {
  COURT_HEARING: 'Court Hearing',
  CLIENT_MEETING: 'Client Meeting',
  INTERNAL_SESSION: 'Internal Team Session',
  FILING_APPOINTMENT: 'Filing / Expert Appointment',
  LAWYER_BLOCK: 'Counsel Time Block',
};

export function getCalendarEventKindLabel(kind: CalendarEventKind, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? CALENDAR_EVENT_KIND_LABELS_EN : CALENDAR_EVENT_KIND_LABELS_FA)[kind] ?? kind;
}

export const CALENDAR_EVENT_STATUSES = [
  'SCHEDULED',
  'COMPLETED',
  'CANCELLED',
  'RESCHEDULED',
] as const;
export type CalendarEventStatus = (typeof CALENDAR_EVENT_STATUSES)[number];

export const CALENDAR_EVENT_STATUS_LABELS_FA: Record<CalendarEventStatus, string> = {
  SCHEDULED: 'زمان‌بندی‌شده',
  COMPLETED: 'برگزارشده',
  CANCELLED: 'لغوشده',
  RESCHEDULED: 'تغییر زمان داده‌شده',
};

export const CALENDAR_EVENT_STATUS_LABELS_EN: Record<CalendarEventStatus, string> = {
  SCHEDULED: 'Scheduled',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  RESCHEDULED: 'Rescheduled',
};

export function getCalendarEventStatusLabel(status: CalendarEventStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? CALENDAR_EVENT_STATUS_LABELS_EN : CALENDAR_EVENT_STATUS_LABELS_FA)[status] ?? status;
}

const gregorianYmdSchema = z
  .string()
  .trim()
  .transform((v) => toLatinDigits(v))
  .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v), 'تاریخ میلادی معتبر نیست (YYYY-MM-DD).');

const hhmmSchema = z
  .string()
  .trim()
  .transform((v) => toLatinDigits(v))
  .refine((v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'ساعت باید در قالب HH:MM باشد.');

export const createTaskSchema = z.object({
  matterId: z.string().trim().max(128).optional(),
  title: nonEmptyPersianTextSchema(3, 180),
  description: z.string().trim().max(1200, 'شرح وظیفه نباید بیش از ۱۲۰۰ کاراکتر باشد.').optional(),
  priority: z.enum(TASK_PRIORITIES),
  recurrence: z.enum(TASK_RECURRENCES),
  dueDateGregorian: gregorianYmdSchema,
  dueTime: z
    .string()
    .trim()
    .transform((v) => toLatinDigits(v))
    .refine((v) => v === '' || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'ساعت معتبر نیست (HH:MM).')
    .optional(),
  assigneeUid: z.string().trim().min(1, 'انتخاب مسئول انجام وظیفه الزامی است.').max(128),
  assigneeName: nonEmptyPersianTextSchema(2, 120),
});

export const createDeadlineSchema = z.object({
  matterId: z.string().trim().min(1, 'انتخاب پرونده مرتبط برای مهلت قانونی الزامی است.').max(128),
  sourceType: z.enum(DEADLINE_SOURCE_TYPES),
  title: nonEmptyPersianTextSchema(3, 180),
  notes: z.string().trim().max(1200).optional(),
  baseDateGregorian: gregorianYmdSchema,
  statutoryDays: z.number().int().min(0, 'تعداد روز منفی مجاز نیست.').max(3650, 'حداکثر ۳۶۵۰ روز مجاز است.'),
  ruleDescription: z.string().trim().max(240).optional(),
  dueDateGregorian: gregorianYmdSchema,
  clientVisible: z.boolean(),
});

export const createCalendarEventSchema = z
  .object({
    matterId: z.string().trim().max(128).optional(),
    eventKind: z.enum(CALENDAR_EVENT_KINDS),
    title: nonEmptyPersianTextSchema(3, 180),
    location: z.string().trim().max(160).optional(),
    notes: z.string().trim().max(1200).optional(),
    dateGregorian: gregorianYmdSchema,
    startTime: hhmmSchema,
    endTime: hhmmSchema,
    assignedLawyerUid: z.string().trim().min(1, 'انتخاب وکیل الزامی است.').max(128),
    assignedLawyerName: nonEmptyPersianTextSchema(2, 120),
    clientVisible: z.boolean(),
  })
  .refine((val) => val.endTime > val.startTime, {
    message: 'ساعت پایان باید بعد از ساعت شروع باشد.',
    path: ['endTime'],
  });
