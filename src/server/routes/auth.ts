import { Router } from 'express';
import { z } from 'zod';
import {
  createFirestoreRestAuthorizationStore,
  type TrustedAuthorizationStore,
} from '../lib/serverAuthorization.ts';
import {
  defaultSessionRevocationStore,
  resolveTokenIssuedAtSec,
  SessionRevocationStoreUnavailableError,
  type SessionRevocationScope,
  type SessionRevocationStore,
} from '../lib/sessionRevocation.ts';
import { asyncRouteHandler } from '../middleware/authorizeFirmOperation.ts';
import { AppHttpError } from '../middleware/errorHandler.ts';
import {
  createRequireFirebaseAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

const revokeSessionSchema = z.object({
  scope: z.enum(['SINGLE_SESSION', 'CURRENT_TOKEN', 'ALL_SESSIONS']).default('SINGLE_SESSION'),
});

export function createAuthRouter(
  verifyToken?: TokenVerifier,
  revocationStore: SessionRevocationStore = defaultSessionRevocationStore,
  authorizationStore: TrustedAuthorizationStore = createFirestoreRestAuthorizationStore(),
): Router {
  const router = Router();
  const requireAuth = createRequireFirebaseAuth(verifyToken, revocationStore, authorizationStore);

  router.get(
    '/auth/session',
    requireAuth,
    asyncRouteHandler<AuthenticatedRequest>(async (req, res) => {
      const uid = req.authUser?.uid?.trim() ?? '';
      const rawToken = req.rawToken?.trim() ?? '';
      if (!uid || !rawToken) {
        throw new AppHttpError(
          401,
          'UNAUTHORIZED_INVALID_TOKEN',
          'اطلاعات نشست احرازشده کامل نیست.',
        );
      }

      if (req.trustedUser) {
        if (req.trustedUser.uid !== uid || req.trustedUser.accountStatus !== 'ACTIVE') {
          throw new AppHttpError(
            403,
            'USER_ACCOUNT_INACTIVE',
            'حساب کاربری شما غیرفعال یا مسدود شده است.',
          );
        }
      } else {
        const userRes = await authorizationStore.getUser(rawToken, uid);
        if (userRes.status === 'UNAVAILABLE') {
          throw new AppHttpError(
            503,
            'AUTHORIZATION_BACKEND_UNAVAILABLE',
            'سرویس بررسی وضعیت حساب کاربری موقتاً در دسترس نیست.',
          );
        }
        if (userRes.status === 'PERMISSION_DENIED') {
          throw new AppHttpError(
            403,
            'USER_ACCESS_DENIED',
            'دسترسی به اطلاعات حساب کاربری مجاز نیست.',
          );
        }
        if (userRes.status === 'NOT_FOUND') {
          throw new AppHttpError(
            403,
            'USER_ACCOUNT_NOT_FOUND',
            'پروفایل کاربری فعال برای این حساب در سامانه یافت نشد.',
          );
        }
        if (userRes.status === 'INVALID_DATA') {
          throw new AppHttpError(
            422,
            'INVALID_DATABASE_RECORD',
            'داده‌های پروفایل کاربری در پایگاه‌داده معتبر نیست یا آسیب دیده است.',
          );
        }
        if (userRes.data.uid !== uid || userRes.data.accountStatus !== 'ACTIVE') {
          throw new AppHttpError(
            403,
            'USER_ACCOUNT_INACTIVE',
            'حساب کاربری شما غیرفعال یا مسدود شده است.',
          );
        }
      }

      res.status(200).json({
        verified: true,
        uid: req.authUser?.uid ?? null,
        email: req.authUser?.email ?? null,
        emailVerified: Boolean(req.authUser?.email_verified),
        traceId: req.traceId ?? null,
      });
    }),
  );

  router.post(
    '/auth/session/revoke',
    requireAuth,
    asyncRouteHandler<AuthenticatedRequest>(async (req, res) => {
      const parsed = revokeSessionSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'INVALID_REVOKE_REQUEST',
            message: 'درخواست لغو نشست نامعتبر است.',
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      const uid = req.authUser?.uid?.trim() ?? '';
      const token = req.rawToken?.trim() ?? '';
      if (!uid || !token) {
        res.status(401).json({
          error: {
            code: 'UNAUTHORIZED_INVALID_TOKEN',
            message: 'اطلاعات نشست احرازشده کامل نیست.',
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      if (process.env.NODE_ENV === 'production' && !revocationStore.isPersistent) {
        throw new AppHttpError(
          503,
          'SESSION_REVOCATION_STORE_UNAVAILABLE',
          'ذخیره‌ساز پایدار ابطال نشست در محیط تولید فعال نیست.',
        );
      }

      const tokenExpMs =
        typeof req.authUser?.exp === 'number' && Number.isFinite(req.authUser.exp)
          ? Math.max(req.authUser.exp * 1000, Date.now() + 60_000)
          : Date.now() + 2 * 60 * 60 * 1000;

      const effectiveScope: SessionRevocationScope =
        parsed.data.scope === 'ALL_SESSIONS' ? 'ALL_SESSIONS' : 'SINGLE_SESSION';

      try {
        await revocationStore.revokeToken({
          rawToken: token,
          uid,
          expiresAtMs: tokenExpMs,
        });

        let tokensValidAfterSec: number | undefined;
        let sessionVersion: number | undefined;
        if (effectiveScope === 'ALL_SESSIONS') {
          const nowSec = Math.floor(Date.now() / 1000);
          const tokenIatSec = req.authUser ? resolveTokenIssuedAtSec(req.authUser) : 0;
          const accountState = await revocationStore.revokeAllForUid({
            uid,
            rawToken: token,
            revokedAtSec: Math.max(nowSec, tokenIatSec),
          });
          tokensValidAfterSec = accountState.tokensValidAfterSec;
          sessionVersion = accountState.sessionVersion;
        }

        res.status(200).json({
          revoked: true,
          scope: parsed.data.scope,
          effectiveScope,
          uid,
          ...(tokensValidAfterSec !== undefined ? { tokensValidAfterSec } : {}),
          ...(sessionVersion !== undefined ? { sessionVersion } : {}),
          revokedAtIso: new Date().toISOString(),
          traceId: req.traceId ?? null,
        });
      } catch (err) {
        if (err instanceof SessionRevocationStoreUnavailableError) {
          throw new AppHttpError(503, err.code, err.message);
        }
        throw new AppHttpError(
          503,
          'SESSION_REVOCATION_STORE_UNAVAILABLE',
          'ثبت پایدار ابطال نشست با خطا مواجه شد.',
        );
      }
    }),
  );

  return router;
}
