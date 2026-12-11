import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };
import { asyncRouteHandler } from '../middleware/authorizeFirmOperation.ts';
import type { TracedRequest } from '../middleware/traceId.ts';

export interface FirestoreHealthCheckResult {
  reachable: boolean;
  latencyMs: number;
  statusCode?: number;
  errorCode?: string;
}

export type FirestoreHealthChecker = () => Promise<FirestoreHealthCheckResult>;

export interface HealthRouterOptions {
  checkFirestoreDependency?: FirestoreHealthChecker;
  firestoreProbeTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function createDefaultFirestoreHealthChecker(
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): FirestoreHealthChecker {
  const timeoutMs = Math.max(200, Math.min(options.timeoutMs ?? 1_500, 5_000));
  const probeUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId,
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/__health__/probe`;

  return async () => {
    const activeFetch = options.fetchImpl ?? globalThis.fetch;
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await activeFetch(probeUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      const latencyMs = Math.max(0, Date.now() - startedAt);
      // 200/401/403/404 all confirm Firestore REST endpoint is reachable & responsive;
      // 429/5xx indicate downstream service unavailability or throttling.
      const reachable = response.status < 500 && response.status !== 429;
      return {
        reachable,
        latencyMs,
        statusCode: response.status,
        ...(reachable ? {} : { errorCode: `HTTP_${response.status}` }),
      };
    } catch (err) {
      const latencyMs = Math.max(0, Date.now() - startedAt);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      return {
        reachable: false,
        latencyMs,
        errorCode: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
      };
    } finally {
      clearTimeout(timer);
    }
  };
}

async function evaluateHealthChecks(checkFirestore: FirestoreHealthChecker) {
  const isProduction = process.env.NODE_ENV === 'production';
  const distIndexPath = path.resolve(process.cwd(), 'dist', 'index.html');
  const distBuilt = fs.existsSync(distIndexPath);
  const aiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const emailConfigured = Boolean(
    process.env.EMAIL_PROVIDER_API_KEY?.trim() && process.env.EMAIL_PROVIDER_WEBHOOK_URL?.trim(),
  );
  const smsConfigured = Boolean(
    process.env.SMS_PROVIDER_API_KEY?.trim() && process.env.SMS_PROVIDER_WEBHOOK_URL?.trim(),
  );
  const paymentSandboxSecretConfigured = Boolean(process.env.PAYMENT_SANDBOX_SECRET?.trim());
  const livePspConfigured = Boolean(process.env.LIVE_PSP_MERCHANT_ID?.trim());

  const firestoreCheck = await checkFirestore();

  const readinessIssues: string[] = [];
  if (!firestoreCheck.reachable) {
    readinessIssues.push('FIRESTORE_UNREACHABLE');
  }
  if (isProduction && !distBuilt) {
    readinessIssues.push('PRODUCTION_DIST_MISSING');
  }
  if (isProduction && !paymentSandboxSecretConfigured && !livePspConfigured) {
    readinessIssues.push('PAYMENT_SANDBOX_SECRET_MISSING');
  }

  return {
    isProduction,
    distBuilt,
    aiConfigured,
    emailConfigured,
    smsConfigured,
    paymentSandboxSecretConfigured,
    livePspConfigured,
    firestoreCheck,
    readinessIssues,
    ready: readinessIssues.length === 0,
  };
}

export function createHealthRouter(options: HealthRouterOptions = {}): Router {
  const router = Router();
  const checkFirestore =
    options.checkFirestoreDependency ??
    createDefaultFirestoreHealthChecker({
      timeoutMs: options.firestoreProbeTimeoutMs,
      fetchImpl: options.fetchImpl,
    });

  router.get(
    '/health',
    asyncRouteHandler<TracedRequest>(async (req, res) => {
      const checks = await evaluateHealthChecks(checkFirestore);
      res.status(200).json({
        status: 'ok',
        service: 'sina-legal-automation',
        phase: 'PRODUCTION_READY',
        environment: checks.isProduction ? 'production' : 'development',
        timezone: 'Asia/Tehran',
        capabilities: {
          aiConfigured: checks.aiConfigured,
          emailConfigured: checks.emailConfigured,
          smsConfigured: checks.smsConfigured,
          paymentGatewayMode: checks.livePspConfigured ? 'LIVE_CONFIGURED' : 'SANDBOX',
        },
        checks: {
          distBuilt: checks.distBuilt,
          firestoreReachable: checks.firestoreCheck.reachable,
          firestoreLatencyMs: checks.firestoreCheck.latencyMs,
          paymentSandboxReady: checks.isProduction ? checks.paymentSandboxSecretConfigured : true,
          externalEmailWebhook: checks.emailConfigured,
          externalSmsWebhook: checks.smsConfigured,
          ready: checks.ready,
        },
        timestamp: new Date().toISOString(),
        traceId: req.traceId ?? null,
      });
    }),
  );

  router.get('/health/live', (req: TracedRequest, res) => {
    res.status(200).json({
      status: 'alive',
      service: 'sina-legal-automation',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
      traceId: req.traceId ?? null,
    });
  });

  router.get(
    '/health/ready',
    asyncRouteHandler<TracedRequest>(async (req, res) => {
      const checks = await evaluateHealthChecks(checkFirestore);
      const statusCode = checks.ready ? 200 : 503;
      res.status(statusCode).json({
        status: checks.ready ? 'ready' : 'not_ready',
        service: 'sina-legal-automation',
        environment: checks.isProduction ? 'production' : 'development',
        issues: checks.readinessIssues,
        checks: {
          distBuilt: checks.distBuilt,
          firestoreReachable: checks.firestoreCheck.reachable,
          firestoreLatencyMs: checks.firestoreCheck.latencyMs,
          paymentSandboxSecretConfigured: checks.paymentSandboxSecretConfigured,
          aiConfigured: checks.aiConfigured,
          emailConfigured: checks.emailConfigured,
          smsConfigured: checks.smsConfigured,
        },
        timestamp: new Date().toISOString(),
        traceId: req.traceId ?? null,
      });
    }),
  );

  return router;
}

export const healthRouter = createHealthRouter();
