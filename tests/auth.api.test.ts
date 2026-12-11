import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import type { TokenVerifier } from '../src/server/middleware/requireFirebaseAuth.ts';
import {
  InMemoryAuthorizationStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

function buildDecodedToken(overrides: Partial<DecodedIdToken> = {}): DecodedIdToken {
  return {
    aud: 'test-project',
    auth_time: 1700000000,
    exp: 1900000000,
    firebase: {
      identities: {},
      sign_in_provider: 'google.com',
    },
    iat: 1700000000,
    iss: 'https://securetoken.google.com/test-project',
    sub: 'user-123',
    uid: 'user-123',
    email: 'lawyer@example.com',
    email_verified: true,
    ...overrides,
  };
}

describe('GET /api/v1/auth/session', () => {
  it('returns 401 when Authorization header is missing', async () => {
    const app = createApiApp({
      verifyToken: async () => buildDecodedToken(),
    });

    const res = await request(app).get('/api/v1/auth/session');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED_MISSING_TOKEN');
    expect(res.body.error.traceId).toBeTruthy();
  });

  it('returns 401 when Bearer token is empty', async () => {
    const app = createApiApp({
      verifyToken: async () => buildDecodedToken(),
    });

    const res = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer   ');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED_EMPTY_TOKEN');
  });

  it('returns 401 when token verification throws', async () => {
    const verifyToken: TokenVerifier = async () => {
      throw new Error('expired token');
    };
    const app = createApiApp({ verifyToken });

    const res = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer bad-token');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED_INVALID_TOKEN');
  });

  it('returns 403 when Firebase email_verified is false', async () => {
    const app = createApiApp({
      verifyToken: async () => buildDecodedToken({ email_verified: false }),
    });

    const res = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer unverified-token');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('returns 200 with verified user identity when ID token is valid and verified', async () => {
    const app = createApiApp({
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: new InMemoryAuthorizationStore({
        users: [{ uid: 'uid-firm-owner-1', accountStatus: 'ACTIVE' }],
      }),
      verifyToken: async () =>
        buildDecodedToken({
          uid: 'uid-firm-owner-1',
          email: 'owner@sina-legal.ir',
          email_verified: true,
        }),
    });

    const res = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer valid-token');

    expect(res.status).toBe(200);
    expect(res.body.verified).toBe(true);
    expect(res.body.uid).toBe('uid-firm-owner-1');
    expect(res.body.email).toBe('owner@sina-legal.ir');
    expect(res.body.emailVerified).toBe(true);
    expect(res.body.traceId).toBeTruthy();
  });

  it('returns 403 USER_ACCOUNT_INACTIVE when user account is suspended in trusted store', async () => {
    const app = createApiApp({
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: new InMemoryAuthorizationStore({
        users: [{ uid: 'uid-suspended-1', accountStatus: 'SUSPENDED' }],
      }),
      verifyToken: async () =>
        buildDecodedToken({
          uid: 'uid-suspended-1',
          email: 'suspended@sina-legal.ir',
          email_verified: true,
        }),
    });

    const res = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer valid-token');

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('USER_ACCOUNT_INACTIVE');
  });

  it('revokes current Bearer token and all sessions for UID via POST /api/v1/auth/session/revoke', async () => {
    const revocationStore = new InMemoryPersistentSessionRevocationStore();
    const currentIat = Math.floor(Date.now() / 1000) - 30;
    const app = createApiApp({
      revocationStore,
      authorizationStore: new InMemoryAuthorizationStore({
        users: [{ uid: 'uid-revoke-test', accountStatus: 'ACTIVE' }],
      }),
      verifyToken: async (tok) =>
        buildDecodedToken({
          uid: 'uid-revoke-test',
          iat: tok === 'fresh-relogin-token' ? Math.floor(Date.now() / 1000) + 60 : currentIat,
          auth_time: currentIat,
        }),
    });

    // Revoke single token
    const revokeRes = await request(app)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer token-one')
      .send({ scope: 'CURRENT_TOKEN' });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.body.revoked).toBe(true);

    const replayAfterRevoke = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer token-one');
    expect(replayAfterRevoke.status).toBe(401);
    expect(replayAfterRevoke.body.error.code).toBe('TOKEN_REVOKED');

    // Other pre-existing token for same UID works until ALL_SESSIONS revoke
    const tokenTwoOk = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer token-two');
    expect(tokenTwoOk.status).toBe(200);

    const revokeAllRes = await request(app)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer token-two')
      .send({ scope: 'ALL_SESSIONS' });
    expect(revokeAllRes.status).toBe(200);

    const tokenThreeOld = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer token-three-old');
    expect(tokenThreeOld.status).toBe(401);
    expect(tokenThreeOld.body.error.code).toBe('TOKEN_REVOKED');

    // Fresh token issued after revocation passes
    const freshRes = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer fresh-relogin-token');
    expect(freshRes.status).toBe(200);
  });

  it('rejects missing (NOT_FOUND) users with 403 USER_ACCOUNT_NOT_FOUND across session, revoke, and protected routes', async () => {
    const app = createApiApp({
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: new InMemoryAuthorizationStore({
        users: [],
        firms: [{ firmId: 'firm_1', ownerUid: 'uid-missing-user', status: 'ACTIVE', currencyUnit: 'IRT' }],
        memberships: [
          {
            uid: 'uid-missing-user',
            firmId: 'firm_1',
            firmOwnerUid: 'uid-missing-user',
            roles: ['FIRM_OWNER'],
            status: 'ACTIVE',
          },
        ],
      }),
      verifyToken: async () =>
        buildDecodedToken({
          uid: 'uid-missing-user',
          email: 'missing@sina-legal.ir',
          email_verified: true,
        }),
    });

    const sessionRes = await request(app)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer valid-missing-token');
    expect(sessionRes.status).toBe(403);
    expect(sessionRes.body.error.code).toBe('USER_ACCOUNT_NOT_FOUND');

    const revokeRes = await request(app)
      .post('/api/v1/auth/session/revoke')
      .set('Authorization', 'Bearer valid-missing-token')
      .send({ scope: 'SINGLE_SESSION' });
    expect(revokeRes.status).toBe(403);
    expect(revokeRes.body.error.code).toBe('USER_ACCOUNT_NOT_FOUND');

    const aiRes = await request(app)
      .post('/api/v1/ai/assistant')
      .set('Authorization', 'Bearer valid-missing-token')
      .send({
        firmId: 'firm_1',
        taskMode: 'LEGAL_QNA',
        prompt: 'سوال حقوقی آزمایشی',
        enabledSources: ['OFFICIAL_LEGAL'],
        consentAcknowledged: true,
      });
    expect(aiRes.status).toBe(403);
    expect(aiRes.body.error.code).toBe('USER_ACCOUNT_NOT_FOUND');
  });

  it('rejects non-ACTIVE (e.g. INACTIVE) users with 403 USER_ACCOUNT_INACTIVE and unavailable user lookups with 503', async () => {
    const appInactive = createApiApp({
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: new InMemoryAuthorizationStore({
        users: [{ uid: 'uid-inactive-1', accountStatus: 'INACTIVE' }],
      }),
      verifyToken: async () =>
        buildDecodedToken({
          uid: 'uid-inactive-1',
          email: 'inactive@sina-legal.ir',
          email_verified: true,
        }),
    });

    const inactiveRes = await request(appInactive)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer valid-token');
    expect(inactiveRes.status).toBe(403);
    expect(inactiveRes.body.error.code).toBe('USER_ACCOUNT_INACTIVE');

    const baseStore = new InMemoryAuthorizationStore();
    baseStore.getUser = async () => ({ status: 'UNAVAILABLE' });
    const appDown = createApiApp({
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: baseStore,
      verifyToken: async () =>
        buildDecodedToken({
          uid: 'uid-down-1',
          email: 'down@sina-legal.ir',
          email_verified: true,
        }),
    });

    const downRes = await request(appDown)
      .get('/api/v1/auth/session')
      .set('Authorization', 'Bearer valid-token');
    expect(downRes.status).toBe(503);
    expect(downRes.body.error.code).toBe('AUTHORIZATION_BACKEND_UNAVAILABLE');
  });
});
