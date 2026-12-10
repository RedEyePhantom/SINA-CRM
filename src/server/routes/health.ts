import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import type { TracedRequest } from '../middleware/traceId.ts';

export const healthRouter = Router();

function evaluateHealthChecks() {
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

  const readinessIssues: string[] = [];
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
    readinessIssues,
    ready: readinessIssues.length === 0,
  };
}

healthRouter.get('/health', (req: TracedRequest, res) => {
  const checks = evaluateHealthChecks();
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
      paymentSandboxReady: checks.isProduction ? checks.paymentSandboxSecretConfigured : true,
      externalEmailWebhook: checks.emailConfigured,
      externalSmsWebhook: checks.smsConfigured,
      ready: checks.ready,
    },
    timestamp: new Date().toISOString(),
    traceId: req.traceId ?? null,
  });
});

healthRouter.get('/health/live', (req: TracedRequest, res) => {
  res.status(200).json({
    status: 'alive',
    service: 'sina-legal-automation',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    traceId: req.traceId ?? null,
  });
});

healthRouter.get('/health/ready', (req: TracedRequest, res) => {
  const checks = evaluateHealthChecks();
  const statusCode = checks.ready ? 200 : 503;
  res.status(statusCode).json({
    status: checks.ready ? 'ready' : 'not_ready',
    service: 'sina-legal-automation',
    environment: checks.isProduction ? 'production' : 'development',
    issues: checks.readinessIssues,
    checks: {
      distBuilt: checks.distBuilt,
      paymentSandboxSecretConfigured: checks.paymentSandboxSecretConfigured,
      aiConfigured: checks.aiConfigured,
      emailConfigured: checks.emailConfigured,
      smsConfigured: checks.smsConfigured,
    },
    timestamp: new Date().toISOString(),
    traceId: req.traceId ?? null,
  });
});
