import type { NextFunction, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  createFirestoreRestAuthorizationStore,
  type TrustedAuthorizationStore,
  type TrustedUserRecord,
} from '../lib/serverAuthorization.ts';
import {
  defaultSessionRevocationStore,
  type SessionRevocationStore,
} from '../lib/sessionRevocation.ts';
import type { TracedRequest } from './traceId.ts';

export interface AuthenticatedRequest extends TracedRequest {
  authUser?: DecodedIdToken;
  rawToken?: string;
  trustedUser?: TrustedUserRecord;
}

export type TokenVerifier = (token: string) => Promise<DecodedIdToken>;

export function createRequireFirebaseAuth(
  verifyToken: TokenVerifier = (token) => adminAuth.verifyIdToken(token),
  revocationStore: SessionRevocationStore = defaultSessionRevocationStore,
  authorizationStore: TrustedAuthorizationStore = createFirestoreRestAuthorizationStore(),
) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const authHeader = req.headers.authorization?.trim();
    if (!authHeader || (authHeader !== 'Bearer' && !authHeader.startsWith('Bearer '))) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED_MISSING_TOKEN',
          message: 'برای دسترسی به این بخش باید وارد حساب کاربری خود شوید.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    const token = authHeader === 'Bearer' ? '' : authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED_EMPTY_TOKEN',
          message: 'توکن احراز هویت نامعتبر است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    if (process.env.NODE_ENV === 'production' && !revocationStore.isPersistent) {
      res.status(503).json({
        error: {
          code: 'SESSION_REVOCATION_STORE_UNAVAILABLE',
          message: 'ذخیره‌ساز پایدار ابطال نشست در محیط تولید فعال نیست. دسترسی متوقف شد.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    let decoded: DecodedIdToken;
    try {
      decoded = await verifyToken(token);
    } catch {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED_INVALID_TOKEN',
          message: 'نشست کاربری معتبر نیست یا منقضی شده است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    if (!decoded.email_verified) {
      res.status(403).json({
        error: {
          code: 'EMAIL_NOT_VERIFIED',
          message: 'نشانی ایمیل حساب کاربری تایید نشده است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    const [revocationResult, userLookupResult] = await Promise.allSettled([
      revocationStore.inspectRevocationReason(token, decoded),
      authorizationStore.getUser(token, decoded.uid),
    ]);

    if (revocationResult.status === 'rejected') {
      res.status(503).json({
        error: {
          code: 'SESSION_REVOCATION_STORE_UNAVAILABLE',
          message: 'سرویس بررسی وضعیت ابطال نشست در دسترس نیست. درخواست به صورت ایمن رد شد.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    const revocationStatus = revocationResult.value;
    if (revocationStatus === 'ACCOUNT_SUSPENDED') {
      res.status(403).json({
        error: {
          code: 'USER_ACCOUNT_INACTIVE',
          message: 'حساب کاربری شما غیرفعال یا مسدود شده است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }
    if (revocationStatus !== 'ACTIVE') {
      res.status(401).json({
        error: {
          code: 'TOKEN_REVOKED',
          message: 'نشست کاربری لغو شده است. لطفاً دوباره وارد حساب خود شوید.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    if (userLookupResult.status === 'rejected') {
      res.status(503).json({
        error: {
          code: 'AUTHORIZATION_BACKEND_UNAVAILABLE',
          message: 'سرویس بررسی وضعیت حساب کاربری موقتاً در دسترس نیست.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    const userRes = userLookupResult.value;
    if (userRes.status === 'UNAVAILABLE') {
      res.status(503).json({
        error: {
          code: 'AUTHORIZATION_BACKEND_UNAVAILABLE',
          message: 'سرویس بررسی وضعیت حساب کاربری موقتاً در دسترس نیست.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }
    if (userRes.status === 'PERMISSION_DENIED') {
      res.status(403).json({
        error: {
          code: 'USER_ACCESS_DENIED',
          message: 'دسترسی به اطلاعات حساب کاربری مجاز نیست.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }
    if (userRes.status === 'NOT_FOUND') {
      res.status(403).json({
        error: {
          code: 'USER_ACCOUNT_NOT_FOUND',
          message: 'پروفایل کاربری فعال برای این حساب در سامانه یافت نشد.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }
    if (userRes.status === 'INVALID_DATA') {
      res.status(422).json({
        error: {
          code: 'INVALID_DATABASE_RECORD',
          message: 'داده‌های پروفایل کاربری در پایگاه‌داده معتبر نیست یا آسیب دیده است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }
    if (userRes.data.uid !== decoded.uid || userRes.data.accountStatus !== 'ACTIVE') {
      res.status(403).json({
        error: {
          code: 'USER_ACCOUNT_INACTIVE',
          message: 'حساب کاربری شما غیرفعال یا مسدود شده است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
      return;
    }

    req.authUser = decoded;
    req.rawToken = token;
    req.trustedUser = userRes.data;
    next();
  };
}
