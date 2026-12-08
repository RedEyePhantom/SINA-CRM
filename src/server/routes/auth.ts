import { Router } from 'express';
import {
  createRequireFirebaseAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

export function createAuthRouter(verifyToken?: TokenVerifier): Router {
  const router = Router();
  const requireAuth = createRequireFirebaseAuth(verifyToken);

  router.get('/auth/session', requireAuth, (req: AuthenticatedRequest, res) => {
    res.status(200).json({
      verified: true,
      uid: req.authUser?.uid ?? null,
      email: req.authUser?.email ?? null,
      emailVerified: Boolean(req.authUser?.email_verified),
      traceId: req.traceId ?? null,
    });
  });

  return router;
}
