import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import {
  BACKUP_FORMAT_VERSION,
  TEST_DATA_ID_PREFIX,
  buildVerifiedBackupEnvelope,
  checkDeletionDependencies,
  deserializeBackupValue,
  isTestDataId,
  parseAndVerifyBackupEnvelope,
  reassembleChunks,
  serializeBackupRecord,
  serializeBackupValue,
  splitStringIntoChunks,
  validateFactoryResetConfirmation,
} from '../src/shared/admin/dataLifecycle.ts';

describe('Data Lifecycle: Test Data Isolation & Factory Reset Guard', () => {
  it('identifies isolated test data records exclusively by td_ prefix', () => {
    expect(TEST_DATA_ID_PREFIX).toBe('td_');
    expect(isTestDataId('td_client_001')).toBe(true);
    expect(isTestDataId('td_inv_sample')).toBe(true);
    expect(isTestDataId('client_001')).toBe(false);
    expect(isTestDataId('real_td_001')).toBe(false);
    expect(isTestDataId(null)).toBe(false);
    expect(isTestDataId(undefined)).toBe(false);
  });

  it('recognizes all portal and staff test-data prefixes while preserving real records', () => {
    const portalIds = [
      'td_mat_p1',
      'td_doc_p1',
      'td_doc_req_p1',
      'td_ddl_p1',
      'td_cal_p1',
      'td_thr_p1',
      'td_msg_p1',
      'td_inv_p1',
      'td_inv_p1p',
      'td_inst_p1a',
      'td_pay_p1p',
      'td_led_p1a',
      'td_ntf_p1',
    ];
    const realIds = ['mat_1001', 'doc_portal_live', 'inv_1405_01', 'thr_client_live', 'ntf_99'];

    for (const id of portalIds) {
      expect(isTestDataId(id)).toBe(true);
    }
    for (const id of realIds) {
      expect(isTestDataId(id)).toBe(false);
    }

    const mixedIds = [...portalIds, ...realIds];
    const purged = mixedIds.filter((id) => !isTestDataId(id));
    expect(purged).toEqual(realIds);
  });

  it('requires exact uppercase RESET keyword for factory reset confirmation', () => {
    expect(validateFactoryResetConfirmation('RESET')).toBe(true);
    expect(validateFactoryResetConfirmation('  RESET  ')).toBe(true);
    expect(validateFactoryResetConfirmation('reset')).toBe(false);
    expect(validateFactoryResetConfirmation('Reset')).toBe(false);
    expect(validateFactoryResetConfirmation('DELETE')).toBe(false);
    expect(validateFactoryResetConfirmation('')).toBe(false);
  });
});

