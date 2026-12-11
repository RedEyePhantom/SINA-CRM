import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';

describe('API v1 Foundation & Error Envelope', () => {
  const app = createApiApp();

  it('returns healthy status with traceId on GET /api/v1/health', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-trace-id']).toMatch(/^req_/);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.body.status).toBe('ok');
    expect(res.body.service).toBe('sina-legal-automation');
    expect(res.body.phase).toBe('PRODUCTION_READY');
    expect(['production', 'development']).toContain(res.body.environment);
    expect(res.body.timezone).toBe('Asia/Tehran');
    expect(typeof res.body.capabilities.aiConfigured).toBe('boolean');
    expect(typeof res.body.capabilities.emailConfigured).toBe('boolean');
    expect(typeof res.body.capabilities.smsConfigured).toBe('boolean');
    expect(['SANDBOX', 'LIVE_CONFIGURED']).toContain(res.body.capabilities.paymentGatewayMode);
    expect(res.body.traceId).toBe(res.headers['x-trace-id']);
  });

  it('echoes valid incoming x-trace-id header', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .set('x-trace-id', 'trace_custom_01');
    expect(res.status).toBe(200);
    expect(res.body.traceId).toBe('trace_custom_01');
  });

  it('returns normalized localized JSON 404 for unknown /api routes', async () => {
    const res = await request(app).get('/api/v1/nonexistent');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ENDPOINT_NOT_FOUND');
    expect(res.body.error.message).toContain('یافت نشد');
    expect(res.body.error.traceId).toBeTruthy();
  });

  it('serves /health/live and fails closed on /health/ready when production lacks required runtime secrets', async () => {
    const liveRes = await request(app).get('/api/v1/health/live');
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.status).toBe('alive');
    expect(typeof liveRes.body.uptimeSeconds).toBe('number');

    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.PAYMENT_SANDBOX_SECRET;
      const readyFailRes = await request(app).get('/api/v1/health/ready');
      expect(readyFailRes.status).toBe(503);
      expect(readyFailRes.body.status).toBe('not_ready');
      expect(readyFailRes.body.issues).toContain('PAYMENT_SANDBOX_SECRET_MISSING');
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) {
        process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      } else {
        delete process.env.PAYMENT_SANDBOX_SECRET;
      }
    }
  });

  it('reports 200 ready when Firestore REST dependency probe succeeds and 503 FIRESTORE_UNREACHABLE when it fails or times out', async () => {
    const prevEnv = process.env.NODE_ENV;
    try {
      process.env.NODE_ENV = 'development';

      const healthyApp = createApiApp({
        healthOptions: {
          fetchImpl: async () => new Response(JSON.stringify({}), { status: 404 }),
          firestoreProbeTimeoutMs: 500,
        },
      });
      const healthyRes = await request(healthyApp).get('/api/v1/health/ready');
      expect(healthyRes.status).toBe(200);
      expect(healthyRes.body.status).toBe('ready');
      expect(healthyRes.body.checks.firestoreReachable).toBe(true);
      expect(typeof healthyRes.body.checks.firestoreLatencyMs).toBe('number');
      expect(healthyRes.body.issues).toEqual([]);

      let probeCalls = 0;
      const failingApp = createApiApp({
        healthOptions: {
          checkFirestoreDependency: async () => {
            probeCalls += 1;
            return { reachable: false, latencyMs: 502, errorCode: 'TIMEOUT' };
          },
        },
      });
      const liveWhileDown = await request(failingApp).get('/api/v1/health/live');
      expect(liveWhileDown.status).toBe(200);
      expect(liveWhileDown.body.status).toBe('alive');
      expect(probeCalls).toBe(0);

      const failRes = await request(failingApp).get('/api/v1/health/ready');
      expect(failRes.status).toBe(503);
      expect(failRes.body.status).toBe('not_ready');
      expect(failRes.body.checks.firestoreReachable).toBe(false);
      expect(failRes.body.issues).toContain('FIRESTORE_UNREACHABLE');
      expect(probeCalls).toBe(1);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });
});
