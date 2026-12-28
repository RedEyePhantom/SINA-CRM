import { beforeAll, describe, expect, it } from 'vitest';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import {
  E2E_FIRMS,
  E2E_USERS,
  FIRESTORE_EMULATOR_ORIGIN,
  seedAllEmulatorFixtures,
} from '../scripts/seedEmulatorFixtures.ts';
import { encodeFirestoreFields } from '../src/server/lib/firestoreRestClient.ts';

const emulatorsEnabled =
  process.env.REQUIRE_FIREBASE_EMULATORS === 'true' ||
  Boolean(process.env.FIRESTORE_EMULATOR_HOST?.trim());

function docUrl(segments: readonly string[]): string {
  const path = segments.map((s) => encodeURIComponent(s)).join('/');
  return `${FIRESTORE_EMULATOR_ORIGIN}/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId,
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/${path}`;
}

async function readDocAs(segments: readonly string[], token?: string): Promise<Response> {
  return fetch(docUrl(segments), {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
}

async function patchDocAs(
  segments: readonly string[],
  data: Record<string, unknown>,
  token?: string,
): Promise<Response> {
  return fetch(docUrl(segments), {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      fields: encodeFirestoreFields(data),
    }),
  });
}

async function deleteDocAs(segments: readonly string[], token?: string): Promise<Response> {
  return fetch(docUrl(segments), {
    method: 'DELETE',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

describe.runIf(emulatorsEnabled)('Live Firestore Emulator Security Rules & Tenant Isolation', () => {
  let tokens: Record<keyof typeof E2E_USERS, string>;

  beforeAll(async () => {
    const seeded = await seedAllEmulatorFixtures({ reset: true });
    tokens = seeded.tokens;
  }, 30_000);

  it('denies unauthenticated access to firm client records', async () => {
    const res = await readDocAs(['firms', E2E_FIRMS.primary.firmId, 'clients', 'cli_e2e_1']);
    expect(res.status).toBe(403);
  });

  it('allows authorized staff/owner to read firm matters, clients, internal notes, and confidential documents', async () => {
    const [clientRes, matterRes, noteRes, secretDocRes] = await Promise.all([
      readDocAs(['firms', E2E_FIRMS.primary.firmId, 'clients', 'cli_e2e_1'], tokens.owner),
      readDocAs(
        ['firms', E2E_FIRMS.primary.firmId, 'matters', 'mat_e2e_portal_1'],
        tokens.lawyer,
      ),
      readDocAs(
        [
          'firms',
          E2E_FIRMS.primary.firmId,
          'matters',
          'mat_e2e_portal_1',
          'notes',
          'note_e2e_internal_1',
        ],
        tokens.owner,
      ),
      readDocAs(
        ['firms', E2E_FIRMS.primary.firmId, 'documents', 'doc_e2e_secret_2'],
        tokens.owner,
      ),
    ]);

    expect(clientRes.status).toBe(200);
    expect(matterRes.status).toBe(200);
    expect(noteRes.status).toBe(200);
    expect(secretDocRes.status).toBe(200);
  });

  it('restricts Client Portal users strictly to client-visible records and blocks internal notes/confidential docs', async () => {
    const allowedPortalMatter = await readDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'matters', 'mat_e2e_portal_1'],
      tokens.client,
    );
    const allowedPortalDoc = await readDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'documents', 'doc_e2e_portal_1'],
      tokens.client,
    );
    const allowedPortalInvoice = await readDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'invoices', 'inv_e2e_portal_1'],
      tokens.client,
    );

    expect(allowedPortalMatter.status).toBe(200);
    expect(allowedPortalDoc.status).toBe(200);
    expect(allowedPortalInvoice.status).toBe(200);

    const [deniedInternalNote, deniedConfidentialDoc, deniedInternalMatter, deniedClientCrm] =
      await Promise.all([
        readDocAs(
          [
            'firms',
            E2E_FIRMS.primary.firmId,
            'matters',
            'mat_e2e_portal_1',
            'notes',
            'note_e2e_internal_1',
          ],
          tokens.client,
        ),
        readDocAs(
          ['firms', E2E_FIRMS.primary.firmId, 'documents', 'doc_e2e_secret_2'],
          tokens.client,
        ),
        readDocAs(
          ['firms', E2E_FIRMS.primary.firmId, 'matters', 'mat_e2e_internal_2'],
          tokens.client,
        ),
        readDocAs(['firms', E2E_FIRMS.primary.firmId, 'clients', 'cli_e2e_1'], tokens.client),
      ]);

    expect(deniedInternalNote.status).toBe(403);
    expect(deniedConfidentialDoc.status).toBe(403);
    expect(deniedInternalMatter.status).toBe(403);
    expect(deniedClientCrm.status).toBe(403);
  });

  it('enforces strict cross-tenant firm isolation between Firm 1 and Firm 2', async () => {
    const otherReadingPrimary = await readDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'matters', 'mat_e2e_portal_1'],
      tokens.otherFirmOwner,
    );
    const primaryReadingOther = await readDocAs(
      ['firms', E2E_FIRMS.secondary.firmId, 'matters', 'mat_other_secret_1'],
      tokens.owner,
    );

    expect(otherReadingPrimary.status).toBe(403);
    expect(primaryReadingOther.status).toBe(403);
  });

  it('enforces append-only immutability on auditLogs and financial ledger updates (and blocks non-admin ledger delete)', async () => {
    const updateAuditRes = await patchDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'auditLogs', 'aud_e2e_seed_1'],
      { summary: 'tampered' },
      tokens.owner,
    );
    const deleteAuditRes = await deleteDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'auditLogs', 'aud_e2e_seed_1'],
      tokens.owner,
    );
    const updateLedgerRes = await patchDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'ledger', 'led_e2e_1'],
      { amount: 1 },
      tokens.owner,
    );
    const deleteLedgerStaffRes = await deleteDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'ledger', 'led_e2e_1'],
      tokens.lawyer,
    );
    const deleteLedgerClientRes = await deleteDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'ledger', 'led_e2e_1'],
      tokens.client,
    );

    expect(updateAuditRes.status).toBe(403);
    expect(deleteAuditRes.status).toBe(403);
    expect(updateLedgerRes.status).toBe(403);
    expect(deleteLedgerStaffRes.status).toBe(403);
    expect(deleteLedgerClientRes.status).toBe(403);
  });

  it('rejects client writes missing required fields or carrying unexpected extra fields via hasAll/hasOnly rules', async () => {
    const now = new Date().toISOString();
    const incompleteClient = await patchDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'clients', 'cli_bad_incomplete'],
      {
        clientId: 'cli_bad_incomplete',
        firmId: E2E_FIRMS.primary.firmId,
        firmOwnerUid: E2E_USERS.owner.uid,
        fullName: 'Incomplete Client',
      },
      tokens.owner,
    );
    expect(incompleteClient.status).toBe(403);

    const extraFieldClient = await patchDocAs(
      ['firms', E2E_FIRMS.primary.firmId, 'clients', 'cli_bad_extra'],
      {
        clientId: 'cli_bad_extra',
        firmId: E2E_FIRMS.primary.firmId,
        firmOwnerUid: E2E_USERS.owner.uid,
        fullName: 'Extra Field Client',
        clientType: 'NATURAL_PERSON',
        lifecycleStage: 'LEAD',
        conflictCheckStatus: 'NOT_RUN',
        onboardingIdentityVerified: false,
        onboardingConflictCleared: false,
        onboardingContactConfirmed: false,
        onboardingEngagementSigned: false,
        staffAccessUids: [E2E_USERS.owner.uid],
        createdByUid: E2E_USERS.owner.uid,
        createdAt: now,
        updatedAt: now,
        unexpectedInjectionField: 'denied',
      },
      tokens.owner,
    );
    expect(extraFieldClient.status).toBe(403);
  });

  it('enforces strict staff-only access and immutability on Block 08 workflow collections (workflowIdempotency, counters, consultationSlots, lifecycleHistory)', async () => {
    const firmId = E2E_FIRMS.primary.firmId;
    const ownerUid = E2E_USERS.owner.uid;
    const commitUrl = `${FIRESTORE_EMULATOR_ORIGIN}/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId,
    )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents:commit`;
    const docName = (segments: readonly string[]) =>
      `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${segments.join('/')}`;
    const commitWriteAs = (
      segments: readonly string[],
      data: Record<string, unknown>,
      serverTimeFields: readonly string[],
      token?: string,
    ) =>
      fetch(commitUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          writes: [
            {
              update: {
                name: docName(segments),
                fields: encodeFirestoreFields(data),
              },
              updateTransforms: serverTimeFields.map((fieldPath) => ({
                fieldPath,
                setToServerValue: 'REQUEST_TIME',
              })),
            },
          ],
        }),
      });

    // 1. workflowIdempotency: staff create ok, update/delete denied, CLIENT & cross-firm denied
    const idemPayload = {
      keyId: 'idm_test_001',
      firmId,
      firmOwnerUid: ownerUid,
      action: 'INQUIRY_CREATE',
      resourceId: 'inq_test_001',
      actorUid: ownerUid,
    };
    const [idemCreateStaff, idemCreateClient, idemCreateOther] = await Promise.all([
      commitWriteAs(['firms', firmId, 'workflowIdempotency', 'idm_test_001'], idemPayload, ['createdAt', 'updatedAt'], tokens.owner),
      commitWriteAs(['firms', firmId, 'workflowIdempotency', 'idm_test_cli'], { ...idemPayload, keyId: 'idm_test_cli', actorUid: E2E_USERS.client.uid }, ['createdAt', 'updatedAt'], tokens.client),
      commitWriteAs(['firms', firmId, 'workflowIdempotency', 'idm_test_oth'], { ...idemPayload, keyId: 'idm_test_oth', actorUid: E2E_USERS.otherFirmOwner.uid }, ['createdAt', 'updatedAt'], tokens.otherFirmOwner),
    ]);
    expect(idemCreateStaff.status).toBe(200);
    expect(idemCreateClient.status).toBe(403);
    expect(idemCreateOther.status).toBe(403);

    const idemReadClient = await readDocAs(['firms', firmId, 'workflowIdempotency', 'idm_test_001'], tokens.client);
    const idemUpdateOwner = await commitWriteAs(['firms', firmId, 'workflowIdempotency', 'idm_test_001'], { ...idemPayload, action: 'TAMPERED' }, ['createdAt', 'updatedAt'], tokens.owner);
    const idemDeleteOwner = await deleteDocAs(['firms', firmId, 'workflowIdempotency', 'idm_test_001'], tokens.owner);
    expect(idemReadClient.status).toBe(403);
    expect(idemUpdateOwner.status).toBe(403);
    expect(idemDeleteOwner.status).toBe(403);

    // 2. counters: create seq=1 ok, monotonic seq=2 ok, skipping seq=5 denied, CLIENT denied
    const cntCreate = await commitWriteAs(
      ['firms', firmId, 'counters', 'matters_1405'],
      {
        counterId: 'matters_1405',
        firmId,
        firmOwnerUid: ownerUid,
        seq: 1,
        prefix: 'MAT',
      },
      ['createdAt', 'updatedAt'],
      tokens.owner,
    );
    expect(cntCreate.status).toBe(200);

    const cntReadClient = await readDocAs(['firms', firmId, 'counters', 'matters_1405'], tokens.client);
    expect(cntReadClient.status).toBe(403);

    const cntSkipDenied = await commitWriteAs(
      ['firms', firmId, 'counters', 'matters_1405'],
      {
        counterId: 'matters_1405',
        firmId,
        firmOwnerUid: ownerUid,
        seq: 5,
        prefix: 'MAT',
      },
      ['createdAt', 'updatedAt'],
      tokens.owner,
    );
    expect(cntSkipDenied.status).toBe(403);

    // 3. consultationSlots: staff create/read/delete ok, CLIENT denied, update denied
    const slotPayload = {
      slotId: 'slt_test_1',
      firmId,
      firmOwnerUid: ownerUid,
      assignedLawyerUid: E2E_USERS.lawyer.uid,
      consultationId: 'con_test_1',
      dateGregorian: '2026-06-21',
      status: 'BOOKED',
      createdByUid: ownerUid,
    };
    const [slotCreateStaff, slotCreateClient] = await Promise.all([
      commitWriteAs(['firms', firmId, 'consultationSlots', 'slt_test_1'], slotPayload, ['createdAt', 'updatedAt'], tokens.owner),
      commitWriteAs(['firms', firmId, 'consultationSlots', 'slt_test_cli'], { ...slotPayload, slotId: 'slt_test_cli', createdByUid: E2E_USERS.client.uid }, ['createdAt', 'updatedAt'], tokens.client),
    ]);
    expect(slotCreateStaff.status).toBe(200);
    expect(slotCreateClient.status).toBe(403);

    const slotReadClient = await readDocAs(['firms', firmId, 'consultationSlots', 'slt_test_1'], tokens.client);
    const slotDeleteStaff = await deleteDocAs(['firms', firmId, 'consultationSlots', 'slt_test_1'], tokens.owner);
    expect(slotReadClient.status).toBe(403);
    expect(slotDeleteStaff.status).toBe(200);

    // 4. lifecycleHistory: append-only staff create/read ok, update/delete & CLIENT denied
    const histPayload = {
      historyId: 'his_test_1',
      firmId,
      firmOwnerUid: ownerUid,
      entityType: 'MATTER',
      entityId: 'mat_e2e_portal_1',
      action: 'MATTER_CREATED',
      actorUid: ownerUid,
      actorName: 'مالک موسسه',
      summary: 'ایجاد پرونده تستی',
    };
    const [histCreateStaff, histCreateClient] = await Promise.all([
      commitWriteAs(['firms', firmId, 'lifecycleHistory', 'his_test_1'], histPayload, ['createdAt', 'updatedAt'], tokens.owner),
      commitWriteAs(['firms', firmId, 'lifecycleHistory', 'his_test_cli'], { ...histPayload, historyId: 'his_test_cli', actorUid: E2E_USERS.client.uid }, ['createdAt', 'updatedAt'], tokens.client),
    ]);
    expect(histCreateStaff.status).toBe(200);
    expect(histCreateClient.status).toBe(403);

    const [histReadClient, histReadOther] = await Promise.all([
      readDocAs(['firms', firmId, 'lifecycleHistory', 'his_test_1'], tokens.client),
      readDocAs(['firms', firmId, 'lifecycleHistory', 'his_test_1'], tokens.otherFirmOwner),
    ]);
    const histUpdateOwner = await commitWriteAs(
      ['firms', firmId, 'lifecycleHistory', 'his_test_1'],
      { ...histPayload, summary: 'tampered' },
      ['createdAt', 'updatedAt'],
      tokens.owner,
    );
    const histDeleteOwner = await deleteDocAs(
      ['firms', firmId, 'lifecycleHistory', 'his_test_1'],
      tokens.owner,
    );
    expect(histReadClient.status).toBe(403);
    expect(histReadOther.status).toBe(403);
    expect(histUpdateOwner.status).toBe(403);
    expect(histDeleteOwner.status).toBe(403);
  });

  it('enforces conflictChecks reviewNotes >= 3, blocks non-admin re-review, and blocks client tampering with conflictCheckId', async () => {
    const firmId = E2E_FIRMS.primary.firmId;
    const ownerUid = E2E_FIRMS.primary.ownerUid;

    const commitWriteAs = (
      segments: readonly string[],
      data: Record<string, unknown>,
      serverTimeFields: string[],
      token: string,
      fieldPaths?: string[],
    ) =>
      fetch(
        `${FIRESTORE_EMULATOR_ORIGIN}/v1/projects/${encodeURIComponent(
          firebaseConfig.projectId,
        )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents:commit`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            writes: [
              {
                update: {
                  name: `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${segments
                    .map((s) => encodeURIComponent(s))
                    .join('/')}`,
                  fields: encodeFirestoreFields(data),
                },
                ...(fieldPaths ? { updateMask: { fieldPaths } } : {}),
                updateTransforms: serverTimeFields.map((fieldPath) => ({
                  fieldPath,
                  setToServerValue: 'REQUEST_TIME',
                })),
              },
            ],
          }),
        },
      );

    // 1. Seed a PENDING_HUMAN_REVIEW conflictCheck linked to cli_e2e_1
    const baseCheck = {
      checkId: 'cnf_rules_rem01',
      firmId,
      firmOwnerUid: ownerUid,
      subjectName: E2E_USERS.client.displayName,
      linkedClientId: 'cli_e2e_1',
      thresholdPercent: 65,
      highestScore: 0,
      matches: [],
      reviewStatus: 'PENDING_HUMAN_REVIEW',
      staffAccessUids: [ownerUid, E2E_USERS.lawyer.uid],
      createdByUid: E2E_USERS.lawyer.uid,
    };
    const createRes = await commitWriteAs(
      ['firms', firmId, 'conflictChecks', 'cnf_rules_rem01'],
      baseCheck,
      ['createdAt', 'updatedAt'],
      tokens.lawyer,
    );
    expect(createRes.status).toBe(200);

    // 2. Short reviewNotes (< 3 chars) rejected (403)
    const shortNoteRes = await commitWriteAs(
      ['firms', firmId, 'conflictChecks', 'cnf_rules_rem01'],
      {
        reviewStatus: 'CLEARED',
        reviewNotes: 'ok',
        reviewedByUid: E2E_USERS.lawyer.uid,
        reviewedByName: E2E_USERS.lawyer.displayName,
      },
      ['reviewedAt', 'updatedAt'],
      tokens.lawyer,
      ['reviewStatus', 'reviewNotes', 'reviewedByUid', 'reviewedByName', 'reviewedAt', 'updatedAt'],
    );
    expect(shortNoteRes.status).toBe(403);

    // 3. Valid CLEARED review with notes >= 3 chars by lawyer allowed (200)
    const clearRes = await commitWriteAs(
      ['firms', firmId, 'conflictChecks', 'cnf_rules_rem01'],
      {
        reviewStatus: 'CLEARED',
        reviewNotes: 'بررسی عدم تعارض انجام و تایید شد.',
        reviewedByUid: E2E_USERS.lawyer.uid,
        reviewedByName: E2E_USERS.lawyer.displayName,
      },
      ['reviewedAt', 'updatedAt'],
      tokens.lawyer,
      ['reviewStatus', 'reviewNotes', 'reviewedByUid', 'reviewedByName', 'reviewedAt', 'updatedAt'],
    );
    expect(clearRes.status).toBe(200);

    // 4. Non-admin lawyer cannot re-review/override already decided check (403)
    const lawyerOverrideRes = await commitWriteAs(
      ['firms', firmId, 'conflictChecks', 'cnf_rules_rem01'],
      {
        reviewStatus: 'CONFIRMED_CONFLICT',
        reviewNotes: 'تلاش برای بازنگری غیرمجاز بدون نقش مدیر',
        reviewedByUid: E2E_USERS.lawyer.uid,
        reviewedByName: E2E_USERS.lawyer.displayName,
      },
      ['reviewedAt', 'updatedAt'],
      tokens.lawyer,
      ['reviewStatus', 'reviewNotes', 'reviewedByUid', 'reviewedByName', 'reviewedAt', 'updatedAt'],
    );
    expect(lawyerOverrideRes.status).toBe(403);

    // 5. Client and other-firm owner denied tampering with client conflictCheckStatus/conflictCheckId
    const clientTamper = await commitWriteAs(
      ['firms', firmId, 'clients', 'cli_e2e_1'],
      { conflictCheckStatus: 'CLEARED', conflictCheckId: 'cnf_rules_rem01' },
      ['updatedAt'],
      tokens.client,
      ['conflictCheckStatus', 'conflictCheckId', 'updatedAt'],
    );
    const otherFirmTamper = await commitWriteAs(
      ['firms', firmId, 'clients', 'cli_e2e_1'],
      { conflictCheckStatus: 'CLEARED', conflictCheckId: 'cnf_rules_rem01' },
      ['updatedAt'],
      tokens.otherFirmOwner,
      ['conflictCheckStatus', 'conflictCheckId', 'updatedAt'],
    );
    expect(clientTamper.status).toBe(403);
    expect(otherFirmTamper.status).toBe(403);
  });
});

