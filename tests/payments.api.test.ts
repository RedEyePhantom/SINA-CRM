import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import type { TokenVerifier } from '../src/server/middleware/requireFirebaseAuth.ts';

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
    const app = createApiApp();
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

  it('creates an HMAC-signed sandbox session and verifies SUCCEED and FAIL outcomes', async () => {
    delete process.env.LIVE_PSP_MERCHANT_ID;
    const app = createApiApp({ verifyToken: makeVerifier('usr_client_1', 'client@example.com') });

    const checkoutRes = await request(app)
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

    expect(checkoutRes.status).toBe(200);
    expect(checkoutRes.body.gatewayMode).toBe('SANDBOX');
    expect(checkoutRes.body.livePspConfigured).toBe(false);
    expect(typeof checkoutRes.body.sessionToken).toBe('string');

    const okVerify = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: checkoutRes.body.sessionToken,
        simulateOutcome: 'SUCCEED',
      });

    expect(okVerify.status).toBe(200);
    expect(okVerify.body.status).toBe('VERIFIED_SANDBOX');
    expect(okVerify.body.gatewayMode).toBe('SANDBOX');
    expect(okVerify.body.amount).toBe(2_500_000);
    expect(okVerify.body.trackingRef).toMatch(/^TRK-SBX-/);

    const failVerify = await request(app)
      .post('/api/v1/payments/sandbox/verify')
      .set('Authorization', 'Bearer token_client')
      .send({
        sessionToken: checkoutRes.body.sessionToken,
        simulateOutcome: 'FAIL',
      });

    expect(failVerify.status).toBe(200);
    expect(failVerify.body.status).toBe('FAILED_SANDBOX');
    expect(failVerify.body.trackingRef).toBeUndefined();
  });

  it('rejects tampered HMAC session tokens and cross-user token replay with 400', async () => {
    const clientApp = createApiApp({
      verifyToken: makeVerifier('usr_client_1', 'client@example.com'),
    });
    const otherUserApp = createApiApp({
      verifyToken: makeVerifier('usr_attacker_2', 'attacker@example.com'),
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
});
