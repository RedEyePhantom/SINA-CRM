import { Router } from 'express';
import { dispatchNotificationSchema } from '../../shared/messaging/messagingTypes.ts';
import {
  dispatchExternalNotification,
  type NotificationDispatcher,
} from '../lib/notificationProvider.ts';
import {
  createFirestoreRestAuthorizationStore,
  verifyFirmMatterAccess,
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

export function createNotificationsRouter(
  verifyToken?: TokenVerifier,
  dispatcher: NotificationDispatcher = dispatchExternalNotification,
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
    '/notifications/dispatch',
    requireFirebaseAuth,
    asyncRouteHandler<FirmAuthorizedRequest>(async (req, res) => {
      const parsed = dispatchNotificationSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: {
            code: 'INVALID_NOTIFICATION_PAYLOAD',
            message: parsed.error.issues[0]?.message ?? 'اطلاعات درخواست ارسال اعلان معتبر نیست.',
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      const authCtx = await authorizeFirmRequest({
        req,
        store: authorizationStore,
        firmId: parsed.data.firmId,
        requiredAnyPermissions: ['messages.client.write', 'firm.settings.manage'],
        requireStaff: true,
      });

      if (parsed.data.matterId) {
        await verifyFirmMatterAccess(authorizationStore, authCtx, parsed.data.matterId);
      }

      const result = await dispatcher(parsed.data);
      if (result.status === 'DELIVERY_FAILED') {
        res.status(502).json({
          ...result,
          requestedByUid: authCtx.uid,
          traceId: req.traceId ?? null,
          error: {
            code: 'NOTIFICATION_DELIVERY_FAILED',
            message: result.detailFa,
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      res.json({
        ...result,
        requestedByUid: authCtx.uid,
        traceId: req.traceId ?? null,
      });
    }),
  );

  return router;
}