describe('Data Lifecycle: Referential Dependency Guardrails', () => {
  it('blocks deleting a department used by active matters, allows archived-only usage', () => {
    const blocked = checkDeletionDependencies(
      'DEPARTMENT',
      { name: 'امور ملکی و قراردادها' },
      {
        matters: [
          {
            matterId: 'm1',
            title: 'الزام به تنظیم سند',
            departmentName: 'امور ملکی و قراردادها',
            status: 'ACTIVE',
          },
        ],
      },
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.blockingReasons).toHaveLength(1);

    const allowed = checkDeletionDependencies(
      'DEPARTMENT',
      { name: 'امور ملکی و قراردادها' },
      {
        matters: [
          {
            matterId: 'm2',
            title: 'پرونده بایگانی‌شده',
            departmentName: 'امور ملکی و قراردادها',
            status: 'ARCHIVED',
          },
        ],
      },
    );
    expect(allowed.allowed).toBe(true);
    expect(allowed.blockingReasons).toHaveLength(0);
  });

  it('blocks deleting clients with linked matters or active invoices, warns for consultations', () => {
    const blocked = checkDeletionDependencies(
      'CLIENT',
      { clientId: 'c1' },
      {
        matters: [{ matterId: 'm1', title: 'دعوای مطالبه وجه', primaryClientId: 'c1', status: 'ACTIVE' }],
        invoices: [
          { invoiceId: 'i1', invoiceNumber: 'INV-1', clientId: 'c1', status: 'ISSUED', paidAmount: 0 },
        ],
        consultations: [{ consultationId: 'con1', clientId: 'c1', clientName: 'رضایی' }],
      },
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.blockingReasons.length).toBe(2);
    expect(blocked.warningNotes.length).toBe(1);

    const allowed = checkDeletionDependencies(
      'CLIENT',
      { clientId: 'c2' },
      {
        invoices: [
          { invoiceId: 'i2', invoiceNumber: 'INV-2', clientId: 'c2', status: 'VOID', paidAmount: 0 },
        ],
        consultations: [{ consultationId: 'con2', clientId: 'c2', clientName: 'احمدی' }],
      },
    );
    expect(allowed.allowed).toBe(true);
    expect(allowed.warningNotes).toHaveLength(1);
  });

  it('blocks deleting matters with active invoices, open tasks, open deadlines, or documents', () => {
    const blocked = checkDeletionDependencies(
      'MATTER',
      { matterId: 'm1' },
      {
        invoices: [{ invoiceId: 'i1', invoiceNumber: 'INV-1', matterId: 'm1', status: 'ISSUED', paidAmount: 0 }],
        tasks: [{ taskId: 't1', matterId: 'm1', status: 'IN_PROGRESS' }],
        deadlines: [{ deadlineId: 'd1', matterId: 'm1', status: 'OPEN' }],
        documents: [{ docId: 'doc1', matterId: 'm1', title: 'وکالت‌نامه' }],
      },
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.blockingReasons).toHaveLength(4);

    const allowed = checkDeletionDependencies(
      'MATTER',
      { matterId: 'm2' },
      {
        invoices: [{ invoiceId: 'i2', invoiceNumber: 'INV-2', matterId: 'm2', status: 'VOID', paidAmount: 0 }],
        tasks: [{ taskId: 't2', matterId: 'm2', status: 'DONE' }],
        deadlines: [{ deadlineId: 'd2', matterId: 'm2', status: 'MET' }],
        documents: [],
      },
    );
    expect(allowed.allowed).toBe(true);
  });

  it('protects proceedings with case references, paid invoices, billed expenses, and finalized drafts', () => {
    expect(
      checkDeletionDependencies(
        'MATTER_PROCEEDING',
        { proceedingId: 'p1' },
        { caseReferences: [{ referenceId: 'r1', proceedingId: 'p1', officialCaseNumber: '1404/12' }] },
      ).allowed,
    ).toBe(false);

    expect(
      checkDeletionDependencies(
        'INVOICE',
        { invoiceId: 'inv1', paidAmount: 500_000 },
        { payments: [] },
      ).allowed,
    ).toBe(false);
    expect(
      checkDeletionDependencies(
        'INVOICE',
        { invoiceId: 'inv2', paidAmount: 0 },
        { payments: [{ paymentId: 'pay1', invoiceId: 'inv2' }] },
      ).allowed,
    ).toBe(false);
    expect(
      checkDeletionDependencies('INVOICE', { invoiceId: 'inv3', paidAmount: 0 }, { payments: [] }).allowed,
    ).toBe(true);

    expect(checkDeletionDependencies('EXPENSE', { status: 'BILLED' }, {}).allowed).toBe(false);
    expect(checkDeletionDependencies('EXPENSE', { status: 'REIMBURSED' }, {}).allowed).toBe(false);
    expect(checkDeletionDependencies('EXPENSE', { status: 'RECORDED' }, {}).allowed).toBe(true);

    expect(checkDeletionDependencies('AI_DRAFT', { status: 'FINALIZED' }, {}).allowed).toBe(false);
    expect(checkDeletionDependencies('AI_DRAFT', { status: 'APPROVED' }, {}).allowed).toBe(true);
  });
});

