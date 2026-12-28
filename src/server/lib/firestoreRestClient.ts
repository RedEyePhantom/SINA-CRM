import { z } from 'zod';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };

export const SAFE_RESOURCE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
export const DEFAULT_FIRESTORE_REST_TIMEOUT_MS = 6_000;
export const DEFAULT_FIRESTORE_TX_MAX_RETRIES = 4;

export const SERVER_IMMUTABLE_CORE_FIELDS = new Set<string>([
  'uid',
  'firmId',
  'firmOwnerUid',
  'ownerUid',
  'createdAt',
  'createdByUid',
  'createdByName',
]);

export function isValidResourceId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_RESOURCE_ID_RE.test(value);
}

export function parseValidIsoTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return trimmed;
}

export type FirestoreStoreStatus =
  | 'FOUND'
  | 'NOT_FOUND'
  | 'PERMISSION_DENIED'
  | 'UNAVAILABLE'
  | 'INVALID_DATA';

export type FirestoreDocumentLookup<T> =
  | { status: 'FOUND'; data: T; updateTime?: string }
  | { status: 'NOT_FOUND' }
  | { status: 'PERMISSION_DENIED' }
  | { status: 'UNAVAILABLE' }
  | { status: 'INVALID_DATA'; message: string };

export type FirestoreCommitResult =
  | { status: 'COMMITTED' }
  | { status: 'CONFLICT'; conflictKind?: 'ALREADY_EXISTS' | 'ABORTED' | 'FAILED_PRECONDITION' }
  | { status: 'PERMISSION_DENIED' }
  | { status: 'UNAVAILABLE' };

export type FirestoreRepositoryErrorCode =
  | 'INVALID_RESOURCE_ID'
  | 'IMMUTABLE_FIELD_MUTATION'
  | 'UNKNOWN_FIELDS'
  | 'VALIDATION_FAILED'
  | 'INVALID_FIRESTORE_DATA'
  | 'TENANT_ISOLATION_VIOLATION'
  | 'PERMISSION_DENIED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'UNAVAILABLE';

export class FirestoreRestRepositoryError extends Error {
  public readonly code: FirestoreRepositoryErrorCode;
  public readonly httpStatus: number;

  constructor(
    code: FirestoreRepositoryErrorCode,
    message: string,
    httpStatus?: number,
  ) {
    super(message);
    this.name = 'FirestoreRestRepositoryError';
    this.code = code;
    this.httpStatus =
      httpStatus ??
      (code === 'NOT_FOUND'
        ? 404
        : code === 'CONFLICT'
          ? 409
          : code === 'PERMISSION_DENIED' || code === 'TENANT_ISOLATION_VIOLATION'
            ? 403
            : code === 'INVALID_FIRESTORE_DATA'
              ? 422
              : code === 'UNAVAILABLE'
                ? 503
                : 400);
  }
}

export type FirestoreRestValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { timestampValue: string }
  | { nullValue: null }
  | { arrayValue: { values?: FirestoreRestValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreRestValue> } };

export interface FirestoreFieldTransform {
  fieldPath: string;
  setToServerValue: 'REQUEST_TIME';
}

export interface FirestorePrecondition {
  exists?: boolean;
  updateTime?: string;
}

export interface FirestoreWriteOperation {
  update?: {
    name: string;
    fields: Record<string, FirestoreRestValue>;
  };
  delete?: string;
  updateMask?: { fieldPaths: string[] };
  updateTransforms?: FirestoreFieldTransform[];
  currentDocument?: FirestorePrecondition;
}

export function encodeFirestoreValue(value: unknown): FirestoreRestValue | undefined {
  if (value === undefined) return undefined;
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new FirestoreRestRepositoryError(
        'VALIDATION_FAILED',
        'مقدار عددی نامتناهی قابل ذخیره در پایگاه داده نیست.',
      );
    }
    return Number.isSafeInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) {
      throw new FirestoreRestRepositoryError(
        'VALIDATION_FAILED',
        'تاریخ نامعتبر قابل ذخیره در پایگاه داده نیست.',
      );
    }
    return { timestampValue: value.toISOString() };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (Array.isArray(value)) {
    const encodedItems: FirestoreRestValue[] = [];
    for (const item of value) {
      const encoded = encodeFirestoreValue(item);
      if (encoded !== undefined) {
        encodedItems.push(encoded);
      }
    }
    return { arrayValue: { values: encodedItems } };
  }
  if (typeof value === 'object') {
    const fields = encodeFirestoreFields(value as Record<string, unknown>);
    return { mapValue: { fields } };
  }
  return undefined;
}

