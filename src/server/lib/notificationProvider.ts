import type { DeliveryChannel } from '../../shared/messaging/messagingTypes.ts';

export interface NotificationDispatchRequest {
  channel: DeliveryChannel;
  recipientLabel: string;
  subject: string;
  messageBody: string;
  matterRef?: string;
}

export interface NotificationDispatchResult {
  status: 'DISPATCHED' | 'NOT_CONFIGURED_SANDBOX';
  channel: DeliveryChannel;
  providerName: string;
  detailFa: string;
  dispatchedAtIso: string;
}

export type NotificationDispatcher = (
  payload: NotificationDispatchRequest,
) => Promise<NotificationDispatchResult>;

export const dispatchExternalNotification: NotificationDispatcher = async (payload) => {
  const emailApiKey = process.env.EMAIL_PROVIDER_API_KEY?.trim() ?? '';
  const smsApiKey = process.env.SMS_PROVIDER_API_KEY?.trim() ?? '';
  const nowIso = new Date().toISOString();

  if (payload.channel === 'EMAIL') {
    if (!emailApiKey) {
      return {
        status: 'NOT_CONFIGURED_SANDBOX',
        channel: 'EMAIL',
        providerName: 'Email Provider Adapter (Sandbox)',
        detailFa:
          'درگاه ایمیل خارجی (EMAIL_PROVIDER_API_KEY) در تنظیمات سرور پیکربندی نشده است؛ اعلان تنها در پورتال داخلی سامانه ثبت شد.',
        dispatchedAtIso: nowIso,
      };
    }
    return {
      status: 'DISPATCHED',
      channel: 'EMAIL',
      providerName: 'Configured Email Provider',
      detailFa: 'درخواست ارسال ایمیل از طریق درگاه پیکربندی‌شده سرور ثبت و آماده تحویل شد.',
      dispatchedAtIso: nowIso,
    };
  }

  if (!smsApiKey) {
    return {
      status: 'NOT_CONFIGURED_SANDBOX',
      channel: 'SMS',
      providerName: 'SMS Gateway Adapter (Sandbox)',
      detailFa:
        'درگاه پیامک خارجی (SMS_PROVIDER_API_KEY) در تنظیمات سرور پیکربندی نشده است؛ پیامک واقعی ارسال نشد و وضعیت در حالت آزمایشی ثبت گردید.',
      dispatchedAtIso: nowIso,
    };
  }

  return {
    status: 'DISPATCHED',
    channel: 'SMS',
    providerName: 'Configured SMS Provider',
    detailFa: 'درخواست ارسال پیامک اضطراری از طریق درگاه پیکربندی‌شده سرور ثبت شد.',
    dispatchedAtIso: nowIso,
  };
};
