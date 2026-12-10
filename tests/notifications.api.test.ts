import type { DecodedIdToken } from 'firebase-admin/auth';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import type { TokenVerifier } from '../src/server/middleware/requireFirebaseAuth.ts';
import {
  createSimpleFirmAuthStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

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
      firmId: 'firm_1',
      channel: 'SMS',
      recipientLabel: 'موکل نمونه',
      subject: 'یادآور جلسه',
      messageBody: 'جلسه دادگاه فردا ساعت ۱۰ برگزار می‌شود.',
    });
    expect(res.status).toBe(401);
  });

  it('rejects invalid channels, missing firmId, or empty payloads with 400', async () => {
    const app = createApiApp({
      verifyToken: validVerifier,
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'usr_lawyer_1',
        firmId: 'firm_demo_1',
        roles: ['LAWYER'],
      }),
    });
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

  it('reports NOT_CONFIGURED_SANDBOX transparently when webhook URL or API key is unset', async () => {
    delete process.env.SMS_PROVIDER_API_KEY;
    delete process.env.SMS_PROVIDER_WEBHOOK_URL;
    const app = createApiApp({
      verifyToken: validVerifier,
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'usr_lawyer_1',
        firmId: 'firm_demo_1',
        roles: ['LAWYER'],
      }),
    });
    const res = await request(app)
      .post('/api/v1/notifications/dispatch')
      .set('Authorization', 'Bearer token_ok')
      .send({
        firmId: 'firm_demo_1',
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

  it('performs real webhook HTTP dispatch returning ACCEPTED_BY_PROVIDER on 2xx and 502 DELIVERY_FAILED on upstream error', async () => {
    const prevKey = process.env.EMAIL_PROVIDER_API_KEY;
    const prevWebhook = process.env.EMAIL_PROVIDER_WEBHOOK_URL;
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'msg_1' }), { status: 202 }))
      .mockResolvedValueOnce(new Response('bad', { status: 400 }));

    try {
      process.env.EMAIL_PROVIDER_API_KEY = 'secret_email_key';
      process.env.EMAIL_PROVIDER_WEBHOOK_URL = 'https://hooks.example.test/email';
      const app = createApiApp({
        verifyToken: validVerifier,
        revocationStore: new InMemoryPersistentSessionRevocationStore(),
        authorizationStore: createSimpleFirmAuthStore({
          uid: 'usr_lawyer_1',
          firmId: 'firm_demo_1',
          roles: ['LAWYER'],
        }),
      });

      const okRes = await request(app)
        .post('/api/v1/notifications/dispatch')
        .set('Authorization', 'Bearer token_ok')
        .send({
          firmId: 'firm_demo_1',
          channel: 'EMAIL',
          recipientLabel: 'موکل نمونه',
          subject: 'ابلاغیه جدید',
          messageBody: 'فایل ابلاغیه در پورتال ثبت شد.',
        });
      expect(okRes.status).toBe(200);
      expect(okRes.body.status).toBe('ACCEPTED_BY_PROVIDER');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const failRes = await request(app)
        .post('/api/v1/notifications/dispatch')
        .set('Authorization', 'Bearer token_ok')
        .send({
          firmId: 'firm_demo_1',
          channel: 'EMAIL',
          recipientLabel: 'موکل نمونه',
          subject: 'ابلاغیه دوم',
          messageBody: 'ارسال ناموفق آزمایشی.',
        });
      expect(failRes.status).toBe(502);
      expect(failRes.body.status).toBe('DELIVERY_FAILED');
      expect(failRes.body.error.code).toBe('NOTIFICATION_DELIVERY_FAILED');
    } finally {
      fetchMock.mockRestore();
      if (prevKey !== undefined) process.env.EMAIL_PROVIDER_API_KEY = prevKey;
      else delete process.env.EMAIL_PROVIDER_API_KEY;
      if (prevWebhook !== undefined) process.env.EMAIL_PROVIDER_WEBHOOK_URL = prevWebhook;
      else delete process.env.EMAIL_PROVIDER_WEBHOOK_URL;
    }
  });
});
