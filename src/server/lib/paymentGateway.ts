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
const TRUTHY_FLAG_VALUES = new Set(['true', '1']);
const FALSY_FLAG_VALUES = new Set(['false', '0', '']);

export type PaymentGatewayOperationalMode = 'SANDBOX' | 'LIVE_PSP' | 'UNAVAILABLE';
export type LivePspIntegrationStatus = 'NOT_IMPLEMENTED' | 'IMPLEMENTED';
export type PaymentServiceStatus =
  | 'OPERATIONAL_SANDBOX'
  | 'OPERATIONAL_LIVE'
  | 'MISCONFIGURED'
  | 'UNAVAILABLE';

export type PaymentCapabilityIssueCode =
  | 'PAYMENT_SANDBOX_SECRET_MISSING'
  | 'PAYMENT_SESSION_STORE_UNAVAILABLE'
  | 'INVALID_PAYMENT_CONFIG'
  | 'LIVE_PSP_NOT_IMPLEMENTED'
  | 'LIVE_PSP_CREDENTIALS_MISSING'
  | 'LIVE_PSP_UNAVAILABLE';

export interface PaymentCapabilitySnapshot {
  activeGatewayMode: PaymentGatewayOperationalMode;
  sandboxImplemented: true;
  sandboxSigningKeyConfigured: boolean;
  sandboxSigningKeyValid: boolean;
  sandboxAvailable: boolean;
  persistentSessionStoreAvailable: boolean;
  livePspImplemented: boolean;
  livePspIntegrationStatus: LivePspIntegrationStatus;
  livePspCredentialsPresent: boolean;
  livePspEnabled: boolean;
  livePspVerified: boolean;
  livePspAvailable: boolean;
  serviceStatus: PaymentServiceStatus;
  ready: boolean;
  issues: PaymentCapabilityIssueCode[];
}

export interface EvaluatePaymentCapabilitiesOptions {
  isProduction?: boolean;
  sessionStore?: {
    isPersistent: boolean;
    unavailable?: boolean;
  };
  sessionStoreAvailable?: boolean;
  livePspAdapterImplemented?: boolean;
  livePspOperational?: boolean;
  env?: NodeJS.ProcessEnv;
}

export type SandboxConfigErrorCode =
  | 'PAYMENT_SANDBOX_SECRET_MISSING'
  | 'INVALID_PAYMENT_CONFIG';

export class SandboxConfigError extends Error {
  public readonly code: SandboxConfigErrorCode;

