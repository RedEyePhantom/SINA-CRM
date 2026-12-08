import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import type { TokenVerifier } from '../src/server/middleware/requireFirebaseAuth.ts';

const validVerifier: TokenVerifier = async (): Promise<DecodedIdToken> => ({
  aud: 'test-project',
  auth_time: 1700000000,
  exp: 1900000000,
  firebase: { identities: {}, sign_in_provider: 'google.com' },
  iat: 1700000000,
  iss: 'https://securetoken.google.com/test-project',
  sub: 'usr_lawyer_1',
  uid: 'usr_lawyer_1',
  email: 'lawyer@example.com',
  email_verified: true,
});

describe('POST /api/v1/notifications/dispatch', () => {
  it('rejects unauthenticated requests with 401', async () => {
    const app = createApiApp();
    const res = await request(app).post('/api/v1/notifications/dispatch').send({
      channel: 'SMS',
      recipientLabel: 'موکل نمونه',
      subject: 'یادآور جلسه',
      messageBody: 'جلسه دادگاه فردا ساعت ۱۰ برگزار می‌شود.',
    });
    expect(res.status).toBe(401);
  });

  it('rejects invalid channels or empty payloads with 400', async () => {
    const app = createApiApp({ verifyToken: validVerifier });
    const res = await request(app)
      .post('/api/v1/notifications/dispatch')
      .set('Authorization', 'Bearer token_ok')
      .send({
        channel: 'PUSH_FAKE',
        recipientLabel: 'A',
        subject: '',
        messageBody: '',
      });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_NOTIFICATION_PAYLOAD');
  });

  it('reports NOT_CONFIGURED_SANDBOX transparently when SMS/Email secrets are unset', async () => {
    delete process.env.SMS_PROVIDER_API_KEY;
    const app = createApiApp({ verifyToken: validVerifier });
    const res = await request(app)
      .post('/api/v1/notifications/dispatch')
      .set('Authorization', 'Bearer token_ok')
      .send({
        channel: 'SMS',
        recipientLabel: 'مریم رضایی',
        subject: 'اعلان ارسال لایحه',
        messageBody: 'مدرک جدید در پورتال ثبت شد.',
        matterRef: 'M-1404-001',
      });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('NOT_CONFIGURED_SANDBOX');
    expect(res.body.requestedByUid).toBe('usr_lawyer_1');
  });
});
