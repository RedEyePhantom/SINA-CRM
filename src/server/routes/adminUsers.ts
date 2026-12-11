import { Router } from 'express';
import { z } from 'zod';
import {
  authorizeSystemAdminOperation,
  createFirestoreRestAuthorizationStore,
  isValidResourceId,
  type TrustedAuthorizationStore,
} from '../lib/serverAuthorization.ts';
import {
  AccountLifecyclePermissionDeniedError,
  AccountLifecycleTargetNotFoundError,
  defaultSessionRevocationStore,
  SessionRevocationStoreUnavailableError,
  type SessionRevocationStore,
} from '../lib/sessionRevocation.ts';
import { asyncRouteHandler } from '../middleware/authorizeFirmOperation.ts';
import { AppHttpError } from '../middleware/errorHandler.ts';
import {
  createRequireFirebaseAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

const accountLifecycleSchema = z.object({
  accountStatus: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: z.string().trim().min(3).max(500).optional(),
});

export function createAdminUsersRouter(
  verifyToken?: TokenVerifier,
  revocationStore: SessionRevocationStore = defaultSessionRevocationStore,
  authorizationStore: TrustedAuthorizationStore = createFirestoreRestAuthorizationStore(),
): Router {
  const router = Router();
  const requireAuth = createRequireFirebaseAuth(verifyToken, revocationStore, authorizationStore);

  router.post(
    '/admin/users/:targetUid/account-status',
    requireAuth,
    asyncRouteHandler<AuthenticatedRequest>(async (req, res) => {
      const targetUid = typeof req.params.targetUid === 'string' ? req.params.targetUid.trim() : '';
      if (!isValidResourceId(targetUid)) {
        throw new AppHttpError(400, 'INVALID_RESOURCE_ID', 'شناسه کاربر هدف معتبر نیست.');
      }

      const parsed = accountLifecycleSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppHttpError(
          400,
          'INVALID_ACCOUNT_STATUS_REQUEST',
          'بدنه درخواست تغییر وضعیت حساب کاربری معتبر نیست.',
        );
      }

      if (process.env.NODE_ENV === 'production' && !revocationStore.isPersistent) {
        throw new AppHttpError(
          503,
          'SESSION_REVOCATION_STORE_UNAVAILABLE',
          'ذخیره‌ساز پایدار ابطال نشست در محیط تولید فعال نیست.',
        );
      }

      const adminCtx = await authorizeSystemAdminOperation({
        store: authorizationStore,
        authUser: req.authUser,
        rawToken: req.rawToken,
        preloadedUser: req.trustedUser,
      });

      if (targetUid === adminCtx.uid) {
        throw new AppHttpError(
          400,
          'CANNOT_MODIFY_OWN_ACCOUNT_STATUS',
          'مدیر سامانه نمی‌تواند وضعیت حساب کاربری خود را از این مسیر تغییر دهد.',
        );
      }

      try {
        const result = await revocationStore.setAccountLifecycleState({
          targetUid,
          actorRawToken: adminCtx.rawToken,
          accountStatus: parsed.data.accountStatus,
          revokedAtSec: Math.floor(Date.now() / 1000),
        });

        res.status(200).json({
          uid: result.uid,
          accountStatus: result.accountStatus,
          accountSuspended: result.accountSuspended,
          tokensValidAfterSec: result.tokensValidAfterSec,
          sessionVersion: result.sessionVersion,
          updatedByUid: adminCtx.uid,
          ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
          updatedAtIso: result.updatedAtIso ?? new Date().toISOString(),
          traceId: req.traceId ?? null,
        });
      } catch (err) {
        if (err instanceof AccountLifecycleTargetNotFoundError) {
          throw new AppHttpError(404, err.code, err.message);
        }
        if (err instanceof AccountLifecyclePermissionDeniedError) {
          throw new AppHttpError(403, err.code, err.message);
        }
        if (err instanceof SessionRevocationStoreUnavailableError) {
          throw new AppHttpError(503, err.code, err.message);
        }
        throw new AppHttpError(
          503,
          'SESSION_REVOCATION_STORE_UNAVAILABLE',
          'ثبت اتمیک تغییر وضعیت حساب کاربری با خطا مواجه شد.',
        );
      }
    }),
  );

  return router;
}
