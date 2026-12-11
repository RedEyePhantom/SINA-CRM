import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
} from 'firebase/firestore';
import { z } from 'zod';
import { db } from './firebase.ts';
import { handleFirestoreError, OperationType } from './firestoreErrors.ts';

export const SAFE_RESOURCE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
export const DEFAULT_FIRM_QUERY_LIMIT = 200;
export const MAX_FIRM_QUERY_LIMIT = 500;

export const IMMUTABLE_CORE_FIELDS = new Set<string>([
  'uid',
  'firmId',
  'firmOwnerUid',
  'ownerUid',
  'createdAt',
  'createdByUid',
  'createdByName',
]);

export type ClientRepositoryErrorCode =
  | 'INVALID_RESOURCE_ID'
  | 'INVALID_FIRM_CONTEXT'
  | 'TENANT_ISOLATION_VIOLATION'
  | 'IMMUTABLE_FIELD_MUTATION'
  | 'UNKNOWN_FIELDS'
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'INVALID_STATE_TRANSITION'
  | 'CONFLICT'
  | 'DATABASE_UNAVAILABLE';

export class ClientRepositoryError extends Error {
  public readonly code: ClientRepositoryErrorCode;

  constructor(code: ClientRepositoryErrorCode, message: string) {
    super(message);
    this.name = 'ClientRepositoryError';
    this.code = code;
  }
}

export interface FirmScopeContext {
  firmId: string;
  ownerUid: string;
  actorUid?: string;
}

export interface FirestoreDocSnapshot<T = Record<string, unknown>> {
  exists: boolean;
  data?: T;
  path: string;
}

export interface FirestoreTxHandle {
  get<T = Record<string, unknown>>(
    segments: readonly string[],
  ): Promise<FirestoreDocSnapshot<T>>;
  set(segments: readonly string[], data: Record<string, unknown>): void;
  update(segments: readonly string[], data: Record<string, unknown>): void;
  delete(segments: readonly string[]): void;
}

export type FirestoreBatchOp =
  | { type: 'set'; segments: readonly string[]; data: Record<string, unknown> }
  | { type: 'update'; segments: readonly string[]; data: Record<string, unknown> }
  | { type: 'delete'; segments: readonly string[] };

export interface FirestoreQueryFilter {
  field: string;
  op: '==' | 'array-contains' | 'in';
  value: unknown;
}

export interface FirestoreDataAdapter {
  serverTimestamp(): unknown;
  docPath(segments: readonly string[]): string;
  getDoc<T = Record<string, unknown>>(
    segments: readonly string[],
  ): Promise<FirestoreDocSnapshot<T>>;
  setDoc(
    segments: readonly string[],
    data: Record<string, unknown>,
    options?: { merge?: boolean },
  ): Promise<void>;
  updateDoc(segments: readonly string[], data: Record<string, unknown>): Promise<void>;
  deleteDoc(segments: readonly string[]): Promise<void>;
  queryDocs<T = Record<string, unknown>>(
    collectionSegments: readonly string[],
    filters: readonly FirestoreQueryFilter[],
    maxLimit: number,
  ): Promise<Array<{ id: string; data: T }>>;
  runTransaction<T>(fn: (tx: FirestoreTxHandle) => Promise<T>): Promise<T>;
  commitBatch(ops: readonly FirestoreBatchOp[]): Promise<void>;
}

export function isValidClientResourceId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_RESOURCE_ID_RE.test(value);
}

export function assertValidResourceId(value: unknown, label = 'شناسه رکورد'): string {
  if (!isValidClientResourceId(value)) {
    throw new ClientRepositoryError(
      'INVALID_RESOURCE_ID',
      `${label} معتبر نیست یا فرمت مجاز ندارد.`,
    );
  }
  return value;
}

export function assertSafeDocumentSegments(segments: readonly string[]): void {
  if (segments.length === 0 || segments.length % 2 !== 0) {
    throw new ClientRepositoryError(
      'INVALID_RESOURCE_ID',
      'مسیر سند باید دارای تعداد زوج از کالکشن و شناسه معتبر باشد.',
    );
  }
  for (const seg of segments) {
    assertValidResourceId(seg, 'بخش مسیر سند');
  }
}

export function assertSafeCollectionSegments(segments: readonly string[]): void {
  if (segments.length === 0 || segments.length % 2 !== 1) {
    throw new ClientRepositoryError(
      'INVALID_RESOURCE_ID',
      'مسیر کالکشن باید دارای تعداد فرد از بخش‌های معتبر باشد.',
    );
  }
  for (const seg of segments) {
    assertValidResourceId(seg, 'بخش مسیر کالکشن');
  }
}

