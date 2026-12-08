import { Router } from 'express';
import { sandboxCheckoutSchema, sandboxVerifySchema } from '../../shared/finance/financeTypes.ts';
import {
  defaultPaymentGateway,
  SandboxTokenError,
  type PaymentGatewayAdapter,
} from '../lib/paymentGateway.ts';
import {
  createRequireFirebaseAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

export function createPaymentsRouter(
  verifyToken?: TokenVerifier,
  gateway: PaymentGatewayAdapter = defaultPaymentGateway,
): Router {
  const router = Router();
  const requireFirebaseAuth = createRequireFirebaseAuth(verifyToken);

  router.post(
    '/payments/sandbox/checkout',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const parsed = sandboxCheckoutSchema.safeParse(req.body);
      if (!parsed.success || !req.authUser?.uid) {
        res.status(400).json({
          error: {
            code: 'INVALID_PAYMENT_CHECKOUT',
            message: parsed.success
              ? 'شناسه کاربر احرازشده در دسترس نیست.'
              : parsed.error.issues[0]?.message ?? 'اطلاعات درخواست پرداخت معتبر نیست.',
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      const session = await gateway.createCheckout(req.authUser.uid, parsed.data);
      res.json({
        ...session,
        traceId: req.traceId ?? null,
      });
    },
  );

  router.post(
    '/payments/sandbox/verify',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const parsed = sandboxVerifySchema.safeParse(req.body);
      if (!parsed.success || !req.authUser?.uid) {
        res.status(400).json({
          error: {
            code: 'INVALID_PAYMENT_VERIFY',
            message: parsed.success
              ? 'شناسه کاربر احرازشده در دسترس نیست.'
              : parsed.error.issues[0]?.message ?? 'توکن تایید پرداخت معتبر نیست.',
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      try {
        const result = await gateway.verifyCheckout(req.authUser.uid, parsed.data);
        res.json({
          ...result,
          traceId: req.traceId ?? null,
        });
      } catch (error) {
        if (error instanceof SandboxTokenError) {
          res.status(400).json({
            error: {
              code: 'INVALID_SANDBOX_TOKEN',
              message: error.message,
              traceId: req.traceId ?? 'unknown',
            },
          });
          return;
        }
        throw error;
      }
    },
  );

  return router;
}
