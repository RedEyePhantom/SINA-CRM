import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import { createPaymentGateway } from '../src/server/lib/paymentGateway.ts';
import type { TokenVerifier } from '../src/server/middleware/requireFirebaseAuth.ts';
import { createSimpleFirmAuthStore } from './helpers/testAuthStore.ts';

function makeVerifier(uid: string, email: string): TokenVerifier {
  return async (): Promise<DecodedIdToken> => ({
    aud: 'test-project',
    auth_time: 1700000000,
    exp: 1900000000,
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    iat: 1700000000,
    iss: 'https://securetoken.google.com/test-project',
    sub: uid,
    uid,
    email,
    email_verified: true,
  });
}

describe('POST /api/v1/payments/sandbox/checkout & /verify', () => {
  it('rejects unauthenticated requests to checkout and verify with 401', async () => {
    const app = createApiApp({ paymentGateway: createPaymentGateway() });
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

  it('creates HMAC-signed sandbox sessions, enforces single-use verify, and handles SUCCEED/FAIL', async () => {
    delete process.env.LIVE_PSP_MERCHANT_ID;
    const app = createApiApp({
      verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'usr_client_1',
        firmId: 'firm_demo',
        firmOwnerUid: 'usr_owner_1',
        roles: ['CLIENT'],
        invoiceId: 'inv_demo',
        installmentIds: ['inst_1', 'inst_2'],
      }),
      paymentGateway: createPaymentGateway(),
    });

    const checkoutOkRes = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_1',
        amount: 2_500_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'پرداخت قسط اول قرارداد',
      });

    expect(checkoutOkRes.status).toBe(200);
    expect(checkoutOkRes.body.gatewayMode).toBe('SANDBOX');
    expect(checkoutOkRes.body.livePspConfigured).toBe(false);
    expect(typeof checkoutOkRes.body.sessionToken).toBe('string');

    const okVerify = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: checkoutOkRes.body.sessionToken,
        simulateOutcome: 'SUCCEED',
      });

    expect(okVerify.status).toBe(200);
    expect(okVerify.body.status).toBe('VERIFIED_SANDBOX');
    expect(okVerify.body.gatewayMode).toBe('SANDBOX');
    expect(okVerify.body.amount).toBe(2_500_000);
    expect(okVerify.body.trackingRef).toMatch(/^TRK-SBX-/);

    // Replaying the consumed session token must be rejected with 409
    const replaySameSession = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: checkoutOkRes.body.sessionToken,
        simulateOutcome: 'SUCCEED',
      });
    expect(replaySameSession.status).toBe(409);
    expect(replaySameSession.body.error.code).toBe('SANDBOX_SESSION_ALREADY_CONSUMED');

    // Separate checkout session verifies FAIL simulation cleanly
    const checkoutFailRes = await request(app)
      .post('/api/v1/payments/sandbox/checkout')
      .set('Authorization', 'Bearer token_client')
      .send({
        firmId: 'firm_demo',
        invoiceId: 'inv_demo',
        installmentId: 'inst_2',
        amount: 2_500_000,
        currencyUnit: 'IRT',
        invoiceTitle: 'پرداخت قسط دوم قرارداد',
      });
    expect(checkoutFailRes.status).toBe(200);

    const failVerify = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: checkoutFailRes.body.sessionToken,
        simulateOutcome: 'FAIL',
      });

    expect(failVerify.status).toBe(200);
    expect(failVerify.body.status).toBe('FAILED_SANDBOX');
    expect(failVerify.body.trackingRef).toBeUndefined();
  });

  it('rejects tampered HMAC session tokens and cross-user token replay with 400', async () => {
    const gateway = createPaymentGateway();
    const clientAuthStore = createSimpleFirmAuthStore({
      uid: 'usr_client_1',
      firmId: 'firm_demo',
      firmOwnerUid: 'usr_owner_1',
      roles: ['CLIENT'],
      invoiceId: 'inv_demo',
    });
    const clientApp = createApiApp({
      verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
      authorizationStore: clientAuthStore,
      paymentGateway: gateway,
    });
    const otherUserApp = createApiApp({
      verifyToken: makeVerifier('usr_attacker_2', 'attacker@example.com'),
      authorizationStore: clientAuthStore,
      paymentGateway: gateway,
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

    const token = String(checkoutRes.body.sessionToken);
    const tamperedToken = `${token.slice(0, -4)}XXXX`;

    const tamperedRes = await request(clientApp)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: tamperedToken,
        simulateOutcome: 'SUCCEED',
      });
    expect(tamperedRes.status).toBe(400);
    expect(tamperedRes.body.error.code).toBe('INVALID_SANDBOX_TOKEN');

    const replayRes = await request(otherUserApp)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_other')
      .send({
        sessionToken: token,
        simulateOutcome: 'SUCCEED',
      });
    expect(replayRes.status).toBe(400);
    expect(replayRes.body.error.code).toBe('INVALID_SANDBOX_TOKEN');
  });

  it('fails closed with 503 PAYMENT_SANDBOX_SECRET_MISSING in production when secret is unset', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.PAYMENT_SANDBOX_SECRET;
      const app = createApiApp({
        verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
        authorizationStore: createSimpleFirmAuthStore({
          uid: 'usr_client_1',
          firmId: 'firm_demo',
          firmOwnerUid: 'usr_owner_1',
          roles: ['CLIENT'],
          invoiceId: 'inv_demo',
        }),
        paymentGateway: createPaymentGateway(),
      });

      const res = await request(app)
        .post('/api/v1/payments/sandbox/checkout')
        .set('Authorization', 'Bearer token_client')
        .send({
          firmId: 'firm_demo',
          invoiceId: 'inv_demo',
          amount: 1_000_000,
          currencyUnit: 'IRT',
          invoiceTitle: 'صورت‌حساب نمونه',
        });

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('PAYMENT_SANDBOX_SECRET_MISSING');
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) {
        process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      } else {
        delete process.env.PAYMENT_SANDBOX_SECRET;
      }
    }
  });
});
