import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import firebaseConfig from '../../../firebase-applet-config.json' with { type: 'json' };
import {
  defaultPaymentGateway,
  type PaymentCapabilitySnapshot,
  type PaymentGatewayAdapter,
  type PaymentSessionStore,
} from '../lib/paymentGateway.ts';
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
  distIndexPath?: string;
  paymentGateway?: PaymentGatewayAdapter;
  paymentSessionStore?: PaymentSessionStore;
  checkPaymentSessionStore?: () => Promise<boolean> | boolean;
  livePspAdapterImplemented?: boolean;
  livePspOperational?: boolean;
}

const VALID_NODE_ENVS = new Set(['development', 'production', 'test']);

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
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

function hasInvalidNonPaymentEnvConfiguration(): boolean {
  const rawNodeEnv = process.env.NODE_ENV;
  if (rawNodeEnv !== undefined && rawNodeEnv.trim() !== '' && !VALID_NODE_ENVS.has(rawNodeEnv.trim())) {
    return true;
  }

  if (!firebaseConfig.projectId?.trim() || !firebaseConfig.firestoreDatabaseId?.trim()) {
    return true;
  }

  const rawRateLimit = process.env.RATE_LIMIT_MAX_PER_MINUTE;
  if (rawRateLimit !== undefined && rawRateLimit.trim() !== '') {
    const trimmedRate = rawRateLimit.trim();
    if (!/^[1-9]\d*$/.test(trimmedRate)) {
      return true;
    }
  }

  const rawAppUrl = process.env.APP_URL?.trim();
  if (rawAppUrl && !isValidHttpUrl(rawAppUrl)) {
    return true;
  }

  const rawEmailWebhook = process.env.EMAIL_PROVIDER_WEBHOOK_URL?.trim();
  if (rawEmailWebhook && !isValidHttpUrl(rawEmailWebhook)) {
    return true;
  }

  const rawSmsWebhook = process.env.SMS_PROVIDER_WEBHOOK_URL?.trim();
  if (rawSmsWebhook && !isValidHttpUrl(rawSmsWebhook)) {
    return true;
  }

  return false;
}

