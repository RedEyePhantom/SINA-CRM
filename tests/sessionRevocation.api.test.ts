import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import { createPaymentGateway } from '../src/server/lib/paymentGateway.ts';
import {
  buildRevokedTokenDocId,
  createFirestoreSessionRevocationStore,
  hashBearerToken,
  parseAccountStateRecord,
  SessionRevocationStoreUnavailableError,
} from '../src/server/lib/sessionRevocation.ts';
import {
  buildTestDecodedToken,
  InMemoryAtomicPaymentSessionStore,
  InMemoryAuthorizationStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

function createStatefulFirestoreRevocationRestFetch(options?: {
  conflictOnFirstCommits?: number;
  forceStatus?: number;
}) {
  interface StoredDoc {
    fields: Record<string, unknown>;
    updateTime: string;
  }

  const docs = new Map<string, StoredDoc>();
  const activeTransactions = new Map<string, number>();
  let versionCounter = 1;
  let txCounter = 1;
  let remainingForcedConflicts = options?.conflictOnFirstCommits ?? 0;

  const extractDocPath = (fullUrl: string): string => {
    const clean = fullUrl.split('?')[0] ?? fullUrl;
    const marker = '/documents/';
    const idx = clean.indexOf(marker);
    return idx >= 0 ? clean.slice(idx + marker.length) : clean;
  };

  const normalizeNameToPath = (docName: string): string => {
    const marker = '/documents/';
    const idx = docName.indexOf(marker);
    return idx >= 0 ? docName.slice(idx + marker.length) : docName;
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    if (options?.forceStatus) {
      return new Response(JSON.stringify({ error: { status: 'UNAVAILABLE' } }), {
        status: options.forceStatus,
      });
    }

    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const authHeader =
      (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
    if (!authHeader.startsWith('Bearer ') || authHeader === 'Bearer bad_rest_token') {
      return new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }), {
        status: 403,
      });
    }

    if (url.endsWith(':beginTransaction') && method === 'POST') {
      const txId = `rev_tx_${txCounter++}`;
      activeTransactions.set(txId, versionCounter);
      return new Response(JSON.stringify({ transaction: txId }), { status: 200 });
    }

    if (url.endsWith(':rollback') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { transaction?: string };
      if (body.transaction) activeTransactions.delete(body.transaction);
      return new Response('{}', { status: 200 });
    }

    if (url.endsWith(':commit') && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        transaction?: string;
        writes?: Array<{
          update: { name: string; fields: Record<string, unknown> };
          updateTransforms?: Array<{ fieldPath: string; setToServerValue: string }>;
          currentDocument?: { exists?: boolean; updateTime?: string };
        }>;
      };
      const writes = body.writes ?? [];
      if (writes.length === 0) {
        return new Response(JSON.stringify({ error: { status: 'INVALID_ARGUMENT' } }), {
          status: 400,
        });
      }

      if (body.transaction && remainingForcedConflicts > 0) {
        remainingForcedConflicts -= 1;
        return new Response(JSON.stringify({ error: { status: 'ABORTED' } }), { status: 409 });
      }

      const stagedDocs = new Map<string, StoredDoc>();
      const writeResults: Array<{ updateTime: string }> = [];

      for (const write of writes as Array<{
        update: { name: string; fields: Record<string, unknown> };
        updateMask?: { fieldPaths?: string[] };
        updateTransforms?: Array<{ fieldPath: string; setToServerValue: string }>;
        currentDocument?: { exists?: boolean; updateTime?: string };
      }>) {
        const path = normalizeNameToPath(write.update.name);
        const existing = docs.get(path);

        if (write.currentDocument?.exists === false && existing) {
          return new Response(JSON.stringify({ error: { status: 'ALREADY_EXISTS' } }), {
            status: 409,
          });
        }
        if (write.currentDocument?.exists === true && !existing) {
          return new Response(JSON.stringify({ error: { status: 'FAILED_PRECONDITION' } }), {
            status: 400,
          });
        }
        if (write.currentDocument?.updateTime) {
          if (!existing || existing.updateTime !== write.currentDocument.updateTime) {
            return new Response(JSON.stringify({ error: { status: 'ABORTED' } }), {
              status: 409,
            });
          }
        }

        const mergedFields: Record<string, unknown> = write.updateMask?.fieldPaths
          ? { ...(existing?.fields ?? {}) }
          : {};
        if (write.updateMask?.fieldPaths) {
          for (const fp of write.updateMask.fieldPaths) {
            if (fp in write.update.fields) {
              mergedFields[fp] = write.update.fields[fp];
            }
          }
        } else {
          Object.assign(mergedFields, existing?.fields ?? {}, write.update.fields);
        }

        for (const transform of write.updateTransforms ?? []) {
          if (transform.setToServerValue === 'REQUEST_TIME') {
            mergedFields[transform.fieldPath] = { timestampValue: new Date().toISOString() };
          }
        }
        const nextUpdateTime = `2026-12-09T00:00:${String(versionCounter++).padStart(2, '0')}.000000Z`;
        stagedDocs.set(path, { fields: mergedFields, updateTime: nextUpdateTime });
        writeResults.push({ updateTime: nextUpdateTime });
      }

      for (const [path, docVal] of stagedDocs.entries()) {
        docs.set(path, docVal);
      }

      if (body.transaction) activeTransactions.delete(body.transaction);
      return new Response(JSON.stringify({ writeResults }), {
        status: 200,
      });
    }

    if (method === 'GET') {
      const path = extractDocPath(url);
      const existing = docs.get(path);
      if (!existing) {
        return new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), { status: 404 });
      }
      return new Response(
        JSON.stringify({
          name: `projects/proj/databases/db/documents/${path}`,
          fields: existing.fields,
          updateTime: existing.updateTime,
        }),
        { status: 200 },
      );
    }

    return new Response('Method Not Allowed', { status: 405 });
  };

  return { fetchImpl, docs };
}

