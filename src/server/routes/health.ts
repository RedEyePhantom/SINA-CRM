import { Router } from 'express';
import type { TracedRequest } from '../middleware/traceId.ts';

export const healthRouter = Router();

healthRouter.get('/health', (req: TracedRequest, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'sina-legal-automation',
    phase: 'PRODUCTION_READY',
    environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    timezone: 'Asia/Tehran',
    capabilities: {
      aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      emailConfigured: Boolean(process.env.EMAIL_PROVIDER_API_KEY?.trim()),
      smsConfigured: Boolean(process.env.SMS_PROVIDER_API_KEY?.trim()),
      paymentGatewayMode: process.env.LIVE_PSP_MERCHANT_ID?.trim()
        ? 'LIVE_CONFIGURED'
        : 'SANDBOX',
    },
    timestamp: new Date().toISOString(),
    traceId: req.traceId ?? null,
  });
});
