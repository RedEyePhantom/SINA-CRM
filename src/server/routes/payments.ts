import { Router } from 'express';
import { sandboxCheckoutSchema, sandboxVerifySchema } from '../../shared/finance/financeTypes.ts';
import {
  defaultPaymentGateway,
  PaymentSessionStoreUnavailableError,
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
import { AppHttpError } from '../middleware/errorHandler.ts';
import {
  createRequireFirebaseAuth,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

function getOptionalStringField(body: unknown, key: string): string | undefined {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  const val = (body as Record<string, unknown>)[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
}

export function createPaymentsRouter(
  verifyToken?: TokenVerifier,
  gateway: PaymentGatewayAdapter = defaultPaymentGateway,
  revocationStore?: SessionRevocationStore,
  authorizationStore: TrustedAuthorizationStore = createFirestoreRestAuthorizationStore(),
): Router {
  const router = Router();
  const requireFirebaseAuth = createRequireFirebaseAuth(
    verifyToken,
    revocationStore,
    authorizationStore,
  );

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
        const session = await gateway.createCheckout(
          authCtx.uid,
          {
            ...parsed.data,
            firmOwnerUid: authCtx.firm.ownerUid,
          },
          authCtx.rawToken,
        );
        res.json({
          ...session,
          traceId: req.traceId ?? null,
        });
      } catch (error) {
        if (
          error instanceof SandboxConfigError ||
          error instanceof PaymentSessionStoreUnavailableError
        ) {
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

        const bodyFirmId = getOptionalStringField(req.body, 'firmId');
        const bodyInvoiceId = getOptionalStringField(req.body, 'invoiceId');
        const bodyInstallmentId = getOptionalStringField(req.body, 'installmentId');
        if (
          (bodyFirmId && bodyFirmId !== inspectedSession.firmId) ||
          (bodyInvoiceId && bodyInvoiceId !== inspectedSession.invoiceId) ||
          (bodyInstallmentId && bodyInstallmentId !== (inspectedSession.installmentId ?? ''))
        ) {
          throw new AppHttpError(
            403,
            'TENANT_ISOLATION_VIOLATION',
            'ناسازگاری شناسه موسسه، صورتحساب یا قسط در درخواست تایید پرداخت شناسایی شد.',
          );
        }

        const authCtx = await authorizeFirmRequest({
          req,
          store: authorizationStore,
          firmId: inspectedSession.firmId,
          requiredAnyPermissions: ['finance.manage', 'finance.portal.own'],
          requireStaff: false,
        });

        const persistedSession = await gateway.getPersistedSession(
          authCtx.rawToken,
          inspectedSession.firmId,
          inspectedSession.sessionId,
        );

        if (
          persistedSession.uid !== authCtx.uid ||
          persistedSession.firmId !== authCtx.firm.firmId ||
          persistedSession.firmOwnerUid !== authCtx.firm.ownerUid ||
          persistedSession.invoiceId !== inspectedSession.invoiceId ||
          (persistedSession.installmentId ?? undefined) !== (inspectedSession.installmentId ?? undefined) ||
          persistedSession.amount !== inspectedSession.amount ||
          persistedSession.currencyUnit !== inspectedSession.currencyUnit
        ) {
          throw new SandboxTokenError(
            'اطلاعات نشست پرداخت با سوابق سرور و کاربر احرازشده مطابقت ندارد.',
            'INVALID_SANDBOX_TOKEN',
          );
        }

        if (persistedSession.status === 'CONSUMED') {
          throw new SandboxTokenError(
            'این نشست پرداخت آزمایشی قبلاً پردازش و مصرف شده است و امکان استفاده مجدد ندارد.',
            'SANDBOX_SESSION_ALREADY_CONSUMED',
          );
        }

        if (Date.now() > persistedSession.expiresAtMs) {
          throw new SandboxTokenError(
            'مهلت اعتبار نشست پرداخت آزمایشی به پایان رسیده است.',
            'SANDBOX_SESSION_EXPIRED',
          );
        }

        await verifyFirmPaymentAuthorization(authorizationStore, authCtx, {
          invoiceId: persistedSession.invoiceId,
          installmentId: persistedSession.installmentId,
          amount: persistedSession.amount,
          currencyUnit: persistedSession.currencyUnit,
        });

        const result = await gateway.verifyCheckout(
          authCtx.uid,
          parsed.data,
          authCtx.rawToken,
        );
        res.json({
          ...result,
          traceId: req.traceId ?? null,
        });
      } catch (error) {
        if (
          error instanceof SandboxConfigError ||
          error instanceof PaymentSessionStoreUnavailableError
        ) {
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
          const status = error.code === 'SANDBOX_SESSION_ALREADY_CONSUMED' ? 409 : 400;
          res.status(status).json({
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
