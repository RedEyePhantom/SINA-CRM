import type { NextFunction, Request, Response } from 'express';
import type { PermissionCode } from '../../shared/auth/roles.ts';
import {
  assertFirmContextConsistency,
  authorizeFirmOperation,
  type AuthorizedFirmContext,
  type TrustedAuthorizationStore,
} from '../lib/serverAuthorization.ts';
import type { AuthenticatedRequest } from './requireFirebaseAuth.ts';

export interface FirmAuthorizedRequest extends AuthenticatedRequest {
  firmAuth?: AuthorizedFirmContext;
}

export async function authorizeFirmRequest(params: {
  req: FirmAuthorizedRequest;
  store: TrustedAuthorizationStore;
  firmId: string;
  requiredAnyPermissions: readonly PermissionCode[];
  requireStaff?: boolean;
}): Promise<AuthorizedFirmContext> {
  assertFirmContextConsistency(params.req, params.firmId);
  const authCtx = await authorizeFirmOperation({
    store: params.store,
    authUser: params.req.authUser,
    rawToken: params.req.rawToken,
    preloadedUser: params.req.trustedUser,
    firmId: params.firmId,
    requiredAnyPermissions: params.requiredAnyPermissions,
    requireStaff: params.requireStaff,
  });
  params.req.firmAuth = authCtx;
  return authCtx;
}

export function asyncRouteHandler<TReq extends Request = FirmAuthorizedRequest>(
  handler: (req: TReq, res: Response, next: NextFunction) => Promise<void>,
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    void Promise.resolve(handler(req as TReq, res, next)).catch(next);
  };
}