async function evaluateHealthChecks(
  checkFirestore: FirestoreHealthChecker,
  options: HealthRouterOptions = {},
): Promise<{
  isProduction: boolean;
  distBuilt: boolean;
  aiConfigured: boolean;
  emailConfigured: boolean;
  smsConfigured: boolean;
  payment: PaymentCapabilitySnapshot;
  envConfigInvalid: boolean;
  firestoreCheck: FirestoreHealthCheckResult;
  readinessIssues: string[];
  ready: boolean;
  phase: 'DEGRADED' | 'PRODUCTION_READY' | 'DEVELOPMENT_READY';
}> {
  const rawNodeEnv = process.env.NODE_ENV?.trim();
  const isProduction = rawNodeEnv === 'production';
  const distIndexPath = options.distIndexPath ?? path.resolve(process.cwd(), 'dist', 'index.html');
  const distBuilt = fs.existsSync(distIndexPath);
  const aiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const emailConfigured = Boolean(
    process.env.EMAIL_PROVIDER_API_KEY?.trim() &&
      process.env.EMAIL_PROVIDER_WEBHOOK_URL?.trim() &&
      isValidHttpUrl(process.env.EMAIL_PROVIDER_WEBHOOK_URL.trim()),
  );
  const smsConfigured = Boolean(
    process.env.SMS_PROVIDER_API_KEY?.trim() &&
      process.env.SMS_PROVIDER_WEBHOOK_URL?.trim() &&
      isValidHttpUrl(process.env.SMS_PROVIDER_WEBHOOK_URL.trim()),
  );

  const firestoreCheck = await checkFirestore();

  const activeGateway = options.paymentGateway ?? defaultPaymentGateway;
  let sessionStoreAvailable: boolean;
  let storePersistentFlag: boolean;

  if (options.paymentSessionStore) {
    storePersistentFlag = options.paymentSessionStore.isPersistent;
    sessionStoreAvailable = options.checkPaymentSessionStore
      ? Boolean(await options.checkPaymentSessionStore())
      : options.paymentSessionStore.isPersistent && options.paymentSessionStore.unavailable !== true;
  } else {
    storePersistentFlag = activeGateway.isPersistentStore;
    if (options.checkPaymentSessionStore) {
      sessionStoreAvailable = Boolean(await options.checkPaymentSessionStore());
    } else if (activeGateway.isFirestoreBacked) {
      sessionStoreAvailable = activeGateway.isPersistentStore && firestoreCheck.reachable;
    } else {
      sessionStoreAvailable = activeGateway.isPersistentStore;
    }
  }

  const payment = activeGateway.getCapabilities({
    isProduction,
    sessionStore: {
      isPersistent: storePersistentFlag,
      unavailable: !sessionStoreAvailable,
    },
    sessionStoreAvailable,
    livePspAdapterImplemented: options.livePspAdapterImplemented,
    livePspOperational: options.livePspOperational,
  });

  const nonPaymentEnvInvalid = hasInvalidNonPaymentEnvConfiguration();
  const paymentEnvInvalid = payment.issues.includes('INVALID_PAYMENT_CONFIG');
  const envConfigInvalid = nonPaymentEnvInvalid || paymentEnvInvalid;

  const readinessIssues = new Set<string>();
  if (!firestoreCheck.reachable) {
    readinessIssues.add('FIRESTORE_UNREACHABLE');
  }
  if (isProduction && !distBuilt) {
    readinessIssues.add('PRODUCTION_DIST_MISSING');
  }
  for (const issue of payment.issues) {
    readinessIssues.add(issue);
  }
  if (envConfigInvalid) {
    readinessIssues.add('INVALID_ENV_CONFIG');
  }

  const issues = Array.from(readinessIssues);
  const ready = issues.length === 0 && payment.ready;
  const phase = !ready
    ? 'DEGRADED'
    : isProduction
      ? 'PRODUCTION_READY'
      : 'DEVELOPMENT_READY';

  return {
    isProduction,
    distBuilt,
    aiConfigured,
    emailConfigured,
    smsConfigured,
    payment,
    envConfigInvalid,
    firestoreCheck,
    readinessIssues: issues,
    ready,
    phase,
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
      const checks = await evaluateHealthChecks(checkFirestore, options);
      res.status(200).json({
        status: checks.ready ? 'ok' : 'degraded',
        service: 'sina-legal-automation',
        phase: checks.phase,
        environment: checks.isProduction ? 'production' : 'development',
        timezone: 'Asia/Tehran',
        issues: checks.readinessIssues,
        capabilities: {
          aiConfigured: checks.aiConfigured,
          emailConfigured: checks.emailConfigured,
          smsConfigured: checks.smsConfigured,
          paymentGatewayMode: checks.payment.activeGatewayMode,
          payment: checks.payment,
        },
        checks: {
          distBuilt: checks.distBuilt,
          firestoreReachable: checks.firestoreCheck.reachable,
          firestoreLatencyMs: checks.firestoreCheck.latencyMs,
          paymentSandboxReady: checks.payment.sandboxAvailable,
          paymentLiveReady: checks.payment.livePspAvailable,
          paymentSessionStoreReady: checks.payment.persistentSessionStoreAvailable,
          envConfigValid: !checks.envConfigInvalid,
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
      const checks = await evaluateHealthChecks(checkFirestore, options);
      const statusCode = checks.ready ? 200 : 503;
      res.status(statusCode).json({
        status: checks.ready ? 'ready' : 'not_ready',
        phase: checks.phase,
        service: 'sina-legal-automation',
        environment: checks.isProduction ? 'production' : 'development',
        issues: checks.readinessIssues,
        capabilities: {
          paymentGatewayMode: checks.payment.activeGatewayMode,
          payment: checks.payment,
        },
        checks: {
          distBuilt: checks.distBuilt,
          firestoreReachable: checks.firestoreCheck.reachable,
          firestoreLatencyMs: checks.firestoreCheck.latencyMs,
          paymentSandboxSecretConfigured: checks.payment.sandboxSigningKeyConfigured,
          paymentSandboxReady: checks.payment.sandboxAvailable,
          paymentLiveReady: checks.payment.livePspAvailable,
          paymentSessionStoreReady: checks.payment.persistentSessionStoreAvailable,
          envConfigValid: !checks.envConfigInvalid,
          aiConfigured: checks.aiConfigured,
          emailConfigured: checks.emailConfigured,
          smsConfigured: checks.smsConfigured,
          ready: checks.ready,
        },
        timestamp: new Date().toISOString(),
        traceId: req.traceId ?? null,
      });
    }),
  );

  return router;
}

export const healthRouter = createHealthRouter();
