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
});
