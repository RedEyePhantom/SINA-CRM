import { Router } from 'express';
import { dispatchNotificationSchema } from '../../shared/messaging/messagingTypes.ts';
import {
  dispatchExternalNotification,
  type NotificationDispatcher,
} from '../lib/notificationProvider.ts';
import {
  createRequireFirebaseAuth,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/requireFirebaseAuth.ts';

export function createNotificationsRouter(
  verifyToken?: TokenVerifier,
  dispatcher: NotificationDispatcher = dispatchExternalNotification,
): Router {
  const router = Router();
  const requireFirebaseAuth = createRequireFirebaseAuth(verifyToken);

  router.post(
    '/notifications/dispatch',
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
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

      const result = await dispatcher(parsed.data);
      res.json({
        ...result,
        requestedByUid: req.authUser?.uid ?? null,
        traceId: req.traceId ?? null,
      });
    },
  );

  return router;
}