export function assertFirmScopeContext(ctx: FirmScopeContext): void {
  if (!ctx || !isValidClientResourceId(ctx.firmId) || !isValidClientResourceId(ctx.ownerUid)) {
    throw new ClientRepositoryError(
      'INVALID_FIRM_CONTEXT',
      'اطلاعات موسسه فعال برای عملیات پایگاه داده معتبر نیست.',
    );
  }
  if (ctx.actorUid !== undefined && !isValidClientResourceId(ctx.actorUid)) {
    throw new ClientRepositoryError(
      'INVALID_FIRM_CONTEXT',
      'شناسه کاربر اقدام‌کننده معتبر نیست.',
    );
  }
}

export function assertDocBelongsToFirm(
  raw: object,
  firmCtx: FirmScopeContext,
  path: string,
): void {
  assertFirmScopeContext(firmCtx);
  const rec = raw as Record<string, unknown>;
  const docFirmId = typeof rec.firmId === 'string' ? rec.firmId : '';
  const docOwnerUid = typeof rec.firmOwnerUid === 'string' ? rec.firmOwnerUid : '';

  if (!isValidClientResourceId(docFirmId) || docFirmId !== firmCtx.firmId) {
    throw new ClientRepositoryError(
      'TENANT_ISOLATION_VIOLATION',
      `تعارض جداسازی مستاجر در مسیر ${path}: شناسه موسسه سند معتبر نیست یا با موسسه فعال مطابقت ندارد.`,
    );
  }
  if (!isValidClientResourceId(docOwnerUid) || docOwnerUid !== firmCtx.ownerUid) {
    throw new ClientRepositoryError(
      'TENANT_ISOLATION_VIOLATION',
      `تعارض مالکیت موسسه در مسیر ${path}: شناسه مالک موسسه سند معتبر نیست یا مطابقت ندارد.`,
    );
  }
}

export function stripUndefinedFields<T extends object>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      cleaned[key] = val.filter((item) => item !== undefined);
    } else if (
      val !== null &&
      typeof val === 'object' &&
      Object.getPrototypeOf(val) === Object.prototype
    ) {
      cleaned[key] = stripUndefinedFields(val as Record<string, unknown>);
    } else {
      cleaned[key] = val;
    }
  }
  return cleaned as T;
}

export function sanitizeAndValidatePartialPatch(
  rawPatch: Record<string, unknown>,
  options: {
    allowedKeys: ReadonlySet<string>;
    extraImmutableFields?: ReadonlySet<string>;
  },
): Record<string, unknown> {
  const cleaned: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(rawPatch)) {
    if (value === undefined) continue;
    if (
      IMMUTABLE_CORE_FIELDS.has(key) ||
      options.extraImmutableFields?.has(key)
    ) {
      throw new ClientRepositoryError(
        'IMMUTABLE_FIELD_MUTATION',
        `تغییر فیلد محافظت‌شده «${key}» در به‌روزرسانی مجاز نیست.`,
      );
    }
    if (!options.allowedKeys.has(key)) {
      throw new ClientRepositoryError(
        'UNKNOWN_FIELDS',
        `فیلد «${key}» در الگوی مجاز به‌روزرسانی تعریف نشده است.`,
      );
    }
    cleaned[key] =
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.getPrototypeOf(value) === Object.prototype
        ? stripUndefinedFields(value as Record<string, unknown>)
        : value;
  }

  if (Object.keys(cleaned).length === 0) {
    throw new ClientRepositoryError(
      'VALIDATION_FAILED',
      'هیچ فیلد معتبری برای به‌روزرسانی ارسال نشده است.',
    );
  }

  return cleaned;
}

function buildFirebaseDocRef(segments: readonly string[]) {
  assertSafeDocumentSegments(segments);
  const [first, ...rest] = segments;
  return doc(db, first, ...rest);
}

function buildFirebaseCollectionRef(segments: readonly string[]) {
  assertSafeCollectionSegments(segments);
  const [first, ...rest] = segments;
  return collection(db, first, ...rest);
}

