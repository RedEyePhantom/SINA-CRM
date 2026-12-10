import type { DeliveryChannel } from '../../shared/messaging/messagingTypes.ts';

export interface NotificationDispatchRequest {
  firmId: string;
  channel: DeliveryChannel;
  recipientLabel: string;
  subject: string;
  messageBody: string;
  matterRef?: string;
}

export type NotificationDeliveryStatus =
  | 'ACCEPTED_BY_PROVIDER'
  | 'DELIVERY_FAILED'
  | 'NOT_CONFIGURED_SANDBOX';

export interface NotificationDispatchResult {
  status: NotificationDeliveryStatus;
  channel: DeliveryChannel;
  providerName: string;
  detailFa: string;
  dispatchedAtIso: string;
  httpStatus?: number;
}

export type NotificationDispatcher = (
  payload: NotificationDispatchRequest,
) => Promise<NotificationDispatchResult>;

function isValidHttpWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function postWebhookWithRetry(
  webhookUrl: string,
  apiKey: string,
  body: Record<string, unknown>,
  maxRetries = 1,
): Promise<{ ok: boolean; status: number }> {
  let attempt = 0;
  let lastStatus = 0;

  while (attempt <= maxRetries) {
    attempt += 1;
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(8000),
      });
      lastStatus = response.status;
      if (response.ok) {
        return { ok: true, status: response.status };
      }
      if (response.status < 500 || attempt > maxRetries) {
        return { ok: false, status: response.status };
      }
    } catch {
      if (attempt > maxRetries) {
        return { ok: false, status: lastStatus || 0 };
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
  }

  return { ok: false, status: lastStatus || 0 };
}

export const dispatchExternalNotification: NotificationDispatcher = async (payload) => {
  const nowIso = new Date().toISOString();
  const isEmail = payload.channel === 'EMAIL';

  const apiKey = (
    isEmail ? process.env.EMAIL_PROVIDER_API_KEY : process.env.SMS_PROVIDER_API_KEY
  )?.trim() ?? '';
  const webhookUrl = (
    isEmail ? process.env.EMAIL_PROVIDER_WEBHOOK_URL : process.env.SMS_PROVIDER_WEBHOOK_URL
  )?.trim() ?? '';

  if (!apiKey || !webhookUrl || !isValidHttpWebhookUrl(webhookUrl)) {
    return {
      status: 'NOT_CONFIGURED_SANDBOX',
      channel: payload.channel,
      providerName: isEmail ? 'Email Provider Adapter (Sandbox)' : 'SMS Gateway Adapter (Sandbox)',
      detailFa: isEmail
        ? 'درگاه ایمیل خارجی (EMAIL_PROVIDER_API_KEY و EMAIL_PROVIDER_WEBHOOK_URL) به‌طور کامل پیکربندی نشده است؛ اعلان تنها در پورتال داخلی سامانه ثبت شد.'
        : 'درگاه پیامک خارجی (SMS_PROVIDER_API_KEY و SMS_PROVIDER_WEBHOOK_URL) به‌طور کامل پیکربندی نشده است؛ پیامک واقعی ارسال نشد.',
      dispatchedAtIso: nowIso,
    };
  }

  const delivery = await postWebhookWithRetry(webhookUrl, apiKey, {
    firmId: payload.firmId,
    channel: payload.channel,
    recipientLabel: payload.recipientLabel,
    subject: payload.subject,
    messageBody: payload.messageBody,
    matterRef: payload.matterRef ?? null,
    sentAtIso: nowIso,
  });

  if (!delivery.ok) {
    return {
      status: 'DELIVERY_FAILED',
      channel: payload.channel,
      providerName: isEmail ? 'Configured Email Webhook' : 'Configured SMS Webhook',
      detailFa: `درگاه بیرونی ارسال ${isEmail ? 'ایمیل' : 'پیامک'} با کد خطا (${delivery.status || 'NETWORK_ERROR'}) پاسخ داد و تحویل ناموفق بود.`,
      dispatchedAtIso: nowIso,
      httpStatus: delivery.status || undefined,
    };
  }

  return {
    status: 'ACCEPTED_BY_PROVIDER',
    channel: payload.channel,
    providerName: isEmail ? 'Configured Email Webhook' : 'Configured SMS Webhook',
    detailFa: `درخواست ارسال ${isEmail ? 'ایمیل' : 'پیامک'} با موفقیت توسط وب‌هوک ارائه‌دهنده دریافت و پذیرفته شد (HTTP ${delivery.status}).`,
    dispatchedAtIso: nowIso,
    httpStatus: delivery.status,
  };
};
