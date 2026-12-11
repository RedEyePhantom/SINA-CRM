import crypto from 'node:crypto';
import type { CurrencyUnit } from '../../shared/localization/currency.ts';
import { AppHttpError } from '../middleware/errorHandler.ts';
import {
  createFirestoreRestClient,
  encodeFirestoreFields,
  isValidResourceId,
  parseValidIsoTimestamp,
} from './firestoreRestClient.ts';

const EPHEMERAL_DEV_SANDBOX_SECRET = crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 15 * 60 * 1000;

export class SandboxConfigError extends Error {
  public readonly code = 'PAYMENT_SANDBOX_SECRET_MISSING';

  constructor(message: string) {
    super(message);
    this.name = 'SandboxConfigError';
  }
}

export class PaymentSessionStoreUnavailableError extends Error {
  public readonly code = 'PAYMENT_SESSION_STORE_UNAVAILABLE';

  constructor(
    message = 'ذخیره‌ساز پایدار نشست‌های پرداخت در دسترس نیست. تایید پرداخت متوقف شد.',
  ) {
    super(message);
    this.name = 'PaymentSessionStoreUnavailableError';
  }
}

export type SandboxTokenErrorCode =
  | 'INVALID_SANDBOX_TOKEN'
  | 'SANDBOX_SESSION_ALREADY_CONSUMED'
  | 'SANDBOX_SESSION_EXPIRED';

export class SandboxTokenError extends Error {
  public readonly code: SandboxTokenErrorCode;

  constructor(message: string, code: SandboxTokenErrorCode = 'INVALID_SANDBOX_TOKEN') {
    super(message);
    this.name = 'SandboxTokenError';
    this.code = code;
  }
}

function getSandboxSigningKey(): string {
  const configured = process.env.PAYMENT_SANDBOX_SECRET?.trim();
  if (configured) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new SandboxConfigError(
      'کلید امضای نشست‌های درگاه پرداخت (PAYMENT_SANDBOX_SECRET) در محیط تولید پیکربندی نشده است.',
    );
  }
  return EPHEMERAL_DEV_SANDBOX_SECRET;
}

export type PaymentSessionStatus = 'PENDING' | 'CONSUMED';

export interface PaymentSessionRecord {
  sessionId: string;
  uid: string;
  firmId: string;
  firmOwnerUid: string;
  invoiceId: string;
  installmentId?: string;
  amount: number;
  currencyUnit: CurrencyUnit;
  status: PaymentSessionStatus;
  expiresAtMs: number;
  expiresAtIso: string;
  outcome?: 'SUCCEED' | 'FAIL';
  trackingRef?: string;
  consumedAtIso?: string;
}

export type CreatePaymentSessionResult =
  | { status: 'CREATED'; session: PaymentSessionRecord }
  | { status: 'ALREADY_EXISTS' | 'PERMISSION_DENIED' | 'UNAVAILABLE' };

export type GetPaymentSessionResult =
  | { status: 'FOUND'; session: PaymentSessionRecord }
  | { status: 'NOT_FOUND' | 'PERMISSION_DENIED' | 'UNAVAILABLE' | 'INVALID_DATA' };

export type ConsumePaymentSessionResult =
  | { status: 'CONSUMED'; session: PaymentSessionRecord }
  | {
      status:
        | 'NOT_FOUND'
        | 'ALREADY_CONSUMED'
        | 'EXPIRED'
        | 'MISMATCH'
        | 'PERMISSION_DENIED'
        | 'UNAVAILABLE'
        | 'INVALID_DATA';
    };

export interface PaymentSessionStore {
  readonly isPersistent: boolean;
  createSession(
    rawToken: string,
    session: Omit<PaymentSessionRecord, 'outcome' | 'trackingRef' | 'consumedAtIso'>,
  ): Promise<CreatePaymentSessionResult>;
  getSession(
    rawToken: string,
    firmId: string,
    sessionId: string,
  ): Promise<GetPaymentSessionResult>;
  consumeSessionAtomically(
    rawToken: string,
    params: {
      firmId: string;
      sessionId: string;
      uid: string;
      invoiceId: string;
      installmentId?: string;
      amount: number;
      currencyUnit: CurrencyUnit;
      nowMs: number;
      outcome: 'SUCCEED' | 'FAIL';
      trackingRef?: string;
    },
  ): Promise<ConsumePaymentSessionResult>;
}

