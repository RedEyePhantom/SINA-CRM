import {
  ClientRepositoryError,
  MAX_FIRM_QUERY_LIMIT,
  assertSafeCollectionSegments,
  assertSafeDocumentSegments,
  type FirestoreBatchOp,
  type FirestoreDataAdapter,
  type FirestoreDocSnapshot,
  type FirestoreQueryFilter,
  type FirestoreTxHandle,
} from '../../src/client/lib/firestoreRepository.ts';

export interface SimulatedTimestamp {
  seconds: number;
  nanoseconds: number;
  toDate: () => Date;
  toMillis: () => number;
}

class RetryableConflictError extends Error {
  constructor(message = 'Aborted due to concurrent transaction conflict') {
    super(message);
    this.name = 'FirebaseError';
  }
}

export function createSimulatedTimestamp(ms = Date.now()): SimulatedTimestamp {
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  return {
    seconds: Math.floor(safeMs / 1000),
    nanoseconds: (safeMs % 1000) * 1_000_000,
    toDate: () => new Date(safeMs),
    toMillis: () => safeMs,
  };
}

function isSimulatedTimestamp(val: unknown): val is SimulatedTimestamp {
  return (
    val !== null &&
    typeof val === 'object' &&
    typeof (val as SimulatedTimestamp).toMillis === 'function' &&
    typeof (val as SimulatedTimestamp).toDate === 'function'
  );
}

function cloneValue<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return new Date(value.getTime()) as unknown as T;
  }
  if (isSimulatedTimestamp(value)) {
    return createSimulatedTimestamp(value.toMillis()) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as unknown as T;
  }
  const copy: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (entry !== undefined) {
      copy[key] = cloneValue(entry);
    }
  }
  return copy as T;
}

function resolveFieldPath(record: Record<string, unknown>, fieldPath: string): unknown {
  const parts = fieldPath.split('.');
  let cur: unknown = record;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') {
      return undefined;
    }
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function matchesFilter(record: Record<string, unknown>, filter: FirestoreQueryFilter): boolean {
  const val = resolveFieldPath(record, filter.field);
  if (filter.op === '==') {
    return val === filter.value;
  }
  if (filter.op === 'array-contains') {
    return Array.isArray(val) && val.includes(filter.value);
  }
  if (filter.op === 'in') {
    return Array.isArray(filter.value) && filter.value.includes(val);
  }
  return false;
}

export interface SimulatedAdapterStats {
  transactionsStarted: number;
  transactionAttempts: number;
  transactionRetries: number;
  transactionCommits: number;
  transactionRollbacks: number;
}

export class SimulatedFirestoreAdapter implements FirestoreDataAdapter {
  private readonly docs = new Map<string, Record<string, unknown>>();
  private readonly versions = new Map<string, number>();
  private clockMs = 1_770_000_000_000;
  private unavailable = false;
  private injectedConflictsRemaining = 0;
  private failCommitWith: Error | null = null;
  private readonly stats: SimulatedAdapterStats = {
    transactionsStarted: 0,
    transactionAttempts: 0,
    transactionRetries: 0,
    transactionCommits: 0,
    transactionRollbacks: 0,
  };

  public serverTimestamp(): SimulatedTimestamp {
    this.clockMs += 1;
    return createSimulatedTimestamp(this.clockMs);
  }

  public docPath(segments: readonly string[]): string {
    assertSafeDocumentSegments(segments);
    return segments.join('/');
  }

  public setUnavailable(flag: boolean): void {
    this.unavailable = flag;
  }

  public injectTransientConflicts(count: number): void {
    this.injectedConflictsRemaining = Math.max(0, Math.floor(count));
  }

  public injectCommitFailure(err: Error | null): void {
    this.failCommitWith = err;
  }

  public getStats(): SimulatedAdapterStats {
    return { ...this.stats };
  }

  public seedDoc(segments: readonly string[], data: Record<string, unknown>): void {
    const path = this.docPath(segments);
    this.docs.set(path, cloneValue(data));
    this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
  }

  public readRaw<T = Record<string, unknown>>(segments: readonly string[]): T | undefined {
    const path = this.docPath(segments);
    const hit = this.docs.get(path);
    return hit ? (cloneValue(hit) as T) : undefined;
  }

