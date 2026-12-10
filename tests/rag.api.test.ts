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

describe('Phase 10 RAG Embedding API routes (/api/v1/rag/*)', () => {
  it('rejects unauthenticated and unverified email requests on /rag/embed and /rag/query-embed', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser({ email_verified: false }),
      ragEmbedder: async () => {
        throw new Error('should not execute');
      },
      ragQueryEmbedder: async () => {
        throw new Error('should not execute');
      },
    });

    const unauthEmbed = await request(app).post('/api/v1/rag/embed').send({});
    expect(unauthEmbed.status).toBe(401);

    const unauthQuery = await request(app).post('/api/v1/rag/query-embed').send({});
    expect(unauthQuery.status).toBe(401);

    const unverifiedEmbed = await request(app)
      .post('/api/v1/rag/embed')
      .set('Authorization', 'Bearer token-unverified')
      .send({});
    expect(unverifiedEmbed.status).toBe(403);
    expect(unverifiedEmbed.body.error.code).toBe('EMAIL_NOT_VERIFIED');
  });

  it('validates payloads with 400 and returns structured chunk & query embeddings when authenticated', async () => {
    const app = createApiApp({
      verifyToken: async () => mockDecodedUser(),
      revocationStore: new InMemoryPersistentSessionRevocationStore(),
      authorizationStore: createSimpleFirmAuthStore({
        uid: 'uid_lawyer_1',
        firmId: 'firm_demo_1',
        roles: ['LAWYER'],
      }),
      ragEmbedder: async (input) => ({
        modelName: 'gemini-embedding-2',
        dimensions: 3,
        charCount: input.rawText.length,
        chunks: [
          {
            chunkIndex: 0,
            textContent: input.rawText,
            normalizedKeywords: ['ماده', 'قانون', 'خسارت'],
            tokenEstimate: 20,
            embeddingVector: [0.42, 0.77, 0.15],
          },
        ],
      }),
      ragQueryEmbedder: async () => ({
        modelName: 'gemini-embedding-2',
        dimensions: 3,
        embeddingVector: [0.4, 0.79, 0.12],
      }),
    });

    const badEmbed = await request(app)
      .post('/api/v1/rag/embed')
      .set('Authorization', 'Bearer valid-token')
      .send({ firmId: 'firm_1', title: 'کوتاه', rawText: 'خیلی کوتاه' });
    expect(badEmbed.status).toBe(400);
    expect(badEmbed.body.error.code).toBe('INVALID_RAG_EMBED_REQUEST');

    const okEmbed = await request(app)
      .post('/api/v1/rag/embed')
      .set('Authorization', 'Bearer valid-token')
      .send({
        firmId: 'firm_demo_1',
        title: 'ماده ۵۲۲ قانون آیین دادرسی مدنی',
        rawText: 'در دعاوی که موضوع آن دین و از نوع وجه رایج بوده و با مطالبه داین مدیون امتناع نماید خسارت محاسبه می‌شود.',
      });
    expect(okEmbed.status).toBe(200);
    expect(okEmbed.body.modelName).toBe('gemini-embedding-2');
    expect(okEmbed.body.dimensions).toBe(3);
    expect(okEmbed.body.chunks).toHaveLength(1);
    expect(okEmbed.body.requestedByUid).toBe('uid_lawyer_1');

    const badQuery = await request(app)
      .post('/api/v1/rag/query-embed')
      .set('Authorization', 'Bearer valid-token')
      .send({ firmId: 'firm_demo_1', queryText: 'اب' });
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.error.code).toBe('INVALID_RAG_QUERY_REQUEST');

    const okQuery = await request(app)
      .post('/api/v1/rag/query-embed')
      .set('Authorization', 'Bearer valid-token')
      .send({
        firmId: 'firm_demo_1',
        queryText: 'شرایط مطالبه خسارت تاخیر تادیه در وجه رایج چیست؟',
      });
    expect(okQuery.status).toBe(200);
    expect(okQuery.body.modelName).toBe('gemini-embedding-2');
    expect(okQuery.body.embeddingVector).toEqual([0.4, 0.79, 0.12]);
  });

  it('returns 503 GEMINI_API_KEY_MISSING without synthetic fallback vectors when key is absent', async () => {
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

      const embedRes = await request(app)
        .post('/api/v1/rag/embed')
        .set('Authorization', 'Bearer valid-token')
        .send({
          firmId: 'firm_demo_1',
          title: 'قانون مدنی',
          rawText: 'عقود نه فقط متعاملین را به اجرای چیزی که در آن تصریح شده است ملزم می‌نماید بلکه به کلیه نتایج هم ملزم هستند.',
        });
      expect(embedRes.status).toBe(503);
      expect(embedRes.body.error.code).toBe('GEMINI_API_KEY_MISSING');

      const queryRes = await request(app)
        .post('/api/v1/rag/query-embed')
        .set('Authorization', 'Bearer valid-token')
        .send({
          firmId: 'firm_demo_1',
          queryText: 'حکم لزوم عقود در قانون مدنی چیست؟',
        });
      expect(queryRes.status).toBe(503);
      expect(queryRes.body.error.code).toBe('GEMINI_API_KEY_MISSING');
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });
});
