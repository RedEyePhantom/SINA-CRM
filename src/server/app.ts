import express from 'express';
import type { Express } from 'express';
import type {
  LegalAssistantRunner,
  LegalDocAnalysisRunner,
  LegalDraftGeneratorRunner,
  OcrExtractor,
  RagEmbedder,
  RagQueryEmbedder,
} from './lib/gemini.ts';
import type { NotificationDispatcher } from './lib/notificationProvider.ts';
import {
  assertConsistentGatewayAndStore,
  type PaymentGatewayAdapter,
  type PaymentSessionStore,
} from './lib/paymentGateway.ts';
import {
  createFirestoreRestAuthorizationStore,
  type TrustedAuthorizationStore,
} from './lib/serverAuthorization.ts';
import {
  defaultSessionRevocationStore,
  type SessionRevocationStore,
} from './lib/sessionRevocation.ts';
import { errorHandler, notFoundApiHandler } from './middleware/errorHandler.ts';
import { createApiRateLimiter } from './middleware/rateLimit.ts';
import type { TokenVerifier } from './middleware/requireFirebaseAuth.ts';
import { traceIdMiddleware } from './middleware/traceId.ts';
import { createAdminUsersRouter } from './routes/adminUsers.ts';
import { createAiRouter } from './routes/ai.ts';
import { createAuthRouter } from './routes/auth.ts';
import {
  createDefaultFirestoreHealthChecker,
  createHealthRouter,
  type HealthRouterOptions,
} from './routes/health.ts';
import { createNotificationsRouter } from './routes/notifications.ts';
import { createOcrRouter } from './routes/ocr.ts';
import { createPaymentsRouter } from './routes/payments.ts';
import { createRagRouter } from './routes/rag.ts';
import { createWorkflowsRouter } from './routes/workflows.ts';
import type { WorkflowEngine } from './lib/workflowStore.ts';

export interface ApiAppOptions {
  verifyToken?: TokenVerifier;
  revocationStore?: SessionRevocationStore;
  authorizationStore?: TrustedAuthorizationStore;
  rateLimitMaxPerMinute?: number;
  ocrExtractor?: OcrExtractor;
  aiAssistantRunner?: LegalAssistantRunner;
  aiDocAnalysisRunner?: LegalDocAnalysisRunner;
  aiDraftRunner?: LegalDraftGeneratorRunner;
  ragEmbedder?: RagEmbedder;
  ragQueryEmbedder?: RagQueryEmbedder;
  notificationDispatcher?: NotificationDispatcher;
  paymentSessionStore?: PaymentSessionStore;
  paymentGateway?: PaymentGatewayAdapter;
  workflowEngine?: WorkflowEngine;
  healthOptions?: HealthRouterOptions;
}

