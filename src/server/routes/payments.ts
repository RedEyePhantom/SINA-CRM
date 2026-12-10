import { Router } from 'express';
import { sandboxCheckoutSchema, sandboxVerifySchema } from '../../shared/finance/financeTypes.ts';
import {
  defaultPaymentGateway,
  SandboxConfigError,
  SandboxTokenError,
  type PaymentGatewayAdapter,
} from '../lib/paymentGateway.ts';
import {
  createFirestoreRestAuthorizationStore,
  verifyFirmPaymentAuthorization,
  type TrustedAuthorizationStore,
} from '../lib/serverAuthorization.ts';
import { type SessionRevocationStore } from '../lib/sessionRevocation.ts';
import {
  asyncRouteHandler,
  authorizeFirmRequest,
  type FirmAuthorizedRequest,
} from '../middleware/authorizeFirmOperation.ts';
import {
  createRequireFirebaseAuth,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

export function createPaymentsRouter(
  verifyToken?: TokenVerifier,
  gateway: PaymentGatewayAdapter = defaultPaymentGateway,
  revocationStore?: SessionRevocationStore,
  authorizationStore: TrustedAuthorizationStore = createFirestoreRestAuthorizationStore(),
): Router {
  const router = Router();
  const requireFirebaseAuth = createRequireFirebaseAuth(verifyToken, revocationStore);

  router.post(
    '/payments/sandbox/checkout',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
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

      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: parsed.data.firmId,
        requiredAnyPermissions: ['finance.manage', 'finance.portal.own'],
        requireStaff: false,
      });

      await verifyFirmPaymentAuthorization(authorizationStore, authCtx, {
        invoiceId: parsed.data.invoiceId,
        installmentId: parsed.data.installmentId,
        amount: parsed.data.amount,
        currencyUnit: parsed.data.currencyUnit,
      });

      try {
        const session = await gateway.createCheckout(authCtx.uid, parsed.data);
        res.json({
          ...session,
          traceId: req.traceId ?? null,
        });
      } catch (error) {
        if (error instanceof SandboxConfigError) {
          res.status(503).json({
            error: {
              code: error.code,
              message: error.message,
              traceId: req.traceId ?? 'unknown',
            },
          });
          return;
        }
        throw error;
      }
    }),
  );

  router.post(
    '/payments/sandbox/verify',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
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
        const inspectedSession = await gateway.inspectCheckoutSession(
          req.authUser.uid,
          parsed.data.sessionToken,
        );

        const authCtx = await authorizeFirmRequest({
          req,
          store: authorizationStore,
          firmId: inspectedSession.firmId,
          requiredAnyPermissions: ['finance.manage', 'finance.portal.own'],
          requireStaff: false,
        });

        await verifyFirmPaymentAuthorization(authorizationStore, authCtx, {
          invoiceId: inspectedSession.invoiceId,
          installmentId: inspectedSession.installmentId,
          amount: inspectedSession.amount,
          currencyUnit: inspectedSession.currencyUnit,
        });

        const result = await gateway.verifyCheckout(authCtx.uid, parsed.data);
        res.json({
          ...result,
          traceId: req.traceId ?? null,
        });
      } catch (error) {
        if (error instanceof SandboxConfigError) {
          res.status(503).json({
            error: {
              code: error.code,
              message: error.message,
              traceId: req.traceId ?? 'unknown',
            },
          });
          return;
        }
        if (error instanceof SandboxTokenError) {
          res.status(error.code === 'SANDBOX_SESSION_ALREADY_CONSUMED' ? 409 : 400).json({
            error: {
              code: error.code,
              message: error.message,
              traceId: req.traceId ?? 'unknown',
            },
          });
          return;
        }
        throw error;
      }
    }),
  );

  return router;
}