export interface FirestorePaymentSessionStoreOptions {
  projectId?: string;
  databaseId?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const PAYMENT_SESSION_ALLOWED_KEYS = new Set([
  'sessionId',
  'uid',
  'firmId',
  'firmOwnerUid',
  'invoiceId',
  'installmentId',
  'amount',
  'currencyUnit',
  'status',
  'expiresAtMs',
  'expiresAtIso',
  'outcome',
  'trackingRef',
  'consumedAt',
  'createdAt',
  'updatedAt',
]);

export function parseFirestoreSessionRecord(
  decoded: Record<string, unknown>,
): PaymentSessionRecord | null {
  if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    return null;
  }
  for (const key of Object.keys(decoded)) {
    if (!PAYMENT_SESSION_ALLOWED_KEYS.has(key)) {
      return null;
    }
  }

  const sessionId = typeof decoded.sessionId === 'string' ? decoded.sessionId.trim() : '';
  const uid = typeof decoded.uid === 'string' ? decoded.uid.trim() : '';
  const firmId = typeof decoded.firmId === 'string' ? decoded.firmId.trim() : '';
  const firmOwnerUid = typeof decoded.firmOwnerUid === 'string' ? decoded.firmOwnerUid.trim() : '';
  const invoiceId = typeof decoded.invoiceId === 'string' ? decoded.invoiceId.trim() : '';
  const installmentId =
    typeof decoded.installmentId === 'string' && decoded.installmentId.trim().length > 0
      ? decoded.installmentId.trim()
      : undefined;
  const amount =
    typeof decoded.amount === 'number' && Number.isSafeInteger(decoded.amount)
      ? decoded.amount
      : -1;
  const currencyUnit =
    decoded.currencyUnit === 'IRR' || decoded.currencyUnit === 'IRT' ? decoded.currencyUnit : null;
  const status = decoded.status === 'PENDING' || decoded.status === 'CONSUMED' ? decoded.status : null;
  const expiresAtMs =
    typeof decoded.expiresAtMs === 'number' && Number.isSafeInteger(decoded.expiresAtMs)
      ? decoded.expiresAtMs
      : -1;
  const expiresAtIso = parseValidIsoTimestamp(decoded.expiresAtIso) ?? '';
  const outcome =
    decoded.outcome === 'SUCCEED' || decoded.outcome === 'FAIL' ? decoded.outcome : undefined;
  const trackingRef =
    typeof decoded.trackingRef === 'string' && decoded.trackingRef.trim().length > 0
      ? decoded.trackingRef.trim()
      : undefined;
  const consumedAtIso =
    decoded.consumedAt !== undefined ? parseValidIsoTimestamp(decoded.consumedAt) ?? undefined : undefined;

  if (
    !isValidResourceId(sessionId) ||
    !isValidResourceId(uid) ||
    !isValidResourceId(firmId) ||
    !isValidResourceId(firmOwnerUid) ||
    !isValidResourceId(invoiceId) ||
    (installmentId !== undefined && !isValidResourceId(installmentId)) ||
    amount < 1 ||
    !currencyUnit ||
    !status ||
    expiresAtMs < 1 ||
    !expiresAtIso ||
    (decoded.consumedAt !== undefined && !consumedAtIso)
  ) {
    return null;
  }

  return {
    sessionId,
    uid,
    firmId,
    firmOwnerUid,
    invoiceId,
    ...(installmentId ? { installmentId } : {}),
    amount,
    currencyUnit,
    status,
    expiresAtMs,
    expiresAtIso,
    ...(outcome ? { outcome } : {}),
    ...(trackingRef ? { trackingRef } : {}),
    ...(consumedAtIso ? { consumedAtIso } : {}),
  };
}