export const firebaseFirestoreAdapter: FirestoreDataAdapter = {
  serverTimestamp: () => serverTimestamp(),
  docPath: (segments) => {
    assertSafeDocumentSegments(segments);
    return segments.join('/');
  },
  async getDoc<T = Record<string, unknown>>(
    segments: readonly string[],
  ): Promise<FirestoreDocSnapshot<T>> {
    const ref = buildFirebaseDocRef(segments);
    const snap = await getDoc(ref);
    return {
      exists: snap.exists(),
      data: snap.exists() ? (snap.data() as T) : undefined,
      path: segments.join('/'),
    };
  },
  async setDoc(segments, data, options) {
    const ref = buildFirebaseDocRef(segments);
    const clean = stripUndefinedFields(data) as DocumentData;
    await setDoc(ref, clean, options ?? {});
  },
  async updateDoc(segments, data) {
    const ref = buildFirebaseDocRef(segments);
    const clean = stripUndefinedFields(data) as DocumentData;
    await updateDoc(ref, clean);
  },
  async deleteDoc(segments) {
    const ref = buildFirebaseDocRef(segments);
    await deleteDoc(ref);
  },
  async queryDocs<T = Record<string, unknown>>(
    collectionSegments: readonly string[],
    filters: readonly FirestoreQueryFilter[],
    maxLimit: number,
  ) {
    const ref = buildFirebaseCollectionRef(collectionSegments);
    const safeLimit = Math.min(Math.max(1, Math.floor(maxLimit)), MAX_FIRM_QUERY_LIMIT);
    const constraints: QueryConstraint[] = filters.map((f) => where(f.field, f.op, f.value));
    constraints.push(limit(safeLimit));
    const snap = await getDocs(query(ref, ...constraints));
    return snap.docs.map((d) => ({
      id: d.id,
      data: d.data() as T,
    }));
  },
  async runTransaction<T>(fn: (tx: FirestoreTxHandle) => Promise<T>): Promise<T> {
    return runTransaction(db, async (firestoreTx) => {
      const handle: FirestoreTxHandle = {
        async get<D = Record<string, unknown>>(segments: readonly string[]) {
          const ref = buildFirebaseDocRef(segments);
          const snap = await firestoreTx.get(ref);
          return {
            exists: snap.exists(),
            data: snap.exists() ? (snap.data() as D) : undefined,
            path: segments.join('/'),
          };
        },
        set(segments, data) {
          const ref = buildFirebaseDocRef(segments);
          firestoreTx.set(ref, stripUndefinedFields(data) as DocumentData);
        },
        update(segments, data) {
          const ref = buildFirebaseDocRef(segments);
          firestoreTx.update(ref, stripUndefinedFields(data) as DocumentData);
        },
        delete(segments) {
          const ref = buildFirebaseDocRef(segments);
          firestoreTx.delete(ref);
        },
      };
      return fn(handle);
    });
  },
  async commitBatch(ops) {
    if (ops.length === 0) return;
    const batch = writeBatch(db);
    for (const op of ops) {
      const ref = buildFirebaseDocRef(op.segments);
      if (op.type === 'set') {
        batch.set(ref, stripUndefinedFields(op.data) as DocumentData);
      } else if (op.type === 'update') {
        batch.update(ref, stripUndefinedFields(op.data) as DocumentData);
      } else {
        batch.delete(ref);
      }
    }
    await batch.commit();
  },
};

export interface FirmRepository {
  readonly adapter: FirestoreDataAdapter;
  getFirmDoc<T extends object>(
    firmCtx: FirmScopeContext,
    segmentsAfterFirm: readonly string[],
    schema?: z.ZodType<T>,
  ): Promise<T>;
  createFirmDoc<T extends object>(
    firmCtx: FirmScopeContext,
    segmentsAfterFirm: readonly string[],
    payload: T,
    options?: {
      schema?: z.ZodType<T>;
      extraFields?: Record<string, unknown>;
    },
  ): Promise<void>;
  updateFirmDoc(
    firmCtx: FirmScopeContext,
    segmentsAfterFirm: readonly string[],
    patch: Record<string, unknown>,
    options: {
      allowedKeys: ReadonlySet<string>;
      extraImmutableFields?: ReadonlySet<string>;
    },
  ): Promise<Record<string, unknown>>;
  deleteFirmDoc(
    firmCtx: FirmScopeContext,
    segmentsAfterFirm: readonly string[],
  ): Promise<void>;
  queryFirmDocs<T extends object>(
    firmCtx: FirmScopeContext,
    collectionSegmentsAfterFirm: readonly string[],
    filters?: readonly FirestoreQueryFilter[],
    maxLimit?: number,
  ): Promise<Array<{ id: string; data: T }>>;
  runFirmTransaction<T>(
    firmCtx: FirmScopeContext,
    fn: (tx: FirmTxHelper) => Promise<T>,
    operationPath?: string,
  ): Promise<T>;
}

