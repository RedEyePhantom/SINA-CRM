import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import type { TokenVerifier } from '../src/server/middleware/requireFirebaseAuth.ts';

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
});