function buildMultiInstanceHarness(sharedRevocationStore = new InMemoryPersistentSessionRevocationStore()) {
  const baseSec = Math.floor(Date.now() / 1000);
  const tokenMap = new Map<string, DecodedIdToken>([
    [
      'tok_user_a_s1',
      buildTestDecodedToken('uid_user_a', {
        email: 'user-a@firm.ir',
        iat: baseSec - 120,
        auth_time: baseSec - 120,
      }),
    ],
    [
      'tok_user_a_s2',
      buildTestDecodedToken('uid_user_a', {
        email: 'user-a@firm.ir',
        iat: baseSec - 60,
        auth_time: baseSec - 60,
      }),
    ],
    [
      'tok_user_a_relogin',
      buildTestDecodedToken('uid_user_a', {
        email: 'user-a@firm.ir',
        iat: baseSec + 120,
        auth_time: baseSec + 120,
      }),
    ],
    [
      'tok_user_b_s1',
      buildTestDecodedToken('uid_user_b', {
        email: 'user-b@firm.ir',
        iat: baseSec - 60,
        auth_time: baseSec - 60,
      }),
    ],
  ]);

  const authStore = new InMemoryAuthorizationStore({
    users: [
      { uid: 'uid_user_a', accountStatus: 'ACTIVE' },
      { uid: 'uid_user_b', accountStatus: 'ACTIVE' },
      { uid: 'uid_sys_admin', accountStatus: 'ACTIVE' },
    ],
    systemAdmins: [
      { uid: 'uid_sys_admin', role: 'PLATFORM_SUPER_ADMIN', active: true },
    ],
    firms: [
      { firmId: 'firm_1', ownerUid: 'uid_user_a', status: 'ACTIVE', currencyUnit: 'IRT' },
      { firmId: 'firm_2', ownerUid: 'uid_user_a', status: 'ACTIVE', currencyUnit: 'IRT' },
    ],
    memberships: [
      {
        uid: 'uid_user_a',
        firmId: 'firm_1',
        firmOwnerUid: 'uid_user_a',
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
      },
      {
        uid: 'uid_user_a',
        firmId: 'firm_2',
        firmOwnerUid: 'uid_user_a',
        roles: ['FIRM_OWNER'],
        status: 'ACTIVE',
      },
      {
        uid: 'uid_user_b',
        firmId: 'firm_1',
        firmOwnerUid: 'uid_user_a',
        roles: ['LAWYER'],
        status: 'ACTIVE',
      },
    ],
    invoices: [
      {
        invoiceId: 'inv_1',
        firmId: 'firm_1',
        firmOwnerUid: 'uid_user_a',
        status: 'ISSUED',
        currencyUnit: 'IRT',
        totalAmount: 5_000_000,
        paidAmount: 0,
        refundedAmount: 0,
        clientVisible: true,
        linkedClientPortalUid: 'uid_user_a',
      },
    ],
  });

  if (sharedRevocationStore instanceof InMemoryPersistentSessionRevocationStore && !sharedRevocationStore.authorizationStore) {
    sharedRevocationStore = new InMemoryPersistentSessionRevocationStore({
      authorizationStore: authStore,
    });
  }

  tokenMap.set(
    'tok_sys_admin',
    buildTestDecodedToken('uid_sys_admin', {
      email: 'root@sina-legal.ir',
      iat: baseSec - 60,
      auth_time: baseSec - 60,
    }),
  );

  const paymentStore = new InMemoryAtomicPaymentSessionStore();

  const createInstance = () =>
    createApiApp({
      revocationStore: sharedRevocationStore,
      authorizationStore: authStore,
      paymentGateway: createPaymentGateway({ sessionStore: paymentStore }),
      verifyToken: async (tok) => {
        const dec = tokenMap.get(tok);
        if (!dec) throw new Error('Invalid test token');
        return dec;
      },
      aiAssistantRunner: async () => ({
        modelName: 'gemini-4-hydrogen',
        answerFa: 'پاسخ حقوقی معتبر.',
        citations: [],
        riskCaveatsFa: ['نیازمند بررسی وکیل'],
        recommendedNextStepsFa: [],
        needsHumanReview: true,
        sanitizedSnippetsCount: 0,
      }),
      ocrExtractor: async () => ({
        modelName: 'gemini-4-hydrogen',
        confidenceLevel: 'HIGH',
        summaryFa: 'خلاصه سند',
        extractedText: 'متن استخراج شده',
        detectedDates: [],
        detectedParties: [],
      }),
      ragQueryEmbedder: async () => ({
        modelName: 'gemini-embedding-2',
        dimensions: 3,
        embeddingVector: [0.1, 0.2, 0.3],
      }),
      notificationDispatcher: async () => ({
        status: 'NOT_CONFIGURED_SANDBOX',
        channel: 'SMS',
        providerName: 'Sandbox',
        dispatchedAtIso: new Date().toISOString(),
        detailFa: 'ثبت آزمایشی',
      }),
    });

  return {
    sharedRevocationStore,
    authStore,
    paymentStore,
    tokenMap,
    createInstance,
    instanceA: createInstance(),
    instanceB: createInstance(),
  };
}

