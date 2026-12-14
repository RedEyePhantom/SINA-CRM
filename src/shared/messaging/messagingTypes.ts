import { z } from 'zod';
import type { LocaleMode } from '../localization/locale.ts';
import { nonEmptyPersianTextSchema } from '../validation/primitives.ts';

export const MESSAGE_CHANNEL_TYPES = ['INTERNAL_STAFF', 'CLIENT_PORTAL'] as const;
export type MessageChannelType = (typeof MESSAGE_CHANNEL_TYPES)[number];

export const MESSAGE_CHANNEL_LABELS_FA: Record<MessageChannelType, string> = {
  INTERNAL_STAFF: 'گفتگوی محرمانه تیم موسسه',
  CLIENT_PORTAL: 'مکاتبه پورتال موکل',
};

export const MESSAGE_CHANNEL_LABELS_EN: Record<MessageChannelType, string> = {
  INTERNAL_STAFF: 'Internal Firm Confidential',
  CLIENT_PORTAL: 'Client Portal Correspondence',
};

export function getMessageChannelLabel(channel: MessageChannelType, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? MESSAGE_CHANNEL_LABELS_EN : MESSAGE_CHANNEL_LABELS_FA)[channel] ?? channel;
}

export const THREAD_STATUSES = ['OPEN', 'WAITING_CLIENT', 'CLOSED'] as const;
export type ThreadStatus = (typeof THREAD_STATUSES)[number];

export const THREAD_STATUS_LABELS_FA: Record<ThreadStatus, string> = {
  OPEN: 'باز و در جریان',
  WAITING_CLIENT: 'در انتظار پاسخ موکل',
  CLOSED: 'بسته‌شده',
};

export const THREAD_STATUS_LABELS_EN: Record<ThreadStatus, string> = {
  OPEN: 'Open',
  WAITING_CLIENT: 'Awaiting Client Reply',
  CLOSED: 'Closed',
};

export function getThreadStatusLabel(status: ThreadStatus, locale: LocaleMode = 'fa'): string {
  return (locale === 'en' ? THREAD_STATUS_LABELS_EN : THREAD_STATUS_LABELS_FA)[status] ?? status;
}

export const NOTIFICATION_CATEGORIES = [
  'NEW_MESSAGE',
  'PORTAL_DOC_REQUEST',
  'DEADLINE_ALERT',
  'MEETING_SCHEDULED',
  'MATTER_UPDATE',
  'SYSTEM_ALERT',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export const NOTIFICATION_CATEGORY_LABELS_FA: Record<NotificationCategory, string> = {
  NEW_MESSAGE: 'پیام جدید',
  PORTAL_DOC_REQUEST: 'درخواست / ارسال مدرک',
  DEADLINE_ALERT: 'یادآور مهلت قانونی',
  MEETING_SCHEDULED: 'جلسه و نوبت تقویم',
  MATTER_UPDATE: 'تغییر وضعیت پرونده',
  SYSTEM_ALERT: 'اعلان سامانه‌ای',
};

export const NOTIFICATION_CATEGORY_LABELS_EN: Record<NotificationCategory, string> = {
  NEW_MESSAGE: 'New Message',
  PORTAL_DOC_REQUEST: 'Document Request / Upload',
  DEADLINE_ALERT: 'Statutory Deadline Alert',
  MEETING_SCHEDULED: 'Hearing / Calendar Appointment',
  MATTER_UPDATE: 'Matter Status Update',
  SYSTEM_ALERT: 'System Notification',
};

export function getNotificationCategoryLabel(
  category: NotificationCategory,
  locale: LocaleMode = 'fa',
): string {
  return (locale === 'en' ? NOTIFICATION_CATEGORY_LABELS_EN : NOTIFICATION_CATEGORY_LABELS_FA)[category] ?? category;
}

export const DELIVERY_CHANNELS = ['EMAIL', 'SMS'] as const;
export type DeliveryChannel = (typeof DELIVERY_CHANNELS)[number];

export const createThreadSchema = z.object({
  matterId: z.string().trim().max(128).optional(),
  channelType: z.enum(MESSAGE_CHANNEL_TYPES),
  subject: nonEmptyPersianTextSchema(3, 180),
  initialBody: nonEmptyPersianTextSchema(2, 4000),
  attachedDocId: z.string().trim().max(128).optional(),
});

export const sendMessageSchema = z.object({
  threadId: z.string().trim().min(1).max(128),
  body: nonEmptyPersianTextSchema(1, 4000),
  attachedDocId: z.string().trim().max(128).optional(),
});

export const updateNotificationPrefSchema = z.object({
  inAppEnabled: z.boolean(),
  emailDigestEnabled: z.boolean(),
  smsCriticalAlertsEnabled: z.boolean(),
});

export const dispatchNotificationSchema = z.object({
  firmId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{3,128}$/, 'شناسه موسسه حقوقی نامعتبر است.'),
  matterId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/, 'شناسه پرونده نامعتبر است.')
    .optional(),
  channel: z.enum(DELIVERY_CHANNELS),
  recipientLabel: nonEmptyPersianTextSchema(2, 120),
  subject: nonEmptyPersianTextSchema(2, 180),
  messageBody: nonEmptyPersianTextSchema(3, 1000),
  matterRef: z.string().trim().max(60).optional(),
});