export function createFirestorePaymentSessionStore(
  options: FirestorePaymentSessionStoreOptions = {},
): PaymentSessionStore {
  const restClient = createFirestoreRestClient({
    projectId: options.projectId,
    databaseId: options.databaseId,
    fetchImpl: options.fetchImpl,
    timeoutMs: options.timeoutMs,
    maxTxRetries: 2,
  });

  function buildDocName(firmId: string, sessionId: string): string {
    return restClient.buildDocName(['firms', firmId, 'paymentSessions', sessionId]);
  }

  async function readSessionDocument(
    rawToken: string,
    firmId: string,
    sessionId: string,
  ): Promise<
    | { status: 'FOUND'; session: PaymentSessionRecord; updateTime?: string }
    | { status: 'NOT_FOUND' | 'PERMISSION_DENIED' | 'UNAVAILABLE' | 'INVALID_DATA' }
  > {
    if (!rawToken.trim() || !isValidResourceId(firmId) || !isValidResourceId(sessionId)) {
      return { status: 'PERMISSION_DENIED' };
    }

    const lookup = await restClient.readRawDocument(rawToken, [
      'firms',
      firmId,
      'paymentSessions',
      sessionId,
    ]);
    if (lookup.status === 'INVALID_DATA') {
      return { status: 'INVALID_DATA' };
    }
    if (lookup.status !== 'FOUND') {
      return lookup;
    }

    const parsed = parseFirestoreSessionRecord(lookup.data);
    if (!parsed || parsed.firmId !== firmId || parsed.sessionId !== sessionId) {
      return { status: 'INVALID_DATA' };
    }

    return {
      status: 'FOUND',
      session: parsed,
      updateTime: lookup.updateTime,
    };
  }

  return {
    isPersistent: true,

    async createSession(rawToken, session): Promise<CreatePaymentSessionResult> {
      if (
        !rawToken.trim() ||
        !isValidResourceId(session.firmId) ||
        !isValidResourceId(session.sessionId) ||
        !isValidResourceId(session.uid) ||
        !isValidResourceId(session.firmOwnerUid) ||
        !isValidResourceId(session.invoiceId) ||
        (session.installmentId !== undefined && !isValidResourceId(session.installmentId))
      ) {
        return { status: 'PERMISSION_DENIED' };
      }

      const fields = encodeFirestoreFields({
        sessionId: session.sessionId,
        uid: session.uid,
        firmId: session.firmId,
        firmOwnerUid: session.firmOwnerUid,
        invoiceId: session.invoiceId,
        ...(session.installmentId ? { installmentId: session.installmentId } : {}),
        amount: session.amount,
        currencyUnit: session.currencyUnit,
        status: 'PENDING',
        expiresAtMs: session.expiresAtMs,
        expiresAtIso: session.expiresAtIso,
      });

      const commit = await restClient.commitWrites(rawToken, [
        {
          update: {
            name: buildDocName(session.firmId, session.sessionId),
            fields,
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: false },
        },
      ]);

      if (commit.status === 'COMMITTED') {
        return {
          status: 'CREATED',
          session: {
            ...session,
            status: 'PENDING',
          },
        };
      }
      if (commit.status === 'CONFLICT') {
        return { status: 'ALREADY_EXISTS' };
      }
      if (commit.status === 'PERMISSION_DENIED') {
        return { status: 'PERMISSION_DENIED' };
      }
      return { status: 'UNAVAILABLE' };
    },

    async getSession(rawToken, firmId, sessionId): Promise<GetPaymentSessionResult> {
      const readRes = await readSessionDocument(rawToken, firmId, sessionId);
      if (readRes.status === 'FOUND') {
        return { status: 'FOUND', session: readRes.session };
      }
      return readRes;
    },

    async consumeSessionAtomically(rawToken, params): Promise<ConsumePaymentSessionResult> {
      if (
        !rawToken.trim() ||
        !isValidResourceId(params.firmId) ||
        !isValidResourceId(params.sessionId) ||
        !isValidResourceId(params.uid) ||
        !isValidResourceId(params.invoiceId)
      ) {
        return { status: 'PERMISSION_DENIED' };
      }

      const txRes = await restClient.runReadWriteTransaction<ConsumePaymentSessionResult>(
        rawToken,
        async (tx) => {
          const txRead = await tx.readRawDocument([
            'firms',
            params.firmId,
            'paymentSessions',
            params.sessionId,
          ]);
          if (txRead.status === 'INVALID_DATA') {
            return { action: 'ABORT', value: { status: 'INVALID_DATA' } };
          }
          if (txRead.status !== 'FOUND') {
            return { action: 'ABORT', value: { status: txRead.status } };
          }

          const existing = parseFirestoreSessionRecord(txRead.data);
          if (!existing || existing.firmId !== params.firmId || existing.sessionId !== params.sessionId) {
            return { action: 'ABORT', value: { status: 'INVALID_DATA' } };
          }
          if (existing.status === 'CONSUMED') {
            return { action: 'ABORT', value: { status: 'ALREADY_CONSUMED' } };
          }
          if (existing.status !== 'PENDING') {
            return { action: 'ABORT', value: { status: 'MISMATCH' } };
          }

          if (
            existing.uid !== params.uid ||
            existing.firmId !== params.firmId ||
            existing.invoiceId !== params.invoiceId ||
            (existing.installmentId ?? undefined) !== (params.installmentId ?? undefined) ||
            existing.amount !== params.amount ||
            existing.currencyUnit !== params.currencyUnit
          ) {
            return { action: 'ABORT', value: { status: 'MISMATCH' } };
          }

          if (params.nowMs > existing.expiresAtMs) {
            return { action: 'ABORT', value: { status: 'EXPIRED' } };
          }

          const updateFields = encodeFirestoreFields({
            status: 'CONSUMED',
            outcome: params.outcome,
            ...(params.trackingRef ? { trackingRef: params.trackingRef } : {}),
          });
          const fieldPaths = ['status', 'outcome', 'consumedAt', 'updatedAt'];
          if (params.trackingRef) {
            fieldPaths.push('trackingRef');
          }
          const consumedAtIso = new Date(params.nowMs).toISOString();

          return {
            action: 'COMMIT',
            result: {
              status: 'CONSUMED',
              session: {
                ...existing,
                status: 'CONSUMED',
                outcome: params.outcome,
                ...(params.trackingRef ? { trackingRef: params.trackingRef } : {}),
                consumedAtIso,
              },
            },
            writes: [
              {
                update: {
                  name: buildDocName(params.firmId, params.sessionId),
                  fields: updateFields,
                },
                updateMask: { fieldPaths },
                updateTransforms: [
                  { fieldPath: 'consumedAt', setToServerValue: 'REQUEST_TIME' },
                  { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
                ],
                currentDocument: txRead.updateTime
                  ? { updateTime: txRead.updateTime }
                  : { exists: true },
              },
            ],
          };
        },
        { maxRetries: 2, baseDelayMs: 4 },
      );

      if (txRes.status === 'OK') {
        return txRes.value;
      }
      if (txRes.status === 'CONFLICT') {
        const verifyAfterConflict = await readSessionDocument(
          rawToken,
          params.firmId,
          params.sessionId,
        );
        if (verifyAfterConflict.status === 'INVALID_DATA') {
          return { status: 'INVALID_DATA' };
        }
        if (
          verifyAfterConflict.status === 'FOUND' &&
          verifyAfterConflict.session.status === 'CONSUMED'
        ) {
          return { status: 'ALREADY_CONSUMED' };
        }
        if (verifyAfterConflict.status === 'NOT_FOUND') {
          return { status: 'NOT_FOUND' };
        }
        return { status: 'UNAVAILABLE' };
      }
      return { status: txRes.status };
    },
  };
}

export interface SandboxCheckoutInput {
  firmId: string;
  firmOwnerUid?: string;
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

export interface InspectedSandboxSession {
  sessionId: string;
  uid: string;
  firmId: string;
  invoiceId: string;
  installmentId?: string;
  amount: number;
  currencyUnit: CurrencyUnit;
  exp: number;
}

export interface PaymentGatewayAdapter {
  createCheckout: (
    uid: string,
    input: SandboxCheckoutInput,
    rawToken?: string,
  ) => Promise<SandboxCheckoutSession>;
  inspectCheckoutSession: (
    uid: string,
    sessionToken: string,
  ) => Promise<InspectedSandboxSession>;
  getPersistedSession: (
    rawToken: string,
    firmId: string,
    sessionId: string,
  ) => Promise<PaymentSessionRecord>;
  verifyCheckout: (
    uid: string,
    input: SandboxVerifyInput,
    rawToken?: string,
  ) => Promise<SandboxVerifyResult>;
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

export interface CreatePaymentGatewayOptions {
  sessionStore?: PaymentSessionStore;
}

function signPayload(encodedBody: string): string {
  return crypto
    .createHmac('sha256', getSandboxSigningKey())
    .update(encodedBody)
    .digest('base64url');
}

function validateSignedTokenStateless(uid: string, sessionToken: string): SignedSandboxPayload {
  const parts = sessionToken.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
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

  let decoded: Partial<SignedSandboxPayload>;
  try {
    const parsed = JSON.parse(Buffer.from(encodedBody, 'base64url').toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Malformed payload');
    }
    decoded = parsed as Partial<SignedSandboxPayload>;
  } catch {
    throw new SandboxTokenError('اطلاعات نشست پرداخت آزمایشی قابل رمزگشایی نیست.');
  }

  if (
    !isValidResourceId(decoded.sessionId) ||
    typeof decoded.uid !== 'string' ||
    !isValidResourceId(decoded.uid) ||
    !isValidResourceId(decoded.firmId) ||
    !isValidResourceId(decoded.invoiceId) ||
    (decoded.installmentId !== undefined && !isValidResourceId(decoded.installmentId)) ||
    typeof decoded.amount !== 'number' ||
    !Number.isSafeInteger(decoded.amount) ||
    decoded.amount < 1 ||
    (decoded.currencyUnit !== 'IRR' && decoded.currencyUnit !== 'IRT') ||
    typeof decoded.exp !== 'number' ||
    !Number.isFinite(decoded.exp)
  ) {
    throw new SandboxTokenError('فیلدهای توکن نشست پرداخت آزمایشی نامعتبر است.');
  }

  if (decoded.uid !== uid) {
    throw new SandboxTokenError('این نشست پرداخت متعلق به کاربر احرازشده فعلی نیست.');
  }

  if (Date.now() > decoded.exp) {
    throw new SandboxTokenError(
      'مهلت اعتبار نشست پرداخت آزمایشی به پایان رسیده است.',
      'SANDBOX_SESSION_EXPIRED',
    );
  }

  return decoded as SignedSandboxPayload;
}

export function createPaymentGateway(
  options: CreatePaymentGatewayOptions = {},
): PaymentGatewayAdapter {
  const sessionStore = options.sessionStore ?? createFirestorePaymentSessionStore();

  function assertPersistentStoreEnabled(): void {
    if (process.env.NODE_ENV === 'production' && !sessionStore.isPersistent) {
      throw new PaymentSessionStoreUnavailableError(
        'استفاده از ذخیره‌ساز غیردائمی برای نشست‌های پرداخت در محیط تولید مجاز نیست.',
      );
    }
  }

  return {
    async createCheckout(
      uid: string,
      input: SandboxCheckoutInput,
      rawToken = '',
    ): Promise<SandboxCheckoutSession> {
      assertPersistentStoreEnabled();
      // Ensure signing key resolves before issuing checkout token (fail closed in prod)
      getSandboxSigningKey();

      if (!rawToken.trim() || !isValidResourceId(input.firmOwnerUid)) {
        throw new PaymentSessionStoreUnavailableError(
          'اطلاعات احراز هویت برای ثبت نشست پایدار پرداخت در دسترس نیست.',
        );
      }

      const liveMerchantId = process.env.LIVE_PSP_MERCHANT_ID?.trim() ?? '';
      const sessionId = `SBX_${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
      const exp = Date.now() + SESSION_TTL_MS;
      const expiresAtIso = new Date(exp).toISOString();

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

      const createRes = await sessionStore.createSession(rawToken.trim(), {
        sessionId,
        uid,
        firmId: input.firmId,
        firmOwnerUid: input.firmOwnerUid,
        invoiceId: input.invoiceId,
        ...(input.installmentId ? { installmentId: input.installmentId } : {}),
        amount: input.amount,
        currencyUnit: input.currencyUnit,
        status: 'PENDING',
        expiresAtMs: exp,
        expiresAtIso,
      });

      if (createRes.status === 'UNAVAILABLE' || createRes.status === 'ALREADY_EXISTS') {
        throw new PaymentSessionStoreUnavailableError();
      }
      if (createRes.status === 'PERMISSION_DENIED') {
        throw new AppHttpError(
          403,
          'RESOURCE_ACCESS_DENIED',
          'امکان ثبت نشست پرداخت در پایگاه داده برای این کاربر وجود ندارد.',
        );
      }

      return {
        gatewayMode: 'SANDBOX',
        gatewayName: 'درگاه آزمایشی شاپرک (Sandbox)',
        livePspConfigured: Boolean(liveMerchantId),
        sessionId,
        sessionToken: `${encodedBody}.${signature}`,
        expiresAtIso,
        detailFa:
          'نشست پرداخت آزمایشی با امضای سرور و قفل یک‌بارمصرف پایدار آماده شد. درگاه بانکی واقعی غیرفعال است.',
      };
    },

    async inspectCheckoutSession(
      uid: string,
      sessionToken: string,
    ): Promise<InspectedSandboxSession> {
      assertPersistentStoreEnabled();
      getSandboxSigningKey();
      const decoded = validateSignedTokenStateless(uid, sessionToken);
      return {
        sessionId: decoded.sessionId,
        uid: decoded.uid,
        firmId: decoded.firmId,
        invoiceId: decoded.invoiceId,
        ...(decoded.installmentId ? { installmentId: decoded.installmentId } : {}),
        amount: decoded.amount,
        currencyUnit: decoded.currencyUnit,
        exp: decoded.exp,
      };
    },

    async getPersistedSession(
      rawToken: string,
      firmId: string,
      sessionId: string,
    ): Promise<PaymentSessionRecord> {
      assertPersistentStoreEnabled();
      if (!rawToken.trim()) {
        throw new PaymentSessionStoreUnavailableError();
      }

      const res = await sessionStore.getSession(rawToken.trim(), firmId, sessionId);
      if (res.status === 'FOUND') {
        return res.session;
      }
      if (res.status === 'INVALID_DATA') {
        throw new AppHttpError(
          422,
          'INVALID_DATABASE_RECORD',
          'اطلاعات نشست پرداخت در پایگاه داده مخدوش یا نامعتبر است.',
        );
      }
      if (res.status === 'UNAVAILABLE') {
        throw new PaymentSessionStoreUnavailableError();
      }
      if (res.status === 'PERMISSION_DENIED') {
        throw new AppHttpError(
          403,
          'RESOURCE_ACCESS_DENIED',
          'دسترسی به اطلاعات نشست پرداخت در پایگاه داده مجاز نیست.',
        );
      }
      throw new SandboxTokenError(
        'نشست پرداخت آزمایشی در پایگاه داده یافت نشد یا معتبر نیست.',
        'INVALID_SANDBOX_TOKEN',
      );
    },

    async verifyCheckout(
      uid: string,
      input: SandboxVerifyInput,
      rawToken = '',
    ): Promise<SandboxVerifyResult> {
      assertPersistentStoreEnabled();
      getSandboxSigningKey();
      const decoded = validateSignedTokenStateless(uid, input.sessionToken);

      if (!rawToken.trim()) {
        throw new PaymentSessionStoreUnavailableError();
      }

      const trackingRef =
        input.simulateOutcome === 'SUCCEED'
          ? `TRK-SBX-${crypto.randomBytes(5).toString('hex').toUpperCase()}`
          : undefined;

      const nowMs = Date.now();
      const consumeRes = await sessionStore.consumeSessionAtomically(rawToken.trim(), {
        firmId: decoded.firmId,
        sessionId: decoded.sessionId,
        uid,
        invoiceId: decoded.invoiceId,
        ...(decoded.installmentId ? { installmentId: decoded.installmentId } : {}),
        amount: decoded.amount,
        currencyUnit: decoded.currencyUnit,
        nowMs,
        outcome: input.simulateOutcome,
        ...(trackingRef ? { trackingRef } : {}),
      });

      if (consumeRes.status !== 'CONSUMED') {
        if (consumeRes.status === 'ALREADY_CONSUMED') {
          throw new SandboxTokenError(
            'این نشست پرداخت آزمایشی قبلاً پردازش و مصرف شده است و امکان استفاده مجدد ندارد.',
            'SANDBOX_SESSION_ALREADY_CONSUMED',
          );
        }
        if (consumeRes.status === 'EXPIRED') {
          throw new SandboxTokenError(
            'مهلت اعتبار نشست پرداخت آزمایشی به پایان رسیده است.',
            'SANDBOX_SESSION_EXPIRED',
          );
        }
        if (consumeRes.status === 'NOT_FOUND' || consumeRes.status === 'MISMATCH') {
          throw new SandboxTokenError(
            'اطلاعات نشست پرداخت آزمایشی با سوابق ثبت‌شده سرور مطابقت ندارد.',
            'INVALID_SANDBOX_TOKEN',
          );
        }
        if (consumeRes.status === 'INVALID_DATA') {
          throw new AppHttpError(
            422,
            'INVALID_DATABASE_RECORD',
            'رکورد نشست پرداخت در پایگاه داده مخدوش یا نامعتبر است.',
          );
        }
        if (consumeRes.status === 'PERMISSION_DENIED') {
          throw new AppHttpError(
            403,
            'RESOURCE_ACCESS_DENIED',
            'امکان مصرف و تایید نشست پرداخت با مجوزهای فعلی وجود ندارد.',
          );
        }
        throw new PaymentSessionStoreUnavailableError();
      }

      const verifiedAtIso = consumeRes.session.consumedAtIso ?? new Date(nowMs).toISOString();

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
}

export const defaultPaymentGateway: PaymentGatewayAdapter = createPaymentGateway();