  constructor(message: string, code: SandboxConfigErrorCode = 'PAYMENT_SANDBOX_SECRET_MISSING') {
    super(message);
    this.name = 'SandboxConfigError';
    this.code = code;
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

function isPlaceholderConfigValue(trimmed: string): boolean {
  const lower = trimmed.toLowerCase();
  return (
    trimmed.startsWith('MY_') ||
    lower === 'changeme' ||
    lower === 'secret' ||
    lower === 'placeholder'
  );
}

function isValidSandboxSecretValue(trimmed: string, isProduction: boolean): boolean {
  return (
    trimmed.length >= 16 &&
    !/\s/.test(trimmed) &&
    !(isProduction && isPlaceholderConfigValue(trimmed))
  );
}

function isValidLiveMerchantIdValue(trimmed: string, isProduction: boolean): boolean {
  return (
    trimmed.length >= 3 &&
    !/\s/.test(trimmed) &&
    !(isProduction && isPlaceholderConfigValue(trimmed))
  );
}

export function evaluatePaymentCapabilities(
  options: EvaluatePaymentCapabilitiesOptions = {},
): PaymentCapabilitySnapshot {
  const env = options.env ?? process.env;
  const isProduction = options.isProduction ?? env.NODE_ENV?.trim() === 'production';

  const rawSandboxSecret = env.PAYMENT_SANDBOX_SECRET;
  const trimmedSandboxSecret = rawSandboxSecret?.trim() ?? '';
  const sandboxSigningKeyConfigured = trimmedSandboxSecret.length > 0;
  const whitespaceOnlySandboxSecret =
    rawSandboxSecret !== undefined && rawSandboxSecret.length > 0 && !sandboxSigningKeyConfigured;

  const sandboxSigningKeyValid = sandboxSigningKeyConfigured
    ? isValidSandboxSecretValue(trimmedSandboxSecret, isProduction)
    : !whitespaceOnlySandboxSecret;

  const rawLiveMerchantId = env.LIVE_PSP_MERCHANT_ID;
  const trimmedLiveMerchantId = rawLiveMerchantId?.trim() ?? '';
  const livePspCredentialsPresent = trimmedLiveMerchantId.length > 0;
  const whitespaceOnlyLiveMerchantId =
    rawLiveMerchantId !== undefined && rawLiveMerchantId.length > 0 && !livePspCredentialsPresent;
  const liveMerchantIdValid = livePspCredentialsPresent
    ? isValidLiveMerchantIdValue(trimmedLiveMerchantId, isProduction)
    : !whitespaceOnlyLiveMerchantId;

  const rawLiveEnabled = env.LIVE_PSP_ENABLED;
  const trimmedLiveEnabled = rawLiveEnabled?.trim().toLowerCase() ?? '';
  const liveEnabledFlagValid =
    rawLiveEnabled === undefined ||
    TRUTHY_FLAG_VALUES.has(trimmedLiveEnabled) ||
    FALSY_FLAG_VALUES.has(trimmedLiveEnabled);
  const livePspEnabled = TRUTHY_FLAG_VALUES.has(trimmedLiveEnabled);

  const persistentStoreFlag = options.sessionStore ? options.sessionStore.isPersistent : true;
  const storeNotMarkedUnavailable = options.sessionStore?.unavailable !== true;
  const externalStoreAvailable = options.sessionStoreAvailable ?? true;
  const persistentSessionStoreAvailable =
    persistentStoreFlag && storeNotMarkedUnavailable && externalStoreAvailable;

  // Live PSP integration does NOT exist in runtime; only unit tests may simulate an adapter.
  const livePspImplemented = options.livePspAdapterImplemented === true;
  const livePspIntegrationStatus: LivePspIntegrationStatus = livePspImplemented
    ? 'IMPLEMENTED'
    : 'NOT_IMPLEMENTED';

  const issues: PaymentCapabilityIssueCode[] = [];

  if (!persistentSessionStoreAvailable) {
    issues.push('PAYMENT_SESSION_STORE_UNAVAILABLE');
  }

  if (
    !sandboxSigningKeyValid ||
    !liveMerchantIdValid ||
    !liveEnabledFlagValid
  ) {
    issues.push('INVALID_PAYMENT_CONFIG');
  }

  let livePspVerified = false;
  let livePspAvailable = false;

  if (livePspEnabled) {
    if (!livePspImplemented) {
      issues.push('LIVE_PSP_NOT_IMPLEMENTED');
    }
    if (!livePspCredentialsPresent) {
      issues.push('LIVE_PSP_CREDENTIALS_MISSING');
    }
    if (
      livePspImplemented &&
      livePspCredentialsPresent &&
      liveMerchantIdValid &&
      liveEnabledFlagValid
    ) {
      livePspVerified = persistentSessionStoreAvailable && options.livePspOperational !== false;
      if (!livePspVerified) {
        issues.push('LIVE_PSP_UNAVAILABLE');
      } else {
        livePspAvailable = true;
      }
    }
  }

  // LIVE_PSP_MERCHANT_ID presence MUST NEVER waive PAYMENT_SANDBOX_SECRET in production.
  if (isProduction && !sandboxSigningKeyConfigured && !livePspAvailable) {
    issues.push('PAYMENT_SANDBOX_SECRET_MISSING');
  }

  const sandboxAvailable =
    persistentSessionStoreAvailable &&
    sandboxSigningKeyValid &&
    (!isProduction || sandboxSigningKeyConfigured) &&
    !(livePspEnabled && !livePspImplemented);

  const ready = issues.length === 0 && (livePspAvailable || sandboxAvailable);
  const activeGatewayMode: PaymentGatewayOperationalMode = !ready
    ? 'UNAVAILABLE'
    : livePspAvailable
      ? 'LIVE_PSP'
      : 'SANDBOX';

  let serviceStatus: PaymentServiceStatus;
  if (!persistentSessionStoreAvailable || (livePspEnabled && livePspImplemented && !livePspAvailable && livePspCredentialsPresent)) {
    serviceStatus = 'UNAVAILABLE';
  } else if (!ready) {
    serviceStatus = 'MISCONFIGURED';
  } else if (livePspAvailable) {
    serviceStatus = 'OPERATIONAL_LIVE';
  } else {
    serviceStatus = 'OPERATIONAL_SANDBOX';
  }

  return {
    activeGatewayMode,
    sandboxImplemented: true,
    sandboxSigningKeyConfigured,
    sandboxSigningKeyValid,
    sandboxAvailable,
    persistentSessionStoreAvailable,
    livePspImplemented,
    livePspIntegrationStatus,
    livePspCredentialsPresent,
    livePspEnabled,
    livePspVerified,
    livePspAvailable,
    serviceStatus,
    ready,
    issues,
  };
}

function getSandboxSigningKey(): string {
  const isProduction = process.env.NODE_ENV === 'production';
  const raw = process.env.PAYMENT_SANDBOX_SECRET;
  const configured = raw?.trim() ?? '';
  if (raw !== undefined && raw.length > 0 && !configured) {
    throw new SandboxConfigError(
      'کلید امضای نشست‌های درگاه پرداخت (PAYMENT_SANDBOX_SECRET) معتبر نیست.',
      'INVALID_PAYMENT_CONFIG',
    );
  }
  if (configured) {
    if (!isValidSandboxSecretValue(configured, isProduction)) {
      throw new SandboxConfigError(
        'کلید امضای نشست‌های درگاه پرداخت (PAYMENT_SANDBOX_SECRET) ضعیف یا نامعتبر است.',
        'INVALID_PAYMENT_CONFIG',
      );
    }
    return configured;
  }
  if (isProduction) {
    throw new SandboxConfigError(
      'کلید امضای نشست‌های درگاه پرداخت (PAYMENT_SANDBOX_SECRET) در محیط تولید پیکربندی نشده است.',
      'PAYMENT_SANDBOX_SECRET_MISSING',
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
  readonly isFirestoreBacked?: boolean;
  unavailable?: boolean;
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
    isFirestoreBacked: true,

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
  /** Always false until a real PSP adapter is implemented, enabled, and verified */
  livePspConfigured: boolean;
  livePspImplemented: false;
  livePspCredentialsPresent: boolean;
  livePspAvailable: false;
  livePspStatus: 'NOT_IMPLEMENTED';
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
  readonly sessionStore: PaymentSessionStore;
  readonly isPersistentStore: boolean;
  readonly isFirestoreBacked: boolean;
  getCapabilities: (
    overrides?: Partial<EvaluatePaymentCapabilitiesOptions>,
  ) => PaymentCapabilitySnapshot;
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

  function getCapabilities(
    overrides: Partial<EvaluatePaymentCapabilitiesOptions> = {},
  ): PaymentCapabilitySnapshot {
    return evaluatePaymentCapabilities({
      sessionStore,
      ...overrides,
    });
  }

  function assertSandboxOperational(): PaymentCapabilitySnapshot {
    if (process.env.NODE_ENV === 'production' && !sessionStore.isPersistent) {
      throw new PaymentSessionStoreUnavailableError(
        'استفاده از ذخیره‌ساز غیردائمی برای نشست‌های پرداخت در محیط تولید مجاز نیست.',
      );
    }
    const caps = getCapabilities();
    if (caps.livePspEnabled && !caps.livePspImplemented) {
      throw new AppHttpError(
        503,
        'LIVE_PSP_NOT_IMPLEMENTED',
        'درگاه پرداخت بانکی واقعی در این نسخه پیاده‌سازی نشده است و فعال‌سازی LIVE_PSP_ENABLED مجاز نیست.',
      );
    }
    if (!caps.persistentSessionStoreAvailable) {
      throw new PaymentSessionStoreUnavailableError();
    }
    getSandboxSigningKey();
    if (caps.issues.includes('INVALID_PAYMENT_CONFIG')) {
      throw new SandboxConfigError(
        'پیکربندی درگاه پرداخت در محیط اجرا معتبر نیست.',
        'INVALID_PAYMENT_CONFIG',
      );
    }
    return caps;
  }

  return {
    sessionStore,
    isPersistentStore: sessionStore.isPersistent,
    isFirestoreBacked: Boolean(sessionStore.isFirestoreBacked),

    getCapabilities,

    async createCheckout(
      uid: string,
      input: SandboxCheckoutInput,
      rawToken = '',
    ): Promise<SandboxCheckoutSession> {
      const caps = assertSandboxOperational();

      if (!rawToken.trim() || !isValidResourceId(input.firmOwnerUid)) {
        throw new PaymentSessionStoreUnavailableError(
          'اطلاعات احراز هویت برای ثبت نشست پایدار پرداخت در دسترس نیست.',
        );
      }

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
        livePspConfigured: false,
        livePspImplemented: false,
        livePspCredentialsPresent: caps.livePspCredentialsPresent,
        livePspAvailable: false,
        livePspStatus: 'NOT_IMPLEMENTED',
        sessionId,
        sessionToken: `${encodedBody}.${signature}`,
        expiresAtIso,
        detailFa:
          'نشست پرداخت آزمایشی با امضای سرور و قفل یک‌بارمصرف پایدار آماده شد. درگاه بانکی واقعی پیاده‌سازی و فعال نشده است.',
      };
    },

    async inspectCheckoutSession(
      uid: string,
      sessionToken: string,
    ): Promise<InspectedSandboxSession> {
      assertSandboxOperational();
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
      assertSandboxOperational();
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
      assertSandboxOperational();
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

export interface ResolveRuntimePaymentCapabilitiesOptions {
  paymentGateway?: PaymentGatewayAdapter;
  paymentSessionStore?: PaymentSessionStore;
  isProduction?: boolean;
  firestoreReachable?: boolean;
  checkFirestoreReachable?: () => Promise<boolean> | boolean;
  checkPaymentSessionStore?: () => Promise<boolean> | boolean;
  livePspAdapterImplemented?: boolean;
  livePspOperational?: boolean;
  env?: NodeJS.ProcessEnv;
}

export function assertConsistentGatewayAndStore(
  paymentGateway?: PaymentGatewayAdapter,
  paymentSessionStore?: PaymentSessionStore,
): PaymentGatewayAdapter {
  if (
    paymentGateway &&
    paymentSessionStore &&
    paymentGateway.sessionStore !== paymentSessionStore
  ) {
    throw new Error(
      'PAYMENT_GATEWAY_STORE_MISMATCH: paymentSessionStore must match paymentGateway.sessionStore.',
    );
  }
  if (paymentGateway) {
    return paymentGateway;
  }
  if (paymentSessionStore) {
    return createPaymentGateway({ sessionStore: paymentSessionStore });
  }
  return defaultPaymentGateway;
}

export async function resolveRuntimePaymentCapabilities(
  options: ResolveRuntimePaymentCapabilitiesOptions = {},
): Promise<PaymentCapabilitySnapshot> {
  const activeGateway = assertConsistentGatewayAndStore(
    options.paymentGateway,
    options.paymentSessionStore,
  );
  const store = activeGateway.sessionStore;
  const isProduction =
    options.isProduction ?? (options.env ?? process.env).NODE_ENV?.trim() === 'production';

  let sessionStoreAvailable: boolean;
  if (options.checkPaymentSessionStore) {
    sessionStoreAvailable =
      store.isPersistent &&
      store.unavailable !== true &&
      Boolean(await options.checkPaymentSessionStore());
  } else if (store.isFirestoreBacked) {
    const firestoreOk =
      options.firestoreReachable !== undefined
        ? options.firestoreReachable
        : options.checkFirestoreReachable
          ? Boolean(await options.checkFirestoreReachable())
          : true;
    sessionStoreAvailable =
      store.isPersistent && store.unavailable !== true && firestoreOk;
  } else {
    sessionStoreAvailable = store.isPersistent && store.unavailable !== true;
  }

  return activeGateway.getCapabilities({
    isProduction,
    sessionStore: {
      isPersistent: store.isPersistent,
      unavailable: !sessionStoreAvailable,
    },
    sessionStoreAvailable,
    livePspAdapterImplemented: options.livePspAdapterImplemented,
    livePspOperational: options.livePspOperational,
    env: options.env,
  });
}