describe('Data Lifecycle: Serialization, Chunking & Verified Backup Envelope', () => {
  it('round-trips Firestore-like timestamps, Dates, arrays, and omits undefined fields', () => {
    const sampleDate = new Date('2026-06-15T10:30:00.250Z');
    const serialized = serializeBackupRecord({
      title: 'پرونده نمونه',
      count: 3,
      optionalMissing: undefined,
      ignoredFn: () => 'skip',
      createdAt: sampleDate,
      updatedAt: { seconds: 1781519400, nanoseconds: 500_000_000, toDate: () => sampleDate },
      nested: [{ flag: true, when: sampleDate }],
    });

    expect(serialized).not.toHaveProperty('optionalMissing');
    expect(serialized).not.toHaveProperty('ignoredFn');
    expect(serialized.updatedAt).toEqual({
      __type: 'Timestamp',
      seconds: 1781519400,
      nanoseconds: 500_000_000,
    });

    const deserialized = deserializeBackupValue(serialized, (s, ns) => `TS(${s},${ns})`) as Record<
      string,
      unknown
    >;
    expect(deserialized.updatedAt).toBe('TS(1781519400,500000000)');
    expect(deserialized.title).toBe('پرونده نمونه');
  });

  it('splits large backup payloads into ordered chunks and fails on missing chunks', () => {
    expect(splitStringIntoChunks('', 10)).toEqual(['']);
    expect(() => splitStringIntoChunks('abc', 0)).toThrow();

    const raw = 'A'.repeat(250) + 'B'.repeat(250) + 'C'.repeat(42);
    const parts = splitStringIntoChunks(raw, 200);
    expect(parts).toHaveLength(3);

    const shuffled = [
      { chunkIndex: 2, payloadPart: parts[2]! },
      { chunkIndex: 0, payloadPart: parts[0]! },
      { chunkIndex: 1, payloadPart: parts[1]! },
    ];
    expect(reassembleChunks(shuffled)).toBe(raw);

    expect(() =>
      reassembleChunks([
        { chunkIndex: 0, payloadPart: 'x' },
        { chunkIndex: 2, payloadPart: 'z' },
      ]),
    ).toThrow(/incomplete/i);
  });

  it('builds SHA-256 verified backup bundles and rejects tampered or malformed JSON', async () => {
    const { bundle, jsonText, checksumSha256 } = await buildVerifiedBackupEnvelope({
      formatVersion: BACKUP_FORMAT_VERSION,
      backupId: 'bkp_test_01',
      firmId: 'firm_test_01',
      firmName: 'موسسه حقوقی سینا',
      firmOwnerUid: 'owner_uid_1',
      currencyUnit: 'IRT',
      label: 'نسخه پشتیبان آزمون',
      createdAtIso: '2026-12-07T00:00:00.000Z',
      createdAtJalali: '1405/09/16',
      includeTestData: true,
      totalRecords: 1,
      collections: [
        {
          path: 'clients',
          documents: [
            {
              id: 'td_client_1',
              data: serializeBackupValue({ fullName: 'مریم رضایی' }) as Record<string, unknown>,
            },
          ],
        },
      ],
    });

    expect(checksumSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(bundle.checksumSha256).toBe(checksumSha256);

    const verified = await parseAndVerifyBackupEnvelope(jsonText);
    expect(verified.valid).toBe(true);
    if (verified.valid) {
      expect(verified.bundle.firmName).toBe('موسسه حقوقی سینا');
      expect(verified.bundle.collections[0]?.documents[0]?.id).toBe('td_client_1');
    }

    const tampered = jsonText.replace('مریم رضایی', 'سارا احمدی');
    const rejectedTamper = await parseAndVerifyBackupEnvelope(tampered);
    expect(rejectedTamper.valid).toBe(false);

    const rejectedMalformed = await parseAndVerifyBackupEnvelope('{not-valid-json');
    expect(rejectedMalformed.valid).toBe(false);
  });
});

describe('API Security & Boundary Guardrails', () => {
  const app = createApiApp();

  it('requires verified auth on sensitive AI, RAG, Payment, and Notification endpoints', async () => {
    const endpoints = [
      '/api/v1/ai/assistant',
      '/api/v1/ai/analyze-document',
      '/api/v1/ai/draft',
      '/api/v1/rag/embed',
      '/api/v1/payments/sandbox/checkout',
      '/api/v1/notifications/dispatch',
    ];

    for (const url of endpoints) {
      const res = await request(app).post(url).send({});
      expect(res.status).toBe(401);
    }
  });

  it('rejects malformed JSON bodies cleanly with structured error envelope', async () => {
    const res = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Content-Type', 'application/json')
      .send('{"broken":');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON_BODY');
    expect(res.body.error.traceId).toBeTruthy();
  });
});