  public listCollectionDocs<T = Record<string, unknown>>(
    collectionSegments: readonly string[],
  ): Array<{ id: string; data: T }> {
    assertSafeCollectionSegments(collectionSegments);
    const prefix = `${collectionSegments.join('/')}/`;
    const out: Array<{ id: string; data: T }> = [];
    for (const [path, record] of this.docs.entries()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      if (rest.includes('/')) continue;
      out.push({ id: rest, data: cloneValue(record) as T });
    }
    return out;
  }

  private assertAvailable(): void {
    if (this.unavailable) {
      throw new ClientRepositoryError(
        'DATABASE_UNAVAILABLE',
        'اتصال به پایگاه داده در دسترس نیست (unavailable).',
      );
    }
  }

  public async getDoc<T = Record<string, unknown>>(
    segments: readonly string[],
  ): Promise<FirestoreDocSnapshot<T>> {
    this.assertAvailable();
    const path = this.docPath(segments);
    const existing = this.docs.get(path);
    return {
      exists: Boolean(existing),
      data: existing ? (cloneValue(existing) as T) : undefined,
      path,
    };
  }

  public async setDoc(
    segments: readonly string[],
    data: Record<string, unknown>,
    options?: { merge?: boolean },
  ): Promise<void> {
    this.assertAvailable();
    const path = this.docPath(segments);
    const existing = this.docs.get(path);
    const next =
      options?.merge && existing
        ? { ...cloneValue(existing), ...cloneValue(data) }
        : cloneValue(data);
    this.docs.set(path, next);
    this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
  }

  public async updateDoc(
    segments: readonly string[],
    data: Record<string, unknown>,
  ): Promise<void> {
    this.assertAvailable();
    const path = this.docPath(segments);
    const existing = this.docs.get(path);
    if (!existing) {
      throw new ClientRepositoryError(
        'NOT_FOUND',
        `سند برای به‌روزرسانی در ${path} یافت نشد.`,
      );
    }
    this.docs.set(path, { ...cloneValue(existing), ...cloneValue(data) });
    this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
  }

  public async deleteDoc(segments: readonly string[]): Promise<void> {
    this.assertAvailable();
    const path = this.docPath(segments);
    this.docs.delete(path);
    this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
  }

  public async queryDocs<T = Record<string, unknown>>(
    collectionSegments: readonly string[],
    filters: readonly FirestoreQueryFilter[],
    maxLimit: number,
  ): Promise<Array<{ id: string; data: T }>> {
    this.assertAvailable();
    assertSafeCollectionSegments(collectionSegments);
    const safeLimit = Math.min(Math.max(1, Math.floor(maxLimit)), MAX_FIRM_QUERY_LIMIT);
    const prefix = `${collectionSegments.join('/')}/`;
    const matched: Array<{ id: string; data: T }> = [];

    for (const [path, record] of this.docs.entries()) {
      if (!path.startsWith(prefix)) continue;
      const docId = path.slice(prefix.length);
      if (docId.includes('/')) continue;
      if (filters.every((filter) => matchesFilter(record, filter))) {
        matched.push({
          id: docId,
          data: cloneValue(record) as T,
        });
        if (matched.length >= safeLimit) {
          break;
        }
      }
    }

    return matched;
  }

  public async commitBatch(ops: readonly FirestoreBatchOp[]): Promise<void> {
    this.assertAvailable();
    if (ops.length === 0) return;

    const working = new Map<string, Record<string, unknown> | null>();
    const readFromWorking = (path: string): Record<string, unknown> | undefined => {
      if (working.has(path)) {
        const val = working.get(path);
        return val === null ? undefined : val;
      }
      return this.docs.get(path);
    };

    for (const op of ops) {
      const path = this.docPath(op.segments);
      if (op.type === 'set') {
        working.set(path, cloneValue(op.data));
      } else if (op.type === 'update') {
        const existing = readFromWorking(path);
        if (!existing) {
          throw new ClientRepositoryError(
            'NOT_FOUND',
            `سند برای به‌روزرسانی دسته‌ای در ${path} یافت نشد.`,
          );
        }
        working.set(path, { ...cloneValue(existing), ...cloneValue(op.data) });
      } else {
        working.set(path, null);
      }
    }

    if (this.failCommitWith) {
      const err = this.failCommitWith;
      this.failCommitWith = null;
      throw err;
    }

    for (const [path, val] of working.entries()) {
      if (val === null) {
        this.docs.delete(path);
      } else {
        this.docs.set(path, val);
      }
      this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
    }
  }