export function encodeFirestoreFields(
  record: Record<string, unknown>,
): Record<string, FirestoreRestValue> {
  const out: Record<string, FirestoreRestValue> = {};
  for (const [key, val] of Object.entries(record)) {
    const encoded = encodeFirestoreValue(val);
    if (encoded !== undefined) {
      out[key] = encoded;
    }
  }
  return out;
}

export function decodeFirestoreValue(value: FirestoreRestValue | undefined): unknown {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new FirestoreRestRepositoryError(
      'INVALID_FIRESTORE_DATA',
      'ساختار مقدار بازیابی‌شده از پایگاه داده معتبر نیست.',
    );
  }
  if ('stringValue' in value) {
    if (typeof value.stringValue !== 'string') {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'مقدار متنی پایگاه داده نامعتبر است.',
      );
    }
    return value.stringValue;
  }
  if ('booleanValue' in value) {
    if (typeof value.booleanValue !== 'boolean') {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'مقدار بولی پایگاه داده نامعتبر است.',
      );
    }
    return value.booleanValue;
  }
  if ('integerValue' in value) {
    const rawInt = value.integerValue;
    if (typeof rawInt !== 'string' || !/^-?\d+$/.test(rawInt)) {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'مقدار عدد صحیح پایگاه داده دارای فرمت نامعتبر یا مخدوش است.',
      );
    }
    const parsed = Number(rawInt);
    if (!Number.isSafeInteger(parsed)) {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'مقدار عدد صحیح پایگاه داده خارج از محدوده مجاز ایمن (SafeInteger) است.',
      );
    }
    return parsed === 0 ? 0 : parsed;
  }
  if ('doubleValue' in value) {
    if (typeof value.doubleValue !== 'number' || !Number.isFinite(value.doubleValue)) {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'مقدار اعشاری پایگاه داده نامعتبر یا نامتناهی است.',
      );
    }
    return value.doubleValue;
  }
  if ('timestampValue' in value) {
    if (typeof value.timestampValue !== 'string') {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'مقدار برچسب زمانی پایگاه داده نامعتبر است.',
      );
    }
    return value.timestampValue;
  }
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) {
    const arr = value.arrayValue;
    if (!arr || typeof arr !== 'object') {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'مقدار آرایه پایگاه داده نامعتبر است.',
      );
    }
    if (arr.values === undefined) return [];
    if (!Array.isArray(arr.values)) {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'فهرست مقادیر آرایه پایگاه داده نامعتبر است.',
      );
    }
    return arr.values.map((entry) => decodeFirestoreValue(entry));
  }
  if ('mapValue' in value) {
    const mapVal = value.mapValue;
    if (!mapVal || typeof mapVal !== 'object') {
      throw new FirestoreRestRepositoryError(
        'INVALID_FIRESTORE_DATA',
        'مقدار آبجکت پایگاه داده نامعتبر است.',
      );
    }
    return decodeFirestoreFields(mapVal.fields ?? {});
  }
  throw new FirestoreRestRepositoryError(
    'INVALID_FIRESTORE_DATA',
    'نوع فیلد بازیابی‌شده از پایگاه داده پشتیبانی نمی‌شود.',
  );
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreRestValue>,
): Record<string, unknown> {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    throw new FirestoreRestRepositoryError(
      'INVALID_FIRESTORE_DATA',
      'ساختار فیلدهای سند پایگاه داده نامعتبر است.',
    );
  }
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(fields)) {
    out[key] = decodeFirestoreValue(val);
  }
  return out;
}

export function assertSafePathSegments(segments: readonly string[]): void {
  if (segments.length === 0 || segments.length % 2 !== 0) {
    throw new FirestoreRestRepositoryError(
      'INVALID_RESOURCE_ID',
      'مسیر سند پایگاه داده باید دارای تعداد زوج از کالکشن و شناسه معتبر باشد.',
    );
  }
  for (const segment of segments) {
    if (!isValidResourceId(segment)) {
      throw new FirestoreRestRepositoryError(
        'INVALID_RESOURCE_ID',
        `شناسه مسیر پایگاه داده معتبر نیست: ${String(segment)}`,
      );
    }
  }
}