const VALID_AI_BODY = {
  firmId: 'firm_1',
  taskMode: 'LEGAL_QNA',
  prompt: 'مهلت قانونی تجدیدنظرخواهی احکام مدنی چند روز است؟',
  enabledSources: ['OFFICIAL_LEGAL'],
  consentAcknowledged: true,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Execution Block 03 — Persistent Session Revocation & Cross-Instance Security', () => {
  it('1 & 5. SINGLE_SESSION (and CURRENT_TOKEN) revocation rejects revoked token across instances while keeping sibling sessions valid', async () => {
    const { instanceA, instanceB } = buildMultiInstanceHarness();

    // Both tokens start valid on both instances
    expect(
      (await request(instanceA).get('/api/v1/auth/session').set('Authorization', 'Bearer tok_user_a_s1')).status,
    ).toBe(200);
    expect(
      (await request(instanceB).get('/api/v1/auth/session').set('Authorization', 'Bearer tok_user_a_s2')).status,
    ).toBe(200);

    // Revoke only session 1 on Instance A using SINGLE_SESSION
    const revRes = await request(instanceA)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send({ scope: 'SINGLE_SESSION' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.revoked).toBe(true);
    expect(revRes.body.effectiveScope).toBe('SINGLE_SESSION');

    // Immediately rejected on Instance B across session + protected firm routes
    const sessB = await request(instanceB)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer tok_user_a_s1');
    expect(sessB.status).toBe(401);
    expect(sessB.body.error.code).toBe('TOKEN_REVOKED');

    const aiB = await request(instanceB)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send(VALID_AI_BODY);
    expect(aiB.status).toBe(401);
    expect(aiB.body.error.code).toBe('TOKEN_REVOKED');

    // Sibling session 2 for same UID stays active until revoked (also tests CURRENT_TOKEN backward compatibility)
    expect(
      (await request(instanceB).post('/api/v1/ai/assistant').set('Authorization', 'Bearer tok_user_a_s2').send(VALID_AI_BODY)).status,
    ).toBe(200);

    const revCompat = await request(instanceB)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer tok_user_a_s2')
      .send({ scope: 'CURRENT_TOKEN' });
    expect(revCompat.status).toBe(200);
    expect(revCompat.body.effectiveScope).toBe('SINGLE_SESSION');

    const s2AfterA = await request(instanceA)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer tok_user_a_s2');
    expect(s2AfterA.status).toBe(401);
    expect(s2AfterA.body.error.code).toBe('TOKEN_REVOKED');

    // Independent user B remains unaffected
    expect(
      (await request(instanceA).get('/api/v1/auth/session').set('Authorization', 'Bearer tok_user_b_s1')).status,
    ).toBe(200);
  });

  it('2 & 3. ALL_SESSIONS invalidates all existing user tokens and accepts fresh post-revocation token', async () => {
    const { instanceA, instanceB } = buildMultiInstanceHarness();

    const revokeAll = await request(instanceA)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send({ scope: 'ALL_SESSIONS' });
    expect(revokeAll.status).toBe(200);
    expect(revokeAll.body.effectiveScope).toBe('ALL_SESSIONS');
    expect(typeof revokeAll.body.tokensValidAfterSec).toBe('number');
    expect(revokeAll.body.sessionVersion).toBe(1);

    // Pre-existing session 1 & sibling session 2 both rejected across protected endpoints on Instance B
    for (const tok of ['tok_user_a_s1', 'tok_user_a_s2']) {
      expect(
        (await request(instanceB).get('/api/v1/auth/session').set('Authorization', `Bearer ${tok}`)).status,
      ).toBe(401);
      expect(
        (await request(instanceB).post('/api/v1/rag/query-embed').set('Authorization', `Bearer ${tok}`).send({
          firmId: 'firm_1',
          queryText: 'خسارت تاخیر تادیه',
        })).status,
      ).toBe(401);
      expect(
        (await request(instanceB).post('/api/v1/payments/sandbox/checkout').set('Authorization', `Bearer ${tok}`).send({
          firmId: 'firm_1',
          invoiceId: 'inv_1',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'فاکتور تست',
        })).status,
      ).toBe(401);
    }

    // Fresh token issued AFTER revocation succeeds on both instances
    const reloginA = await request(instanceA)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer tok_user_a_relogin');
    expect(reloginA.status).toBe(200);
    expect(reloginA.body.uid).toBe('uid_user_a');

    const reloginAiB = await request(instanceB)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_user_a_relogin')
      .send(VALID_AI_BODY);
    expect(reloginAiB.status).toBe(200);
  });

  it('4. Persists SINGLE_SESSION and ALL_SESSIONS revocations after simulated full server restart', async () => {
    const harness = buildMultiInstanceHarness();

    await request(harness.instanceA)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send({ scope: 'SINGLE_SESSION' });

    await request(harness.instanceA)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer tok_user_b_s1')
      .send({ scope: 'ALL_SESSIONS' });

    // Create brand-new Express application simulating fresh server process restart
    const restartedServer = harness.createInstance();

    const s1AfterRestart = await request(restartedServer)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer tok_user_a_s1');
    expect(s1AfterRestart.status).toBe(401);
    expect(s1AfterRestart.body.error.code).toBe('TOKEN_REVOKED');

    // Sibling token of user A remains valid post-restart while user B's revoked session stays rejected
    expect(
      (await request(restartedServer).get('/api/v1/auth/session').set('Authorization', 'Bearer tok_user_a_s2')).status,
    ).toBe(200);

    const bAfterRestart = await request(restartedServer)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_user_b_s1')
      .send(VALID_AI_BODY);
    expect(bAfterRestart.status).toBe(401);
    expect(bAfterRestart.body.error.code).toBe('TOKEN_REVOKED');
  });

  it('6. Prevents race conditions under concurrent revokes and mixed cross-instance checks', async () => {
    const harness = buildMultiInstanceHarness();

    // Concurrent mixed SINGLE_SESSION + ALL_SESSIONS calls across Instance A & Instance B
    const concurrentRevokes = await Promise.all([
      request(harness.instanceA)
        .post('/api/v1/auth/session/revoke')
        .set('Authorization', 'Bearer tok_user_a_s1')
        .send({ scope: 'ALL_SESSIONS' }),
      request(harness.instanceB)
        .post('/api/v1/auth/session/revoke')
        .set('Authorization', 'Bearer tok_user_a_s2')
        .send({ scope: 'ALL_SESSIONS' }),
      harness.sharedRevocationStore.revokeAllForUid({
        uid: 'uid_user_a',
        rawToken: 'tok_user_a_s1',
        revokedAtSec: Math.floor(Date.now() / 1000) - 500, // older timestamp must NOT regress cutoff!
      }),
    ]);

    const firstTwo = concurrentRevokes.slice(0, 2) as request.Response[];
    expect(firstTwo.some((r) => r.status === 200)).toBe(true);

    const finalState = harness.sharedRevocationStore.accountStates.get('uid_user_a');
    expect(finalState).toBeTruthy();
    expect(finalState!.tokensValidAfterSec).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) - 5);
    expect(finalState!.sessionVersion).toBeGreaterThanOrEqual(2);

    // Concurrent checks after race all consistently return 401 TOKEN_REVOKED on both instances
    const checkRace = await Promise.all(
      Array.from({ length: 8 }, (_, idx) =>
        request(idx % 2 === 0 ? harness.instanceA : harness.instanceB)
          .get('/api/v1/auth/session')
          .set('Authorization', idx % 2 === 0 ? 'Bearer tok_user_a_s1' : 'Bearer tok_user_a_s2'),
      ),
    );
    for (const res of checkRace) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('TOKEN_REVOKED');
    }
  });

  it('7. Immediately revokes active sessions upon user account suspension across all protected routes and restarts', async () => {
    const harness = buildMultiInstanceHarness();

    // Valid initially
    expect(
      (await request(harness.instanceA).get('/api/v1/auth/session').set('Authorization', 'Bearer tok_user_a_relogin')).status,
    ).toBe(200);

    // Suspend in both trusted user record and persistent revocation state
    harness.authStore.users.set('uid_user_a', { uid: 'uid_user_a', accountStatus: 'SUSPENDED' });
    await harness.sharedRevocationStore.markAccountSuspended({
      uid: 'uid_user_a',
      rawToken: 'tok_user_a_relogin',
      suspended: true,
    });

    const restarted = harness.createInstance();
    const targets: Array<{ method: 'get' | 'post'; path: string; body?: Record<string, unknown> }> = [
      { method: 'get', path: '/api/v1/auth/session' },
      { method: 'post', path: '/api/v1/auth/session/revoke', body: { scope: 'SINGLE_SESSION' } },
      { method: 'post', path: '/api/v1/ai/assistant', body: VALID_AI_BODY },
      {
        method: 'post',
        path: '/api/v1/ocr/extract',
        body: {
          firmId: 'firm_1',
          fileName: 'doc.txt',
          mimeType: 'text/plain',
          base64Data: Buffer.from('test').toString('base64'),
        },
      },
      { method: 'post', path: '/api/v1/rag/query-embed', body: { firmId: 'firm_1', queryText: 'ماده ۱۰ قانون مدنی' } },
      {
        method: 'post',
        path: '/api/v1/notifications/dispatch',
        body: {
          firmId: 'firm_1',
          channel: 'SMS',
          recipientLabel: 'موکل',
          subject: 'اعلان',
          messageBody: 'متن پیام آزمایشی معتبر',
        },
      },
      {
        method: 'post',
        path: '/api/v1/payments/sandbox/checkout',
        body: {
          firmId: 'firm_1',
          invoiceId: 'inv_1',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'پرداخت',
        },
      },
    ];

    for (const target of targets) {
      const req =
        target.method === 'get'
          ? request(restarted).get(target.path)
          : request(restarted).post(target.path).send(target.body ?? {});
      const res = await req.set('Authorization', 'Bearer tok_user_a_relogin');
      expect(res.status, target.path).toBe(403);
      expect(res.body.error.code).toBe('USER_ACCOUNT_INACTIVE');
    }
  });

  it('8. Immediately enforces firm membership revocation across instances while preserving independent active firm membership', async () => {
    const harness = buildMultiInstanceHarness();

    // User A starts with ACTIVE memberships in both firm_1 and firm_2
    expect(
      (await request(harness.instanceA).post('/api/v1/ai/assistant').set('Authorization', 'Bearer tok_user_a_s1').send(VALID_AI_BODY)).status,
    ).toBe(200);

    // Revoke membership in firm_1 ONLY
    const mem1 = harness.authStore.memberships.get('firm_1:uid_user_a')!;
    harness.authStore.memberships.set('firm_1:uid_user_a', { ...mem1, status: 'REVOKED' });
    harness.authStore.userFirmLinks.set('uid_user_a:firm_1', {
      uid: 'uid_user_a',
      firmId: 'firm_1',
      roles: ['FIRM_OWNER'],
      status: 'REVOKED',
    });

    const restarted = harness.createInstance();

    // Access to firm_1 fails immediately on Instance B and restarted server
    const deniedFirm1B = await request(harness.instanceB)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send({ ...VALID_AI_BODY, firmId: 'firm_1' });
    expect(deniedFirm1B.status).toBe(403);
    expect(deniedFirm1B.body.error.code).toBe('FIRM_MEMBERSHIP_INACTIVE');

    const deniedFirm1Restarted = await request(restarted)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send({
        firmId: 'firm_1',
        invoiceId: 'inv_1',
        amount: 1_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'فاکتور موسسه اول',
      });
    expect(deniedFirm1Restarted.status).toBe(403);
    expect(deniedFirm1Restarted.body.error.code).toBe('FIRM_MEMBERSHIP_INACTIVE');

    // Membership in independent firm_2 remains active
    const allowedFirm2 = await request(restarted)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send({ ...VALID_AI_BODY, firmId: 'firm_2' });
    expect(allowedFirm2.status).toBe(200);
  });

  it('9. Fails closed (503 SESSION_REVOCATION_STORE_UNAVAILABLE) when Firestore/store disconnects or non-persistent store used in production', async () => {
    const harness = buildMultiInstanceHarness();
    harness.sharedRevocationStore.unavailable = true;

    const endpoints: Array<{ method: 'get' | 'post'; path: string; body?: Record<string, unknown> }> = [
      { method: 'get', path: '/api/v1/auth/session' },
      { method: 'post', path: '/api/v1/auth/session/revoke', body: { scope: 'SINGLE_SESSION' } },
      { method: 'post', path: '/api/v1/ai/assistant', body: VALID_AI_BODY },
      {
        method: 'post',
        path: '/api/v1/ocr/extract',
        body: {
          firmId: 'firm_1',
          fileName: 'a.txt',
          mimeType: 'text/plain',
          base64Data: Buffer.from('abc').toString('base64'),
        },
      },
      { method: 'post', path: '/api/v1/rag/query-embed', body: { firmId: 'firm_1', queryText: 'قانون مدنی' } },
      {
        method: 'post',
        path: '/api/v1/notifications/dispatch',
        body: { firmId: 'firm_1', channel: 'SMS', recipientLabel: 'موکل', subject: 'تست', messageBody: 'متن پیام آزمایشی' },
      },
      {
        method: 'post',
        path: '/api/v1/payments/sandbox/checkout',
        body: { firmId: 'firm_1', invoiceId: 'inv_1', amount: 1000, currencyUnit: 'IRT', invoiceTitle: 'فاکتور' },
      },
    ];

    for (const ep of endpoints) {
      const res = await (ep.method === 'get'
        ? request(harness.instanceA).get(ep.path)
        : request(harness.instanceA).post(ep.path).send(ep.body ?? {})
      ).set('Authorization', 'Bearer tok_user_a_s1');
      expect(res.status, ep.path).toBe(503);
      expect(res.body.error.code).toBe('SESSION_REVOCATION_STORE_UNAVAILABLE');
    }

    // NODE_ENV=production MUST fail closed when given non-persistent store
    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'production';
      const nonPersistentProdStore = new InMemoryPersistentSessionRevocationStore({
        isPersistent: false,
      });
      const prodApp = createApiApp({
        revocationStore: nonPersistentProdStore,
        authorizationStore: harness.authStore,
        verifyToken: async () => buildTestDecodedToken('uid_user_a'),
      });
      const prodRes = await request(prodApp)
        .get('/api/v1/auth/session')
        .set('Authorization', 'Bearer tok_user_a_s1');
      expect(prodRes.status).toBe(503);
      expect(prodRes.body.error.code).toBe('SESSION_REVOCATION_STORE_UNAVAILABLE');
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('10. Resists auth middleware bypass via URL casing, trailing/duplicate slashes, non-Bearer scheme, and header tricks', async () => {
    const { instanceA } = buildMultiInstanceHarness();
    await request(instanceA)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send({ scope: 'SINGLE_SESSION' });

    // URL casing & trailing slash still hit auth middleware and enforce revocation (no bypass)
    const upperPath = await request(instanceA)
      .get('/API/v1/Auth/Session/')
      .set('Authorization', 'Bearer tok_user_a_s1');
    expect(upperPath.status).toBe(401);
    expect(upperPath.body.error.code).toBe('TOKEN_REVOKED');

    // Duplicate slashes never bypass to return 200
    const doubleSlash = await request(instanceA)
      .get('/api/v1//auth/session')
      .set('Authorization', 'Bearer tok_user_a_s1');
    expect(doubleSlash.status).not.toBe(200);
    expect([401, 404]).toContain(doubleSlash.status);

    // Query-string variation does not bypass revocation
    const withQuery = await request(instanceA)
      .get('/api/v1/auth/session/?bypass=1')
      .set('Authorization', 'Bearer tok_user_a_s1');
    expect(withQuery.status).toBe(401);
    expect(withQuery.body.error.code).toBe('TOKEN_REVOKED');

    // Non-Bearer scheme or lowercase bearer header does not authenticate
    const basicScheme = await request(instanceA)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Basic tok_user_a_s2');
    expect(basicScheme.status).toBe(401);
    expect(basicScheme.body.error.code).toBe('UNAUTHORIZED_MISSING_TOKEN');

    const lowercaseBearer = await request(instanceA)
      .post('/api/v1/ai/assistant')
      .set('authorization', 'bearer tok_user_a_s2')
      .send(VALID_AI_BODY);
    expect(lowercaseBearer.status).toBe(401);
    expect(lowercaseBearer.body.error.code).toBe('UNAUTHORIZED_MISSING_TOKEN');

    // Wrong HTTP method on revoke endpoint never mutates or returns 200
    const wrongMethod = await request(instanceA)
      .get('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer tok_user_a_s2');
    expect(wrongMethod.status).toBe(404);
  });

  it('11. Verifies Firestore REST v1 store transactions, CAS 409 retry, monotonic cutoff, SHA-256 non-plaintext storage, and fail-closed errors', async () => {
    const { fetchImpl, docs } = createStatefulFirestoreRevocationRestFetch({
      conflictOnFirstCommits: 2,
    });
    const store = createFirestoreSessionRevocationStore({
      projectId: 'proj-sec',
      databaseId: 'db-sec',
      fetchImpl,
      maxTxRetries: 6,
    });
    expect(store.isPersistent).toBe(true);

    const rawSecretToken = 'eyJhbGciOiJSUzI1NiJ9.super_secret_bearer_payload.sig';
    const expectedHash = hashBearerToken(rawSecretToken);
    const expectedDocId = buildRevokedTokenDocId(rawSecretToken);

    // Single-session revoke + idempotent duplicate revoke
    const rec1 = await store.revokeToken({ rawToken: rawSecretToken, uid: 'uid_rest_1' });
    const rec2 = await store.revokeToken({ rawToken: rawSecretToken, uid: 'uid_rest_1' });
    expect(rec1.revocationId).toBe(expectedDocId);
    expect(rec1.tokenHash).toBe(expectedHash);
    expect(rec2.revocationId).toBe(expectedDocId);

    // Ensure plaintext Bearer token is NEVER stored anywhere in Firestore document keys or fields
    const serializedStore = JSON.stringify(Array.from(docs.entries()));
    expect(serializedStore).not.toContain(rawSecretToken);
    expect(serializedStore).toContain(expectedHash);

    const decodedSingle = buildTestDecodedToken('uid_rest_1', { iat: 1700000000 });
    expect(await store.inspectRevocationReason(rawSecretToken, decodedSingle)).toBe(
      'SINGLE_SESSION_REVOKED',
    );
    expect(await store.isRevoked(rawSecretToken, decodedSingle)).toBe(true);

    // ALL_SESSIONS transactional CAS survives 409 ABORTED retries and stays monotonic
    const state1 = await store.revokeAllForUid({
      uid: 'uid_rest_1',
      rawToken: 'tok_second_session',
      revokedAtSec: 1700000500,
    });
    expect(state1.tokensValidAfterSec).toBe(1700000500);
    expect(state1.sessionVersion).toBe(1);

    // Regressing timestamp (1700000100 < 1700000500) must NOT move cutoff backward
    const state2 = await store.revokeAllForUid({
      uid: 'uid_rest_1',
      rawToken: 'tok_second_session',
      revokedAtSec: 1700000100,
    });
    expect(state2.tokensValidAfterSec).toBe(1700000500);
    expect(state2.sessionVersion).toBe(2);

    // Concurrent transactional ALL_SESSIONS writes serialize via updateTime CAS
    await Promise.all([
      store.revokeAllForUid({ uid: 'uid_rest_1', rawToken: 'tok_a', revokedAtSec: 1700000900 }),
      store.revokeAllForUid({ uid: 'uid_rest_1', rawToken: 'tok_b', revokedAtSec: 1700000950 }),
    ]);
    const olderTok = buildTestDecodedToken('uid_rest_1', { iat: 1700000920 });
    const newerTok = buildTestDecodedToken('uid_rest_1', { iat: 1700000999 });
    expect(await store.inspectRevocationReason('tok_c', olderTok)).toBe('ALL_SESSIONS_REVOKED');
    expect(await store.inspectRevocationReason('tok_d', newerTok)).toBe('ACTIVE');

    // Corrupt account_state document in Firestore fails closed
    docs.set('users/uid_rest_1/revocations/account_state', {
      fields: {
        revocationId: { stringValue: 'account_state' },
        uid: { stringValue: 'uid_other_hijacked' },
        scope: { stringValue: 'ALL_SESSIONS' },
        tokensValidAfterSec: { integerValue: '100' },
        sessionVersion: { integerValue: '1' },
        accountSuspended: { booleanValue: false },
      },
      updateTime: '2026-12-09T00:00:99.000000Z',
    });
    await expect(store.inspectRevocationReason('tok_d', newerTok)).rejects.toBeInstanceOf(
      SessionRevocationStoreUnavailableError,
    );

    // Unavailable HTTP 503 / 403 / network error all fail closed with SessionRevocationStoreUnavailableError
    const downStore503 = createFirestoreSessionRevocationStore({
      projectId: 'proj-sec',
      databaseId: 'db-sec',
      fetchImpl: createStatefulFirestoreRevocationRestFetch({ forceStatus: 503 }).fetchImpl,
    });
    await expect(downStore503.isRevoked('tok_d', newerTok)).rejects.toBeInstanceOf(
      SessionRevocationStoreUnavailableError,
    );
    await expect(
      downStore503.revokeToken({ rawToken: 'tok_d', uid: 'uid_rest_1' }),
    ).rejects.toBeInstanceOf(SessionRevocationStoreUnavailableError);

    const netErrStore = createFirestoreSessionRevocationStore({
      projectId: 'proj-sec',
      databaseId: 'db-sec',
      fetchImpl: async () => {
        throw new Error('ECONNRESET secret-cred=do-not-leak');
      },
    });
    await expect(
      netErrStore.revokeAllForUid({ uid: 'uid_rest_1', rawToken: 'tok_d' }),
    ).rejects.toBeInstanceOf(SessionRevocationStoreUnavailableError);
  });

  it('12. Preserves normal payment sandbox checkout & verify and valid multi-endpoint flows with active persistent revocation store', async () => {
    const { instanceA, instanceB } = buildMultiInstanceHarness();

    const checkout = await request(instanceA)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_user_a_s1')
      .send({
        firmId: 'firm_1',
        invoiceId: 'inv_1',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'حق‌المشاوره فعال',
      });
    expect(checkout.status).toBe(200);

    const verify = await request(instanceB)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer tok_user_a_s2')
      .send({
        sessionToken: checkout.body.sessionToken,
        simulateOutcome: 'SUCCEED',
      });
    expect(verify.status).toBe(200);
    expect(verify.body.status).toBe('VERIFIED_SANDBOX');
  });

  it('13 & 14. Admin account lifecycle endpoint authorizes platform admins, atomically suspends & reactivates users, keeps pre-reactivation tokens revoked, and accepts fresh tokens across restarts', async () => {
    const authStore = new InMemoryAuthorizationStore({
      users: [
        { uid: 'uid_user_a', accountStatus: 'ACTIVE' },
        { uid: 'uid_user_b', accountStatus: 'ACTIVE' },
        { uid: 'uid_sys_admin', accountStatus: 'ACTIVE' },
      ],
      systemAdmins: [
        { uid: 'uid_sys_admin', role: 'PLATFORM_SUPER_ADMIN', active: true },
      ],
      firms: [{ firmId: 'firm_1', ownerUid: 'uid_user_a', status: 'ACTIVE', currencyUnit: 'IRT' }],
      memberships: [
        {
          uid: 'uid_user_a',
          firmId: 'firm_1',
          firmOwnerUid: 'uid_user_a',
          roles: ['FIRM_OWNER'],
          status: 'ACTIVE',
        },
        {
          uid: 'uid_user_b',
          firmId: 'firm_1',
          firmOwnerUid: 'uid_user_a',
          roles: ['LAWYER'],
          status: 'ACTIVE',
        },
      ],
    });
    const sharedRevocationStore = new InMemoryPersistentSessionRevocationStore({
      authorizationStore: authStore,
    });
    const baseSec = Math.floor(Date.now() / 1000);
    const tokenMap = new Map<string, DecodedIdToken>([
      ['tok_sys_admin', buildTestDecodedToken('uid_sys_admin', { iat: baseSec - 60, auth_time: baseSec - 60 })],
      ['tok_user_a_old', buildTestDecodedToken('uid_user_a', { iat: baseSec - 120, auth_time: baseSec - 120 })],
      ['tok_user_a_fresh', buildTestDecodedToken('uid_user_a', { iat: baseSec + 120, auth_time: baseSec + 120 })],
      ['tok_user_b', buildTestDecodedToken('uid_user_b', { iat: baseSec - 60, auth_time: baseSec - 60 })],
    ]);
    const makeApp = () =>
      createApiApp({
        revocationStore: sharedRevocationStore,
        authorizationStore: authStore,
        verifyToken: async (tok) => {
          const d = tokenMap.get(tok);
          if (!d) throw new Error('Invalid token');
          return d;
        },
        aiAssistantRunner: async () => ({
          modelName: 'gemini-4-hydrogen',
          answerFa: 'پاسخ معتبر',
          citations: [],
          riskCaveatsFa: [],
          recommendedNextStepsFa: [],
          needsHumanReview: true,
          sanitizedSnippetsCount: 0,
        }),
      });

    const instanceA = makeApp();
    const instanceB = makeApp();

    // Non-platform-admin (even FIRM_OWNER or LAWYER) cannot suspend/reactivate users
    const nonAdminSuspend = await request(instanceA)
      .post('/api/v1/admin/users/uid_user_b/account-status')
      .set('Authorization', 'Bearer tok_user_a_old')
      .send({ accountStatus: 'SUSPENDED' });
    expect(nonAdminSuspend.status).toBe(403);
    expect(nonAdminSuspend.body.error.code).toBe('PLATFORM_ADMIN_REQUIRED');

    // Admin cannot self-modify own status
    const selfModify = await request(instanceA)
      .post('/api/v1/admin/users/uid_sys_admin/account-status')
      .set('Authorization', 'Bearer tok_sys_admin')
      .send({ accountStatus: 'SUSPENDED' });
    expect(selfModify.status).toBe(400);
    expect(selfModify.body.error.code).toBe('CANNOT_MODIFY_OWN_ACCOUNT_STATUS');

    // Unknown target UID returns 404 USER_NOT_FOUND
    const unknownTarget = await request(instanceA)
      .post('/api/v1/admin/users/uid_nonexistent_user/account-status')
      .set('Authorization', 'Bearer tok_sys_admin')
      .send({ accountStatus: 'SUSPENDED' });
    expect(unknownTarget.status).toBe(404);
    expect(unknownTarget.body.error.code).toBe('USER_NOT_FOUND');

    // Inactive systemAdmins record fails authorization
    authStore.systemAdmins.set('uid_sys_admin', {
      uid: 'uid_sys_admin',
      role: 'PLATFORM_SUPER_ADMIN',
      active: false,
    });
    const inactiveAdminCall = await request(instanceA)
      .post('/api/v1/admin/users/uid_user_a/account-status')
      .set('Authorization', 'Bearer tok_sys_admin')
      .send({ accountStatus: 'SUSPENDED' });
    expect(inactiveAdminCall.status).toBe(403);
    expect(inactiveAdminCall.body.error.code).toBe('PLATFORM_ADMIN_REQUIRED');
    authStore.systemAdmins.set('uid_sys_admin', {
      uid: 'uid_sys_admin',
      role: 'PLATFORM_SUPER_ADMIN',
      active: true,
    });

    // Authorized platform admin suspends uid_user_a on Instance A
    const suspendRes = await request(instanceA)
      .post('/api/v1/admin/users/uid_user_a/account-status')
      .set('Authorization', 'Bearer tok_sys_admin')
      .send({ accountStatus: 'SUSPENDED', reason: 'تعلیق اداری برای بررسی انطباق' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.accountStatus).toBe('SUSPENDED');
    expect(suspendRes.body.accountSuspended).toBe(true);
    expect(authStore.users.get('uid_user_a')?.accountStatus).toBe('SUSPENDED');
    expect(sharedRevocationStore.accountStates.get('uid_user_a')?.accountSuspended).toBe(true);

    // Suspended user blocked across Instance B and restarted server even on fresh token timestamp
    for (const tok of ['tok_user_a_old', 'tok_user_a_fresh']) {
      const blockedSess = await request(instanceB)
        .get('/api/v1/auth/session')
        .set('Authorization', `Bearer ${tok}`);
      expect(blockedSess.status).toBe(403);
      expect(blockedSess.body.error.code).toBe('USER_ACCOUNT_INACTIVE');
    }

    // Platform admin reactivates uid_user_a on Instance B
    const reactivateRes = await request(instanceB)
      .post('/api/v1/admin/users/uid_user_a/account-status')
      .set('Authorization', 'Bearer tok_sys_admin')
      .send({ accountStatus: 'ACTIVE', reason: 'پایان بررسی و رفع تعلیق' });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.accountStatus).toBe('ACTIVE');
    expect(reactivateRes.body.accountSuspended).toBe(false);
    expect(reactivateRes.body.tokensValidAfterSec).toBeGreaterThanOrEqual(suspendRes.body.tokensValidAfterSec);
    expect(reactivateRes.body.sessionVersion).toBeGreaterThan(suspendRes.body.sessionVersion);
    expect(authStore.users.get('uid_user_a')?.accountStatus).toBe('ACTIVE');
    expect(sharedRevocationStore.accountStates.get('uid_user_a')?.accountSuspended).toBe(false);

    // Pre-reactivation token MUST remain rejected (monotonic cutoff) across restarted server
    const restarted = makeApp();
    const oldAfterReactivate = await request(restarted)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer tok_user_a_old');
    expect(oldAfterReactivate.status).toBe(401);
    expect(oldAfterReactivate.body.error.code).toBe('TOKEN_REVOKED');

    // Fresh post-reactivation token succeeds cleanly on restarted server & protected routes
    const freshSession = await request(restarted)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer tok_user_a_fresh');
    expect(freshSession.status).toBe(200);

    const freshAi = await request(restarted)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer tok_user_a_fresh')
      .send(VALID_AI_BODY);
    expect(freshAi.status).toBe(200);
  });

  it('15. Firestore REST v1 store atomically suspends & reactivates users/{uid} + account_state while preserving monotonic tokensValidAfterSec', async () => {
    const { fetchImpl, docs } = createStatefulFirestoreRevocationRestFetch({
      conflictOnFirstCommits: 1,
    });
    const store = createFirestoreSessionRevocationStore({
      projectId: 'proj-sec',
      databaseId: 'db-sec',
      fetchImpl,
      maxTxRetries: 6,
    });

    docs.set('users/uid_target_rest', {
      fields: {
        uid: { stringValue: 'uid_target_rest' },
        displayName: { stringValue: 'وکیل آزمایشی' },
        workspacePreference: { stringValue: 'LAWYER' },
        accountStatus: { stringValue: 'ACTIVE' },
      },
      updateTime: '2026-12-09T00:00:00.000000Z',
    });

    // Missing target user returns AccountLifecycleTargetNotFoundError
    await expect(
      store.setAccountLifecycleState({
        targetUid: 'uid_does_not_exist',
        actorRawToken: 'tok_admin_rest',
        accountStatus: 'SUSPENDED',
      }),
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });

    // Suspend atomically updates BOTH users/uid and revocations/account_state
    const suspended = await store.setAccountLifecycleState({
      targetUid: 'uid_target_rest',
      actorRawToken: 'tok_admin_rest',
      accountStatus: 'SUSPENDED',
      revokedAtSec: 1700002000,
    });
    expect(suspended.accountStatus).toBe('SUSPENDED');
    expect(suspended.accountSuspended).toBe(true);
    expect(suspended.tokensValidAfterSec).toBe(1700002000);
    expect(docs.get('users/uid_target_rest')?.fields.accountStatus).toEqual({ stringValue: 'SUSPENDED' });
    expect(docs.get('users/uid_target_rest')?.fields.displayName).toEqual({ stringValue: 'وکیل آزمایشی' });

    // Old or new token during suspension sees ACCOUNT_SUSPENDED
    const tokDuringSuspend = buildTestDecodedToken('uid_target_rest', { iat: 1700001900 });
    expect(await store.inspectRevocationReason('tok_suspended_1', tokDuringSuspend)).toBe(
      'ACCOUNT_SUSPENDED',
    );

    // Reactivate atomically transitions SUSPENDED -> ACTIVE and accountSuspended true -> false
    const reactivated = await store.setAccountLifecycleState({
      targetUid: 'uid_target_rest',
      actorRawToken: 'tok_admin_rest',
      accountStatus: 'ACTIVE',
      revokedAtSec: 1700002100,
    });
    expect(reactivated.accountStatus).toBe('ACTIVE');
    expect(reactivated.accountSuspended).toBe(false);
    expect(reactivated.tokensValidAfterSec).toBe(1700002100);
    expect(reactivated.sessionVersion).toBe(2);
    expect(docs.get('users/uid_target_rest')?.fields.accountStatus).toEqual({ stringValue: 'ACTIVE' });

    // Pre-reactivation token (iat=1700002050 <= 1700002100) stays revoked; fresh token (iat=1700002200) succeeds
    const preReactivationTok = buildTestDecodedToken('uid_target_rest', { iat: 1700002050 });
    const postReactivationTok = buildTestDecodedToken('uid_target_rest', { iat: 1700002200 });
    expect(await store.inspectRevocationReason('tok_old', preReactivationTok)).toBe(
      'ALL_SESSIONS_REVOKED',
    );
    expect(await store.inspectRevocationReason('tok_new', postReactivationTok)).toBe('ACTIVE');

    // markAccountSuspended(false) directly also transitions true -> false cleanly
    await store.markAccountSuspended({
      uid: 'uid_target_rest',
      rawToken: 'tok_admin_rest',
      suspended: true,
      revokedAtSec: 1700002300,
    });
    const cleared = await store.markAccountSuspended({
      uid: 'uid_target_rest',
      rawToken: 'tok_admin_rest',
      suspended: false,
      revokedAtSec: 1700002400,
    });
    expect(cleared.accountSuspended).toBe(false);
    expect(cleared.tokensValidAfterSec).toBe(1700002400);
  });
});