  public async runTransaction<T>(fn: (tx: FirestoreTxHandle) => Promise<T>): Promise<T> {
    this.assertAvailable();
    this.stats.transactionsStarted += 1;
    const maxAttempts = 10;

    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      this.assertAvailable();
      this.stats.transactionAttempts += 1;

      const readVersions = new Map<string, number>();
      const stagedOps: Array<
        | { type: 'set'; path: string; data: Record<string, unknown> }
        | { type: 'update'; path: string; data: Record<string, unknown> }
        | { type: 'delete'; path: string }
      > = [];

      const handle: FirestoreTxHandle = {
        get: async <D = Record<string, unknown>>(
          segments: readonly string[],
        ): Promise<FirestoreDocSnapshot<D>> => {
          this.assertAvailable();
          const path = this.docPath(segments);
          if (!readVersions.has(path)) {
            readVersions.set(path, this.versions.get(path) ?? 0);
          }
          const hit = this.docs.get(path);
          return {
            exists: Boolean(hit),
            data: hit ? (cloneValue(hit) as D) : undefined,
            path,
          };
        },
        set: (segments, data) => {
          const path = this.docPath(segments);
          stagedOps.push({ type: 'set', path, data: cloneValue(data) });
        },
        update: (segments, data) => {
          const path = this.docPath(segments);
          stagedOps.push({ type: 'update', path, data: cloneValue(data) });
        },
        delete: (segments) => {
          const path = this.docPath(segments);
          stagedOps.push({ type: 'delete', path });
        },
      };

      let result: T;
      try {
        result = await fn(handle);
      } catch (err) {
        this.stats.transactionRollbacks += 1;
        throw err;
      }

      try {
        this.assertAvailable();

        if (this.failCommitWith) {
          const err = this.failCommitWith;
          this.failCommitWith = null;
          throw err;
        }

        if (this.injectedConflictsRemaining > 0) {
          this.injectedConflictsRemaining -= 1;
          throw new RetryableConflictError('Injected transient CAS conflict');
        }

        // Verify MVCC read set versions before applying any staged write
        for (const [path, seenVersion] of readVersions.entries()) {
          if ((this.versions.get(path) ?? 0) !== seenVersion) {
            throw new RetryableConflictError(`Concurrent modification detected at ${path}`);
          }
        }

        // Stage updates against a temporary overlay so partial failure rolls back cleanly
        const overlay = new Map<string, Record<string, unknown> | null>();
        const readCurrent = (path: string): Record<string, unknown> | undefined => {
          if (overlay.has(path)) {
            const val = overlay.get(path);
            return val === null ? undefined : val;
          }
          return this.docs.get(path);
        };

        for (const op of stagedOps) {
          if (op.type === 'set') {
            overlay.set(op.path, op.data);
          } else if (op.type === 'update') {
            const cur = readCurrent(op.path);
            if (!cur) {
              throw new ClientRepositoryError(
                'NOT_FOUND',
                `سند برای به‌روزرسانی تراکنشی در ${op.path} یافت نشد.`,
              );
            }
            overlay.set(op.path, { ...cloneValue(cur), ...op.data });
          } else {
            overlay.set(op.path, null);
          }
        }

        // Commit atomically
        for (const [path, val] of overlay.entries()) {
          if (val === null) {
            this.docs.delete(path);
          } else {
            this.docs.set(path, val);
          }
          this.versions.set(path, (this.versions.get(path) ?? 0) + 1);
        }

        this.stats.transactionCommits += 1;
        return result;
      } catch (err) {
        if (err instanceof RetryableConflictError && attempt < maxAttempts - 1) {
          this.stats.transactionRetries += 1;
          // Yield to event loop so concurrent promises can interleave cleanly
          await new Promise((resolve) => setTimeout(resolve, 1));
          continue;
        }
        this.stats.transactionRollbacks += 1;
        if (err instanceof RetryableConflictError) {
          throw new ClientRepositoryError(
            'CONFLICT',
            'تداخل هم‌زمان در تراکنش پایگاه داده پس از چند بار تلاش برطرف نشد.',
          );
        }
        throw err;
      }
    }

    throw new ClientRepositoryError(
      'CONFLICT',
      'تداخل هم‌زمان در تراکنش پایگاه داده رخ داد.',
    );
  }
}
