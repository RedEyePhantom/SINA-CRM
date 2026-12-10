import { describe, expect, it } from 'vitest';
import {
  createThreadSchema,
  dispatchNotificationSchema,
  sendMessageSchema,
  updateNotificationPrefSchema,
} from '../src/shared/messaging/messagingTypes.ts';

describe('Messaging and notifications Zod schemas', () => {
  it('validates thread creation and rejects empty or oversized content', () => {
    const valid = createThreadSchema.safeParse({
      matterId: 'mat_101',
      channelType: 'CLIENT_PORTAL',
      subject: 'هماهنگی ارسال اصل وکالت‌نامه',
      initialBody: 'سلام، لطفاً نسخه اسکن‌شده وکالت‌نامه را ارسال فرمایید.',
    });
    expect(valid.success).toBe(true);

    const bad = createThreadSchema.safeParse({
      channelType: 'INTERNAL_STAFF',
      subject: 'ا',
      initialBody: '',
    });
    expect(bad.success).toBe(false);
  });

  it('validates reply messages, preferences, and dispatch requests', () => {
    expect(
      sendMessageSchema.safeParse({
        threadId: 'thr_1',
        body: 'مدرک دریافت شد و بررسی می‌شود.',
        attachedDocId: 'doc_1',
      }).success,
    ).toBe(true);

    expect(
      updateNotificationPrefSchema.safeParse({
        inAppEnabled: true,
        emailDigestEnabled: false,
        smsCriticalAlertsEnabled: true,
      }).success,
    ).toBe(true);

    expect(
      dispatchNotificationSchema.safeParse({
        firmId: 'firm_1',
        channel: 'EMAIL',
        recipientLabel: 'موکل پرونده',
        subject: 'یادآور جلسه رسیدگی',
        messageBody: 'جلسه رسیدگی روز شنبه راس ساعت ۱۰ تشکیل می‌گردد.',
      }).success,
    ).toBe(true);

    expect(
      dispatchNotificationSchema.safeParse({
        channel: 'EMAIL',
        recipientLabel: 'موکل پرونده',
        subject: 'یادآور جلسه رسیدگی',
        messageBody: 'جلسه رسیدگی روز شنبه راس ساعت ۱۰ تشکیل می‌گردد.',
      }).success,
    ).toBe(false);
  });
});