describe('Execution Block 04 Part A — Stale Admin Claim Elimination & Fail-Closed Malformed Account State', () => {
  it('A1. Never grants system-admin privileges from platformAdmin token claim alone and enforces active /systemAdmins/{uid}', async () => {
    const baseSec = Math.floor(Date.now() / 1000);
    const authStore = new InMemoryAuthorizationStore({
      users: [
        { uid: 'uid_admin_claimed', accountStatus: 'ACTIVE' },
        { uid: 'uid_target', accountStatus: 'ACTIVE' },
      ],
      systemAdmins: [],
    });
    const revocationStore = new InMemoryPersistentSessionRevocationStore({
      authorizationStore: authStore,
    });

    const tokenMap = new Map<string, DecodedIdToken>([
      [
        'tok_with_claim',
        buildTestDecodedToken('uid_admin_claimed', {
          iat: baseSec - 30,
          platformAdmin: true,
        } as Partial<DecodedIdToken>),
      ],
      [
        'tok_no_claim',
        buildTestDecodedToken('uid_admin_claimed', {
          iat: baseSec - 30,
        }),
      ],
    ]);

    const app = createApiApp({
      revocationStore,
      authorizationStore: authStore,
      verifyToken: async (tok) => {
        const d = tokenMap.get(tok);
        if (!d) throw new Error('Invalid token');
        return d;
      },
    });

    // 1. Valid platformAdmin claim + MISSING systemAdmins record -> MUST reject 403
    const missingDocRes = await request(app)
      .post('/api/v1/admin/users/uid_target/account-status')
      .set('Authorization', 'Bearer tok_with_claim')
      .send({ accountStatus: 'SUSPENDED' });
    expect(missingDocRes.status).toBe(403);
    expect(missingDocRes.body.error.code).toBe('PLATFORM_ADMIN_REQUIRED');

    // 2. Valid platformAdmin claim + INACTIVE systemAdmins record -> MUST reject 403
    authStore.systemAdmins.set('uid_admin_claimed', {
      uid: 'uid_admin_claimed',
      role: 'PLATFORM_SUPER_ADMIN',
      active: false,
    });
    const inactiveDocRes = await request(app)
      .post('/api/v1/admin/users/uid_target/account-status')
      .set('Authorization', 'Bearer tok_with_claim')
      .send({ accountStatus: 'SUSPENDED' });
    expect(inactiveDocRes.status).toBe(403);
    expect(inactiveDocRes.body.error.code).toBe('PLATFORM_ADMIN_REQUIRED');

    // 3. Valid platformAdmin claim + WRONG role -> MUST reject 403
    authStore.systemAdmins.set('uid_admin_claimed', {
      uid: 'uid_admin_claimed',
      role: 'SUPPORT_ADMIN' as 'PLATFORM_SUPER_ADMIN',
      active: true,
    });
    const wrongRoleRes = await request(app)
      .post('/api/v1/admin/users/uid_target/account-status')
      .set('Authorization', 'Bearer tok_with_claim')
      .send({ accountStatus: 'SUSPENDED' });
    expect(wrongRoleRes.status).toBe(403);
    expect(wrongRoleRes.body.error.code).toBe('PLATFORM_ADMIN_REQUIRED');

    // 4. Valid platformAdmin claim + valid ACTIVE systemAdmins record -> authorized 200
    authStore.systemAdmins.set('uid_admin_claimed', {
      uid: 'uid_admin_claimed',
      role: 'PLATFORM_SUPER_ADMIN',
      active: true,
    });
    const activeWithClaimRes = await request(app)
      .post('/api/v1/admin/users/uid_target/account-status')
      .set('Authorization', 'Bearer tok_with_claim')
      .send({ accountStatus: 'SUSPENDED' });
    expect(activeWithClaimRes.status).toBe(200);
    expect(activeWithClaimRes.body.accountStatus).toBe('SUSPENDED');

    // 5. No platformAdmin claim + valid ACTIVE systemAdmins record -> follows authoritative DB policy (authorized 200)
    const noClaimActiveRes = await request(app)
      .post('/api/v1/admin/users/uid_target/account-status')
      .set('Authorization', 'Bearer tok_no_claim')
      .send({ accountStatus: 'ACTIVE' });
    expect(noClaimActiveRes.status).toBe(200);
    expect(noClaimActiveRes.body.accountStatus).toBe('ACTIVE');

    // 6. Deactivated systemAdmins record immediately rejects next call even with cached valid claim
    authStore.systemAdmins.set('uid_admin_claimed', {
      uid: 'uid_admin_claimed',
      role: 'PLATFORM_SUPER_ADMIN',
      active: false,
    });
    const deactivatedRes = await request(app)
      .post('/api/v1/admin/users/uid_target/account-status')
      .set('Authorization', 'Bearer tok_with_claim')
      .send({ accountStatus: 'SUSPENDED' });
    expect(deactivatedRes.status).toBe(403);
    expect(deactivatedRes.body.error.code).toBe('PLATFORM_ADMIN_REQUIRED');

    // 7. SystemAdmin backend unavailable -> fails closed 503 even with platformAdmin claim
    const prevGetAdmin = authStore.getSystemAdmin.bind(authStore);
    authStore.getSystemAdmin = async () => ({ status: 'UNAVAILABLE' });
    const unavailableRes = await request(app)
      .post('/api/v1/admin/users/uid_target/account-status')
      .set('Authorization', 'Bearer tok_with_claim')
      .send({ accountStatus: 'SUSPENDED' });
    expect(unavailableRes.status).toBe(503);
    expect(unavailableRes.body.error.code).toBe('AUTHORIZATION_BACKEND_UNAVAILABLE');
    authStore.getSystemAdmin = prevGetAdmin;
  });

  it('A2. Fails closed on missing/malformed account_state fields (never defaults missing accountSuspended to active)', async () => {
    const validBase = {
      revocationId: 'account_state',
      uid: 'uid_malformed_1',
      scope: 'ACCOUNT_STATE',
      tokensValidAfterSec: 1700000000,
      sessionVersion: 2,
      accountSuspended: false,
      revokedAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    };

    // Valid active & suspended records parse cleanly
    expect(parseAccountStateRecord(validBase, 'uid_malformed_1')).toEqual({
      uid: 'uid_malformed_1',
      tokensValidAfterSec: 1700000000,
      sessionVersion: 2,
      accountSuspended: false,
      updatedAtIso: '2026-12-10T00:00:00.000Z',
    });
    expect(
      parseAccountStateRecord({ ...validBase, accountSuspended: true }, 'uid_malformed_1')
        ?.accountSuspended,
    ).toBe(true);

    // Missing accountSuspended MUST return null (never default to false)
    const { accountSuspended: _omitted, ...missingSuspended } = validBase;
    expect(parseAccountStateRecord(missingSuspended, 'uid_malformed_1')).toBeNull();

    // Invalid accountSuspended types
    expect(parseAccountStateRecord({ ...validBase, accountSuspended: 'false' }, 'uid_malformed_1')).toBeNull();
    expect(parseAccountStateRecord({ ...validBase, accountSuspended: 0 }, 'uid_malformed_1')).toBeNull();
    expect(parseAccountStateRecord({ ...validBase, accountSuspended: null }, 'uid_malformed_1')).toBeNull();

    // Missing or invalid tokensValidAfterSec / sessionVersion / timestamps / scope / extra fields
    const { tokensValidAfterSec: _tva, ...missingCutoff } = validBase;
    expect(parseAccountStateRecord(missingCutoff, 'uid_malformed_1')).toBeNull();
    expect(parseAccountStateRecord({ ...validBase, tokensValidAfterSec: -1 }, 'uid_malformed_1')).toBeNull();
    expect(parseAccountStateRecord({ ...validBase, sessionVersion: 0 }, 'uid_malformed_1')).toBeNull();
    expect(parseAccountStateRecord({ ...validBase, sessionVersion: '2' }, 'uid_malformed_1')).toBeNull();
    expect(parseAccountStateRecord({ ...validBase, scope: 'SINGLE_SESSION' }, 'uid_malformed_1')).toBeNull();
    expect(parseAccountStateRecord({ ...validBase, updatedAt: 'not-a-date' }, 'uid_malformed_1')).toBeNull();
    expect(parseAccountStateRecord({ ...validBase, extraTamperField: true }, 'uid_malformed_1')).toBeNull();

    // Runtime store & API fail-closed verification against Firestore REST docs missing accountSuspended
    const { fetchImpl, docs } = createStatefulFirestoreRevocationRestFetch();
    const store = createFirestoreSessionRevocationStore({
      projectId: 'proj-sec',
      databaseId: 'db-sec',
      fetchImpl,
    });
    const decodedFresh = buildTestDecodedToken('uid_malformed_1', { iat: 1700000500 });

    docs.set('users/uid_malformed_1/revocations/account_state', {
      fields: {
        revocationId: { stringValue: 'account_state' },
        uid: { stringValue: 'uid_malformed_1' },
        scope: { stringValue: 'ACCOUNT_STATE' },
        tokensValidAfterSec: { integerValue: '1700000000' },
        sessionVersion: { integerValue: '2' },
        // accountSuspended intentionally missing!
        revokedAt: { timestampValue: '2026-12-10T00:00:00.000Z' },
        updatedAt: { timestampValue: '2026-12-10T00:00:00.000Z' },
      },
      updateTime: '2026-12-10T00:00:00.000Z',
    });

    await expect(store.inspectRevocationReason('tok_test', decodedFresh)).rejects.toBeInstanceOf(
      SessionRevocationStoreUnavailableError,
    );
    await expect(store.isRevoked('tok_test', decodedFresh)).rejects.toBeInstanceOf(
      SessionRevocationStoreUnavailableError,
    );

    const authStore = new InMemoryAuthorizationStore({
      users: [{ uid: 'uid_malformed_1', accountStatus: 'ACTIVE' }],
    });
    const app = createApiApp({
      revocationStore: store,
      authorizationStore: authStore,
      verifyToken: async () => decodedFresh,
    });
    const res = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer tok_test');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('SESSION_REVOCATION_STORE_UNAVAILABLE');

    // Valid suspended record blocks with 401 TOKEN_REVOKED / ACCOUNT_SUSPENDED
    docs.set('users/uid_malformed_1/revocations/account_state', {
      fields: {
        revocationId: { stringValue: 'account_state' },
        uid: { stringValue: 'uid_malformed_1' },
        scope: { stringValue: 'ACCOUNT_STATE' },
        tokensValidAfterSec: { integerValue: '1700000000' },
        sessionVersion: { integerValue: '2' },
        accountSuspended: { booleanValue: true },
        revokedAt: { timestampValue: '2026-12-10T00:00:00.000Z' },
        updatedAt: { timestampValue: '2026-12-10T00:00:00.000Z' },
      },
      updateTime: '2026-12-10T00:00:01.000Z',
    });
    expect(await store.inspectRevocationReason('tok_test', decodedFresh)).toBe('ACCOUNT_SUSPENDED');

    // Valid active record permits fresh token
    docs.set('users/uid_malformed_1/revocations/account_state', {
      fields: {
        revocationId: { stringValue: 'account_state' },
        uid: { stringValue: 'uid_malformed_1' },
        scope: { stringValue: 'ACCOUNT_STATE' },
        tokensValidAfterSec: { integerValue: '1700000000' },
        sessionVersion: { integerValue: '2' },
        accountSuspended: { booleanValue: false },
        revokedAt: { timestampValue: '2026-12-10T00:00:00.000Z' },
        updatedAt: { timestampValue: '2026-12-10T00:00:00.000Z' },
      },
      updateTime: '2026-12-10T00:00:02.000Z',
    });
    expect(await store.inspectRevocationReason('tok_test', decodedFresh)).toBe('ACTIVE');
  });
});
