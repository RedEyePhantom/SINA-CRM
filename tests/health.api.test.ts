import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';

function withTempDistHtml(fn: (distIndexPath: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sina-health-dist-'));
  const filePath = path.join(dir, 'index.html');
  fs.writeFileSync(filePath, '<!doctype html><html><body>ok</body></html>', 'utf8');
  return fn(filePath).finally(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
}

describe('API v1 Foundation, Health Readiness & Error Envelope', () => {
  it('returns DEVELOPMENT_READY in healthy dev and PRODUCTION_READY only when all prod checks pass', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    const prevGemini = process.env.GEMINI_API_KEY;
    const prevEmailKey = process.env.EMAIL_PROVIDER_API_KEY;
    const prevEmailUrl = process.env.EMAIL_PROVIDER_WEBHOOK_URL;
    const prevSmsKey = process.env.SMS_PROVIDER_API_KEY;
    const prevSmsUrl = process.env.SMS_PROVIDER_WEBHOOK_URL;

    try {
      process.env.NODE_ENV = 'development';
      const healthyDevApp = createApiApp({
        healthOptions: {
          checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 12, statusCode: 404 }),
        },
      });
      const devRes = await request(healthyDevApp).get('/api/v1/health');
      expect(devRes.status).toBe(200);
      expect(devRes.headers['x-trace-id']).toMatch(/^req_/);
      expect(devRes.headers['x-powered-by']).toBeUndefined();
      expect(devRes.body.status).toBe('ok');
      expect(devRes.body.service).toBe('sina-legal-automation');
      expect(devRes.body.phase).toBe('DEVELOPMENT_READY');
      expect(devRes.body.environment).toBe('development');
      expect(devRes.body.issues).toEqual([]);
      expect(devRes.body.checks.ready).toBe(true);
      expect(devRes.body.timezone).toBe('Asia/Tehran');
      expect(devRes.body.capabilities.paymentGatewayMode).toBe('SANDBOX');
      expect(devRes.body.capabilities.payment.sandboxAvailable).toBe(true);
      expect(devRes.body.capabilities.payment.livePspImplemented).toBe(false);
      expect(devRes.body.capabilities.payment.livePspAvailable).toBe(false);
      expect(devRes.body.traceId).toBe(devRes.headers['x-trace-id']);

      await withTempDistHtml(async (distIndexPath) => {
        process.env.NODE_ENV = 'production';
        process.env.PAYMENT_SANDBOX_SECRET = 'prod_sandbox_secret_at_least_24_chars';
        // Optional integrations omitted must NOT break readiness
        delete process.env.GEMINI_API_KEY;
        delete process.env.EMAIL_PROVIDER_API_KEY;
        delete process.env.EMAIL_PROVIDER_WEBHOOK_URL;
        delete process.env.SMS_PROVIDER_API_KEY;
        delete process.env.SMS_PROVIDER_WEBHOOK_URL;

        const healthyProdApp = createApiApp({
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 9, statusCode: 404 }),
          },
        });

        const prodHealth = await request(healthyProdApp).get('/api/v1/health');
        expect(prodHealth.status).toBe(200);
        expect(prodHealth.body.status).toBe('ok');
        expect(prodHealth.body.phase).toBe('PRODUCTION_READY');
        expect(prodHealth.body.checks.ready).toBe(true);
        expect(prodHealth.body.capabilities.aiConfigured).toBe(false);
        expect(prodHealth.body.capabilities.emailConfigured).toBe(false);
        expect(prodHealth.body.capabilities.smsConfigured).toBe(false);

        const prodReady = await request(healthyProdApp).get('/api/v1/health/ready');
        expect(prodReady.status).toBe(200);
        expect(prodReady.body.status).toBe('ready');
        expect(prodReady.body.phase).toBe('PRODUCTION_READY');
        expect(prodReady.body.issues).toEqual([]);
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      else delete process.env.PAYMENT_SANDBOX_SECRET;
      if (prevGemini !== undefined) process.env.GEMINI_API_KEY = prevGemini;
      else delete process.env.GEMINI_API_KEY;
      if (prevEmailKey !== undefined) process.env.EMAIL_PROVIDER_API_KEY = prevEmailKey;
      else delete process.env.EMAIL_PROVIDER_API_KEY;
      if (prevEmailUrl !== undefined) process.env.EMAIL_PROVIDER_WEBHOOK_URL = prevEmailUrl;
      else delete process.env.EMAIL_PROVIDER_WEBHOOK_URL;
      if (prevSmsKey !== undefined) process.env.SMS_PROVIDER_API_KEY = prevSmsKey;
      else delete process.env.SMS_PROVIDER_API_KEY;
      if (prevSmsUrl !== undefined) process.env.SMS_PROVIDER_WEBHOOK_URL = prevSmsUrl;
      else delete process.env.SMS_PROVIDER_WEBHOOK_URL;
    }
  });

  it('echoes valid incoming x-trace-id header and returns normalized 404 envelope', async () => {
    const app = createApiApp({
      healthOptions: {
        checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 5, statusCode: 404 }),
      },
    });
    const res = await request(app)
      .get('/api/v1/health')
      .set('x-trace-id', 'trace_custom_01');
    expect(res.status).toBe(200);
    expect(res.body.traceId).toBe('trace_custom_01');

    const notFound = await request(app).get('/api/v1/nonexistent');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('ENDPOINT_NOT_FOUND');
    expect(notFound.body.error.message).toContain('یافت نشد');
    expect(notFound.body.error.traceId).toBeTruthy();
  });

  it('Part A2 Scenario 1 & 2: returns 503 FIRESTORE_UNREACHABLE and DEGRADED phase on unreachable or timed-out Firestore while keeping /health/live 200', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    try {
      await withTempDistHtml(async (distIndexPath) => {
        process.env.NODE_ENV = 'production';
        process.env.PAYMENT_SANDBOX_SECRET = 'prod_secret_valid_24_characters_long';

        // Scenario 1: Firestore unreachable (HTTP 503 / network error)
        const unreachableApp = createApiApp({
          healthOptions: {
            distIndexPath,
            fetchImpl: async () => new Response('down', { status: 503 }),
          },
        });
        const unreachableHealth = await request(unreachableApp).get('/api/v1/health');
        expect(unreachableHealth.status).toBe(200);
        expect(unreachableHealth.body.status).toBe('degraded');
        expect(unreachableHealth.body.phase).toBe('DEGRADED');
        expect(unreachableHealth.body.phase).not.toBe('PRODUCTION_READY');
        expect(unreachableHealth.body.checks.ready).toBe(false);
        expect(unreachableHealth.body.issues).toContain('FIRESTORE_UNREACHABLE');

        const unreachableReady = await request(unreachableApp).get('/api/v1/health/ready');
        expect(unreachableReady.status).toBe(503);
        expect(unreachableReady.body.status).toBe('not_ready');
        expect(unreachableReady.body.phase).toBe('DEGRADED');
        expect(unreachableReady.body.issues).toContain('FIRESTORE_UNREACHABLE');

        // Scenario 2: Firestore timeout (hanging fetch aborted via firestoreProbeTimeoutMs)
        const timeoutApp = createApiApp({
          healthOptions: {
            distIndexPath,
            firestoreProbeTimeoutMs: 200,
            fetchImpl: ((_url: RequestInfo | URL, init?: RequestInit) =>
              new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener('abort', () => {
                  const err = new Error('aborted');
                  err.name = 'AbortError';
                  reject(err);
                });
              })) as typeof fetch,
          },
        });

        const liveWhileTimeout = await request(timeoutApp).get('/api/v1/health/live');
        expect(liveWhileTimeout.status).toBe(200);
        expect(liveWhileTimeout.body.status).toBe('alive');

        const timeoutReady = await request(timeoutApp).get('/api/v1/health/ready');
        expect(timeoutReady.status).toBe(503);
        expect(timeoutReady.body.status).toBe('not_ready');
        expect(timeoutReady.body.phase).toBe('DEGRADED');
        expect(timeoutReady.body.checks.firestoreReachable).toBe(false);
        expect(timeoutReady.body.issues).toContain('FIRESTORE_UNREACHABLE');

        const timeoutHealth = await request(timeoutApp).get('/api/v1/health');
        expect(timeoutHealth.body.phase).toBe('DEGRADED');
        expect(timeoutHealth.body.status).toBe('degraded');
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      else delete process.env.PAYMENT_SANDBOX_SECRET;
    }
  });

  it('Part A2 Scenario 3 & 4: fails readiness on missing production payment config or missing dist/index.html', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    const prevMerchant = process.env.LIVE_PSP_MERCHANT_ID;
    try {
      await withTempDistHtml(async (distIndexPath) => {
        process.env.NODE_ENV = 'production';
        delete process.env.PAYMENT_SANDBOX_SECRET;
        delete process.env.LIVE_PSP_MERCHANT_ID;

        // Scenario 3: Missing production payment configuration
        const missingSecretApp = createApiApp({
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 8, statusCode: 404 }),
          },
        });
        const readyMissingSecret = await request(missingSecretApp).get('/api/v1/health/ready');
        expect(readyMissingSecret.status).toBe(503);
        expect(readyMissingSecret.body.status).toBe('not_ready');
        expect(readyMissingSecret.body.phase).toBe('DEGRADED');
        expect(readyMissingSecret.body.issues).toContain('PAYMENT_SANDBOX_SECRET_MISSING');

        const healthMissingSecret = await request(missingSecretApp).get('/api/v1/health');
        expect(healthMissingSecret.body.status).toBe('degraded');
        expect(healthMissingSecret.body.phase).toBe('DEGRADED');
        expect(healthMissingSecret.body.phase).not.toBe('PRODUCTION_READY');

        // Scenario 4: Missing production dist/index.html build artifact
        process.env.PAYMENT_SANDBOX_SECRET = 'prod_secret_valid_24_characters_long';
        const missingDistApp = createApiApp({
          healthOptions: {
            distIndexPath: path.join(os.tmpdir(), 'definitely_nonexistent_dir_sina', 'index.html'),
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 8, statusCode: 404 }),
          },
        });
        const readyMissingDist = await request(missingDistApp).get('/api/v1/health/ready');
        expect(readyMissingDist.status).toBe(503);
        expect(readyMissingDist.body.status).toBe('not_ready');
        expect(readyMissingDist.body.phase).toBe('DEGRADED');
        expect(readyMissingDist.body.checks.distBuilt).toBe(false);
        expect(readyMissingDist.body.issues).toContain('PRODUCTION_DIST_MISSING');

        const healthMissingDist = await request(missingDistApp).get('/api/v1/health');
        expect(healthMissingDist.body.status).toBe('degraded');
        expect(healthMissingDist.body.phase).toBe('DEGRADED');
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      else delete process.env.PAYMENT_SANDBOX_SECRET;
      if (prevMerchant !== undefined) process.env.LIVE_PSP_MERCHANT_ID = prevMerchant;
      else delete process.env.LIVE_PSP_MERCHANT_ID;
    }
  });

  it('Part A2 Scenario 5 & 6: detects invalid env config without leaking secrets and recovers after Firestore restoration', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    const prevRate = process.env.RATE_LIMIT_MAX_PER_MINUTE;
    const prevWebhook = process.env.EMAIL_PROVIDER_WEBHOOK_URL;
    try {
      await withTempDistHtml(async (distIndexPath) => {
        // Scenario 5: Invalid env configuration (short secret, bad NODE_ENV, bad webhook URL, bad rate limit)
        process.env.NODE_ENV = 'production';
        process.env.PAYMENT_SANDBOX_SECRET = 'too_short_sec';
        process.env.RATE_LIMIT_MAX_PER_MINUTE = 'not_a_number';
        process.env.EMAIL_PROVIDER_WEBHOOK_URL = 'invalid-url-without-scheme';

        const invalidEnvApp = createApiApp({
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 6, statusCode: 404 }),
          },
        });

        const invalidReady = await request(invalidEnvApp).get('/api/v1/health/ready');
        expect(invalidReady.status).toBe(503);
        expect(invalidReady.body.status).toBe('not_ready');
        expect(invalidReady.body.phase).toBe('DEGRADED');
        expect(invalidReady.body.checks.envConfigValid).toBe(false);
        expect(invalidReady.body.issues).toContain('INVALID_ENV_CONFIG');
        const serialized = JSON.stringify(invalidReady.body);
        expect(serialized).not.toContain('too_short_sec');
        expect(serialized).not.toContain('invalid-url-without-scheme');

        // Also test invalid NODE_ENV
        process.env.PAYMENT_SANDBOX_SECRET = 'prod_secret_valid_24_characters_long';
        process.env.RATE_LIMIT_MAX_PER_MINUTE = '120';
        delete process.env.EMAIL_PROVIDER_WEBHOOK_URL;
        process.env.NODE_ENV = 'broken_env_name';

        const badNodeEnvReady = await request(invalidEnvApp).get('/api/v1/health/ready');
        expect(badNodeEnvReady.status).toBe(503);
        expect(badNodeEnvReady.body.issues).toContain('INVALID_ENV_CONFIG');
        expect(badNodeEnvReady.body.phase).toBe('DEGRADED');

        // Scenario 6: Firestore recovery after temporary outage
        process.env.NODE_ENV = 'development';
        let probeCalls = 0;
        const recoveringApp = createApiApp({
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => {
              probeCalls += 1;
              if (probeCalls === 1) {
                return { reachable: false, latencyMs: 120, errorCode: 'HTTP_503' };
              }
              return { reachable: true, latencyMs: 7, statusCode: 404 };
            },
          },
        });

        const failedReady = await request(recoveringApp).get('/api/v1/health/ready');
        expect(failedReady.status).toBe(503);
        expect(failedReady.body.status).toBe('not_ready');
        expect(failedReady.body.phase).toBe('DEGRADED');
        expect(failedReady.body.issues).toContain('FIRESTORE_UNREACHABLE');

        const recoveredReady = await request(recoveringApp).get('/api/v1/health/ready');
        expect(recoveredReady.status).toBe(200);
        expect(recoveredReady.body.status).toBe('ready');
        expect(recoveredReady.body.phase).toBe('DEVELOPMENT_READY');
        expect(recoveredReady.body.issues).toEqual([]);

        const recoveredHealth = await request(recoveringApp).get('/api/v1/health');
        expect(recoveredHealth.status).toBe(200);
        expect(recoveredHealth.body.status).toBe('ok');
        expect(recoveredHealth.body.phase).toBe('DEVELOPMENT_READY');
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      else delete process.env.PAYMENT_SANDBOX_SECRET;
      if (prevRate !== undefined) process.env.RATE_LIMIT_MAX_PER_MINUTE = prevRate;
      else delete process.env.RATE_LIMIT_MAX_PER_MINUTE;
      if (prevWebhook !== undefined) process.env.EMAIL_PROVIDER_WEBHOOK_URL = prevWebhook;
      else delete process.env.EMAIL_PROVIDER_WEBHOOK_URL;
    }
  });

  it('Block 05-HOTFIX: enforces payment readiness integrity across all LIVE_PSP, secret, session store, invalid config, and recovery scenarios without leaking credentials', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;
    const prevMerchant = process.env.LIVE_PSP_MERCHANT_ID;
    const prevLiveEnabled = process.env.LIVE_PSP_ENABLED;
    const secretSentinel = 'super_secret_hmac_key_05_hotfix_32';
    const merchantSentinel = 'MERCHANT_CONFIDENTIAL_987654';

    try {
      const { evaluatePaymentCapabilities } = await import('../src/server/lib/paymentGateway.ts');
      const { InMemoryAtomicPaymentSessionStore } = await import('./helpers/testAuthStore.ts');

      await withTempDistHtml(async (distIndexPath) => {
        // Scenario 4: Prod + missing PAYMENT_SANDBOX_SECRET + LIVE_PSP_MERCHANT_ID SET MUST fail readiness
        process.env.NODE_ENV = 'production';
        delete process.env.PAYMENT_SANDBOX_SECRET;
        delete process.env.LIVE_PSP_ENABLED;
        process.env.LIVE_PSP_MERCHANT_ID = merchantSentinel;

        const bypassAttemptApp = createApiApp({
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 5, statusCode: 404 }),
          },
        });

        const bypassReady = await request(bypassAttemptApp).get('/api/v1/health/ready');
        expect(bypassReady.status).toBe(503);
        expect(bypassReady.body.status).toBe('not_ready');
        expect(bypassReady.body.phase).toBe('DEGRADED');
        expect(bypassReady.body.issues).toContain('PAYMENT_SANDBOX_SECRET_MISSING');
        expect(bypassReady.body.capabilities.paymentGatewayMode).toBe('UNAVAILABLE');
        expect(bypassReady.body.capabilities.payment.sandboxAvailable).toBe(false);
        expect(bypassReady.body.capabilities.payment.livePspImplemented).toBe(false);
        expect(bypassReady.body.capabilities.payment.livePspCredentialsPresent).toBe(true);
        expect(bypassReady.body.capabilities.payment.livePspAvailable).toBe(false);
        expect(JSON.stringify(bypassReady.body)).not.toContain(merchantSentinel);

        const bypassHealth = await request(bypassAttemptApp).get('/api/v1/health');
        expect(bypassHealth.status).toBe(200);
        expect(bypassHealth.body.status).toBe('degraded');
        expect(bypassHealth.body.phase).toBe('DEGRADED');
        expect(bypassHealth.body.phase).not.toBe('PRODUCTION_READY');
        expect(bypassHealth.body.checks.paymentSandboxReady).toBe(false);
        expect(bypassHealth.body.checks.paymentLiveReady).toBe(false);
        expect(bypassHealth.body.capabilities.paymentGatewayMode).not.toBe('LIVE_CONFIGURED');
        expect(JSON.stringify(bypassHealth.body)).not.toContain(merchantSentinel);

        // Scenario 5: Prod + valid PAYMENT_SANDBOX_SECRET + LIVE_PSP_MERCHANT_ID SET (live disabled/not implemented)
        // Sandbox IS ready & clearly labeled SANDBOX; live remains NOT_IMPLEMENTED / false
        process.env.PAYMENT_SANDBOX_SECRET = secretSentinel;
        const sandboxWithCredsHealth = await request(bypassAttemptApp).get('/api/v1/health');
        expect(sandboxWithCredsHealth.status).toBe(200);
        expect(sandboxWithCredsHealth.body.status).toBe('ok');
        expect(sandboxWithCredsHealth.body.phase).toBe('PRODUCTION_READY');
        expect(sandboxWithCredsHealth.body.capabilities.paymentGatewayMode).toBe('SANDBOX');
        expect(sandboxWithCredsHealth.body.capabilities.payment.sandboxAvailable).toBe(true);
        expect(sandboxWithCredsHealth.body.capabilities.payment.livePspImplemented).toBe(false);
        expect(sandboxWithCredsHealth.body.capabilities.payment.livePspCredentialsPresent).toBe(true);
        expect(sandboxWithCredsHealth.body.capabilities.payment.livePspEnabled).toBe(false);
        expect(sandboxWithCredsHealth.body.capabilities.payment.livePspAvailable).toBe(false);
        expect(sandboxWithCredsHealth.body.capabilities.payment.serviceStatus).toBe('OPERATIONAL_SANDBOX');
        expect(JSON.stringify(sandboxWithCredsHealth.body)).not.toContain(secretSentinel);
        expect(JSON.stringify(sandboxWithCredsHealth.body)).not.toContain(merchantSentinel);

        // Scenario 6: Explicit LIVE_PSP_ENABLED=true while live PSP integration is NOT implemented -> 503 DEGRADED
        process.env.LIVE_PSP_ENABLED = 'true';
        const liveEnabledUnimplReady = await request(bypassAttemptApp).get('/api/v1/health/ready');
        expect(liveEnabledUnimplReady.status).toBe(503);
        expect(liveEnabledUnimplReady.body.status).toBe('not_ready');
        expect(liveEnabledUnimplReady.body.phase).toBe('DEGRADED');
        expect(liveEnabledUnimplReady.body.issues).toContain('LIVE_PSP_NOT_IMPLEMENTED');
        expect(liveEnabledUnimplReady.body.capabilities.payment.livePspAvailable).toBe(false);
        expect(liveEnabledUnimplReady.body.capabilities.payment.livePspEnabled).toBe(true);
        expect(liveEnabledUnimplReady.body.capabilities.payment.activeGatewayMode).toBe('UNAVAILABLE');

        // Scenario 7 & 8 & 9: Simulated live PSP adapter capability matrix (Rows 7, 8, 9)
        delete process.env.LIVE_PSP_ENABLED;
        const row7Disabled = evaluatePaymentCapabilities({
          isProduction: true,
          livePspAdapterImplemented: true,
          sessionStore: { isPersistent: true },
        });
        expect(row7Disabled.livePspImplemented).toBe(true);
        expect(row7Disabled.livePspEnabled).toBe(false);
        expect(row7Disabled.livePspAvailable).toBe(false);
        expect(row7Disabled.activeGatewayMode).toBe('SANDBOX');
        expect(row7Disabled.ready).toBe(true);

        process.env.LIVE_PSP_ENABLED = 'true';
        delete process.env.LIVE_PSP_MERCHANT_ID;
        const row8MissingCredsApp = createApiApp({
          healthOptions: {
            distIndexPath,
            livePspAdapterImplemented: true,
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 4, statusCode: 404 }),
          },
        });
        const row8Ready = await request(row8MissingCredsApp).get('/api/v1/health/ready');
        expect(row8Ready.status).toBe(503);
        expect(row8Ready.body.issues).toContain('LIVE_PSP_CREDENTIALS_MISSING');
        expect(row8Ready.body.capabilities.payment.livePspAvailable).toBe(false);

        process.env.LIVE_PSP_MERCHANT_ID = merchantSentinel;
        const row9LiveReady = evaluatePaymentCapabilities({
          isProduction: true,
          livePspAdapterImplemented: true,
          livePspOperational: true,
          sessionStore: { isPersistent: true },
        });
        expect(row9LiveReady.livePspAvailable).toBe(true);
        expect(row9LiveReady.livePspVerified).toBe(true);
        expect(row9LiveReady.activeGatewayMode).toBe('LIVE_PSP');
        expect(row9LiveReady.serviceStatus).toBe('OPERATIONAL_LIVE');
        expect(row9LiveReady.ready).toBe(true);

        // Scenario 9 (Part C1): Persistent payment session store unavailable or non-persistent in prod -> 503
        delete process.env.LIVE_PSP_ENABLED;
        const sharedNonPersistent = new InMemoryAtomicPaymentSessionStore({ isPersistent: false });
        const nonPersistentApp = createApiApp({
          paymentSessionStore: sharedNonPersistent,
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 4, statusCode: 404 }),
          },
        });
        const nonPersistentReady = await request(nonPersistentApp).get('/api/v1/health/ready');
        expect(nonPersistentReady.status).toBe(503);
        expect(nonPersistentReady.body.phase).toBe('DEGRADED');
        expect(nonPersistentReady.body.issues).toContain('PAYMENT_SESSION_STORE_UNAVAILABLE');
        expect(nonPersistentReady.body.checks.paymentSessionStoreReady).toBe(false);
        expect(nonPersistentReady.body.checks.paymentSandboxReady).toBe(false);

        // Scenario 10 & 11 (Part C1): Store temporary outage + invalid config -> DEGRADED 503, then full recovery -> 200
        let storeHealthy = false;
        const recoverableStore = new InMemoryAtomicPaymentSessionStore({ isPersistent: true });
        process.env.PAYMENT_SANDBOX_SECRET = 'MY_PLACEHOLDER_SECRET_IN_PROD';
        process.env.LIVE_PSP_ENABLED = 'invalid_bool';
        const recoveringApp = createApiApp({
          paymentSessionStore: recoverableStore,
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 5, statusCode: 404 }),
            checkPaymentSessionStore: () => storeHealthy,
          },
        });

        const degradedRes = await request(recoveringApp).get('/api/v1/health/ready');
        expect(degradedRes.status).toBe(503);
        expect(degradedRes.body.phase).toBe('DEGRADED');
        expect(degradedRes.body.issues).toContain('PAYMENT_SESSION_STORE_UNAVAILABLE');
        expect(degradedRes.body.issues).toContain('INVALID_PAYMENT_CONFIG');
        expect(degradedRes.body.issues).toContain('INVALID_ENV_CONFIG');
        expect(JSON.stringify(degradedRes.body)).not.toContain('MY_PLACEHOLDER_SECRET_IN_PROD');

        // Restore store & config -> recovers to PRODUCTION_READY 200
        storeHealthy = true;
        process.env.PAYMENT_SANDBOX_SECRET = secretSentinel;
        process.env.LIVE_PSP_ENABLED = 'false';
        const recoveredRes = await request(recoveringApp).get('/api/v1/health/ready');
        expect(recoveredRes.status).toBe(200);
        expect(recoveredRes.body.status).toBe('ready');
        expect(recoveredRes.body.phase).toBe('PRODUCTION_READY');
        expect(recoveredRes.body.issues).toEqual([]);
        expect(recoveredRes.body.checks.paymentSandboxReady).toBe(true);
        expect(recoveredRes.body.checks.paymentSessionStoreReady).toBe(true);
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      else delete process.env.PAYMENT_SANDBOX_SECRET;
      if (prevMerchant !== undefined) process.env.LIVE_PSP_MERCHANT_ID = prevMerchant;
      else delete process.env.LIVE_PSP_MERCHANT_ID;
      if (prevLiveEnabled !== undefined) process.env.LIVE_PSP_ENABLED = prevLiveEnabled;
      else delete process.env.LIVE_PSP_ENABLED;
    }
  });

  it('Block 06 Part A2: enforces single-source payment gateway/store consistency across /health, /health/ready, /payments/capabilities, checkout/verify, and startup config', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.PAYMENT_SANDBOX_SECRET;

    try {
      const { createFirestorePaymentSessionStore, createPaymentGateway } = await import(
        '../src/server/lib/paymentGateway.ts'
      );
      const { createHealthRouter } = await import('../src/server/routes/health.ts');
      const {
        buildTestDecodedToken,
        createSimpleFirmAuthStore,
        InMemoryAtomicPaymentSessionStore,
        InMemoryPersistentSessionRevocationStore,
      } = await import('./helpers/testAuthStore.ts');

      const authStore = createSimpleFirmAuthStore({
        uid: 'usr_client_a2',
        firmId: 'firm_demo',
        firmOwnerUid: 'usr_owner_1',
        roles: ['CLIENT'],
        invoiceId: 'inv_demo',
      });
      const verifyToken = async () =>
        buildTestDecodedToken('usr_client_a2', { email: 'client_a2@example.com' });

      // Test 5: Mismatched gateway and store MUST throw immediately rather than failing silently
      const storeA = new InMemoryAtomicPaymentSessionStore();
      const storeB = new InMemoryAtomicPaymentSessionStore();
      const gwA = createPaymentGateway({ sessionStore: storeA });

      expect(() =>
        createApiApp({
          paymentGateway: gwA,
          paymentSessionStore: storeB,
        }),
      ).toThrow(/PAYMENT_GATEWAY_STORE_MISMATCH/);

      expect(() =>
        createApiApp({
          paymentGateway: gwA,
          healthOptions: { paymentSessionStore: storeB },
        }),
      ).toThrow(/PAYMENT_GATEWAY_STORE_MISMATCH/);

      expect(() =>
        createHealthRouter({
          paymentGateway: gwA,
          paymentSessionStore: storeB,
        }),
      ).toThrow(/PAYMENT_GATEWAY_STORE_MISMATCH/);

      await withTempDistHtml(async (distIndexPath) => {
        process.env.NODE_ENV = 'production';
        process.env.PAYMENT_SANDBOX_SECRET = 'block06_a2_valid_prod_secret_32ch';

        // Test 1: Healthy gateway + healthy store -> full parity across /health, /health/ready, /payments/capabilities, checkout/verify
        let storeHealthy = true;
        const sharedStore = new InMemoryAtomicPaymentSessionStore();
        const sharedGw = createPaymentGateway({ sessionStore: sharedStore });
        const parityApp = createApiApp({
          verifyToken,
          revocationStore: new InMemoryPersistentSessionRevocationStore(),
          authorizationStore: authStore,
          paymentGateway: sharedGw,
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => ({ reachable: true, latencyMs: 4, statusCode: 404 }),
            checkPaymentSessionStore: () => storeHealthy,
          },
        });

        const h1 = await request(parityApp).get('/api/v1/health');
        const r1 = await request(parityApp).get('/api/v1/health/ready');
        const c1 = await request(parityApp)
          .get('/api/v1/payments/capabilities')
          .set('Authorization', 'Bearer tok');
        expect(h1.body.capabilities.payment).toEqual(r1.body.capabilities.payment);
        expect(c1.body.capabilities).toEqual(r1.body.capabilities.payment);
        expect(c1.body.capabilities.activeGatewayMode).toBe('SANDBOX');
        expect(c1.body.capabilities.sandboxAvailable).toBe(true);

        const co1 = await request(parityApp)
          .post('/api/v1/payments/sandbox/checkout')
          .set('Authorization', 'Bearer tok')
          .send({
            firmId: 'firm_demo',
            invoiceId: 'inv_demo',
            amount: 1_000_000,
            currencyUnit: 'IRT',
            invoiceTitle: 'هم‌ترازی کامل A2',
          });
        expect(co1.status).toBe(200);
        const v1 = await request(parityApp)
          .post('/api/v1/payments/sandbox/verify')
          .set('Authorization', 'Bearer tok')
          .send({ sessionToken: co1.body.sessionToken, simulateOutcome: 'SUCCEED' });
        expect(v1.status).toBe(200);

        // Test 2: Gateway healthy + store unavailable -> /health, /health/ready, /payments/capabilities & checkout all agree UNAVAILABLE / 503
        storeHealthy = false;
        const h2 = await request(parityApp).get('/api/v1/health');
        const r2 = await request(parityApp).get('/api/v1/health/ready');
        const c2 = await request(parityApp)
          .get('/api/v1/payments/capabilities')
          .set('Authorization', 'Bearer tok');
        expect(r2.status).toBe(503);
        expect(h2.body.capabilities.payment).toEqual(r2.body.capabilities.payment);
        expect(c2.body.capabilities).toEqual(r2.body.capabilities.payment);
        expect(c2.body.capabilities.activeGatewayMode).toBe('UNAVAILABLE');
        expect(c2.body.capabilities.sandboxAvailable).toBe(false);
        expect(c2.body.capabilities.persistentSessionStoreAvailable).toBe(false);

        const co2 = await request(parityApp)
          .post('/api/v1/payments/sandbox/checkout')
          .set('Authorization', 'Bearer tok')
          .send({
            firmId: 'firm_demo',
            invoiceId: 'inv_demo',
            amount: 1_000_000,
            currencyUnit: 'IRT',
            invoiceTitle: 'عدم دسترسی ذخیره‌ساز',
          });
        expect(co2.status).toBe(503);
        expect(co2.body.error.code).toBe('PAYMENT_SESSION_STORE_UNAVAILABLE');

        // Test 6: Store outage recovers -> all endpoints recover together
        storeHealthy = true;
        const r6 = await request(parityApp).get('/api/v1/health/ready');
        const c6 = await request(parityApp)
          .get('/api/v1/payments/capabilities')
          .set('Authorization', 'Bearer tok');
        expect(r6.status).toBe(200);
        expect(r6.body.phase).toBe('PRODUCTION_READY');
        expect(c6.body.capabilities).toEqual(r6.body.capabilities.payment);
        expect(c6.body.capabilities.activeGatewayMode).toBe('SANDBOX');
        const co6 = await request(parityApp)
          .post('/api/v1/payments/sandbox/checkout')
          .set('Authorization', 'Bearer tok')
          .send({
            firmId: 'firm_demo',
            invoiceId: 'inv_demo',
            amount: 1_000_000,
            currencyUnit: 'IRT',
            invoiceTitle: 'بازیابی پس از اختلال',
          });
        expect(co6.status).toBe(200);

        // Test 3: Firestore-backed gateway + Firestore unreachable -> /health, /health/ready & /payments/capabilities all report UNAVAILABLE
        const fsStore = createFirestorePaymentSessionStore({
          projectId: 'proj',
          databaseId: 'db',
          fetchImpl: async () => new Response('down', { status: 503 }),
        });
        const fsApp = createApiApp({
          verifyToken,
          revocationStore: new InMemoryPersistentSessionRevocationStore(),
          authorizationStore: authStore,
          paymentGateway: createPaymentGateway({ sessionStore: fsStore }),
          healthOptions: {
            distIndexPath,
            checkFirestoreDependency: async () => ({ reachable: false, latencyMs: 50, errorCode: 'HTTP_503' }),
          },
        });
        const h3 = await request(fsApp).get('/api/v1/health');
        const r3 = await request(fsApp).get('/api/v1/health/ready');
        const c3 = await request(fsApp)
          .get('/api/v1/payments/capabilities')
          .set('Authorization', 'Bearer tok');
        expect(r3.status).toBe(503);
        expect(h3.body.capabilities.payment).toEqual(r3.body.capabilities.payment);
        expect(c3.body.capabilities).toEqual(r3.body.capabilities.payment);
        expect(c3.body.capabilities.activeGatewayMode).toBe('UNAVAILABLE');
        expect(c3.body.capabilities.sandboxAvailable).toBe(false);

        // Test 4: Production + missing/invalid PAYMENT_SANDBOX_SECRET -> /health, /health/ready, /payments/capabilities & checkout all agree
        delete process.env.PAYMENT_SANDBOX_SECRET;
        const h4 = await request(parityApp).get('/api/v1/health');
        const r4 = await request(parityApp).get('/api/v1/health/ready');
        const c4 = await request(parityApp)
          .get('/api/v1/payments/capabilities')
          .set('Authorization', 'Bearer tok');
        expect(r4.status).toBe(503);
        expect(h4.body.capabilities.payment).toEqual(r4.body.capabilities.payment);
        expect(c4.body.capabilities).toEqual(r4.body.capabilities.payment);
        expect(c4.body.capabilities.activeGatewayMode).toBe('UNAVAILABLE');
        expect(c4.body.capabilities.issues).toContain('PAYMENT_SANDBOX_SECRET_MISSING');

        const co4 = await request(parityApp)
          .post('/api/v1/payments/sandbox/checkout')
          .set('Authorization', 'Bearer tok')
          .send({
            firmId: 'firm_demo',
            invoiceId: 'inv_demo',
            amount: 1_000_000,
            currencyUnit: 'IRT',
            invoiceTitle: 'فقدان کلید تولید',
          });
        expect(co4.status).toBe(503);
        expect(co4.body.error.code).toBe('PAYMENT_SANDBOX_SECRET_MISSING');
      });
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevSecret !== undefined) process.env.PAYMENT_SANDBOX_SECRET = prevSecret;
      else delete process.env.PAYMENT_SANDBOX_SECRET;
    }
  });
});
