import crypto from 'node:crypto';
import type { CurrencyUnit } from '../../shared/localization/currency.ts';

const EPHEMERAL_SANDBOX_SECRET = crypto.randomBytes(32).toString('hex');

function getSandboxSigningKey(): string {
  return process.env.PAYMENT_SANDBOX_SECRET?.trim() || EPHEMERAL_SANDBOX_SECRET;
}

export interface SandboxCheckoutInput {
  firmId: string;
  invoiceId: string;
  installmentId?: string;
  amount: number;
  currencyUnit: CurrencyUnit;
  invoiceTitle: string;
}

export interface SandboxCheckoutSession {
  gatewayMode: 'SANDBOX';
  gatewayName: string;
  livePspConfigured: boolean;
  sessionId: string;
  sessionToken: string;
  expiresAtIso: string;
  detailFa: string;
}

export interface SandboxVerifyInput {
  sessionToken: string;
  simulateOutcome: 'SUCCEED' | 'FAIL';
}

export interface SandboxVerifyResult {
  status: 'VERIFIED_SANDBOX' | 'FAILED_SANDBOX';
  gatewayMode: 'SANDBOX';
  gatewayName: string;
  firmId: string;
  invoiceId: string;
  installmentId?: string;
  amount: number;
  currencyUnit: CurrencyUnit;
  trackingRef?: string;
  verifiedAtIso: string;
  detailFa: string;
}

export interface PaymentGatewayAdapter {
  createCheckout: (uid: string, input: SandboxCheckoutInput) => Promise<SandboxCheckoutSession>;
  verifyCheckout: (uid: string, input: SandboxVerifyInput) => Promise<SandboxVerifyResult>;
}

interface SignedSandboxPayload {
  sessionId: string;
  uid: string;
  firmId: string;
  invoiceId: string;
  installmentId?: string;
  amount: number;
  currencyUnit: CurrencyUnit;
  exp: number;
}

function signPayload(encodedBody: string): string {
  return crypto
    .createHmac('sha256', getSandboxSigningKey())
    .update(encodedBody)
    .digest('base64url');
}

export class SandboxTokenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SandboxTokenError';
  }
}

export const defaultPaymentGateway: PaymentGatewayAdapter = {
  async createCheckout(uid: string, input: SandboxCheckoutInput): Promise<SandboxCheckoutSession> {
    const liveMerchantId = process.env.LIVE_PSP_MERCHANT_ID?.trim() ?? '';
    const sessionId = `SBX_${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const exp = Date.now() + 15 * 60 * 1000;

    const payload: SignedSandboxPayload = {
      sessionId,
      uid,
      firmId: input.firmId,
      invoiceId: input.invoiceId,
      ...(input.installmentId ? { installmentId: input.installmentId } : {}),
      amount: input.amount,
      currencyUnit: input.currencyUnit,
      exp,
    };

    const encodedBody = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = signPayload(encodedBody);

    return {
      gatewayMode: 'SANDBOX',
      gatewayName: 'درگاه آزمایشی شاپرک (Sandbox)',
      livePspConfigured: Boolean(liveMerchantId),
      sessionId,
      sessionToken: `${encodedBody}.${signature}`,
      expiresAtIso: new Date(exp).toISOString(),
      detailFa:
        'نشست پرداخت آزمایشی با امضای سرور آماده شد. درگاه بانکی واقعی تا زمان پیکربندی و تایید نهایی غیرفعال است.',
    };
  },

  async verifyCheckout(uid: string, input: SandboxVerifyInput): Promise<SandboxVerifyResult> {
    const parts = input.sessionToken.split('.');
    if (parts.length !== 2) {
      throw new SandboxTokenError('ساختار توکن نشست پرداخت آزمایشی معتبر نیست.');
    }

    const [encodedBody, providedSig] = parts;
    const expectedSig = signPayload(encodedBody);
    const providedBuf = Buffer.from(providedSig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');

    if (
      providedBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      throw new SandboxTokenError('امضای نشست پرداخت آزمایشی نامعتبر یا دستکاری شده است.');
    }

    let decoded: SignedSandboxPayload;
    try {
      decoded = JSON.parse(
        Buffer.from(encodedBody, 'base64url').toString('utf8'),
      ) as SignedSandboxPayload;
    } catch {
      throw new SandboxTokenError('اطلاعات نشست پرداخت آزمایشی قابل رمزگشایی نیست.');
    }

    if (decoded.uid !== uid) {
      throw new SandboxTokenError('این نشست پرداخت متعلق به کاربر احرازشده فعلی نیست.');
    }

    if (!Number.isFinite(decoded.exp) || Date.now() > decoded.exp) {
      throw new SandboxTokenError('مهلت اعتبار نشست پرداخت آزمایشی به پایان رسیده است.');
    }

    const verifiedAtIso = new Date().toISOString();

    if (input.simulateOutcome === 'FAIL') {
      return {
        status: 'FAILED_SANDBOX',
        gatewayMode: 'SANDBOX',
        gatewayName: 'درگاه آزمایشی شاپرک (Sandbox)',
        firmId: decoded.firmId,
        invoiceId: decoded.invoiceId,
        ...(decoded.installmentId ? { installmentId: decoded.installmentId } : {}),
        amount: decoded.amount,
        currencyUnit: decoded.currencyUnit,
        verifiedAtIso,
        detailFa: 'تراکنش آزمایشی به درخواست کاربر به‌صورت ناموفق شبیه‌سازی شد و هیچ مبلغی ثبت نشد.',
      };
    }

    const trackingRef = `TRK-SBX-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

    return {
      status: 'VERIFIED_SANDBOX',
      gatewayMode: 'SANDBOX',
      gatewayName: 'درگاه آزمایشی شاپرک (Sandbox)',
      firmId: decoded.firmId,
      invoiceId: decoded.invoiceId,
      ...(decoded.installmentId ? { installmentId: decoded.installmentId } : {}),
      amount: decoded.amount,
      currencyUnit: decoded.currencyUnit,
      trackingRef,
      verifiedAtIso,
      detailFa:
        'تراکنش آزمایشی با موفقیت توسط سرور تایید شد (حالت Sandbox — بدون کسر وجه واقعی).',
    };
  },
};
