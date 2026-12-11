import { createHash } from 'node:crypto';
import type { DeliveryChannel } from '../../shared/messaging/messagingTypes.ts';
import { computeBackoffWithJitterMs } from './firestoreRestClient.ts';

export interface NotificationDispatchRequest {
  firmId: string;
  channel: DeliveryChannel;
  recipientLabel: string;
  subject: string;
  messageBody: string;
  matterRef?: string;
  idempotencyKey?: string;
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

export interface NotificationDispatcherOptions {
  fetchImpl?: typeof fetch;
  maxRetries?: number;
  baseDelayMs?: number;
  timeoutMs?: number;
}

function isValidHttpWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildNotificationIdempotencyKey(payload: NotificationDispatchRequest): string {
  if (payload.idempotencyKey?.trim()) {
    return payload.idempotencyKey.trim().slice(0, 128);
  }
  const canonical = JSON.stringify([
    payload.firmId,
    payload.channel,
    payload.recipientLabel,
    payload.subject,
    payload.messageBody,
    payload.matterRef ?? '',
  ]);
  const digest = createHash('sha256').update(canonical).digest('hex').slice(0, 32);
  return `notif_${digest}`;
}

async function postWebhookWithRetry(params: {
  webhookUrl: string;
  apiKey: string;
  idempotencyKey: string;
  body: Record<string, unknown>;
  fetchImpl: typeof fetch;
  maxRetries: number;
  baseDelayMs: number;
  timeoutMs: number;
}): Promise<{ ok: boolean; status: number }> {
  let attempt = 0;
  let lastStatus = 0;

  while (attempt <= params.maxRetries) {
    const currentAttempt = attempt;
    attempt += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), params.timeoutMs);

    try {
      const response = await params.fetchImpl(params.webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.apiKey}`,
          'Idempotency-Key': params.idempotencyKey,
        },
        body: JSON.stringify(params.body),
        signal: controller.signal,
      });
      lastStatus = response.status;
      if (response.ok) {
        return { ok: true, status: response.status };
      }
      const isRetryableStatus = response.status === 429 || response.status >= 500;
      if (!isRetryableStatus || currentAttempt >= params.maxRetries) {
        return { ok: false, status: response.status };
      }
    } catch {
      if (currentAttempt >= params.maxRetries) {
        return { ok: false, status: lastStatus || 0 };
      }
    } finally {
      clearTimeout(timer);
    }

    const waitMs = computeBackoffWithJitterMs(currentAttempt, params.baseDelayMs, 2_000);
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  }

  return { ok: false, status: lastStatus || 0 };
}

export function createNotificationDispatcher(
  options: NotificationDispatcherOptions = {},
): NotificationDispatcher {
  const maxRetries = Math.max(0, options.maxRetries ?? 2);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 150);
  const timeoutMs = Math.max(100, options.timeoutMs ?? 8_000);

  return async (payload) => {
    const activeFetch = options.fetchImpl ?? globalThis.fetch;
    const nowIso = new Date().toISOString();
    const isEmail = payload.channel === 'EMAIL';

    const apiKey =
      (isEmail ? process.env.EMAIL_PROVIDER_API_KEY : process.env.SMS_PROVIDER_API_KEY)?.trim() ??
      '';
    const webhookUrl =
      (
        isEmail ? process.env.EMAIL_PROVIDER_WEBHOOK_URL : process.env.SMS_PROVIDER_WEBHOOK_URL
      )?.trim() ?? '';

    if (!apiKey || !webhookUrl || !isValidHttpWebhookUrl(webhookUrl)) {
      return {
        status: 'NOT_CONFIGURED_SANDBOX',
        channel: payload.channel,
        providerName: isEmail
          ? 'Email Provider Adapter (Sandbox)'
          : 'SMS Gateway Adapter (Sandbox)',
        detailFa: isEmail
          ? 'درگاه ایمیل خارجی (EMAIL_PROVIDER_API_KEY و EMAIL_PROVIDER_WEBHOOK_URL) به‌طور کامل پیکربندی نشده است؛ اعلان تنها در پورتال داخلی سامانه ثبت شد.'
          : 'درگاه پیامک خارجی (SMS_PROVIDER_API_KEY و SMS_PROVIDER_WEBHOOK_URL) به‌طور کامل پیکربندی نشده است؛ پیامک واقعی ارسال نشد.',
        dispatchedAtIso: nowIso,
      };
    }

    const idempotencyKey = buildNotificationIdempotencyKey(payload);
    const delivery = await postWebhookWithRetry({
      webhookUrl,
      apiKey,
      idempotencyKey,
      body: {
        firmId: payload.firmId,
        channel: payload.channel,
        recipientLabel: payload.recipientLabel,
        subject: payload.subject,
        messageBody: payload.messageBody,
        matterRef: payload.matterRef ?? null,
        sentAtIso: nowIso,
      },
      fetchImpl: activeFetch,
      maxRetries,
      baseDelayMs,
      timeoutMs,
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
}

export const dispatchExternalNotification: NotificationDispatcher = createNotificationDispatcher();