export function createApiApp(options: ApiAppOptions = {}): Express {
  const app = express();
  const revocationStore = options.revocationStore ?? defaultSessionRevocationStore;
  const authorizationStore =
    options.authorizationStore ?? createFirestoreRestAuthorizationStore({ maxReadRetries: 2 });
  const topLevelGateway =
    options.paymentGateway || options.paymentSessionStore
      ? assertConsistentGatewayAndStore(options.paymentGateway, options.paymentSessionStore)
      : undefined;

  if (
    options.healthOptions?.paymentGateway &&
    options.healthOptions?.paymentSessionStore &&
    options.healthOptions.paymentGateway.sessionStore !== options.healthOptions.paymentSessionStore
  ) {
    throw new Error(
      'PAYMENT_GATEWAY_STORE_MISMATCH: healthOptions.paymentSessionStore must match healthOptions.paymentGateway.sessionStore.',
    );
  }

  if (
    topLevelGateway &&
    options.healthOptions?.paymentGateway &&
    options.healthOptions.paymentGateway !== topLevelGateway
  ) {
    throw new Error(
      'PAYMENT_GATEWAY_MISMATCH: healthOptions.paymentGateway must match paymentGateway.',
    );
  }

  if (
    topLevelGateway &&
    options.healthOptions?.paymentSessionStore &&
    options.healthOptions.paymentSessionStore !== topLevelGateway.sessionStore
  ) {
    throw new Error(
      'PAYMENT_GATEWAY_STORE_MISMATCH: healthOptions.paymentSessionStore must match paymentGateway.sessionStore.',
    );
  }

  const paymentGateway =
    topLevelGateway ??
    (options.healthOptions?.paymentGateway || options.healthOptions?.paymentSessionStore
      ? assertConsistentGatewayAndStore(
          options.healthOptions.paymentGateway,
          options.healthOptions.paymentSessionStore,
        )
      : undefined);

  const checkFirestoreDependency =
    options.healthOptions?.checkFirestoreDependency ??
    createDefaultFirestoreHealthChecker({
      timeoutMs: options.healthOptions?.firestoreProbeTimeoutMs,
      fetchImpl: options.healthOptions?.fetchImpl,
    });

  app.disable('x-powered-by');
  app.set('trust proxy', true);
  const emulatorConnectSrc =
    process.env.NODE_ENV !== 'production' &&
    (process.env.FIRESTORE_EMULATOR_HOST ||
      process.env.FIREBASE_AUTH_EMULATOR_HOST ||
      process.env.VITE_USE_FIREBASE_EMULATORS === 'true')
      ? ' http://127.0.0.1:19099 http://127.0.0.1:18080 http://localhost:19099 http://localhost:18080'
      : '';

  const cspHeader = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://*.googleusercontent.com https://www.gstatic.com",
    `connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com wss://*.firebaseio.com${emulatorConnectSrc}`,
    "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com",
  ].join('; ');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Content-Security-Policy', cspHeader);
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  app.use(traceIdMiddleware);
  app.use(
    '/api/v1',
    createApiRateLimiter({
      maxRequests: options.rateLimitMaxPerMinute,
    }),
  );
  app.use(
    '/api/v1',
    createOcrRouter(
      options.verifyToken,
      options.ocrExtractor,
      revocationStore,
      authorizationStore,
    ),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use(
    '/api/v1',
    createHealthRouter({
      ...options.healthOptions,
      checkFirestoreDependency,
      paymentGateway,
      paymentSessionStore: paymentGateway?.sessionStore,
    }),
  );
  app.use('/api/v1', createAuthRouter(options.verifyToken, revocationStore, authorizationStore));
  app.use('/api/v1', createAdminUsersRouter(options.verifyToken, revocationStore, authorizationStore));
  app.use(
    '/api/v1',
    createAiRouter(
      options.verifyToken,
      options.aiAssistantRunner,
      options.aiDocAnalysisRunner,
      options.aiDraftRunner,
      revocationStore,
      authorizationStore,
    ),
  );
  app.use(
    '/api/v1',
    createRagRouter(
      options.verifyToken,
      options.ragEmbedder,
      options.ragQueryEmbedder,
      revocationStore,
      authorizationStore,
    ),
  );
  app.use(
    '/api/v1',
    createNotificationsRouter(
      options.verifyToken,
      options.notificationDispatcher,
      revocationStore,
      authorizationStore,
    ),
  );
  app.use(
    '/api/v1',
    createPaymentsRouter(
      options.verifyToken,
      paymentGateway,
      revocationStore,
      authorizationStore,
      {
        checkPaymentSessionStore: options.healthOptions?.checkPaymentSessionStore,
        checkFirestoreDependency,
        livePspAdapterImplemented: options.healthOptions?.livePspAdapterImplemented,
        livePspOperational: options.healthOptions?.livePspOperational,
      },
    ),
  );
  app.use(
    '/api/v1',
    createWorkflowsRouter(
      options.verifyToken,
      revocationStore,
      authorizationStore,
      options.workflowEngine,
    ),
  );
  app.use('/api', notFoundApiHandler);
  app.use(errorHandler);

  return app;
}
