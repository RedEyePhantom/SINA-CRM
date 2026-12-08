import express from 'express';
import type { Express } from 'express';
import { errorHandler, notFoundApiHandler } from './middleware/errorHandler.ts';
import type { TokenVerifier } from './middleware/requireFirebaseAuth.ts';
import type {
  LegalAssistantRunner,
  LegalDocAnalysisRunner,
  LegalDraftGeneratorRunner,
  OcrExtractor,
  RagEmbedder,
  RagQueryEmbedder,
} from './lib/gemini.ts';
import type { NotificationDispatcher } from './lib/notificationProvider.ts';
import type { PaymentGatewayAdapter } from './lib/paymentGateway.ts';
import { traceIdMiddleware } from './middleware/traceId.ts';
import { createAiRouter } from './routes/ai.ts';
import { createAuthRouter } from './routes/auth.ts';
import { healthRouter } from './routes/health.ts';
import { createNotificationsRouter } from './routes/notifications.ts';
import { createOcrRouter } from './routes/ocr.ts';
import { createPaymentsRouter } from './routes/payments.ts';
import { createRagRouter } from './routes/rag.ts';

export interface ApiAppOptions {
  verifyToken?: TokenVerifier;
  ocrExtractor?: OcrExtractor;
  aiAssistantRunner?: LegalAssistantRunner;
  aiDocAnalysisRunner?: LegalDocAnalysisRunner;
  aiDraftRunner?: LegalDraftGeneratorRunner;
  ragEmbedder?: RagEmbedder;
  ragQueryEmbedder?: RagQueryEmbedder;
  notificationDispatcher?: NotificationDispatcher;
  paymentGateway?: PaymentGatewayAdapter;
}

export function createApiApp(options: ApiAppOptions = {}): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    next();
  });
  app.use(traceIdMiddleware);
  app.use('/api/v1', createOcrRouter(options.verifyToken, options.ocrExtractor));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/v1', healthRouter);
  app.use('/api/v1', createAuthRouter(options.verifyToken));
  app.use(
    '/api/v1',
    createAiRouter(
      options.verifyToken,
      options.aiAssistantRunner,
      options.aiDocAnalysisRunner,
      options.aiDraftRunner,
    ),
  );
  app.use('/api/v1', createRagRouter(options.verifyToken, options.ragEmbedder, options.ragQueryEmbedder));
  app.use('/api/v1', createNotificationsRouter(options.verifyToken, options.notificationDispatcher));
  app.use('/api/v1', createPaymentsRouter(options.verifyToken, options.paymentGateway));
  app.use('/api', notFoundApiHandler);
  app.use(errorHandler);

  return app;
}
