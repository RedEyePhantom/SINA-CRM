import crypto from 'node:crypto';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };
import type { CurrencyUnit } from '../../shared/localization/currency.ts';
import { AppHttpError } from '../middleware/errorHandler.ts';
import { decodeFirestoreFields, isValidResourceId } from './serverAuthorization.ts';

const EPHEMERAL_DEV_SANDBOX_SECRET = crypto.randomBytes(32).toString('hex');
const SESSION_TTL_MS = 15 * 60 * 1000;
const FIRESTORE_SESSION_TIMEOUT_MS = 6_000;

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
  | { status: 'NOT_FOUND' | 'PERMISSION_DENIED' | 'UNAVAILABLE' };

export type ConsumePaymentSessionResult =
  | { status: 'CONSUMED'; session: PaymentSessionRecord }
  | {
      status:
        | 'NOT_FOUND'
        | 'ALREADY_CONSUMED'
        | 'EXPIRED'
        | 'MISMATCH'
        | 'PERMISSION_DENIED'
        | 'UNAVAILABLE';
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

type FirestoreValue =
  | { stringValue: string }
  | { integerValue: string }
  | { booleanValue: boolean }
  | { timestampValue: string };

function parseFirestoreSessionRecord(
  decoded: Record<string, unknown>,
): PaymentSessionRecord | null {
  const sessionId = typeof decoded.sessionId === 'string' ? decoded.sessionId.trim() : '';
  const uid = typeof decoded.uid === 'string' ? decoded.uid.trim() : '';
  const firmId = typeof decoded.firmId === 'string' ? decoded.firmId.trim() : '';
  const firmOwnerUid = typeof decoded.firmOwnerUid === 'string' ? decoded.firmOwnerUid.trim() : '';
  const invoiceId = typeof decoded.invoiceId === 'string' ? decoded.invoiceId.trim() : '';
  const installmentId =
    typeof decoded.installmentId === 'string' && decoded.installmentId.trim().length > 0
      ? decoded.installmentId.trim()
      : undefined;
  const amount = typeof decoded.amount === 'number' && Number.isSafeInteger(decoded.amount)
    ? decoded.amount
    : -1;
  const currencyUnit =
    decoded.currencyUnit === 'IRR' || decoded.currencyUnit === 'IRT' ? decoded.currencyUnit : null;
  const status = decoded.status === 'PENDING' || decoded.status === 'CONSUMED' ? decoded.status : null;
  const expiresAtMs =
    typeof decoded.expiresAtMs === 'number' && Number.isSafeInteger(decoded.expiresAtMs)
      ? decoded.expiresAtMs
      : -1;
  const expiresAtIso =
    typeof decoded.expiresAtIso === 'string' ? decoded.expiresAtIso.trim() : '';
  const outcome =
    decoded.outcome === 'SUCCEED' || decoded.outcome === 'FAIL' ? decoded.outcome : undefined;
  const trackingRef =
    typeof decoded.trackingRef === 'string' && decoded.trackingRef.trim().length > 0
      ? decoded.trackingRef.trim()
      : undefined;
  const consumedAtIso =
    typeof decoded.consumedAt === 'string' && decoded.consumedAt.trim().length > 0
      ? decoded.consumedAt.trim()
      : undefined;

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
    !expiresAtIso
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
  const projectId = options.projectId ?? firebaseConfig.projectId;
  const databaseId = options.databaseId ?? firebaseConfig.firestoreDatabaseId;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? FIRESTORE_SESSION_TIMEOUT_MS;

  const docsBaseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  function buildDocName(firmId: string, sessionId: string): string {
    return `projects/${projectId}/databases/${databaseId}/documents/firms/${firmId}/paymentSessions/${sessionId}`;
  }

  async function timedFetch(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchImpl(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  async function rollbackTransaction(rawToken: string, transaction: string): Promise<void> {
    try {
      await timedFetch(`${docsBaseUrl}:rollback`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rawToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ transaction }),
      });
    } catch {
      // Best-effort rollback only
    }
  }

  async function readSessionDocument(
    rawToken: string,
    firmId: string,
    sessionId: string,
    transaction?: string,
  ): Promise<
    | { status: 'FOUND'; session: PaymentSessionRecord; updateTime?: string }
    | { status: 'NOT_FOUND' | 'PERMISSION_DENIED' | 'UNAVAILABLE' }
  > {
    if (!rawToken || !isValidResourceId(firmId) || !isValidResourceId(sessionId)) {
      return { status: 'PERMISSION_DENIED' };
    }

    const txQuery = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
    const url = `${docsBaseUrl}/firms/${encodeURIComponent(firmId)}/paymentSessions/${encodeURIComponent(sessionId)}${txQuery}`;

    try {
      const response = await timedFetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${rawToken}`,
          Accept: 'application/json',
        },
      });

      if (response.status === 401 || response.status === 403) {
        return { status: 'PERMISSION_DENIED' };
      }
      if (response.status === 404) {
        return { status: 'NOT_FOUND' };
      }
      if (!response.ok) {
        return { status: 'UNAVAILABLE' };
      }

      const payload = (await response.json().catch(() => null)) as {
        fields?: Record<string, Parameters<typeof decodeFirestoreFields>[0][string]>;
        updateTime?: string;
      } | null;

      if (!payload || !payload.fields || typeof payload.fields !== 'object') {
        return { status: 'NOT_FOUND' };
      }

      const decoded = decodeFirestoreFields(payload.fields);
      const parsed = parseFirestoreSessionRecord(decoded);
      if (!parsed) {
        return { status: 'PERMISSION_DENIED' };
      }

      return {
        status: 'FOUND',
        session: parsed,
        updateTime: typeof payload.updateTime === 'string' ? payload.updateTime : undefined,
      };
    } catch {
      return { status: 'UNAVAILABLE' };
    }
  }

  return {
    isPersistent: true,

    async createSession(rawToken, session): Promise<CreatePaymentSessionResult> {
      if (
        !rawToken ||
        !isValidResourceId(session.firmId) ||
        !isValidResourceId(session.sessionId) ||
        !isValidResourceId(session.uid) ||
        !isValidResourceId(session.firmOwnerUid) ||
        !isValidResourceId(session.invoiceId) ||
        (session.installmentId !== undefined && !isValidResourceId(session.installmentId))
      ) {
        return { status: 'PERMISSION_DENIED' };
      }

      const fields: Record<string, FirestoreValue> = {
        sessionId: { stringValue: session.sessionId },
        uid: { stringValue: session.uid },
        firmId: { stringValue: session.firmId },
        firmOwnerUid: { stringValue: session.firmOwnerUid },
        invoiceId: { stringValue: session.invoiceId },
        amount: { integerValue: String(session.amount) },
        currencyUnit: { stringValue: session.currencyUnit },
        status: { stringValue: 'PENDING' },
        expiresAtMs: { integerValue: String(session.expiresAtMs) },
        expiresAtIso: { stringValue: session.expiresAtIso },
      };
      if (session.installmentId) {
        fields.installmentId = { stringValue: session.installmentId };
      }

      try {
        const response = await timedFetch(`${docsBaseUrl}:commit`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${rawToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            writes: [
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
            ],
          }),
        });

        if (response.status === 401 || response.status === 403) {
          return { status: 'PERMISSION_DENIED' };
        }
        if (response.status === 409) {
          return { status: 'ALREADY_EXISTS' };
        }
        if (response.status === 400) {
          const errJson = (await response.json().catch(() => null)) as {
            error?: { status?: string };
          } | null;
          if (
            errJson?.error?.status === 'ALREADY_EXISTS' ||
            errJson?.error?.status === 'FAILED_PRECONDITION'
          ) {
            return { status: 'ALREADY_EXISTS' };
          }
          return { status: 'PERMISSION_DENIED' };
        }
        if (!response.ok) {
          return { status: 'UNAVAILABLE' };
        }

        return {
          status: 'CREATED',
          session: {
            ...session,
            status: 'PENDING',
          },
        };
      } catch {
        return { status: 'UNAVAILABLE' };
      }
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
        !rawToken ||
        !isValidResourceId(params.firmId) ||
        !isValidResourceId(params.sessionId) ||
        !isValidResourceId(params.uid) ||
        !isValidResourceId(params.invoiceId)
      ) {
        return { status: 'PERMISSION_DENIED' };
      }

      let transactionId = '';
      try {
        const beginRes = await timedFetch(`${docsBaseUrl}:beginTransaction`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${rawToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ options: { readWrite: {} } }),
        });

        if (beginRes.status === 401 || beginRes.status === 403) {
          return { status: 'PERMISSION_DENIED' };
        }
        if (!beginRes.ok) {
          return { status: 'UNAVAILABLE' };
        }

        const beginBody = (await beginRes.json().catch(() => null)) as {
          transaction?: string;
        } | null;
        if (!beginBody?.transaction) {
          return { status: 'UNAVAILABLE' };
        }
        transactionId = beginBody.transaction;
      } catch {
        return { status: 'UNAVAILABLE' };
      }

      const txRead = await readSessionDocument(
        rawToken,
        params.firmId,
        params.sessionId,
        transactionId,
      );
      if (txRead.status !== 'FOUND') {
        await rollbackTransaction(rawToken, transactionId);
        return txRead;
      }

      const existing = txRead.session;
      if (existing.status === 'CONSUMED') {
        await rollbackTransaction(rawToken, transactionId);
        return { status: 'ALREADY_CONSUMED' };
      }
      if (existing.status !== 'PENDING') {
        await rollbackTransaction(rawToken, transactionId);
        return { status: 'MISMATCH' };
      }

      if (
        existing.uid !== params.uid ||
        existing.firmId !== params.firmId ||
        existing.invoiceId !== params.invoiceId ||
        (existing.installmentId ?? undefined) !== (params.installmentId ?? undefined) ||
        existing.amount !== params.amount ||
        existing.currencyUnit !== params.currencyUnit
      ) {
        await rollbackTransaction(rawToken, transactionId);
        return { status: 'MISMATCH' };
      }

      if (params.nowMs > existing.expiresAtMs) {
        await rollbackTransaction(rawToken, transactionId);
        return { status: 'EXPIRED' };
      }

      const updateFields: Record<string, FirestoreValue> = {
        status: { stringValue: 'CONSUMED' },
        outcome: { stringValue: params.outcome },
      };
      const fieldPaths = ['status', 'outcome', 'consumedAt', 'updatedAt'];
      if (params.trackingRef) {
        updateFields.trackingRef = { stringValue: params.trackingRef };
        fieldPaths.push('trackingRef');
      }

      try {
        const commitRes = await timedFetch(`${docsBaseUrl}:commit`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${rawToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            transaction: transactionId,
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
          }),
        });

        if (commitRes.status === 401 || commitRes.status === 403) {
          return { status: 'PERMISSION_DENIED' };
        }
        if (commitRes.status === 409 || commitRes.status === 400) {
          const errBody = (await commitRes.json().catch(() => null)) as {
            error?: { status?: string };
          } | null;
          const errStatus = errBody?.error?.status;
          if (
            commitRes.status === 409 ||
            errStatus === 'ABORTED' ||
            errStatus === 'FAILED_PRECONDITION'
          ) {
            const verifyAfterConflict = await readSessionDocument(
              rawToken,
              params.firmId,
              params.sessionId,
            );
            if (
              verifyAfterConflict.status === 'FOUND' &&
              verifyAfterConflict.session.status === 'CONSUMED'
            ) {
              return { status: 'ALREADY_CONSUMED' };
            }
            return { status: 'ALREADY_CONSUMED' };
          }
          return { status: 'PERMISSION_DENIED' };
        }
        if (!commitRes.ok) {
          return { status: 'UNAVAILABLE' };
        }

        const consumedAtIso = new Date(params.nowMs).toISOString();
        return {
          status: 'CONSUMED',
          session: {
            ...existing,
            status: 'CONSUMED',
            outcome: params.outcome,
            ...(params.trackingRef ? { trackingRef: params.trackingRef } : {}),
            consumedAtIso,
          },
        };
      } catch {
        return { status: 'UNAVAILABLE' };
      }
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