export interface FirmTxHelper {
  getScoped<T extends object>(
    segmentsAfterFirm: readonly string[],
  ): Promise<T>;
  getOptionalScoped<T extends object>(
    segmentsAfterFirm: readonly string[],
  ): Promise<T | null>;
  setScoped(
    segmentsAfterFirm: readonly string[],
    data: Record<string, unknown>,
  ): void;
  updateScoped(
    segmentsAfterFirm: readonly string[],
    patch: Record<string, unknown>,
    options: {
      allowedKeys: ReadonlySet<string>;
      extraImmutableFields?: ReadonlySet<string>;
      allowStateFields?: boolean;
      omitUpdatedAt?: boolean;
    },
  ): void;
  deleteScoped(segmentsAfterFirm: readonly string[]): void;
  raw: FirestoreTxHandle;
}

export function createFirmRepository(
  adapter: FirestoreDataAdapter = firebaseFirestoreAdapter,
  options: { throwRawDomainErrors?: boolean } = {},
): FirmRepository {
  function fullDocSegments(
    firmCtx: FirmScopeContext,
    segmentsAfterFirm: readonly string[],
  ): string[] {
    assertFirmScopeContext(firmCtx);
    const full = ['firms', firmCtx.firmId, ...segmentsAfterFirm];
    assertSafeDocumentSegments(full);
    return full;
  }

  function fullCollectionSegments(
    firmCtx: FirmScopeContext,
    segmentsAfterFirm: readonly string[],
  ): string[] {
    assertFirmScopeContext(firmCtx);
    const full = ['firms', firmCtx.firmId, ...segmentsAfterFirm];
    assertSafeCollectionSegments(full);
    return full;
  }

  function wrapError(err: unknown, op: OperationType, path: string): never {
    if (err instanceof ClientRepositoryError) {
      throw err;
    }
    if (options.throwRawDomainErrors) {
      if (err instanceof Error) {
        throw err;
      }
      throw new ClientRepositoryError('DATABASE_UNAVAILABLE', String(err));
    }
    handleFirestoreError(err, op, path);
  }

  return {
    adapter,

    async getFirmDoc<T extends object>(
      firmCtx: FirmScopeContext,
      segmentsAfterFirm: readonly string[],
      schema?: z.ZodType<T>,
    ): Promise<T> {
      const full = fullDocSegments(firmCtx, segmentsAfterFirm);
      const path = adapter.docPath(full);
      try {
        const snap = await adapter.getDoc<T>(full);
        if (!snap.exists || !snap.data) {
          throw new ClientRepositoryError('NOT_FOUND', `سند در مسیر ${path} یافت نشد.`);
        }
        assertDocBelongsToFirm(snap.data, firmCtx, path);
        if (schema) {
          const parsed = schema.safeParse(snap.data);
          if (!parsed.success) {
            throw new ClientRepositoryError(
              'VALIDATION_FAILED',
              parsed.error.issues[0]?.message ?? 'ساختار سند بازیابی‌شده معتبر نیست.',
            );
          }
          return parsed.data;
        }
        return snap.data;
      } catch (err) {
        wrapError(err, OperationType.GET, path);
      }
    },

    async createFirmDoc<T extends object>(
      firmCtx: FirmScopeContext,
      segmentsAfterFirm: readonly string[],
      payload: T,
      createOptions?: {
        schema?: z.ZodType<T>;
        extraFields?: Record<string, unknown>;
      },
    ): Promise<void> {
      const full = fullDocSegments(firmCtx, segmentsAfterFirm);
      const path = adapter.docPath(full);
      try {
        const rawRec = payload as Record<string, unknown>;
        const extraRec = createOptions?.extraFields;
        const validateOptionalOwnershipInput = (source: Record<string, unknown> | undefined) => {
          if (!source) return;
          if (
            source.firmId !== undefined &&
            (typeof source.firmId !== 'string' ||
              !isValidClientResourceId(source.firmId) ||
              source.firmId !== firmCtx.firmId)
          ) {
            throw new ClientRepositoryError(
              'TENANT_ISOLATION_VIOLATION',
              'شناسه موسسه در داده ایجاد معتبر نیست یا با موسسه فعال مطابقت ندارد.',
            );
          }
          if (
            source.firmOwnerUid !== undefined &&
            (typeof source.firmOwnerUid !== 'string' ||
              !isValidClientResourceId(source.firmOwnerUid) ||
              source.firmOwnerUid !== firmCtx.ownerUid)
          ) {
            throw new ClientRepositoryError(
              'TENANT_ISOLATION_VIOLATION',
              'شناسه مالک موسسه در داده ایجاد معتبر نیست یا با موسسه فعال مطابقت ندارد.',
            );
          }
        };
        validateOptionalOwnershipInput(rawRec);
        validateOptionalOwnershipInput(extraRec);

        let validatedPayload: Record<string, unknown> = rawRec;
        if (createOptions?.schema) {
          const parsed = createOptions.schema.safeParse(payload);
          if (!parsed.success) {
            throw new ClientRepositoryError(
              'VALIDATION_FAILED',
              parsed.error.issues[0]?.message ?? 'داده‌های ثبت سند معتبر نیست.',
            );
          }
          validatedPayload = parsed.data as Record<string, unknown>;
        }

        const docData = stripUndefinedFields({
          ...validatedPayload,
          ...(createOptions?.extraFields ?? {}),
          firmId: firmCtx.firmId,
          firmOwnerUid: firmCtx.ownerUid,
          ...(firmCtx.actorUid && validatedPayload.createdByUid === undefined
            ? { createdByUid: firmCtx.actorUid }
            : {}),
          createdAt: validatedPayload.createdAt ?? adapter.serverTimestamp(),
        });

        await adapter.runTransaction(async (tx) => {
          const existing = await tx.get(full);
          if (existing.exists) {
            throw new ClientRepositoryError(
              'ALREADY_EXISTS',
              `سند در مسیر ${path} قبلاً ایجاد شده است.`,
            );
          }
          tx.set(full, docData);
        });
      } catch (err) {
        wrapError(err, OperationType.CREATE, path);
      }
    },

    async updateFirmDoc(
      firmCtx: FirmScopeContext,
      segmentsAfterFirm: readonly string[],
      patch: Record<string, unknown>,
      updateOptions: {
        allowedKeys: ReadonlySet<string>;
        extraImmutableFields?: ReadonlySet<string>;
      },
    ): Promise<Record<string, unknown>> {
      const full = fullDocSegments(firmCtx, segmentsAfterFirm);
      const path = adapter.docPath(full);
      try {
        const cleanPatch = sanitizeAndValidatePartialPatch(patch, updateOptions);
        const withTimestamp = {
          ...cleanPatch,
          updatedAt: adapter.serverTimestamp(),
        };

        await adapter.runTransaction(async (tx) => {
          const snap = await tx.get<Record<string, unknown>>(full);
          if (!snap.exists || !snap.data) {
            throw new ClientRepositoryError(
              'NOT_FOUND',
              `سند موردنظر برای به‌روزرسانی در ${path} یافت نشد.`,
            );
          }
          assertDocBelongsToFirm(snap.data, firmCtx, path);
          tx.update(full, withTimestamp);
        });

        return cleanPatch;
      } catch (err) {
        wrapError(err, OperationType.UPDATE, path);
      }
    },

    async deleteFirmDoc(
      firmCtx: FirmScopeContext,
      segmentsAfterFirm: readonly string[],
    ): Promise<void> {
      const full = fullDocSegments(firmCtx, segmentsAfterFirm);
      const path = adapter.docPath(full);
      try {
        await adapter.runTransaction(async (tx) => {
          const snap = await tx.get<Record<string, unknown>>(full);
          if (!snap.exists || !snap.data) {
            throw new ClientRepositoryError(
              'NOT_FOUND',
              `سند موردنظر برای حذف در ${path} یافت نشد.`,
            );
          }
          assertDocBelongsToFirm(snap.data, firmCtx, path);
          tx.delete(full);
        });
      } catch (err) {
        wrapError(err, OperationType.DELETE, path);
      }
    },

    async queryFirmDocs<T extends object>(
      firmCtx: FirmScopeContext,
      collectionSegmentsAfterFirm: readonly string[],
      filters: readonly FirestoreQueryFilter[] = [],
      maxLimit = DEFAULT_FIRM_QUERY_LIMIT,
    ): Promise<Array<{ id: string; data: T }>> {
      const full = fullCollectionSegments(firmCtx, collectionSegmentsAfterFirm);
      const path = full.join('/');
      try {
        if (!Number.isFinite(maxLimit) || maxLimit < 1 || maxLimit > MAX_FIRM_QUERY_LIMIT) {
          throw new ClientRepositoryError(
            'VALIDATION_FAILED',
            `محدودیت تعداد رکورد کوئری باید بین ۱ تا ${MAX_FIRM_QUERY_LIMIT} باشد.`,
          );
        }
        const effectiveFilters = [...filters];
        const hasFirmFilter = effectiveFilters.some(
          (f) => f.field === 'firmId' || f.field === 'firmOwnerUid' || f.field === 'staffAccessUids',
        );
        if (!hasFirmFilter) {
          effectiveFilters.push({ field: 'firmId', op: '==', value: firmCtx.firmId });
        }
        const docs = await adapter.queryDocs<T>(full, effectiveFilters, maxLimit);
        for (const entry of docs) {
          assertDocBelongsToFirm(entry.data, firmCtx, `${path}/${entry.id}`);
        }
        return docs;
      } catch (err) {
        wrapError(err, OperationType.LIST, path);
      }
    },

    async runFirmTransaction<T>(
      firmCtx: FirmScopeContext,
      fn: (tx: FirmTxHelper) => Promise<T>,
      operationPath = `firms/${firmCtx.firmId}`,
    ): Promise<T> {
      assertFirmScopeContext(firmCtx);
      try {
        return await adapter.runTransaction(async (rawTx) => {
          const helper: FirmTxHelper = {
            raw: rawTx,
            async getScoped<D extends object>(
              segmentsAfterFirm: readonly string[],
            ): Promise<D> {
              const full = fullDocSegments(firmCtx, segmentsAfterFirm);
              const docPath = adapter.docPath(full);
              const snap = await rawTx.get<D>(full);
              if (!snap.exists || !snap.data) {
                throw new ClientRepositoryError('NOT_FOUND', `سند در مسیر ${docPath} یافت نشد.`);
              }
              assertDocBelongsToFirm(snap.data, firmCtx, docPath);
              return snap.data;
            },
            async getOptionalScoped<D extends object>(
              segmentsAfterFirm: readonly string[],
            ): Promise<D | null> {
              const full = fullDocSegments(firmCtx, segmentsAfterFirm);
              const docPath = adapter.docPath(full);
              const snap = await rawTx.get<D>(full);
              if (!snap.exists || !snap.data) {
                return null;
              }
              assertDocBelongsToFirm(snap.data, firmCtx, docPath);
              return snap.data;
            },
            setScoped(segmentsAfterFirm, data) {
              const full = fullDocSegments(firmCtx, segmentsAfterFirm);
              if (
                data.firmId !== undefined &&
                (typeof data.firmId !== 'string' ||
                  !isValidClientResourceId(data.firmId) ||
                  data.firmId !== firmCtx.firmId)
              ) {
                throw new ClientRepositoryError(
                  'TENANT_ISOLATION_VIOLATION',
                  'شناسه موسسه در عملیات تراکنش معتبر نیست یا مطابقت ندارد.',
                );
              }
              if (
                data.firmOwnerUid !== undefined &&
                (typeof data.firmOwnerUid !== 'string' ||
                  !isValidClientResourceId(data.firmOwnerUid) ||
                  data.firmOwnerUid !== firmCtx.ownerUid)
              ) {
                throw new ClientRepositoryError(
                  'TENANT_ISOLATION_VIOLATION',
                  'شناسه مالک موسسه در عملیات تراکنش معتبر نیست یا مطابقت ندارد.',
                );
              }
              rawTx.set(
                full,
                stripUndefinedFields({
                  ...data,
                  firmId: firmCtx.firmId,
                  firmOwnerUid: firmCtx.ownerUid,
                }),
              );
            },
            updateScoped(segmentsAfterFirm, patch, updateOpts) {
              const full = fullDocSegments(firmCtx, segmentsAfterFirm);
              const clean = sanitizeAndValidatePartialPatch(patch, updateOpts);
              rawTx.update(
                full,
                updateOpts.omitUpdatedAt
                  ? clean
                  : {
                      ...clean,
                      updatedAt: adapter.serverTimestamp(),
                    },
              );
            },
            deleteScoped(segmentsAfterFirm) {
              const full = fullDocSegments(firmCtx, segmentsAfterFirm);
              rawTx.delete(full);
            },
          };
          return fn(helper);
        });
      } catch (err) {
        wrapError(err, OperationType.WRITE, operationPath);
      }
    },
  };
}

export const defaultFirmRepository: FirmRepository = createFirmRepository(
  firebaseFirestoreAdapter,
);
