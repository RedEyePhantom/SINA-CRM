import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  ClientRepositoryError,
  createFirmRepository,
  MAX_FIRM_QUERY_LIMIT,
} from '../src/client/lib/firestoreRepository.ts';
import { SimulatedFirestoreAdapter } from './helpers/simulatedFirestoreAdapter.ts';

const NoteSchema = z.object({
  noteId: z.string().min(1),
  firmId: z.string().min(1),
  firmOwnerUid: z.string().min(1),
  title: z.string().min(3),
  amount: z.number().int().nonnegative(),
  status: z.enum(['OPEN', 'LOCKED']),
});

const FIRM_A = { firmId: 'firm_a', ownerUid: 'owner_a', actorUid: 'user_a' };
const FIRM_B = { firmId: 'firm_b', ownerUid: 'owner_b', actorUid: 'user_b' };

describe('Client FirmRepository Integrity, Tenant Isolation & MVCC Transactions', () => {
  it('supports validated create, read, update, delete and bounded query round-trips', async () => {
    const adapter = new SimulatedFirestoreAdapter();
    const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

    await repo.createFirmDoc(
      FIRM_A,
      ['notes', 'note_1'],
      {
        noteId: 'note_1',
        firmId: 'firm_a',
        firmOwnerUid: 'owner_a',
        title: 'یادداشت اول',
        amount: 250_000,
        status: 'OPEN',
      },
      { schema: NoteSchema },
    );

    const loaded = await repo.getFirmDoc(FIRM_A, ['notes', 'note_1'], NoteSchema);
    expect(loaded.title).toBe('یادداشت اول');
    expect(loaded.amount).toBe(250_000);

    await repo.updateFirmDoc(
      FIRM_A,
      ['notes', 'note_1'],
      { title: 'یادداشت ویرایش‌شده', amount: 300_000 },
      { allowedKeys: new Set(['title', 'amount', 'status']) },
    );

    const afterUpdate = await repo.getFirmDoc(FIRM_A, ['notes', 'note_1'], NoteSchema);
    expect(afterUpdate.title).toBe('یادداشت ویرایش‌شده');
    expect(afterUpdate.amount).toBe(300_000);

    const rows = await repo.queryFirmDocs<z.infer<typeof NoteSchema>>(FIRM_A, ['notes']);
    expect(rows).toHaveLength(1);
    expect(rows[0].data.noteId).toBe('note_1');

    await repo.deleteFirmDoc(FIRM_A, ['notes', 'note_1']);
    await expect(repo.getFirmDoc(FIRM_A, ['notes', 'note_1'], NoteSchema)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('rejects duplicate creation, invalid IDs, Zod schema violations, and out-of-range query limits', async () => {
    const adapter = new SimulatedFirestoreAdapter();
    const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

    await expect(
      repo.createFirmDoc(
        FIRM_A,
        ['notes', '../escape'],
        { noteId: 'bad' },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_RESOURCE_ID' });

    await expect(
      repo.createFirmDoc(
        FIRM_A,
        ['notes', 'note_invalid'],
        {
          noteId: 'note_invalid',
          firmId: 'firm_a',
          firmOwnerUid: 'owner_a',
          title: 'اب',
          amount: -10,
          status: 'OPEN',
        },
        { schema: NoteSchema },
      ),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    await repo.createFirmDoc(FIRM_A, ['notes', 'note_dup'], {
      noteId: 'note_dup',
      firmId: 'firm_a',
      firmOwnerUid: 'owner_a',
      title: 'سند یکتا',
      amount: 100,
      status: 'OPEN',
    });

    await expect(
      repo.createFirmDoc(FIRM_A, ['notes', 'note_dup'], {
        noteId: 'note_dup',
        firmId: 'firm_a',
        firmOwnerUid: 'owner_a',
        title: 'سند تکراری',
        amount: 200,
        status: 'OPEN',
      }),
    ).rejects.toMatchObject({ code: 'ALREADY_EXISTS' });

    await expect(
      repo.queryFirmDocs(FIRM_A, ['notes'], [], MAX_FIRM_QUERY_LIMIT + 1),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('blocks immutable core fields, extra immutable fields, and unexpected patch fields', async () => {
    const adapter = new SimulatedFirestoreAdapter();
    const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

    await repo.createFirmDoc(FIRM_A, ['notes', 'n1'], {
      noteId: 'n1',
      firmId: 'firm_a',
      firmOwnerUid: 'owner_a',
      title: 'موضوع اصلی',
      amount: 1000,
      status: 'OPEN',
    });

    for (const immutableField of [
      'uid',
      'firmId',
      'firmOwnerUid',
      'ownerUid',
      'createdAt',
      'createdByUid',
      'createdByName',
    ]) {
      await expect(
        repo.updateFirmDoc(
          FIRM_A,
          ['notes', 'n1'],
          { [immutableField]: 'tampered' },
          { allowedKeys: new Set(['title', immutableField]) },
        ),
      ).rejects.toMatchObject({ code: 'IMMUTABLE_FIELD_MUTATION' });
    }

    await expect(
      repo.updateFirmDoc(
        FIRM_A,
        ['notes', 'n1'],
        { noteId: 'new_id' },
        {
          allowedKeys: new Set(['title', 'noteId']),
          extraImmutableFields: new Set(['noteId']),
        },
      ),
    ).rejects.toMatchObject({ code: 'IMMUTABLE_FIELD_MUTATION' });

    await expect(
      repo.updateFirmDoc(
        FIRM_A,
        ['notes', 'n1'],
        { injectedAdminFlag: true },
        { allowedKeys: new Set(['title']) },
      ),
    ).rejects.toMatchObject({ code: 'UNKNOWN_FIELDS' });
  });

  it('enforces strict tenant isolation across get, create, update, delete, query, and transactions', async () => {
    const adapter = new SimulatedFirestoreAdapter();
    const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

    await repo.createFirmDoc(FIRM_B, ['notes', 'b_note'], {
      noteId: 'b_note',
      firmId: 'firm_b',
      firmOwnerUid: 'owner_b',
      title: 'محرمانه موسسه ب',
      amount: 999,
      status: 'OPEN',
    });

    // Cross-firm create attempt
    await expect(
      repo.createFirmDoc(FIRM_A, ['notes', 'bad_create'], {
        noteId: 'bad_create',
        firmId: 'firm_b',
        firmOwnerUid: 'owner_b',
        title: 'تزریق مستاجر',
        amount: 10,
        status: 'OPEN',
      }),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    // Tampered document sitting inside firm_a path belonging to firm_b
    adapter.seedDoc(['firms', 'firm_a', 'notes', 'poisoned'], {
      noteId: 'poisoned',
      firmId: 'firm_b',
      firmOwnerUid: 'owner_b',
      title: 'داده تزریق‌شده',
      amount: 10,
      status: 'OPEN',
    });

    await expect(repo.getFirmDoc(FIRM_A, ['notes', 'poisoned'])).rejects.toMatchObject({
      code: 'TENANT_ISOLATION_VIOLATION',
    });
    await expect(
      repo.updateFirmDoc(
        FIRM_A,
        ['notes', 'poisoned'],
        { title: 'ویرایش غیرمجاز' },
        { allowedKeys: new Set(['title']) },
      ),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
    await expect(repo.deleteFirmDoc(FIRM_A, ['notes', 'poisoned'])).rejects.toMatchObject({
      code: 'TENANT_ISOLATION_VIOLATION',
    });

    // Poisoned doc with firmId='firm_b' is filtered out cleanly by auto-injected firmId filter
    expect(await repo.queryFirmDocs(FIRM_A, ['notes'])).toHaveLength(0);

    // Tampered doc matching firmId='firm_a' but wrong firmOwnerUid is rejected by assertDocBelongsToFirm
    adapter.seedDoc(['firms', 'firm_a', 'notes', 'poisoned_owner'], {
      noteId: 'poisoned_owner',
      firmId: 'firm_a',
      firmOwnerUid: 'owner_b',
      title: 'مالکیت جعلی',
      amount: 10,
      status: 'OPEN',
    });
    await expect(repo.queryFirmDocs(FIRM_A, ['notes'])).rejects.toMatchObject({
      code: 'TENANT_ISOLATION_VIOLATION',
    });

    // Cross-firm read via scoped transaction fails isolation
    await expect(
      repo.runFirmTransaction(FIRM_A, async (tx) => {
        await tx.getScoped(['notes', 'poisoned']);
      }),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    // Firm B doc untouched
    const firmBNote = await repo.getFirmDoc(FIRM_B, ['notes', 'b_note'], NoteSchema);
    expect(firmBNote.title).toBe('محرمانه موسسه ب');
  });

  it('retries transient CAS conflicts cleanly, rolls back multi-doc failures, and fails closed on DB outage', async () => {
    const adapter = new SimulatedFirestoreAdapter();
    const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

    await repo.createFirmDoc(FIRM_A, ['counters', 'inv_seq'], {
      firmId: 'firm_a',
      firmOwnerUid: 'owner_a',
      seq: 10,
    });
    await repo.createFirmDoc(FIRM_A, ['audit', 'latest'], {
      firmId: 'firm_a',
      firmOwnerUid: 'owner_a',
      lastSeq: 10,
    });

    // Inject 2 transient CAS conflicts -> transaction retries cleanly without corrupting count
    adapter.injectTransientConflicts(2);
    const nextSeq = await repo.runFirmTransaction(FIRM_A, async (tx) => {
      const snap = await tx.getScoped<{ seq: number }>(['counters', 'inv_seq']);
      const updated = snap.seq + 1;
      tx.updateScoped(
        ['counters', 'inv_seq'],
        { seq: updated },
        { allowedKeys: new Set(['seq']) },
      );
      return updated;
    });

    expect(nextSeq).toBe(11);
    expect(adapter.getStats().transactionRetries).toBeGreaterThanOrEqual(2);

    // Mid-transaction error rolls back EVERY write (neither counter nor audit is mutated)
    await expect(
      repo.runFirmTransaction(FIRM_A, async (tx) => {
        const snap = await tx.getScoped<{ seq: number }>(['counters', 'inv_seq']);
        tx.updateScoped(
          ['counters', 'inv_seq'],
          { seq: snap.seq + 50 },
          { allowedKeys: new Set(['seq']) },
        );
        tx.setScoped(['audit', 'new_entry'], { lastSeq: snap.seq + 50 });
        throw new ClientRepositoryError('VALIDATION_FAILED', 'خطای میانی تراکنش');
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });

    const counterAfterRollback = adapter.readRaw<{ seq: number }>([
      'firms',
      'firm_a',
      'counters',
      'inv_seq',
    ]);
    expect(counterAfterRollback?.seq).toBe(11);
    expect(adapter.readRaw(['firms', 'firm_a', 'audit', 'new_entry'])).toBeUndefined();

    // Fail closed when DB is unavailable
    adapter.setUnavailable(true);
    await expect(repo.getFirmDoc(FIRM_A, ['counters', 'inv_seq'])).rejects.toMatchObject({
      code: 'DATABASE_UNAVAILABLE',
    });
    await expect(
      repo.runFirmTransaction(FIRM_A, async (tx) => tx.getScoped(['counters', 'inv_seq'])),
    ).rejects.toMatchObject({ code: 'DATABASE_UNAVAILABLE' });
  });

  it('A1: rejects missing, empty, malformed, and mismatched firmId/firmOwnerUid across read, update, delete, create, and transactions', async () => {
    const adapter = new SimulatedFirestoreAdapter();
    const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

    const invalidDocs: Array<{ id: string; data: Record<string, unknown> }> = [
      { id: 'missing_firm_id', data: { noteId: 'x', firmOwnerUid: 'owner_a', title: 'تست', amount: 1 } },
      { id: 'missing_owner_uid', data: { noteId: 'x', firmId: 'firm_a', title: 'تست', amount: 1 } },
      { id: 'empty_owner_uid', data: { noteId: 'x', firmId: 'firm_a', firmOwnerUid: '   ', title: 'تست', amount: 1 } },
      { id: 'malformed_owner_uid', data: { noteId: 'x', firmId: 'firm_a', firmOwnerUid: '../evil', title: 'تست', amount: 1 } },
      { id: 'non_string_owner_uid', data: { noteId: 'x', firmId: 'firm_a', firmOwnerUid: 12345, title: 'تست', amount: 1 } },
      { id: 'mismatched_firm_id', data: { noteId: 'x', firmId: 'firm_b', firmOwnerUid: 'owner_a', title: 'تست', amount: 1 } },
      { id: 'mismatched_owner_uid', data: { noteId: 'x', firmId: 'firm_a', firmOwnerUid: 'owner_b', title: 'تست', amount: 1 } },
    ];

    for (const item of invalidDocs) {
      adapter.seedDoc(['firms', 'firm_a', 'notes', item.id], item.data);

      await expect(repo.getFirmDoc(FIRM_A, ['notes', item.id]), `get ${item.id}`).rejects.toMatchObject({
        code: 'TENANT_ISOLATION_VIOLATION',
      });
      await expect(
        repo.updateFirmDoc(
          FIRM_A,
          ['notes', item.id],
          { title: 'ویرایش' },
          { allowedKeys: new Set(['title']) },
        ),
        `update ${item.id}`,
      ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
      await expect(repo.deleteFirmDoc(FIRM_A, ['notes', item.id]), `delete ${item.id}`).rejects.toMatchObject({
        code: 'TENANT_ISOLATION_VIOLATION',
      });
      await expect(
        repo.runFirmTransaction(FIRM_A, async (tx) => tx.getScoped(['notes', item.id])),
        `tx.get ${item.id}`,
      ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
    }

    // createFirmDoc & tx.setScoped reject malformed/mismatched client ownership and stamp authoritative ownership
    await expect(
      repo.createFirmDoc(FIRM_A, ['notes', 'bad_create_owner'], {
        noteId: 'bad_create_owner',
        firmId: 'firm_a',
        firmOwnerUid: '../evil',
        title: 'تست مالکیت',
        amount: 100,
      }),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    await expect(
      repo.runFirmTransaction(FIRM_A, async (tx) => {
        tx.setScoped(['notes', 'tx_bad_owner'], {
          noteId: 'tx_bad_owner',
          firmId: 'firm_a',
          firmOwnerUid: 'owner_b',
          title: 'تزریق مالکیت',
          amount: 100,
        });
      }),
    ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });

    // Omitted ownership on create/tx.setScoped is stamped authoritatively from firmCtx
    await repo.createFirmDoc(FIRM_A, ['notes', 'stamped_create'], {
      noteId: 'stamped_create',
      title: 'مهر مالکیت خودکار',
      amount: 500,
    });
    const createdRaw = adapter.readRaw<Record<string, unknown>>(['firms', 'firm_a', 'notes', 'stamped_create']);
    expect(createdRaw?.firmId).toBe('firm_a');
    expect(createdRaw?.firmOwnerUid).toBe('owner_a');

    await repo.runFirmTransaction(FIRM_A, async (tx) => {
      tx.setScoped(['notes', 'stamped_tx'], {
        noteId: 'stamped_tx',
        title: 'مهر تراکنش خودکار',
        amount: 600,
      });
    });
    const txRaw = adapter.readRaw<Record<string, unknown>>(['firms', 'firm_a', 'notes', 'stamped_tx']);
    expect(txRaw?.firmId).toBe('firm_a');
    expect(txRaw?.firmOwnerUid).toBe('owner_a');
  });

  it('A1 nested resources: enforces strict firmId and firmOwnerUid across deeply nested subcollections', async () => {
    const adapter = new SimulatedFirestoreAdapter();
    const repo = createFirmRepository(adapter, { throwRawDomainErrors: true });

    await repo.createFirmDoc(FIRM_A, ['matters', 'm_1', 'events', 'ev_1'], {
      eventId: 'ev_1',
      matterId: 'm_1',
      title: 'جلسه رسیدگی بدوی',
    });
    const storedNested = await repo.getFirmDoc<Record<string, unknown>>(FIRM_A, [
      'matters',
      'm_1',
      'events',
      'ev_1',
    ]);
    expect(storedNested.firmId).toBe('firm_a');
    expect(storedNested.firmOwnerUid).toBe('owner_a');

    adapter.seedDoc(['firms', 'firm_a', 'documents', 'd_1', 'versions', 'v_bad_owner'], {
      versionId: 'v_bad_owner',
      firmId: 'firm_a',
      firmOwnerUid: 'owner_b',
      summary: 'نسخه جعلی',
    });
    adapter.seedDoc(['firms', 'firm_a', 'documents', 'd_1', 'versions', 'v_missing_owner'], {
      versionId: 'v_missing_owner',
      firmId: 'firm_a',
      summary: 'نسخه بدون مالک',
    });

    for (const badId of ['v_bad_owner', 'v_missing_owner']) {
      await expect(
        repo.getFirmDoc(FIRM_A, ['documents', 'd_1', 'versions', badId]),
      ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
      await expect(
        repo.updateFirmDoc(
          FIRM_A,
          ['documents', 'd_1', 'versions', badId],
          { summary: 'تغییر' },
          { allowedKeys: new Set(['summary']) },
        ),
      ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
      await expect(
        repo.deleteFirmDoc(FIRM_A, ['documents', 'd_1', 'versions', badId]),
      ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
      await expect(
        repo.runFirmTransaction(FIRM_A, async (tx) =>
          tx.getScoped(['documents', 'd_1', 'versions', badId]),
        ),
      ).rejects.toMatchObject({ code: 'TENANT_ISOLATION_VIOLATION' });
    }
  });
});

