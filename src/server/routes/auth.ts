import { Router } from 'express';
import { z } from 'zod';
import {
  createFirestoreRestAuthorizationStore,
  type TrustedAuthorizationStore,
} from '../lib/serverAuthorization.ts';
import {
  defaultSessionRevocationStore,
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
  scope: z.enum(['CURRENT_TOKEN', 'ALL_SESSIONS']).default('CURRENT_TOKEN'),
});

export function createAuthRouter(
  verifyToken?: TokenVerifier,
  revocationStore: SessionRevocationStore = defaultSessionRevocationStore,
  authorizationStore: TrustedAuthorizationStore = createFirestoreRestAuthorizationStore(),
): Router {
  const router = Router();
  const requireAuth = createRequireFirebaseAuth(verifyToken, revocationStore);

  router.get(
    '/auth/session',
    requireAuth,
    asyncRouteHandler<AuthenticatedRequest>(async (req, res) => {
      const uid = req.authUser?.uid ?? '';
      const rawToken = req.rawToken ?? '';
      if (uid && rawToken) {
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
        if (userRes.status === 'FOUND' && userRes.data.accountStatus !== 'ACTIVE') {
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

  router.post('/auth/session/revoke', requireAuth, (req: AuthenticatedRequest, res) => {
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

    const uid = req.authUser?.uid ?? '';
    const token = req.rawToken ?? '';
    const tokenExpMs =
      typeof req.authUser?.exp === 'number' && Number.isFinite(req.authUser.exp)
        ? Math.max(req.authUser.exp * 1000, Date.now() + 60_000)
        : Date.now() + 2 * 60 * 60 * 1000;

    if (token) {
      revocationStore.revokeToken(token, tokenExpMs);
    }
    if (parsed.data.scope === 'ALL_SESSIONS' && uid) {
      revocationStore.revokeAllForUid(uid);
    }

    res.status(200).json({
      revoked: true,
      scope: parsed.data.scope,
      uid: uid || null,
      revokedAtIso: new Date().toISOString(),
      traceId: req.traceId ?? null,
    });
  });

  return router;
}
