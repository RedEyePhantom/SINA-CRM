import type { NextFunction, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import {
  defaultSessionRevocationStore,
  type SessionRevocationStore,
} from '../lib/sessionRevocation.ts';
import type { TracedRequest } from './traceId.ts';

export interface AuthenticatedRequest extends TracedRequest {
  authUser?: DecodedIdToken;
  rawToken?: string;
}

export type TokenVerifier = (token: string) => Promise<DecodedIdToken>;

export function createRequireFirebaseAuth(
  verifyToken: TokenVerifier = (token) => adminAuth.verifyIdToken(token),
  revocationStore: SessionRevocationStore = defaultSessionRevocationStore,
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

    try {
      const decoded = await verifyToken(token);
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

      if (revocationStore.isRevoked(token, decoded)) {
        res.status(401).json({
          error: {
            code: 'TOKEN_REVOKED',
            message: 'نشست کاربری لغو شده است. لطفاً دوباره وارد حساب خود شوید.',
            traceId: req.traceId ?? 'unknown',
          },
        });
        return;
      }

      req.authUser = decoded;
      req.rawToken = token;
      next();
    } catch {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED_INVALID_TOKEN',
          message: 'نشست کاربری معتبر نیست یا منقضی شده است.',
          traceId: req.traceId ?? 'unknown',
        },
      });
    }
  };
}
