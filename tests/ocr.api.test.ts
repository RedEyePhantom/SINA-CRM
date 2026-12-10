import request from 'supertest';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../src/server/app.ts';
import {
  createSimpleFirmAuthStore,
  InMemoryPersistentSessionRevocationStore,
} from './helpers/testAuthStore.ts';

function mockDecodedUser(overrides: Partial<DecodedIdToken> = {}): DecodedIdToken {
  return {
    aud: 'test-project',
    auth_time: 1700000000,
    exp: 1900000000,
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    iat: 1700000000,
    iss: 'https://securetoken.google.com/test-project',
    sub: 'uid_lawyer_1',
    uid: 'uid_lawyer_1',
    email: 'lawyer@example.com',
    email_verified: true,
    ...overrides,
  };
}

describe('POST /api/v1/ocr/extract', () => {
  it('rejects unauthenticated requests and unverified email accounts', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser({ email_verified: false }),
      ocrExtractor: async () => {
        throw new Error('should not run');
      },
    });

    const unauth = await request(app).post('/api/v1/ocr/extract').send({});
    expect(unauth.status).toBe(401);

    const unverified = await request(app)
      .post('/api/v1/ocr/extract')
      .set('Authorization', 'Bearer token-unverified')
      .send({});
    expect(unverified.status).toBe(403);
    expect(unverified.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('rejects disallowed MIME types such as text/html or image/svg+xml', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser(),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'uid_lawyer_1',
        firmId: 'firm_demo_1',
        roles: ['LAWYER'],
      }),
      ocrExtractor: async () => {
        throw new Error('should not run');
      },
    });

    const htmlRes = await request(app)
      .post('/api/v1/ocr/extract')
      .set('Authorization', 'Bearer valid-token')
      .send({
        firmId: 'firm_demo_1',
        fileName: 'exploit.html',
        mimeType: 'text/html',
        base64Data: Buffer.from('<script>alert(1)</script>').toString('base64'),
      });
    expect(htmlRes.status).toBe(400);
    expect(htmlRes.body.error.code).toBe('INVALID_OCR_PAYLOAD');

    const svgRes = await request(app)
      .post('/api/v1/ocr/extract')
      .set('Authorization', 'Bearer valid-token')
      .send({
        firmId: 'firm_demo_1',
        fileName: 'diagram.svg',
        mimeType: 'image/svg+xml',
        base64Data: Buffer.from('<svg></svg>').toString('base64'),
      });
    expect(svgRes.status).toBe(400);
  });

  it('returns structured OCR output when authenticated and verified', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser(),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'uid_lawyer_1',
        firmId: 'firm_demo_1',
        roles: ['LAWYER'],
      }),
      ocrExtractor: async (input) => ({
        modelName: 'gemini-4-hydrogen',
        confidenceLevel: 'HIGH',
        summaryFa: `خلاصه استخراج‌شده از ${input.fileName}`,
        extractedText: 'دادنامه شماره ۱۴۰۵/۱۲۳ — شعبه ۵ دادگاه عمومی حقوقی تهران',
        detectedDates: ['1405/02/15'],
        detectedParties: ['شرکت سینا', 'شعبه ۵ دادگاه عمومی'],
      }),
    });

    const res = await request(app)
      .post('/api/v1/ocr/extract')
      .set('Authorization', 'Bearer valid-token')
      .send({
        firmId: 'firm_demo_1',
        fileName: 'judgment.pdf',
        mimeType: 'application/pdf',
        base64Data: Buffer.from('%PDF-1.4 sample').toString('base64'),
        docTitle: 'دادنامه بدوی',
      });

    expect(res.status).toBe(200);
    expect(res.body.modelName).toBe('gemini-4-hydrogen');
    expect(res.body.confidenceLevel).toBe('HIGH');
    expect(res.body.extractedText).toContain('دادنامه شماره');
    expect(res.body.detectedDates).toEqual(['1405/02/15']);
    expect(res.body.requestedByUid).toBe('uid_lawyer_1');
    expect(res.body.traceId).toBeTruthy();
  });

  it('returns 503 error instead of masked mock data when GEMINI_API_KEY is missing', async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const app = createApiApp({
        verifyToken: async () => mockDecodedUser(),
        revocationStore: new InMemoryPersistentSessionRevocationStore(),
        authorizationStore: createSimpleFirmAuthStore({
          uid: 'uid_lawyer_1',
          firmId: 'firm_demo_1',
          roles: ['LAWYER'],
        }),
      });

      const res = await request(app)
        .post('/api/v1/ocr/extract')
        .set('Authorization', 'Bearer valid-token')
        .send({
          firmId: 'firm_demo_1',
          fileName: 'scan.png',
          mimeType: 'image/png',
          base64Data: Buffer.from('fakepng').toString('base64'),
        });

      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('GEMINI_API_KEY_MISSING');
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });
});