export interface FirestoreRestClientOptions {
  projectId?: string;
  databaseId?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxTxRetries?: number;
  maxReadRetries?: number;
  readBaseDelayMs?: number;
}

export interface FirestoreTransactionContext {
  readonly transactionId: string;
  readRawDocument(segments: readonly string[]): Promise<FirestoreDocumentLookup<Record<string, unknown>>>;
}

export type TransactionStepResult<T> =
  | { action: 'COMMIT'; writes: FirestoreWriteOperation[]; result: T }
  | { action: 'ABORT'; value: T };

export interface FirestoreRestClient {
  readonly projectId: string;
  readonly databaseId: string;
  readonly docsBaseUrl: string;
  buildDocName(segments: readonly string[]): string;
  readRawDocument(
    rawToken: string,
    segments: readonly string[],
    transaction?: string,
  ): Promise<FirestoreDocumentLookup<Record<string, unknown>>>;
  beginTransaction(
    rawToken: string,
  ): Promise<
    | { status: 'STARTED'; transactionId: string }
    | { status: 'PERMISSION_DENIED' | 'UNAVAILABLE' }
  >;
  rollbackTransaction(rawToken: string, transactionId: string): Promise<void>;
  commitWrites(
    rawToken: string,
    writes: FirestoreWriteOperation[],
    transaction?: string,
  ): Promise<FirestoreCommitResult>;
  runReadWriteTransaction<T>(
    rawToken: string,
    fn: (tx: FirestoreTransactionContext) => Promise<TransactionStepResult<T>>,
    retryOptions?: { maxRetries?: number; baseDelayMs?: number },
  ): Promise<
    | { status: 'OK'; value: T }
    | { status: 'CONFLICT' | 'PERMISSION_DENIED' | 'UNAVAILABLE' }
  >;
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

export function computeBackoffWithJitterMs(
  attempt: number,
  baseMs: number,
  maxMs = 2_000,
  randomFn: () => number = Math.random,
): number {
  if (baseMs <= 0) return 0;
  const safeAttempt = Math.max(0, Math.floor(attempt));
  const exp = Math.min(maxMs, baseMs * Math.pow(2, safeAttempt));
  const factor = 0.5 + Math.max(0, Math.min(1, randomFn())) * 0.5;
  return Math.max(1, Math.round(exp * factor));
}

export function createFirestoreRestClient(
  options: FirestoreRestClientOptions = {},
): FirestoreRestClient {
  const projectId = options.projectId ?? firebaseConfig.projectId;
  const databaseId = options.databaseId ?? firebaseConfig.firestoreDatabaseId;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_FIRESTORE_REST_TIMEOUT_MS;
  const defaultMaxRetries = Math.max(1, options.maxTxRetries ?? DEFAULT_FIRESTORE_TX_MAX_RETRIES);
  const maxReadRetries = Math.max(0, options.maxReadRetries ?? 2);
  const readBaseDelayMs = Math.max(0, options.readBaseDelayMs ?? 15);

  const rawEmulatorHost =
    process.env.NODE_ENV !== 'production' ? process.env.FIRESTORE_EMULATOR_HOST?.trim() : undefined;
  const firestoreOrigin = rawEmulatorHost
    ? `http://${rawEmulatorHost.replace(/^https?:\/\//, '')}`
    : 'https://firestore.googleapis.com';

  const docsBaseUrl = `${firestoreOrigin}/v1/projects/${encodeURIComponent(
    projectId,
  )}/databases/${encodeURIComponent(databaseId)}/documents`;

  function buildDocName(segments: readonly string[]): string {
    assertSafePathSegments(segments);
    return `projects/${projectId}/databases/${databaseId}/documents/${segments.join('/')}`;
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

  async function readRawDocument(
    rawToken: string,
    segments: readonly string[],
    transaction?: string,
  ): Promise<FirestoreDocumentLookup<Record<string, unknown>>> {
    const cleanToken = rawToken.trim();
    if (!cleanToken || segments.length === 0 || segments.some((s) => !isValidResourceId(s))) {
      return { status: 'PERMISSION_DENIED' };
    }

    const encodedPath = segments.map((s) => encodeURIComponent(s)).join('/');
    const txQuery = transaction ? `?transaction=${encodeURIComponent(transaction)}` : '';
    const url = `${docsBaseUrl}/${encodedPath}${txQuery}`;
    const totalAttempts = transaction ? 1 : 1 + maxReadRetries;

    for (let attempt = 0; attempt < totalAttempts; attempt += 1) {
      try {
        const response = await timedFetch(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cleanToken}`,
            Accept: 'application/json',
          },
        });

        if (response.status === 401 || response.status === 403) {
          return { status: 'PERMISSION_DENIED' };
        }
        if (response.status === 404) {
          return { status: 'NOT_FOUND' };
        }
        if (response.status === 429 || response.status >= 500) {
          if (attempt < totalAttempts - 1) {
            await sleep(computeBackoffWithJitterMs(attempt, readBaseDelayMs));
            continue;
          }
          return { status: 'UNAVAILABLE' };
        }
        if (!response.ok) {
          return { status: 'UNAVAILABLE' };
        }

        const payload = (await response.json().catch(() => null)) as {
          fields?: Record<string, FirestoreRestValue>;
          updateTime?: string;
        } | null;

        // Fail closed on malformed/unexpected 200 payload instead of masking as NOT_FOUND
        if (!payload || !payload.fields || typeof payload.fields !== 'object' || Array.isArray(payload.fields)) {
          return { status: 'UNAVAILABLE' };
        }

        return {
          status: 'FOUND',
          data: decodeFirestoreFields(payload.fields),
          updateTime: typeof payload.updateTime === 'string' ? payload.updateTime : undefined,
        };
      } catch (err) {
        if (err instanceof FirestoreRestRepositoryError && err.code === 'INVALID_FIRESTORE_DATA') {
          return { status: 'INVALID_DATA', message: err.message };
        }
        if (attempt < totalAttempts - 1) {
          await sleep(computeBackoffWithJitterMs(attempt, readBaseDelayMs));
          continue;
        }
        return { status: 'UNAVAILABLE' };
      }
    }

    return { status: 'UNAVAILABLE' };
  }

  async function beginTransaction(
    rawToken: string,
  ): Promise<
    | { status: 'STARTED'; transactionId: string }
    | { status: 'PERMISSION_DENIED' | 'UNAVAILABLE' }
  > {
    const cleanToken = rawToken.trim();
    if (!cleanToken) {
      return { status: 'PERMISSION_DENIED' };
    }
    try {
      const response = await timedFetch(`${docsBaseUrl}:beginTransaction`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ options: { readWrite: {} } }),
      });

      if (response.status === 401 || response.status === 403) {
        return { status: 'PERMISSION_DENIED' };
      }
      if (!response.ok) {
        return { status: 'UNAVAILABLE' };
      }

      const body = (await response.json().catch(() => null)) as { transaction?: string } | null;
      if (!body?.transaction || typeof body.transaction !== 'string') {
        return { status: 'UNAVAILABLE' };
      }

      return { status: 'STARTED', transactionId: body.transaction };
    } catch {
      return { status: 'UNAVAILABLE' };
    }
  }

  async function rollbackTransaction(rawToken: string, transactionId: string): Promise<void> {
    const cleanToken = rawToken.trim();
    if (!cleanToken || !transactionId) return;
    try {
      await timedFetch(`${docsBaseUrl}:rollback`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ transaction: transactionId }),
      });
    } catch {
      // Best-effort cleanup only
    }
  }

  async function commitWrites(
    rawToken: string,
    writes: FirestoreWriteOperation[],
    transaction?: string,
  ): Promise<FirestoreCommitResult> {
    const cleanToken = rawToken.trim();
    if (!cleanToken) {
      return { status: 'PERMISSION_DENIED' };
    }

    try {
      const response = await timedFetch(`${docsBaseUrl}:commit`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cleanToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          ...(transaction ? { transaction } : {}),
          writes,
        }),
      });

      if (response.ok) {
        return { status: 'COMMITTED' };
      }
      if (response.status === 401 || response.status === 403) {
        return { status: 'PERMISSION_DENIED' };
      }
      if (response.status === 409) {
        return { status: 'CONFLICT', conflictKind: 'ABORTED' };
      }
      if (response.status === 400) {
        const errJson = (await response.json().catch(() => null)) as {
          error?: { status?: string };
        } | null;
        const errStatus = errJson?.error?.status;
        if (
          errStatus === 'ALREADY_EXISTS' ||
          errStatus === 'ABORTED' ||
          errStatus === 'FAILED_PRECONDITION'
        ) {
          return {
            status: 'CONFLICT',
            conflictKind: errStatus,
          };
        }
        return { status: 'PERMISSION_DENIED' };
      }
      return { status: 'UNAVAILABLE' };
    } catch {
      return { status: 'UNAVAILABLE' };
    }
  }

  async function runReadWriteTransaction<T>(
    rawToken: string,
    fn: (tx: FirestoreTransactionContext) => Promise<TransactionStepResult<T>>,
    retryOptions: { maxRetries?: number; baseDelayMs?: number } = {},
  ): Promise<
    | { status: 'OK'; value: T }
    | { status: 'CONFLICT' | 'PERMISSION_DENIED' | 'UNAVAILABLE' }
  > {
    const maxRetries = Math.max(1, retryOptions.maxRetries ?? defaultMaxRetries);
    const baseDelayMs = Math.max(0, retryOptions.baseDelayMs ?? 15);

    for (let attempt = 0; attempt < maxRetries; attempt += 1) {
      const begin = await beginTransaction(rawToken);
      if (begin.status !== 'STARTED') {
        return begin;
      }

      const txId = begin.transactionId;
      let step: TransactionStepResult<T>;
      try {
        step = await fn({
          transactionId: txId,
          readRawDocument: (segments) => readRawDocument(rawToken, segments, txId),
        });
      } catch (err) {
        await rollbackTransaction(rawToken, txId);
        throw err;
      }

      if (step.action === 'ABORT') {
        await rollbackTransaction(rawToken, txId);
        return { status: 'OK', value: step.value };
      }

      const commit = await commitWrites(rawToken, step.writes, txId);
      if (commit.status === 'COMMITTED') {
        return { status: 'OK', value: step.result };
      }
      if (commit.status === 'CONFLICT') {
        await rollbackTransaction(rawToken, txId);
        if (attempt < maxRetries - 1) {
          await sleep(computeBackoffWithJitterMs(attempt, baseDelayMs));
          continue;
        }
        return { status: 'CONFLICT' };
      }
      await rollbackTransaction(rawToken, txId);
      return commit;
    }

    return { status: 'CONFLICT' };
  }

  return {
    projectId,
    databaseId,
    docsBaseUrl,
    buildDocName,
    readRawDocument,
    beginTransaction,
    rollbackTransaction,
    commitWrites,
    runReadWriteTransaction,
  };
}

export interface ServerFirmScopeContext {
  firmId: string;
  firmOwnerUid: string;
  actorUid: string;
}

export function assertServerFirmScopeContext(ctx: ServerFirmScopeContext): void {
  if (
    !isValidResourceId(ctx.firmId) ||
    !isValidResourceId(ctx.firmOwnerUid) ||
    !isValidResourceId(ctx.actorUid)
  ) {
    throw new FirestoreRestRepositoryError(
      'INVALID_RESOURCE_ID',
      'اطلاعات زمینه موسسه برای دسترسی به پایگاه داده معتبر نیست.',
    );
  }
}

export function assertScopedDocumentOwnership(
  raw: Record<string, unknown>,
  firmCtx: ServerFirmScopeContext,
): void {
  assertServerFirmScopeContext(firmCtx);
  const docFirmId = typeof raw.firmId === 'string' ? raw.firmId : '';
  const docFirmOwnerUid = typeof raw.firmOwnerUid === 'string' ? raw.firmOwnerUid : '';

  if (!isValidResourceId(docFirmId) || docFirmId !== firmCtx.firmId) {
    throw new FirestoreRestRepositoryError(
      'TENANT_ISOLATION_VIOLATION',
      'شناسه موسسه سند معتبر نیست یا با موسسه مجاز درخواست مطابقت ندارد.',
    );
  }
  if (!isValidResourceId(docFirmOwnerUid) || docFirmOwnerUid !== firmCtx.firmOwnerUid) {
    throw new FirestoreRestRepositoryError(
      'TENANT_ISOLATION_VIOLATION',
      'شناسه مالک موسسه در سند وجود ندارد، معتبر نیست یا با موسسه مجاز مطابقت ندارد.',
    );
  }
}

export interface FirestoreTenantRepository {
  readScopedDoc<T>(
    rawToken: string,
    firmCtx: ServerFirmScopeContext,
    segmentsAfterFirm: readonly string[],
    schema: z.ZodType<T>,
  ): Promise<T>;
  createScopedDoc<T extends Record<string, unknown>>(
    rawToken: string,
    firmCtx: ServerFirmScopeContext,
    segmentsAfterFirm: readonly string[],
    payload: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T>;
  updateScopedDoc<T extends Record<string, unknown>>(
    rawToken: string,
    firmCtx: ServerFirmScopeContext,
    segmentsAfterFirm: readonly string[],
    patch: Record<string, unknown>,
    options: {
      allowedPatchKeys: ReadonlySet<string>;
      extraImmutableFields?: ReadonlySet<string>;
      schema: z.ZodType<T>;
    },
  ): Promise<T>;
  deleteScopedDoc(
    rawToken: string,
    firmCtx: ServerFirmScopeContext,
    segmentsAfterFirm: readonly string[],
  ): Promise<void>;
}

export function createFirestoreTenantRepository(
  client: FirestoreRestClient = createFirestoreRestClient(),
): FirestoreTenantRepository {
  function buildFirmDocSegments(
    firmCtx: ServerFirmScopeContext,
    segmentsAfterFirm: readonly string[],
  ): string[] {
    assertServerFirmScopeContext(firmCtx);
    const fullSegments = ['firms', firmCtx.firmId, ...segmentsAfterFirm];
    assertSafePathSegments(fullSegments);
    return fullSegments;
  }

  return {
    async readScopedDoc<T>(
      rawToken: string,
      firmCtx: ServerFirmScopeContext,
      segmentsAfterFirm: readonly string[],
      schema: z.ZodType<T>,
    ): Promise<T> {
      const fullSegments = buildFirmDocSegments(firmCtx, segmentsAfterFirm);
      const lookup = await client.readRawDocument(rawToken, fullSegments);
      if (lookup.status === 'NOT_FOUND') {
        throw new FirestoreRestRepositoryError('NOT_FOUND', 'سند درخواستی یافت نشد.');
      }
      if (lookup.status === 'PERMISSION_DENIED') {
        throw new FirestoreRestRepositoryError(
          'PERMISSION_DENIED',
          'دسترسی به سند درخواستی مجاز نیست.',
        );
      }
      if (lookup.status === 'UNAVAILABLE') {
        throw new FirestoreRestRepositoryError(
          'UNAVAILABLE',
          'پایگاه داده موقتاً در دسترس نیست.',
        );
      }

      if (lookup.status === 'INVALID_DATA') {
        throw new FirestoreRestRepositoryError('INVALID_FIRESTORE_DATA', lookup.message);
      }

      assertScopedDocumentOwnership(lookup.data, firmCtx);
      const parsed = schema.safeParse(lookup.data);
      if (!parsed.success) {
        throw new FirestoreRestRepositoryError(
          'VALIDATION_FAILED',
          parsed.error.issues[0]?.message ?? 'ساختار سند بازیابی‌شده معتبر نیست.',
        );
      }
      return parsed.data;
    },

    async createScopedDoc<T extends Record<string, unknown>>(
      rawToken: string,
      firmCtx: ServerFirmScopeContext,
      segmentsAfterFirm: readonly string[],
      payload: Record<string, unknown>,
      schema: z.ZodType<T>,
    ): Promise<T> {
      const fullSegments = buildFirmDocSegments(firmCtx, segmentsAfterFirm);

      if (
        payload.firmId !== undefined &&
        (typeof payload.firmId !== 'string' ||
          !isValidResourceId(payload.firmId) ||
          payload.firmId !== firmCtx.firmId)
      ) {
        throw new FirestoreRestRepositoryError(
          'TENANT_ISOLATION_VIOLATION',
          'شناسه موسسه در داده ارسالی معتبر نیست یا با زمینه مجاز مطابقت ندارد.',
        );
      }
      if (
        payload.firmOwnerUid !== undefined &&
        (typeof payload.firmOwnerUid !== 'string' ||
          !isValidResourceId(payload.firmOwnerUid) ||
          payload.firmOwnerUid !== firmCtx.firmOwnerUid)
      ) {
        throw new FirestoreRestRepositoryError(
          'TENANT_ISOLATION_VIOLATION',
          'شناسه مالک موسسه در داده ارسالی معتبر نیست یا با زمینه مجاز مطابقت ندارد.',
        );
      }

      const candidate = {
        ...payload,
        firmId: firmCtx.firmId,
        firmOwnerUid: firmCtx.firmOwnerUid,
        createdByUid: firmCtx.actorUid,
      };
      const parsed = schema.safeParse(candidate);
      if (!parsed.success) {
        throw new FirestoreRestRepositoryError(
          'VALIDATION_FAILED',
          parsed.error.issues[0]?.message ?? 'داده‌های ایجاد سند معتبر نیست.',
        );
      }

      const cleanData = parsed.data;
      const fields = encodeFirestoreFields(cleanData);
      const commit = await client.commitWrites(rawToken, [
        {
          update: {
            name: client.buildDocName(fullSegments),
            fields,
          },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
          currentDocument: { exists: false },
        },
      ]);

      if (commit.status === 'CONFLICT') {
        throw new FirestoreRestRepositoryError('CONFLICT', 'سند با این شناسه قبلاً ثبت شده است.');
      }
      if (commit.status === 'PERMISSION_DENIED') {
        throw new FirestoreRestRepositoryError(
          'PERMISSION_DENIED',
          'مجوز ایجاد سند در این مسیر وجود ندارد.',
        );
      }
      if (commit.status === 'UNAVAILABLE') {
        throw new FirestoreRestRepositoryError(
          'UNAVAILABLE',
          'ثبت سند به دلیل در دسترس نبودن پایگاه داده متوقف شد.',
        );
      }

      return cleanData;
    },

    async updateScopedDoc<T extends Record<string, unknown>>(
      rawToken: string,
      firmCtx: ServerFirmScopeContext,
      segmentsAfterFirm: readonly string[],
      patch: Record<string, unknown>,
      options: {
        allowedPatchKeys: ReadonlySet<string>;
        extraImmutableFields?: ReadonlySet<string>;
        schema: z.ZodType<T>;
      },
    ): Promise<T> {
      const fullSegments = buildFirmDocSegments(firmCtx, segmentsAfterFirm);
      const keys = Object.keys(patch).filter((k) => patch[k] !== undefined);
      if (keys.length === 0) {
        throw new FirestoreRestRepositoryError(
          'VALIDATION_FAILED',
          'هیچ فیلد معتبری برای به‌روزرسانی ارسال نشده است.',
        );
      }

      for (const key of keys) {
        if (
          SERVER_IMMUTABLE_CORE_FIELDS.has(key) ||
          options.extraImmutableFields?.has(key)
        ) {
          throw new FirestoreRestRepositoryError(
            'IMMUTABLE_FIELD_MUTATION',
            `تغییر فیلد محافظت‌شده «${key}» مجاز نیست.`,
          );
        }
        if (!options.allowedPatchKeys.has(key)) {
          throw new FirestoreRestRepositoryError(
            'UNKNOWN_FIELDS',
            `فیلد «${key}» در الگوی مجاز به‌روزرسانی تعریف نشده است.`,
          );
        }
      }

      let updatedDoc: T | null = null;
      const txRes = await client.runReadWriteTransaction(rawToken, async (tx) => {
        const lookup = await tx.readRawDocument(fullSegments);
        if (lookup.status === 'NOT_FOUND') {
          throw new FirestoreRestRepositoryError('NOT_FOUND', 'سند موردنظر برای ویرایش یافت نشد.');
        }
        if (lookup.status === 'PERMISSION_DENIED') {
          throw new FirestoreRestRepositoryError(
            'PERMISSION_DENIED',
            'دسترسی به سند موردنظر مجاز نیست.',
          );
        }
        if (lookup.status === 'UNAVAILABLE') {
          throw new FirestoreRestRepositoryError(
            'UNAVAILABLE',
            'پایگاه داده موقتاً در دسترس نیست.',
          );
        }

        if (lookup.status === 'INVALID_DATA') {
          throw new FirestoreRestRepositoryError('INVALID_FIRESTORE_DATA', lookup.message);
        }

        assertScopedDocumentOwnership(lookup.data, firmCtx);

        const cleanPatch: Record<string, unknown> = {};
        for (const k of keys) {
          cleanPatch[k] = patch[k];
        }
        const merged = {
          ...lookup.data,
          ...cleanPatch,
        };
        const parsed = options.schema.safeParse(merged);
        if (!parsed.success) {
          throw new FirestoreRestRepositoryError(
            'VALIDATION_FAILED',
            parsed.error.issues[0]?.message ?? 'مقادیر ویرایش سند معتبر نیست.',
          );
        }

        updatedDoc = parsed.data;
        const fields = encodeFirestoreFields(cleanPatch);
        const fieldPaths = [...Object.keys(fields), 'updatedAt'];

        return {
          action: 'COMMIT',
          result: parsed.data,
          writes: [
            {
              update: {
                name: client.buildDocName(fullSegments),
                fields,
              },
              updateMask: { fieldPaths },
              updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
              currentDocument: lookup.updateTime
                ? { updateTime: lookup.updateTime }
                : { exists: true },
            },
          ],
        };
      });

      if (txRes.status === 'OK' && updatedDoc) {
        return updatedDoc;
      }
      if (txRes.status === 'CONFLICT') {
        throw new FirestoreRestRepositoryError(
          'CONFLICT',
          'تداخل هم‌زمان هنگام ویرایش سند رخ داد. لطفاً دوباره تلاش کنید.',
        );
      }
      if (txRes.status === 'PERMISSION_DENIED') {
        throw new FirestoreRestRepositoryError(
          'PERMISSION_DENIED',
          'مجوز ویرایش این سند وجود ندارد.',
        );
      }
      throw new FirestoreRestRepositoryError(
        'UNAVAILABLE',
        'پایگاه داده هنگام به‌روزرسانی سند در دسترس نبود.',
      );
    },

    async deleteScopedDoc(
      rawToken: string,
      firmCtx: ServerFirmScopeContext,
      segmentsAfterFirm: readonly string[],
    ): Promise<void> {
      const fullSegments = buildFirmDocSegments(firmCtx, segmentsAfterFirm);
      const txRes = await client.runReadWriteTransaction(rawToken, async (tx) => {
        const lookup = await tx.readRawDocument(fullSegments);
        if (lookup.status === 'NOT_FOUND') {
          throw new FirestoreRestRepositoryError('NOT_FOUND', 'سند موردنظر برای حذف یافت نشد.');
        }
        if (lookup.status === 'PERMISSION_DENIED') {
          throw new FirestoreRestRepositoryError(
            'PERMISSION_DENIED',
            'دسترسی به سند برای حذف مجاز نیست.',
          );
        }
        if (lookup.status === 'UNAVAILABLE') {
          throw new FirestoreRestRepositoryError(
            'UNAVAILABLE',
            'پایگاه داده موقتاً در دسترس نیست.',
          );
        }
        if (lookup.status === 'INVALID_DATA') {
          throw new FirestoreRestRepositoryError('INVALID_FIRESTORE_DATA', lookup.message);
        }

        assertScopedDocumentOwnership(lookup.data, firmCtx);

        return {
          action: 'COMMIT',
          result: undefined,
          writes: [
            {
              delete: client.buildDocName(fullSegments),
              currentDocument: lookup.updateTime
                ? { updateTime: lookup.updateTime }
                : { exists: true },
            },
          ],
        };
      });

      if (txRes.status === 'OK') {
        return;
      }
      if (txRes.status === 'CONFLICT') {
        throw new FirestoreRestRepositoryError(
          'CONFLICT',
          'تداخل هم‌زمان هنگام حذف سند رخ داد.',
        );
      }
      if (txRes.status === 'PERMISSION_DENIED') {
        throw new FirestoreRestRepositoryError(
          'PERMISSION_DENIED',
          'مجوز حذف این سند وجود ندارد.',
        );
      }
      throw new FirestoreRestRepositoryError(
        'UNAVAILABLE',
        'پایگاه داده هنگام حذف سند در دسترس نبود.',
      );
    },
  };
}
