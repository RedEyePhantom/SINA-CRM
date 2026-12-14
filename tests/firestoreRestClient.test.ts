import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  assertSafePathSegments,
  createFirestoreRestClient,
  createFirestoreTenantRepository,
  decodeFirestoreFields,
  decodeFirestoreValue,
  encodeFirestoreFields,
  encodeFirestoreValue,
  FirestoreRestRepositoryError,
  isValidResourceId,
  parseValidIsoTimestamp,
} from '../src/server/lib/firestoreRestClient.ts';

const SampleDocSchema = z.object({
  docId: z.string().min(1),
  firmId: z.string().min(1),
  firmOwnerUid: z.string().min(1),
  createdByUid: z.string().min(1),
  title: z.string().min(2),
  count: z.number().int().nonnegative(),
});

type SampleDoc = z.infer<typeof SampleDocSchema>;

describe('firestoreRestClient & FirestoreTenantRepository', () => {
  it('encodes and decodes primitive, temporal, array, and nested map types accurately', () => {
    const dt = new Date('2026-04-01T10:30:00.000Z');
    const encoded = encodeFirestoreFields({
      name: 'دفتر وکالت',
      count: 42,
      ratio: 0.75,
      active: true,
      empty: null,
      ignored: undefined,
      at: dt,
      tags: ['civil', 2, false],
      meta: { branch: 'Tehran', tier: 3 },
    });

    expect(encoded.ignored).toBeUndefined();
    expect(encoded.count).toEqual({ integerValue: '42' });
    expect(encoded.ratio).toEqual({ doubleValue: 0.75 });
    expect(encoded.at).toEqual({ timestampValue: '2026-04-01T10:30:00.000Z' });

    const decoded = decodeFirestoreFields(encoded);
    expect(decoded).toEqual({
      name: 'دفتر وکالت',
      count: 42,
      ratio: 0.75,
      active: true,
      empty: null,
      at: '2026-04-01T10:30:00.000Z',
      tags: ['civil', 2, false],
      meta: { branch: 'Tehran', tier: 3 },
    });

    expect(() => encodeFirestoreValue(Number.NaN)).toThrow(FirestoreRestRepositoryError);
    expect(() => encodeFirestoreValue(Number.POSITIVE_INFINITY)).toThrow(
      FirestoreRestRepositoryError,
    );
    expect(decodeFirestoreValue(undefined)).toBeUndefined();
  });

  it('rejects invalid resource IDs, path traversals, odd segment counts, and invalid ISO timestamps', () => {
    expect(isValidResourceId('firm_01-abc')).toBe(true);
    expect(isValidResourceId('')).toBe(false);
    expect(isValidResourceId('../admin')).toBe(false);
    expect(isValidResourceId('a/b')).toBe(false);
    expect(isValidResourceId('x'.repeat(129))).toBe(false);

    expect(() => assertSafePathSegments([])).toThrow(FirestoreRestRepositoryError);
    expect(() => assertSafePathSegments(['firms', 'firm_a', 'invoices'])).toThrow(
      FirestoreRestRepositoryError,
    );
    expect(() => assertSafePathSegments(['firms', '../other'])).toThrow(
      FirestoreRestRepositoryError,
    );

    expect(parseValidIsoTimestamp('2026-04-01T00:00:00.000Z')).toBe('2026-04-01T00:00:00.000Z');
    expect(parseValidIsoTimestamp('not-a-timestamp')).toBeNull();
    expect(parseValidIsoTimestamp(12345)).toBeNull();
  });

  it('fails closed on malformed HTTP 200 JSON, HTTP 5xx, and handles 404/403 correctly', async () => {
    const scenarios = [
      { status: 404, body: {}, expected: 'NOT_FOUND' },
      { status: 401, body: {}, expected: 'PERMISSION_DENIED' },
      { status: 403, body: {}, expected: 'PERMISSION_DENIED' },
      { status: 503, body: { error: 'backend down' }, expected: 'UNAVAILABLE' },
      { status: 200, body: { unexpected: true }, expected: 'UNAVAILABLE' },
    ];

    for (const sc of scenarios) {
      const client = createFirestoreRestClient({
        fetchImpl: async () =>
          new Response(JSON.stringify(sc.body), {
            status: sc.status,
            headers: { 'Content-Type': 'application/json' },
          }),
      });
      const res = await client.readRawDocument('valid_token', ['firms', 'firm_a']);
      expect(res.status).toBe(sc.expected);
    }

    const networkErrorClient = createFirestoreRestClient({
      fetchImpl: async () => {
        throw new Error('ECONNRESET');
      },
    });
    expect(await networkErrorClient.readRawDocument('valid_token', ['firms', 'firm_a'])).toEqual({
      status: 'UNAVAILABLE',
    });
  });

  it('retries transient 409 CAS conflicts in runReadWriteTransaction, rolls back on error, and stops after max retries', async () => {
    const rollbacks: string[] = [];
    let commitAttempts = 0;

    const retryRecoveringClient = createFirestoreRestClient({
      fetchImpl: async (url, init) => {
        const u = String(url);
        if (u.endsWith(':beginTransaction')) {
          return new Response(JSON.stringify({ transaction: `tx_${commitAttempts + 1}` }), {
            status: 200,
          });
        }
        if (u.endsWith(':rollback')) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as { transaction?: string };
          if (parsed.transaction) rollbacks.push(parsed.transaction);
          return new Response('{}', { status: 200 });
        }
        if (u.endsWith(':commit')) {
          commitAttempts += 1;
          if (commitAttempts < 3) {
            return new Response(
              JSON.stringify({ error: { status: 'ABORTED' } }),
              { status: 409 },
            );
          }
          return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({
            fields: encodeFirestoreFields({ count: commitAttempts }),
            updateTime: '2026-04-01T00:00:00Z',
          }),
          { status: 200 },
        );
      },
    });

    const okResult = await retryRecoveringClient.runReadWriteTransaction(
      'tok',
      async (tx) => {
        const snap = await tx.readRawDocument(['firms', 'firm_a', 'counters', 'c1']);
        expect(snap.status).toBe('FOUND');
        return { action: 'COMMIT', writes: [], result: 'done' };
      },
      { maxRetries: 4, baseDelayMs: 0 },
    );

    expect(okResult).toEqual({ status: 'OK', value: 'done' });
    expect(commitAttempts).toBe(3);
    expect(rollbacks).toEqual(['tx_1', 'tx_2']);

    // Exhausted retries return CONFLICT
    const alwaysConflictClient = createFirestoreRestClient({
      fetchImpl: async (url) => {
        const u = String(url);
        if (u.endsWith(':beginTransaction')) {
          return new Response(JSON.stringify({ transaction: 'tx_conflict' }), { status: 200 });
        }
        if (u.endsWith(':rollback')) {
          return new Response('{}', { status: 200 });
        }
        if (u.endsWith(':commit')) {
          return new Response(JSON.stringify({ error: { status: 'ABORTED' } }), { status: 409 });
        }
        return new Response(JSON.stringify({ fields: {} }), { status: 404 });
      },
    });

    const conflictOut = await alwaysConflictClient.runReadWriteTransaction(
      'tok',
      async () => ({ action: 'COMMIT', writes: [], result: 'never' }),
      { maxRetries: 2, baseDelayMs: 0 },
    );
    expect(conflictOut).toEqual({ status: 'CONFLICT' });

    // Error inside tx callback triggers rollback and propagates error
    let errorRollbackCount = 0;
    const rollbackOnErrClient = createFirestoreRestClient({
      fetchImpl: async (url) => {
        const u = String(url);
        if (u.endsWith(':beginTransaction')) {
          return new Response(JSON.stringify({ transaction: 'tx_err' }), { status: 200 });
        }
        if (u.endsWith(':rollback')) {
          errorRollbackCount += 1;
          return new Response('{}', { status: 200 });
        }
        return new Response('{}', { status: 404 });
      },
    });

    await expect(
      rollbackOnErrClient.runReadWriteTransaction('tok', async () => {
        throw new Error('domain failure inside tx');
      }),
    ).rejects.toThrow('domain failure inside tx');
    expect(errorRollbackCount).toBe(1);
  });

  it('enforces tenant isolation, immutable fields, unknown fields, Zod validation, and CAS updates in FirestoreTenantRepository', async () => {
    const db = new Map<string, { fields: Record<string, unknown>; updateTime: string }>();
    db.set('firms/firm_a/sampleDocs/d1', {
      fields: {
        docId: 'd1',
        firmId: 'firm_a',
        firmOwnerUid: 'owner_a',
        createdByUid: 'user_a',
        title: 'دادخواست اولیه',
        count: 1,
      },
      updateTime: '2026-04-01T01:00:00Z',
    });
    db.set('firms/firm_a/sampleDocs/tampered', {
      fields: {
        docId: 'tampered',
        firmId: 'firm_b',
        firmOwnerUid: 'owner_b',
        createdByUid: 'user_b',
        title: 'سند مستاجر دیگر',
        count: 1,
      },
      updateTime: '2026-04-01T01:00:00Z',
    });

    const commitCapture: { body: { writes?: Array<Record<string, unknown>> } | null } = {
      body: null,
    };

    const client = createFirestoreRestClient({
      fetchImpl: async (url, init) => {
        const u = String(url);
        if (u.endsWith(':beginTransaction')) {
          return new Response(JSON.stringify({ transaction: 'tx_repo' }), { status: 200 });
        }
        if (u.endsWith(':rollback')) {
          return new Response('{}', { status: 200 });
        }
        if (u.endsWith(':commit')) {
          commitCapture.body = JSON.parse(String(init?.body ?? '{}')) as {
            writes?: Array<Record<string, unknown>>;
          };
          return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
        }
        const docsMarker = '/documents/';
        const idx = u.indexOf(docsMarker);
        const relPath = decodeURIComponent(u.slice(idx + docsMarker.length).split('?')[0]);
        const row = db.get(relPath);
        if (!row) {
          return new Response('{}', { status: 404 });
        }
        return new Response(
          JSON.stringify({
            fields: encodeFirestoreFields(row.fields),
            updateTime: row.updateTime,
          }),
          { status: 200 },
        );
      },
    });

    const repo = createFirestoreTenantRepository(client);
    const firmCtx = { firmId: 'firm_a', firmOwnerUid: 'owner_a', actorUid: 'user_a' };

    // Valid read
    const read = await repo.readScopedDoc<SampleDoc>('tok', firmCtx, ['sampleDocs', 'd1'], SampleDocSchema);
    expect(read.title).toBe('دادخواست اولیه');

    // Tenant isolation violation on tampered doc inside firm_a path
    await expect(
      repo.readScopedDoc<SampleDoc>('tok', firmCtx, ['sampleDocs', 'tampered'], SampleDocSchema),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    // Create rejects mismatched firmId & Zod schema failures
    await expect(
      repo.createScopedDoc(
        'tok',
        firmCtx,
        ['sampleDocs', 'd_cross'],
        { docId: 'd_cross', firmId: 'firm_other', title: 'تست', count: 1 },
        SampleDocSchema,
      ),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    await expect(
      repo.createScopedDoc(
        'tok',
        firmCtx,
        ['sampleDocs', 'd_invalid'],
        { docId: 'd_invalid', title: 'ا', count: -1 },
        SampleDocSchema,
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    // Valid create emits exists=false + server timestamps
    const created = await repo.createScopedDoc(
      'tok',
      firmCtx,
      ['sampleDocs', 'd2'],
      { docId: 'd2', title: 'لایحه جدید', count: 5 },
      SampleDocSchema,
    );
    expect(created.firmId).toBe('firm_a');
    expect(commitCapture.body?.writes?.[0]?.currentDocument).toEqual({ exists: false });

    // Update blocks immutable core fields, extra immutable fields, unknown fields, and invalid merged schema
    await expect(
      repo.updateScopedDoc(
        'tok',
        firmCtx,
        ['sampleDocs', 'd1'],
        { firmId: 'firm_b' },
        { allowedPatchKeys: new Set(['title', 'count', 'firmId']), schema: SampleDocSchema },
      ),
    ).rejects.toMatchObject({ code: 'IMMUTABLE_FIELD_MUTATION' });

    await expect(
      repo.updateScopedDoc(
        'tok',
        firmCtx,
        ['sampleDocs', 'd1'],
        { docId: 'd99' },
        {
          allowedPatchKeys: new Set(['docId', 'title', 'count']),
          extraImmutableFields: new Set(['docId']),
          schema: SampleDocSchema,
        },
      ),
    ).rejects.toMatchObject({ code: 'IMMUTABLE_FIELD_MUTATION' });

    await expect(
      repo.updateScopedDoc(
        'tok',
        firmCtx,
        ['sampleDocs', 'd1'],
        { unexpectedKey: 'hack' },
        { allowedPatchKeys: new Set(['title', 'count']), schema: SampleDocSchema },
      ),
    ).rejects.toMatchObject({ code: 'UNKNOWN_FIELDS' });

    await expect(
      repo.updateScopedDoc(
        'tok',
        firmCtx,
        ['sampleDocs', 'd1'],
        { count: -5 },
        { allowedPatchKeys: new Set(['title', 'count']), schema: SampleDocSchema },
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    // Valid update emits updateTime CAS precondition + updateMask
    const updated = await repo.updateScopedDoc(
      'tok',
      firmCtx,
      ['sampleDocs', 'd1'],
      { count: 9 },
      { allowedPatchKeys: new Set(['title', 'count']), schema: SampleDocSchema },
    );
    expect(updated.count).toBe(9);
    expect(commitCapture.body?.writes?.[0]?.currentDocument).toEqual({
      updateTime: '2026-04-01T01:00:00Z',
    });

    // Delete enforces ownership before deleting
    await expect(
      repo.deleteScopedDoc('tok', firmCtx, ['sampleDocs', 'tampered']),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    await repo.deleteScopedDoc('tok', firmCtx, ['sampleDocs', 'd1']);
    expect(commitCapture.body?.writes?.[0]?.delete).toContain('firms/firm_a/sampleDocs/d1');
  });

  it('A1 & A3: rejects missing/malformed/mismatched firm ownership and corrupt/overflowing Firestore numeric fields without silent 0 coercion', async () => {
    // A3: malformed integer strings, non-safe integers, non-finite doubles, and corrupt values throw INVALID_FIRESTORE_DATA
    expect(decodeFirestoreValue({ integerValue: '0' })).toBe(0);
    expect(Object.is(decodeFirestoreValue({ integerValue: '-0' }), 0)).toBe(true);
    expect(decodeFirestoreValue({ doubleValue: 0 })).toBe(0);
    expect(decodeFirestoreValue({ integerValue: '-42' })).toBe(-42);

    expect(() => decodeFirestoreValue({ integerValue: 'abc' })).toThrow(FirestoreRestRepositoryError);
    expect(() => decodeFirestoreValue({ integerValue: '' })).toThrow(FirestoreRestRepositoryError);
    expect(() => decodeFirestoreValue({ integerValue: '12.5' })).toThrow(FirestoreRestRepositoryError);
    expect(() => decodeFirestoreValue({ integerValue: '1e5' })).toThrow(FirestoreRestRepositoryError);
    expect(() => decodeFirestoreValue({ integerValue: '9007199254740992' })).toThrow(
      FirestoreRestRepositoryError,
    );
    expect(() => decodeFirestoreValue({ integerValue: '-9007199254740992' })).toThrow(
      FirestoreRestRepositoryError,
    );
    expect(() => decodeFirestoreValue({ doubleValue: Number.NaN })).toThrow(FirestoreRestRepositoryError);
    expect(() => decodeFirestoreValue({ doubleValue: Number.POSITIVE_INFINITY })).toThrow(
      FirestoreRestRepositoryError,
    );
    expect(() =>
      decodeFirestoreFields({ badNum: { integerValue: 'not-an-int' } }),
    ).toThrowError(expect.objectContaining({ code: 'INVALID_FIRESTORE_DATA' }));

    // Mock REST store returning both corrupt numeric doc and ownership-tampered docs
    const rawPayloads = new Map<string, Record<string, unknown>>([
      [
        'firms/firm_a/sampleDocs/corrupt_num',
        {
          docId: { stringValue: 'corrupt_num' },
          firmId: { stringValue: 'firm_a' },
          firmOwnerUid: { stringValue: 'owner_a' },
          createdByUid: { stringValue: 'user_a' },
          title: { stringValue: 'سند خراب' },
          count: { integerValue: 'invalid_int' },
        },
      ],
      [
        'firms/firm_a/sampleDocs/missing_owner',
        encodeFirestoreFields({
          docId: 'missing_owner',
          firmId: 'firm_a',
          createdByUid: 'user_a',
          title: 'بدون مالک',
          count: 1,
        }),
      ],
      [
        'firms/firm_a/sampleDocs/empty_owner',
        encodeFirestoreFields({
          docId: 'empty_owner',
          firmId: 'firm_a',
          firmOwnerUid: '',
          createdByUid: 'user_a',
          title: 'مالک خالی',
          count: 1,
        }),
      ],
      [
        'firms/firm_a/sampleDocs/malformed_owner',
        encodeFirestoreFields({
          docId: 'malformed_owner',
          firmId: 'firm_a',
          firmOwnerUid: '../bad',
          createdByUid: 'user_a',
          title: 'مالک نامعتبر',
          count: 1,
        }),
      ],
      [
        'firms/firm_a/sampleDocs/mismatched_owner',
        encodeFirestoreFields({
          docId: 'mismatched_owner',
          firmId: 'firm_a',
          firmOwnerUid: 'owner_other',
          createdByUid: 'user_a',
          title: 'مالک غیرهمخوان',
          count: 1,
        }),
      ],
    ]);

    const client = createFirestoreRestClient({
      fetchImpl: async (url) => {
        const u = String(url);
        if (u.endsWith(':beginTransaction')) {
          return new Response(JSON.stringify({ transaction: 'tx_sec' }), { status: 200 });
        }
        if (u.endsWith(':rollback')) {
          return new Response('{}', { status: 200 });
        }
        const docsMarker = '/documents/';
        const idx = u.indexOf(docsMarker);
        const relPath = decodeURIComponent(u.slice(idx + docsMarker.length).split('?')[0]);
        const fields = rawPayloads.get(relPath);
        if (!fields) {
          return new Response('{}', { status: 404 });
        }
        return new Response(JSON.stringify({ fields, updateTime: '2026-04-01T01:00:00Z' }), {
          status: 200,
        });
      },
    });

    const rawCorrupt = await client.readRawDocument('tok', ['firms', 'firm_a', 'sampleDocs', 'corrupt_num']);
    expect(rawCorrupt.status).toBe('INVALID_DATA');

    const repo = createFirestoreTenantRepository(client);
    const firmCtx = { firmId: 'firm_a', firmOwnerUid: 'owner_a', actorUid: 'user_a' };

    await expect(
      repo.readScopedDoc<SampleDoc>('tok', firmCtx, ['sampleDocs', 'corrupt_num'], SampleDocSchema),
    ).rejects.toMatchObject({ code: 'INVALID_FIRESTORE_DATA' });
    await expect(
      repo.deleteScopedDoc('tok', firmCtx, ['sampleDocs', 'corrupt_num']),
    ).rejects.toMatchObject({ code: 'INVALID_FIRESTORE_DATA' });

    for (const id of ['missing_owner', 'empty_owner', 'malformed_owner', 'mismatched_owner']) {
      await expect(
        repo.readScopedDoc<SampleDoc>('tok', firmCtx, ['sampleDocs', id], SampleDocSchema),
      ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
      await expect(
        repo.updateScopedDoc(
          'tok',
          firmCtx,
          ['sampleDocs', id],
          { title: 'ویرایش' },
          { allowedPatchKeys: new Set(['title']), schema: SampleDocSchema },
        ),
      ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
      await expect(repo.deleteScopedDoc('tok', firmCtx, ['sampleDocs', id])).rejects.toMatchObject({
        code: 'TENANT_ISOLATION_VIOLATION',
      });
    }

    // createScopedDoc rejects mismatched/malformed firmOwnerUid from untrusted input
    await expect(
      repo.createScopedDoc(
        'tok',
        firmCtx,
        ['sampleDocs', 'bad_owner_create'],
        { docId: 'bad_owner_create', firmOwnerUid: 'owner_other', title: 'تست', count: 1 },
        SampleDocSchema,
      ),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    await expect(
      repo.createScopedDoc(
        'tok',
        firmCtx,
        ['sampleDocs', 'empty_owner_create'],
        { docId: 'empty_owner_create', firmOwnerUid: '', title: 'تست', count: 1 },
        SampleDocSchema,
      ),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
  });
});

