import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import {
  createFirestorePaymentSessionStore,
  createPaymentGateway,
} from '../src/server/lib/paymentGateway.ts';
import type { TokenVerifier } from '../src/server/middleware/requireFirebaseAuth.ts';
import {
  buildTestDecodedToken,
  createSimpleFirmAuthStore,
  InMemoryAtomicPaymentSessionStore,
  InMemoryAuthorizationStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

function makeVerifier(uid: string, email: string): TokenVerifier {
  return async (): Promise<DecodedIdToken> => buildTestDecodedToken(uid, { email });
}

function createPaymentHarness(options?: {
  uid?: string;
  roles?: Array<'FIRM_OWNER' | 'LAWYER' | 'FINANCE_OFFICER' | 'SECRETARY' | 'INTERN' | 'CLIENT'>;
  sessionStore?: InMemoryAtomicPaymentSessionStore;
}) {
  const uid = options?.uid ?? 'usr_client_1';
  const roles = options?.roles ?? ['CLIENT'];
  const authStore = createSimpleFirmAuthStore({
    uid,
    firmId: 'firm_demo',
    firmOwnerUid: 'usr_owner_1',
    roles,
    invoiceId: 'inv_demo',
    installmentIds: ['inst_1', 'inst_2'],
    linkedClientPortalUid: uid,
  });
  const sessionStore = options?.sessionStore ?? new InMemoryAtomicPaymentSessionStore();
  const revocationStore = new InMemoryPersistentSessionRevocationStore();
  const gateway = createPaymentGateway({ sessionStore });
  const app = createApiApp({
    verifyToken: makeVerifier(uid, `${uid}@example.com`),
    revocationStore,
    authorizationStore: authStore,
    paymentGateway: gateway,
  });
  return { app, authStore, sessionStore, revocationStore, gateway };
}

/**
 * Stateful Firestore REST v1 simulator enforcing optimistic concurrency control
 * (`currentDocument.exists: false` on create, `currentDocument.updateTime` CAS on commit)
 * to directly verify `createFirestorePaymentSessionStore` transaction semantics.
 */
function createMockFirestoreRestFetch() {
  interface StoredDoc {
    fields: Record<string, unknown>;
    updateTime: string;
  }
  const docs = new Map<string, StoredDoc>();
  const activeTransactions = new Map<string, { readSnapshotUpdateTime?: string }>();
  let versionCounter = 1;
  let txCounter = 1;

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
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();
    const authHeader =
      (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
    if (!authHeader.startsWith('Bearer ') || authHeader === 'Bearer bad_token') {
      return new Response(JSON.stringify({ error: { status: 'PERMISSION_DENIED' } }), {
        status: 403,
      });
    }

    if (url.endsWith(':beginTransaction') && method === 'POST') {
      const txId = `tx_${txCounter++}`;
      activeTransactions.set(txId, {});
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
      const write = body.writes?.[0];
      if (!write) {
        return new Response(JSON.stringify({ error: { status: 'INVALID_ARGUMENT' } }), {
          status: 400,
        });
      }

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

      const mergedFields: Record<string, unknown> = {
        ...(existing?.fields ?? {}),
        ...write.update.fields,
      };
      for (const transform of write.updateTransforms ?? []) {
        if (transform.setToServerValue === 'REQUEST_TIME') {
          mergedFields[transform.fieldPath] = { timestampValue: new Date().toISOString() };
        }
      }
      const nextUpdateTime = `2026-12-09T00:00:0${versionCounter++}.000000Z`;
      docs.set(path, { fields: mergedFields, updateTime: nextUpdateTime });

      if (body.transaction) activeTransactions.delete(body.transaction);
      return new Response(JSON.stringify({ writeResults: [{ updateTime: nextUpdateTime }] }), {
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

afterEach(() => {
  vi.useRealTimers();
});

describe('Execution Block 02 — Payment Sandbox Integrity, Atomic Replay Protection & Persistent Sessions', () => {
  it('rejects unauthenticated requests to checkout and verify with 401', async () => {
    const app = createApiApp({
      paymentGateway: createPaymentGateway({ sessionStore: new InMemoryAtomicPaymentSessionStore() }),
    });
    const res1 = await request(app).post('/api/v1/payments/sandbox/checkout').send({
      firmId: 'firm_1',
      invoiceId: 'inv_1',
      amount: 1_000_000,
      currencyUnit: 'IRT',
      invoiceTitle: 'حق‌المشاوره',
    });
    expect(res1.status).toBe(401);

    const res2 = await request(app).post('/api/v1/payments/sandbox/verify').send({
      sessionToken: 'a'.repeat(32),
      simulateOutcome: 'SUCCEED',
    });
    expect(res2.status).toBe(401);
  });

  it('1. Rejects tampered session tokens (signature, payload, and persisted mismatch) with 400 INVALID_SANDBOX_TOKEN', async () => {
    const { app, sessionStore } = createPaymentHarness();
    const checkoutRes = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'حق‌الوکاله',
      });
    expect(checkoutRes.status).toBe(200);
    const token = String(checkoutRes.body.sessionToken);
    const sessionId = String(checkoutRes.body.sessionId);

    // 1a. Signature tampered
    const sigTampered = `${token.slice(0, -4)}XXXX`;
    const r1 = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: sigTampered, simulateOutcome: 'SUCCEED' });
    expect(r1.status).toBe(400);
    expect(r1.body.error.code).toBe('INVALID_SANDBOX_TOKEN');

    // 1b. Payload tampered while keeping original signature
    const [, sigPart] = token.split('.');
    const forgedBody = Buffer.from(
      JSON.stringify({
        sessionId,
        uid: 'usr_client_1',
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 1,
        currencyUnit: 'IRT',
        exp: Date.now() + 60_000,
      }),
      'utf8',
    ).toString('base64url');
    const r2 = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: `${forgedBody}.${sigPart}`, simulateOutcome: 'SUCCEED' });
    expect(r2.status).toBe(400);
    expect(r2.body.error.code).toBe('INVALID_SANDBOX_TOKEN');

    // 1c. Persisted session amount mutated out-of-band -> mismatch against signed token
    const stored = sessionStore.sessions.get(`firm_demo:${sessionId}`)!;
    sessionStore.sessions.set(`firm_demo:${sessionId}`, { ...stored, amount: 999 });
    const r3 = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: token, simulateOutcome: 'SUCCEED' });
    expect(r3.status).toBe(400);
    expect(r3.body.error.code).toBe('INVALID_SANDBOX_TOKEN');
  });

  it('2. Rejects token belonging to another user with 400 INVALID_SANDBOX_TOKEN', async () => {
    const sharedSessionStore = new InMemoryAtomicPaymentSessionStore();
    const sharedGateway = createPaymentGateway({ sessionStore: sharedSessionStore });
    const authStore = createSimpleFirmAuthStore({
      uid: 'usr_client_1',
      firmId: 'firm_demo',
      firmOwnerUid: 'usr_owner_1',
      roles: ['CLIENT'],
      invoiceId: 'inv_demo',
    });
    authStore.users.set('usr_attacker_2', { uid: 'usr_attacker_2', accountStatus: 'ACTIVE' });
    const sharedRevocationStore = new InMemoryPersistentSessionRevocationStore();
    const clientApp = createApiApp({
      verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
      revocationStore: sharedRevocationStore,
      authorizationStore: authStore,
      paymentGateway: sharedGateway,
    });
    const otherUserApp = createApiApp({
      verifyToken: makeVerifier('usr_attacker_2', 'attacker@example.com'),
      revocationStore: sharedRevocationStore,
      authorizationStore: authStore,
      paymentGateway: sharedGateway,
    });

    const checkoutRes = await request(clientApp)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 1_500_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'قسط حق‌الوکاله',
      });
    expect(checkoutRes.status).toBe(200);

    const replayByOtherUser = await request(otherUserApp)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_other')
      .send({
        sessionToken: checkoutRes.body.sessionToken,
        simulateOutcome: 'SUCCEED',
      });
    expect(replayByOtherUser.status).toBe(400);
    expect(replayByOtherUser.body.error.code).toBe('INVALID_SANDBOX_TOKEN');
  });

  it('3. Rejects expired checkout session token with 400 SANDBOX_SESSION_EXPIRED', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-09T10:00:00.000Z'));

    const { app } = createPaymentHarness();
    const checkoutRes = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'پرداخت آزمایشی',
      });
    expect(checkoutRes.status).toBe(200);

    // Advance past 15-minute session TTL
    vi.advanceTimersByTime(16 * 60 * 1000);

    const verifyExpired = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: checkoutRes.body.sessionToken,
        simulateOutcome: 'SUCCEED',
      });
    expect(verifyExpired.status).toBe(400);
    expect(verifyExpired.body.error.code).toBe('SANDBOX_SESSION_EXPIRED');
  });

  it('4. Rejects replay of consumed session token (SUCCEED & FAIL) with 409 SANDBOX_SESSION_ALREADY_CONSUMED', async () => {
    const { app } = createPaymentHarness();

    const c1 = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 2_500_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'قسط اول',
      });
    expect(c1.status).toBe(200);

    const v1 = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: c1.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(v1.status).toBe(200);
    expect(v1.body.status).toBe('VERIFIED_SANDBOX');
    expect(v1.body.trackingRef).toMatch(/^TRK-SBX-/);

    const replay1 = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: c1.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(replay1.status).toBe(409);
    expect(replay1.body.error.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');

    // FAIL simulation must also consume single-use session
    const c2 = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_2',
        amount: 2_500_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'قسط دوم',
      });
    expect(c2.status).toBe(200);

    const v2 = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: c2.body.sessionToken, simulateOutcome: 'FAIL' });
    expect(v2.status).toBe(200);
    expect(v2.body.status).toBe('FAILED_SANDBOX');

    const replay2 = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: c2.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(replay2.status).toBe(409);
    expect(replay2.body.error.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');
  });

  it('5. Enforces atomic single-use under >=10 concurrent verify requests (Promise.all): strictly 1 succeeds, others return 409', async () => {
    const { app } = createPaymentHarness();
    const checkoutRes = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 3_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'پرداخت همزمان',
      });
    expect(checkoutRes.status).toBe(200);

    const concurrentCount = 12;
    const responses = await Promise.all(
      Array.from({ length: concurrentCount }, () =>
        request(app)
          .post('/api/v1/payments/sandbox/verify')
          .set('Authorization', 'Bearer token_client')
          .send({
            sessionToken: checkoutRes.body.sessionToken,
            simulateOutcome: 'SUCCEED',
          }),
      ),
    );

    const successes = responses.filter((r) => r.status === 200);
    const conflicts = responses.filter((r) => r.status === 409);
    expect(successes).toHaveLength(1);
    expect(successes[0]?.body.status).toBe('VERIFIED_SANDBOX');
    expect(conflicts).toHaveLength(concurrentCount - 1);
    for (const conflict of conflicts) {
      expect(conflict.body.error.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');
    }
  });

  it('6. Blocks cross-instance replay & concurrent races across two independent gateway/app instances sharing one store', async () => {
    const sharedSessionStore = new InMemoryAtomicPaymentSessionStore();
    const sharedAuthStore = createSimpleFirmAuthStore({
      uid: 'usr_client_1',
      firmId: 'firm_demo',
      firmOwnerUid: 'usr_owner_1',
      roles: ['CLIENT'],
      invoiceId: 'inv_demo',
      installmentIds: ['inst_1', 'inst_2'],
    });

    const sharedRevocationStore = new InMemoryPersistentSessionRevocationStore();
    const instance1 = createApiApp({
      verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
      revocationStore: sharedRevocationStore,
      authorizationStore: sharedAuthStore,
      paymentGateway: createPaymentGateway({ sessionStore: sharedSessionStore }),
    });
    const instance2 = createApiApp({
      verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
      revocationStore: sharedRevocationStore,
      authorizationStore: sharedAuthStore,
      paymentGateway: createPaymentGateway({ sessionStore: sharedSessionStore }),
    });

    // 6a. Checkout on instance 1 -> verify on instance 2 -> replay on instance 1 blocked
    const checkoutA = await request(instance1)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'قسط چندنمونه‌ای ۱',
      });
    expect(checkoutA.status).toBe(200);

    const verifyOnInstance2 = await request(instance2)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: checkoutA.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(verifyOnInstance2.status).toBe(200);

    const replayOnInstance1 = await request(instance1)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: checkoutA.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(replayOnInstance1.status).toBe(409);
    expect(replayOnInstance1.body.error.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');

    // 6b. 10 concurrent verify calls split evenly across instance 1 and instance 2
    const checkoutB = await request(instance1)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_2',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'قسط چندنمونه‌ای ۲',
      });
    expect(checkoutB.status).toBe(200);

    const mixedRace = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        request(idx % 2 === 0 ? instance1 : instance2)
          .post('/api/v1/payments/sandbox/verify')
          .set('Authorization', 'Bearer token_client')
          .send({ sessionToken: checkoutB.body.sessionToken, simulateOutcome: 'SUCCEED' }),
      ),
    );
    expect(mixedRace.filter((r) => r.status === 200)).toHaveLength(1);
    const raceConflicts = mixedRace.filter((r) => r.status === 409);
    expect(raceConflicts).toHaveLength(9);
    for (const c of raceConflicts) {
      expect(c.body.error.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');
    }
  });

  it('7. Blocks replay after simulated server restart when backed by persistent store and fixed signing secret', async () => {
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    try {
      process.env.PAYMENT_SANDBOX_SECRET = 'block02-persistent-restart-secret-32chars';

      const persistentStore = new InMemoryAtomicPaymentSessionStore();
      const authStore = createSimpleFirmAuthStore({
        uid: 'usr_client_1',
        firmId: 'firm_demo',
        firmOwnerUid: 'usr_owner_1',
        roles: ['CLIENT'],
        invoiceId: 'inv_demo',
        installmentIds: ['inst_1', 'inst_2'],
      });

      const persistentRevocationStore = new InMemoryPersistentSessionRevocationStore();
      const appBeforeRestart = createApiApp({
        verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
        revocationStore: persistentRevocationStore,
        authorizationStore: authStore,
        paymentGateway: createPaymentGateway({ sessionStore: persistentStore }),
      });

      const checkoutConsumed = await request(appBeforeRestart)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          installmentId: 'inst_1',
          amount: 1_500_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'نشست قبل از راه‌اندازی مجدد',
        });
      expect(checkoutConsumed.status).toBe(200);

      const verifyBeforeRestart = await request(appBeforeRestart)
        .post('/api/v1/payments/sandbox/verify')
        .set('Authorization', 'Bearer token_client')
        .send({ sessionToken: checkoutConsumed.body.sessionToken, simulateOutcome: 'SUCCEED' });
      expect(verifyBeforeRestart.status).toBe(200);

      const checkoutPending = await request(appBeforeRestart)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          installmentId: 'inst_2',
          amount: 1_500_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'نشست معلق هنگام راه‌اندازی مجدد',
        });
      expect(checkoutPending.status).toBe(200);

      // Instantiate a completely new Gateway + Express App simulating fresh process startup
      const appAfterRestart = createApiApp({
        verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
        revocationStore: persistentRevocationStore,
        authorizationStore: authStore,
        paymentGateway: createPaymentGateway({ sessionStore: persistentStore }),
      });

      // Consumed session MUST still be rejected after restart
      const replayAfterRestart = await request(appAfterRestart)
        .post('/api/v1/payments/sandbox/verify')
        .set('Authorization', 'Bearer token_client')
        .send({ sessionToken: checkoutConsumed.body.sessionToken, simulateOutcome: 'SUCCEED' });
      expect(replayAfterRestart.status).toBe(409);
      expect(replayAfterRestart.body.error.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');

      // Pending session created prior to restart can be verified ONCE, then rejected
      const verifyPendingAfterRestart = await request(appAfterRestart)
        .post('/api/v1/payments/sandbox/verify')
        .set('Authorization', 'Bearer token_client')
        .send({ sessionToken: checkoutPending.body.sessionToken, simulateOutcome: 'SUCCEED' });
      expect(verifyPendingAfterRestart.status).toBe(200);

      const replayPendingAfterRestart = await request(appAfterRestart)
        .post('/api/v1/payments/sandbox/verify')
        .set('Authorization', 'Bearer token_client')
        .send({ sessionToken: checkoutPending.body.sessionToken, simulateOutcome: 'SUCCEED' });
      expect(replayPendingAfterRestart.status).toBe(409);
      expect(replayPendingAfterRestart.body.error.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');
    } finally {
      if (prevSecret !== undefined) {
        process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      } else {
        delete process.env.PAYMENT_SANDBOX_SECRET;
      }
    }
  });

  it('8. Fails closed (503) when persistent store is disconnected, non-persistent in prod, or prod secret missing', async () => {
    const store = new InMemoryAtomicPaymentSessionStore();
    const { app } = createPaymentHarness({ sessionStore: store });

    // 8a. Store disconnected before checkout
    store.unavailable = true;
    const checkoutDown = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 1_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'تست قطع ذخیره‌ساز',
      });
    expect(checkoutDown.status).toBe(503);
    expect(checkoutDown.body.error.code).toBe('PAYMENT_SESSION_STORE_UNAVAILABLE');

    // 8b. Store online for checkout, then disconnected before verify
    store.unavailable = false;
    const checkoutOk = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 1_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'تست قطع هنگام تایید',
      });
    expect(checkoutOk.status).toBe(200);

    store.unavailable = true;
    const verifyDown = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: checkoutOk.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(verifyDown.status).toBe(503);
    expect(verifyDown.body.error.code).toBe('PAYMENT_SESSION_STORE_UNAVAILABLE');

    // 8c. Production mode forbids non-persistent sessionStore & missing secret
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      process.env.PAYMENT_SANDBOX_SECRET = 'prod-secret-value-at-least-32-chars';

      const nonPersistentProd = createPaymentHarness({
        sessionStore: new InMemoryAtomicPaymentSessionStore({ isPersistent: false }),
      });
      const resNonPersistent = await request(nonPersistentProd.app)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'تست غیرپایدار در تولید',
        });
      expect(resNonPersistent.status).toBe(503);
      expect(resNonPersistent.body.error.code).toBe('PAYMENT_SESSION_STORE_UNAVAILABLE');

      delete process.env.PAYMENT_SANDBOX_SECRET;
      const missingSecretProd = createPaymentHarness();
      const resMissingSecret = await request(missingSecretProd.app)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'تست نبود کلید در تولید',
        });
      expect(resMissingSecret.status).toBe(503);
      expect(resMissingSecret.body.error.code).toBe('PAYMENT_SANDBOX_SECRET_MISSING');
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) {
        process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      } else {
        delete process.env.PAYMENT_SANDBOX_SECRET;
      }
    }
  });

  it('9. Rejects verify with 400 INVOICE_NOT_PAYABLE when invoice status changes post-checkout (VOID / PAID / REFUNDED)', async () => {
    const { app, authStore, sessionStore } = createPaymentHarness();
    const checkoutRes = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'تغییر وضعیت فاکتور',
      });
    expect(checkoutRes.status).toBe(200);

    const inv = authStore.invoices.get('firm_demo:inv_demo')!;
    for (const badStatus of ['VOID', 'PAID', 'REFUNDED'] as const) {
      authStore.invoices.set('firm_demo:inv_demo', { ...inv, status: badStatus });
      const verifyRes = await request(app)
        .post('/api/v1/payments/sandbox/verify')
        .set('Authorization', 'Bearer token_client')
        .send({ sessionToken: checkoutRes.body.sessionToken, simulateOutcome: 'SUCCEED' });
      expect(verifyRes.status).toBe(400);
      expect(verifyRes.body.error.code).toBe('INVOICE_NOT_PAYABLE');
    }

    // Session was never consumed when invoice validation failed
    expect(sessionStore.sessions.get(`firm_demo:${checkoutRes.body.sessionId}`)?.status).toBe(
      'PENDING',
    );
  });

  it('10. Rejects verify with 400 INSTALLMENT_NOT_PAYABLE when installment status changes post-checkout (PAID / WAIVED)', async () => {
    const { app, authStore } = createPaymentHarness();
    const checkoutRes = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'تغییر وضعیت قسط',
      });
    expect(checkoutRes.status).toBe(200);

    const inst = authStore.installments.get('firm_demo:inst_1')!;
    for (const badStatus of ['PAID', 'WAIVED'] as const) {
      authStore.installments.set('firm_demo:inst_1', { ...inst, status: badStatus });
      const verifyRes = await request(app)
        .post('/api/v1/payments/sandbox/verify')
        .set('Authorization', 'Bearer token_client')
        .send({ sessionToken: checkoutRes.body.sessionToken, simulateOutcome: 'SUCCEED' });
      expect(verifyRes.status).toBe(400);
      expect(verifyRes.body.error.code).toBe('INSTALLMENT_NOT_PAYABLE');
    }
  });

  it('11. Blocks verify when membership is revoked/suspended, user suspended, or role downgraded post-checkout', async () => {
    // 11a. Membership revoked post-checkout
    const h1 = createPaymentHarness({ uid: 'usr_fin_1', roles: ['FINANCE_OFFICER'] });
    const c1 = await request(h1.app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_fin')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 1_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'لغو عضویت',
      });
    expect(c1.status).toBe(200);

    const mem1 = h1.authStore.memberships.get('firm_demo:usr_fin_1')!;
    h1.authStore.memberships.set('firm_demo:usr_fin_1', { ...mem1, status: 'REVOKED' });
    h1.authStore.userFirmLinks.set('usr_fin_1:firm_demo', {
      uid: 'usr_fin_1',
      firmId: 'firm_demo',
      roles: ['FINANCE_OFFICER'],
      status: 'REVOKED',
    });
    const v1 = await request(h1.app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer tok_fin')
      .send({ sessionToken: c1.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(v1.status).toBe(403);
    expect(v1.body.error.code).toBe('FIRM_MEMBERSHIP_INACTIVE');

    // 11b. User account suspended post-checkout
    const h2 = createPaymentHarness({ uid: 'usr_fin_2', roles: ['FINANCE_OFFICER'] });
    const c2 = await request(h2.app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_fin2')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 1_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'تعلیق حساب',
      });
    expect(c2.status).toBe(200);

    h2.authStore.users.set('usr_fin_2', { uid: 'usr_fin_2', accountStatus: 'SUSPENDED' });
    const v2 = await request(h2.app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer tok_fin2')
      .send({ sessionToken: c2.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(v2.status).toBe(403);
    expect(v2.body.error.code).toBe('USER_ACCOUNT_INACTIVE');

    // 11c. Role changed from FINANCE_OFFICER to LAWYER (read-only finance) post-checkout
    const h3 = createPaymentHarness({ uid: 'usr_fin_3', roles: ['FINANCE_OFFICER'] });
    const c3 = await request(h3.app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer tok_fin3')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        amount: 1_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'تغییر نقش کاربر',
      });
    expect(c3.status).toBe(200);

    const mem3 = h3.authStore.memberships.get('firm_demo:usr_fin_3')!;
    h3.authStore.memberships.set('firm_demo:usr_fin_3', { ...mem3, roles: ['LAWYER'] });
    h3.authStore.userFirmLinks.set('usr_fin_3:firm_demo', {
      uid: 'usr_fin_3',
      firmId: 'firm_demo',
      roles: ['LAWYER'],
      status: 'ACTIVE',
    });
    const v3 = await request(h3.app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer tok_fin3')
      .send({ sessionToken: c3.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(v3.status).toBe(403);
    expect(v3.body.error.code).toBe('INSUFFICIENT_ROLE_PERMISSION');
  });

  it('12. Rejects checkout and post-checkout verify with 400 PAYMENT_AMOUNT_EXCEEDS_BALANCE when amount exceeds invoice or installment remaining balance', async () => {
    const { app, authStore } = createPaymentHarness();

    // 12a. Direct checkout exceeding remaining installment balance
    const overInstallmentCheckout = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 6_000_000, // inst_1 amount is 5_000_000
        currencyUnit: 'IRT',
        invoiceTitle: 'مبلغ مازاد قسط',
      });
    expect(overInstallmentCheckout.status).toBe(400);
    expect(overInstallmentCheckout.body.error.code).toBe('PAYMENT_AMOUNT_EXCEEDS_BALANCE');

    // 12b. Checkout succeeds, then partial payment reduces remaining invoice balance below session amount
    const validCheckout = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 4_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'کاهش مانده بین مراحل',
      });
    expect(validCheckout.status).toBe(200);

    const inv = authStore.invoices.get('firm_demo:inv_demo')!;
    authStore.invoices.set('firm_demo:inv_demo', {
      ...inv,
      status: 'PARTIALLY_PAID',
      paidAmount: 7_500_000, // remaining balance becomes 2_500_000 < 4_000_000
    });
    const vOverInvoice = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: validCheckout.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(vOverInvoice.status).toBe(400);
    expect(vOverInvoice.body.error.code).toBe('PAYMENT_AMOUNT_EXCEEDS_BALANCE');

    // Restore invoice balance, reduce installment remaining balance below session amount
    authStore.invoices.set('firm_demo:inv_demo', inv);
    const inst = authStore.installments.get('firm_demo:inst_1')!;
    authStore.installments.set('firm_demo:inst_1', {
      ...inst,
      paidAmount: 2_000_000, // remaining balance becomes 3_000_000 < 4_000_000
    });
    const vOverInstallment = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({ sessionToken: validCheckout.body.sessionToken, simulateOutcome: 'SUCCEED' });
    expect(vOverInstallment.status).toBe(400);
    expect(vOverInstallment.body.error.code).toBe('PAYMENT_AMOUNT_EXCEEDS_BALANCE');
  });

  it('13. Rejects manipulated firmId, invoiceId, or installmentId in verify body/headers/query or cross-invoice references', async () => {
    const authStore = new InMemoryAuthorizationStore({
      users: [{ uid: 'usr_client_1', accountStatus: 'ACTIVE' }],
      firms: [
        { firmId: 'firm_demo', ownerUid: 'usr_owner_1', status: 'ACTIVE', currencyUnit: 'IRT' },
        { firmId: 'firm_other', ownerUid: 'usr_owner_2', status: 'ACTIVE', currencyUnit: 'IRT' },
      ],
      memberships: [
        {
          uid: 'usr_client_1',
          firmId: 'firm_demo',
          firmOwnerUid: 'usr_owner_1',
          roles: ['CLIENT'],
          status: 'ACTIVE',
        },
        {
          uid: 'usr_client_1',
          firmId: 'firm_other',
          firmOwnerUid: 'usr_owner_2',
          roles: ['CLIENT'],
          status: 'ACTIVE',
        },
      ],
      invoices: [
        {
          invoiceId: 'inv_demo',
          firmId: 'firm_demo',
          firmOwnerUid: 'usr_owner_1',
          status: 'ISSUED',
          currencyUnit: 'IRT',
          totalAmount: 10_000_000,
          paidAmount: 0,
          refundedAmount: 0,
          clientVisible: true,
          linkedClientPortalUid: 'usr_client_1',
        },
      ],
      installments: [
        {
          installmentId: 'inst_1',
          invoiceId: 'inv_demo',
          firmId: 'firm_demo',
          firmOwnerUid: 'usr_owner_1',
          status: 'PENDING',
          currencyUnit: 'IRT',
          amount: 5_000_000,
          paidAmount: 0,
          clientVisible: true,
          linkedClientPortalUid: 'usr_client_1',
        },
        {
          installmentId: 'inst_other_inv',
          invoiceId: 'inv_other',
          firmId: 'firm_demo',
          firmOwnerUid: 'usr_owner_1',
          status: 'PENDING',
          currencyUnit: 'IRT',
          amount: 5_000_000,
          paidAmount: 0,
          clientVisible: true,
          linkedClientPortalUid: 'usr_client_1',
        },
      ],
    });
    const sessionStore = new InMemoryAtomicPaymentSessionStore();
    const app = createApiApp({
      verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: authStore,
      paymentGateway: createPaymentGateway({ sessionStore }),
    });

    // Cross-invoice installment rejected at checkout with 403 TENANT_ISOLATION_VIOLATION
    const badInstCheckout = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_other_inv',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'قسط فاکتور دیگر',
      });
    expect(badInstCheckout.status).toBe(403);
    expect(badInstCheckout.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');

    const okCheckout = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 2_000_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'تست دستکاری شناسه‌ها',
      });
    expect(okCheckout.status).toBe(200);

    // Manipulated firmId in body, x-firm-id header, or query param
    const bodyFirmManip = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: okCheckout.body.sessionToken,
        simulateOutcome: 'SUCCEED',
        firmId: 'firm_other',
      });
    expect(bodyFirmManip.status).toBe(403);
    expect(bodyFirmManip.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');

    const headerFirmManip = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .set('x-firm-id', 'firm_other')
      .send({
        sessionToken: okCheckout.body.sessionToken,
        simulateOutcome: 'SUCCEED',
      });
    expect(headerFirmManip.status).toBe(403);
    expect(headerFirmManip.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');

    const queryFirmManip = await request(app)
      .post('/api/v1/payments/sandbox/verify?firmId=firm_other')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: okCheckout.body.sessionToken,
        simulateOutcome: 'SUCCEED',
      });
    expect(queryFirmManip.status).toBe(403);
    expect(queryFirmManip.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');

    // Manipulated invoiceId and installmentId in body
    const bodyInvoiceManip = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: okCheckout.body.sessionToken,
        simulateOutcome: 'SUCCEED',
        invoiceId: 'inv_forged',
      });
    expect(bodyInvoiceManip.status).toBe(403);
    expect(bodyInvoiceManip.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');

    const bodyInstallmentManip = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: okCheckout.body.sessionToken,
        simulateOutcome: 'SUCCEED',
        installmentId: 'inst_2',
      });
    expect(bodyInstallmentManip.status).toBe(403);
    expect(bodyInstallmentManip.body.error.code).toBe('TENANT_ISOLATION_VIOLATION');
  });

  it('Verifies createFirestorePaymentSessionStore REST v1 transactions, CAS concurrency lock (12 parallel calls), and fail-closed errors', async () => {
    const { fetchImpl } = createMockFirestoreRestFetch();
    const firestoreStore = createFirestorePaymentSessionStore({
      projectId: 'proj',
      databaseId: 'db',
      fetchImpl,
    });

    expect(firestoreStore.isPersistent).toBe(true);

    const gateway = createPaymentGateway({ sessionStore: firestoreStore });
    const checkout = await gateway.createCheckout(
      'uid_user_1',
      {
        firmId: 'firm_1',
        firmOwnerUid: 'uid_owner_1',
        invoiceId: 'inv_1',
        installmentId: 'inst_1',
        amount: 4_500_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'تست تراکنش فایراستور',
      },
      'valid_firebase_id_token',
    );

    const persisted = await gateway.getPersistedSession(
      'valid_firebase_id_token',
      'firm_1',
      checkout.sessionId,
    );
    expect(persisted.status).toBe('PENDING');
    expect(persisted.amount).toBe(4_500_000);

    // 12 concurrent direct consume calls racing through REST beginTransaction + updateTime CAS
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, () =>
        gateway.verifyCheckout(
          'uid_user_1',
          { sessionToken: checkout.sessionToken, simulateOutcome: 'SUCCEED' },
          'valid_firebase_id_token',
        ),
      ),
    );
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    expect(fulfilled).toHaveLength(1);
    expect(fulfilled[0]?.value.status).toBe('VERIFIED_SANDBOX');
    expect(rejected).toHaveLength(11);
    for (const rej of rejected) {
      expect((rej.reason as { code?: string })?.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');
    }

    // Disconnected Firestore REST endpoint must fail closed with PaymentSessionStoreUnavailableError
    const downStore = createFirestorePaymentSessionStore({
      projectId: 'proj',
      databaseId: 'db',
      fetchImpl: async () => new Response('Service Unavailable', { status: 503 }),
    });
    await expect(
      downStore.createSession('valid_firebase_id_token', {
        sessionId: 'SBX_DOWN1',
        uid: 'uid_1',
        firmId: 'firm_1',
        firmOwnerUid: 'uid_owner_1',
        invoiceId: 'inv_1',
        amount: 1000,
        currencyUnit: 'IRT',
        status: 'PENDING',
        expiresAtMs: Date.now() + 60_000,
        expiresAtIso: new Date(Date.now() + 60_000).toISOString(),
      }),
    ).resolves.toEqual({ status: 'UNAVAILABLE' });
  });

  it('A3: fails closed with INVALID_DATA / 422 INVALID_DATABASE_RECORD when stored payment session has corrupt or missing numeric fields', async () => {
    const authStore = createSimpleFirmAuthStore({
      uid: 'usr_client_1',
      firmId: 'firm_demo',
      firmOwnerUid: 'usr_owner_1',
      roles: ['CLIENT'],
      invoiceId: 'inv_demo',
    });
    const sessionDocs = new Map<string, Record<string, unknown>>([
      [
        'firms/firm_demo/paymentSessions/SBX_CORRUPT_AMT',
        {
          sessionId: { stringValue: 'SBX_CORRUPT_AMT' },
          uid: { stringValue: 'usr_client_1' },
          firmId: { stringValue: 'firm_demo' },
          firmOwnerUid: { stringValue: 'usr_owner_1' },
          invoiceId: { stringValue: 'inv_demo' },
          amount: { integerValue: 'not-a-number' },
          currencyUnit: { stringValue: 'IRT' },
          status: { stringValue: 'PENDING' },
          expiresAtMs: { integerValue: String(Date.now() + 60_000) },
          expiresAtIso: { stringValue: new Date(Date.now() + 60_000).toISOString() },
        },
      ],
    ]);

    const firestoreStore = createFirestorePaymentSessionStore({
      projectId: 'proj',
      databaseId: 'db',
      fetchImpl: async (url) => {
        const u = String(url);
        const marker = '/documents/';
        const relPath = decodeURIComponent(u.slice(u.indexOf(marker) + marker.length).split('?')[0]);
        const fields = sessionDocs.get(relPath);
        if (!fields) return new Response('{}', { status: 404 });
        return new Response(
          JSON.stringify({ fields, updateTime: '2026-12-09T00:00:01Z' }),
          { status: 200 },
        );
      },
    });

    const corruptGet = await firestoreStore.getSession('tok', 'firm_demo', 'SBX_CORRUPT_AMT');
    expect(corruptGet.status).toBe('INVALID_DATA');

    const gateway = createPaymentGateway({ sessionStore: firestoreStore });
    const app = createApiApp({
      verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: authStore,
      paymentGateway: gateway,
    });

    // Forge a validly signed token pointing to SBX_CORRUPT_AMT by switching to healthy session store or invoking getPersistedSession
    await expect(
      gateway.getPersistedSession('tok', 'firm_demo', 'SBX_CORRUPT_AMT'),
    ).rejects.toMatchObject({ statusCode: 422, code: 'INVALID_DATABASE_RECORD' });

    expect(app).toBeDefined();
  });

  it('Block 05-HOTFIX: exposes authoritative /payments/capabilities, rejects client gatewayMode overrides & live endpoints, and fails closed on LIVE_PSP_ENABLED=true', async () => {
    const prevMerchant = process.env.LIVE_PSP_MERCHANT_ID;
    const prevLiveEnabled = process.env.LIVE_PSP_ENABLED;
    const merchantSentinel = 'SECRET_MERCHANT_05_HOTFIX';

    try {
      process.env.LIVE_PSP_MERCHANT_ID = merchantSentinel;
      delete process.env.LIVE_PSP_ENABLED;

      const { app } = createPaymentHarness();

      // 1. Capabilities endpoint requires auth and never leaks credentials
      const unauthCap = await request(app).get('/api/v1/payments/capabilities');
      expect(unauthCap.status).toBe(401);

      const authCap = await request(app)
        .get('/api/v1/payments/capabilities')
        .set('Authorization', 'Bearer token_client');
      expect(authCap.status).toBe(200);
      expect(authCap.body.capabilities.activeGatewayMode).toBe('SANDBOX');
      expect(authCap.body.capabilities.sandboxAvailable).toBe(true);
      expect(authCap.body.capabilities.livePspImplemented).toBe(false);
      expect(authCap.body.capabilities.livePspCredentialsPresent).toBe(true);
      expect(authCap.body.capabilities.livePspAvailable).toBe(false);
      expect(JSON.stringify(authCap.body)).not.toContain(merchantSentinel);

      // 2. Checkout returns truthful livePspConfigured: false & livePspAvailable: false even when LIVE_PSP_MERCHANT_ID is set
      const sandboxCheckout = await request(app)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'تست قابلیت درگاه آزمایشی',
        });
      expect(sandboxCheckout.status).toBe(200);
      expect(sandboxCheckout.body.gatewayMode).toBe('SANDBOX');
      expect(sandboxCheckout.body.livePspConfigured).toBe(false);
      expect(sandboxCheckout.body.livePspImplemented).toBe(false);
      expect(sandboxCheckout.body.livePspCredentialsPresent).toBe(true);
      expect(sandboxCheckout.body.livePspAvailable).toBe(false);
      expect(sandboxCheckout.body.livePspStatus).toBe('NOT_IMPLEMENTED');
      expect(JSON.stringify(sandboxCheckout.body)).not.toContain(merchantSentinel);

      // 3. Client-supplied LIVE / unsupported gatewayMode on sandbox checkout/verify is rejected
      const overrideBodyLive = await request(app)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'درخواست غیرمجاز درگاه واقعی',
          gatewayMode: 'LIVE',
        });
      expect(overrideBodyLive.status).toBe(501);
      expect(overrideBodyLive.body.error.code).toBe('LIVE_PSP_NOT_IMPLEMENTED');

      const overrideHeaderLive = await request(app)
        .post('/api/v1/payments/sandbox/verify')
        .set('Authorization', 'Bearer token_client')
        .set('x-gateway-mode', 'LIVE_PSP')
        .send({
          sessionToken: sandboxCheckout.body.sessionToken,
          simulateOutcome: 'SUCCEED',
        });
      expect(overrideHeaderLive.status).toBe(501);
      expect(overrideHeaderLive.body.error.code).toBe('LIVE_PSP_NOT_IMPLEMENTED');

      const overrideUnsupported = await request(app)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'درگاه نامعتبر',
          gatewayMode: 'CRYPTO_GATEWAY',
        });
      expect(overrideUnsupported.status).toBe(400);
      expect(overrideUnsupported.body.error.code).toBe('UNSUPPORTED_GATEWAY_MODE');

      // 4. Dedicated /payments/live/* endpoints fail closed with 501 LIVE_PSP_NOT_IMPLEMENTED
      const liveCheckoutRes = await request(app)
        .post('/api/v1/payments/live/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({ firmId: 'firm_demo', invoiceId: 'inv_demo', amount: 1_000_000 });
      expect(liveCheckoutRes.status).toBe(501);
      expect(liveCheckoutRes.body.error.code).toBe('LIVE_PSP_NOT_IMPLEMENTED');

      const liveVerifyRes = await request(app)
        .post('/api/v1/payments/live/verify')
        .set('Authorization', 'Bearer token_client')
        .send({ sessionToken: sandboxCheckout.body.sessionToken });
      expect(liveVerifyRes.status).toBe(501);
      expect(liveVerifyRes.body.error.code).toBe('LIVE_PSP_NOT_IMPLEMENTED');

      // 5. Server fails closed (503 LIVE_PSP_NOT_IMPLEMENTED) if LIVE_PSP_ENABLED=true while unimplemented
      process.env.LIVE_PSP_ENABLED = 'true';
      const misconfiguredCheckout = await request(app)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'تست فعال‌سازی اشتباه درگاه واقعی',
        });
      expect(misconfiguredCheckout.status).toBe(503);
      expect(misconfiguredCheckout.body.error.code).toBe('LIVE_PSP_NOT_IMPLEMENTED');

      const misconfiguredVerify = await request(app)
        .post('/api/v1/payments/sandbox/verify')
        .set('Authorization', 'Bearer token_client')
        .send({
          sessionToken: sandboxCheckout.body.sessionToken,
          simulateOutcome: 'SUCCEED',
        });
      expect(misconfiguredVerify.status).toBe(503);
      expect(misconfiguredVerify.body.error.code).toBe('LIVE_PSP_NOT_IMPLEMENTED');
    } finally {
      if (prevMerchant !== undefined) process.env.LIVE_PSP_MERCHANT_ID = prevMerchant;
      else delete process.env.LIVE_PSP_MERCHANT_ID;
      if (prevLiveEnabled !== undefined) process.env.LIVE_PSP_ENABLED = prevLiveEnabled;
      else delete process.env.LIVE_PSP_ENABLED;
    }
  });
});

